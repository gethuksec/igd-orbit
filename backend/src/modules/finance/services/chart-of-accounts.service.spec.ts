import { BadRequestException, ConflictException } from '@nestjs/common';
import { ChartOfAccountsService } from './chart-of-accounts.service';

/**
 * COA_IGD_Group (2026-12-07): pins the seeded chart so a future edit that
 * drops/renames an account (or breaks parent wiring) fails loudly.
 * Prisma is an in-memory fake — no database needed.
 */
describe('ChartOfAccountsService seedChartOfAccounts (COA_IGD_Group)', () => {
  const store = new Map<string, any>();
  const mappings = new Map<string, any>();
  const branches = [
    { id: 'br-1', code: 'BR-001' },
    { id: 'br-2', code: 'BR-002' },
    { id: 'br-3', code: 'BR-003' },
  ];
  let prisma: any;
  let service: ChartOfAccountsService;

  beforeEach(() => {
    store.clear();
    mappings.clear();
    let seq = 0;
    prisma = {
      branch: {
        findMany: jest.fn(async () => branches),
      },
      coaMapping: {
        upsert: jest.fn(async ({ where, create, update }: any) => {
          const key = `${where.mappingKey_scopeKey.mappingKey}:${where.mappingKey_scopeKey.scopeKey}`;
          const existing = mappings.get(key);
          const row = existing
            ? { ...existing, ...update }
            : { id: `map-${++seq}`, ...create };
          mappings.set(key, row);
          return row;
        }),
      },
      chartOfAccount: {
        findUnique: jest.fn(async ({ where }: any) => {
          if (where.id) {
            return [...store.values()].find((r) => r.id === where.id) ?? null;
          }
          return store.get(where.code) ?? null;
        }),
        findMany: jest.fn(async ({ where }: any) =>
          [...store.values()].filter(
            (r) => where?.parentId === undefined || r.parentId === where.parentId,
          ),
        ),
        create: jest.fn(async ({ data }: any) => {
          const row = { id: `id-${++seq}`, ...data };
          store.set(data.code, row);
          return row;
        }),
        update: jest.fn(async ({ where, data }: any) => {
          const row = { ...store.get(where.code), ...data };
          store.set(where.code, row);
          return row;
        }),
        updateMany: jest.fn(async ({ where, data }: any) => {
          let count = 0;
          for (const code of where.code.in) {
            const row = store.get(code);
            if (row && row.isActive !== false) {
              store.set(code, { ...row, ...data });
              count++;
            }
          }
          return { count };
        }),
      },
    };
    service = new ChartOfAccountsService(prisma);
  });

  it('seeds 95 accounts with unique codes and valid types', async () => {
    const results = await service.seedChartOfAccounts();
    expect(store.size).toBe(95);
    expect(results.filter((r: any) => r.action === 'created')).toHaveLength(95);
    for (const row of store.values()) {
      expect(['ASSET', 'LIABILITY', 'EQUITY', 'REVENUE', 'EXPENSE']).toContain(row.accountType);
      expect(row.isActive).toBe(true);
    }
  });

  it('wires every parent and marks the 17 headers', async () => {
    await service.seedChartOfAccounts();
    const headers = [...store.values()].filter((r) => r.isHeader);
    expect(headers).toHaveLength(17);
    for (const row of store.values()) {
      if (row.code === '1100' || row.code === '1103' || row.code === '1104' ||
          row.code === '1105' || row.code === '1200' || row.code === '2000' || row.code === '3000' ||
          row.code === '4000' || row.code === '5000' || row.code === '6000' ||
          row.code === '8000' || row.code === '9000' || row.code === '1202') {
        expect(row.parentId ?? null).toBeNull();
      } else {
        expect(row.parentId).toBeDefined();
        const parent = [...store.values()].find((p) => p.id === row.parentId);
        expect(parent).toBeDefined();
      }
    }
    // spot-check hierarchy
    expect(store.get('1101-001').parentId).toBe(store.get('1101').id);
    expect(store.get('1101').parentId).toBe(store.get('1100').id);
    expect(store.get('6100-001').parentId).toBe(store.get('6100').id);
    expect(store.get('6100').parentId).toBe(store.get('6000').id);
    expect(store.get('9100-001').parentId).toBe(store.get('9000').id);
  });

  it('carries the owner-confirmed duplicate resolutions and key postings accounts', async () => {
    await service.seedChartOfAccounts();
    expect(store.get('2100-004').name).toBe('Hutang PPN Keluaran');
    expect(store.get('2100-005').name).toBe('Hutang Gaji');
    expect(store.get('2100-006').name).toBe('Hutang PPh 23');
    expect(store.get('2100-006').accountType).toBe('LIABILITY');
    expect(store.get('2100-006').parentId).toBe(store.get('2000').id);
    expect(store.get('2100-006').isHeader).toBe(false);
    expect(store.get('4100-003').name).toBe('Penjualan Jasa Service');
    expect(store.get('4100-005').name).toBe('Potongan penjualan');
    // accounts the auto-journals look up
    expect(store.get('1103-001').accountType).toBe('ASSET');
    expect(store.get('1104-001').accountType).toBe('ASSET');
    expect(store.get('4100-001').accountType).toBe('REVENUE');
    expect(store.get('4100-003').accountType).toBe('REVENUE');
    expect(store.get('5100-001').accountType).toBe('EXPENSE');
    expect(store.get('6100-001').accountType).toBe('EXPENSE');
    // cash/bank leaves are non-header (findFirst prefix lookups need them)
    expect(store.get('1101-001').isHeader).toBe(false);
    expect(store.get('1102-001').isHeader).toBe(false);
    // Tipe Akun sub-types are saved for every row
    expect(store.get('1101-002').accountSubType).toBe('Kas/Bank');
    expect(store.get('1103-002').accountSubType).toBe('Piutang lain-lain');
    expect(store.get('1202').accountSubType).toBe('Akumulasi penyusutan');
    expect(store.get('6100-001').accountSubType).toBe('Beban');
    expect(store.get('8100-001').accountSubType).toBe('Pendapatan lain-lain');
    expect(store.get('9100-001').accountSubType).toBe('Beban Lain-lain');
  });

  it('seeds 22 global + 15 branch mappings with branch defaults', async () => {
    await service.seedChartOfAccounts();
    expect(mappings.size).toBe(37);
    expect(mappings.get('COGS:GLOBAL').coaId).toBe(store.get('5100-001').id);
    expect(mappings.get('CASH_SPP:br-1').coaId).toBe(store.get('1101-002').id);
    expect(mappings.get('BANK_SRV:br-2').coaId).toBe(store.get('1102-004').id);
    expect(mappings.get('PETTY_CASH:br-3').coaId).toBe(store.get('1101-003').id);
  });

  it('retires legacy codes and corrects drift on reseed', async () => {
    // legacy row present from the old chart
    store.set('10300', { id: 'legacy-1', code: '10300', name: 'Accounts Receivable', accountType: 'ASSET', isHeader: false, isActive: true });
    const first = await service.seedChartOfAccounts();
    expect(store.get('10300').isActive).toBe(false);
    expect(first[first.length - 1]).toEqual({ action: 'retired-legacy', count: 1 });

    // drift the new chart name, reseed → updated back
    store.get('6100-001').name = 'Tampered';
    const second = await service.seedChartOfAccounts();
    expect(store.get('6100-001').name).toBe('Gaji Pegawai');
    expect(second.filter((r: any) => r.action === 'updated')).toHaveLength(95);
    expect(store.size).toBe(96); // 95 new + 1 retired legacy
  });

  it('creates a leaf account under a header parent', async () => {
    await service.seedChartOfAccounts();
    const parent = store.get('6100');
    const created = await service.createAccount({
      parent_id: parent.id,
      code: ' 6100-031 ',
      name: ' Beban Baru ',
      description: ' test description ',
    });
    expect(created).toMatchObject({
      code: '6100-031',
      name: 'Beban Baru',
      description: 'test description',
      accountType: 'EXPENSE',
      parentId: parent.id,
      isHeader: false,
      isActive: true,
    });
    expect(store.get('6100-031').code).toBe('6100-031');
  });

  it('honors is_header and is_active flags on createAccount', async () => {
    await service.seedChartOfAccounts();
    const parent = store.get('6100');
    const created = await service.createAccount({
      parent_id: parent.id,
      code: '6100-099',
      name: 'Akun Nonaktif Header',
      is_header: true,
      is_active: false,
    });
    expect(created).toMatchObject({
      code: '6100-099',
      name: 'Akun Nonaktif Header',
      isHeader: true,
      isActive: false,
    });
    expect(store.get('6100-099').isHeader).toBe(true);
    expect(store.get('6100-099').isActive).toBe(false);
  });

  it('rejects createAccount with a duplicate code', async () => {
    await service.seedChartOfAccounts();
    const parent = store.get('6100');
    await expect(
      service.createAccount({
        parent_id: parent.id,
        code: '6100-001',
        name: 'Duplikat',
      }),
    ).rejects.toThrow(ConflictException);
  });

  it('rejects createAccount under a non-header parent', async () => {
    await service.seedChartOfAccounts();
    const leaf = store.get('2100-005');
    await expect(
      service.createAccount({
        parent_id: leaf.id,
        code: '2100-099',
        name: 'Invalid Parent',
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('computes the next child code under a header parent', async () => {
    await service.seedChartOfAccounts();
    const parent = store.get('6100');
    await expect(service.getNextCode(parent.id)).resolves.toEqual({
      prefix: '6100-',
      suffix: '031',
      fullCode: '6100-031',
    });
  });

  it('defaults the next child code to 001 and rejects non-header parents', async () => {
    store.set('7000', {
      id: 'header-7000',
      code: '7000',
      name: 'Header Baru',
      accountType: 'EXPENSE',
      isHeader: true,
      isActive: true,
      parentId: null,
    });
    await expect(service.getNextCode('header-7000')).resolves.toEqual({
      prefix: '7000-',
      suffix: '001',
      fullCode: '7000-001',
    });
    store.set('leaf-x', {
      id: 'leaf-x',
      code: '7000-001',
      name: 'Leaf',
      accountType: 'EXPENSE',
      isHeader: false,
      isActive: true,
      parentId: 'header-7000',
    });
    await expect(service.getNextCode('leaf-x')).rejects.toThrow(BadRequestException);
  });
});

describe('ChartOfAccountsService listing and guarded update', () => {
  let accounts: Map<string, any>;
  let mutatedIds: Set<string>;
  let mappedIds: Set<string>;
  let audits: Map<string, any>;
  let prisma: any;
  let service: ChartOfAccountsService;

  const updatedAt = new Date('2026-01-01T00:00:00.000Z');
  const auditDate = new Date('2026-06-01T00:00:00.000Z');

  const addAccount = (overrides: Record<string, any>) => {
    const row: Record<string, any> = {
      accountType: 'EXPENSE',
      accountSubType: 'Beban',
      parentId: null,
      isHeader: false,
      isActive: true,
      description: null,
      updatedAt,
      ...overrides,
    };
    accounts.set(row.id, row);
    return row;
  };

  beforeEach(() => {
    accounts = new Map();
    mutatedIds = new Set();
    mappedIds = new Set();
    audits = new Map();

    prisma = {
      chartOfAccount: {
        findUnique: jest.fn(async ({ where }: any) => {
          if (where.id) return accounts.get(where.id) ?? null;
          return (
            [...accounts.values()].find((r) => r.code === where.code) ?? null
          );
        }),
        findMany: jest.fn(async ({ where }: any) => {
          let rows = [...accounts.values()];
          if (where?.isActive === true) {
            rows = rows.filter((r) => r.isActive);
          }
          const notIn: string[] = where?.code?.notIn ?? [];
          rows = rows.filter((r) => !notIn.includes(r.code));
          return rows.sort((a, b) => a.code.localeCompare(b.code));
        }),
        update: jest.fn(async ({ where, data }: any) => {
          const row = { ...accounts.get(where.id), ...data };
          accounts.set(where.id, row);
          return row;
        }),
        count: jest.fn(async ({ where }: any) =>
          [...accounts.values()].filter(
            (r) =>
              r.parentId === where.parentId &&
              (where.isActive === undefined || r.isActive === where.isActive),
          ).length,
        ),
      },
      journalEntryLine: {
        groupBy: jest.fn(async ({ where }: any) => {
          const ids: string[] = where.accountId.in;
          return ids
            .filter((id) => mutatedIds.has(id))
            .map((accountId) => ({ accountId, _count: { _all: 1 } }));
        }),
        count: jest.fn(async ({ where }: any) =>
          mutatedIds.has(where.accountId) ? 1 : 0,
        ),
      },
      coaMapping: {
        findMany: jest.fn(async ({ where }: any) => {
          const ids: string[] = where.coaId.in;
          return ids
            .filter((coaId) => mappedIds.has(coaId))
            .map((coaId) => ({ coaId }));
        }),
        count: jest.fn(async ({ where }: any) =>
          mappedIds.has(where.coaId) ? 1 : 0,
        ),
      },
      auditLog: {
        findMany: jest.fn(async ({ where }: any) => {
          const ids: string[] = where.entityId.in;
          return ids
            .filter((id) => audits.has(id))
            .map((entityId) => ({ entityId, ...audits.get(entityId) }));
        }),
      },
    };

    service = new ChartOfAccountsService(prisma);
  });

  describe('findAll', () => {
    beforeEach(() => {
      addAccount({
        id: 'acc-perm',
        code: '1101-001',
        name: 'Kas Utama',
        accountType: 'ASSET',
        accountSubType: 'Kas/Bank',
      });
      addAccount({
        id: 'acc-active',
        code: 'CUSTOM-001',
        name: 'Akun Aktif',
      });
      addAccount({
        id: 'acc-inactive',
        code: 'CUSTOM-002',
        name: 'Akun Nonaktif',
        isActive: false,
      });
      addAccount({
        id: 'acc-legacy',
        code: '10300',
        name: 'Legacy AR',
        accountType: 'ASSET',
      });
      mutatedIds.add('acc-perm');
      mappedIds.add('acc-perm');
      audits.set('acc-perm', { actorName: 'Budi', createdAt: auditDate });
    });

    it('excludes inactive and legacy accounts by default and enriches metadata', async () => {
      const result = await service.findAll(false);
      expect(result.map((r: any) => r.code)).toEqual([
        '1101-001',
        'CUSTOM-001',
      ]);

      const perm = result.find((r: any) => r.code === '1101-001');
      expect(perm).toMatchObject({
        id: 'acc-perm',
        isPermanent: true,
        hasMutation: true,
        isMapped: true,
        editedByName: 'Budi',
        editedAt: auditDate,
      });

      const active = result.find((r: any) => r.code === 'CUSTOM-001');
      expect(active).toMatchObject({
        id: 'acc-active',
        isPermanent: false,
        hasMutation: false,
        isMapped: false,
        editedByName: null,
        editedAt: updatedAt,
      });

      expect(prisma.chartOfAccount.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            isActive: true,
            code: { notIn: expect.any(Array) },
          },
          include: {
            parent: true,
            children: {
              where: {
                isActive: true,
                code: { notIn: expect.any(Array) },
              },
            },
          },
          orderBy: { code: 'asc' },
        }),
      );
    });

    it('includes inactive accounts when requested but still excludes legacy codes', async () => {
      const result = await service.findAll(true);
      expect(result.map((r: any) => r.code)).toEqual([
        '1101-001',
        'CUSTOM-001',
        'CUSTOM-002',
      ]);
      expect(prisma.chartOfAccount.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { code: { notIn: expect.any(Array) } },
          include: {
            parent: true,
            children: {
              where: { code: { notIn: expect.any(Array) } },
            },
          },
        }),
      );
    });

    it('returns an empty array when no accounts are returned', async () => {
      accounts.clear();
      accounts.set('legacy', {
        id: 'legacy',
        code: '10300',
        isActive: true,
        updatedAt,
      });
      await expect(service.findAll(false)).resolves.toEqual([]);
    });
  });

  describe('findById', () => {
    it('enriches a single account and returns null when absent', async () => {
      addAccount({ id: 'acc-perm', code: '1101-001', name: 'Kas Utama' });
      addAccount({ id: 'acc-custom', code: 'CUSTOM-001', name: 'Custom' });
      mutatedIds.add('acc-custom');
      audits.set('acc-custom', { actorName: 'Siti', createdAt: auditDate });

      const found = await service.findById('acc-perm');
      expect(found).toMatchObject({
        id: 'acc-perm',
        isPermanent: true,
        hasMutation: false,
        isMapped: false,
        editedByName: null,
        editedAt: updatedAt,
      });

      const custom = await service.findById('acc-custom');
      expect(custom).toMatchObject({
        id: 'acc-custom',
        isPermanent: false,
        hasMutation: true,
        editedByName: 'Siti',
        editedAt: auditDate,
      });

      await expect(service.findById('missing')).resolves.toBeNull();
    });
  });

  describe('updateAccount', () => {
    const updateDto = (dto: any) => dto;

    it('allows name, description, and is_active edits', async () => {
      addAccount({
        id: 'acc-custom',
        code: 'CUSTOM-001',
        name: 'Old Name',
        description: 'Old desc',
      });

      await service.updateAccount(
        'acc-custom',
        updateDto({
          name: ' New Name ',
          description: ' New desc ',
          is_active: false,
        }),
      );
      expect(accounts.get('acc-custom')).toMatchObject({
        name: 'New Name',
        description: 'New desc',
        isActive: false,
      });

      await service.updateAccount(
        'acc-custom',
        updateDto({ description: null }),
      );
      expect(accounts.get('acc-custom').description).toBeNull();

      await service.updateAccount(
        'acc-custom',
        updateDto({ description: '' }),
      );
      expect(accounts.get('acc-custom').description).toBeNull();
    });

    it('blocks code and parent changes for permanent accounts', async () => {
      addAccount({
        id: 'acc-perm',
        code: '1101-001',
        name: 'Kas Utama',
        parentId: 'parent-a',
      });
      addAccount({
        id: 'parent-b',
        code: 'CUSTOM-HDR',
        name: 'Header B',
        isHeader: true,
      });

      await expect(
        service.updateAccount(
          'acc-perm',
          updateDto({ code: '1101-999' }),
        ),
      ).rejects.toThrow(
        'Kode akun tidak dapat diubah untuk akun permanen, header, atau yang sudah mengalami mutasi',
      );
      await expect(
        service.updateAccount(
          'acc-perm',
          updateDto({ parent_id: 'parent-b' }),
        ),
      ).rejects.toThrow(
        'Induk/jenis akun tidak dapat diubah untuk akun permanen, header, atau yang sudah mengalami mutasi',
      );
    });

    it('blocks code and parent changes for mutated non-permanent accounts', async () => {
      addAccount({
        id: 'acc-mutated',
        code: 'CUSTOM-001',
        name: 'Mutated',
        parentId: 'parent-a',
      });
      addAccount({
        id: 'parent-b',
        code: 'CUSTOM-HDR',
        name: 'Header B',
        isHeader: true,
      });
      mutatedIds.add('acc-mutated');

      await expect(
        service.updateAccount(
          'acc-mutated',
          updateDto({ code: 'CUSTOM-009' }),
        ),
      ).rejects.toThrow(
        'Kode akun tidak dapat diubah untuk akun permanen, header, atau yang sudah mengalami mutasi',
      );
      await expect(
        service.updateAccount(
          'acc-mutated',
          updateDto({ parent_id: 'parent-b' }),
        ),
      ).rejects.toThrow(
        'Induk/jenis akun tidak dapat diubah untuk akun permanen, header, atau yang sudah mengalami mutasi',
      );
    });

    it('blocks deactivation when mapped in CoaMapping', async () => {
      addAccount({ id: 'acc-mapped', code: 'CUSTOM-001', name: 'Mapped' });
      mappedIds.add('acc-mapped');

      await expect(
        service.updateAccount(
          'acc-mapped',
          updateDto({ is_active: false }),
        ),
      ).rejects.toThrow(
        'Akun sedang digunakan pada Mapping CoA dan tidak dapat dinonaktifkan',
      );
      expect(accounts.get('acc-mapped').isActive).toBe(true);
    });

    it('blocks deactivation of a header with active children', async () => {
      addAccount({
        id: 'acc-hdr',
        code: 'CUSTOM-HDR',
        name: 'Header',
        isHeader: true,
      });
      addAccount({
        id: 'acc-child',
        code: 'CUSTOM-HDR-001',
        name: 'Child',
        parentId: 'acc-hdr',
        isActive: true,
      });

      await expect(
        service.updateAccount('acc-hdr', updateDto({ is_active: false })),
      ).rejects.toThrow('Akun header masih memiliki sub-akun aktif');
      expect(accounts.get('acc-hdr').isActive).toBe(true);
    });

    it('allows deactivating a header whose children are all inactive', async () => {
      addAccount({
        id: 'acc-hdr',
        code: 'CUSTOM-HDR',
        name: 'Header',
        isHeader: true,
      });
      addAccount({
        id: 'acc-child',
        code: 'CUSTOM-HDR-001',
        name: 'Child',
        parentId: 'acc-hdr',
        isActive: false,
      });

      await service.updateAccount('acc-hdr', updateDto({ is_active: false }));
      expect(accounts.get('acc-hdr').isActive).toBe(false);
    });

    it('allows full code and parent edits on unmutated non-permanent accounts', async () => {
      addAccount({
        id: 'acc-custom',
        code: 'CUSTOM-001',
        name: 'Custom',
        parentId: 'parent-a',
        accountType: 'EXPENSE',
        accountSubType: 'Beban',
      });
      addAccount({
        id: 'parent-a',
        code: 'CUSTOM-A',
        name: 'Header A',
        isHeader: true,
        accountType: 'EXPENSE',
        accountSubType: 'Beban',
      });
      addAccount({
        id: 'parent-b',
        code: 'CUSTOM-B',
        name: 'Header B',
        isHeader: true,
        accountType: 'ASSET',
        accountSubType: 'Kas/Bank',
      });

      const updated = await service.updateAccount(
        'acc-custom',
        updateDto({ code: ' CUSTOM-002 ', parent_id: 'parent-b' }),
      );
      expect(accounts.get('acc-custom')).toMatchObject({
        code: 'CUSTOM-002',
        parentId: 'parent-b',
        accountType: 'ASSET',
        accountSubType: 'Kas/Bank',
      });
      expect(updated).toMatchObject({
        id: 'acc-custom',
        code: 'CUSTOM-002',
        accountType: 'ASSET',
        accountSubType: 'Kas/Bank',
      });
    });

    it('rejects duplicate codes, empty code/name, invalid parent, and missing accounts', async () => {
      addAccount({
        id: 'acc-custom',
        code: 'CUSTOM-001',
        name: 'Custom',
        parentId: 'parent-a',
      });
      addAccount({
        id: 'acc-existing',
        code: 'CUSTOM-002',
        name: 'Existing',
      });
      addAccount({
        id: 'parent-a',
        code: 'CUSTOM-A',
        name: 'Header A',
        isHeader: true,
      });
      addAccount({
        id: 'parent-inactive',
        code: 'CUSTOM-INA',
        name: 'Inactive Header',
        isHeader: true,
        isActive: false,
      });
      addAccount({
        id: 'leaf-parent',
        code: 'CUSTOM-LEAF',
        name: 'Leaf Parent',
        isHeader: false,
      });

      await expect(
        service.updateAccount('missing', updateDto({ name: 'X' })),
      ).rejects.toThrow('Account not found');
      await expect(
        service.updateAccount('acc-custom', updateDto({ code: '   ' })),
      ).rejects.toThrow('Account code cannot be empty');
      await expect(
        service.updateAccount('acc-custom', updateDto({ name: '   ' })),
      ).rejects.toThrow('Account name cannot be empty');
      await expect(
        service.updateAccount('acc-custom', updateDto({ code: 'CUSTOM-002' })),
      ).rejects.toThrow(ConflictException);
      await expect(
        service.updateAccount(
          'acc-custom',
          updateDto({ parent_id: 'parent-inactive' }),
        ),
      ).rejects.toThrow('Parent account is inactive');
      await expect(
        service.updateAccount(
          'acc-custom',
          updateDto({ parent_id: 'leaf-parent' }),
        ),
      ).rejects.toThrow('Parent account must be a header account');
      await expect(
        service.updateAccount(
          'acc-custom',
          updateDto({ parent_id: 'acc-custom' }),
        ),
      ).rejects.toThrow(BadRequestException);
      await expect(
        service.updateAccount(
          'acc-custom',
          updateDto({ parent_id: 'does-not-exist' }),
        ),
      ).rejects.toThrow('Parent account not found');
    });
  });
});
