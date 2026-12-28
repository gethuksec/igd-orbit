import {
  Injectable,
  NotFoundException,
  BadRequestException,
} from '@nestjs/common';
import { PrismaService } from '../../../shared/services/prisma.service';
import { FileTokenService } from '../../../shared/services/file-token.service';
import { CreateJournalEntryDto, JournalLineDto } from '../dto/create-journal-entry.dto';
import { UpdateJournalEntryDto } from '../dto/update-journal-entry.dto';
import { ReverseJournalEntryDto } from '../dto/reverse-journal-entry.dto';
import { Prisma } from '@prisma/client';
import { Decimal } from '@prisma/client/runtime/library';

export interface PostAutoEntryLineInput {
  accountId: string;
  debitAmount: number;
  creditAmount: number;
  lineDescription?: string;
  branchId?: string | null;
  departmentId?: string | null;
}

export interface PostAutoEntryInput {
  entryDate: Date;
  description: string;
  referenceType: string;
  referenceId: string;
  createdBy: string;
  notes?: string;
  lines: PostAutoEntryLineInput[];
}

@Injectable()
export class JournalEntriesService {
  constructor(
    private prisma: PrismaService,
    private fileTokens: FileTokenService = new FileTokenService(),
  ) {}

  /**
   * Generate journal entry number: JE-YYYYMMDD-XXXXXX
   */
  private generateEntryNumber(): string {
    const date = new Date();
    const dateStr = date.toISOString().slice(0, 10).replace(/-/g, '');
    const random = Math.floor(Math.random() * 1000000)
      .toString()
      .padStart(6, '0');
    return `JE-${dateStr}-${random}`;
  }

  private toNumber(value: unknown): number {
    if (typeof value === 'number') return value;
    if (value && typeof (value as any).toNumber === 'function') {
      return (value as any).toNumber();
    }
    const parsed = Number(value ?? 0);
    return Number.isFinite(parsed) ? parsed : 0;
  }

  private toNullableNumber(value: unknown): number | null {
    if (value === null || value === undefined) return null;
    if (typeof value === 'number') return value;
    if (typeof (value as any).toNumber === 'function') {
      return (value as any).toNumber();
    }
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }

  private serializeLine(line: any) {
    return {
      ...line,
      debit_amount: this.toNumber(line.debitAmount),
      credit_amount: this.toNumber(line.creditAmount),
      debitAmount: undefined,
      creditAmount: undefined,
      balanceBefore: this.toNullableNumber(line.balanceBefore),
      balanceAfter: this.toNullableNumber(line.balanceAfter),
    };
  }

  /**
   * Validate journal entry lines
   */
  private validateJournalLines(lines: JournalLineDto[]): void {
    if (lines.length < 2) {
      throw new BadRequestException('Journal entry must have at least 2 lines');
    }

    let totalDebit = new Decimal(0);
    let totalCredit = new Decimal(0);

    for (const line of lines) {
      // Each line must have either debit OR credit (not both, not neither)
      if (line.debit_amount > 0 && line.credit_amount > 0) {
        throw new BadRequestException(
          'Each line must have either debit OR credit, not both',
        );
      }

      if (line.debit_amount === 0 && line.credit_amount === 0) {
        throw new BadRequestException('Each line must have either debit or credit amount');
      }

      totalDebit = totalDebit.plus(line.debit_amount);
      totalCredit = totalCredit.plus(line.credit_amount);
    }

    // Total debits must equal total credits
    if (!totalDebit.equals(totalCredit)) {
      throw new BadRequestException(
        `Journal entry is not balanced. Debits: ${totalDebit}, Credits: ${totalCredit}`,
      );
    }
  }

  /**
   * Validate all accounts exist and are active
   */
  private async validateAccounts(
    lines: Array<Pick<JournalLineDto, 'account_id'>>,
    tx?: Prisma.TransactionClient,
  ): Promise<void> {
    const client = (tx ?? this.prisma) as Prisma.TransactionClient;
    const accountIds = [...new Set(lines.map((line) => line.account_id))];
    const accounts = await client.chartOfAccount.findMany({
      where: {
        id: { in: accountIds },
        isActive: true,
      },
    });

    if (accounts.length !== accountIds.length) {
      throw new NotFoundException('One or more accounts not found or inactive');
    }

    // Check for header accounts (cannot have transactions)
    const headerAccounts = accounts.filter((acc) => acc.isHeader);
    if (headerAccounts.length > 0) {
      throw new BadRequestException(
        `Cannot use header accounts in journal entries: ${headerAccounts.map((a) => a.code).join(', ')}`,
      );
    }
  }

  /**
   * Create journal entry
   */
  async create(
    dto: CreateJournalEntryDto,
    userId: string,
    tx?: Prisma.TransactionClient,
  ) {
    const client = (tx ?? this.prisma) as Prisma.TransactionClient;
    // Validate lines
    this.validateJournalLines(dto.lines);
    await this.validateAccounts(dto.lines, tx);

    // Generate entry number if not provided
    const entryNumber = dto.entry_number || this.generateEntryNumber();

    // Check if entry number already exists
    const existing = await client.journalEntry.findUnique({
      where: { entryNumber },
    });

    if (existing) {
      throw new BadRequestException('Entry number already exists');
    }

    // Create journal entry with lines
    const entry = await client.journalEntry.create({
      data: {
        entryNumber,
        entryDate: new Date(dto.entry_date),
        entryType: dto.entry_type,
        description: dto.description,
        referenceType: dto.reference_type,
        referenceId: dto.reference_id,
        notes: dto.notes,
        status: 'draft',
        createdBy: userId,
        lines: {
          create: dto.lines.map((line: any) => ({
            accountId: line.account_id,
            debitAmount: new Decimal(line.debit_amount),
            creditAmount: new Decimal(line.credit_amount),
            lineDescription: line.line_description,
            branchId: line.branch_id,
            departmentId: line.department_id,
            ...(line.balance_before !== undefined &&
            line.balance_before !== null
              ? { balanceBefore: new Decimal(line.balance_before) }
              : {}),
            ...(line.balance_after !== undefined && line.balance_after !== null
              ? { balanceAfter: new Decimal(line.balance_after) }
              : {}),
          })),
        },
      } as any,
      include: {
        lines: {
          include: {
            account: true,
            branch: true,
            department: true,
          },
        },
      },
    });

    // Transform Decimal to number for JSON serialization and convert to snake_case for frontend
    return {
      ...entry,
      lines: entry.lines.map((line) => this.serializeLine(line)),
    };
  }

  /**
   * Find all journal entries with filters
   */
  async findAll(query: {
    startDate?: string;
    endDate?: string;
    status?: string;
    entryType?: string;
    page?: number;
    limit?: number;
  }) {
    const page = query.page || 1;
    const limit = query.limit || 20;
    const skip = (page - 1) * limit;

    const where: any = {};

    if (query.startDate || query.endDate) {
      where.entryDate = {};
      if (query.startDate) {
        where.entryDate.gte = new Date(query.startDate);
      }
      if (query.endDate) {
        where.entryDate.lte = new Date(query.endDate);
      }
    }

    if (query.status) {
      where.status = query.status;
    }

    if (query.entryType) {
      where.entryType = query.entryType;
    }

    const [entries, total] = await Promise.all([
      this.prisma.journalEntry.findMany({
        where,
        include: {
          lines: {
            include: {
              account: true,
            },
          },
        },
        orderBy: { entryDate: 'desc' },
        skip,
        take: limit,
      }),
      this.prisma.journalEntry.count({ where }),
    ]);

    // Transform Decimal to number for JSON serialization and convert to snake_case for frontend
    const transformedEntries = entries.map((entry) => ({
      ...entry,
      lines: entry.lines.map((line) => this.serializeLine(line)),
    }));

    return {
      data: transformedEntries,
      meta: {
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  /**
   * Find journal entry by ID
   */
  async findById(id: string) {
    const entry = await this.prisma.journalEntry.findUnique({
      where: { id },
      include: {
        lines: {
          include: {
            account: true,
            branch: true,
            department: true,
          },
        },
        originalEntry: true,
        reversalEntry: true,
      },
    });

    if (!entry) {
      throw new NotFoundException('Journal entry not found');
    }

    const entryAny = entry as any;
    const attachmentPath = entryAny.attachmentPath ?? null;
    const serializedLines = entry.lines.map((line) =>
      this.serializeLine(line),
    );
    const debitLine =
      serializedLines.find((line) => line.debit_amount > 0) ??
      serializedLines[0];
    const creditLine =
      serializedLines.find((line) => line.credit_amount > 0) ??
      serializedLines[1];
    const isCashTransfer = entry.referenceType === 'cash_transfer';

    // Transform Decimal to number for JSON serialization and convert to snake_case for frontend
    return {
      ...entryAny,
      attachmentFileName: entryAny.attachmentFileName ?? null,
      attachmentMimeType: entryAny.attachmentMimeType ?? null,
      attachmentContentUrl:
        isCashTransfer && attachmentPath
          ? this.fileTokens.contentUrl('cash-transfer', entry.id)
          : null,
      fromBalanceBefore: isCashTransfer
        ? creditLine?.balanceBefore ?? null
        : null,
      fromBalanceAfter: isCashTransfer
        ? creditLine?.balanceAfter ?? null
        : null,
      toBalanceBefore: isCashTransfer ? debitLine?.balanceBefore ?? null : null,
      toBalanceAfter: isCashTransfer ? debitLine?.balanceAfter ?? null : null,
      lines: serializedLines,
    };
  }

  /**
   * Update journal entry (only if draft)
   */
  async update(id: string, dto: UpdateJournalEntryDto, _userId: string) {
    const entry = await this.prisma.journalEntry.findUnique({
      where: { id },
    });

    if (!entry) {
      throw new NotFoundException('Journal entry not found');
    }

    if (entry.status !== 'draft') {
      throw new BadRequestException('Can only update draft entries');
    }

    // If lines are being updated, validate them
    if (dto.lines) {
      this.validateJournalLines(dto.lines);
      await this.validateAccounts(dto.lines);

      // Delete existing lines and create new ones
      await this.prisma.journalEntryLine.deleteMany({
        where: { journalEntryId: id },
      });
    }

    const updateData: any = {};

    if (dto.entry_date) {
      updateData.entryDate = new Date(dto.entry_date);
    }

    if (dto.description) {
      updateData.description = dto.description;
    }

    if (dto.notes !== undefined) {
      updateData.notes = dto.notes;
    }

    const updated = await this.prisma.journalEntry.update({
      where: { id },
      data: {
        ...updateData,
        ...(dto.lines && {
          lines: {
            create: dto.lines.map((line) => ({
              accountId: line.account_id,
              debitAmount: new Decimal(line.debit_amount),
              creditAmount: new Decimal(line.credit_amount),
              lineDescription: line.line_description,
              branchId: line.branch_id,
              departmentId: line.department_id,
            })),
          },
        }),
      },
      include: {
        lines: {
          include: {
            account: true,
            branch: true,
            department: true,
          },
        },
      },
    });

    // Transform Decimal to number for JSON serialization and convert to snake_case for frontend
    return {
      ...updated,
      lines: updated.lines.map((line) => this.serializeLine(line)),
    };
  }

  /**
   * Delete journal entry (only if draft)
   */
  async delete(id: string) {
    const entry = await this.prisma.journalEntry.findUnique({
      where: { id },
    });

    if (!entry) {
      throw new NotFoundException('Journal entry not found');
    }

    if (entry.status !== 'draft') {
      throw new BadRequestException('Can only delete draft entries');
    }

    await this.prisma.journalEntry.delete({
      where: { id },
    });

    return { message: 'Journal entry deleted successfully' };
  }

  /**
   * Post journal entry to ledger
   */
  async post(
    entryId: string,
    userId: string,
    tx?: Prisma.TransactionClient,
  ) {
    const client = (tx ?? this.prisma) as Prisma.TransactionClient;
    const entry = await client.journalEntry.findUnique({
      where: { id: entryId },
      include: {
        lines: true,
      },
    });

    if (!entry) {
      throw new NotFoundException('Journal entry not found');
    }

    if (entry.status !== 'draft') {
      throw new BadRequestException('Can only post draft entries');
    }

    // Validate entry is balanced
    this.validateJournalLines(
      entry.lines.map((line) => ({
        account_id: line.accountId,
        debit_amount: line.debitAmount.toNumber(),
        credit_amount: line.creditAmount.toNumber(),
        line_description: line.lineDescription || undefined,
        branch_id: line.branchId || undefined,
        department_id: line.departmentId || undefined,
      })),
    );
    await this.validateAccounts(
      entry.lines.map((line) => ({ account_id: line.accountId })),
      tx,
    );

    // Update status to posted
    const posted = await client.journalEntry.update({
      where: { id: entryId },
      data: {
        status: 'posted',
        postedAt: new Date(),
        postedBy: userId,
      },
      include: {
        lines: {
          include: {
            account: true,
          },
        },
      },
    });

    // Transform Decimal to number for JSON serialization and convert to snake_case for frontend
    return {
      ...posted,
      lines: posted.lines.map((line) => this.serializeLine(line)),
    };
  }

  /**
   * Reverse journal entry
   */
  async reverse(entryId: string, dto: ReverseJournalEntryDto, userId: string) {
    const originalEntry = await this.prisma.journalEntry.findUnique({
      where: { id: entryId },
      include: {
        lines: true,
      },
    });

    if (!originalEntry) {
      throw new NotFoundException('Journal entry not found');
    }

    if (originalEntry.status !== 'posted') {
      throw new BadRequestException('Can only reverse posted entries');
    }

    if (originalEntry.originalEntryId) {
      throw new BadRequestException('Cannot reverse a reversal entry');
    }

    // Create reversal entry (flip debit/credit)
    const reversalEntryNumber = this.generateEntryNumber();
    const reversalEntry = await this.prisma.journalEntry.create({
      data: {
        entryNumber: reversalEntryNumber,
        entryDate: dto.reverse_date ? new Date(dto.reverse_date) : new Date(),
        entryType: 'manual',
        description: `Reversal of ${originalEntry.entryNumber}: ${dto.reason}`,
        notes: dto.notes,
        status: 'posted', // Auto-post reversal
        postedAt: new Date(),
        postedBy: userId,
        originalEntryId: entryId,
        createdBy: userId,
        reversalReason: dto.reason,
        lines: {
          create: originalEntry.lines.map((line) => ({
            accountId: line.accountId,
            debitAmount: line.creditAmount, // Flip
            creditAmount: line.debitAmount, // Flip
            lineDescription: `Reversal: ${line.lineDescription || ''}`,
            branchId: line.branchId,
            departmentId: line.departmentId,
          })),
        },
      },
      include: {
        lines: {
          include: {
            account: true,
          },
        },
      },
    });

    // Update original entry status
    await this.prisma.journalEntry.update({
      where: { id: entryId },
      data: {
        status: 'reversed',
        reversedAt: new Date(),
        reversedBy: userId,
        reversalReason: dto.reason,
      },
    });

    // Transform Decimal to number for JSON serialization and convert to snake_case for frontend
    return {
      ...reversalEntry,
      lines: reversalEntry.lines.map((line) => this.serializeLine(line)),
    };
  }

  /**
   * Post an auto-generated journal entry inside a transaction.
   * Idempotent on (referenceType, referenceId).
   */
  async postAutoEntry(
    tx: Prisma.TransactionClient,
    input: PostAutoEntryInput,
  ) {
    const existing = await tx.journalEntry.findFirst({
      where: {
        referenceType: input.referenceType,
        referenceId: input.referenceId,
      },
      include: { lines: { include: { account: true } } },
    });
    if (existing) {
      return existing;
    }

    this.validateJournalLines(
      input.lines.map((line) => ({
        account_id: line.accountId,
        debit_amount: line.debitAmount,
        credit_amount: line.creditAmount,
      })),
    );
    await this.validateAccounts(
      input.lines.map((line) => ({ account_id: line.accountId })),
      tx,
    );

    const entryNumber = await this.generateUniqueEntryNumber(tx);

    return tx.journalEntry.create({
      data: {
        entryNumber,
        entryDate: input.entryDate,
        entryType: 'auto',
        description: input.description,
        referenceType: input.referenceType,
        referenceId: input.referenceId,
        notes: input.notes,
        status: 'posted',
        postedAt: new Date(),
        postedBy: input.createdBy,
        createdBy: input.createdBy,
        lines: {
          create: input.lines.map((line) => ({
            accountId: line.accountId,
            debitAmount: new Decimal(line.debitAmount),
            creditAmount: new Decimal(line.creditAmount),
            lineDescription: line.lineDescription,
            branchId: line.branchId ?? null,
            departmentId: line.departmentId ?? null,
          })),
        },
      },
      include: { lines: { include: { account: true } } },
    });
  }

  private async generateUniqueEntryNumber(
    tx: Prisma.TransactionClient,
  ): Promise<string> {
    for (let attempt = 0; attempt < 20; attempt++) {
      const entryNumber = this.generateEntryNumber();
      const existing = await tx.journalEntry.findUnique({
        where: { entryNumber },
        select: { id: true },
      });
      if (!existing) {
        return entryNumber;
      }
    }
    throw new Error('Unable to generate a unique journal entry number');
  }

  /**
   * Auto-generate journal entry from sales transaction
   * Creates journal entries for:
   * - Cash/AR (DR) = Product Sales (CR)
   * - COGS (DR) = Inventory (CR)
   */
  async autoGenerateFromSalesTransaction(
    transactionId: string,
    branchId: string,
    totalAmount: number,
    paymentMethod: string,
    items: Array<{ productId: string; quantity: number; costPrice: number }>,
    userId: string,
    paymentAccountId?: string,
  ) {
    try {
      // Get GL accounts by code
      const cashAccount = await this.prisma.chartOfAccount.findFirst({
        where: {
          code: { startsWith: '1101' }, // Cash accounts (1101-001, etc.)
          isHeader: false,
          isActive: true,
        },
      });

      const arAccount = await this.prisma.chartOfAccount.findUnique({
        where: { code: '1103-001' }, // Piutang Usaha
      });

      const productSalesAccount = await this.prisma.chartOfAccount.findUnique({
        where: { code: '4100-001' }, // Penjualan Barang Dagang
      });

      const cogsAccount = await this.prisma.chartOfAccount.findUnique({
        where: { code: '5100-001' }, // Harga Pokok Penjualan
      });

      const inventoryAccount = await this.prisma.chartOfAccount.findUnique({
        where: { code: '1104-001' }, // Persediaan
      });

      if (!cashAccount) {
        console.error('[Journal] Cash account not found, skipping auto journal entry');
        console.error('[Journal] Transaction ID:', transactionId, 'Total:', totalAmount);
        return null;
      }
      if (!productSalesAccount) {
        console.error('[Journal] Product Sales account (4100-001) not found, skipping auto journal entry');
        console.error('[Journal] Transaction ID:', transactionId, 'Total:', totalAmount);
        return null;
      }
      if (!cogsAccount) {
        console.error('[Journal] COGS account (5100-001) not found, skipping auto journal entry');
        console.error('[Journal] Transaction ID:', transactionId, 'Total:', totalAmount);
        return null;
      }
      if (!inventoryAccount) {
        console.error('[Journal] Inventory account (1104-001) not found, skipping auto journal entry');
        console.error('[Journal] Transaction ID:', transactionId, 'Total:', totalAmount);
        return null;
      }

      // Validate totalAmount
      if (!totalAmount || totalAmount <= 0) {
        console.error(`[Journal] Invalid totalAmount: ${totalAmount}, skipping auto journal entry`);
        console.error('[Journal] Transaction ID:', transactionId);
        return null;
      }

      console.log('[Journal] Creating journal entry for sales transaction:', {
        transactionId,
        totalAmount,
        paymentMethod,
        cashAccount: cashAccount.code,
        productSalesAccount: productSalesAccount.code,
        itemsCount: items.length,
      });

      // Calculate total COGS
      const totalCOGS = items.reduce(
        (sum, item) => sum + item.quantity * item.costPrice,
        0,
      );

      // Determine payment account (import may override with a Master-Data CoA)
      let paymentAccount =
        paymentMethod === 'credit' && arAccount ? arAccount : cashAccount;
      if (paymentAccountId) {
        const override = await this.prisma.chartOfAccount.findUnique({
          where: { id: paymentAccountId },
        });
        if (override && (override as any).isActive && !(override as any).isHeader) {
          paymentAccount = override;
        } else {
          console.error('[Journal] Import CoA override invalid, using default', paymentAccountId);
        }
      }

      // Create journal entry
      const entryNumber = this.generateEntryNumber();
      const entryDate = new Date();

      const lines = [
        // DR: Cash/AR
        {
          account_id: paymentAccount.id,
          debit_amount: totalAmount,
          credit_amount: 0,
          line_description: `Sales transaction ${transactionId}`,
          branch_id: branchId,
        },
        // CR: Product Sales
        {
          account_id: productSalesAccount.id,
          debit_amount: 0,
          credit_amount: totalAmount,
          line_description: `Sales revenue from transaction ${transactionId}`,
          branch_id: branchId,
        },
      ];

      // Add COGS entries if there are items
      if (totalCOGS > 0) {
        lines.push(
          // DR: COGS
          {
            account_id: cogsAccount.id,
            debit_amount: totalCOGS,
            credit_amount: 0,
            line_description: `COGS for transaction ${transactionId}`,
            branch_id: branchId,
          },
          // CR: Inventory
          {
            account_id: inventoryAccount.id,
            debit_amount: 0,
            credit_amount: totalCOGS,
            line_description: `Inventory reduction for transaction ${transactionId}`,
            branch_id: branchId,
          },
        );
      }

      // Create journal entry
      const journalEntry = await this.create(
        {
          entry_number: entryNumber,
          entry_date: entryDate.toISOString(),
          entry_type: 'auto',
          description: `Auto-generated from sales transaction ${transactionId}`,
          lines,
          reference_type: 'SALES_TRANSACTION',
          reference_id: transactionId,
        },
        userId,
      );

      // Auto-post the entry
      const postedEntry = await this.post(journalEntry.id, userId);

      console.log('[Journal] Journal entry created and posted:', journalEntry.entryNumber);

      // Return posted entry (already transformed by post method)
      return postedEntry;
    } catch (error) {
      // Don't fail the sales transaction if journal creation fails
      console.error('Error auto-generating journal entry:', error);
      console.error('Error details:', {
        transactionId,
        branchId,
        totalAmount,
        paymentMethod,
        itemsCount: items.length,
      });
      return null;
    }
  }

  /**
   * Auto-generate journal entry from service order payment
   * Creates journal entries for:
   * - Cash/AR (DR) = Service Revenue (CR)
   */
  async autoGenerateFromServicePayment(
    serviceOrderId: string,
    branchId: string,
    totalAmount: number,
    paymentMethod: string,
    userId: string,
  ) {
    try {
      // Get GL accounts by code
      const cashAccount = await this.prisma.chartOfAccount.findFirst({
        where: {
          code: { startsWith: '1101' }, // Cash accounts (1101-001, etc.)
          isHeader: false,
          isActive: true,
        },
      });

      const arAccount = await this.prisma.chartOfAccount.findUnique({
        where: { code: '1103-001' }, // Piutang Usaha
      });

      const serviceRevenueAccount = await this.prisma.chartOfAccount.findUnique({
        where: { code: '4100-003' }, // Penjualan Jasa Service
      });

      if (!cashAccount) {
        console.error('[Journal] Cash account not found for service payment, skipping auto journal entry');
        console.error('[Journal] Service Order ID:', serviceOrderId, 'Total:', totalAmount);
        return null;
      }
      if (!serviceRevenueAccount) {
        console.error('[Journal] Service Revenue account (4100-003) not found, skipping auto journal entry');
        console.error('[Journal] Service Order ID:', serviceOrderId, 'Total:', totalAmount);
        return null;
      }

      // Validate totalAmount
      if (!totalAmount || totalAmount <= 0) {
        console.error(`[Journal] Invalid totalAmount: ${totalAmount}, skipping auto journal entry`);
        console.error('[Journal] Service Order ID:', serviceOrderId);
        return null;
      }

      console.log('[Journal] Creating journal entry for service payment:', {
        serviceOrderId,
        totalAmount,
        paymentMethod,
        cashAccount: cashAccount.code,
        serviceRevenueAccount: serviceRevenueAccount.code,
      });

      // Determine payment account
      const paymentAccount =
        paymentMethod === 'credit' && arAccount ? arAccount : cashAccount;

      // Create journal entry
      const entryNumber = this.generateEntryNumber();
      const entryDate = new Date();

      const lines = [
        // DR: Cash/AR
        {
          account_id: paymentAccount.id,
          debit_amount: totalAmount,
          credit_amount: 0,
          line_description: `Service order payment ${serviceOrderId}`,
          branch_id: branchId,
        },
        // CR: Service Revenue
        {
          account_id: serviceRevenueAccount.id,
          debit_amount: 0,
          credit_amount: totalAmount,
          line_description: `Service revenue from order ${serviceOrderId}`,
          branch_id: branchId,
        },
      ];

      // Create journal entry
      const journalEntry = await this.create(
        {
          entry_number: entryNumber,
          entry_date: entryDate.toISOString(),
          entry_type: 'auto',
          description: `Auto-generated from service order payment ${serviceOrderId}`,
          lines,
          reference_type: 'SERVICE_ORDER',
          reference_id: serviceOrderId,
        },
        userId,
      );

      // Auto-post the entry
      const postedEntry = await this.post(journalEntry.id, userId);

      console.log('[Journal] Journal entry created and posted for service:', journalEntry.entryNumber);

      // Return posted entry (already transformed by post method)
      return postedEntry;
    } catch (error) {
      // Don't fail the service payment if journal creation fails
      console.error('[Journal] Error auto-generating journal entry from service payment:', error);
      console.error('[Journal] Error details:', {
        serviceOrderId,
        branchId,
        totalAmount,
        paymentMethod,
      });
      return null;
    }
  }
}

