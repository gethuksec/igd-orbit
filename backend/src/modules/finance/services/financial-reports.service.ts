import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../../shared/services/prisma.service';
import {
  BranchFilter,
  toPrismaBranchWhere,
} from '../../../common/branch-access.util';
import { Decimal } from '@prisma/client/runtime/library';
import { AccountsReceivableService } from './accounts-receivable.service';

const REPORT_ENTRY_STATUSES = ['posted', 'reversed'];

interface ClassifiableAccount {
  accountCode: string;
  accountType?: string;
  accountSubType?: string | null;
}

@Injectable()
export class FinancialReportsService {
  constructor(
    private prisma: PrismaService,
    private arService: AccountsReceivableService,
  ) {}

  private branchLineFilter(branchId?: string | BranchFilter) {
    if (!branchId) return {};
    if (typeof branchId === 'string') return { branchId };
    const branchWhere = toPrismaBranchWhere(branchId);
    return branchWhere !== undefined ? { branchId: branchWhere } : {};
  }

  private classifyRevenueAccount(
    acc: ClassifiableAccount,
  ): 'operating' | 'other' {
    const subtype = acc.accountSubType?.trim();
    if (subtype === 'Pendapatan lain-lain') return 'other';
    if (subtype === 'Pendapatan') return 'operating';
    return acc.accountCode.startsWith('8') ? 'other' : 'operating';
  }

  private classifyExpenseAccount(
    acc: ClassifiableAccount,
  ): 'cogs' | 'operating' | 'other' {
    const subtype = acc.accountSubType?.trim();
    if (subtype === 'Harga Pokok Penjualan') return 'cogs';
    if (subtype === 'Beban Lain-lain') return 'other';
    if (subtype === 'Beban') {
      if (acc.accountCode.startsWith('6200')) return 'other';
      if (acc.accountCode.startsWith('6100')) return 'operating';
    }
    if (acc.accountCode.startsWith('5100')) return 'cogs';
    if (
      acc.accountCode.startsWith('6200') ||
      acc.accountCode.startsWith('9100')
    ) {
      return 'other';
    }
    return 'operating';
  }

  private isContraAsset(acc: ClassifiableAccount): boolean {
    const subtype = (acc.accountSubType ?? '').toLowerCase();
    return (
      subtype.includes('akumulasi penyusutan') ||
      acc.accountCode.startsWith('1202')
    );
  }

  private classifyCashFlowAccount(account: {
    code: string;
    accountType: string;
    accountSubType?: string | null;
  }): 'operating' | 'investing' | 'financing' {
    const subtype = (account.accountSubType ?? '').toLowerCase();
    const code = account.code ?? '';

    if (account.accountType === 'EQUITY') return 'financing';

    if (account.accountType === 'LIABILITY') {
      const isLongTerm =
        subtype.includes('jangka panjang') ||
        subtype.includes('long-term') ||
        subtype.includes('long term') ||
        subtype.includes('pinjaman') ||
        code.startsWith('22');
      return isLongTerm ? 'financing' : 'operating';
    }

    if (account.accountType === 'ASSET') {
      const isFixedOrInvestment =
        subtype.includes('tetap') ||
        subtype.includes('investasi') ||
        subtype.includes('penyusutan') ||
        code.startsWith('12');
      return isFixedOrInvestment ? 'investing' : 'operating';
    }

    return 'operating';
  }

  /**
   * Get Trial Balance
   */
  async getTrialBalance(
    startDate: string,
    endDate: string,
    branchId?: string | BranchFilter,
  ) {
    const start = new Date(startDate);
    const end = new Date(endDate);

    // Get all posted/reversed journal entries in date range
    const entries = await this.prisma.journalEntry.findMany({
      where: {
        status: { in: REPORT_ENTRY_STATUSES },
        entryDate: {
          gte: start,
          lte: end,
        },
      },
      include: {
        lines: {
          ...(branchId ? { where: this.branchLineFilter(branchId) } : {}),
          include: {
            account: true,
          },
        },
      },
    });

    // Aggregate by account
    const accountBalances: Record<
      string,
      {
        accountId: string;
        accountCode: string;
        accountName: string;
        accountType: string;
        accountSubType: string | null;
        totalDebit: Decimal;
        totalCredit: Decimal;
        balance: Decimal;
      }
    > = {};

    for (const entry of entries) {
      for (const line of entry.lines) {
        const accountId = line.accountId;
        if (!accountBalances[accountId]) {
          accountBalances[accountId] = {
            accountId,
            accountCode: line.account.code,
            accountName: line.account.name,
            accountType: line.account.accountType,
            accountSubType: line.account.accountSubType ?? null,
            totalDebit: new Decimal(0),
            totalCredit: new Decimal(0),
            balance: new Decimal(0),
          };
        }

        accountBalances[accountId].totalDebit = accountBalances[
          accountId
        ].totalDebit.plus(line.debitAmount);
        accountBalances[accountId].totalCredit = accountBalances[
          accountId
        ].totalCredit.plus(line.creditAmount);
      }
    }

    // Calculate balances
    const accounts = Object.values(accountBalances).map((acc) => {
      let balance: Decimal;
      if (['ASSET', 'EXPENSE'].includes(acc.accountType)) {
        balance = acc.totalDebit.minus(acc.totalCredit);
      } else {
        balance = acc.totalCredit.minus(acc.totalDebit);
      }

      return {
        ...acc,
        balance,
        totalDebit: acc.totalDebit.toNumber(),
        totalCredit: acc.totalCredit.toNumber(),
        balanceNumber: balance.toNumber(),
      };
    });

    // Group by account type
    const byType = accounts.reduce((acc: any, item) => {
      if (!acc[item.accountType]) {
        acc[item.accountType] = [];
      }
      acc[item.accountType].push(item);
      return acc;
    }, {});

    // Calculate totals
    const totalDebit = accounts.reduce(
      (sum, acc) => sum.plus(acc.totalDebit),
      new Decimal(0),
    );
    const totalCredit = accounts.reduce(
      (sum, acc) => sum.plus(acc.totalCredit),
      new Decimal(0),
    );

    return {
      startDate: start.toISOString(),
      endDate: end.toISOString(),
      accounts,
      byType,
      totals: {
        totalDebit: totalDebit.toNumber(),
        totalCredit: totalCredit.toNumber(),
        difference: totalDebit.minus(totalCredit).toNumber(),
      },
    };
  }

  /**
   * Get Profit & Loss (Income Statement)
   */
  async getProfitLoss(
    startDate: string,
    endDate: string,
    branchId?: string | BranchFilter,
  ) {
    const trialBalance = await this.getTrialBalance(
      startDate,
      endDate,
      branchId,
    );

    const revenueAccounts: any[] = trialBalance.byType.REVENUE || [];
    const operatingRevenue = revenueAccounts.filter(
      (acc) => this.classifyRevenueAccount(acc) === 'operating',
    );
    const otherRevenueAccounts = revenueAccounts.filter(
      (acc) => this.classifyRevenueAccount(acc) === 'other',
    );
    const totalRevenue = operatingRevenue.reduce(
      (sum: number, acc: any) => sum + acc.balanceNumber,
      0,
    );
    const totalOtherRevenue = otherRevenueAccounts.reduce(
      (sum: number, acc: any) => sum + acc.balanceNumber,
      0,
    );

    const expenseAccounts: any[] = trialBalance.byType.EXPENSE || [];

    // COGS (Harga Pokok Penjualan 5100-xxx)
    const cogs = expenseAccounts.filter(
      (acc) => this.classifyExpenseAccount(acc) === 'cogs',
    );
    const totalCOGS = cogs.reduce(
      (sum: number, acc: any) => sum + acc.balanceNumber,
      0,
    );

    // Operating Expenses (Beban Operasional 6100-xxx)
    const operatingExpenses = expenseAccounts.filter(
      (acc) => this.classifyExpenseAccount(acc) === 'operating',
    );
    const totalOperatingExpenses = operatingExpenses.reduce(
      (sum: number, acc: any) => sum + acc.balanceNumber,
      0,
    );

    // Other Expenses (Biaya Non Operasional 6200-xxx + Beban Lain-lain 9100-xxx)
    const otherExpenses = expenseAccounts.filter(
      (acc) => this.classifyExpenseAccount(acc) === 'other',
    );
    const totalOtherExpenses = otherExpenses.reduce(
      (sum: number, acc: any) => sum + acc.balanceNumber,
      0,
    );

    const grossProfit = totalRevenue - totalCOGS;
    const operatingProfit = grossProfit - totalOperatingExpenses;
    const netProfit =
      operatingProfit + totalOtherRevenue - totalOtherExpenses;

    return {
      startDate,
      endDate,
      revenue: {
        items: operatingRevenue,
        total: totalRevenue,
      },
      otherRevenue: {
        items: otherRevenueAccounts,
        total: totalOtherRevenue,
      },
      costOfGoodsSold: {
        items: cogs,
        total: totalCOGS,
      },
      grossProfit,
      operatingExpenses: {
        items: operatingExpenses,
        total: totalOperatingExpenses,
      },
      operatingProfit,
      otherExpenses: {
        items: otherExpenses,
        total: totalOtherExpenses,
      },
      netProfit,
    };
  }

  /**
   * Get Balance Sheet
   */
  async getBalanceSheet(
    asOfDate: string,
    branchId?: string | BranchFilter,
  ) {
    const date = new Date(asOfDate);

    // Get all posted/reversed entries up to date
    const entries = await this.prisma.journalEntry.findMany({
      where: {
        status: { in: REPORT_ENTRY_STATUSES },
        entryDate: { lte: date },
      },
      include: {
        lines: {
          ...(branchId ? { where: this.branchLineFilter(branchId) } : {}),
          include: {
            account: true,
          },
        },
      },
    });

    // Aggregate by account
    const accountBalances: Record<string, any> = {};

    for (const entry of entries) {
      for (const line of entry.lines) {
        const accountId = line.accountId;
        if (!accountBalances[accountId]) {
          accountBalances[accountId] = {
            accountId,
            accountCode: line.account.code,
            accountName: line.account.name,
            accountType: line.account.accountType,
            accountSubType: line.account.accountSubType ?? null,
            totalDebit: new Decimal(0),
            totalCredit: new Decimal(0),
          };
        }

        accountBalances[accountId].totalDebit = accountBalances[
          accountId
        ].totalDebit.plus(line.debitAmount);
        accountBalances[accountId].totalCredit = accountBalances[
          accountId
        ].totalCredit.plus(line.creditAmount);
      }
    }

    // Calculate balances (contra-assets such as 1202* net negative in total assets)
    const assets = Object.values(accountBalances)
      .filter((acc: any) => acc.accountType === 'ASSET')
      .map((acc: any) => {
        const balance = this.isContraAsset(acc)
          ? acc.totalCredit.minus(acc.totalDebit).times(-1)
          : acc.totalDebit.minus(acc.totalCredit);
        return {
          ...acc,
          balance: balance.toNumber(),
        };
      });

    const liabilities = Object.values(accountBalances)
      .filter((acc: any) => acc.accountType === 'LIABILITY')
      .map((acc: any) => {
        const balance = acc.totalCredit.minus(acc.totalDebit);
        return {
          ...acc,
          balance: balance.toNumber(),
        };
      });

    const equity: any[] = Object.values(accountBalances)
      .filter((acc: any) => acc.accountType === 'EQUITY')
      .map((acc: any) => {
        const balance = acc.totalCredit.minus(acc.totalDebit);
        return {
          ...acc,
          balance: balance.toNumber(),
        };
      });

    // Current-period net profit (Revenue - Expenses up to asOfDate)
    let totalRevenue = new Decimal(0);
    let totalExpenses = new Decimal(0);
    for (const acc of Object.values(accountBalances) as any[]) {
      if (acc.accountType === 'REVENUE') {
        totalRevenue = totalRevenue.plus(
          acc.totalCredit.minus(acc.totalDebit),
        );
      } else if (acc.accountType === 'EXPENSE') {
        totalExpenses = totalExpenses.plus(
          acc.totalDebit.minus(acc.totalCredit),
        );
      }
    }
    const netProfit = totalRevenue.minus(totalExpenses);

    // Surface current-period profit on Equity line 3200-002 (Laba tahun berjalan)
    const currentProfitCode = '3200-002';
    const existingProfitLine = equity.find(
      (acc) => acc.accountCode === currentProfitCode,
    );
    if (existingProfitLine) {
      existingProfitLine.balance = new Decimal(
        existingProfitLine.balance,
      )
        .plus(netProfit)
        .toNumber();
    } else {
      const profitAccount = await this.prisma.chartOfAccount.findUnique({
        where: { code: currentProfitCode },
      });
      if (profitAccount) {
        equity.push({
          accountId: profitAccount.id,
          accountCode: profitAccount.code,
          accountName: profitAccount.name,
          accountType: profitAccount.accountType,
          accountSubType: (profitAccount as any).accountSubType ?? null,
          totalDebit: new Decimal(0),
          totalCredit: new Decimal(0),
          balance: netProfit.toNumber(),
        });
      } else if (!netProfit.isZero()) {
        equity.push({
          accountId: currentProfitCode,
          accountCode: currentProfitCode,
          accountName: 'Laba tahun berjalan',
          accountType: 'EQUITY',
          accountSubType: 'Ekuitas',
          totalDebit: new Decimal(0),
          totalCredit: new Decimal(0),
          balance: netProfit.toNumber(),
        });
      }
    }

    const totalAssets = assets.reduce((sum, acc) => sum + acc.balance, 0);
    const totalLiabilities = liabilities.reduce(
      (sum, acc) => sum + acc.balance,
      0,
    );
    const totalEquity = equity.reduce((sum, acc) => sum + acc.balance, 0);
    const totalLiabilitiesAndEquity = totalLiabilities + totalEquity;

    return {
      asOfDate: date.toISOString(),
      assets: {
        items: assets,
        total: totalAssets,
      },
      liabilities: {
        items: liabilities,
        total: totalLiabilities,
      },
      equity: {
        items: equity,
        total: totalEquity,
      },
      totals: {
        totalAssets,
        totalLiabilitiesAndEquity,
        difference: totalAssets - totalLiabilitiesAndEquity,
      },
    };
  }

  /**
   * Get Cash Flow Statement
   */
  async getCashFlow(
    startDate: string,
    endDate: string,
    branchId?: string | BranchFilter,
  ) {
    const start = new Date(startDate);
    const end = new Date(endDate);

    // Get Kas/Bank accounts by Tipe Akun with code-prefix fallback
    const allCashAccounts = await this.prisma.chartOfAccount.findMany({
      where: {
        isHeader: false,
        isActive: true,
        OR: [
          { accountSubType: 'Kas/Bank' },
          { code: { startsWith: '1101' } },
          { code: { startsWith: '1102' } },
        ],
      },
    });
    const cashAccountIds = allCashAccounts.map((acc) => acc.id);
    const cashAccountIdSet = new Set(cashAccountIds);

    // Get opening balances (before start date)
    const openingEntries = await this.prisma.journalEntry.findMany({
      where: {
        status: { in: REPORT_ENTRY_STATUSES },
        entryDate: { lt: start },
      },
      include: {
        lines: {
          where: {
            accountId: { in: cashAccountIds },
            ...(branchId ? this.branchLineFilter(branchId) : {}),
          },
        },
      },
    });

    let openingBalance = new Decimal(0);
    for (const entry of openingEntries) {
      for (const line of entry.lines) {
        openingBalance = openingBalance.plus(line.debitAmount);
        openingBalance = openingBalance.minus(line.creditAmount);
      }
    }

    // Get period entries touching Kas/Bank, loading ALL lines to classify by counterparts
    const periodEntries = await this.prisma.journalEntry.findMany({
      where: {
        status: { in: REPORT_ENTRY_STATUSES },
        entryDate: {
          gte: start,
          lte: end,
        },
        lines: {
          some: {
            accountId: { in: cashAccountIds },
            ...(branchId ? this.branchLineFilter(branchId) : {}),
          },
        },
      },
      include: {
        lines: {
          ...(branchId ? { where: this.branchLineFilter(branchId) } : {}),
          include: {
            account: true,
          },
        },
      },
      orderBy: { entryDate: 'asc' },
    });

    // Categorize cash flows by counterpart account type/subtype
    const operatingActivities: any[] = [];
    const investingActivities: any[] = [];
    const financingActivities: any[] = [];

    let periodNetChange = new Decimal(0);

    for (const entry of periodEntries) {
      const cashLines = entry.lines.filter((line) =>
        cashAccountIdSet.has(line.accountId),
      );
      const counterpartLines = entry.lines.filter(
        (line) => !cashAccountIdSet.has(line.accountId),
      );

      const counterpartCategories = counterpartLines.map((line) =>
        this.classifyCashFlowAccount(line.account),
      );
      let bucket: 'operating' | 'investing' | 'financing' = 'operating';
      if (counterpartCategories.includes('investing')) {
        bucket = 'investing';
      } else if (counterpartCategories.includes('financing')) {
        bucket = 'financing';
      }

      for (const line of cashLines) {
        const net = line.debitAmount.minus(line.creditAmount);
        periodNetChange = periodNetChange.plus(net);

        const item = {
          entryNumber: entry.entryNumber,
          description: entry.description,
          amount: net.toNumber(),
          date: entry.entryDate,
        };

        if (bucket === 'investing') {
          investingActivities.push(item);
        } else if (bucket === 'financing') {
          financingActivities.push(item);
        } else {
          operatingActivities.push(item);
        }
      }
    }

    const closingBalance = openingBalance.plus(periodNetChange);

    return {
      startDate: start.toISOString(),
      endDate: end.toISOString(),
      openingBalance: openingBalance.toNumber(),
      operatingActivities: {
        items: operatingActivities,
        total: operatingActivities.reduce((sum, item) => sum + item.amount, 0),
      },
      investingActivities: {
        items: investingActivities,
        total: investingActivities.reduce((sum, item) => sum + item.amount, 0),
      },
      financingActivities: {
        items: financingActivities,
        total: financingActivities.reduce((sum, item) => sum + item.amount, 0),
      },
      netChange: periodNetChange.toNumber(),
      closingBalance: closingBalance.toNumber(),
    };
  }

  /**
   * Get General Ledger (Buku Besar)
   */
  async getGeneralLedger(
    accountId: string,
    startDate: string,
    endDate: string,
    branchId?: string | BranchFilter,
  ) {
    const start = new Date(startDate);
    const end = new Date(endDate);
    const branchIdValue =
      typeof branchId === 'string' ? branchId : branchId?.branchId ?? null;

    const account = await this.prisma.chartOfAccount.findUnique({
      where: { id: accountId },
    });
    if (!account) {
      throw new NotFoundException('Account not found');
    }

    const debitNormal = ['ASSET', 'EXPENSE'].includes(account.accountType);
    const accountLineFilter = {
      accountId,
      ...(branchId ? this.branchLineFilter(branchId) : {}),
    };

    const openingEntries = await this.prisma.journalEntry.findMany({
      where: {
        status: { in: REPORT_ENTRY_STATUSES },
        entryDate: { lt: start },
      },
      include: {
        lines: {
          where: accountLineFilter,
        },
      },
    });

    let openingBalance = new Decimal(0);
    for (const entry of openingEntries) {
      for (const line of entry.lines) {
        const net = line.debitAmount.minus(line.creditAmount);
        openingBalance = debitNormal
          ? openingBalance.plus(net)
          : openingBalance.minus(net);
      }
    }

    const periodEntries = await this.prisma.journalEntry.findMany({
      where: {
        status: { in: REPORT_ENTRY_STATUSES },
        entryDate: { gte: start, lte: end },
        lines: {
          some: accountLineFilter,
        },
      },
      include: {
        lines: {
          where: accountLineFilter,
          include: {
            branch: true,
          },
        },
      },
      orderBy: [{ entryDate: 'asc' }, { createdAt: 'asc' }],
    });

    const entries: any[] = [];
    let runningBalance = openingBalance;
    let totalDebit = new Decimal(0);
    let totalCredit = new Decimal(0);

    for (const entry of periodEntries) {
      for (const line of entry.lines) {
        const debit = line.debitAmount;
        const credit = line.creditAmount;
        totalDebit = totalDebit.plus(debit);
        totalCredit = totalCredit.plus(credit);
        const net = debit.minus(credit);
        runningBalance = debitNormal
          ? runningBalance.plus(net)
          : runningBalance.minus(net);

        entries.push({
          id: line.id,
          journalEntryId: entry.id,
          entryNumber: entry.entryNumber,
          entryDate: entry.entryDate,
          description: entry.description,
          lineDescription: line.lineDescription ?? null,
          referenceType: entry.referenceType ?? null,
          referenceId: entry.referenceId ?? null,
          branchId: line.branchId ?? null,
          branchName: (line as any).branch?.name ?? null,
          debit: debit.toNumber(),
          credit: credit.toNumber(),
          runningBalance: runningBalance.toNumber(),
        });
      }
    }

    return {
      account,
      startDate: start.toISOString(),
      endDate: end.toISOString(),
      branchId: branchIdValue,
      openingBalance: openingBalance.toNumber(),
      closingBalance: runningBalance.toNumber(),
      totalDebit: totalDebit.toNumber(),
      totalCredit: totalCredit.toNumber(),
      entries,
    };
  }

  /**
   * Get AR Aging Report (delegates to AR service)
   */
  async getARAging(
    asOfDate?: string,
    branchFilter?: string | BranchFilter,
  ) {
    return this.arService.getAgingReport(asOfDate, branchFilter);
  }

  /**
   * Get Expense Summary
   */
  async getExpenseSummary(
    startDate: string,
    endDate: string,
    branchFilter?: string | BranchFilter,
  ) {
    const start = new Date(startDate);
    const end = new Date(endDate);
    const branchWhere =
      typeof branchFilter === 'string'
        ? branchFilter && branchFilter !== 'all'
          ? branchFilter
          : undefined
        : branchFilter
          ? toPrismaBranchWhere(branchFilter)
          : undefined;

    const expenses = await this.prisma.expense.findMany({
      where: {
        expenseDate: {
          gte: start,
          lte: end,
        },
        status: { in: ['approved', 'paid'] },
        ...(branchWhere !== undefined ? { branchId: branchWhere } : {}),
      },
      include: {
        glAccount: true,
        branch: true,
        department: true,
        items: {
          include: { glAccount: true },
          orderBy: { lineOrder: 'asc' },
        },
      },
    });

    // Group by category
    const byCategory = expenses.reduce((acc: any, exp) => {
      const category =
        exp.expenseCategory || exp.items?.[0]?.glAccount?.name || 'Lainnya';
      if (!acc[category]) {
        acc[category] = [];
      }
      acc[category].push({
        expenseNumber: exp.expenseNumber,
        date: exp.expenseDate,
        amount: exp.totalAmount.toNumber(),
        description: exp.description,
        branch: exp.branch?.name,
        department: exp.department?.name,
      });
      return acc;
    }, {});

    // Group by GL account
    const byGLAccount = expenses.reduce((acc: any, exp) => {
      if (exp.items && exp.items.length > 0) {
        for (const item of exp.items) {
          const accountCode = item.glAccount.code;
          if (!acc[accountCode]) {
            acc[accountCode] = {
              accountCode,
              accountName: item.glAccount.name,
              items: [],
              total: 0,
            };
          }
          const amount = item.amount.toNumber();
          acc[accountCode].items.push({
            expenseNumber: exp.expenseNumber,
            date: exp.expenseDate,
            amount,
            description: item.description || exp.description,
          });
          acc[accountCode].total += amount;
        }
      } else {
        const accountCode = exp.glAccount?.code || 'UNASSIGNED';
        const accountName = exp.glAccount?.name || 'Tanpa Akun';
        if (!acc[accountCode]) {
          acc[accountCode] = {
            accountCode,
            accountName,
            items: [],
            total: 0,
          };
        }
        const amount = exp.totalAmount.toNumber();
        acc[accountCode].items.push({
          expenseNumber: exp.expenseNumber,
          date: exp.expenseDate,
          amount,
          description: exp.description,
        });
        acc[accountCode].total += amount;
      }
      return acc;
    }, {});

    const total = expenses.reduce(
      (sum, exp) => sum + exp.totalAmount.toNumber(),
      0,
    );

    return {
      startDate: start.toISOString(),
      endDate: end.toISOString(),
      total,
      byCategory,
      byGLAccount: Object.values(byGLAccount),
      count: expenses.length,
    };
  }
}

