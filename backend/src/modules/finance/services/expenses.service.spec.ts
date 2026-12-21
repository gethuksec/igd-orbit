import { BadRequestException } from '@nestjs/common';
import { Decimal } from '@prisma/client/runtime/library';
import { ExpensesService } from './expenses.service';

describe('ExpensesService', () => {
  let prisma: any;
  let tx: any;
  let journalEntriesService: any;
  let coaResolver: any;
  let service: ExpensesService;

  const expense = (overrides: any = {}) => ({
    id: 'exp-1',
    expenseNumber: 'EXP-20261220-000001',
    expenseDate: new Date('2026-12-18T00:00:00.000Z'),
    status: 'approved',
    glAccountId: 'gl-1',
    bankAccountId: 'bank-expense',
    branchId: 'br-1',
    departmentId: 'dept-1',
    description: 'Office supplies',
    totalAmount: new Decimal(1000),
    glAccount: {
      id: 'gl-1',
      accountType: 'EXPENSE',
      isActive: true,
      isHeader: false,
    },
    ...overrides,
  });

  beforeEach(() => {
    tx = {
      expense: {
        update: jest.fn(async ({ data }: any) => ({
          id: 'exp-1',
          ...data,
        })),
      },
    };

    prisma = {
      chartOfAccount: {
        findUnique: jest.fn(),
      },
      expense: {
        findUnique: jest.fn(),
        create: jest.fn(async ({ data }: any) => ({ id: 'exp-new', ...data })),
        update: jest.fn(async ({ data }: any) => ({ id: 'exp-1', ...data })),
      },
      $transaction: jest.fn(async (callback: any) => callback(tx)),
    };

    journalEntriesService = {
      postAutoEntry: jest.fn(async () => ({ id: 'je-1' })),
    };
    coaResolver = {
      resolveSettlementAccount: jest
        .fn()
        .mockResolvedValue({ id: 'coa-bank', code: '1102-001' }),
    };

    service = new ExpensesService(
      prisma,
      journalEntriesService,
      coaResolver,
    );
  });

  it('rejects inactive, header, and non-expense GL accounts on create', async () => {
    const baseDto = {
      expense_category: 'Operations',
      expense_date: '2026-12-20',
      amount: 100,
      gl_account_id: 'gl-1',
      description: 'Supplies',
    };

    prisma.chartOfAccount.findUnique.mockResolvedValueOnce({
      id: 'gl-1',
      accountType: 'EXPENSE',
      isActive: false,
      isHeader: false,
    });
    await expect(
      service.createExpense(baseDto as any, 'user-1'),
    ).rejects.toThrow(BadRequestException);

    prisma.chartOfAccount.findUnique.mockResolvedValueOnce({
      id: 'gl-1',
      accountType: 'EXPENSE',
      isActive: true,
      isHeader: true,
    });
    await expect(
      service.createExpense(baseDto as any, 'user-1'),
    ).rejects.toThrow(BadRequestException);

    prisma.chartOfAccount.findUnique.mockResolvedValueOnce({
      id: 'gl-1',
      accountType: 'ASSET',
      isActive: true,
      isHeader: false,
    });
    await expect(
      service.createExpense(baseDto as any, 'user-1'),
    ).rejects.toThrow(BadRequestException);
    expect(prisma.expense.create).not.toHaveBeenCalled();
  });

  it('validates optional bank account on create and update', async () => {
    const baseDto = {
      expense_category: 'Operations',
      expense_date: '2026-12-20',
      amount: 100,
      gl_account_id: 'gl-1',
      bank_account_id: 'bank-1',
      description: 'Supplies',
    };

    prisma.chartOfAccount.findUnique.mockImplementation(async ({ where }: any) => {
      if (where.id === 'gl-1') {
        return {
          id: 'gl-1',
          accountType: 'EXPENSE',
          isActive: true,
          isHeader: false,
        };
      }
      return {
        id: 'bank-1',
        accountType: 'ASSET',
        isActive: true,
        isHeader: true,
      };
    });
    await expect(
      service.createExpense(baseDto as any, 'user-1'),
    ).rejects.toThrow(BadRequestException);

    prisma.expense.findUnique.mockResolvedValue(expense({ status: 'pending' }));
    await expect(
      service.update('exp-1', { bank_account_id: 'bank-1' } as any, 'user-1'),
    ).rejects.toThrow(BadRequestException);
    expect(prisma.expense.update).not.toHaveBeenCalled();
  });

  it('creates an expense with an active non-header leaf GL account', async () => {
    prisma.chartOfAccount.findUnique.mockResolvedValue({
      id: 'gl-1',
      accountType: 'EXPENSE',
      isActive: true,
      isHeader: false,
    });

    const created = await service.createExpense(
      {
        expense_category: 'Operations',
        expense_date: '2026-12-20',
        amount: 100,
        tax_amount: 11,
        gl_account_id: 'gl-1',
        branch_id: 'br-1',
        description: 'Supplies',
      } as any,
      'user-1',
    );

    expect(created.id).toBe('exp-new');
    expect(prisma.expense.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        glAccountId: 'gl-1',
        totalAmount: new Decimal(111),
        requestedBy: 'user-1',
        status: 'pending',
      }),
      include: expect.any(Object),
    });
  });

  it('posts expense payment atomically with the expense date and branch tagging', async () => {
    prisma.expense.findUnique.mockResolvedValue(expense());

    const paid = await service.payExpense(
      'exp-1',
      {
        payment_method: 'transfer',
        bank_account_id: 'bank-dto',
        payment_date: '2026-12-21T00:00:00.000Z',
        notes: 'Paid via transfer',
      } as any,
      'user-1',
    );

    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    expect(coaResolver.resolveSettlementAccount).toHaveBeenCalledWith(tx, {
      branchId: 'br-1',
      line: 'SPP',
      paymentMethod: 'transfer',
      explicitCoaId: 'bank-dto',
    });
    expect(journalEntriesService.postAutoEntry).toHaveBeenCalledWith(
      tx,
      expect.objectContaining({
        entryDate: new Date('2026-12-18T00:00:00.000Z'),
        referenceType: 'expense_payment',
        referenceId: 'exp-1',
        createdBy: 'user-1',
        lines: [
          expect.objectContaining({
            accountId: 'gl-1',
            debitAmount: 1000,
            creditAmount: 0,
            branchId: 'br-1',
            departmentId: 'dept-1',
          }),
          expect.objectContaining({
            accountId: 'coa-bank',
            debitAmount: 0,
            creditAmount: 1000,
            branchId: 'br-1',
          }),
        ],
      }),
    );
    expect(tx.expense.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'exp-1' },
        data: expect.objectContaining({
          status: 'paid',
          paidBy: 'user-1',
          journalEntryId: 'je-1',
        }),
      }),
    );
    expect(paid.status).toBe('paid');
  });

  it('falls back to the expense bank account as explicit settlement override', async () => {
    prisma.expense.findUnique.mockResolvedValue(expense());

    await service.payExpense(
      'exp-1',
      { payment_method: 'transfer' } as any,
      'user-1',
    );

    expect(coaResolver.resolveSettlementAccount).toHaveBeenCalledWith(tx, {
      branchId: 'br-1',
      line: 'SPP',
      paymentMethod: 'transfer',
      explicitCoaId: 'bank-expense',
    });
  });
});
