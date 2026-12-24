import { BadRequestException } from '@nestjs/common';
import { CoaMappingsService } from './coa-mappings.service';
import { COA_CHART } from '../constants/coa-chart.constant';

/**
 * CoaMappingsService with an in-memory Prisma fake — no database needed.
 */
describe('CoaMappingsService', () => {
  const coas = new Map<string, any>();
  const branches = [
    { id: 'br-1', code: 'BR-001', name: 'IGD Jember', isActive: true },
    { id: 'br-2', code: 'BR-002', name: 'IGD Kalisat', isActive: true },
    { id: 'br-3', code: 'BR-003', name: 'iSaid Jember', isActive: true },
    { id: 'br-4', code: 'BR-004', name: 'Cabang Baru', isActive: true },
    { id: 'br-old', code: 'BR-OLD', name: 'Nonaktif', isActive: false },
  ];
  const mappings = new Map<string, any>();
  let prisma: any;
  let service: CoaMappingsService;

  const mappingKey = (scopeKey: string, key: string) => `${scopeKey}:${key}`;

  beforeEach(() => {
    coas.clear();
    mappings.clear();
    for (const row of COA_CHART) {
      coas.set(row.code, {
        id: `coa-${row.code}`,
        code: row.code,
        name: row.name,
        accountType: row.accountType,
        accountSubType: row.accountSubType,
        isHeader: row.isHeader,
        isActive: true,
      });
    }
    // inactive leaf for negative validation test
    coas.set('9999-001', {
      id: 'coa-inactive',
      code: '9999-001',
      name: 'Inactive',
      accountType: 'EXPENSE',
      accountSubType: 'Beban',
      isHeader: false,
      isActive: false,
    });

    prisma = {
      branch: {
        findMany: jest.fn(async ({ where }: any = {}) => {
          let rows = branches;
          if (where?.isActive !== undefined) {
            rows = rows.filter((b) => b.isActive === where.isActive);
          }
          if (where?.code?.in) {
            rows = rows.filter((b) => where.code.in.includes(b.code));
          }
          if (where?.code && typeof where.code === 'string') {
            rows = rows.filter((b) => b.code === where.code);
          }
          return rows.map(({ id, code, name }) => ({ id, code, name }));
        }),
        findFirst: jest.fn(async ({ where }: any) =>
          branches.find(
            (b) =>
              b.id === where.id &&
              (where.isActive === undefined || b.isActive === where.isActive),
          ) ?? null,
        ),
      },
      chartOfAccount: {
        findFirst: jest.fn(async ({ where }: any) => {
          for (const coa of coas.values()) {
            if (where.id !== undefined && coa.id !== where.id) continue;
            if (where.code !== undefined && coa.code !== where.code) continue;
            if (where.isActive !== undefined && coa.isActive !== where.isActive) continue;
            if (where.isHeader !== undefined && coa.isHeader !== where.isHeader) continue;
            return coa;
          }
          return null;
        }),
      },
      coaMapping: {
        findMany: jest.fn(async ({ where }: any) => {
          const rows = [...mappings.values()].filter((m) =>
            where?.scopeKey?.in ? where.scopeKey.in.includes(m.scopeKey) : true,
          );
          return rows.map((m) => ({
            ...m,
            coa: [...coas.values()].find((c) => c.id === m.coaId) ?? null,
          }));
        }),
        findFirst: jest.fn(async ({ where }: any) => {
          for (const m of mappings.values()) {
            if (where.mappingKey !== undefined && m.mappingKey !== where.mappingKey) continue;
            if (where.scopeKey !== undefined && m.scopeKey !== where.scopeKey) continue;
            return m;
          }
          return null;
        }),
        upsert: jest.fn(async ({ where, create, update }: any) => {
          const { mappingKey: key, scopeKey } = where.mappingKey_scopeKey;
          const existing = mappings.get(mappingKey(scopeKey, key));
          const row = existing
            ? { ...existing, ...update }
            : { id: `map-${mappings.size + 1}`, ...create };
          mappings.set(mappingKey(scopeKey, key), row);
          return row;
        }),
      },
    };
    service = new CoaMappingsService(prisma);
  });

  it('returns global + all active branches even when mappings are missing', async () => {
    const result = await service.getMappings();
    expect(result.global).toHaveLength(0);
    expect(result.branches).toHaveLength(4);
    expect(result.branches.map((b: any) => b.branchCode)).toEqual([
      'BR-001',
      'BR-002',
      'BR-003',
      'BR-004',
    ]);
    const newBranch = result.branches.find((b: any) => b.branchCode === 'BR-004')!;
    expect(newBranch.mappings).toEqual({
      CASH_SPP: null,
      CASH_SRV: null,
      BANK_SPP: null,
      BANK_SRV: null,
      PETTY_CASH: null,
    });
  });

  it('validates active non-header leaf + allowed account type and upserts', async () => {
    await service.updateMappings(
      {
        items: [
          { mappingKey: 'COGS', branchId: null, coaId: 'coa-5100-002' },
          { mappingKey: 'CASH_SPP', branchId: 'br-1', coaId: 'coa-1101-001' },
        ],
      },
      'user-1',
    );
    expect(mappings.get(mappingKey('GLOBAL', 'COGS')).coaId).toBe('coa-5100-002');
    expect(mappings.get(mappingKey('GLOBAL', 'COGS')).updatedBy).toBe('user-1');
    expect(mappings.get(mappingKey('br-1', 'CASH_SPP')).coaId).toBe('coa-1101-001');

    await expect(
      service.updateMappings({
        items: [{ mappingKey: 'COGS', coaId: 'coa-4100-001' }],
      }),
    ).rejects.toBeInstanceOf(BadRequestException);

    await expect(
      service.updateMappings({
        items: [{ mappingKey: 'COGS', coaId: 'coa-1100' }],
      }),
    ).rejects.toBeInstanceOf(BadRequestException);

    await expect(
      service.updateMappings({
        items: [{ mappingKey: 'COGS', coaId: 'coa-inactive' }],
      }),
    ).rejects.toBeInstanceOf(BadRequestException);

    await expect(
      service.updateMappings({
        items: [{ mappingKey: 'UNKNOWN_KEY', coaId: 'coa-5100-001' }],
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('reset restores default coaIds and fields', async () => {
    await service.resetMappings('seed-user');
    expect(mappings.size).toBe(38);
    expect(mappings.get(mappingKey('GLOBAL', 'COGS')).coaId).toBe('coa-5100-001');
    expect(mappings.get(mappingKey('GLOBAL', 'SALARY_PAYABLE')).coaId).toBe('coa-2100-005');
    expect(mappings.get(mappingKey('br-2', 'CASH_SPP')).coaId).toBe('coa-1101-001');
    expect(mappings.get(mappingKey('br-3', 'BANK_SRV')).coaId).toBe('coa-1102-006');

    // Admin override then reset -> default restored
    await service.updateMappings({
      items: [{ mappingKey: 'COGS', coaId: 'coa-5100-003' }],
    });
    expect(mappings.get(mappingKey('GLOBAL', 'COGS')).coaId).toBe('coa-5100-003');
    await service.resetMappings('user-2');
    expect(mappings.get(mappingKey('GLOBAL', 'COGS')).coaId).toBe('coa-5100-001');
  });
});
