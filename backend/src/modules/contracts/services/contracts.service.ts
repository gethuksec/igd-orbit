import {
  Injectable,
  NotFoundException,
  ConflictException,
  BadRequestException,
  Logger,
  Optional,
  Inject,
} from '@nestjs/common';
import { Decimal } from '@prisma/client/runtime/library';
import { PrismaService } from '../../../shared/services/prisma.service';
import { PasswordService } from '../../../shared/services/password.service';
import { CreateContractDto } from '../dto/create-contract.dto';
import { UpdateContractDto } from '../dto/update-contract.dto';
import { IntakeContractDto } from '../dto/intake-contract.dto';
import { randomBytes } from 'crypto';
import { buildPerWordSearch } from '../../../shared/services/search.utils';
import { bumpPermissionVersion } from '../../../shared/utils/permissions.util';
import Redis from 'ioredis';

/**
 * Contract stage caps (IGDERP-270, company pipeline — intentionally
 * non-statutory: trial → probation → PKWT → PKWTT).
 * Same-stage extension edits endDate; renewal / promotion / demotion /
 * rotation mint a NEW row with previousContractId (the chain is the career
 * history — history rows are never edited).
 */
export const CONTRACT_CAPS: Record<string, { maxCount: number; maxMonths: number | null }> = {
  trial: { maxCount: 1, maxMonths: 1 },
  probation: { maxCount: 2, maxMonths: 3 },
  pkwt: { maxCount: 2, maxMonths: 12 },
  pkwtt: { maxCount: 1, maxMonths: null },
};

const TERMINAL_STATUSES = ['expired', 'terminated', 'renewed'];

const JAKARTA_DATE_KEY = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Jakarta',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

const JAKARTA_OFFSET_MS = 7 * 60 * 60 * 1000;

/** UTC-midnight Date for the Asia/Jakarta calendar day of `at`. */
function jakartaStartOfDay(at: Date = new Date()): Date {
  const w = new Date(at.getTime() + JAKARTA_OFFSET_MS);
  return new Date(Date.UTC(w.getUTCFullYear(), w.getUTCMonth(), w.getUTCDate()));
}

/**
 * Draft auto-activation guard: compares date-only keys in Asia/Jakarta so a
 * contract whose start date has arrived (today or earlier) becomes active.
 */
export function isStartDateDue(startDate: Date | string, now: Date = new Date()): boolean {
  const key = (d: Date) => {
    const parts = JAKARTA_DATE_KEY.formatToParts(d);
    const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
    return `${get('year')}-${get('month')}-${get('day')}`;
  };
  return key(new Date(startDate)) <= key(now);
}

function monthsBetween(from: Date, to: Date): number {
  return (to.getFullYear() - from.getFullYear()) * 12 + (to.getMonth() - from.getMonth());
}

/**
 * Tenure anchor (IGDERP-270): earliest startDate of the employee's UNBROKEN
 * contract chain. Renewals never reset the leave clock — only a real service
 * gap (next.startDate more than 1 day after prev.endDate) does. Falls back
 * to hireDate when the employee has no contracts yet.
 * Pure function over a prisma delegate so non-DI callers (leave) can reuse it.
 */
export async function resolveTenureAnchor(
  prisma: { contract?: { findMany(a: any): Promise<any[]> } },
  employeeId: string,
  fallbackHireDate: Date | null,
): Promise<Date | null> {
  const findMany = prisma?.contract?.findMany?.bind(prisma.contract);
  // Hand-rolled test doubles that predate the contracts table skip the chain
  // and fall back to hireDate; the real client always carries the delegate.
  if (!findMany) return fallbackHireDate;
  const chain = await findMany({
    where: { employeeId, status: { not: 'draft' } },
    orderBy: { startDate: 'desc' },
  });
  if (chain.length === 0) return fallbackHireDate;
  let anchor = new Date(chain[0].startDate);
  for (let i = 0; i < chain.length - 1; i++) {
    const newer = chain[i];
    const older = chain[i + 1];
    const newerStart = new Date(newer.startDate).getTime();
    const olderEnd = older.endDate ? new Date(older.endDate).getTime() : null;
    // Unbroken while the newer row starts at/before the older row ends (+1 day grace).
    if (olderEnd !== null && newerStart > olderEnd + 24 * 60 * 60 * 1000) break;
    anchor = new Date(older.startDate);
  }
  return anchor;
}

/** Is there an active contract covering today (login gate + badge)? */
export async function hasActiveContract(
  prisma: { contract: { findFirst(a: any): Promise<any> } },
  employeeId: string,
  at: Date = new Date(),
): Promise<boolean> {
  const found = await prisma.contract.findFirst({
    where: {
      employeeId,
      status: 'active',
      startDate: { lte: at },
      OR: [{ endDate: null }, { endDate: { gte: at } }],
    },
  });
  return !!found;
}

@Injectable()
export class ContractsService {
  private readonly logger = new Logger(ContractsService.name);

  constructor(
    private prisma: PrismaService,
    private passwordService: PasswordService,
    @Optional() @Inject('REDIS_CLIENT') private readonly redis?: Redis,
  ) {}

  /**
   * Bump the employee's permission version whenever their active contract
   * membership/branches change so existing JWTs are refreshed.
   */
  private async bumpUserPermVersion(employeeId: string): Promise<void> {
    if (!this.redis) return;
    const employeeDelegate = (this.prisma as any).employee;
    if (!employeeDelegate?.findUnique) return;
    const employee = await employeeDelegate.findUnique({
      where: { id: employeeId },
      select: { userId: true },
    });
    if (employee?.userId) {
      await bumpPermissionVersion(this.redis, employee.userId);
    }
  }

  private include = {
    employee: {
      select: {
        id: true,
        userId: true,
        nip: true,
        user: { select: { fullName: true } },
      },
    },
    contractWorkingLocations: {
      include: { workingLocation: { select: { id: true, code: true, name: true } } },
    },
    position: { select: { id: true, code: true, name: true } },
    grade: { select: { id: true, code: true, name: true } },
    division: { select: { id: true, code: true, name: true } },
    department: { select: { id: true, code: true, name: true } },
    contractBranches: {
      include: { branch: { select: { id: true, code: true, name: true } } },
    },
  };

  // ---------- reads ----------

  async findAll(filters: { page?: number; limit?: number; search?: string; type?: string; status?: string; employeeId?: string }) {
    const page = filters.page ?? 1;
    const limit = filters.limit ?? 20;
    const where: any = {};
    if (filters.type) where.type = filters.type;
    if (filters.status) where.status = filters.status;
    if (filters.employeeId) where.employeeId = filters.employeeId;
    if (filters.search) {
      where.AND = buildPerWordSearch(filters.search, ['contractNumber']);
    }
    const [rows, total] = await Promise.all([
      this.prisma.contract.findMany({
        where,
        skip: (page - 1) * limit,
        take: limit,
        include: this.include,
        orderBy: [{ createdAt: 'desc' }],
      }),
      this.prisma.contract.count({ where }),
    ]);
    return { data: rows, meta: { page, limit, total, totalPages: Math.ceil(total / limit) } };
  }

  async findById(id: string) {
    const row = await this.prisma.contract.findUnique({
      where: { id },
      include: {
        ...this.include,
        previousContract: { select: { id: true, contractNumber: true, type: true, status: true } },
        nextContracts: { select: { id: true, contractNumber: true, type: true, status: true } },
      },
    });
    if (!row) throw new NotFoundException('Contract not found');
    return row;
  }

  /** Ordered stage chain for the timeline (EmployeeDetail). Oldest → newest. */
  async chainByEmployee(employeeId: string) {
    const rows = await this.prisma.contract.findMany({
      where: { employeeId },
      include: this.include,
      orderBy: [{ startDate: 'asc' }],
    });
    return { data: rows, total: rows.length };
  }

  async tenureAnchor(employeeId: string) {
    const employee = await this.prisma.employee.findUnique({ where: { id: employeeId } });
    if (!employee) throw new NotFoundException('Employee not found');
    const anchor = await resolveTenureAnchor(this.prisma, employeeId, employee.hireDate ?? null);
    return { employeeId, tenureAnchor: anchor, hireDate: employee.hireDate ?? null };
  }

  /** Position.defaultRoleId suggestion for the intake role picker (admin can override). */
  async intakeSuggest(positionId: string) {
    const position = await this.prisma.position.findUnique({
      where: { id: positionId },
      include: {
        defaultRole: { select: { id: true, code: true, name: true } },
        defaultShift: { select: { id: true, code: true, name: true, clockIn: true, clockOut: true } },
      },
    });
    if (!position) throw new NotFoundException('Position not found');
    return {
      positionId,
      suggestedRole: position.defaultRole ?? null,
      suggestedShift: (position as any).defaultShift ?? null,
    };
  }

  /**
   * IGDERP-265: resolve the shift to snapshot on a new contract — employee live
   * override wins, else the title (Position) default. Nulls when neither exists.
   */
  private async resolveShiftSnapshot(employeeId: string, positionId: string | null) {
    const db = this.prisma as any;
    let shiftId: string | null = null;
    const employee = await db.employee.findUnique({
      where: { id: employeeId },
      select: { defaultShiftId: true, positionId: true },
    });
    shiftId = employee?.defaultShiftId ?? null;
    if (!shiftId) {
      const posId = positionId ?? employee?.positionId ?? null;
      if (posId) {
        const position = await db.position.findUnique({
          where: { id: posId },
          select: { defaultShiftId: true },
        });
        shiftId = position?.defaultShiftId ?? null;
      }
    }
    if (!shiftId) {
      return { shiftId: null, shiftCode: null, shiftClockIn: null, shiftClockOut: null };
    }
    const shift = await db.shift.findFirst({ where: { id: shiftId, deletedAt: null } });
    if (!shift) {
      return { shiftId: null, shiftCode: null, shiftClockIn: null, shiftClockOut: null };
    }
    return {
      shiftId: shift.id,
      shiftCode: shift.code,
      shiftClockIn: shift.clockIn,
      shiftClockOut: shift.clockOut,
    };
  }

  // ---------- writes ----------

  private async monthsUsed(employeeId: string, type: string): Promise<{ count: number }> {
    const count = await this.prisma.contract.count({
      where: { employeeId, type, status: { not: 'draft' } },
    });
    return { count };
  }

  private async assertCaps(employeeId: string, type: string, startDate: Date, endDate: Date | null) {
    const cap = CONTRACT_CAPS[type];
    if (!cap) throw new BadRequestException(`Unknown contract type '${type}'`);
    const { count } = await this.monthsUsed(employeeId, type);
    if (count >= cap.maxCount) {
      throw new BadRequestException(
        `Contract cap reached: type '${type}' is limited to ${cap.maxCount}x per employee`,
      );
    }
    if (type === 'pkwtt') {
      if (endDate !== null) {
        throw new BadRequestException('PKWTT is permanent — end date must be empty');
      }
      return;
    }
    if (!endDate) {
      throw new BadRequestException(`End date is required for type '${type}'`);
    }
    if (endDate <= startDate) {
      throw new BadRequestException('End date must be after start date');
    }
    if (cap.maxMonths !== null && monthsBetween(startDate, endDate) > cap.maxMonths) {
      throw new BadRequestException(
        `Contract duration exceeds the ${cap.maxMonths}-month cap for type '${type}'`,
      );
    }
  }

  private async assertRefs(dto: {
    employeeId: string;
    workingLocationIds?: string[];
    positionId?: string | null;
    gradeId?: string | null;
    divisionId?: string | null;
    departmentId?: string | null;
    previousContractId?: string | null;
    branchIds?: string[];
    primaryBranchId?: string | null;
  }) {
    const employee = await this.prisma.employee.findUnique({ where: { id: dto.employeeId } });
    if (!employee) throw new BadRequestException('Employee not found');
    const wlIds = dto.workingLocationIds ?? [];
    if (wlIds.length > 0) {
      const wls = await this.prisma.workingLocation.findMany({ where: { id: { in: wlIds } } });
      const found = new Set(wls.filter((w: any) => w.isActive).map((w: any) => w.id));
      const missing = wlIds.filter((id) => !found.has(id));
      if (missing.length > 0) throw new BadRequestException('Working location not found or inactive');
    }
    for (const [key, model] of [
      ['positionId', 'position'],
      ['gradeId', 'grade'],
      ['divisionId', 'division'],
      ['departmentId', 'department'],
    ] as const) {
      const id = (dto as any)[key] as string | null | undefined;
      if (id) {
        const ref = await (this.prisma as any)[model].findUnique({ where: { id } });
        if (!ref) throw new BadRequestException(`${key} not found`);
      }
    }
    if (dto.previousContractId) {
      const prev = await this.prisma.contract.findUnique({ where: { id: dto.previousContractId } });
      if (!prev) throw new BadRequestException('Previous contract not found');
      if (prev.employeeId !== dto.employeeId) {
        throw new BadRequestException('Previous contract belongs to a different employee');
      }
    }
    if (dto.branchIds && dto.branchIds.length > 0) {
      const branches = await this.prisma.branch.findMany({ where: { id: { in: dto.branchIds } } });
      const found = new Set(branches.filter((b) => b.isActive).map((b) => b.id));
      const missing = dto.branchIds.filter((id) => !found.has(id));
      if (missing.length > 0) {
        throw new BadRequestException('Branch not found or inactive');
      }
      if (dto.primaryBranchId && !dto.branchIds.includes(dto.primaryBranchId)) {
        throw new BadRequestException('Primary branch must be one of the assigned branches');
      }
    }
  }

  /**
   * IGDERP-380: the chosen grade must be an active rung of the title —
   * contracts never remap positionId, they snapshot gradeId from the pivot.
   */
  private async assertGradeAllowed(positionId: string, gradeId: string) {
    const pivot = await (this.prisma as any).positionGrade.findFirst({
      where: {
        positionId,
        gradeId,
        isActive: true,
        grade: { isActive: true },
      },
    });
    if (!pivot) {
      throw new BadRequestException('Grade tidak tersedia untuk jabatan ini (rung nonaktif)');
    }
  }

  private async generateContractNumber(now: Date): Promise<string> {
    const prefix = `CTR-${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}`;
    for (let i = 0; i < 10; i++) {
      const num = `${prefix}-${randomBytes(3).toString('hex').toUpperCase()}`;
      const existing = await this.prisma.contract.findUnique({ where: { contractNumber: num } });
      if (!existing) return num;
    }
    throw new ConflictException('Could not generate a unique contract number');
  }

  async create(dto: CreateContractDto, opts?: { deferCaps?: boolean }) {
    const startDate = new Date(dto.startDate);
    const endDate = dto.endDate ? new Date(dto.endDate) : null;
    if (dto.probationEndDate && dto.type !== 'trial' && dto.type !== 'probation') {
      throw new BadRequestException('Probation end date only applies to trial/probation contracts');
    }
    if (dto.probationEndDate) {
      const pEnd = new Date(dto.probationEndDate);
      const capEnd = new Date(startDate);
      capEnd.setMonth(capEnd.getMonth() + 3);
      if (pEnd < startDate || pEnd > (endDate ?? capEnd)) {
        throw new BadRequestException('Probation end date must fall within the contract period');
      }
    }
    await this.assertRefs(dto);
    // IGDERP-380: grade must be an active rung of the selected title.
    if (dto.positionId && dto.gradeId) {
      await this.assertGradeAllowed(dto.positionId, dto.gradeId);
    }
    // Contract invariant: at most one draft per employee (import refreshes the
    // existing draft instead of creating a second one).
    const existingDraft = await this.prisma.contract.findFirst({
      where: { employeeId: dto.employeeId, status: 'draft' },
    });
    if (existingDraft) {
      throw new BadRequestException(
        'Karyawan sudah memiliki draft kontrak — edit atau aktifkan draft tersebut terlebih dahulu',
      );
    }
    // IGDERP-299 (D1 anti-replace): a fresh row must not shadow an active
    // contract — renewals/promotions/adjustments link via previousContractId.
    // This guard checks status='active' regardless of dates (one active per
    // employee); hasActiveContract() keeps its date-aware login/badge query.
    const activeContract = await this.prisma.contract.findFirst({
      where: { employeeId: dto.employeeId, status: 'active' },
    });
    if (activeContract) {
      if (!dto.previousContractId) {
        throw new BadRequestException(
          'Karyawan sudah memiliki kontrak aktif — gunakan perpanjangan/penyesuaian (previous contract), bukan kontrak baru',
        );
      }
      if (dto.status === 'active' && activeContract.id !== dto.previousContractId) {
        throw new BadRequestException('Karyawan sudah memiliki kontrak aktif lain');
      }
    }
    // Import lands drafts with caps deferred — enforced at activation instead.
    if (!opts?.deferCaps) {
      await this.assertCaps(dto.employeeId, dto.type, startDate, endDate);
    }
    const manualNumber = dto.contractNumber?.trim() || null;
    if (manualNumber) {
      const taken = await this.prisma.contract.findUnique({ where: { contractNumber: manualNumber } });
      if (taken) throw new ConflictException(`Contract number ${manualNumber} is already used`);
    }
    const contractNumber = manualNumber ?? (await this.generateContractNumber(new Date()));
    // IGDERP-265: shift snapshot at signing — employee live override wins, else title default.
    const shiftSnapshot = await this.resolveShiftSnapshot(dto.employeeId, dto.positionId ?? null);
    const createData: any = {
      contractNumber,
      employeeId: dto.employeeId,
      type: dto.type,
      startDate,
      endDate,
      probationEndDate: dto.probationEndDate ? new Date(dto.probationEndDate) : null,
      basicSalary: dto.basicSalary !== undefined ? new Decimal(dto.basicSalary) : null,
      positionId: dto.positionId ?? null,
      gradeId: dto.gradeId ?? null,
      divisionId: dto.divisionId ?? null,
      departmentId: dto.departmentId ?? null,
      ...shiftSnapshot,
      changeReason: dto.changeReason ?? (dto.previousContractId ? 'renewal' : 'initial'),
      status: dto.status ?? 'draft',
      previousContractId: dto.previousContractId ?? null,
      approvedBy: dto.approvedBy ?? null,
      ...(dto.workingLocationIds && dto.workingLocationIds.length > 0
        ? {
            contractWorkingLocations: {
              create: dto.workingLocationIds.map((workingLocationId) => ({
                workingLocationId,
              })),
            },
          }
        : {}),
      ...(dto.branchIds && dto.branchIds.length > 0
        ? {
            contractBranches: {
              create: dto.branchIds.map((branchId) => ({
                branchId,
                isPrimary: dto.primaryBranchId ? branchId === dto.primaryBranchId : false,
              })),
            },
          }
        : {}),
    };
    // Activating a renewal must retire the previous active row first so the
    // partial unique index (employee_id WHERE status='active') stays valid.
    const renewBeforeCreate =
      dto.status === 'active' &&
      !!dto.previousContractId &&
      activeContract?.id === dto.previousContractId;
    if (renewBeforeCreate) {
      const created = await this.prisma.$transaction(async (tx: any) => {
        await tx.contract.update({
          where: { id: dto.previousContractId },
          data: { status: 'renewed' },
        });
        return tx.contract.create({ data: createData, include: this.include });
      });
      await this.bumpUserPermVersion(dto.employeeId);
      return created;
    }
    const created = await this.prisma.contract.create({
      data: createData,
      include: this.include,
    });
    if (dto.previousContractId) {
      await this.prisma.contract.update({
        where: { id: dto.previousContractId },
        data: { status: 'renewed' },
      });
    }
    const prevWasActive =
      !!activeContract && activeContract.id === dto.previousContractId;
    if (
      dto.status === 'active' ||
      (created as any)?.status === 'active' ||
      prevWasActive
    ) {
      await this.bumpUserPermVersion(dto.employeeId);
    }
    return created;
  }

  /**
   * Activation gate (IGDERP-271): draft → active requires a complete row
   * (≥1 penempatan branch, position, grade, salary) and passes the stage
   * caps. Working locations stay optional/backwards-compatible; clock-in
   * GPS now anchors on ContractBranch. Imports land incomplete drafts; HR
   * completes them here (draft-only ref edits) and activates.
   */
  private async assertActivationCompleteness(
    existing: any,
    dto: UpdateContractDto,
    effectiveStartDate: Date,
  ): Promise<{ workingLocationIds: string[]; branchIds: string[] }> {
    const workingLocationIds =
      dto.workingLocationIds ??
      (existing.contractWorkingLocations ?? []).map((c: any) => c.workingLocationId);
    const branchIds =
      dto.branchIds ?? (existing.contractBranches ?? []).map((c: any) => c.branchId);
    const positionId = dto.positionId !== undefined ? dto.positionId : existing.positionId;
    const gradeId = dto.gradeId !== undefined ? dto.gradeId : existing.gradeId;
    const basicSalary = dto.basicSalary !== undefined ? dto.basicSalary : existing.basicSalary;
    const missing: string[] = [];
    if (!positionId) missing.push('position');
    if (!gradeId) missing.push('grade');
    if (basicSalary === null || basicSalary === undefined) missing.push('basic salary');
    if (branchIds.length === 0) missing.push('penempatan (branches)');
    if (missing.length > 0) {
      throw new BadRequestException(`Cannot activate: incomplete — missing: ${missing.join(', ')}`);
    }
    // IGDERP-380: activation also requires the grade to be an active rung.
    await this.assertGradeAllowed(positionId, gradeId);
    const endDate =
      dto.endDate !== undefined
        ? dto.endDate
          ? new Date(dto.endDate)
          : null
        : existing.endDate
          ? new Date(existing.endDate)
          : null;
    await this.assertCaps(existing.employeeId, existing.type, effectiveStartDate, endDate);
    return { workingLocationIds, branchIds };
  }

  async update(id: string, dto: UpdateContractDto) {
    const existing = await this.findById(id);
    if (TERMINAL_STATUSES.includes(existing.status)) {
      throw new BadRequestException(`Contract is ${existing.status} — history rows are never edited`);
    }
    if (dto.status) {
      const from = existing.status;
      const allowed: Record<string, string[]> = {
        draft: ['active', 'terminated'],
        active: ['expired', 'terminated', 'renewed'],
      };
      if (!(allowed[from] ?? []).includes(dto.status)) {
        throw new BadRequestException(`Status transition ${from} → ${dto.status} is not allowed`);
      }
    }
    if (dto.startDate !== undefined && existing.status !== 'draft') {
      throw new BadRequestException('Only drafts can edit start date');
    }
    // Reference snapshots + assignments are draft-only edits — an active
    // contract changes via a new row (promotion / adjustment), never rewrite.
    const touchesRefs =
      dto.workingLocationIds !== undefined ||
      dto.branchIds !== undefined ||
      dto.primaryBranchId !== undefined ||
      dto.positionId !== undefined ||
      dto.gradeId !== undefined ||
      dto.divisionId !== undefined ||
      dto.departmentId !== undefined;
    if (touchesRefs && existing.status !== 'draft') {
      throw new BadRequestException(
        'Only drafts can edit references — mint a new row (promotion / adjustment) instead',
      );
    }
    if (touchesRefs) {
      await this.assertRefs({
        employeeId: existing.employeeId,
        workingLocationIds: dto.workingLocationIds,
        positionId: dto.positionId,
        gradeId: dto.gradeId,
        divisionId: dto.divisionId,
        departmentId: dto.departmentId,
        branchIds: dto.branchIds,
        primaryBranchId: dto.primaryBranchId ?? null,
      });
      // IGDERP-380: merged combo must stay within the title's active rungs.
      const mergedPositionId = dto.positionId !== undefined ? dto.positionId : (existing as any).positionId;
      const mergedGradeId = dto.gradeId !== undefined ? dto.gradeId : (existing as any).gradeId;
      if (mergedPositionId && mergedGradeId) {
        await this.assertGradeAllowed(mergedPositionId, mergedGradeId);
      }
    }
    const hasStartDateEdit = dto.startDate !== undefined;
    const hasEndDateEdit = dto.endDate !== undefined;
    const effectiveStartDate = hasStartDateEdit
      ? new Date(dto.startDate as string)
      : new Date(existing.startDate);
    const effectiveEndDate = hasEndDateEdit
      ? dto.endDate
        ? new Date(dto.endDate)
        : null
      : existing.endDate
        ? new Date(existing.endDate)
        : null;
    if (hasStartDateEdit || hasEndDateEdit) {
      // Draft start edits and same-stage endDate extensions keep the cap check
      // on the effective span.
      await this.assertCaps(existing.employeeId, existing.type, effectiveStartDate, effectiveEndDate);
    }
    if (hasStartDateEdit || hasEndDateEdit || dto.probationEndDate !== undefined) {
      const effectiveProbationEndDate =
        dto.probationEndDate !== undefined
          ? dto.probationEndDate
            ? new Date(dto.probationEndDate)
            : null
          : existing.probationEndDate
            ? new Date(existing.probationEndDate)
            : null;
      if (effectiveProbationEndDate) {
        if (existing.type !== 'trial' && existing.type !== 'probation') {
          throw new BadRequestException('Probation end date only applies to trial/probation contracts');
        }
        const capEnd = new Date(effectiveStartDate);
        capEnd.setMonth(capEnd.getMonth() + 3);
        if (
          effectiveProbationEndDate < effectiveStartDate ||
          effectiveProbationEndDate > (effectiveEndDate ?? capEnd)
        ) {
          throw new BadRequestException('Probation end date must fall within the contract period');
        }
      }
    }

    const isActivation =
      existing.status === 'draft' &&
      dto.status !== 'terminated' &&
      (dto.status === 'active' || isStartDateDue(effectiveStartDate));
    if (isActivation) {
      await this.assertActivationCompleteness(existing, dto, effectiveStartDate);
      // Chain-link at activation: previous = latest non-draft row at/before
      // this start; flip it to renewed only when it is still active.
      const updated = await this.prisma.$transaction(async (tx: any) => {
        const prev = await tx.contract.findFirst({
          where: {
            employeeId: existing.employeeId,
            id: { not: id },
            status: { not: 'draft' },
            startDate: { lte: effectiveStartDate },
          },
          orderBy: { startDate: 'desc' },
        });
        const otherActive = await tx.contract.findFirst({
          where: {
            employeeId: existing.employeeId,
            id: { not: id },
            status: 'active',
          },
        });
        if (otherActive && otherActive.id !== prev?.id) {
          throw new BadRequestException('Karyawan sudah memiliki kontrak aktif lain');
        }
        if (dto.workingLocationIds !== undefined) {
          await tx.contractWorkingLocation.deleteMany({ where: { contractId: id } });
          if (dto.workingLocationIds.length > 0) {
            await tx.contractWorkingLocation.createMany({
              data: dto.workingLocationIds.map((workingLocationId) => ({
                contractId: id,
                workingLocationId,
              })),
            });
          }
        }
        if (dto.branchIds !== undefined) {
          await tx.contractBranch.deleteMany({ where: { contractId: id } });
          if (dto.branchIds.length > 0) {
            await tx.contractBranch.createMany({
              data: dto.branchIds.map((branchId) => ({
                contractId: id,
                branchId,
                isPrimary: dto.primaryBranchId ? branchId === dto.primaryBranchId : false,
              })),
            });
          }
        }
        // Retire the previous active row BEFORE making this row active so the
        // partial unique index (employee_id WHERE status='active') holds.
        if (prev && prev.status === 'active') {
          await tx.contract.update({ where: { id: prev.id }, data: { status: 'renewed' } });
        }
        const updated = await tx.contract.update({
          where: { id },
          data: {
            ...(hasStartDateEdit ? { startDate: effectiveStartDate } : {}),
            ...(dto.endDate !== undefined
              ? { endDate: dto.endDate ? new Date(dto.endDate) : null }
              : {}),
            ...(dto.probationEndDate !== undefined
              ? { probationEndDate: dto.probationEndDate ? new Date(dto.probationEndDate) : null }
              : {}),
            status: 'active',
            ...(dto.approvedBy !== undefined ? { approvedBy: dto.approvedBy } : {}),
            ...(dto.basicSalary !== undefined
              ? { basicSalary: dto.basicSalary !== null ? new Decimal(dto.basicSalary) : null }
              : {}),
            ...(dto.positionId !== undefined ? { positionId: dto.positionId } : {}),
            ...(dto.gradeId !== undefined ? { gradeId: dto.gradeId } : {}),
            ...(dto.divisionId !== undefined ? { divisionId: dto.divisionId } : {}),
            ...(dto.departmentId !== undefined ? { departmentId: dto.departmentId } : {}),
            previousContractId: prev?.id ?? null,
            changeReason: prev ? 'renewal' : 'initial',
          },
          include: this.include,
        });
        return updated;
      });
      await this.bumpUserPermVersion(existing.employeeId);
      return updated;
    }

    if (dto.workingLocationIds !== undefined || dto.branchIds !== undefined) {
      // Draft join replacement (non-activation edit).
      await this.prisma.$transaction(async (tx: any) => {
        if (dto.workingLocationIds !== undefined) {
          await tx.contractWorkingLocation.deleteMany({ where: { contractId: id } });
          if (dto.workingLocationIds.length > 0) {
            await tx.contractWorkingLocation.createMany({
              data: dto.workingLocationIds.map((workingLocationId) => ({
                contractId: id,
                workingLocationId,
              })),
            });
          }
        }
        if (dto.branchIds !== undefined) {
          await tx.contractBranch.deleteMany({ where: { contractId: id } });
          if (dto.branchIds.length > 0) {
            await tx.contractBranch.createMany({
              data: dto.branchIds.map((branchId) => ({
                contractId: id,
                branchId,
                isPrimary: dto.primaryBranchId ? branchId === dto.primaryBranchId : false,
              })),
            });
          }
        }
      });
    }
    const updated = await this.prisma.contract.update({
      where: { id },
      data: {
        ...(hasStartDateEdit ? { startDate: effectiveStartDate } : {}),
        ...(dto.endDate !== undefined
          ? { endDate: dto.endDate ? new Date(dto.endDate) : null }
          : {}),
        ...(dto.probationEndDate !== undefined
          ? { probationEndDate: dto.probationEndDate ? new Date(dto.probationEndDate) : null }
          : {}),
        ...(dto.status !== undefined ? { status: dto.status } : {}),
        ...(dto.approvedBy !== undefined ? { approvedBy: dto.approvedBy } : {}),
        ...(dto.basicSalary !== undefined
          ? { basicSalary: dto.basicSalary !== null ? new Decimal(dto.basicSalary) : null }
          : {}),
        ...(dto.positionId !== undefined ? { positionId: dto.positionId } : {}),
        ...(dto.gradeId !== undefined ? { gradeId: dto.gradeId } : {}),
        ...(dto.divisionId !== undefined ? { divisionId: dto.divisionId } : {}),
        ...(dto.departmentId !== undefined ? { departmentId: dto.departmentId } : {}),
      },
      include: this.include,
    });
    const finalStatus = dto.status ?? existing.status;
    const activeMembershipChanged =
      (existing.status === 'active') !== (finalStatus === 'active');
    const branchChanged =
      dto.branchIds !== undefined || dto.primaryBranchId !== undefined;
    if (activeMembershipChanged || branchChanged) {
      await this.bumpUserPermVersion(existing.employeeId);
    }
    return updated;
  }

  /**
   * Import refresh: re-importing an employee's payroll row updates the single
   * existing draft in place instead of minting duplicates. Caps stay deferred
   * to activation and the row is never auto-activated here.
   */
  async refreshDraftFromImport(
    id: string,
    dto: {
      type: string;
      startDate: string;
      endDate?: string | null;
      basicSalary?: number | null;
      positionId?: string | null;
      gradeId?: string | null;
      divisionId?: string | null;
      departmentId?: string | null;
      branchIds?: string[];
      primaryBranchId?: string | null;
    },
  ): Promise<any> {
    const existing = await this.prisma.contract.findUnique({
      where: { id },
      include: this.include,
    });
    if (!existing) throw new NotFoundException('Contract not found');
    if (existing.status !== 'draft') {
      throw new BadRequestException('Only draft contracts can be refreshed from import');
    }
    const startDate = new Date(dto.startDate);
    const endDate = dto.endDate ? new Date(dto.endDate) : null;
    if (!CONTRACT_CAPS[dto.type]) {
      throw new BadRequestException(`Unknown contract type '${dto.type}'`);
    }
    if (dto.type === 'pkwtt' && endDate !== null) {
      throw new BadRequestException('PKWTT is permanent — end date must be empty');
    }
    if (dto.type !== 'pkwtt' && endDate && endDate <= startDate) {
      throw new BadRequestException('End date must be after start date');
    }
    const positionId =
      dto.positionId !== undefined ? dto.positionId : ((existing as any).positionId ?? null);
    const gradeId =
      dto.gradeId !== undefined ? dto.gradeId : ((existing as any).gradeId ?? null);
    const divisionId =
      dto.divisionId !== undefined ? dto.divisionId : ((existing as any).divisionId ?? null);
    const departmentId =
      dto.departmentId !== undefined ? dto.departmentId : ((existing as any).departmentId ?? null);
    await this.assertRefs({
      employeeId: (existing as any).employeeId,
      positionId,
      gradeId,
      divisionId,
      departmentId,
      branchIds: dto.branchIds,
      primaryBranchId: dto.primaryBranchId ?? null,
    });
    if (positionId && gradeId) {
      await this.assertGradeAllowed(positionId, gradeId);
    }
    const branchIds = dto.branchIds ?? [];
    const primaryBranchId = dto.primaryBranchId ?? null;
    return this.prisma.$transaction(async (tx: any) => {
      await tx.contractBranch.deleteMany({ where: { contractId: id } });
      if (branchIds.length > 0) {
        await tx.contractBranch.createMany({
          data: branchIds.map((branchId) => ({
            contractId: id,
            branchId,
            isPrimary: primaryBranchId ? branchId === primaryBranchId : false,
          })),
        });
      }
      return tx.contract.update({
        where: { id },
        data: {
          type: dto.type,
          startDate,
          endDate,
          basicSalary:
            dto.basicSalary !== undefined && dto.basicSalary !== null
              ? new Decimal(dto.basicSalary)
              : null,
          positionId,
          gradeId,
          divisionId,
          departmentId,
          changeReason: 'initial',
        },
        include: this.include,
      });
    });
  }

  /**
   * Scheduled auto-activation: drafts whose start date has arrived (date-only
   * in Asia/Jakarta) run the normal activation path. Incomplete rows are
   * skipped and logged so one bad draft never aborts the batch.
   */
  async activateDueDrafts(
    now: Date = new Date(),
  ): Promise<{ checked: number; activated: number; skipped: number }> {
    const drafts = await this.prisma.contract.findMany({
      where: { status: 'draft' },
      select: { id: true, startDate: true },
    });
    const due = drafts.filter((row) => isStartDateDue(row.startDate, now));
    let activated = 0;
    let skipped = 0;
    for (const row of due) {
      try {
        await this.update(row.id, { status: 'active' });
        activated++;
      } catch (error: any) {
        skipped++;
        this.logger.warn(
          `Failed to auto-activate contract ${row.id}: ${error?.message ?? error}`,
        );
      }
    }
    return { checked: due.length, activated, skipped };
  }

  /**
   * Daily expiry: active contracts whose end date is before today (Asia/
   * Jakarta calendar day) become expired and their user JWTs are invalidated.
   */
  async expireOverdueContracts(now: Date = new Date()): Promise<number> {
    const todayStart = jakartaStartOfDay(now);
    const overdue = await this.prisma.contract.findMany({
      where: { status: 'active', endDate: { lt: todayStart } },
      select: {
        id: true,
        employeeId: true,
        employee: { select: { userId: true } },
      },
    });
    if (!overdue || overdue.length === 0) return 0;
    const ids = overdue.map((row: any) => row.id);
    const updateMany = (this.prisma.contract as any).updateMany;
    let expired = overdue.length;
    if (typeof updateMany === 'function') {
      const res = await updateMany({
        where: { id: { in: ids }, status: 'active' },
        data: { status: 'expired' },
      });
      if (typeof res?.count === 'number') expired = res.count;
    } else {
      for (const row of overdue) {
        await this.prisma.contract.update({
          where: { id: row.id },
          data: { status: 'expired' },
        });
      }
    }
    const userIds = new Set<string>();
    for (const row of overdue) {
      const userId = row?.employee?.userId;
      if (userId) userIds.add(userId);
    }
    if (this.redis) {
      for (const userId of userIds) {
        await bumpPermissionVersion(this.redis, userId);
      }
    }
    const missingUsers = new Set<string>();
    for (const row of overdue) {
      if (!row?.employee?.userId && row?.employeeId) {
        missingUsers.add(row.employeeId);
      }
    }
    for (const employeeId of missingUsers) {
      await this.bumpUserPermVersion(employeeId);
    }
    return expired;
  }

  /** Drafts only — history rows are never deleted. */
  async remove(id: string) {
    const existing = await this.findById(id);
    if (existing.status !== 'draft') {
      throw new BadRequestException('Only draft contracts can be deleted');
    }
    await this.prisma.contract.delete({ where: { id } });
  }

  /**
   * Single HR intake (IGDERP-270): writes the User + Employee + first
   * Contract + ContractBranch rows + UserBranch access rows in ONE
   * transaction. UserBranch stays editable afterwards; the contract row is
   * never rewritten by access edits. Position.defaultRoleId suggests the
   * role — admin can override inline via roleId.
   */
  async intake(dto: IntakeContractDto) {
    const startDate = new Date(dto.startDate);
    const endDate = dto.endDate ? new Date(dto.endDate) : null;
    if (dto.probationEndDate && dto.type !== 'trial' && dto.type !== 'probation') {
      throw new BadRequestException('Probation end date only applies to trial/probation contracts');
    }
    const existingEmail = await this.prisma.user.findFirst({
      where: { email: dto.email, deletedAt: null },
    });
    if (existingEmail) throw new ConflictException('Email already registered');
    if (dto.username) {
      const existingUsername = await this.prisma.user.findFirst({
        where: { username: dto.username, deletedAt: null },
      });
      if (existingUsername) throw new ConflictException('Username already taken');
    }
    // First-login flow: HR never sets a password. The account is created
    // with an unusable random hash + mustChangePassword — the employee sets
    // their own password on first login.
    if (dto.workingLocationIds && dto.workingLocationIds.length > 0) {
      const wls = await this.prisma.workingLocation.findMany({
        where: { id: { in: dto.workingLocationIds } },
      });
      const found = new Set(wls.filter((w) => w.isActive).map((w) => w.id));
      if (dto.workingLocationIds.some((id) => !found.has(id))) {
        throw new BadRequestException('Working location not found or inactive');
      }
    }
    let roleId = dto.roleId ?? null;
    if (dto.positionId) {
      const position = await this.prisma.position.findUnique({ where: { id: dto.positionId } });
      if (!position || !position.isActive) throw new BadRequestException('Position not found or inactive');
      roleId = roleId ?? position.defaultRoleId ?? null;
      if (dto.divisionId && position.divisionId && dto.divisionId !== position.divisionId) {
        throw new BadRequestException('Division does not match the position');
      }
    }
    if (!roleId) throw new BadRequestException('Role is required (position has no suggested role)');
    const role = await this.prisma.role.findUnique({ where: { id: roleId } });
    if (!role || !role.isActive) throw new BadRequestException('Role not found or inactive');
    const branchIds = dto.branchIds ?? [];
    if (branchIds.length > 0) {
      const branches = await this.prisma.branch.findMany({ where: { id: { in: branchIds } } });
      const found = new Set(branches.filter((b) => b.isActive).map((b) => b.id));
      if (branchIds.some((id) => !found.has(id))) {
        throw new BadRequestException('Branch not found or inactive');
      }
    }
    const primaryBranchId = dto.primaryBranchId ?? branchIds[0] ?? null;
    if (dto.accessBranchIds) {
      const assigned = new Set(branchIds);
      if (dto.accessBranchIds.some((id) => !assigned.has(id))) {
        throw new BadRequestException('accessBranchIds must be a subset of branchIds');
      }
    }
    const accessBranchIds = dto.accessBranchIds ?? (primaryBranchId ? [primaryBranchId] : []);
    // Stage caps apply to the first row too (trial 1x, probation 2x, ...).
    // No prior rows exist for a new employee, but the duration check still runs.
    const cap = CONTRACT_CAPS[dto.type];
    if (!cap) throw new BadRequestException(`Unknown contract type '${dto.type}'`);
    if (dto.type === 'pkwtt' && endDate !== null) {
      throw new BadRequestException('PKWTT is permanent — end date must be empty');
    }
    if (dto.type !== 'pkwtt') {
      if (!endDate) throw new BadRequestException(`End date is required for type '${dto.type}'`);
      if (endDate <= startDate) throw new BadRequestException('End date must be after start date');
      if (cap.maxMonths !== null && monthsBetween(startDate, endDate) > cap.maxMonths) {
        throw new BadRequestException(
          `Contract duration exceeds the ${cap.maxMonths}-month cap for type '${dto.type}'`,
        );
      }
    }

    // Unusable random hash — nobody (not even HR) knows the password.
    const passwordHash = await this.passwordService.hashPassword(
      this.passwordService.generateStrongPassword(),
    );
    const contractNumber = await this.generateContractNumber(new Date());
    // NIP optional — empty stays null until HR fills it (user menu) or a
    // payroll re-import matches by email. Provided NIPs stay unique.
    const nip = dto.nip?.trim() || null;
    if (nip) {
      const takenNip = await this.prisma.employee.findUnique({ where: { nip } });
      if (takenNip) throw new ConflictException(`NIP ${nip} sudah terdaftar`);
    }

    let createdEmployeeId: string | null = null;
    const out = await this.prisma.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          email: dto.email,
          username: dto.username,
          passwordHash,
          fullName: dto.fullName,
          phone: dto.phone,
          mustChangePassword: true,
          isActive: true,
          isVerified: false,
        },
      });
      await tx.employee.create({
        data: {
          userId: user.id,
          nip,
          branchId: primaryBranchId,
          departmentId: dto.departmentId ?? null,
          divisionId: dto.divisionId ?? null,
          positionId: dto.positionId ?? null,
          hireDate: startDate,
          basicSalary: dto.basicSalary !== undefined ? new Decimal(dto.basicSalary) : null,
          isActive: true,
        },
      });
      const employee = await tx.employee.findUniqueOrThrow({ where: { userId: user.id } });
      createdEmployeeId = employee.id;
      await tx.contract.create({
        data: {
          contractNumber,
          employeeId: employee.id,
          type: dto.type,
          startDate,
          endDate,
          probationEndDate: dto.probationEndDate ? new Date(dto.probationEndDate) : null,
          basicSalary: dto.basicSalary !== undefined ? new Decimal(dto.basicSalary) : null,
          positionId: dto.positionId ?? null,
          gradeId: dto.gradeId ?? null,
          divisionId: dto.divisionId ?? null,
          departmentId: dto.departmentId ?? null,
          changeReason: 'initial',
          status: dto.status ?? 'active',
          contractWorkingLocations:
            dto.workingLocationIds && dto.workingLocationIds.length > 0
              ? {
                  create: dto.workingLocationIds.map((workingLocationId) => ({
                    workingLocationId,
                  })),
                }
              : undefined,
          contractBranches:
            branchIds.length > 0
              ? {
                  create: branchIds.map((branchId) => ({
                    branchId,
                    isPrimary: branchId === primaryBranchId,
                  })),
                }
              : undefined,
        },
      });
      for (const branchId of accessBranchIds) {
        await tx.userBranch.create({
          data: {
            userId: user.id,
            roleId,
            branchId,
            isPrimary: branchId === primaryBranchId,
          },
        });
      }
      return tx.user.findUniqueOrThrow({
        where: { id: user.id },
        include: { employee: true, userBranches: { include: { role: true, branch: true } } },
      });
    });
    if ((dto.status ?? 'active') === 'active' && createdEmployeeId) {
      await this.bumpUserPermVersion(createdEmployeeId);
    }
    return out;
  }

  /**
   * Import-as-intake row (IGDERP-298): writes the User (unusable random
   * password hash, mustChangePassword=true) + Employee (nip = NIP,
   * education snapshot) + first Contract (draft) + ContractBranch rows in
   * ONE transaction. Caps are deferred to activation like the draft import.
   * Unlike single intake the role is optional — without a suggested role
   * (or branches) the UserBranch access rows are skipped and reported via
   * `accessNote`; HR provisions access via the user menu.
   */
  async intakeFromImport(dto: {
    fullName: string;
    email: string;
    phone?: string | null;
    /** Optional — null until HR fills it; email is the fallback identity. */
    nip: string | null;
    education?: string | null;
    familyStatus?: string | null;
    type: string;
    startDate: string;
    endDate?: string | null;
    positionId?: string | null;
    gradeId?: string | null;
    divisionId?: string | null;
    departmentId?: string | null;
    branchIds: string[];
    primaryBranchId?: string | null;
    basicSalary?: number | null;
    passwordHash: string;
  }): Promise<{ contractNumber: string; employeeId: string; userId: string; accessNote?: string }> {
    const startDate = new Date(dto.startDate);
    const endDate = dto.endDate ? new Date(dto.endDate) : null;
    const cap = CONTRACT_CAPS[dto.type];
    if (!cap) throw new BadRequestException(`Unknown contract type '${dto.type}'`);
    if (dto.type === 'pkwtt' && endDate !== null) {
      throw new BadRequestException('PKWTT is permanent — end date must be empty');
    }
    if (dto.type !== 'pkwtt') {
      // Import-as-draft path: HR files leave TGL SELESAI empty. Accept null
      // here (draft); the activation gate still enforces a real date.
      if (endDate && endDate <= startDate) throw new BadRequestException('End date must be after start date');
    }
    const takenEmail = await this.prisma.user.findFirst({
      where: { email: dto.email, deletedAt: null },
    });
    if (takenEmail) throw new ConflictException('Email already registered');
    // NIP optional — null stays null; provided NIPs stay unique.
    const nipValue = dto.nip?.trim() || null;
    if (nipValue) {
      const takenNip = await this.prisma.employee.findUnique({ where: { nip: nipValue } });
      if (takenNip) throw new ConflictException(`NIP ${nipValue} sudah terdaftar`);
    }
    let roleId: string | null = null;
    if (dto.positionId) {
      const position = await this.prisma.position.findUnique({ where: { id: dto.positionId } });
      if (!position || !(position as any).isActive) throw new BadRequestException('Position not found or inactive');
      roleId = ((position as any).defaultRoleId as string | null) ?? null;
    }
    const branchIds = dto.branchIds ?? [];
    if (branchIds.length > 0) {
      const branches = await this.prisma.branch.findMany({ where: { id: { in: branchIds } } });
      const found = new Set(branches.filter((b) => (b as any).isActive).map((b) => (b as any).id));
      if (branchIds.some((id) => !found.has(id))) {
        throw new BadRequestException('Branch not found or inactive');
      }
    }
    const contractNumber = await this.generateContractNumber(new Date());
    const primaryBranchId = dto.primaryBranchId ?? branchIds[0] ?? null;
    const out = await this.prisma.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          email: dto.email,
          phone: dto.phone ?? null,
          passwordHash: dto.passwordHash,
          fullName: dto.fullName,
          mustChangePassword: true,
          isActive: true,
          isVerified: false,
        },
      });
      await tx.employee.create({
        data: {
          userId: user.id,
          nip: nipValue,
          branchId: primaryBranchId,
          departmentId: dto.departmentId ?? null,
          divisionId: dto.divisionId ?? null,
          positionId: dto.positionId ?? null,
          hireDate: startDate,
          basicSalary: dto.basicSalary !== undefined && dto.basicSalary !== null ? new Decimal(dto.basicSalary) : null,
          education: dto.education ?? null,
          familyStatus: dto.familyStatus ?? null,
          isActive: true,
        },
      });
      const employee = await tx.employee.findUniqueOrThrow({ where: { userId: user.id } });
      await tx.contract.create({
        data: {
          contractNumber,
          employeeId: employee.id,
          type: dto.type,
          startDate,
          endDate,
          basicSalary: dto.basicSalary !== undefined && dto.basicSalary !== null ? new Decimal(dto.basicSalary) : null,
          positionId: dto.positionId ?? null,
          gradeId: dto.gradeId ?? null,
          divisionId: dto.divisionId ?? null,
          departmentId: dto.departmentId ?? null,
          changeReason: 'initial',
          status: 'draft',
          contractBranches:
            branchIds.length > 0
              ? {
                  create: branchIds.map((branchId) => ({
                    branchId,
                    isPrimary: branchId === primaryBranchId,
                  })),
                }
              : undefined,
        },
      });
      let accessNote: string | undefined;
      if (roleId && primaryBranchId) {
        await tx.userBranch.create({
          data: { userId: user.id, roleId, branchId: primaryBranchId, isPrimary: true },
        });
      } else {
        accessNote = 'Akses outlet belum dibuat (role/penempatan belum lengkap) — lengkapi via menu user';
      }
      return { contractNumber, employeeId: employee.id, userId: user.id, accessNote };
    });
    return out;
  }
}
