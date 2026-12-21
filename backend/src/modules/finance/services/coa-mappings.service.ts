import { BadRequestException, Injectable } from '@nestjs/common';
import { PrismaService } from '../../../shared/services/prisma.service';
import {
  BRANCH_MAPPING_KEYS,
  BranchMappingKey,
  DEFAULT_GLOBAL_COA_MAPPINGS,
  DEFAULT_BRANCH_COA_MAPPINGS,
  CoaMappingDefault,
} from '../constants/coa-chart.constant';
import {
  UpdateCoaMappingItemDto,
  UpdateCoaMappingsDto,
} from '../dto/update-coa-mappings.dto';

@Injectable()
export class CoaMappingsService {
  constructor(private prisma: PrismaService) {}

  /**
   * Return all global mappings and every active branch (even branches with no
   * mappings yet), with the 5 branch keys explicitly present (null if missing).
   */
  async getMappings() {
    const branches = await this.prisma.branch.findMany({
      where: { isActive: true },
      select: { id: true, code: true, name: true },
      orderBy: { code: 'asc' },
    });

    const scopeKeys = ['GLOBAL', ...branches.map((b) => b.id)];
    const mappings = await this.prisma.coaMapping.findMany({
      where: { scopeKey: { in: scopeKeys } },
      include: { coa: true },
      orderBy: [{ module: 'asc' }, { mappingKey: 'asc' }],
    });

    const global = mappings.filter((m) => m.scopeKey === 'GLOBAL');
    const branchRows = branches.map((branch) => {
      const record = {} as Record<BranchMappingKey, (typeof mappings)[number] | null>;
      for (const key of BRANCH_MAPPING_KEYS) {
        record[key] =
          mappings.find(
            (m) =>
              m.mappingKey === key &&
              (m.scopeKey === branch.id || m.branchId === branch.id),
          ) ?? null;
      }
      return {
        branchId: branch.id,
        branchCode: branch.code,
        branchName: branch.name,
        mappings: record,
      };
    });

    return { global, branches: branchRows };
  }

  /**
   * Update one or more mappings (global when branchId is null/omitted).
   * Rejects inactive/header accounts and account types not allowed for the key.
   */
  async updateMappings(dto: UpdateCoaMappingsDto, userId?: string) {
    for (const item of dto.items) {
      await this.upsertMapping(item, userId);
    }
    return this.getMappings();
  }

  /**
   * Reset all default mappings back to the seeded defaults.
   */
  async resetMappings(userId?: string) {
    const branches = await this.prisma.branch.findMany({
      where: { code: { in: Object.keys(DEFAULT_BRANCH_COA_MAPPINGS) } },
      select: { id: true, code: true },
    });
    const branchByCode = new Map(branches.map((b) => [b.code, b.id]));

    const entries: Array<{
      scopeKey: string;
      branchId: string | null;
      def: CoaMappingDefault;
    }> = DEFAULT_GLOBAL_COA_MAPPINGS.map((def) => ({
      scopeKey: 'GLOBAL',
      branchId: null,
      def,
    }));
    for (const [branchCode, defs] of Object.entries(DEFAULT_BRANCH_COA_MAPPINGS)) {
      const branchId = branchByCode.get(branchCode);
      if (!branchId) continue;
      for (const def of defs) {
        entries.push({ scopeKey: branchId, branchId, def });
      }
    }

    for (const { scopeKey, branchId, def } of entries) {
      const coa = await this.prisma.chartOfAccount.findFirst({
        where: { code: def.coaCode, isActive: true, isHeader: false },
      });
      if (!coa) {
        throw new BadRequestException(
          `Akun CoA default ${def.coaCode} untuk mapping ${def.mappingKey} tidak ditemukan atau tidak aktif`,
        );
      }
      await this.prisma.coaMapping.upsert({
        where: {
          mappingKey_scopeKey: { mappingKey: def.mappingKey, scopeKey },
        },
        update: {
          module: def.module,
          label: def.label,
          description: def.description ?? null,
          branchId,
          coaId: coa.id,
          allowedAccountTypes: def.allowedAccountTypes,
          isSystem: true,
          updatedBy: userId ?? null,
        },
        create: {
          mappingKey: def.mappingKey,
          scopeKey,
          module: def.module,
          label: def.label,
          description: def.description ?? null,
          branchId,
          coaId: coa.id,
          allowedAccountTypes: def.allowedAccountTypes,
          isSystem: true,
          updatedBy: userId ?? null,
        },
      });
    }

    return this.getMappings();
  }

  private async upsertMapping(
    item: UpdateCoaMappingItemDto,
    userId?: string,
  ) {
    const branchId = item.branchId ?? null;
    const scopeKey = branchId ?? 'GLOBAL';

    if (branchId) {
      const branch = await this.prisma.branch.findFirst({
        where: { id: branchId, isActive: true },
      });
      if (!branch) {
        throw new BadRequestException('Cabang tidak ditemukan atau tidak aktif');
      }
    }

    const existing = await this.prisma.coaMapping.findFirst({
      where: { mappingKey: item.mappingKey, scopeKey },
    });
    const defaults = this.allDefaults();
    const defaultDef = defaults.find((d) => d.mappingKey === item.mappingKey);
    const allowedAccountTypes =
      existing?.allowedAccountTypes?.length
        ? existing.allowedAccountTypes
        : defaultDef?.allowedAccountTypes;
    if (!allowedAccountTypes?.length) {
      throw new BadRequestException(
        `Mapping key ${item.mappingKey} tidak dikenal`,
      );
    }

    const coa = await this.prisma.chartOfAccount.findFirst({
      where: { id: item.coaId, isActive: true, isHeader: false },
    });
    if (!coa) {
      throw new BadRequestException(
        'Akun CoA tidak ditemukan, tidak aktif, atau merupakan akun header',
      );
    }
    if (!allowedAccountTypes.includes(coa.accountType)) {
      throw new BadRequestException(
        `Tipe akun ${coa.accountType} tidak diizinkan untuk mapping ${item.mappingKey}`,
      );
    }

    const module = existing?.module ?? defaultDef?.module ?? 'CUSTOM';
    const label = existing?.label ?? defaultDef?.label ?? item.mappingKey;
    const description = existing?.description ?? defaultDef?.description ?? null;
    const isSystem = existing?.isSystem ?? true;

    await this.prisma.coaMapping.upsert({
      where: {
        mappingKey_scopeKey: { mappingKey: item.mappingKey, scopeKey },
      },
      update: {
        coaId: item.coaId,
        updatedBy: userId ?? null,
      },
      create: {
        mappingKey: item.mappingKey,
        scopeKey,
        module,
        label,
        description,
        branchId,
        coaId: item.coaId,
        allowedAccountTypes,
        isSystem,
        updatedBy: userId ?? null,
      },
    });
  }

  private allDefaults(): CoaMappingDefault[] {
    return [
      ...DEFAULT_GLOBAL_COA_MAPPINGS,
      ...Object.values(DEFAULT_BRANCH_COA_MAPPINGS).flat(),
    ];
  }
}
