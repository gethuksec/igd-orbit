import { NotFoundException } from '@nestjs/common';
import { Decimal } from '@prisma/client/runtime/library';
import { FinancialReportsService } from './financial-reports.service';

interface AccountFixture {
  id: string;
  code: string;
  name: string;
  accountType: string;
  accountSubType?: string | null;
  isHeader?: boolean;
  isActive?: boolean;
}

interface BranchFixture {
  id: string;
  name: string;
}

interface LineFixture {
  id?: string;
  accountId: string;
  debit: number;
  credit: number;
  lineDescription?: string | null;
  branchId?: string | null;
}

interface EntryFixture {
  id: string;
  entryNumber?: string;
  entryDate: string;
  description?: string;
  status: string;
  referenceType?: string | null;
  referenceId?: string | null;
  createdAt?: Date;
  lines: LineFixture[];
}

const makeAccount = (
  id: string,
  code: string,
  name: string,
  accountType: string,
  accountSubType: string | null = null,
): AccountFixture => ({
  id,
  code,
  name,
  accountType,
  accountSubType,
  isHeader: false,
  isActive: true,
});

const makeLine = (
  accountId: string,
  debit: number,
  credit: number,
  extra: Partial<LineFixture> = {},
): LineFixture => ({
  accountId,
  debit,
  credit,
  ...extra,
});

const makeEntry = (
  id: string,
  entryDate: string,
  status: string,
  lines: LineFixture[],
  extra: Partial<EntryFixture> = {},
): EntryFixture => ({
  id,
  entryNumber: `JE-${id}`,
  entryDate,
  description: `Entry ${id}`,
  status,
  lines,
  ...extra,
});

const matchesStatus = (status: string, filter: any): boolean => {
  if (filter === undefined) return true;
  if (typeof filter === 'string') return status === filter;
  if (filter && Array.isArray(filter.in)) return filter.in.includes(status);
  return true;
};

const matchesDate = (date: Date, filter: any): boolean => {
  if (!filter) return true;
  if (filter.gte && date.getTime() < new Date(filter.gte).getTime()) {
    return false;
  }
  if (filter.gt && date.getTime() <= new Date(filter.gt).getTime()) {
    return false;
  }
  if (filter.lte && date.getTime() > new Date(filter.lte).getTime()) {
    return false;
  }
  if (filter.lt && date.getTime() >= new Date(filter.lt).getTime()) {
    return false;
  }
  return true;
};

function createTestContext(
  accountFixtures: AccountFixture[],
  entryFixtures: EntryFixture[],
  branchFixtures: BranchFixture[] = [],
) {
  const accounts = accountFixtures.map((acc) => ({
    isHeader: false,
    isActive: true,
    accountSubType: null as string | null,
    ...acc,
  }));
  const branches = branchFixtures;
  const accountsById = new Map(accounts.map((acc) => [acc.id, acc]));
  const branchesById = new Map(branches.map((branch) => [branch.id, branch]));

  const hydrateLine = (entry: EntryFixture, line: LineFixture, index: number) => ({
    id: line.id ?? `${entry.id}-line-${index}`,
    journalEntryId: entry.id,
    accountId: line.accountId,
    debitAmount: new Decimal(line.debit),
    creditAmount: new Decimal(line.credit),
    lineDescription: line.lineDescription ?? null,
    branchId: line.branchId ?? null,
    account: accountsById.get(line.accountId),
    branch: line.branchId ? branchesById.get(line.branchId) ?? null : null,
  });

  const hydrateEntry = (entry: EntryFixture) => ({
    id: entry.id,
    entryNumber: entry.entryNumber ?? `JE-${entry.id}`,
    entryDate: new Date(entry.entryDate),
    description: entry.description ?? '',
    status: entry.status,
    referenceType: entry.referenceType ?? null,
    referenceId: entry.referenceId ?? null,
    createdAt: entry.createdAt ?? new Date(entry.entryDate),
    lines: entry.lines.map((line, index) => hydrateLine(entry, line, index)),
  });

  const lineMatchesWhere = (line: any, where: any): boolean => {
    if (!where) return true;
    if (where.accountId !== undefined) {
      const cond = where.accountId;
      if (typeof cond === 'string') {
        if (line.accountId !== cond) return false;
      } else if (cond && Array.isArray(cond.in)) {
        if (!cond.in.includes(line.accountId)) return false;
      }
    }
    if (where.branchId !== undefined && line.branchId !== where.branchId) {
      return false;
    }
    return true;
  };

  const accountMatchesWhere = (acc: any, where: any): boolean => {
    if (where.isHeader !== undefined && acc.isHeader !== where.isHeader) {
      return false;
    }
    if (where.isActive !== undefined && acc.isActive !== where.isActive) {
      return false;
    }
    if (
      where.accountSubType !== undefined &&
      acc.accountSubType !== where.accountSubType
    ) {
      return false;
    }
    if (where.code !== undefined) {
      if (typeof where.code === 'string' && acc.code !== where.code) {
        return false;
      }
      if (where.code.startsWith && !acc.code.startsWith(where.code.startsWith)) {
        return false;
      }
    }
    if (Array.isArray(where.OR) && where.OR.length > 0) {
      const ok = where.OR.some((cond: any) => {
        if (
          cond.accountSubType !== undefined &&
          acc.accountSubType !== cond.accountSubType
        ) {
          return false;
        }
        if (
          cond.code?.startsWith &&
          !acc.code.startsWith(cond.code.startsWith)
        ) {
          return false;
        }
        return true;
      });
      if (!ok) return false;
    }
    return true;
  };

  const prisma: any = {
    journalEntry: {
      findMany: jest.fn(async ({ where = {}, include = {}, orderBy }: any = {}) => {
        let result = entryFixtures.map(hydrateEntry).filter((entry) => {
          if (!matchesStatus(entry.status, where.status)) return false;
          if (where.entryDate && !matchesDate(entry.entryDate, where.entryDate)) {
            return false;
          }
          if (where.lines?.some) {
            if (
              !entry.lines.some((line) =>
                lineMatchesWhere(line, where.lines.some),
              )
            ) {
              return false;
            }
          }
          return true;
        });

        result = result.map((entry) => {
          const linesInclude = include?.lines;
          if (!linesInclude) return entry;
          const linesWhere =
            typeof linesInclude === 'object' ? linesInclude.where : undefined;
          return {
            ...entry,
            lines: linesWhere
              ? entry.lines.filter((line) => lineMatchesWhere(line, linesWhere))
              : entry.lines,
          };
        });

        if (orderBy) {
          result = [...result].sort((a, b) => {
            const byDate = a.entryDate.getTime() - b.entryDate.getTime();
            if (byDate !== 0) return byDate;
            return a.createdAt.getTime() - b.createdAt.getTime();
          });
        }
        return result;
      }),
    },
    chartOfAccount: {
      findMany: jest.fn(async ({ where = {} }: any = {}) =>
        accounts.filter((acc) => accountMatchesWhere(acc, where)),
      ),
      findUnique: jest.fn(async ({ where }: any) => {
        if (where?.id) {
          return accounts.find((acc) => acc.id === where.id) ?? null;
        }
        if (where?.code) {
          return accounts.find((acc) => acc.code === where.code) ?? null;
        }
        return null;
      }),
    },
  };

  const service = new FinancialReportsService(prisma as any, {} as any);
  return { service, prisma };
}

const START = '2026-01-01T00:00:00.000Z';
const END = '2026-12-31T23:59:59.000Z';

describe('FinancialReportsService', () => {
  it('nets reversed originals and posted reversals to zero across reports', async () => {
    const accounts = [
      makeAccount('cash', '1101-001', 'Kas', 'ASSET', 'Kas/Bank'),
      makeAccount('revenue', '4100-001', 'Penjualan', 'REVENUE', 'Pendapatan'),
      makeAccount('profit', '3200-002', 'Laba tahun berjalan', 'EQUITY', 'Ekuitas'),
    ];
    const entries = [
      makeEntry('orig', '2026-06-10T00:00:00.000Z', 'reversed', [
        makeLine('cash', 1000, 0),
        makeLine('revenue', 0, 1000),
      ]),
      makeEntry('rev', '2026-06-10T00:00:00.000Z', 'posted', [
        makeLine('cash', 0, 1000),
        makeLine('revenue', 1000, 0),
      ]),
    ];
    const { service } = createTestContext(accounts, entries);

    const trialBalance = await service.getTrialBalance(START, END);
    expect(trialBalance.totals).toEqual({
      totalDebit: 2000,
      totalCredit: 2000,
      difference: 0,
    });
    for (const acc of trialBalance.accounts) {
      expect(acc.balanceNumber).toBe(0);
    }

    const profitLoss = await service.getProfitLoss(START, END);
    expect(profitLoss.revenue.total).toBe(0);
    expect(profitLoss.netProfit).toBe(0);

    const balanceSheet = await service.getBalanceSheet(END);
    expect(balanceSheet.totals).toEqual({
      totalAssets: 0,
      totalLiabilitiesAndEquity: 0,
      difference: 0,
    });
  });

  it('filters Trial Balance and Balance Sheet by branchId', async () => {
    const accounts = [
      makeAccount('cash', '1101-001', 'Kas', 'ASSET', 'Kas/Bank'),
      makeAccount('revenue', '4100-001', 'Penjualan', 'REVENUE', 'Pendapatan'),
      makeAccount('profit', '3200-002', 'Laba tahun berjalan', 'EQUITY', 'Ekuitas'),
    ];
    const branches = [
      { id: 'br-1', name: 'Cabang Satu' },
      { id: 'br-2', name: 'Cabang Dua' },
    ];
    const entries = [
      makeEntry('e1', '2026-02-01T00:00:00.000Z', 'posted', [
        makeLine('cash', 1000, 0, { branchId: 'br-1' }),
        makeLine('revenue', 0, 1000, { branchId: 'br-1' }),
      ]),
      makeEntry('e2', '2026-02-02T00:00:00.000Z', 'posted', [
        makeLine('cash', 400, 0, { branchId: 'br-2' }),
        makeLine('revenue', 0, 400, { branchId: 'br-2' }),
      ]),
    ];
    const { service } = createTestContext(accounts, entries, branches);

    const branch1 = await service.getTrialBalance(START, END, 'br-1');
    expect(branch1.totals.totalDebit).toBe(1000);
    expect(branch1.totals.totalCredit).toBe(1000);
    expect(branch1.totals.difference).toBe(0);

    const allBranches = await service.getTrialBalance(START, END);
    expect(allBranches.totals.totalDebit).toBe(1400);
    expect(allBranches.totals.totalCredit).toBe(1400);

    const branch1BalanceSheet = await service.getBalanceSheet(END, 'br-1');
    expect(branch1BalanceSheet.assets.total).toBe(1000);
    expect(branch1BalanceSheet.equity.total).toBe(1000);
    expect(branch1BalanceSheet.totals.difference).toBe(0);
  });

  it('classifies P&L using accountSubType with contra-revenue netting', async () => {
    const accounts = [
      makeAccount('cash', '1101-001', 'Kas', 'ASSET', 'Kas/Bank'),
      makeAccount('rev', '4100-001', 'Penjualan', 'REVENUE', 'Pendapatan'),
      makeAccount('ret', '4100-002', 'Retur Penjualan', 'REVENUE', 'Pendapatan'),
      makeAccount('otherRev', '8100-001', 'Bunga Bank', 'REVENUE', 'Pendapatan lain-lain'),
      makeAccount('cogs', '5100-001', 'HPP', 'EXPENSE', 'Harga Pokok Penjualan'),
      makeAccount('opex', '6100-001', 'Gaji', 'EXPENSE', 'Beban'),
      makeAccount('nonOp', '6200-001', 'Beban Penyusutan', 'EXPENSE', 'Beban'),
      makeAccount('otherExp', '9100-001', 'Jasa Bank', 'EXPENSE', 'Beban Lain-lain'),
    ];
    const entries = [
      makeEntry('sales', '2026-02-01T00:00:00.000Z', 'posted', [
        makeLine('cash', 1000, 0),
        makeLine('rev', 0, 1000),
      ]),
      makeEntry('return', '2026-02-02T00:00:00.000Z', 'posted', [
        makeLine('ret', 100, 0),
        makeLine('cash', 0, 100),
      ]),
      makeEntry('interest', '2026-02-03T00:00:00.000Z', 'posted', [
        makeLine('cash', 50, 0),
        makeLine('otherRev', 0, 50),
      ]),
      makeEntry('cogs', '2026-02-04T00:00:00.000Z', 'posted', [
        makeLine('cogs', 400, 0),
        makeLine('cash', 0, 400),
      ]),
      makeEntry('opex', '2026-02-05T00:00:00.000Z', 'posted', [
        makeLine('opex', 200, 0),
        makeLine('cash', 0, 200),
      ]),
      makeEntry('nonOp', '2026-02-06T00:00:00.000Z', 'posted', [
        makeLine('nonOp', 30, 0),
        makeLine('cash', 0, 30),
      ]),
      makeEntry('otherExp', '2026-02-07T00:00:00.000Z', 'posted', [
        makeLine('otherExp', 20, 0),
        makeLine('cash', 0, 20),
      ]),
    ];
    const { service } = createTestContext(accounts, entries);

    const result = await service.getProfitLoss(START, END);

    expect(result.revenue.total).toBe(900);
    expect(result.revenue.items.map((i: any) => i.accountCode).sort()).toEqual([
      '4100-001',
      '4100-002',
    ]);
    const returnLine = result.revenue.items.find(
      (i: any) => i.accountCode === '4100-002',
    );
    expect(returnLine.balanceNumber).toBe(-100);

    expect(result.otherRevenue.total).toBe(50);
    expect(result.otherRevenue.items.map((i: any) => i.accountCode)).toEqual([
      '8100-001',
    ]);
    expect(result.costOfGoodsSold.total).toBe(400);
    expect(result.operatingExpenses.total).toBe(200);
    expect(result.operatingExpenses.items.map((i: any) => i.accountCode)).toEqual([
      '6100-001',
    ]);
    expect(result.otherExpenses.total).toBe(50);
    expect(result.otherExpenses.items.map((i: any) => i.accountCode).sort()).toEqual([
      '6200-001',
      '9100-001',
    ]);
    expect(result.grossProfit).toBe(500);
    expect(result.operatingProfit).toBe(300);
    expect(result.netProfit).toBe(300);
  });

  it('falls back to COA code prefixes when accountSubType is missing', async () => {
    const accounts = [
      makeAccount('cash', '1101-001', 'Kas', 'ASSET', 'Kas/Bank'),
      makeAccount('rev', '4100-099', 'Penjualan Legacy', 'REVENUE', null),
      makeAccount('otherRev', '8100-099', 'Bunga Legacy', 'REVENUE', null),
      makeAccount('cogs', '5100-099', 'HPP Legacy', 'EXPENSE', null),
      makeAccount('opex', '6100-099', 'Beban Legacy', 'EXPENSE', null),
      makeAccount('nonOp', '6200-099', 'Beban Non Op Legacy', 'EXPENSE', null),
      makeAccount('otherExp', '9100-099', 'Beban Lain Legacy', 'EXPENSE', null),
    ];
    const entries = [
      makeEntry('sales', '2026-02-01T00:00:00.000Z', 'posted', [
        makeLine('cash', 300, 0),
        makeLine('rev', 0, 300),
      ]),
      makeEntry('interest', '2026-02-02T00:00:00.000Z', 'posted', [
        makeLine('cash', 20, 0),
        makeLine('otherRev', 0, 20),
      ]),
      makeEntry('cogs', '2026-02-03T00:00:00.000Z', 'posted', [
        makeLine('cogs', 100, 0),
        makeLine('cash', 0, 100),
      ]),
      makeEntry('opex', '2026-02-04T00:00:00.000Z', 'posted', [
        makeLine('opex', 50, 0),
        makeLine('cash', 0, 50),
      ]),
      makeEntry('nonOp', '2026-02-05T00:00:00.000Z', 'posted', [
        makeLine('nonOp', 10, 0),
        makeLine('cash', 0, 10),
      ]),
      makeEntry('otherExp', '2026-02-06T00:00:00.000Z', 'posted', [
        makeLine('otherExp', 5, 0),
        makeLine('cash', 0, 5),
      ]),
    ];
    const { service } = createTestContext(accounts, entries);

    const result = await service.getProfitLoss(START, END);

    expect(result.revenue.total).toBe(300);
    expect(result.otherRevenue.total).toBe(20);
    expect(result.costOfGoodsSold.total).toBe(100);
    expect(result.operatingExpenses.total).toBe(50);
    expect(result.otherExpenses.total).toBe(15);
    expect(result.netProfit).toBe(155);
  });

  it('nets contra-assets and posts current-period profit to Equity 3200-002 on Balance Sheet', async () => {
    const accounts = [
      makeAccount('cash', '1101-001', 'Kas', 'ASSET', 'Kas/Bank'),
      makeAccount('fixed', '1201-001', 'Gedung', 'ASSET', 'Asset Tetap'),
      makeAccount('accum', '1202-001', 'Akumulasi Penyusutan Gedung', 'ASSET', 'Akumulasi penyusutan'),
      makeAccount('ap', '2100-001', 'Hutang Pembelian', 'LIABILITY', 'Hutang'),
      makeAccount('modal', '3100-001', 'Modal Disetor', 'EQUITY', 'Ekuitas'),
      makeAccount('profit', '3200-002', 'Laba tahun berjalan', 'EQUITY', 'Ekuitas'),
      makeAccount('rev', '4100-001', 'Penjualan', 'REVENUE', 'Pendapatan'),
      makeAccount('exp', '6100-001', 'Beban Gaji', 'EXPENSE', 'Beban'),
    ];
    const entries = [
      makeEntry('capital', '2026-01-05T00:00:00.000Z', 'posted', [
        makeLine('cash', 1000, 0),
        makeLine('modal', 0, 1000),
      ]),
      makeEntry('fixed', '2026-01-10T00:00:00.000Z', 'posted', [
        makeLine('fixed', 500, 0),
        makeLine('ap', 0, 500),
      ]),
      makeEntry('sale', '2026-02-01T00:00:00.000Z', 'posted', [
        makeLine('cash', 900, 0),
        makeLine('rev', 0, 900),
      ]),
      makeEntry('depreciation', '2026-03-01T00:00:00.000Z', 'posted', [
        makeLine('exp', 100, 0),
        makeLine('accum', 0, 100),
      ]),
      makeEntry('expense', '2026-04-01T00:00:00.000Z', 'posted', [
        makeLine('exp', 100, 0),
        makeLine('cash', 0, 100),
      ]),
    ];
    const { service } = createTestContext(accounts, entries);

    const result = await service.getBalanceSheet(END);

    expect(result.assets.total).toBe(2200);
    const accumLine = result.assets.items.find(
      (i: any) => i.accountCode === '1202-001',
    );
    expect(accumLine.balance).toBe(-100);
    expect(result.liabilities.total).toBe(500);

    const profitLine = result.equity.items.find(
      (i: any) => i.accountCode === '3200-002',
    );
    expect(profitLine).toBeDefined();
    expect(profitLine.accountName).toBe('Laba tahun berjalan');
    expect(profitLine.balance).toBe(700);
    expect(result.equity.total).toBe(1700);

    expect(result.totals).toEqual({
      totalAssets: 2200,
      totalLiabilitiesAndEquity: 2200,
      difference: 0,
    });
  });

  it('classifies Cash Flow by counterpart accounts and includes all Kas/Bank via accountSubType', async () => {
    const accounts = [
      makeAccount('cash', '1101-001', 'Kas', 'ASSET', 'Kas/Bank'),
      makeAccount('petty', '1199-001', 'Petty Cash Khusus', 'ASSET', 'Kas/Bank'),
      makeAccount('bank', '1102-001', 'Bank', 'ASSET', 'Kas/Bank'),
      makeAccount('rev', '4100-001', 'Penjualan', 'REVENUE', 'Pendapatan'),
      makeAccount('exp', '6100-001', 'Beban', 'EXPENSE', 'Beban'),
      makeAccount('fixed', '1201-001', 'Gedung', 'ASSET', 'Asset Tetap'),
      makeAccount('equity', '3100-001', 'Modal', 'EQUITY', 'Ekuitas'),
      makeAccount('longLiability', '2200-001', 'Pinjaman Bank', 'LIABILITY', 'Hutang Jangka Panjang'),
      makeAccount('payable', '2100-001', 'Hutang Pembelian', 'LIABILITY', 'Hutang'),
      makeAccount('deposit', '2100-002', 'Deposit Pelanggan', 'LIABILITY', 'Hutang'),
      makeAccount('ar', '1103-001', 'Piutang Usaha', 'ASSET', 'Piutang Usaha'),
    ];
    const entries = [
      makeEntry('opening', '2025-12-31T00:00:00.000Z', 'posted', [
        makeLine('cash', 100, 0),
        makeLine('rev', 0, 100),
      ]),
      makeEntry('op-in', '2026-02-01T00:00:00.000Z', 'posted', [
        makeLine('cash', 500, 0),
        makeLine('rev', 0, 500),
      ]),
      makeEntry('op-exp', '2026-02-02T00:00:00.000Z', 'posted', [
        makeLine('exp', 200, 0),
        makeLine('bank', 0, 200),
      ]),
      makeEntry('inv', '2026-02-03T00:00:00.000Z', 'posted', [
        makeLine('fixed', 1000, 0),
        makeLine('bank', 0, 1000),
      ]),
      makeEntry('fin-equity', '2026-02-04T00:00:00.000Z', 'posted', [
        makeLine('bank', 2000, 0),
        makeLine('equity', 0, 2000),
      ]),
      makeEntry('fin-loan', '2026-02-05T00:00:00.000Z', 'posted', [
        makeLine('cash', 300, 0),
        makeLine('longLiability', 0, 300),
      ]),
      makeEntry('op-ap', '2026-02-06T00:00:00.000Z', 'posted', [
        makeLine('payable', 150, 0),
        makeLine('bank', 0, 150),
      ]),
      makeEntry('op-deposit', '2026-02-07T00:00:00.000Z', 'posted', [
        makeLine('bank', 250, 0),
        makeLine('deposit', 0, 250),
      ]),
      makeEntry('op-ar', '2026-02-08T00:00:00.000Z', 'posted', [
        makeLine('petty', 400, 0),
        makeLine('ar', 0, 400),
      ]),
    ];
    const { service } = createTestContext(accounts, entries);

    const result = await service.getCashFlow(START, END);

    expect(result.openingBalance).toBe(100);
    expect(result.operatingActivities.total).toBe(800);
    expect(result.investingActivities.total).toBe(-1000);
    expect(result.financingActivities.total).toBe(2300);
    expect(result.netChange).toBe(2100);
    expect(result.closingBalance).toBe(2200);

    expect(
      result.operatingActivities.items.map((i: any) => i.entryNumber).sort(),
    ).toEqual(['JE-op-ap', 'JE-op-ar', 'JE-op-deposit', 'JE-op-exp', 'JE-op-in']);
    expect(
      result.investingActivities.items.map((i: any) => i.entryNumber),
    ).toEqual(['JE-inv']);
    expect(
      result.financingActivities.items
        .map((i: any) => i.entryNumber)
        .sort(),
    ).toEqual(['JE-fin-equity', 'JE-fin-loan']);
  });

  it('nets reversed cash flow entries to zero', async () => {
    const accounts = [
      makeAccount('cash', '1101-001', 'Kas', 'ASSET', 'Kas/Bank'),
      makeAccount('rev', '4100-001', 'Penjualan', 'REVENUE', 'Pendapatan'),
    ];
    const entries = [
      makeEntry('orig', '2026-02-01T00:00:00.000Z', 'reversed', [
        makeLine('cash', 500, 0),
        makeLine('rev', 0, 500),
      ]),
      makeEntry('rev', '2026-02-01T00:00:00.000Z', 'posted', [
        makeLine('cash', 0, 500),
        makeLine('rev', 500, 0),
      ]),
    ];
    const { service } = createTestContext(accounts, entries);

    const result = await service.getCashFlow(START, END);

    expect(result.openingBalance).toBe(0);
    expect(result.operatingActivities.total).toBe(0);
    expect(result.netChange).toBe(0);
    expect(result.closingBalance).toBe(0);
  });

  it('builds General Ledger running balance with branch filtering', async () => {
    const accounts = [
      makeAccount('cash', '1101-001', 'Kas', 'ASSET', 'Kas/Bank'),
      makeAccount('revenue', '4100-001', 'Penjualan', 'REVENUE', 'Pendapatan'),
    ];
    const branches = [
      { id: 'br-1', name: 'Cabang Satu' },
      { id: 'br-2', name: 'Cabang Dua' },
    ];
    const entries = [
      makeEntry('open-1', '2025-12-31T00:00:00.000Z', 'posted', [
        makeLine('cash', 100, 0, { branchId: 'br-1' }),
        makeLine('revenue', 0, 100, { branchId: 'br-1' }),
      ]),
      makeEntry('open-2', '2025-12-31T00:00:00.000Z', 'posted', [
        makeLine('cash', 40, 0, { branchId: 'br-2' }),
        makeLine('revenue', 0, 40, { branchId: 'br-2' }),
      ]),
      makeEntry(
        'gl-1',
        '2026-02-01T00:00:00.000Z',
        'posted',
        [
          makeLine('cash', 250, 0, {
            lineDescription: 'Setoran',
            branchId: 'br-1',
          }),
          makeLine('revenue', 0, 250, { branchId: 'br-1' }),
        ],
        {
          entryNumber: 'JE-001',
          description: 'Penjualan tunai',
          referenceType: 'SALES_TRANSACTION',
          referenceId: 'trx-1',
        },
      ),
      makeEntry(
        'gl-2',
        '2026-03-01T00:00:00.000Z',
        'posted',
        [
          makeLine('cash', 0, 100, {
            lineDescription: 'Tarik tunai',
            branchId: 'br-1',
          }),
          makeLine('revenue', 100, 0, { branchId: 'br-1' }),
        ],
        {
          entryNumber: 'JE-002',
          description: 'Penarikan',
          referenceType: 'EXPENSE',
          referenceId: 'exp-1',
        },
      ),
      makeEntry('gl-3', '2026-04-01T00:00:00.000Z', 'posted', [
        makeLine('cash', 999, 0, { branchId: 'br-2' }),
        makeLine('revenue', 0, 999, { branchId: 'br-2' }),
      ]),
    ];
    const { service } = createTestContext(accounts, entries, branches);

    const result = await service.getGeneralLedger(
      'cash',
      START,
      END,
      'br-1',
    );

    expect(result.account).toMatchObject({ id: 'cash', code: '1101-001' });
    expect(result.startDate).toBe(START);
    expect(result.endDate).toBe(END);
    expect(result.branchId).toBe('br-1');
    expect(result.openingBalance).toBe(100);
    expect(result.totalDebit).toBe(250);
    expect(result.totalCredit).toBe(100);
    expect(result.closingBalance).toBe(250);
    expect(result.entries).toHaveLength(2);

    expect(result.entries[0]).toMatchObject({
      journalEntryId: 'gl-1',
      entryNumber: 'JE-001',
      description: 'Penjualan tunai',
      lineDescription: 'Setoran',
      referenceType: 'SALES_TRANSACTION',
      referenceId: 'trx-1',
      branchId: 'br-1',
      branchName: 'Cabang Satu',
      debit: 250,
      credit: 0,
      runningBalance: 350,
    });
    expect(result.entries[1]).toMatchObject({
      journalEntryId: 'gl-2',
      entryNumber: 'JE-002',
      debit: 0,
      credit: 100,
      runningBalance: 250,
    });

    const allBranches = await service.getGeneralLedger('cash', START, END);
    expect(allBranches.branchId).toBeNull();
    expect(allBranches.openingBalance).toBe(140);
    expect(allBranches.totalDebit).toBe(1249);
    expect(allBranches.totalCredit).toBe(100);
    expect(allBranches.closingBalance).toBe(1289);
  });

  it('uses credit-normal running balance for revenue in General Ledger', async () => {
    const accounts = [
      makeAccount('cash', '1101-001', 'Kas', 'ASSET', 'Kas/Bank'),
      makeAccount('revenue', '4100-001', 'Penjualan', 'REVENUE', 'Pendapatan'),
    ];
    const entries = [
      makeEntry('open', '2025-12-31T00:00:00.000Z', 'posted', [
        makeLine('cash', 50, 0),
        makeLine('revenue', 0, 50),
      ]),
      makeEntry('sale', '2026-02-01T00:00:00.000Z', 'posted', [
        makeLine('cash', 500, 0),
        makeLine('revenue', 0, 500),
      ]),
      makeEntry('return', '2026-03-01T00:00:00.000Z', 'posted', [
        makeLine('revenue', 100, 0),
        makeLine('cash', 0, 100),
      ]),
    ];
    const { service } = createTestContext(accounts, entries);

    const result = await service.getGeneralLedger('revenue', START, END);

    expect(result.openingBalance).toBe(50);
    expect(result.totalDebit).toBe(100);
    expect(result.totalCredit).toBe(500);
    expect(result.closingBalance).toBe(450);
    expect(result.entries.map((e: any) => e.runningBalance)).toEqual([
      550, 450,
    ]);
  });

  it('throws NotFoundException when General Ledger account does not exist', async () => {
    const { service } = createTestContext([], []);

    await expect(
      service.getGeneralLedger('missing', START, END),
    ).rejects.toBeInstanceOf(NotFoundException);
  });
});
