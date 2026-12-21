import {
  BadRequestException,
  ConflictException,
  Injectable,
} from '@nestjs/common';
import { PrismaService } from '../../../shared/services/prisma.service';
import { CreateCoaAccountDto } from '../dto/create-coa-account.dto';
import {
  COA_CHART,
  LEGACY_COA_CODES,
  DEFAULT_GLOBAL_COA_MAPPINGS,
  DEFAULT_BRANCH_COA_MAPPINGS,
} from '../constants/coa-chart.constant';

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
        isHeader: false,
        isActive: true,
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
   * Get all active accounts
   */
  async findAll() {
    return this.prisma.chartOfAccount.findMany({
      where: { isActive: true },
      include: {
        parent: true,
        children: {
          where: { isActive: true },
        },
      },
      orderBy: { code: 'asc' },
    });
  }

  /**
   * Get account by ID
   */
  async findById(id: string) {
    return this.prisma.chartOfAccount.findUnique({
      where: { id },
      include: {
        parent: true,
        children: {
          where: { isActive: true },
        },
      },
    });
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

