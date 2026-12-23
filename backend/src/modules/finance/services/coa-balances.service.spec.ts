import { NotFoundException } from '@nestjs/common';
import { Decimal } from '@prisma/client/runtime/library';
import { CoaBalancesService } from './coa-balances.service';

interface AccountFixture {
  id: string;
  code: string;
  name: string;
  accountType: string;
  accountSubType?: string | null;
  parentId?: string | null;
  isHeader?: boolean;
  isActive?: boolean;
}

interface LineFixture {
  accountId: string;
  debit: number;
  credit: number;
  entryDate: string;
  status: string;
  branchId?: string | null;
}

const makeAccount = (
  id: string,
  code: string,
  name: string,
  accountType: string,
  extra: Partial<AccountFixture> = {},
): AccountFixture => ({
  id,
  code,
  name,
  accountType,
  accountSubType: null,
  parentId: null,
  isHeader: false,
  isActive: true,
  ...extra,
});

const makeLine = (
  accountId: string,
  debit: number,
  credit: number,
  entryDate: string,
  status = 'posted',
  branchId: string | null = null,
): LineFixture => ({
  accountId,
  debit,
  credit,
  entryDate,
  status,
  branchId,
});

const matchesStringFilter = (value: string, filter: any): boolean => {
  if (filter === undefined) return true;
  if (typeof filter === 'string') return value === filter;
  if (filter && Array.isArray(filter.in)) return filter.in.includes(value);
  return true;
};

function createTestContext(
  accountFixtures: AccountFixture[],
  lineFixtures: LineFixture[],
) {
  const accounts = accountFixtures.map((account) => ({
    accountSubType: null as string | null,
    parentId: null as string | null,
    isHeader: false,
    isActive: true,
    ...account,
  }));

  const prisma: any = {
    chartOfAccount: {
      findUnique: jest.fn(async ({ where }: any) => {
        return accounts.find((account) => account.id === where.id) ?? null;
      }),
      findMany: jest.fn(async ({ select }: any = {}) => {
        if (!select) return accounts;
        return accounts.map((account) => {
          const picked: any = {};
          for (const key of Object.keys(select)) {
            if (select[key]) picked[key] = (account as any)[key];
          }
          return picked;
        });
      }),
    },
    journalEntryLine: {
      findMany: jest.fn(async ({ where = {} }: any = {}) => {
        return lineFixtures
          .filter((line) => {
            const accountFilter = where.accountId;
            if (typeof accountFilter === 'string') {
              if (line.accountId !== accountFilter) return false;
            } else if (accountFilter && Array.isArray(accountFilter.in)) {
              if (!accountFilter.in.includes(line.accountId)) return false;
            }
            if (
              where.branchId !== undefined &&
              line.branchId !== where.branchId
            ) {
              return false;
            }
            if (
              where.journalEntry?.status !== undefined &&
              !matchesStringFilter(line.status, where.journalEntry.status)
            ) {
              return false;
            }
            return true;
          })
          .map((line, index) => ({
            id: `line-${index}`,
            accountId: line.accountId,
            debitAmount: new Decimal(line.debit),
            creditAmount: new Decimal(line.credit),
            branchId: line.branchId ?? null,
            journalEntry: {
              entryDate: new Date(line.entryDate),
            },
          }));
      }),
    },
  };

  const service = new CoaBalancesService(prisma as any);
  return { service, prisma };
}

describe('CoaBalancesService', () => {
  beforeEach(() => {
    jest.useFakeTimers().setSystemTime(new Date('2026-06-15T00:00:00.000Z'));
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('throws NotFoundException when account does not exist', async () => {
    const { service } = createTestContext([], []);

    await expect(service.getAccountBalances('missing')).rejects.toThrow(
      new NotFoundException('Account not found'),
    );
  });

  it('computes debit-normal running balances with opening carryover into a filtered year', async () => {
    const accounts = [
      makeAccount('cash', '1101-001', 'Kas', 'ASSET', {
        accountSubType: 'Kas/Bank',
      }),
    ];
    const lines = [
      makeLine('cash', 1000, 0, '2025-11-15T00:00:00.000Z'),
      makeLine('cash', 500, 200, '2025-12-20T00:00:00.000Z'),
      makeLine('cash', 200, 50, '2026-01-10T00:00:00.000Z'),
      makeLine('cash', 0, 100, '2026-02-05T00:00:00.000Z'),
      makeLine('cash', 50, 0, '2026-02-06T00:00:00.000Z', 'locked'),
      makeLine('cash', 999, 0, '2026-03-01T00:00:00.000Z', 'draft'),
      makeLine('cash', 999, 0, '2025-12-25T00:00:00.000Z', 'reversed'),
    ];
    const { service } = createTestContext(accounts, lines);

    const result = await service.getAccountBalances('cash', undefined, 2026);

    expect(result.account).toEqual({
      id: 'cash',
      code: '1101-001',
      name: 'Kas',
      accountType: 'ASSET',
      accountSubType: 'Kas/Bank',
      isHeader: false,
      isActive: true,
      normalBalance: 'DEBIT',
    });
    expect(result.branchId).toBeNull();
    expect(result.year).toBe(2026);
    expect(result.availableYears).toEqual([2025, 2026]);
    expect(result.rows).toHaveLength(12);

    expect(result.rows[0]).toEqual({
      key: '2026-01',
      year: 2026,
      month: 1,
      monthLabel: 'Januari',
      openingBalance: 1300,
      totalDebit: 200,
      totalCredit: 50,
      netChange: 150,
      closingBalance: 1450,
      transactionCount: 1,
    });

    expect(result.rows[1]).toMatchObject({
      key: '2026-02',
      monthLabel: 'Februari',
      openingBalance: 1450,
      totalDebit: 50,
      totalCredit: 100,
      netChange: -50,
      closingBalance: 1400,
      transactionCount: 2,
    });

    expect(result.rows[2]).toMatchObject({
      key: '2026-03',
      openingBalance: 1400,
      totalDebit: 0,
      totalCredit: 0,
      netChange: 0,
      closingBalance: 1400,
      transactionCount: 0,
    });
    expect(result.rows[11]).toMatchObject({
      key: '2026-12',
      monthLabel: 'Desember',
      openingBalance: 1400,
      closingBalance: 1400,
    });
  });

  it('applies credit-normal sign convention for liability and revenue accounts', async () => {
    const accounts = [
      makeAccount('ap', '2101-001', 'Hutang Usaha', 'LIABILITY'),
      makeAccount('rev', '4100-001', 'Penjualan', 'REVENUE', {
        accountSubType: 'Pendapatan',
      }),
    ];
    const lines = [
      makeLine('ap', 0, 500, '2026-01-10T00:00:00.000Z'),
      makeLine('ap', 200, 0, '2026-02-15T00:00:00.000Z'),
      makeLine('rev', 0, 800, '2026-01-20T00:00:00.000Z'),
      makeLine('rev', 100, 0, '2026-02-10T00:00:00.000Z'),
    ];
    const { service } = createTestContext(accounts, lines);

    const liability = await service.getAccountBalances('ap', undefined, 2026);
    expect(liability.account.normalBalance).toBe('CREDIT');
    expect(liability.rows[0]).toMatchObject({
      key: '2026-01',
      openingBalance: 0,
      totalDebit: 0,
      totalCredit: 500,
      netChange: 500,
      closingBalance: 500,
    });
    expect(liability.rows[1]).toMatchObject({
      key: '2026-02',
      openingBalance: 500,
      totalDebit: 200,
      totalCredit: 0,
      netChange: -200,
      closingBalance: 300,
    });

    const revenue = await service.getAccountBalances('rev', undefined, 2026);
    expect(revenue.account.normalBalance).toBe('CREDIT');
    expect(revenue.rows[0]).toMatchObject({
      key: '2026-01',
      netChange: 800,
      closingBalance: 800,
    });
    expect(revenue.rows[1]).toMatchObject({
      key: '2026-02',
      openingBalance: 800,
      netChange: -100,
      closingBalance: 700,
    });
  });

  it('scopes balances and opening balance by branchId', async () => {
    const accounts = [makeAccount('cash', '1101-001', 'Kas', 'ASSET')];
    const lines = [
      makeLine('cash', 1000, 0, '2026-01-05T00:00:00.000Z', 'posted', 'br-1'),
      makeLine('cash', 400, 0, '2026-01-06T00:00:00.000Z', 'posted', 'br-2'),
      makeLine('cash', 50, 0, '2026-01-07T00:00:00.000Z', 'posted', null),
    ];
    const { service } = createTestContext(accounts, lines);

    const branchOne = await service.getAccountBalances('cash', 'br-1', 2026);
    expect(branchOne.branchId).toBe('br-1');
    expect(branchOne.rows[0]).toMatchObject({
      key: '2026-01',
      totalDebit: 1000,
      closingBalance: 1000,
      transactionCount: 1,
    });
    expect(branchOne.rows[1].openingBalance).toBe(1000);

    const allBranches = await service.getAccountBalances('cash', undefined, 2026);
    expect(allBranches.branchId).toBeNull();
    expect(allBranches.rows[0]).toMatchObject({
      totalDebit: 1450,
      closingBalance: 1450,
      transactionCount: 3,
    });
  });

  it('aggregates descendant leaf accounts for header accounts', async () => {
    const accounts = [
      makeAccount('hdr', '1100', 'Kas & Bank', 'ASSET', {
        isHeader: true,
      }),
      makeAccount('subhdr', '1101', 'Kas', 'ASSET', {
        parentId: 'hdr',
        isHeader: true,
      }),
      makeAccount('leaf1', '1101-001', 'Kas Tunai', 'ASSET', {
        parentId: 'subhdr',
      }),
      makeAccount('leaf2', '1101-002', 'Bank BCA', 'ASSET', {
        parentId: 'hdr',
      }),
      makeAccount('emptyHdr', '1200', 'Header Kosong', 'ASSET', {
        isHeader: true,
      }),
    ];
    const lines = [
      makeLine('leaf1', 100, 0, '2026-01-10T00:00:00.000Z'),
      makeLine('leaf2', 0, 20, '2026-01-11T00:00:00.000Z'),
      makeLine('hdr', 999, 0, '2026-01-12T00:00:00.000Z'),
      makeLine('emptyHdr', 55, 0, '2026-01-13T00:00:00.000Z'),
    ];
    const { service } = createTestContext(accounts, lines);

    const header = await service.getAccountBalances('hdr', undefined, 2026);
    expect(header.account).toMatchObject({
      id: 'hdr',
      isHeader: true,
      normalBalance: 'DEBIT',
    });
    expect(header.rows[0]).toMatchObject({
      key: '2026-01',
      totalDebit: 100,
      totalCredit: 20,
      netChange: 80,
      closingBalance: 80,
      transactionCount: 2,
    });

    const fallback = await service.getAccountBalances(
      'emptyHdr',
      undefined,
      2026,
    );
    expect(fallback.rows[0]).toMatchObject({
      totalDebit: 55,
      closingBalance: 55,
      transactionCount: 1,
    });
  });

  it('returns 12 zero months of the current year for an account with no transactions', async () => {
    const accounts = [makeAccount('empty', '1199-001', 'Kosong', 'ASSET')];
    const { service } = createTestContext(accounts, []);

    const result = await service.getAccountBalances('empty');

    expect(result.branchId).toBeNull();
    expect(result.year).toBeNull();
    expect(result.availableYears).toEqual([2026]);
    expect(result.rows).toHaveLength(12);
    expect(result.rows[0]).toMatchObject({
      key: '2026-01',
      monthLabel: 'Januari',
      openingBalance: 0,
      totalDebit: 0,
      totalCredit: 0,
      netChange: 0,
      closingBalance: 0,
      transactionCount: 0,
    });
    expect(result.rows[11]).toMatchObject({
      key: '2026-12',
      monthLabel: 'Desember',
      openingBalance: 0,
      closingBalance: 0,
      transactionCount: 0,
    });
  });
});
