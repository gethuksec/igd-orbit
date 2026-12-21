import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ForbiddenException,
  ConflictException,
} from '@nestjs/common';
import { PrismaService } from '../../../shared/services/prisma.service';
import { StorageService } from '../../../shared/services/storage.service';
import { FileTokenService } from '../../../shared/services/file-token.service';
import { CreateExpenseDto } from '../dto/create-expense.dto';
import { UpdateExpenseDto } from '../dto/update-expense.dto';
import { ApproveExpenseDto } from '../dto/approve-expense.dto';
import { RejectExpenseDto } from '../dto/reject-expense.dto';
import { PayExpenseDto } from '../dto/pay-expense.dto';
import { Decimal } from '@prisma/client/runtime/library';

const MAX_RECEIPT_SIZE = 5 * 1024 * 1024;
const RECEIPT_EXTENSIONS: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'application/pdf': 'pdf',
};

export interface BranchScope {
  all: boolean;
  branchId?: string;
  branchIds?: string[];
}

@Injectable()
export class ExpensesService {
  private readonly expenseInclude = {
    items: {
      orderBy: { lineOrder: 'asc' as const },
      include: { glAccount: true },
    },
    bankAccount: true,
    branch: true,
    department: true,
    glAccount: true,
    journalEntry: true,
  };

  constructor(
    private prisma: PrismaService,
    private storage: StorageService,
    private fileTokens: FileTokenService,
  ) {}

  /**
   * Generate expense number: EXP-YYYYMMDD-XXXXXX
   */
  private generateExpenseNumber(): string {
    const date = new Date();
    const dateStr = date.toISOString().slice(0, 10).replace(/-/g, '');
    const random = Math.floor(Math.random() * 1000000)
      .toString()
      .padStart(6, '0');
    return `EXP-${dateStr}-${random}`;
  }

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

  private withReceiptContentUrl(expense: any) {
    if (!expense || typeof expense !== 'object') return expense;
    return {
      ...expense,
      receiptContentUrl: expense.receiptPath
        ? this.fileTokens.contentUrl('expense', expense.id)
        : null,
    };
  }

  /**
   * Validate all item GL accounts are active, non-header EXPENSE accounts.
   */
  private async validateExpenseItems(items: CreateExpenseDto['items']) {
    if (!Array.isArray(items) || items.length === 0) {
      throw new BadRequestException('At least one expense item is required');
    }

    const ids = [...new Set(items.map((item) => item.gl_account_id))];
    const accounts = await this.prisma.chartOfAccount.findMany({
      where: { id: { in: ids } },
    });
    const byId = new Map(accounts.map((account: any) => [account.id, account]));

    return items.map((item) => {
      const account: any = byId.get(item.gl_account_id);
      if (!account) {
        throw new NotFoundException('GL account not found');
      }
      if (!account.isActive) {
        throw new BadRequestException('GL account is inactive');
      }
      if (account.isHeader) {
        throw new BadRequestException('Cannot use header account');
      }
      if (account.accountType !== 'EXPENSE') {
        throw new BadRequestException('GL account must be an expense account');
      }
      return { ...item, account };
    });
  }

  private assertValidBankAccount(account: any) {
    if (!account) {
      throw new NotFoundException('Bank account not found');
    }
    if (!account.isActive) {
      throw new BadRequestException('Bank account is inactive');
    }
    if (account.isHeader) {
      throw new BadRequestException('Cannot use header account');
    }
    const code = String(account.code || '');
    const isCashOrBank = code.startsWith('1101') || code.startsWith('1102');
    if (account.accountType !== 'ASSET' || !isCashOrBank) {
      throw new BadRequestException(
        'Bank account must be an active ASSET cash/bank account (1101*/1102*)',
      );
    }
    return account;
  }

  private async validateBankAccount(bankAccountId: string) {
    const account = await this.prisma.chartOfAccount.findUnique({
      where: { id: bankAccountId },
    });
    return this.assertValidBankAccount(account);
  }

  private calculateTotals(
    items: Array<{ amount: number | Decimal | string }>,
    ppnRate: number,
    pph23Rate: number,
  ) {
    const dpp = items.reduce(
      (sum, item) => sum.plus(new Decimal(item.amount)),
      new Decimal(0),
    );
    const dppNumber = dpp.toNumber();
    const ppnAmount = new Decimal(Math.round(dppNumber * ppnRate));
    const pph23Amount = new Decimal(Math.round(dppNumber * pph23Rate));
    const totalAmount = dpp.plus(ppnAmount).minus(pph23Amount);
    return { dpp, ppnAmount, pph23Amount, totalAmount };
  }

  /**
   * Create expense with line items and server-computed totals.
   */
  async createExpense(dto: CreateExpenseDto, userId: string) {
    const validatedItems = await this.validateExpenseItems(dto.items);
    await this.validateBankAccount(dto.bank_account_id);

    const ppnRate = dto.ppn_rate ?? 0;
    const pph23Rate = dto.pph23_rate ?? 0;
    const totals = this.calculateTotals(
      validatedItems.map((item) => ({ amount: item.amount })),
      ppnRate,
      pph23Rate,
    );
    const firstItem = validatedItems[0];
    const expenseNumber = this.generateExpenseNumber();

    const expense = await this.prisma.$transaction((tx) =>
      tx.expense.create({
        data: {
          expenseNumber,
          expenseCategory: firstItem.account.name,
          expenseDate: new Date(dto.expense_date),
          amount: totals.dpp,
          taxAmount: totals.ppnAmount,
          totalAmount: totals.totalAmount,
          dppAmount: totals.dpp,
          ppnRate: new Decimal(ppnRate),
          ppnAmount: totals.ppnAmount,
          pph23Rate: new Decimal(pph23Rate),
          pph23Amount: totals.pph23Amount,
          paymentMethod: dto.payment_method ?? 'cash',
          paymentRef: dto.payment_ref,
          bankAccountId: dto.bank_account_id,
          branchId: dto.branch_id,
          departmentId: dto.department_id,
          glAccountId: firstItem.gl_account_id,
          description: dto.description ?? '',
          notes: dto.notes,
          status: dto.status ?? 'draft',
          requestedBy: userId,
          items: {
            create: validatedItems.map((item, index) => ({
              lineOrder: index + 1,
              glAccountId: item.gl_account_id,
              amount: new Decimal(item.amount),
              description: item.description,
            })),
          },
        },
        include: this.expenseInclude,
      }),
    );

    return this.withReceiptContentUrl(expense);
  }

  /**
   * List expenses with filters, search, branch scoping and pagination.
   */
  async findAll(query: {
    search?: string;
    dateBasis?: 'journal' | 'transaction';
    startDate?: string;
    endDate?: string;
    paymentMethod?: string;
    status?: string;
    branchId?: string;
    branchIds?: string[];
    departmentId?: string;
    page?: number;
    limit?: number;
  }) {
    const page = query.page || 1;
    const limit = query.limit || 20;
    const skip = (page - 1) * limit;

    const where: any = {};

    if (query.startDate || query.endDate) {
      const dateField =
        query.dateBasis === 'journal' ? 'journalDate' : 'expenseDate';
      where[dateField] = {};
      if (query.startDate) {
        where[dateField].gte = new Date(query.startDate);
      }
      if (query.endDate) {
        where[dateField].lte = new Date(query.endDate);
      }
    }

    if (query.status) {
      where.status = query.status;
    }

    if (query.paymentMethod) {
      where.paymentMethod = query.paymentMethod;
    }

    if (query.branchId) {
      if (
        query.branchIds?.length &&
        !query.branchIds.includes(query.branchId)
      ) {
        throw new ForbiddenException('You do not have access to this branch.');
      }
      where.branchId = query.branchId;
    } else if (query.branchIds?.length) {
      where.branchId = { in: query.branchIds };
    }

    if (query.departmentId) {
      where.departmentId = query.departmentId;
    }

    if (query.search) {
      const term = query.search;
      where.OR = [
        { expenseNumber: { contains: term, mode: 'insensitive' } },
        { description: { contains: term, mode: 'insensitive' } },
        { paymentRef: { contains: term, mode: 'insensitive' } },
        { bankAccount: { name: { contains: term, mode: 'insensitive' } } },
        { branch: { name: { contains: term, mode: 'insensitive' } } },
        {
          items: {
            some: { description: { contains: term, mode: 'insensitive' } },
          },
        },
      ];
    }

    const [expenses, total] = await Promise.all([
      this.prisma.expense.findMany({
        where,
        include: this.expenseInclude,
        orderBy: { expenseDate: 'desc' },
        skip,
        take: limit,
      }),
      this.prisma.expense.count({ where }),
    ]);

    return {
      data: expenses.map((expense: any) =>
        this.withReceiptContentUrl(expense),
      ),
      meta: {
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  /**
   * Get expense detail with branch scoping.
   */
  async findById(id: string, branchScope?: BranchScope | string[]) {
    const expense = await this.prisma.expense.findUnique({
      where: { id },
      include: this.expenseInclude,
    });

    if (!expense) {
      throw new NotFoundException('Expense not found');
    }

    if (Array.isArray(branchScope)) {
      if (
        branchScope.length > 0 &&
        (!expense.branchId || !branchScope.includes(expense.branchId))
      ) {
        throw new ForbiddenException('You do not have access to this branch.');
      }
    } else if (branchScope && !branchScope.all) {
      const allowed =
        branchScope.branchIds ??
        (branchScope.branchId ? [branchScope.branchId] : []);
      if (!expense.branchId || !allowed.includes(expense.branchId)) {
        throw new ForbiddenException('You do not have access to this branch.');
      }
    }

    return this.withReceiptContentUrl(expense);
  }

  /**
   * Update expense and optionally replace line items / recompute totals.
   */
  async update(id: string, dto: UpdateExpenseDto, _userId: string) {
    const expense = await this.prisma.expense.findUnique({
      where: { id },
      include: { items: true },
    });

    if (!expense) {
      throw new NotFoundException('Expense not found');
    }

    if (!['draft', 'pending'].includes(expense.status)) {
      throw new BadRequestException(
        'Can only update draft or pending expenses',
      );
    }

    const updateData: any = {};

    if (dto.expense_date !== undefined) {
      updateData.expenseDate = new Date(dto.expense_date);
    }
    if (dto.branch_id !== undefined) {
      updateData.branchId = dto.branch_id;
    }
    if (dto.bank_account_id !== undefined) {
      await this.validateBankAccount(dto.bank_account_id);
      updateData.bankAccountId = dto.bank_account_id;
    }
    if (dto.payment_method !== undefined) {
      updateData.paymentMethod = dto.payment_method;
    }
    if (dto.payment_ref !== undefined) {
      updateData.paymentRef = dto.payment_ref;
    }
    if (dto.description !== undefined) {
      updateData.description = dto.description;
    }
    if (dto.notes !== undefined) {
      updateData.notes = dto.notes;
    }
    if (dto.department_id !== undefined) {
      updateData.departmentId = dto.department_id;
    }
    if (dto.status !== undefined) {
      updateData.status = dto.status;
    }

    let validatedItems: any[] | null = null;
    if (dto.items !== undefined) {
      validatedItems = await this.validateExpenseItems(dto.items);
      updateData.glAccountId = validatedItems[0].gl_account_id;
      updateData.expenseCategory = validatedItems[0].account.name;
    }

    const ppnRate =
      dto.ppn_rate !== undefined
        ? dto.ppn_rate
        : Number(expense.ppnRate ?? 0);
    const pph23Rate =
      dto.pph23_rate !== undefined
        ? dto.pph23_rate
        : Number(expense.pph23Rate ?? 0);
    if (dto.ppn_rate !== undefined) {
      updateData.ppnRate = new Decimal(ppnRate);
    }
    if (dto.pph23_rate !== undefined) {
      updateData.pph23Rate = new Decimal(pph23Rate);
    }

    let effectiveItems: Array<{ amount: any }> = [];
    if (validatedItems !== null) {
      effectiveItems = validatedItems.map((item) => ({ amount: item.amount }));
    } else if (expense.items?.length) {
      effectiveItems = expense.items.map((item: any) => ({
        amount: item.amount,
      }));
    } else if (expense.glAccountId) {
      effectiveItems = [{ amount: expense.amount }];
    }

    const itemCreates =
      validatedItems !== null
        ? validatedItems.map((item, index) => ({
            lineOrder: index + 1,
            glAccountId: item.gl_account_id,
            amount: new Decimal(item.amount),
            description: item.description,
          }))
        : null;

    const updated = await this.prisma.$transaction(async (tx) => {
      const data: any = { ...updateData };
      if (effectiveItems.length > 0) {
        const totals = this.calculateTotals(
          effectiveItems,
          ppnRate,
          pph23Rate,
        );
        data.amount = totals.dpp;
        data.dppAmount = totals.dpp;
        data.taxAmount = totals.ppnAmount;
        data.ppnAmount = totals.ppnAmount;
        data.pph23Amount = totals.pph23Amount;
        data.totalAmount = totals.totalAmount;
      }

      if (validatedItems !== null) {
        await tx.expenseItem.deleteMany({ where: { expenseId: id } });
      }
      if (itemCreates !== null) {
        data.items = { create: itemCreates };
      }

      return tx.expense.update({
        where: { id },
        data,
        include: this.expenseInclude,
      });
    });

    return this.withReceiptContentUrl(updated);
  }

  /**
   * Submit draft/rejected expense for approval.
   */
  async submitExpense(id: string) {
    const expense = await this.prisma.expense.findUnique({ where: { id } });
    if (!expense) {
      throw new NotFoundException('Expense not found');
    }
    if (!['draft', 'rejected'].includes(expense.status)) {
      throw new BadRequestException(
        'Only draft or rejected expenses can be submitted',
      );
    }

    const submitted = await this.prisma.expense.update({
      where: { id },
      data: {
        status: 'pending',
        rejectionReason: null,
        rejectedBy: null,
        rejectedAt: null,
      },
      include: this.expenseInclude,
    });
    return this.withReceiptContentUrl(submitted);
  }

  /**
   * Approve pending expense.
   */
  async approveExpense(
    expenseId: string,
    userIdOrDto: string | ApproveExpenseDto,
    dtoOrUserId?: ApproveExpenseDto | string,
  ) {
    const userId =
      typeof userIdOrDto === 'string'
        ? userIdOrDto
        : (dtoOrUserId as string);
    const dto =
      typeof userIdOrDto === 'string'
        ? (dtoOrUserId as ApproveExpenseDto | undefined)
        : userIdOrDto;

    const expense = await this.prisma.expense.findUnique({
      where: { id: expenseId },
    });
    if (!expense) {
      throw new NotFoundException('Expense not found');
    }
    if (expense.status !== 'pending') {
      throw new BadRequestException('Can only approve pending expenses');
    }

    const approvalNote = dto?.notes?.trim();
    const notes = approvalNote
      ? expense.notes
        ? `${expense.notes}\nApproval: ${approvalNote}`
        : approvalNote
      : expense.notes;

    const approved = await this.prisma.expense.update({
      where: { id: expenseId },
      data: {
        status: 'approved',
        approvedBy: userId,
        approvedAt: new Date(),
        notes,
      },
      include: this.expenseInclude,
    });
    return this.withReceiptContentUrl(approved);
  }

  /**
   * Reject pending expense.
   */
  async rejectExpense(expenseId: string, dto: RejectExpenseDto, userId: string) {
    const expense = await this.prisma.expense.findUnique({
      where: { id: expenseId },
    });
    if (!expense) {
      throw new NotFoundException('Expense not found');
    }
    if (expense.status !== 'pending') {
      throw new BadRequestException('Can only reject pending expenses');
    }

    const rejected = await this.prisma.expense.update({
      where: { id: expenseId },
      data: {
        status: 'rejected',
        rejectedBy: userId,
        rejectedAt: new Date(),
        rejectionReason: dto.reason,
      },
      include: this.expenseInclude,
    });
    return this.withReceiptContentUrl(rejected);
  }

  /**
   * Delete draft/pending expense and best-effort remove stored receipt.
   */
  async deleteExpense(id: string) {
    const expense = await this.prisma.expense.findUnique({ where: { id } });
    if (!expense) {
      throw new NotFoundException('Expense not found');
    }
    if (!['draft', 'pending'].includes(expense.status)) {
      throw new BadRequestException(
        'Can only delete draft or pending expenses',
      );
    }

    await this.prisma.expense.delete({ where: { id } });

    if (expense.receiptPath) {
      try {
        this.storage.remove(expense.receiptPath);
      } catch {
        // best-effort cleanup only
      }
    }

    return { message: 'Expense deleted successfully' };
  }

  /**
   * Upload receipt (JPEG/PNG/PDF, max 5MB) and return signed URL.
   */
  async uploadReceipt(
    id: string,
    file: {
      originalname: string;
      mimetype: string;
      size: number;
      buffer: Buffer;
    },
    _userId?: string,
  ) {
    const expense = await this.prisma.expense.findUnique({ where: { id } });
    if (!expense) {
      throw new NotFoundException('Expense not found');
    }
    if (!file || !file.buffer) {
      throw new BadRequestException('Receipt file is required');
    }
    if ((file.size ?? file.buffer.length) > MAX_RECEIPT_SIZE) {
      throw new BadRequestException('Receipt file must be 5MB or smaller');
    }
    const ext = RECEIPT_EXTENSIONS[file.mimetype];
    if (!ext) {
      throw new BadRequestException('Receipt must be JPEG, PNG, or PDF');
    }

    const filename = `${id}-${Date.now()}-${Math.floor(Math.random() * 1e6)}.${ext}`;
    const storedPath = this.storage.save(
      'expense-receipts',
      filename,
      file.buffer,
    );

    const updated = await this.prisma.expense.update({
      where: { id },
      data: {
        receiptPath: storedPath,
        receiptFileName: file.originalname || filename,
        receiptMimeType: file.mimetype,
      },
      include: this.expenseInclude,
    });

    if (expense.receiptPath && expense.receiptPath !== storedPath) {
      try {
        this.storage.remove(expense.receiptPath);
      } catch {
        // best-effort cleanup only
      }
    }

    return this.withReceiptContentUrl(updated);
  }

  /**
   * Pay approved expense: atomically claim status and post balanced journal.
   */
  async payExpense(expenseId: string, dto: PayExpenseDto, userId: string) {
    return this.prisma.$transaction(async (tx) => {
      const expense = await tx.expense.findUnique({
        where: { id: expenseId },
        include: {
          items: { orderBy: { lineOrder: 'asc' } },
          glAccount: true,
        },
      });

      if (!expense) {
        throw new NotFoundException('Expense not found');
      }
      if (expense.status !== 'approved') {
        throw new BadRequestException('Can only pay approved expenses');
      }

      const bankAccountId = dto.bank_account_id ?? expense.bankAccountId;
      if (!bankAccountId) {
        throw new BadRequestException('Payment account is required');
      }
      const bankAccount = this.assertValidBankAccount(
        await tx.chartOfAccount.findUnique({
          where: { id: bankAccountId },
        }),
      );

      const ppnAmount = new Decimal(expense.ppnAmount ?? 0);
      const pph23Amount = new Decimal(expense.pph23Amount ?? 0);
      const totalAmount = new Decimal(expense.totalAmount ?? 0);

      let ppnAccount: any = null;
      if (ppnAmount.gt(0)) {
        ppnAccount = await tx.chartOfAccount.findUnique({
          where: { code: '1105-003' },
        });
        if (!ppnAccount) {
          throw new BadRequestException('PPN input account (1105-003) not found');
        }
      }

      let pph23Account: any = null;
      if (pph23Amount.gt(0)) {
        pph23Account = await tx.chartOfAccount.findUnique({
          where: { code: '2100-006' },
        });
        if (!pph23Account) {
          throw new BadRequestException(
            'PPh 23 payable account (2100-006) not found',
          );
        }
      }

      const items = expense.items?.length
        ? expense.items
        : expense.glAccountId
          ? [
              {
                glAccountId: expense.glAccountId,
                amount: expense.amount,
                description: expense.description,
              },
            ]
          : [];
      if (items.length === 0) {
        throw new BadRequestException('Expense has no line items to post');
      }

      const lines: Array<{
        accountId: string;
        debitAmount: Decimal;
        creditAmount: Decimal;
        lineDescription: string;
        branchId?: string;
        departmentId?: string;
      }> = [];

      for (const item of items) {
        lines.push({
          accountId: item.glAccountId,
          debitAmount: new Decimal(item.amount),
          creditAmount: new Decimal(0),
          lineDescription: item.description || `Expense ${expense.expenseNumber}`,
          branchId: expense.branchId ?? undefined,
          departmentId: expense.departmentId ?? undefined,
        });
      }

      if (ppnAmount.gt(0)) {
        lines.push({
          accountId: ppnAccount.id,
          debitAmount: ppnAmount,
          creditAmount: new Decimal(0),
          lineDescription: `PPN masukan ${expense.expenseNumber}`,
          branchId: expense.branchId ?? undefined,
        });
      }

      if (pph23Amount.gt(0)) {
        lines.push({
          accountId: pph23Account.id,
          debitAmount: new Decimal(0),
          creditAmount: pph23Amount,
          lineDescription: `PPh 23 payable ${expense.expenseNumber}`,
          branchId: expense.branchId ?? undefined,
          departmentId: expense.departmentId ?? undefined,
        });
      }

      lines.push({
        accountId: bankAccount.id,
        debitAmount: new Decimal(0),
        creditAmount: totalAmount,
        lineDescription: `Payment via ${dto.payment_method}${dto.payment_ref ? ` ${dto.payment_ref}` : ''}`,
        branchId: expense.branchId ?? undefined,
      });

      const totalDebit = lines.reduce(
        (sum, line) => sum.plus(line.debitAmount),
        new Decimal(0),
      );
      const totalCredit = lines.reduce(
        (sum, line) => sum.plus(line.creditAmount),
        new Decimal(0),
      );
      if (!totalDebit.equals(totalCredit)) {
        throw new BadRequestException(
          `Journal entry is not balanced. Debits: ${totalDebit}, Credits: ${totalCredit}`,
        );
      }

      const paymentDate = dto.payment_date
        ? new Date(dto.payment_date)
        : new Date(expense.expenseDate);

      const claimed = await tx.expense.updateMany({
        where: { id: expenseId, status: 'approved' },
        data: {
          status: 'paid',
          paidAt: new Date(),
          paidBy: userId,
          paymentMethod: dto.payment_method,
          bankAccountId: bankAccount.id,
          paymentRef: dto.payment_ref ?? expense.paymentRef ?? null,
          journalDate: paymentDate,
        },
      });
      if (claimed.count !== 1) {
        throw new ConflictException(
          'Expense has already been paid or status changed',
        );
      }

      const journalEntry = await tx.journalEntry.create({
        data: {
          entryNumber: this.generateEntryNumber(),
          entryDate: paymentDate,
          entryType: 'auto',
          status: 'posted',
          description: `Payment for expense ${expense.expenseNumber}`,
          referenceType: 'expense',
          referenceId: expenseId,
          notes: dto.notes,
          postedAt: new Date(),
          postedBy: userId,
          createdBy: userId,
          lines: {
            create: lines.map((line) => ({
              accountId: line.accountId,
              debitAmount: line.debitAmount,
              creditAmount: line.creditAmount,
              lineDescription: line.lineDescription,
              branchId: line.branchId,
              departmentId: line.departmentId,
            })),
          },
        },
        include: { lines: true },
      });

      await tx.expense.update({
        where: { id: expenseId },
        data: { journalEntryId: journalEntry.id },
      });

      const paid = await tx.expense.findUnique({
        where: { id: expenseId },
        include: this.expenseInclude,
      });
      return this.withReceiptContentUrl(paid);
    });
  }
}
