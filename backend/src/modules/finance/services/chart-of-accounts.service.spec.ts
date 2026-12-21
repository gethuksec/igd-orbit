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
        findUnique: jest.fn(async ({ where }: any) => store.get(where.code) ?? null),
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

  it('seeds 94 accounts with unique codes and valid types', async () => {
    const results = await service.seedChartOfAccounts();
    expect(store.size).toBe(94);
    expect(results.filter((r: any) => r.action === 'created')).toHaveLength(94);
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
    expect(second.filter((r: any) => r.action === 'updated')).toHaveLength(94);
    expect(store.size).toBe(95); // 94 new + 1 retired legacy
  });
});
