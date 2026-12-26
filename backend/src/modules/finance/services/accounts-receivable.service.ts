import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ForbiddenException,
  Optional,
  Logger,
} from '@nestjs/common';
import { PrismaService } from '../../../shared/services/prisma.service';
import {
  BranchFilter,
  toPrismaBranchWhere,
} from '../../../common/branch-access.util';
import { RecordARPaymentDto } from '../dto/record-ar-payment.dto';
import { WriteOffARDto } from '../dto/write-off-ar.dto';
import { Decimal } from '@prisma/client/runtime/library';
import { JournalEntriesService } from './journal-entries.service';
import { CoaResolverService } from './coa-resolver.service';
import { CustomersService } from '../../customers/customers.service';

@Injectable()
export class AccountsReceivableService {
  private readonly logger = new Logger(AccountsReceivableService.name);

  constructor(
    private prisma: PrismaService,
    private journalEntriesService: JournalEntriesService,
    private coaResolver: CoaResolverService,
    @Optional() private readonly customersService?: CustomersService,
  ) {}

  private resolveBranchWhere(
    branchFilter?: BranchFilter | string,
  ): string | { in: string[] } | undefined {
    if (!branchFilter) return undefined;
    if (typeof branchFilter === 'string') {
      return branchFilter && branchFilter !== 'all' ? branchFilter : undefined;
    }
    return toPrismaBranchWhere(branchFilter);
  }

  private assertBranchAccess(
    branchId: string | null | undefined,
    branchFilter?: BranchFilter,
  ): void {
    if (!branchFilter || branchFilter.all) return;
    const allowed = branchFilter.branchId
      ? [branchFilter.branchId]
      : branchFilter.branchIds ?? [];
    if (!branchId || !allowed.includes(branchId)) {
      throw new ForbiddenException('You do not have access to this branch.');
    }
  }

  private toAmount(value: any): number {
    if (value === null || value === undefined) return 0;
    if (typeof value === 'number') return value;
    if (typeof value.toNumber === 'function') return value.toNumber();
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : 0;
  }

  private calculatePaidAmount(
    payments: Array<{ paymentMethod?: string | null; amount: any; status?: string | null }> = [],
    arPayments: Array<{ amount: any }> = [],
  ): number {
    const paymentPaid = payments
      .filter(
        (p) =>
          p.paymentMethod !== 'credit' &&
          (!p.status || p.status === 'completed'),
      )
      .reduce((sum, p) => sum + this.toAmount(p.amount), 0);
    const arPaid = arPayments.reduce(
      (sum, p) => sum + this.toAmount(p.amount),
      0,
    );
    return paymentPaid + arPaid;
  }

  private isCreditTransaction(txn: {
    paymentStatus?: string | null;
    status?: string | null;
    payments?: Array<{ paymentMethod?: string | null }>;
  }): boolean {
    const hasCreditPayment = (txn.payments || []).some(
      (p) => p.paymentMethod === 'credit',
    );
    return (
      hasCreditPayment ||
      txn.paymentStatus === 'pending' ||
      txn.paymentStatus === 'partial' ||
      txn.paymentStatus === 'paid_partial' ||
      txn.status === 'paid_partial'
    );
  }

  /**
   * Generate payment number: ARP-YYYYMMDD-XXXXXX
   */
  private generatePaymentNumber(): string {
    const date = new Date();
    const dateStr = date.toISOString().slice(0, 10).replace(/-/g, '');
    const random = Math.floor(Math.random() * 1000000)
      .toString()
      .padStart(6, '0');
    return `ARP-${dateStr}-${random}`;
  }

  /**
   * Generate write-off number: WO-YYYYMMDD-XXXXXX
   */
  private generateWriteOffNumber(): string {
    const date = new Date();
    const dateStr = date.toISOString().slice(0, 10).replace(/-/g, '');
    const random = Math.floor(Math.random() * 1000000)
      .toString()
      .padStart(6, '0');
    return `WO-${dateStr}-${random}`;
  }

  /**
   * Get AR aging report
   */
  async getAgingReport(
    asOfDate?: string,
    branchFilter?: BranchFilter | string,
  ) {
    const date = asOfDate ? new Date(asOfDate) : new Date();
    const branchWhere = this.resolveBranchWhere(branchFilter);

    // Get all sales transactions that are not fully paid
    const transactions = await this.prisma.salesTransaction.findMany({
      where: {
        status: { in: ['completed', 'paid_partial'] },
        ...(branchWhere !== undefined ? { branchId: branchWhere } : {}),
        OR: [
          { paymentStatus: { in: ['pending', 'partial', 'paid_partial'] } },
          { status: 'paid_partial' },
        ],
      },
      include: {
        customer: true,
        payments: true,
      },
    });

    const invoiceIds = transactions.map((txn) => txn.id);
    const arPayments = invoiceIds.length
      ? await this.prisma.aRPayment.findMany({
          where: { invoiceId: { in: invoiceIds } },
        })
      : [];
    const arPaymentsByInvoice = new Map<string, any[]>();
    for (const payment of arPayments) {
      const list = arPaymentsByInvoice.get(payment.invoiceId) || [];
      list.push(payment);
      arPaymentsByInvoice.set(payment.invoiceId, list);
    }

    // Filter to only credit transactions (those with credit payments or pending payment)
    const creditTransactions = transactions.filter((txn) =>
      this.isCreditTransaction(txn),
    );

    // Calculate aging for each transaction
    const agingData = creditTransactions
      .map((txn) => {
        const totalAmount = this.toAmount(txn.total);
        const paidAmount = this.calculatePaidAmount(
          txn.payments,
          arPaymentsByInvoice.get(txn.id) || [],
        );
        const outstanding = totalAmount - paidAmount;

        if (outstanding <= 0) {
          return null; // Skip fully paid
        }

        const daysOverdue = Math.floor(
          (date.getTime() - txn.createdAt.getTime()) / (1000 * 60 * 60 * 24),
        );

        let agingBucket: string;
        if (daysOverdue <= 30) {
          agingBucket = 'current';
        } else if (daysOverdue <= 60) {
          agingBucket = '31-60';
        } else if (daysOverdue <= 90) {
          agingBucket = '61-90';
        } else {
          agingBucket = '90+';
        }

        return {
          invoiceId: txn.id,
          invoiceNumber: txn.transactionNumber,
          customerId: txn.customerId,
          customerName: txn.customer?.name || 'Unknown',
          invoiceDate: txn.createdAt,
          totalAmount,
          paidAmount,
          outstanding,
          daysOverdue,
          agingBucket,
        };
      })
      .filter((item) => item !== null);

    // Group by customer and aging bucket
    const summary = agingData.reduce((acc: any, item: any) => {
      if (!acc[item.customerId]) {
        acc[item.customerId] = {
          customerId: item.customerId,
          customerName: item.customerName,
          current: 0,
          '31-60': 0,
          '61-90': 0,
          '90+': 0,
          total: 0,
        };
      }

      acc[item.customerId][item.agingBucket] += item.outstanding;
      acc[item.customerId].total += item.outstanding;

      return acc;
    }, {});

    return {
      asOfDate: date.toISOString(),
      details: agingData,
      summary: Object.values(summary),
      totals: {
        current: agingData
          .filter((item: any) => item.agingBucket === 'current')
          .reduce((sum: number, item: any) => sum + item.outstanding, 0),
        '31-60': agingData
          .filter((item: any) => item.agingBucket === '31-60')
          .reduce((sum: number, item: any) => sum + item.outstanding, 0),
        '61-90': agingData
          .filter((item: any) => item.agingBucket === '61-90')
          .reduce((sum: number, item: any) => sum + item.outstanding, 0),
        '90+': agingData
          .filter((item: any) => item.agingBucket === '90+')
          .reduce((sum: number, item: any) => sum + item.outstanding, 0),
      },
    };
  }

  /**
   * Get customer AR detail
   */
  async getCustomerAR(
    customerId: string,
    branchFilter?: BranchFilter | string,
  ) {
    const customer = await this.prisma.customer.findUnique({
      where: { id: customerId },
    });

    if (!customer) {
      throw new NotFoundException('Customer not found');
    }
    const branchWhere = this.resolveBranchWhere(branchFilter);

    const transactions = await this.prisma.salesTransaction.findMany({
      where: {
        customerId,
        status: { in: ['completed', 'paid_partial'] },
        ...(branchWhere !== undefined ? { branchId: branchWhere } : {}),
        OR: [
          { paymentStatus: { in: ['pending', 'partial', 'paid_partial'] } },
          { status: 'paid_partial' },
        ],
      },
      include: {
        payments: true,
        branch: { select: { id: true, name: true } },
      },
      orderBy: { createdAt: 'desc' },
    });

    const invoiceIds = transactions.map((txn) => txn.id);
    const arPayments = invoiceIds.length
      ? await this.prisma.aRPayment.findMany({
          where: { invoiceId: { in: invoiceIds } },
        })
      : [];
    const arPaymentsByInvoice = new Map<string, any[]>();
    for (const payment of arPayments) {
      const list = arPaymentsByInvoice.get(payment.invoiceId) || [];
      list.push(payment);
      arPaymentsByInvoice.set(payment.invoiceId, list);
    }

    // Filter to only credit transactions (those with credit payments or pending payment)
    const creditTransactions = transactions.filter((txn) =>
      this.isCreditTransaction(txn),
    );

    const arDetails = creditTransactions
      .map((txn) => {
        const totalAmount = this.toAmount(txn.total);
        const paidAmount = this.calculatePaidAmount(
          txn.payments,
          arPaymentsByInvoice.get(txn.id) || [],
        );
        const outstanding = totalAmount - paidAmount;

        return {
          invoiceId: txn.id,
          invoiceNumber: txn.transactionNumber,
          invoiceDate: txn.createdAt,
          branchId: txn.branchId ?? null,
          branchName: txn.branch?.name ?? null,
          branch: txn.branch
            ? { id: txn.branch.id, name: txn.branch.name }
            : null,
          isTransferOutlet: Boolean(txn.isTransferOutlet),
          targetBranchId: txn.targetBranchId ?? null,
          totalAmount,
          paidAmount,
          outstanding,
          daysOverdue: Math.floor(
            (new Date().getTime() - txn.createdAt.getTime()) /
              (1000 * 60 * 60 * 24),
          ),
        };
      })
      .filter((item) => item.outstanding > 0);

    const totalOutstanding = arDetails.reduce(
      (sum, item) => sum + item.outstanding,
      0,
    );

    return {
      customer: {
        id: customer.id,
        name: customer.name,
        customerCode: customer.customerCode,
      },
      invoices: arDetails,
      totalOutstanding,
    };
  }

  /**
   * Record AR payment
   */
  async recordPayment(
    invoiceId: string,
    dto: RecordARPaymentDto,
    userId: string,
    branchFilter?: BranchFilter,
  ) {
    const invoice = await this.prisma.salesTransaction.findUnique({
      where: { id: invoiceId },
      include: {
        customer: true,
        payments: true,
      },
    });

    if (!invoice) {
      throw new NotFoundException('Invoice not found');
    }
    this.assertBranchAccess(invoice.branchId, branchFilter);

    // Check if invoice has credit payment (AR only applies to credit transactions)
    const hasCreditPayment = invoice.payments.some(
      (p) => p.paymentMethod === 'credit',
    );
    if (!hasCreditPayment && invoice.paymentStatus !== 'pending') {
      throw new BadRequestException('Invoice is not a credit transaction');
    }

    const totalAmount = this.toAmount(invoice.total);
    const existingArPayments = await this.prisma.aRPayment.findMany({
      where: { invoiceId },
    });
    const paidAmount = this.calculatePaidAmount(
      invoice.payments,
      existingArPayments,
    );
    const outstanding = totalAmount - paidAmount;

    if (dto.amount > outstanding) {
      throw new BadRequestException(
        `Payment amount (${dto.amount}) exceeds outstanding balance (${outstanding})`,
      );
    }

    // Generate payment number
    const paymentNumber = this.generatePaymentNumber();
    const paymentDate = dto.payment_date
      ? new Date(dto.payment_date)
      : new Date();
    const newPaidAmount = paidAmount + dto.amount;

    const result = await this.prisma.$transaction(async (tx) => {
      const settlementAccount =
        await this.coaResolver.resolveSettlementAccount(tx, {
          branchId: invoice.branchId,
          line: 'SPP',
          paymentMethod: dto.payment_method,
          explicitCoaId: dto.bank_account_id,
        });
      const arAccount = await this.coaResolver.resolve(tx, 'AR');

      const payment = await tx.aRPayment.create({
        data: {
          invoiceId,
          customerId: invoice.customerId!,
          paymentNumber,
          paymentDate,
          amount: new Decimal(dto.amount),
          paymentMethod: dto.payment_method,
          bankAccountId: settlementAccount.id,
          referenceNumber: dto.reference_number,
          notes: dto.notes,
          recordedBy: userId,
        },
      });

      const journalEntry = await this.journalEntriesService.postAutoEntry(tx, {
        entryDate: paymentDate,
        description: `AR Payment ${paymentNumber} for invoice ${invoice.transactionNumber}`,
        referenceType: 'ar_payment',
        referenceId: payment.id,
        createdBy: userId,
        notes: dto.notes,
        lines: [
          {
            accountId: settlementAccount.id,
            debitAmount: dto.amount,
            creditAmount: 0,
            lineDescription: `Payment from ${invoice.customer?.name || 'Customer'}`,
            branchId: invoice.branchId,
          },
          {
            accountId: arAccount.id,
            debitAmount: 0,
            creditAmount: dto.amount,
            lineDescription: `AR Payment for invoice ${invoice.transactionNumber}`,
            branchId: invoice.branchId,
          },
        ],
      });

      await tx.aRPayment.update({
        where: { id: payment.id },
        data: { journalEntryId: journalEntry.id },
      });

      await tx.salesTransaction.update({
        where: { id: invoiceId },
        data: {
          paymentStatus: newPaidAmount >= totalAmount ? 'paid' : 'partial',
        },
      });

      await tx.customer.update({
        where: { id: invoice.customerId! },
        data: {
          creditUsed: {
            decrement: new Decimal(dto.amount),
          },
        },
      });

      return {
        payment: { ...payment, journalEntryId: journalEntry.id },
        journalEntry,
        newOutstanding: outstanding - dto.amount,
      };
    });

    const becamePaid = newPaidAmount >= totalAmount;
    if (
      becamePaid &&
      this.customersService &&
      invoice.customerId &&
      invoice.transactionType !== 'service' &&
      !invoice.isTransferOutlet
    ) {
      try {
        await this.customersService.checkAndUpgradeTier(invoice.customerId);
      } catch (error) {
        this.logger.warn(
          `Failed to check tier upgrade for customer ${invoice.customerId}: ${
            error instanceof Error ? error.message : String(error)
          }`,
        );
      }
    }

    return result;
  }

  /**
   * Write off bad debt
   */
  async writeOff(
    invoiceId: string,
    dto: WriteOffARDto,
    userId: string,
    branchFilter?: BranchFilter,
  ) {
    const invoice = await this.prisma.salesTransaction.findUnique({
      where: { id: invoiceId },
      include: {
        customer: true,
        payments: true,
      },
    });

    if (!invoice) {
      throw new NotFoundException('Invoice not found');
    }
    this.assertBranchAccess(invoice.branchId, branchFilter);

    // Check if invoice has credit payment (AR only applies to credit transactions)
    const hasCreditPayment = invoice.payments.some(
      (p) => p.paymentMethod === 'credit',
    );
    if (!hasCreditPayment && invoice.paymentStatus !== 'pending') {
      throw new BadRequestException('Invoice is not a credit transaction');
    }

    const totalAmount = this.toAmount(invoice.total);
    const existingArPayments = await this.prisma.aRPayment.findMany({
      where: { invoiceId },
    });
    const paidAmount = this.calculatePaidAmount(
      invoice.payments,
      existingArPayments,
    );
    const outstanding = totalAmount - paidAmount;

    if (outstanding <= 0) {
      throw new BadRequestException('No outstanding amount to write off');
    }

    // Generate write-off number
    const writeOffNumber = this.generateWriteOffNumber();
    const writeOffDate = dto.write_off_date
      ? new Date(dto.write_off_date)
      : new Date();

    return this.prisma.$transaction(async (tx) => {
      const arAccount = await this.coaResolver.resolve(tx, 'AR');
      const writeOffAccount = await this.coaResolver.resolve(tx, 'AR_WRITEOFF');

      const writeOff = await tx.writeOff.create({
        data: {
          invoiceId,
          customerId: invoice.customerId!,
          writeOffNumber,
          writeOffDate,
          amount: new Decimal(outstanding),
          reason: dto.reason,
          approvedBy: userId,
        },
      });

      const journalEntry = await this.journalEntriesService.postAutoEntry(tx, {
        entryDate: writeOffDate,
        description: `Write-off ${writeOffNumber} for invoice ${invoice.transactionNumber}: ${dto.reason}`,
        referenceType: 'ar_writeoff',
        referenceId: writeOff.id,
        createdBy: userId,
        notes: dto.reason,
        lines: [
          {
            accountId: writeOffAccount.id,
            debitAmount: outstanding,
            creditAmount: 0,
            lineDescription: `Bad debt write-off for ${invoice.customer?.name || 'Customer'}`,
            branchId: invoice.branchId,
          },
          {
            accountId: arAccount.id,
            debitAmount: 0,
            creditAmount: outstanding,
            lineDescription: `Write-off invoice ${invoice.transactionNumber}`,
            branchId: invoice.branchId,
          },
        ],
      });

      await tx.writeOff.update({
        where: { id: writeOff.id },
        data: { journalEntryId: journalEntry.id },
      });

      await tx.salesTransaction.update({
        where: { id: invoiceId },
        data: { status: 'written_off' },
      });

      await tx.customer.update({
        where: { id: invoice.customerId! },
        data: {
          creditUsed: {
            decrement: new Decimal(outstanding),
          },
        },
      });

      return {
        writeOff: { ...writeOff, journalEntryId: journalEntry.id },
        journalEntry,
      };
    });
  }
}

