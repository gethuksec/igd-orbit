import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../shared/services/prisma.service';
import { BranchFilter, toPrismaBranchWhere } from '../../common/branch-access.util';
import { outletOnlyWhere } from '../../shared/utils/outlet-scope';
import { OutletTargetReportQueryDto } from './dto/outlet-targets.dto';
import {
  DEFAULT_OUTLET_TARGET_CONFIG,
  OutletTargetConfigDto,
  OutletTargetReportResponse,
  buildExpectedSection,
  buildGroupShares,
  buildMetricDataset,
  buildShiftSection,
  getPeriodContext,
  getWibDateParts,
} from './outlet-targets-calc.util';

const WIB_OFFSET_MS = 7 * 60 * 60 * 1000;

const EXCLUDED_SALES_STATUSES = [
  'void',
  'cancelled',
  'draft',
  'held',
  'written_off',
];

const SETTLED_PAYMENT_STATUSES = ['completed', 'paid', 'refunded'];

const EXCLUDED_SALES_PAYMENT_METHODS = ['credit', 'deposit'];

const TARGET_KEYS = [
  'SERVICE:OMZET',
  'SERVICE:TRANSAKSI',
  'SERVICE:CUSTOMER',
  'SPAREPART:OMZET',
  'SPAREPART:TRANSAKSI',
  'SPAREPART:CUSTOMER',
];

interface WibYearMonth {
  year: number;
  month: number;
}

interface BranchInfo {
  id: string;
  code: string;
  name: string;
}

type MonthBuckets = Map<number, number[]>;

@Injectable()
export class OutletTargetsReportService {
  constructor(private readonly prisma: PrismaService) {}

  async getReport(
    branchFilter: BranchFilter,
    query: OutletTargetReportQueryDto,
    now: Date = new Date(),
  ): Promise<OutletTargetReportResponse> {
    // 1. Resolve target branches
    let branches: BranchInfo[] = [];
    let isGroup = false;
    let branchId: string | null = null;
    let branchCode: string | null = null;
    let branchName = 'Semua Cabang (Group)';

    if (branchFilter.branchId) {
      const branch = await this.prisma.branch.findUnique({
        where: { id: branchFilter.branchId, deletedAt: null },
        select: { id: true, code: true, name: true },
      });
      if (!branch) {
        throw new NotFoundException('Cabang tidak ditemukan');
      }
      branches = [branch];
      isGroup = false;
      branchId = branch.id;
      branchCode = branch.code;
      branchName = branch.name;
    } else if (branchFilter.all) {
      const rows = await this.prisma.branch.findMany({
        where: outletOnlyWhere(),
        orderBy: { code: 'asc' },
        select: { id: true, code: true, name: true },
      });
      branches = rows ?? [];
      isGroup = true;
      branchId = null;
      branchCode = null;
      branchName = 'Semua Cabang (Group)';
    } else {
      const prismaWhere = toPrismaBranchWhere(branchFilter);
      const allowedIds =
        typeof prismaWhere === 'string'
          ? [prismaWhere]
          : prismaWhere?.in ?? branchFilter.branchIds ?? [];

      const rows = await this.prisma.branch.findMany({
        where: outletOnlyWhere({ id: { in: allowedIds } }),
        orderBy: { code: 'asc' },
        select: { id: true, code: true, name: true },
      });
      branches = rows ?? [];

      if (branches.length === 1) {
        const branch = branches[0];
        isGroup = false;
        branchId = branch.id;
        branchCode = branch.code;
        branchName = branch.name;
      } else {
        isGroup = branches.length > 1;
        branchId = null;
        branchCode = null;
        branchName = 'Semua Cabang (Group)';
      }
    }

    const targetBranchIds = branches.map((branch) => branch.id);

    // 2. Period & range
    const wibNow = getWibDateParts(now);
    const year = query.year ?? wibNow.year;
    const prevYear = year - 1;
    const period = getPeriodContext(year, now);
    const shiftMonth = query.shiftMonth ?? period.refMonth;

    const rangeStart = new Date(Date.UTC(prevYear, 0, 1) - WIB_OFFSET_MS);
    const rangeEnd = new Date(Date.UTC(year + 1, 0, 1) - WIB_OFFSET_MS - 1);

    // 3. Live realisasi buckets (current year + previous year)
    const srvOmzet = this.createBuckets(prevYear, year);
    const srvTrx = this.createBuckets(prevYear, year);
    const srvCustomer = this.createBuckets(prevYear, year);
    const slsOmzet = this.createBuckets(prevYear, year);
    const slsTrx = this.createBuckets(prevYear, year);

    const branchSrvOmzet = new Map<string, number>();
    const branchSlsOmzet = new Map<string, number>();
    const doneReadyByMonth = Array.from({ length: 12 }, () => 0);

    // 4. AR payments in range (used for both SLS and service-linked POS)
    const arPayments =
      (await this.prisma.aRPayment.findMany({
        where: {
          paymentDate: { gte: rangeStart, lte: rangeEnd },
          paymentMethod: { not: 'deposit' },
        },
        select: {
          id: true,
          invoiceId: true,
          paymentDate: true,
          amount: true,
          paymentMethod: true,
        },
      })) ?? [];

    const arInvoiceIds = [
      ...new Set(
        arPayments
          .map((payment: any) => payment?.invoiceId)
          .filter((id: any): id is string => typeof id === 'string' && id.length > 0),
      ),
    ];

    // 5. SLS transactions (sales/sparepart omzet + transaksi)
    const paymentRangeCondition = [
      { paidAt: { gte: rangeStart, lte: rangeEnd } },
      { paidAt: null, createdAt: { gte: rangeStart, lte: rangeEnd } },
    ];

    const slsTransactionRangeOr: any[] = [
      { createdAt: { gte: rangeStart, lte: rangeEnd } },
      { invoiceDate: { gte: rangeStart, lte: rangeEnd } },
      {
        payments: {
          some: {
            status: { in: SETTLED_PAYMENT_STATUSES },
            paymentMethod: { notIn: EXCLUDED_SALES_PAYMENT_METHODS },
            OR: paymentRangeCondition,
          },
        },
      },
    ];
    if (arInvoiceIds.length > 0) {
      slsTransactionRangeOr.push({ id: { in: arInvoiceIds } });
    }

    const slsTransactions =
      (await this.prisma.salesTransaction.findMany({
        where: {
          branchId: { in: targetBranchIds },
          isTransferOutlet: false,
          serviceOrderId: null,
          transactionType: { not: 'service' },
          status: { notIn: EXCLUDED_SALES_STATUSES },
          OR: slsTransactionRangeOr,
        },
        select: {
          id: true,
          branchId: true,
          status: true,
          paymentStatus: true,
          dueDate: true,
          invoiceDate: true,
          createdAt: true,
          downPaymentAmount: true,
          total: true,
          isTransferOutlet: true,
          serviceOrderId: true,
          transactionType: true,
          payments: {
            where: {
              status: { in: SETTLED_PAYMENT_STATUSES },
              paymentMethod: { notIn: EXCLUDED_SALES_PAYMENT_METHODS },
            },
            select: {
              id: true,
              amount: true,
              paidAt: true,
              createdAt: true,
              paymentMethod: true,
              status: true,
            },
          },
        },
      })) ?? [];

    const eligibleSlsTransactions = slsTransactions.filter((tx: any) =>
      this.isEligibleSlsTransaction(tx),
    );
    const eligibleSlsById = new Map<string, any>(
      eligibleSlsTransactions.map((tx: any) => [tx.id, tx]),
    );

    // A. SLS Omzet — direct Payments (cash-in, DP excluded)
    for (const tx of eligibleSlsTransactions) {
      const payments = (tx.payments ?? [])
        .filter((payment: any) => this.isAllowedSalesPayment(payment))
        .map((payment: any) => ({
          date: payment.paidAt ?? tx.invoiceDate ?? tx.createdAt,
          amount: this.toNumber(payment.amount),
        }))
        .filter((payment: any) => payment.amount !== 0)
        .sort(
          (a: any, b: any) =>
            new Date(a.date).getTime() - new Date(b.date).getTime(),
        );

      let remainingDp =
        tx.status === 'pending'
          ? Math.max(0, this.toNumber(tx.downPaymentAmount))
          : 0;

      for (const payment of payments) {
        let netAmount = payment.amount;
        if (remainingDp > 0 && netAmount > 0) {
          const deducted = Math.min(netAmount, remainingDp);
          netAmount -= deducted;
          remainingDp -= deducted;
        }
        if (netAmount === 0) continue;
        this.addAmount(slsOmzet, payment.date, netAmount);
        this.addBranchAmount(
          branchSlsOmzet,
          tx.branchId,
          payment.date,
          netAmount,
          year,
        );
      }
    }

    // A. SLS Omzet — ARPayments cash-in for eligible SLS invoices
    for (const arPayment of arPayments) {
      if (arPayment?.paymentMethod === 'deposit') continue;
      const tx = eligibleSlsById.get(arPayment?.invoiceId);
      if (!tx) continue;
      const amount = this.toNumber(arPayment.amount);
      if (amount === 0) continue;
      this.addAmount(slsOmzet, arPayment.paymentDate, amount);
      this.addBranchAmount(branchSlsOmzet, tx.branchId, arPayment.paymentDate, amount, year);
    }

    // B. SLS Transaksi — deal/closing invoice count
    for (const tx of eligibleSlsTransactions) {
      const isDeal =
        tx.status === 'completed' ||
        (tx.status === 'pending' &&
          (tx.dueDate != null ||
            tx.paymentStatus === 'partial' ||
            tx.paymentStatus === 'paid'));
      if (!isDeal) continue;
      this.addAmount(slsTrx, tx.invoiceDate ?? tx.createdAt, 1);
    }

    // 6. Service-linked POS invoices (up/cross-sell) + service transaksi/count
    const linkedPosTransactions =
      (await this.prisma.salesTransaction.findMany({
        where: {
          branchId: { in: targetBranchIds },
          isTransferOutlet: false,
          status: { notIn: EXCLUDED_SALES_STATUSES },
          OR: [
            { serviceOrderId: { not: null } },
            { transactionType: 'service' },
          ],
        },
        select: {
          id: true,
          branchId: true,
          status: true,
          paymentStatus: true,
          invoiceDate: true,
          createdAt: true,
          total: true,
          serviceOrderId: true,
          transactionType: true,
          isTransferOutlet: true,
          payments: {
            where: {
              status: { in: SETTLED_PAYMENT_STATUSES },
              paymentMethod: { notIn: EXCLUDED_SALES_PAYMENT_METHODS },
            },
            select: {
              id: true,
              amount: true,
              paidAt: true,
              createdAt: true,
              paymentMethod: true,
              status: true,
            },
          },
          serviceOrder: {
            select: {
              id: true,
              status: true,
              finalPrice: true,
              totalPrice: true,
              partsCost: true,
              laborCost: true,
              otherCost: true,
            },
          },
        },
      })) ?? [];

    const eligibleLinkedPos = linkedPosTransactions.filter((tx: any) =>
      this.isEligibleLinkedPosTransaction(tx),
    );

    const linkedServiceOrderIds = new Set<string>();
    for (const tx of eligibleLinkedPos) {
      if (tx.serviceOrderId != null) {
        linkedServiceOrderIds.add(tx.serviceOrderId);
      }
    }

    for (const tx of eligibleLinkedPos) {
      const txTotal = this.toNumber(tx.total);
      if (txTotal > 0) {
        this.addAmount(srvTrx, tx.invoiceDate ?? tx.createdAt, 1);
      }

      const entries = this.buildLinkedPosSettlementEntries(tx, arPayments);
      const settledTotal = entries.reduce((sum, entry) => sum + entry.amount, 0);
      const deduction = this.computeLinkedPosDeduction(tx.serviceOrder);

      if (settledTotal > 0) {
        let remainingDeduction = Math.min(deduction, settledTotal);
        const sortedEntries = [...entries].sort(
          (a, b) => new Date(a.date).getTime() - new Date(b.date).getTime(),
        );
        for (const entry of sortedEntries) {
          let netAmount = entry.amount;
          if (remainingDeduction > 0 && netAmount > 0) {
            const deducted = Math.min(netAmount, remainingDeduction);
            netAmount -= deducted;
            remainingDeduction -= deducted;
          }
          if (netAmount === 0) continue;
          this.addAmount(srvOmzet, entry.date, netAmount);
          this.addBranchAmount(
            branchSrvOmzet,
            tx.branchId,
            entry.date,
            netAmount,
            year,
          );
        }
      } else if (
        txTotal > 0 &&
        (tx.status === 'completed' || tx.paymentStatus === 'paid')
      ) {
        // Paid via service handover without explicit Payment/ARPayment rows.
        const netAmount = Math.max(0, txTotal - deduction);
        if (netAmount > 0) {
          const date = tx.invoiceDate ?? tx.createdAt;
          this.addAmount(srvOmzet, date, netAmount);
          this.addBranchAmount(branchSrvOmzet, tx.branchId, date, netAmount, year);
        }
      }
    }

    // 7. Sales returns (SLS omzet + service-linked POS omzet)
    const salesReturns =
      (await this.prisma.salesReturn.findMany({
        where: {
          branchId: { in: targetBranchIds },
          returnDate: { gte: rangeStart, lte: rangeEnd },
        },
        select: {
          id: true,
          branchId: true,
          returnDate: true,
          cashReturnAmount: true,
          transaction: {
            select: {
              isTransferOutlet: true,
              serviceOrderId: true,
              transactionType: true,
            },
          },
        },
      })) ?? [];

    for (const ret of salesReturns) {
      const cashReturn = this.toNumber(ret.cashReturnAmount);
      if (cashReturn === 0) continue;
      const linkedTx = ret.transaction;

      const isServiceLinkedReturn =
        linkedTx != null &&
        linkedTx.isTransferOutlet !== true &&
        (linkedTx.serviceOrderId != null || linkedTx.transactionType === 'service');

      if (isServiceLinkedReturn) {
        this.addAmount(srvOmzet, ret.returnDate, -cashReturn);
        this.addBranchAmount(
          branchSrvOmzet,
          ret.branchId,
          ret.returnDate,
          -cashReturn,
          year,
        );
        continue;
      }

      const excludedFromSls =
        linkedTx != null &&
        (linkedTx.isTransferOutlet === true ||
          linkedTx.serviceOrderId != null ||
          linkedTx.transactionType === 'service');
      if (!excludedFromSls) {
        this.addAmount(slsOmzet, ret.returnDate, -cashReturn);
        this.addBranchAmount(
          branchSlsOmzet,
          ret.branchId,
          ret.returnDate,
          -cashReturn,
          year,
        );
      }
    }

    // 8. Service orders done (SRV omzet + SRV transaksi)
    const doneOrders =
      (await this.prisma.serviceOrder.findMany({
        where: {
          branchId: { in: targetBranchIds },
          status: 'done',
          OR: [
            { completedAt: { gte: rangeStart, lte: rangeEnd } },
            {
              completedAt: null,
              receivedDate: { gte: rangeStart, lte: rangeEnd },
            },
          ],
        },
        select: {
          id: true,
          branchId: true,
          status: true,
          finalPrice: true,
          totalPrice: true,
          estimatedCost: true,
          laborCost: true,
          partsCost: true,
          otherCost: true,
          completedAt: true,
          receivedDate: true,
          paymentMethod: true,
          partsUsed: {
            select: { totalPrice: true, unitPrice: true },
          },
        },
      })) ?? [];

    for (const order of doneOrders) {
      if (order.status != null && order.status !== 'done') continue;
      const doneDate = order.completedAt ?? order.receivedDate;
      if (!doneDate) continue;

      let baseAmount = 0;
      if (order.paymentMethod !== 'deposit') {
        const rawAmount =
          order.finalPrice ?? order.totalPrice ?? order.estimatedCost ?? 0;
        baseAmount = this.toNumber(rawAmount);
      }
      if (baseAmount !== 0) {
        this.addAmount(srvOmzet, doneDate, baseAmount);
        this.addBranchAmount(
          branchSrvOmzet,
          order.branchId,
          doneDate,
          baseAmount,
          year,
        );
      }

      // SRV Transaksi: +1 per done service order
      this.addAmount(srvTrx, doneDate, 1);

      const pricedParts = (order.partsUsed ?? []).reduce(
        (sum: number, part: any) => sum + this.toNumber(part?.totalPrice),
        0,
      );
      if (pricedParts > 0 && !linkedServiceOrderIds.has(order.id)) {
        this.addAmount(srvTrx, doneDate, 1);
      }
    }

    // 9. Customer (ALL ServiceOrder statuses) + Ach Teknisi (done + ready)
    const receivedOrders =
      (await this.prisma.serviceOrder.findMany({
        where: {
          branchId: { in: targetBranchIds },
          receivedDate: { gte: rangeStart, lte: rangeEnd },
        },
        select: {
          id: true,
          branchId: true,
          status: true,
          receivedDate: true,
        },
      })) ?? [];

    for (const order of receivedOrders) {
      if (!order.receivedDate) continue;
      this.addAmount(srvCustomer, order.receivedDate, 1);

      const ym = this.toWibYearMonth(order.receivedDate);
      if (
        ym.year === year &&
        (order.status === 'done' || order.status === 'ready')
      ) {
        doneReadyByMonth[ym.month - 1] += 1;
      }
    }

    // 10. ServiceReturn resolved refunds/discounts (SRV omzet only)
    const serviceReturns =
      (await this.prisma.serviceReturn.findMany({
        where: {
          serviceOrder: { branchId: { in: targetBranchIds } },
          status: 'resolved',
          resolutionType: { in: ['refund', 'discount'] },
          refundAmount: { gt: 0 },
          OR: [
            { resolvedAt: { gte: rangeStart, lte: rangeEnd } },
            {
              resolvedAt: null,
              updatedAt: { gte: rangeStart, lte: rangeEnd },
            },
          ],
        },
        select: {
          id: true,
          refundAmount: true,
          resolutionType: true,
          status: true,
          resolvedAt: true,
          updatedAt: true,
          serviceOrder: { select: { branchId: true } },
        },
      })) ?? [];

    for (const sr of serviceReturns) {
      if (sr.status != null && sr.status !== 'resolved') continue;
      if (
        sr.resolutionType != null &&
        sr.resolutionType !== 'refund' &&
        sr.resolutionType !== 'discount'
      ) {
        continue;
      }
      const refundAmount = this.toNumber(sr.refundAmount);
      if (refundAmount <= 0) continue;
      const date = sr.resolvedAt ?? sr.updatedAt;
      if (!date) continue;
      const branchIdForReturn = sr.serviceOrder?.branchId ?? null;

      this.addAmount(srvOmzet, date, -refundAmount);
      this.addBranchAmount(
        branchSrvOmzet,
        branchIdForReturn,
        date,
        -refundAmount,
        year,
      );
    }

    // 11. Stored targets, config, and available years
    const [storedTargets, storedConfigs, targetYearRows] = await Promise.all([
      this.prisma.outletTarget.findMany({
        where: { branchId: { in: targetBranchIds }, year },
      }),
      this.prisma.outletTargetConfig.findMany({
        where: { branchId: { in: targetBranchIds }, year },
      }),
      this.prisma.outletTarget.findMany({
        where: { branchId: { in: targetBranchIds } },
        select: { year: true },
        distinct: ['year'],
      }),
    ]);

    const config = this.buildConfig(storedConfigs ?? [], targetBranchIds[0]);
    const targetMap = this.buildTargetMap(storedTargets ?? [], year, isGroup);
    const branchSrvTargets = new Map<string, number>();
    const branchSlsTargets = new Map<string, number>();
    for (const row of storedTargets ?? []) {
      if (!row) continue;
      if (row.year != null && Number(row.year) !== year) continue;
      if (!row.branchId) continue;
      const target = this.toNumber(row.target);
      if (row.stream === 'SERVICE' && row.metric === 'OMZET') {
        branchSrvTargets.set(
          row.branchId,
          (branchSrvTargets.get(row.branchId) ?? 0) + target,
        );
      } else if (row.stream === 'SPAREPART' && row.metric === 'OMZET') {
        branchSlsTargets.set(
          row.branchId,
          (branchSlsTargets.get(row.branchId) ?? 0) + target,
        );
      }
    }

    const availableYears = this.buildAvailableYears(
      targetYearRows ?? [],
      wibNow.year,
    );

    // 12. Build report sections via calc helpers
    const srvOmzetTarget = targetMap['SERVICE:OMZET'].target;
    const srvTrxTarget = targetMap['SERVICE:TRANSAKSI'].target;
    const srvCustomerTarget = targetMap['SERVICE:CUSTOMER'].target;
    const slsOmzetTarget = targetMap['SPAREPART:OMZET'].target;
    const slsTrxTarget = targetMap['SPAREPART:TRANSAKSI'].target;

    const srvOmzetActualPrev = this.getYearArray(srvOmzet, prevYear);
    const srvOmzetActual = this.getYearArray(srvOmzet, year);
    const srvTrxPrev = this.getYearArray(srvTrx, prevYear);
    const srvTrxActual = this.getYearArray(srvTrx, year);
    const srvCustomerPrev = this.getYearArray(srvCustomer, prevYear);
    const srvCustomerActual = this.getYearArray(srvCustomer, year);
    const slsOmzetActualPrev = this.getYearArray(slsOmzet, prevYear);
    const slsOmzetActual = this.getYearArray(slsOmzet, year);
    const slsTrxPrev = this.getYearArray(slsTrx, prevYear);
    const slsTrxActual = this.getYearArray(slsTrx, year);

    const buildMonths = (params: {
      target: number[];
      kontribusi: number[];
      prev: number[];
      realisasi: number[];
      prevTrx?: number[];
      realisasiTrx?: number[];
    }) =>
      Array.from({ length: 12 }, (_, index) => ({
        month: index + 1,
        prev: params.prev[index] ?? 0,
        kontribusi: params.kontribusi[index] ?? 0,
        target: params.target[index] ?? 0,
        realisasi: params.realisasi[index] ?? 0,
        ...(params.prevTrx || params.realisasiTrx
          ? {
              prevTrx: params.prevTrx?.[index] ?? 0,
              realisasiTrx: params.realisasiTrx?.[index] ?? 0,
            }
          : {}),
      }));

    const serviceOmzetDataset = buildMetricDataset({
      kind: 'omzet',
      year,
      months: buildMonths({
        target: srvOmzetTarget,
        kontribusi: targetMap['SERVICE:OMZET'].kontribusi,
        prev: srvOmzetActualPrev,
        realisasi: srvOmzetActual,
        prevTrx: srvTrxPrev,
        realisasiTrx: srvTrxActual,
      }),
      config,
      period,
    });

    const serviceTransaksiDataset = buildMetricDataset({
      kind: 'count',
      year,
      months: buildMonths({
        target: srvTrxTarget,
        kontribusi: targetMap['SERVICE:TRANSAKSI'].kontribusi,
        prev: srvTrxPrev,
        realisasi: srvTrxActual,
      }),
      config,
      period,
    });

    const serviceCustomerDataset = buildMetricDataset({
      kind: 'count',
      year,
      months: buildMonths({
        target: srvCustomerTarget,
        kontribusi: targetMap['SERVICE:CUSTOMER'].kontribusi,
        prev: srvCustomerPrev,
        realisasi: srvCustomerActual,
      }),
      config,
      period,
    });

    const sparepartOmzetDataset = buildMetricDataset({
      kind: 'omzet',
      year,
      months: buildMonths({
        target: slsOmzetTarget,
        kontribusi: targetMap['SPAREPART:OMZET'].kontribusi,
        prev: slsOmzetActualPrev,
        realisasi: slsOmzetActual,
        prevTrx: slsTrxPrev,
        realisasiTrx: slsTrxActual,
      }),
      config,
      period,
    });

    const sparepartTransaksiDataset = buildMetricDataset({
      kind: 'count',
      year,
      months: buildMonths({
        target: slsTrxTarget,
        kontribusi: targetMap['SPAREPART:TRANSAKSI'].kontribusi,
        prev: slsTrxPrev,
        realisasi: slsTrxActual,
      }),
      config,
      period,
    });

    const sparepartCustomerDataset = buildMetricDataset({
      kind: 'count',
      year,
      months: buildMonths({
        target: targetMap['SPAREPART:CUSTOMER'].target,
        kontribusi: targetMap['SPAREPART:CUSTOMER'].kontribusi,
        prev: Array.from({ length: 12 }, () => 0),
        realisasi: Array.from({ length: 12 }, () => 0),
      }),
      config,
      period,
    });

    const shift = buildShiftSection({
      shiftMonth,
      branchLabel: branchName,
      srvOmzetTarget,
      srvTrxTarget,
      srvCustomerTarget,
      slsOmzetTarget,
      slsTrxTarget,
      doneReadyByMonth,
      config,
    });

    const expected = buildExpectedSection({
      srvOmzetTarget,
      srvKontribusi: targetMap['SERVICE:OMZET'].kontribusi,
      slsOmzetTarget,
      slsKontribusi: targetMap['SPAREPART:OMZET'].kontribusi,
      config,
    });

    const groupShares = isGroup
      ? buildGroupShares(
          branches.map((branch) => ({
            branchId: branch.id,
            branchCode: branch.code,
            branchName: branch.name,
            srvTarget: branchSrvTargets.get(branch.id) ?? 0,
            slsTarget: branchSlsTargets.get(branch.id) ?? 0,
            srvRealisasi: branchSrvOmzet.get(branch.id) ?? 0,
            slsRealisasi: branchSlsOmzet.get(branch.id) ?? 0,
          })),
        )
      : [];

    const response = {
      branchId: branchId ?? null,
      branchCode: branchCode ?? null,
      branchName,
      year,
      period,
      config,
      service: {
        omzet: serviceOmzetDataset,
        transaksi: serviceTransaksiDataset,
        customer: serviceCustomerDataset,
      },
      sparepart: {
        omzet: sparepartOmzetDataset,
        transaksi: sparepartTransaksiDataset,
        customer: sparepartCustomerDataset,
      },
      shift,
      expected,
      groupShares,
      meta: {
        branchId: branchId ?? null,
        branchCode: branchCode ?? null,
        branchName,
        year,
        prevYear,
        isGroup,
        shiftMonth,
        availableYears,
      },
      availableYears,
      isGroup,
    };

    return response as unknown as OutletTargetReportResponse;
  }

  private toNumber(value: any, fallback = 0): number {
    if (value === null || value === undefined) return fallback;
    if (typeof value === 'number') {
      return Number.isFinite(value) ? value : fallback;
    }
    if (typeof value?.toNumber === 'function') {
      const parsed = value.toNumber();
      return Number.isFinite(parsed) ? parsed : fallback;
    }
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : fallback;
  }

  private toWibYearMonth(date: Date | string): WibYearMonth {
    const source = date instanceof Date ? date : new Date(date);
    const wib = new Date(source.getTime() + WIB_OFFSET_MS);
    return {
      year: wib.getUTCFullYear(),
      month: wib.getUTCMonth() + 1,
    };
  }

  private createBuckets(prevYear: number, year: number): MonthBuckets {
    return new Map<number, number[]>([
      [prevYear, Array.from({ length: 12 }, () => 0)],
      [year, Array.from({ length: 12 }, () => 0)],
    ]);
  }

  private getYearArray(buckets: MonthBuckets, year: number): number[] {
    return buckets.get(year) ?? Array.from({ length: 12 }, () => 0);
  }

  private addAmount(
    buckets: MonthBuckets,
    date: Date | string | null | undefined,
    amount: number,
  ): void {
    if (!date || amount === 0 || !Number.isFinite(amount)) return;
    const ym = this.toWibYearMonth(date);
    const yearBucket = buckets.get(ym.year);
    if (!yearBucket) return;
    if (ym.month < 1 || ym.month > 12) return;
    yearBucket[ym.month - 1] += amount;
  }

  private addBranchAmount(
    branchMap: Map<string, number>,
    branchId: string | null | undefined,
    date: Date | string | null | undefined,
    amount: number,
    targetYear: number,
  ): void {
    if (!branchId || !date || amount === 0 || !Number.isFinite(amount)) return;
    const ym = this.toWibYearMonth(date);
    if (ym.year !== targetYear) return;
    branchMap.set(branchId, (branchMap.get(branchId) ?? 0) + amount);
  }

  private isAllowedSalesPayment(payment: any): boolean {
    if (!payment) return false;
    if (
      payment.status != null &&
      !SETTLED_PAYMENT_STATUSES.includes(payment.status)
    ) {
      return false;
    }
    if (
      payment.paymentMethod != null &&
      EXCLUDED_SALES_PAYMENT_METHODS.includes(payment.paymentMethod)
    ) {
      return false;
    }
    return true;
  }

  private isEligibleSlsTransaction(tx: any): boolean {
    if (!tx) return false;
    if (tx.isTransferOutlet === true) return false;
    if (tx.serviceOrderId != null) return false;
    if (tx.transactionType === 'service') return false;
    if (
      tx.status != null &&
      EXCLUDED_SALES_STATUSES.includes(tx.status)
    ) {
      return false;
    }
    return true;
  }

  private isEligibleLinkedPosTransaction(tx: any): boolean {
    if (!tx) return false;
    if (tx.isTransferOutlet === true) return false;
    if (
      tx.status != null &&
      EXCLUDED_SALES_STATUSES.includes(tx.status)
    ) {
      return false;
    }
    return (
      tx.serviceOrderId != null ||
      tx.transactionType === 'service'
    );
  }

  private buildLinkedPosSettlementEntries(
    tx: any,
    arPayments: any[],
  ): Array<{ date: Date | string; amount: number }> {
    const entries: Array<{ date: Date | string; amount: number }> = [];

    for (const payment of tx.payments ?? []) {
      if (!this.isAllowedSalesPayment(payment)) continue;
      const amount = this.toNumber(payment.amount);
      if (amount === 0) continue;
      const date = payment.paidAt ?? tx.invoiceDate ?? tx.createdAt;
      if (!date) continue;
      entries.push({ date, amount });
    }

    for (const arPayment of arPayments ?? []) {
      if (!arPayment || arPayment.invoiceId !== tx.id) continue;
      if (arPayment.paymentMethod === 'deposit') continue;
      const amount = this.toNumber(arPayment.amount);
      if (amount === 0) continue;
      if (!arPayment.paymentDate) continue;
      entries.push({ date: arPayment.paymentDate, amount });
    }

    return entries;
  }

  private computeLinkedPosDeduction(serviceOrder: any): number {
    if (!serviceOrder) return 0;
    const partsCost = this.toNumber(serviceOrder.partsCost);
    if (partsCost <= 0) return 0;
    if (serviceOrder.finalPrice == null) return 0;
    const finalPrice = this.toNumber(serviceOrder.finalPrice);
    const components =
      partsCost +
      this.toNumber(serviceOrder.laborCost) +
      this.toNumber(serviceOrder.otherCost);
    return Math.abs(finalPrice - components) < 1 ? partsCost : 0;
  }

  private buildConfig(
    configRows: any[],
    primaryBranchId?: string,
  ): OutletTargetConfigDto {
    const row =
      configRows.find(
        (config: any) => config?.branchId === primaryBranchId,
      ) ?? configRows[0];

    const fallback = DEFAULT_OUTLET_TARGET_CONFIG;
    return {
      shiftCount: this.toNumber(row?.shiftCount, fallback.shiftCount),
      daysPerMonth: this.toNumber(row?.daysPerMonth, fallback.daysPerMonth),
      csOmzetFactor: this.toNumber(row?.csOmzetFactor, fallback.csOmzetFactor),
      csTrxFactor: this.toNumber(row?.csTrxFactor, fallback.csTrxFactor),
      csRatingFactor: this.toNumber(
        row?.csRatingFactor,
        fallback.csRatingFactor,
      ),
      seOmzetFactor: this.toNumber(row?.seOmzetFactor, fallback.seOmzetFactor),
      seTrxFactor: this.toNumber(row?.seTrxFactor, fallback.seTrxFactor),
      tcDoneFactor: this.toNumber(row?.tcDoneFactor, fallback.tcDoneFactor),
      expectedSrvPct: this.toNumber(
        row?.expectedSrvPct,
        fallback.expectedSrvPct,
      ),
      expectedSlsPct: this.toNumber(
        row?.expectedSlsPct,
        fallback.expectedSlsPct,
      ),
    };
  }

  private buildTargetMap(
    rows: any[],
    year: number,
    isGroup: boolean,
  ): Record<string, { target: number[]; kontribusi: number[] }> {
    const map: Record<string, { target: number[]; kontribusi: number[] }> = {};
    for (const key of TARGET_KEYS) {
      map[key] = {
        target: Array.from({ length: 12 }, () => 0),
        kontribusi: Array.from({ length: 12 }, () => 0),
      };
    }

    for (const row of rows ?? []) {
      if (!row) continue;
      if (row.year != null && Number(row.year) !== year) continue;
      const key = `${row.stream}:${row.metric}`;
      const entry = map[key];
      if (!entry) continue;
      const monthIndex = Number(row.month) - 1;
      if (
        !Number.isInteger(monthIndex) ||
        monthIndex < 0 ||
        monthIndex > 11
      ) {
        continue;
      }
      entry.target[monthIndex] += this.toNumber(row.target);
      if (!isGroup) {
        entry.kontribusi[monthIndex] += this.toNumber(row.kontribusi);
      }
    }

    if (isGroup) {
      for (const key of TARGET_KEYS) {
        const entry = map[key];
        const annualTarget = entry.target.reduce((sum, value) => sum + value, 0);
        entry.kontribusi = entry.target.map((monthTarget) =>
          annualTarget > 0 ? (monthTarget / annualTarget) * 100 : 0,
        );
      }
    }

    return map;
  }

  private buildAvailableYears(rows: any[], currentYear: number): number[] {
    const years = new Set<number>([
      currentYear - 1,
      currentYear,
      currentYear + 1,
    ]);
    for (const row of rows ?? []) {
      const year = Number(row?.year);
      if (Number.isInteger(year)) years.add(year);
    }
    return [...years].sort((a, b) => b - a);
  }
}
