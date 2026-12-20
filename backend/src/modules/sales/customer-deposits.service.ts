import {
  Injectable,
  NotFoundException,
  BadRequestException,
} from '@nestjs/common';
import { PrismaService } from '../../shared/services';
import { Decimal } from '@prisma/client/runtime/library';
import { CoaResolverService } from '../finance/services/coa-resolver.service';
import { JournalEntriesService } from '../finance/services/journal-entries.service';
import { CreateCustomerDepositDto } from './dto';
import { splitSearchWords } from '../../shared/services/search.utils';

interface DepositPostingOptions {
  userId?: string;
  branchId?: string | null;
  depositLine?: 'SPP' | 'SRV';
  paymentMethod?: string;
  explicitCoaId?: string | null;
}

/**
 * Customer Deposits Service
 * Handles customer deposit operations (return credits, deposit payments)
 */
@Injectable()
export class CustomerDepositsService {
  constructor(
    private prisma: PrismaService,
    private readonly coaResolver: CoaResolverService,
    private readonly journalEntriesService: JournalEntriesService,
  ) {}

  /**
   * Create a deposit entry (add to customer balance).
   * Used when a return/settlement is credited as deposit instead of cash refund.
   *
   * NOTE (IGDERP-102 hardening): this no longer voids the referenced sales
   * transaction. Crediting a deposit is a ledger action only — the transaction
   * state change belongs to the refunder flow (IGDERP-85 uses status 'retur').
   */
  async createReturnDeposit(
    dto: CreateCustomerDepositDto,
    userIdOrOptions?: string | DepositPostingOptions,
    options?: DepositPostingOptions,
  ): Promise<any> {
    if (dto.type !== 'return_credit') {
      throw new BadRequestException('Type must be return_credit for this operation');
    }

    const customer = await this.prisma.customer.findUnique({
      where: { id: dto.customerId },
    });
    if (!customer) {
      throw new NotFoundException('Customer not found');
    }

    // Validate reference document exists (no status mutation — ledger action only)
    if (dto.referenceId) {
      const transaction = await this.prisma.salesTransaction.findUnique({
        where: { id: dto.referenceId },
      });
      if (!transaction) {
        throw new NotFoundException('Transaction not found');
      }
    }

    const resolvedOptions: DepositPostingOptions =
      typeof userIdOrOptions === 'object' && userIdOrOptions !== null
        ? { ...userIdOrOptions, ...(options ?? {}) }
        : { ...(options ?? {}) };
    const userId =
      (typeof userIdOrOptions === 'string' ? userIdOrOptions : resolvedOptions.userId) ||
      'system';
    const branchId = (dto as any).branchId ?? resolvedOptions.branchId ?? null;
    const depositLine = ((dto as any).depositLine ??
      resolvedOptions.depositLine ??
      'SPP') as 'SPP' | 'SRV';
    const paymentMethod =
      (dto as any).paymentMethod ?? resolvedOptions.paymentMethod ?? 'cash';
    const explicitCoaId =
      (dto as any).explicitCoaId ?? resolvedOptions.explicitCoaId ?? null;

    return this.prisma.$transaction(async (tx) => {
      // Create deposit record
      const deposit = await tx.customerDeposit.create({
        data: {
          customerId: dto.customerId,
          amount: dto.amount,
          type: dto.type,
          referenceId: dto.referenceId || null,
          notes: dto.notes || null,
        },
      });

      // Update customer deposit balance
      await tx.customer.update({
        where: { id: dto.customerId },
        data: {
          depositBalance: {
            increment: dto.amount,
          },
        },
      });

      // CoA Wave 2: atomic deposit-in journal inside the same Prisma tx.
      if (dto.amount > 0) {
        const [settlementAccount, depositAccount] = await Promise.all([
          this.coaResolver.resolveSettlementAccount(tx as any, {
            branchId,
            line: depositLine,
            paymentMethod,
            explicitCoaId,
          }),
          this.coaResolver.resolve(
            tx as any,
            depositLine === 'SRV' ? 'DEPOSIT_SRV' : 'DEPOSIT_SPP',
            { branchId },
          ),
        ]);
        await this.journalEntriesService.postAutoEntry(tx as any, {
          entryDate: deposit.createdAt ? new Date(deposit.createdAt) : new Date(),
          description: `Auto-generated customer deposit in ${deposit.id}`,
          referenceType: 'customer_deposit_in',
          referenceId: deposit.id,
          createdBy: userId,
          lines: [
            {
              accountId: settlementAccount.id,
              debitAmount: dto.amount,
              creditAmount: 0,
              lineDescription: `Deposit masuk pelanggan ${dto.customerId}`,
              branchId,
            },
            {
              accountId: depositAccount.id,
              debitAmount: 0,
              creditAmount: dto.amount,
              lineDescription: `Saldo deposit pelanggan ${dto.customerId}`,
              branchId,
            },
          ],
        });
      }

      return deposit;
    });
  }

  /**
   * Use deposit balance during checkout
   * Deducts from customer balance and creates a deposit record
   */
  async useDeposit(
    customerId: string,
    amount: number,
    referenceTransactionId?: string,
  ): Promise<any> {
    const customer = await this.prisma.customer.findUnique({
      where: { id: customerId },
    });
    if (!customer) {
      throw new NotFoundException('Customer not found');
    }

    const currentBalance = customer.depositBalance
      ? customer.depositBalance.toNumber()
      : 0;

    if (amount <= 0) {
      throw new BadRequestException('Amount must be greater than 0');
    }

    if (amount > currentBalance) {
      throw new BadRequestException(
        `Insufficient deposit balance. Available: ${currentBalance}, Requested: ${amount}`,
      );
    }

    return this.prisma.$transaction(async (tx) => {
      // Create deposit record (negative amount = deduction)
      const deposit = await tx.customerDeposit.create({
        data: {
          customerId,
          amount: -amount, // negative for deduction
          type: 'payment_used',
          referenceId: referenceTransactionId || null,
          notes: `Deposit used for transaction ${referenceTransactionId || 'N/A'}`,
        },
      });

      // Update customer deposit balance
      await tx.customer.update({
        where: { id: customerId },
        data: {
          depositBalance: {
            decrement: amount,
          },
        },
      });

      return deposit;
    });
  }

  /**
   * Get customer deposit balance
   */
  async getDepositBalance(customerId: string): Promise<number> {
    const customer = await this.prisma.customer.findUnique({
      where: { id: customerId },
      select: { depositBalance: true },
    });

    if (!customer) {
      throw new NotFoundException('Customer not found');
    }

    return customer.depositBalance ? customer.depositBalance.toNumber() : 0;
  }

  /**
   * Get deposit transaction history for a customer (newest first) with
   * running balance per row, paginated.
   * Optional filters: direction (in|masuk = amount > 0, out|keluar =
   * amount < 0), search (matches referenceId/notes/type, case-insensitive),
   * dateFrom/dateTo (ISO date strings, inclusive, on createdAt — invalid
   * dates are ignored). Running balances stay ledger-derived: they are
   * computed over the FULL ledger before filtering, so a filtered row still
   * shows its true balance at that point in time.
   */
  async getDepositHistory(
    customerId: string,
    query?: {
      page?: number;
      limit?: number;
      direction?: string;
      search?: string;
      dateFrom?: string;
      dateTo?: string;
    },
  ): Promise<{ data: any[]; meta: { page: number; limit: number; total: number; totalPages: number } }> {
    const page = Math.max(1, query?.page || 1);
    const limit = Math.min(100, Math.max(1, query?.limit || 20));

    const direction = String(query?.direction || '').toLowerCase();
    const search = String(query?.search || '').trim().toLowerCase();
    const from = query?.dateFrom ? new Date(String(query.dateFrom)) : null;
    const to = query?.dateTo ? new Date(String(query.dateTo)) : null;
    const fromOk = from && !isNaN(from.getTime()) ? from : null;
    const toOk = to && !isNaN(to.getTime()) ? to : null;
    if (toOk) toOk.setHours(23, 59, 59, 999);

    const customer = await this.prisma.customer.findUnique({
      where: { id: customerId },
    });
    if (!customer) {
      throw new NotFoundException('Customer not found');
    }

    const all = await this.prisma.customerDeposit.findMany({
      where: { customerId },
      orderBy: { createdAt: 'asc' },
    });

    // Running balance = cumulative sum from the oldest entry (ledger-derived).
    let running = new Decimal(0);
    const withRunning = all.map((d) => {
      running = running.plus(d.amount);
      return {
        id: d.id,
        amount: d.amount.toNumber(),
        type: d.type,
        referenceId: d.referenceId,
        notes: d.notes,
        createdAt: d.createdAt,
        runningBalance: running.toNumber(),
      };
    });

    const newestFirst = withRunning.reverse().filter((d) => {
      if (direction === 'in' || direction === 'masuk') {
        if (!(d.amount > 0)) return false;
      } else if (direction === 'out' || direction === 'keluar') {
        if (!(d.amount < 0)) return false;
      }
      // IGDERP-392: flexible token-AND over the ledger row text — every
      // word must appear somewhere (balances stay ledger-derived above).
      const words = splitSearchWords(search);
      if (
        words.length > 0 &&
        !words.every((w) =>
          `${d.referenceId || ''} ${d.notes || ''} ${d.type || ''}`
            .toLowerCase()
            .includes(w),
        )
      )
        return false;
      const t = new Date(d.createdAt).getTime();
      if (fromOk && t < fromOk.getTime()) return false;
      if (toOk && t > toOk.getTime()) return false;
      return true;
    });
    const total = newestFirst.length;
    const data = newestFirst.slice((page - 1) * limit, page * limit);

    return {
      data,
      meta: { page, limit, total, totalPages: Math.ceil(total / limit) },
    };
  }

  /**
   * Refund a deposit (reverse a previous deposit)
   */
  async refundDeposit(
    customerId: string,
    amount: number,
    notes?: string,
    optionsOrPaymentMethod?: DepositPostingOptions | string,
    userIdArg?: string,
  ): Promise<any> {
    const customer = await this.prisma.customer.findUnique({
      where: { id: customerId },
    });
    if (!customer) {
      throw new NotFoundException('Customer not found');
    }

    const currentBalance = customer.depositBalance
      ? customer.depositBalance.toNumber()
      : 0;

    if (amount <= 0) {
      throw new BadRequestException('Amount must be greater than 0');
    }

    if (amount > currentBalance) {
      throw new BadRequestException(
        `Insufficient deposit balance. Available: ${currentBalance}, Requested: ${amount}`,
      );
    }

    const options: DepositPostingOptions =
      typeof optionsOrPaymentMethod === 'object' && optionsOrPaymentMethod !== null
        ? optionsOrPaymentMethod
        : {
            paymentMethod:
              typeof optionsOrPaymentMethod === 'string'
                ? optionsOrPaymentMethod
                : undefined,
          };
    const userId = options.userId ?? userIdArg ?? 'system';
    const branchId = options.branchId ?? null;
    const depositLine = options.depositLine ?? 'SPP';
    const paymentMethod = options.paymentMethod ?? 'cash';
    const explicitCoaId = options.explicitCoaId ?? null;

    return this.prisma.$transaction(async (tx) => {
      const deposit = await tx.customerDeposit.create({
        data: {
          customerId,
          amount: -amount,
          type: 'refund',
          notes: notes || 'Deposit refunded to customer',
        },
      });

      await tx.customer.update({
        where: { id: customerId },
        data: {
          depositBalance: {
            decrement: amount,
          },
        },
      });

      // CoA Wave 2: atomic deposit-refund journal inside the same Prisma tx.
      if (amount > 0) {
        const [depositAccount, cashAccount] = await Promise.all([
          this.coaResolver.resolve(
            tx as any,
            depositLine === 'SRV' ? 'DEPOSIT_SRV' : 'DEPOSIT_SPP',
            { branchId },
          ),
          this.coaResolver.resolveSettlementAccount(tx as any, {
            branchId,
            line: depositLine,
            paymentMethod,
            explicitCoaId,
          }),
        ]);
        await this.journalEntriesService.postAutoEntry(tx as any, {
          entryDate: deposit.createdAt ? new Date(deposit.createdAt) : new Date(),
          description: `Auto-generated customer deposit refund ${deposit.id}`,
          referenceType: 'customer_deposit_refund',
          referenceId: deposit.id,
          createdBy: userId,
          lines: [
            {
              accountId: depositAccount.id,
              debitAmount: amount,
              creditAmount: 0,
              lineDescription: `Refund deposit pelanggan ${customerId}`,
              branchId,
            },
            {
              accountId: cashAccount.id,
              debitAmount: 0,
              creditAmount: amount,
              lineDescription: `Kas/bank keluar refund deposit ${customerId}`,
              branchId,
            },
          ],
        });
      }

      return deposit;
    });
  }
}
