import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../../../shared/services/prisma.service';
import { CreateCoaAccountDto } from '../dto/create-coa-account.dto';
import { UpdateCoaAccountDto } from '../dto/update-coa-account.dto';
import {
  COA_CHART,
  LEGACY_COA_CODES,
  DEFAULT_GLOBAL_COA_MAPPINGS,
  DEFAULT_BRANCH_COA_MAPPINGS,
} from '../constants/coa-chart.constant';

const PERMANENT_COA_CODES = new Set(COA_CHART.map((row) => row.code));

@Injectable()
export class ChartOfAccountsService {
  constructor(private prisma: PrismaService) {}

  /**
   * Seed Chart of Accounts with complete structure
   */
  async seedChartOfAccounts() {
    const results = [];
    const savedByCode = new Map<string, string>();

    for (const item of COA_CHART) {
      const existing = await this.prisma.chartOfAccount.findUnique({
        where: { code: item.code },
      });

      if (!existing) {
        const created = await this.prisma.chartOfAccount.create({
          data: {
            code: item.code,
            name: item.name,
            accountType: item.accountType,
            accountSubType: item.accountSubType ?? null,
            parentId: null,
            isHeader: item.isHeader,
            isActive: true,
            description: item.description,
          },
        });
        savedByCode.set(item.code, created.id);
        results.push({ action: 'created', code: item.code, name: item.name });
      } else {
        await this.prisma.chartOfAccount.update({
          where: { code: item.code },
          data: {
            name: item.name,
            accountType: item.accountType,
            accountSubType: item.accountSubType ?? null,
            isHeader: item.isHeader,
            isActive: true,
            parentId: null,
            description: item.description ?? null,
          },
        });
        savedByCode.set(item.code, existing.id);
        results.push({ action: 'updated', code: item.code, name: item.name });
      }
    }

    // Second pass: wire parents by code (chart is ordered parents-first).
    for (const item of COA_CHART) {
      if (!item.parentCode) continue;
      const parentId = savedByCode.get(item.parentCode);
      if (!parentId) continue;
      await this.prisma.chartOfAccount.update({
        where: { code: item.code },
        data: { parentId },
      });
    }

    // Retire legacy chart rows (never delete — posted journals reference them).
    const retired = await this.prisma.chartOfAccount.updateMany({
      where: { code: { in: LEGACY_COA_CODES }, isActive: true },
      data: { isActive: false },
    });
    results.push({ action: 'retired-legacy', count: retired.count });

    // Seed CoA mappings (22 global + 5 per known branch). Update fields but
    // never overwrite coaId so admin overrides survive reseeds.
    const branches = await this.prisma.branch.findMany({
      where: { code: { in: Object.keys(DEFAULT_BRANCH_COA_MAPPINGS) } },
      select: { id: true, code: true },
    });
    const branchByCode = new Map(branches.map((b) => [b.code, b.id]));
    const mappingSeeds: Array<{
      scopeKey: string;
      branchId: string | null;
      def: (typeof DEFAULT_GLOBAL_COA_MAPPINGS)[number];
    }> = DEFAULT_GLOBAL_COA_MAPPINGS.map((def) => ({
      scopeKey: 'GLOBAL',
      branchId: null,
      def,
    }));
    for (const [branchCode, defs] of Object.entries(DEFAULT_BRANCH_COA_MAPPINGS)) {
      const branchId = branchByCode.get(branchCode);
      if (!branchId) continue;
      for (const def of defs) {
        mappingSeeds.push({ scopeKey: branchId, branchId, def });
      }
    }
    for (const { scopeKey, branchId, def } of mappingSeeds) {
      const coaId = savedByCode.get(def.coaCode);
      if (!coaId) continue;
      await this.prisma.coaMapping.upsert({
        where: {
          mappingKey_scopeKey: { mappingKey: def.mappingKey, scopeKey },
        },
        update: {
          label: def.label,
          module: def.module,
          description: def.description ?? null,
          allowedAccountTypes: def.allowedAccountTypes,
          isSystem: true,
        },
        create: {
          mappingKey: def.mappingKey,
          scopeKey,
          module: def.module,
          label: def.label,
          description: def.description ?? null,
          branchId,
          coaId,
          allowedAccountTypes: def.allowedAccountTypes,
          isSystem: true,
        },
      });
    }

    return results;
  }

  /**
   * Create a new transaction account under a header parent.
   */
  async createAccount(dto: CreateCoaAccountDto) {
    const parent = await this.prisma.chartOfAccount.findUnique({
      where: { id: dto.parent_id },
    });
    if (!parent) {
      throw new BadRequestException('Parent account not found');
    }
    if (!parent.isHeader) {
      throw new BadRequestException('Parent account must be a header account');
    }

    const code = dto.code.trim();
    const name = dto.name.trim();
    const description = dto.description?.trim();

    const existing = await this.prisma.chartOfAccount.findUnique({
      where: { code },
    });
    if (existing) {
      throw new ConflictException(`Account with code ${code} already exists`);
    }

    return this.prisma.chartOfAccount.create({
      data: {
        code,
        name,
        accountType: parent.accountType,
        accountSubType: parent.accountSubType,
        parentId: parent.id,
        isHeader: dto.is_header ?? false,
        isActive: dto.is_active ?? true,
        description,
      },
    });
  }

  /**
   * Compute the next child account code under a header parent.
   */
  async getNextCode(parentId: string) {
    const parent = await this.prisma.chartOfAccount.findUnique({
      where: { id: parentId },
    });
    if (!parent) {
      throw new BadRequestException('Parent account not found');
    }
    if (!parent.isHeader) {
      throw new BadRequestException('Parent account must be a header account');
    }

    const children = await this.prisma.chartOfAccount.findMany({
      where: { parentId: parent.id },
    });
    const prefix = `${parent.code}-`;
    let max = 0;
    for (const child of children) {
      if (!child.code.startsWith(prefix)) continue;
      const rest = child.code.slice(prefix.length);
      if (!/^\d+$/.test(rest)) continue;
      const numeric = Number(rest);
      if (numeric > max) max = numeric;
    }
    const suffix = String(max + 1).padStart(3, '0');
    return { prefix, suffix, fullCode: prefix + suffix };
  }

  /**
   * Enrich accounts with mutation, mapping, and audit metadata in batches.
   */
  private async enrichAccounts<T extends { id: string; code: string; updatedAt?: any }>(
    accounts: T[],
  ) {
    if (!accounts.length) return [];
    const ids = accounts.map((acc) => acc.id);

    const mutatedSet = new Set<string>();
    if (typeof (this.prisma as any).journalEntryLine?.groupBy === 'function') {
      const grouped = await this.prisma.journalEntryLine.groupBy({
        by: ['accountId'],
        where: {
          accountId: { in: ids },
          journalEntry: { status: { in: ['posted', 'locked'] } },
        },
        _count: { _all: true },
      });
      for (const row of grouped ?? []) {
        mutatedSet.add(row.accountId);
      }
    }

    const mappedSet = new Set<string>();
    if (typeof (this.prisma as any).coaMapping?.findMany === 'function') {
      const mappings = await this.prisma.coaMapping.findMany({
        where: { coaId: { in: ids } },
        select: { coaId: true },
        distinct: ['coaId'],
      });
      for (const row of mappings ?? []) {
        mappedSet.add(row.coaId);
      }
    }

    const auditMap = new Map<string, { actorName: string | null; createdAt: Date }>();
    if (typeof (this.prisma as any).auditLog?.findMany === 'function') {
      const audits = await this.prisma.auditLog.findMany({
        where: {
          module: 'chart-of-accounts',
          entityId: { in: ids },
          success: true,
        },
        orderBy: { createdAt: 'desc' },
        distinct: ['entityId'],
        select: { entityId: true, actorName: true, createdAt: true },
      });
      for (const row of audits ?? []) {
        if (row.entityId) {
          auditMap.set(row.entityId, {
            actorName: row.actorName ?? null,
            createdAt: row.createdAt,
          });
        }
      }
    }

    return accounts.map((acc) => {
      const audit = auditMap.get(acc.id);
      return {
        ...acc,
        isPermanent: PERMANENT_COA_CODES.has(acc.code),
        hasMutation: mutatedSet.has(acc.id),
        isMapped: mappedSet.has(acc.id),
        editedByName: audit?.actorName ?? null,
        editedAt: audit?.createdAt ?? acc.updatedAt,
      };
    });
  }

  /**
   * Get accounts (active by default; optionally include inactive)
   */
  async findAll(includeInactive = false) {
    const accounts = await this.prisma.chartOfAccount.findMany({
      where: {
        ...(includeInactive ? {} : { isActive: true }),
        code: { notIn: LEGACY_COA_CODES },
      },
      include: {
        parent: true,
        children: {
          where: includeInactive
            ? { code: { notIn: LEGACY_COA_CODES } }
            : { isActive: true, code: { notIn: LEGACY_COA_CODES } },
        },
      },
      orderBy: { code: 'asc' },
    });
    return this.enrichAccounts(accounts);
  }

  /**
   * Get account by ID
   */
  async findById(id: string) {
    const account = await this.prisma.chartOfAccount.findUnique({
      where: { id },
      include: {
        parent: true,
        children: {
          where: { isActive: true },
        },
      },
    });
    if (!account) return null;
    const [enriched] = await this.enrichAccounts([account]);
    return enriched;
  }

  /**
   * Update an existing account with structural guards.
   */
  async updateAccount(id: string, dto: UpdateCoaAccountDto) {
    const account = await this.prisma.chartOfAccount.findUnique({
      where: { id },
    });
    if (!account) {
      throw new NotFoundException('Account not found');
    }

    const isPermanent = PERMANENT_COA_CODES.has(account.code);
    const hasMutation =
      (await this.prisma.journalEntryLine.count({
        where: {
          accountId: id,
          journalEntry: { status: { in: ['posted', 'locked'] } },
        },
      })) > 0;
    const isMapped =
      (await this.prisma.coaMapping.count({
        where: { coaId: id },
      })) > 0;
    const lockedStructure = isPermanent || hasMutation || account.isHeader;

    const data: Record<string, any> = {};

    if (dto.code !== undefined) {
      const nextCode = dto.code.trim();
      if (!nextCode) {
        throw new BadRequestException('Account code cannot be empty');
      }
      if (nextCode !== account.code) {
        if (lockedStructure) {
          throw new BadRequestException(
            'Kode akun tidak dapat diubah untuk akun permanen, header, atau yang sudah mengalami mutasi',
          );
        }
        const existing = await this.prisma.chartOfAccount.findUnique({
          where: { code: nextCode },
        });
        if (existing) {
          throw new ConflictException(`Account with code ${nextCode} already exists`);
        }
        data.code = nextCode;
      }
    }

    if (dto.parent_id !== undefined && dto.parent_id !== account.parentId) {
      if (lockedStructure) {
        throw new BadRequestException(
          'Induk/jenis akun tidak dapat diubah untuk akun permanen, header, atau yang sudah mengalami mutasi',
        );
      }
      const parent = await this.prisma.chartOfAccount.findUnique({
        where: { id: dto.parent_id },
      });
      if (!parent) {
        throw new BadRequestException('Parent account not found');
      }
      if (parent.id === account.id) {
        throw new BadRequestException('Account cannot be its own parent');
      }
      if (!parent.isHeader) {
        throw new BadRequestException('Parent account must be a header account');
      }
      if (!parent.isActive) {
        throw new BadRequestException('Parent account is inactive');
      }
      data.parentId = parent.id;
      data.accountType = parent.accountType;
      data.accountSubType = parent.accountSubType;
    }

    if (dto.is_active === false && account.isActive) {
      if (isMapped) {
        throw new BadRequestException(
          'Akun sedang digunakan pada Mapping CoA dan tidak dapat dinonaktifkan',
        );
      }
      if (account.isHeader) {
        const activeChildren = await this.prisma.chartOfAccount.count({
          where: { parentId: id, isActive: true },
        });
        if (activeChildren > 0) {
          throw new BadRequestException('Akun header masih memiliki sub-akun aktif');
        }
      }
    }

    if (dto.name !== undefined) {
      const nextName = dto.name.trim();
      if (!nextName) {
        throw new BadRequestException('Account name cannot be empty');
      }
      data.name = nextName;
    }

    if (dto.description !== undefined) {
      data.description =
        dto.description === null ? null : dto.description.trim() || null;
    }

    if (dto.is_active !== undefined) {
      data.isActive = dto.is_active;
    }

    await this.prisma.chartOfAccount.update({
      where: { id },
      data,
    });
    return this.findById(id);
  }

  /**
   * Get account by code
   */
  async findByCode(code: string) {
    return this.prisma.chartOfAccount.findUnique({
      where: { code },
    });
  }

  /**
   * Get accounts by type
   */
  async findByType(accountType: string) {
    return this.prisma.chartOfAccount.findMany({
      where: {
        accountType,
        isActive: true,
        isHeader: false, // Only return transaction accounts
      },
      orderBy: { code: 'asc' },
    });
  }
}

