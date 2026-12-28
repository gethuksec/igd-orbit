import { Injectable, NotFoundException } from '@nestjs/common';
import { Decimal } from '@prisma/client/runtime/library';
import { PrismaService } from '../../../shared/services/prisma.service';
import {
  BranchFilter,
  toPrismaBranchWhere,
} from '../../../common/branch-access.util';

const ENTRY_STATUSES = ['posted', 'locked'];
const MONTH_LABELS = [
  'Januari',
  'Februari',
  'Maret',
  'April',
  'Mei',
  'Juni',
  'Juli',
  'Agustus',
  'September',
  'Oktober',
  'November',
  'Desember',
];

interface MonthBucket {
  debit: Decimal;
  credit: Decimal;
  count: number;
}

const toMonthIndex = (year: number, month: number) => year * 12 + (month - 1);

const monthKey = (year: number, month: number) =>
  `${year}-${String(month).padStart(2, '0')}`;

@Injectable()
export class CoaBalancesService {
  constructor(private prisma: PrismaService) {}

  private branchLineFilter(branchId?: string | BranchFilter) {
    if (!branchId) return {};
    if (typeof branchId === 'string') return { branchId };
    const branchWhere = toPrismaBranchWhere(branchId);
    return branchWhere !== undefined ? { branchId: branchWhere } : {};
  }

  private toDecimal(value: unknown): Decimal {
    if (value instanceof Decimal) return value;
    return new Decimal((value as any) ?? 0);
  }

  /**
   * Lightweight balance snapshot for ASSET Kas/Bank accounts as of a date:
   * sum(debit - credit) over posted/locked journal lines with entryDate <= asOfDate.
   */
  async getAccountBalanceAtDate(
    accountId: string,
    asOfDate: Date | string,
    branchFilter?: string | BranchFilter,
    tx?: any,
  ): Promise<number> {
    const client = tx ?? this.prisma;
    const lines = await client.journalEntryLine.findMany({
      where: {
        accountId,
        journalEntry: {
          status: { in: ENTRY_STATUSES },
          entryDate: { lte: new Date(asOfDate) },
        },
        ...this.branchLineFilter(branchFilter),
      },
      select: { debitAmount: true, creditAmount: true },
    });

    const total = (lines as any[]).reduce(
      (sum, line) =>
        sum
          .plus(this.toDecimal(line.debitAmount))
          .minus(this.toDecimal(line.creditAmount)),
      new Decimal(0),
    );
    return total.toNumber();
  }

  async getAccountBalances(
    accountId: string,
    branchId?: string | BranchFilter,
    year?: number,
  ) {
    const branchIdValue =
      typeof branchId === 'string' ? branchId : branchId?.branchId ?? null;
    const account = await this.prisma.chartOfAccount.findUnique({
      where: { id: accountId },
    });
    if (!account) {
      throw new NotFoundException('Account not found');
    }

    const debitNormal = ['ASSET', 'EXPENSE'].includes(account.accountType);
    const normalBalance: 'DEBIT' | 'CREDIT' = debitNormal ? 'DEBIT' : 'CREDIT';

    let targetAccountIds: string[];
    if (account.isHeader) {
      const allAccounts = await this.prisma.chartOfAccount.findMany({
        select: { id: true, parentId: true, isHeader: true },
      });

      const childrenByParent = new Map<
        string,
        Array<{ id: string; parentId: string | null; isHeader: boolean }>
      >();
      for (const row of allAccounts) {
        if (!row.parentId) continue;
        const siblings = childrenByParent.get(row.parentId) ?? [];
        siblings.push(row);
        childrenByParent.set(row.parentId, siblings);
      }

      const descendantLeaves: string[] = [];
      const queue = [...(childrenByParent.get(account.id) ?? [])];
      while (queue.length > 0) {
        const node = queue.shift()!;
        if (!node.isHeader) {
          descendantLeaves.push(node.id);
        }
        const children = childrenByParent.get(node.id);
        if (children) {
          queue.push(...children);
        }
      }

      targetAccountIds =
        descendantLeaves.length > 0 ? descendantLeaves : [account.id];
    } else {
      targetAccountIds = [account.id];
    }

    const lines = await this.prisma.journalEntryLine.findMany({
      where: {
        accountId: { in: targetAccountIds },
        journalEntry: { status: { in: ENTRY_STATUSES } },
        ...this.branchLineFilter(branchId),
      },
      include: {
        journalEntry: { select: { entryDate: true } },
      },
    });

    const buckets = new Map<string, MonthBucket>();
    const transactionYears = new Set<number>();

    for (const line of lines) {
      const entryDate = new Date(line.journalEntry.entryDate);
      const lineYear = entryDate.getUTCFullYear();
      const lineMonth = entryDate.getUTCMonth() + 1;
      const key = monthKey(lineYear, lineMonth);

      transactionYears.add(lineYear);

      const debit = this.toDecimal(line.debitAmount);
      const credit = this.toDecimal(line.creditAmount);
      const bucket = buckets.get(key);
      if (bucket) {
        bucket.debit = bucket.debit.plus(debit);
        bucket.credit = bucket.credit.plus(credit);
        bucket.count += 1;
      } else {
        buckets.set(key, { debit, credit, count: 1 });
      }
    }

    const now = new Date();
    const currentYear = now.getUTCFullYear();
    const currentMonth = now.getUTCMonth() + 1;

    const availableYearSet = new Set<number>(transactionYears);
    availableYearSet.add(currentYear);
    if (year !== undefined) {
      availableYearSet.add(year);
    }
    const availableYears = Array.from(availableYearSet).sort((a, b) => a - b);

    let startIndex: number;
    let endIndex: number;

    if (year !== undefined) {
      startIndex = toMonthIndex(year, 1);
      endIndex = toMonthIndex(year, 12);
    } else if (buckets.size === 0) {
      startIndex = toMonthIndex(currentYear, 1);
      endIndex = toMonthIndex(currentYear, 12);
    } else {
      let earliestIndex = Number.POSITIVE_INFINITY;
      for (const key of buckets.keys()) {
        const [keyYear, keyMonth] = key.split('-').map(Number);
        const index = toMonthIndex(keyYear, keyMonth);
        if (index < earliestIndex) earliestIndex = index;
      }
      const twelveMonthsAgo = toMonthIndex(currentYear, currentMonth - 12);
      startIndex = Math.min(earliestIndex, twelveMonthsAgo);
      endIndex = toMonthIndex(currentYear, currentMonth);
    }

    let runningBalance = new Decimal(0);
    for (const [key, bucket] of buckets.entries()) {
      const [keyYear, keyMonth] = key.split('-').map(Number);
      const index = toMonthIndex(keyYear, keyMonth);
      if (index < startIndex) {
        const net = debitNormal
          ? bucket.debit.minus(bucket.credit)
          : bucket.credit.minus(bucket.debit);
        runningBalance = runningBalance.plus(net);
      }
    }

    const rows = [];
    for (let index = startIndex; index <= endIndex; index += 1) {
      const rowYear = Math.floor(index / 12);
      const rowMonth = (index % 12) + 1;
      const key = monthKey(rowYear, rowMonth);
      const bucket = buckets.get(key);

      const totalDebit = bucket ? bucket.debit : new Decimal(0);
      const totalCredit = bucket ? bucket.credit : new Decimal(0);
      const netChange = debitNormal
        ? totalDebit.minus(totalCredit)
        : totalCredit.minus(totalDebit);
      const openingBalance = runningBalance;
      const closingBalance = openingBalance.plus(netChange);
      runningBalance = closingBalance;

      rows.push({
        key,
        year: rowYear,
        month: rowMonth,
        monthLabel: MONTH_LABELS[rowMonth - 1],
        openingBalance: openingBalance.toNumber(),
        totalDebit: totalDebit.toNumber(),
        totalCredit: totalCredit.toNumber(),
        netChange: netChange.toNumber(),
        closingBalance: closingBalance.toNumber(),
        transactionCount: bucket ? bucket.count : 0,
      });
    }

    return {
      account: {
        id: account.id,
        code: account.code,
        name: account.name,
        accountType: account.accountType,
        accountSubType: account.accountSubType ?? null,
        isHeader: account.isHeader,
        isActive: account.isActive,
        normalBalance,
      },
      branchId: branchIdValue,
      year: year ?? null,
      availableYears,
      rows,
    };
  }
}
