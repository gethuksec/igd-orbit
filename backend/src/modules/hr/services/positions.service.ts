import {
  Injectable,
  NotFoundException,
  ConflictException,
  BadRequestException,
} from '@nestjs/common';
import { PrismaService } from '../../../shared/services/prisma.service';
import { CreatePositionDto } from '../dto/create-position.dto';
import { UpdatePositionDto } from '../dto/update-position.dto';
import { randomBytes } from 'crypto';
import { buildPerWordSearch } from '../../../shared/services/search.utils';

/**
 * Positions Service (IGDERP-277, pivot IGDERP-380)
 * Job-title master — replaces Employee.position free text.
 * One row per title; allowed grade rungs live on the position_grades pivot
 * (staff G1-G6, L0-L5 G1 only). Contracts snapshot the chosen rung in
 * gradeId and validate it against the pivot — no positionId remap.
 */
export const STAFF_RANK = 6;

@Injectable()
export class PositionsService {
  constructor(private prisma: PrismaService) {}

  private pivotSelect = {
    select: {
      isActive: true,
      grade: { select: { id: true, code: true, name: true, rank: true } },
    },
    orderBy: { grade: { rank: 'asc' as const } },
  };

  private include = {
    division: { select: { id: true, code: true, name: true } },
    department: { select: { id: true, code: true, name: true } },
    parentPosition: { select: { id: true, code: true, name: true, rank: true } },
    positionGrades: this.pivotSelect as any,
    defaultRole: { select: { id: true, code: true, name: true } },
    defaultShift: { select: { id: true, code: true, name: true, clockIn: true, clockOut: true } },
    _count: { select: { employees: true } },
  };

  async findAll() {
    const positions = await (this.prisma as any).position.findMany({
      where: { isActive: true, deletedAt: null },
      include: this.include,
      orderBy: [{ rank: 'asc' }, { name: 'asc' }],
    });
    return { data: positions, total: positions.length };
  }

  async findAllPaginated(
    page: number,
    limit: number,
    search?: string,
    rank?: number,
    includeInactive?: boolean,
    status?: string,
  ) {
    const skip = (page - 1) * limit;
    const where: any = { deletedAt: null };
    if (status === 'active') {
      where.isActive = true;
    } else if (status === 'inactive') {
      where.isActive = false;
    } else if (status === 'all') {
      // Show all live records - no isActive filter
    } else if (!includeInactive) {
      where.isActive = true;
    }
    if (search) {
      where.AND = buildPerWordSearch(search, [
        'name',
        'code',
      ]);
    }
    if (rank !== undefined) {
      where.rank = rank;
    }
    const [positions, total] = await Promise.all([
      (this.prisma as any).position.findMany({
        where,
        skip,
        take: limit,
        include: this.include,
        orderBy: [{ rank: 'asc' }, { name: 'asc' }],
      }),
      (this.prisma as any).position.count({ where }),
    ]);
    return {
      data: positions,
      meta: { page, limit, total, totalPages: Math.ceil(total / limit) },
    };
  }

  async findById(id: string) {
    const position = await (this.prisma as any).position.findFirst({
      where: { id, deletedAt: null },
      include: {
        ...this.include,
        employees: { select: { id: true, nip: true }, take: 50 },
      },
    });
    if (!position) {
      throw new NotFoundException('Position not found');
    }
    return position;
  }

  /**
   * Grades available for a position (IGDERP-301 matrix, IGDERP-380 pivot).
   * `grades` = active pivot rungs (the only grades a contract may use).
   * `rungs` = every active grade with its pivot state (for the Grade matrix).
   * `positions` stays as an empty legacy field — one title is one row now.
   */
  async getGradesByPosition(positionId: string) {
    const db = this.prisma as any;
    const position = await db.position.findFirst({
      where: { id: positionId, deletedAt: null },
    });
    if (!position) {
      throw new NotFoundException('Position not found');
    }
    const [pivots, grades] = await Promise.all([
      db.positionGrade.findMany({
        where: { positionId },
        include: { grade: true },
      }),
      db.grade.findMany({
        where: { isActive: true, deletedAt: null },
        orderBy: { rank: 'asc' },
      }),
    ]);
    const pivotByGrade = new Map(pivots.map((p: any) => [p.gradeId, p]));
    return {
      positionId: position.id,
      titleCode: position.code,
      rank: position.rank,
      grades: pivots
        .filter((p: any) => p.isActive && p.grade?.isActive)
        .map((p: any) => p.grade)
        .sort((a: any, b: any) => a.rank - b.rank),
      rungs: grades.map((g: any) => ({
        ...g,
        allowed: pivotByGrade.has(g.id),
        active: (pivotByGrade.get(g.id) as any)?.isActive ?? false,
      })),
      positions: [],
    };
  }

  /**
   * Replace the allowed rung set (Grade matrix toggle).
   * Staff: any non-empty subset of active grades. Non-staff: G1 only.
   */
  async updateGrades(positionId: string, gradeIds: string[]) {
    const db = this.prisma as any;
    const position = await db.position.findFirst({
      where: { id: positionId, deletedAt: null },
    });
    if (!position) {
      throw new NotFoundException('Position not found');
    }
    const uniqueIds = [...new Set(gradeIds)];
    if (uniqueIds.length === 0) {
      throw new BadRequestException('A title must allow at least one grade');
    }
    const grades = await db.grade.findMany({
      where: { id: { in: uniqueIds }, deletedAt: null },
    });
    if (grades.length !== uniqueIds.length) {
      throw new BadRequestException('Grade not found');
    }
    const inactive = grades.filter((g: any) => !g.isActive);
    if (inactive.length > 0) {
      throw new BadRequestException(`Grade ${inactive[0].code} is inactive`);
    }
    if (position.rank !== STAFF_RANK) {
      const onlyG1 =
        uniqueIds.length === 1 && grades[0].code === 'G1';
      if (!onlyG1) {
        throw new BadRequestException('Non-staff titles allow G1 only');
      }
    }
    await db.$transaction([
      db.positionGrade.updateMany({
        where: { positionId, gradeId: { notIn: uniqueIds } },
        data: { isActive: false },
      }),
      ...uniqueIds.map((gradeId: string) =>
        db.positionGrade.upsert({
          where: { positionId_gradeId: { positionId, gradeId } },
          update: { isActive: true },
          create: { positionId, gradeId, isActive: true },
        }),
      ),
    ]);
    return this.findById(positionId);
  }

  /**
   * N+1 guard: parent must exist + be active, must not be self, must sit
   * higher (numerically smaller rank), and must not create a cycle.
   */
  private async assertParentRule(selfId: string | null, parentId: string | null | undefined, rank: number) {
    if (!parentId) return; // null = top of chain (MU) or unchanged on update
    if (selfId && parentId === selfId) {
      throw new BadRequestException('A position cannot be its own atasan (N+1)');
    }
    const parent = await (this.prisma as any).position.findFirst({
      where: { id: parentId, deletedAt: null },
    });
    if (!parent || !parent.isActive) {
      throw new BadRequestException('Parent position not found or inactive');
    }
    if (parent.rank >= rank) {
      throw new BadRequestException('Atasan (N+1) must sit higher than the title (smaller rank number)');
    }
    // Walk the ancestors; the chain must never loop back to self.
    const seen = new Set<string>();
    let cursor: string | null = parent.parentPositionId ?? null;
    for (let depth = 0; depth < 25 && cursor; depth++) {
      if (selfId && cursor === selfId) {
        throw new BadRequestException('Atasan (N+1) would create a reporting cycle');
      }
      if (seen.has(cursor)) break;
      seen.add(cursor);
      const next = await (this.prisma as any).position.findFirst({
        where: { id: cursor, deletedAt: null },
        select: { parentPositionId: true },
      });
      cursor = (next?.parentPositionId as string | null) ?? null;
    }
  }

  private async assertRefsExist(dto: { divisionId?: string | null; departmentId?: string | null; defaultRoleId?: string | null; defaultShiftId?: string | null }) {
    const db = this.prisma as any;
    if (dto.divisionId) {
      const division = await db.division.findFirst({
        where: { id: dto.divisionId, deletedAt: null },
      });
      if (!division || !division.isActive) {
        throw new BadRequestException('Division not found or inactive');
      }
    }
    if (dto.departmentId) {
      const department = await db.department.findFirst({
        where: { id: dto.departmentId, deletedAt: null },
      });
      if (!department || !department.isActive) {
        throw new BadRequestException('Department not found or inactive');
      }
    }
    if (dto.defaultRoleId) {
      const role = await db.role.findFirst({
        where: { id: dto.defaultRoleId, deletedAt: null },
      });
      if (!role || !role.isActive) {
        throw new BadRequestException('Role not found or inactive');
      }
    }
    if (dto.defaultShiftId) {
      const shift = await db.shift.findFirst({
        where: { id: dto.defaultShiftId, deletedAt: null },
      });
      if (!shift) {
        throw new BadRequestException('Shift not found or inactive');
      }
    }
  }

  /** Default rung set for a new title: staff G1-G6, non-staff G1. */
  private async defaultRungGradeIds(rank: number): Promise<string[]> {
    const db = this.prisma as any;
    if (rank === STAFF_RANK) {
      const grades = await db.grade.findMany({
        where: { isActive: true, deletedAt: null },
        orderBy: { rank: 'asc' },
      });
      return grades.map((g: any) => g.id);
    }
    const g1 = await db.grade.findFirst({
      where: { code: 'G1', deletedAt: null },
    });
    if (!g1 || !g1.isActive) {
      throw new BadRequestException('Grade G1 not found or inactive');
    }
    return [g1.id];
  }

  async create(dto: CreatePositionDto) {
    const db = this.prisma as any;
    const code = dto.code ?? (await this.generateCode());
    const existing = await db.position.findFirst({
      where: { code, deletedAt: null },
    });
    if (existing) {
      throw new ConflictException('Position code already exists');
    }
    await this.assertParentRule(null, (dto as any).parentPositionId, dto.rank);
    await this.assertRefsExist(dto);
    const created = await db.position.create({
      data: {
        code,
        name: dto.name,
        rank: dto.rank,
        divisionId: dto.divisionId,
        departmentId: dto.departmentId,
        parentPositionId: (dto as any).parentPositionId ?? null,
        minSalary: dto.minSalary ?? null,
        defaultRoleId: dto.defaultRoleId,
        defaultShiftId: (dto as any).defaultShiftId ?? null,
        isActive: dto.isActive ?? true,
        // IGDERP-393: picker eligibility flags
        showOnPosPicker: dto.showOnPosPicker ?? false,
        showOnSrPicker: dto.showOnSrPicker ?? false,
        showOnTechnicianPicker: dto.showOnTechnicianPicker ?? false,
        showOnStockRequestPicker: dto.showOnStockRequestPicker ?? false,
      },
    });
    const rungIds = await this.defaultRungGradeIds(dto.rank);
    await db.positionGrade.createMany({
      data: rungIds.map((gradeId: string) => ({
        positionId: created.id,
        gradeId,
        isActive: true,
      })),
      skipDuplicates: true,
    });
    return this.findById(created.id);
  }

  async update(id: string, dto: UpdatePositionDto) {
    const db = this.prisma as any;
    const existing = await db.position.findFirst({
      where: { id, deletedAt: null },
    });
    if (!existing) {
      throw new NotFoundException('Position not found');
    }
    const rank = dto.rank ?? existing.rank;
    const parentPositionId =
      (dto as any).parentPositionId !== undefined
        ? ((dto as any).parentPositionId as string | null)
        : undefined;
    await this.assertParentRule(id, parentPositionId, rank);
    await this.assertRefsExist(dto);
    return db.position.update({
      where: { id },
      data: {
        name: dto.name,
        rank: dto.rank,
        divisionId: dto.divisionId !== undefined ? dto.divisionId : undefined,
        departmentId: dto.departmentId !== undefined ? dto.departmentId : undefined,
        parentPositionId: parentPositionId !== undefined ? parentPositionId : undefined,
        minSalary: dto.minSalary !== undefined ? dto.minSalary : undefined,
        defaultRoleId: dto.defaultRoleId !== undefined ? dto.defaultRoleId : undefined,
        defaultShiftId: (dto as any).defaultShiftId !== undefined ? (dto as any).defaultShiftId : undefined,
        isActive: dto.isActive,
        // IGDERP-393: picker eligibility flags
        showOnPosPicker: dto.showOnPosPicker,
        showOnSrPicker: dto.showOnSrPicker,
        showOnTechnicianPicker: dto.showOnTechnicianPicker,
        showOnStockRequestPicker: dto.showOnStockRequestPicker,
      },
      include: this.include,
    });
  }

  async remove(id: string) {
    const db = this.prisma as any;
    const existing = await db.position.findFirst({
      where: { id, deletedAt: null },
      include: {
        _count: {
          select: { employees: { where: { deletedAt: null } } },
        },
      },
    });
    if (!existing) {
      throw new NotFoundException('Position not found');
    }
    if (existing._count.employees > 0) {
      throw new BadRequestException(
        'Cannot deactivate position with employees attached — move them first',
      );
    }
    const n1Children = await db.position.count({
      where: { parentPositionId: id, isActive: true, deletedAt: null },
    });
    if (n1Children > 0) {
      throw new BadRequestException(
        'Cannot deactivate position while it is the atasan (N+1) of other active titles — reassign their N+1 first',
      );
    }
    await db.position.update({
      where: { id },
      data: { isActive: false, deletedAt: new Date() },
    });
  }

  private async generateCode(): Promise<string> {
    const db = this.prisma as any;
    for (let i = 0; i < 10; i++) {
      const code = `POS-${randomBytes(4).toString('hex').toUpperCase()}`;
      const existing = await db.position.findFirst({
        where: { code, deletedAt: null },
      });
      if (!existing) return code;
    }
    throw new BadRequestException('Failed to generate unique code after multiple attempts');
  }
}
