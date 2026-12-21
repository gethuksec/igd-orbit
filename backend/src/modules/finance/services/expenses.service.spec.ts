import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { FileTokenService } from '../../../shared/services/file-token.service';
import { ExpensesService } from './expenses.service';

const ACCOUNT_ROWS = [
  { id: 'acc-exp-1', code: '6100-001', name: 'Gaji Pegawai', accountType: 'EXPENSE', isActive: true, isHeader: false },
  { id: 'acc-exp-2', code: '6100-002', name: 'Listrik', accountType: 'EXPENSE', isActive: true, isHeader: false },
  { id: 'acc-rev', code: '4100-001', name: 'Penjualan', accountType: 'REVENUE', isActive: true, isHeader: false },
  { id: 'acc-hdr', code: '6100', name: 'Beban Header', accountType: 'EXPENSE', isActive: true, isHeader: true },
  { id: 'acc-inactive', code: '6100-099', name: 'Beban Nonaktif', accountType: 'EXPENSE', isActive: false, isHeader: false },
  { id: 'acc-bank', code: '1102-001', name: 'IGD Bank SPP', accountType: 'ASSET', isActive: true, isHeader: false },
  { id: 'acc-cash', code: '1101-001', name: 'Kas Sparepart', accountType: 'ASSET', isActive: true, isHeader: false },
  { id: 'acc-bank-header', code: '1102', name: 'Bank Header', accountType: 'ASSET', isActive: true, isHeader: true },
  { id: 'acc-bank-inactive', code: '1102-009', name: 'Bank Nonaktif', accountType: 'ASSET', isActive: false, isHeader: false },
  { id: 'acc-other-asset', code: '1103-001', name: 'Piutang Usaha', accountType: 'ASSET', isActive: true, isHeader: false },
  { id: 'acc-ppn', code: '1105-003', name: 'PPN masukan', accountType: 'ASSET', isActive: true, isHeader: false },
  { id: 'acc-pph', code: '2100-006', name: 'Hutang PPh 23', accountType: 'LIABILITY', isActive: true, isHeader: false },
];

function createFakePrisma() {
  const accounts = new Map<string, any>();
  const branches = new Map<string, any>([
    ['branch-1', { id: 'branch-1', name: 'Cabang Jakarta' }],
    ['branch-2', { id: 'branch-2', name: 'Cabang Bandung' }],
  ]);
  const expenses = new Map<string, any>();
  const journalEntries = new Map<string, any>();
  let seq = 0;
  const nextId = (prefix: string) => `${prefix}-${++seq}`;

  const hydrate = (exp: any) => {
    if (!exp) return null;
    return {
      ...exp,
      items: [...(exp.items || [])]
        .sort((a: any, b: any) => a.lineOrder - b.lineOrder)
        .map((item: any) => ({
          ...item,
          glAccount: accounts.get(item.glAccountId) || null,
        })),
      bankAccount: exp.bankAccountId
        ? accounts.get(exp.bankAccountId) || null
        : null,
      glAccount: exp.glAccountId ? accounts.get(exp.glAccountId) || null : null,
      branch: exp.branchId
        ? branches.get(exp.branchId) || { id: exp.branchId, name: `Branch ${exp.branchId}` }
        : null,
      department: exp.departmentId ? { id: exp.departmentId } : null,
      journalEntry: exp.journalEntryId
        ? journalEntries.get(exp.journalEntryId) || null
        : null,
    };
  };

  const contains = (value: any, needle: string) =>
    String(value ?? '').toLowerCase().includes(String(needle).toLowerCase());

  const matchDate = (value: any, cond: any) => {
    if (value === undefined || value === null) return false;
    const t = new Date(value).getTime();
    if (!Number.isFinite(t)) return false;
    if (cond.gte !== undefined && t < new Date(cond.gte).getTime()) return false;
    if (cond.lte !== undefined && t > new Date(cond.lte).getTime()) return false;
    return true;
  };

  const matchesCond = (exp: any, cond: any) => {
    if (cond.expenseNumber) return contains(exp.expenseNumber, cond.expenseNumber.contains);
    if (cond.description) return contains(exp.description, cond.description.contains);
    if (cond.paymentRef) return contains(exp.paymentRef, cond.paymentRef.contains);
    if (cond.bankAccount?.name) {
      return contains(accounts.get(exp.bankAccountId)?.name, cond.bankAccount.name.contains);
    }
    if (cond.branch?.name) {
      return contains(branches.get(exp.branchId)?.name, cond.branch.name.contains);
    }
    if (cond.items?.some?.description) {
      return (exp.items || []).some((item: any) =>
        contains(item.description, cond.items.some.description.contains),
      );
    }
    return true;
  };

  const matches = (exp: any, where: any = {}) => {
    if (where.id !== undefined && exp.id !== where.id) return false;
    if (where.status !== undefined && exp.status !== where.status) return false;
    if (where.paymentMethod !== undefined && exp.paymentMethod !== where.paymentMethod) {
      return false;
    }
    if (where.departmentId !== undefined && exp.departmentId !== where.departmentId) {
      return false;
    }
    if (where.branchId !== undefined) {
      if (typeof where.branchId === 'object') {
        if (where.branchId.in && !where.branchId.in.includes(exp.branchId)) return false;
      } else if (exp.branchId !== where.branchId) {
        return false;
      }
    }
    if (where.expenseDate && !matchDate(exp.expenseDate, where.expenseDate)) return false;
    if (where.journalDate && !matchDate(exp.journalDate, where.journalDate)) return false;
    if (where.OR && !where.OR.some((cond: any) => matchesCond(exp, cond))) return false;
    return true;
  };

  const prisma: any = {
    chartOfAccount: {
      findUnique: jest.fn(async ({ where }: any) => {
        if (where.id) return accounts.get(where.id) || null;
        if (where.code) {
          return [...accounts.values()].find((account) => account.code === where.code) || null;
        }
        return null;
      }),
      findMany: jest.fn(async ({ where }: any) => {
        const ids = where?.id?.in;
        return [...accounts.values()].filter(
          (account) => !ids || ids.includes(account.id),
        );
      }),
    },
    expense: {
      findUnique: jest.fn(async ({ where }: any) => hydrate(expenses.get(where.id))),
      findMany: jest.fn(async ({ where, orderBy, skip = 0, take }: any) => {
        let rows = [...expenses.values()].filter((exp) => matches(exp, where));
        if (orderBy?.expenseDate === 'desc') {
          rows.sort(
            (a, b) =>
              new Date(b.expenseDate).getTime() - new Date(a.expenseDate).getTime(),
          );
        }
        if (skip) rows = rows.slice(skip);
        if (take !== undefined) rows = rows.slice(0, take);
        return rows.map(hydrate);
      }),
      count: jest.fn(async ({ where }: any) =>
        [...expenses.values()].filter((exp) => matches(exp, where)).length,
      ),
      create: jest.fn(async ({ data }: any) => {
        const { items, ...rest } = data;
        const id = nextId('exp');
        const expense = { id, ...rest, items: [] as any[] };
        if (items?.create) {
          expense.items = items.create.map((item: any) => ({
            id: nextId('item'),
            expenseId: id,
            ...item,
          }));
        }
        expenses.set(id, expense);
        return hydrate(expense);
      }),
      update: jest.fn(async ({ where, data }: any) => {
        const expense = expenses.get(where.id);
        if (!expense) throw new Error('Expense not found in fake');
        const { items, ...rest } = data;
        Object.assign(expense, rest);
        if (items?.create) {
          expense.items = items.create.map((item: any) => ({
            id: nextId('item'),
            expenseId: expense.id,
            ...item,
          }));
        }
        return hydrate(expense);
      }),
      updateMany: jest.fn(async ({ where, data }: any) => {
        let count = 0;
        for (const expense of expenses.values()) {
          if (
            (where.id === undefined || expense.id === where.id) &&
            (where.status === undefined || expense.status === where.status)
          ) {
            Object.assign(expense, data);
            count++;
          }
        }
        return { count };
      }),
      delete: jest.fn(async ({ where }: any) => {
        const expense = expenses.get(where.id);
        expenses.delete(where.id);
        return hydrate(expense);
      }),
    },
    expenseItem: {
      deleteMany: jest.fn(async ({ where }: any) => {
        const expense = expenses.get(where.expenseId);
        if (!expense) return { count: 0 };
        const count = expense.items.length;
        expense.items = [];
        return { count };
      }),
    },
    journalEntry: {
      create: jest.fn(async ({ data }: any) => {
        const { lines, ...rest } = data;
        const id = nextId('je');
        const lineRows = (lines?.create || []).map((line: any) => ({
          id: nextId('jel'),
          journalEntryId: id,
          ...line,
        }));
        const entry = { id, ...rest, lines: lineRows };
        journalEntries.set(id, entry);
        return entry;
      }),
    },
  };

  prisma.$transaction = jest.fn(async (arg: any) => {
    if (typeof arg === 'function') return arg(prisma);
    return Promise.all(arg);
  });

  return { prisma, accounts, branches, expenses, journalEntries };
}

describe('ExpensesService', () => {
  let fake: ReturnType<typeof createFakePrisma>;
  let service: ExpensesService;
  let storage: any;
  let fileTokens: FileTokenService;

  const baseDto = (overrides: any = {}) => ({
    expense_date: '2026-12-01',
    branch_id: 'branch-1',
    bank_account_id: 'acc-bank',
    payment_method: 'transfer',
    payment_ref: 'TRX-1',
    ppn_rate: 0,
    pph23_rate: 0,
    description: 'Operational expense',
    notes: 'initial note',
    department_id: 'dept-1',
    status: 'pending',
    items: [
      { gl_account_id: 'acc-exp-1', amount: 100000, description: 'Gaji' },
      { gl_account_id: 'acc-exp-2', amount: 200000, description: 'Listrik' },
    ],
    ...overrides,
  });

  beforeEach(() => {
    fake = createFakePrisma();
    for (const account of ACCOUNT_ROWS) {
      fake.accounts.set(account.id, { ...account });
    }
    storage = {
      save: jest.fn(
        (subdir: string, filename: string, _buffer: Buffer) =>
          `/uploads/${subdir}/${filename}`,
      ),
      remove: jest.fn(),
      read: jest.fn(),
    };
    fileTokens = new FileTokenService();
    service = new ExpensesService(fake.prisma as any, storage, fileTokens);
  });

  describe('createExpense', () => {
    it('creates multi-line expense with server-computed DPP/PPN/PPh 23 totals', async () => {
      const created = await service.createExpense(
        baseDto({ ppn_rate: 0.11, pph23_rate: 0.02 }) as any,
        'user-1',
      );

      expect(Number(created.amount)).toBe(300000);
      expect(Number(created.dppAmount)).toBe(300000);
      expect(Number(created.ppnAmount)).toBe(33000);
      expect(Number(created.taxAmount)).toBe(33000);
      expect(Number(created.pph23Amount)).toBe(6000);
      expect(Number(created.totalAmount)).toBe(327000);
      expect(created.expenseCategory).toBe('Gaji Pegawai');
      expect(created.glAccountId).toBe('acc-exp-1');
      expect(created.status).toBe('pending');
      expect(created.requestedBy).toBe('user-1');
      expect(created.items).toHaveLength(2);
      expect(created.items.map((item: any) => item.lineOrder)).toEqual([1, 2]);
      expect(created.items[0].glAccount.name).toBe('Gaji Pegawai');
      expect(created.receiptContentUrl).toBeNull();
    });

    it('rounds PPN and PPh 23 to whole rupiah', async () => {
      const created = await service.createExpense(
        baseDto({
          ppn_rate: 0.11,
          pph23_rate: 0.02,
          items: [{ gl_account_id: 'acc-exp-1', amount: 100001 }],
        }) as any,
        'user-1',
      );
      expect(Number(created.ppnAmount)).toBe(11000);
      expect(Number(created.pph23Amount)).toBe(2000);
      expect(Number(created.totalAmount)).toBe(109001);
    });

    it('rejects invalid GL accounts (non-expense, header, inactive, missing)', async () => {
      const invalidIds = ['acc-rev', 'acc-hdr', 'acc-inactive'];
      for (const glAccountId of invalidIds) {
        await expect(
          service.createExpense(
            baseDto({
              items: [{ gl_account_id: glAccountId, amount: 1000 }],
            }) as any,
            'user-1',
          ),
        ).rejects.toThrow(BadRequestException);
      }
      await expect(
        service.createExpense(
          baseDto({
            items: [{ gl_account_id: 'missing-account', amount: 1000 }],
          }) as any,
          'user-1',
        ),
      ).rejects.toThrow(NotFoundException);
    });

    it('rejects invalid bank accounts (header, inactive, wrong prefix/type, missing)', async () => {
      for (const bankAccountId of [
        'acc-bank-header',
        'acc-bank-inactive',
        'acc-other-asset',
      ]) {
        await expect(
          service.createExpense(baseDto({ bank_account_id: bankAccountId }) as any, 'user-1'),
        ).rejects.toThrow(BadRequestException);
      }
      await expect(
        service.createExpense(baseDto({ bank_account_id: 'missing-bank' }) as any, 'user-1'),
      ).rejects.toThrow(NotFoundException);
    });
  });

  describe('update', () => {
    it('persists all header fields, replaces items, and recomputes totals', async () => {
      const created = await service.createExpense(
        baseDto({ ppn_rate: 0.11 }) as any,
        'user-1',
      );

      const updated = await service.update(
        created.id,
        {
          expense_date: '2026-12-10',
          branch_id: 'branch-2',
          bank_account_id: 'acc-cash',
          payment_method: 'qris',
          payment_ref: 'QRIS-9',
          ppn_rate: 0,
          pph23_rate: 0.02,
          description: 'Updated description',
          notes: 'updated notes',
          department_id: 'dept-2',
          items: [
            {
              gl_account_id: 'acc-exp-2',
              amount: 500000,
              description: 'Listrik baru',
            },
          ],
        } as any,
        'user-1',
      );

      expect(updated.expenseDate.toISOString().slice(0, 10)).toBe('2026-12-10');
      expect(updated.branchId).toBe('branch-2');
      expect(updated.bankAccountId).toBe('acc-cash');
      expect(updated.paymentMethod).toBe('qris');
      expect(updated.paymentRef).toBe('QRIS-9');
      expect(updated.description).toBe('Updated description');
      expect(updated.notes).toBe('updated notes');
      expect(updated.departmentId).toBe('dept-2');
      expect(updated.items).toHaveLength(1);
      expect(updated.items[0].glAccountId).toBe('acc-exp-2');
      expect(updated.items[0].description).toBe('Listrik baru');
      expect(updated.glAccountId).toBe('acc-exp-2');
      expect(updated.expenseCategory).toBe('Listrik');
      expect(Number(updated.amount)).toBe(500000);
      expect(Number(updated.dppAmount)).toBe(500000);
      expect(Number(updated.ppnAmount)).toBe(0);
      expect(Number(updated.pph23Amount)).toBe(10000);
      expect(Number(updated.totalAmount)).toBe(490000);
    });

    it('creates with draft status and cash payment method defaults', async () => {
      const created = await service.createExpense(
        baseDto({
          status: undefined,
          payment_method: undefined,
          description: undefined,
        }) as any,
        'user-1',
      );

      expect(created.status).toBe('draft');
      expect(created.paymentMethod).toBe('cash');
      expect(created.description).toBe('');
    });

    it('recomputes taxes inside the transaction when only rates change', async () => {
      const created = await service.createExpense(
        baseDto({
          status: 'draft',
          ppn_rate: 0,
          pph23_rate: 0,
          items: [{ gl_account_id: 'acc-exp-1', amount: 100000 }],
        }) as any,
        'user-1',
      );

      const updated = await service.update(
        created.id,
        { ppn_rate: 0.11, pph23_rate: 0.02 } as any,
        'user-1',
      );

      expect(Number(updated.amount)).toBe(100000);
      expect(Number(updated.dppAmount)).toBe(100000);
      expect(Number(updated.ppnAmount)).toBe(11000);
      expect(Number(updated.taxAmount)).toBe(11000);
      expect(Number(updated.pph23Amount)).toBe(2000);
      expect(Number(updated.totalAmount)).toBe(109000);
      expect(fake.prisma.$transaction).toHaveBeenCalled();
    });

    it('rejects update when expense is approved, paid, or rejected', async () => {
      const created = await service.createExpense(baseDto() as any, 'user-1');
      for (const status of ['approved', 'paid', 'rejected']) {
        fake.expenses.get(created.id).status = status;
        await expect(
          service.update(created.id, { description: 'nope' } as any, 'user-1'),
        ).rejects.toThrow(BadRequestException);
      }
    });

    it('rejects update for an invalid bank account', async () => {
      const created = await service.createExpense(
        baseDto({ status: 'draft' }) as any,
        'user-1',
      );
      await expect(
        service.update(
          created.id,
          { bank_account_id: 'acc-other-asset' } as any,
          'user-1',
        ),
      ).rejects.toThrow(BadRequestException);
    });
  });

  describe('workflow guards', () => {
    it('enforces submit, reject, approve, and delete transitions', async () => {
      const draft = await service.createExpense(
        baseDto({ status: 'draft' }) as any,
        'user-1',
      );

      const submitted = await service.submitExpense(draft.id);
      expect(submitted.status).toBe('pending');
      await expect(service.submitExpense(draft.id)).rejects.toThrow(
        BadRequestException,
      );

      const rejected = await service.rejectExpense(
        draft.id,
        { reason: 'Missing receipt' } as any,
        'approver-1',
      );
      expect(rejected.status).toBe('rejected');
      expect(rejected.rejectionReason).toBe('Missing receipt');
      expect(rejected.rejectedBy).toBe('approver-1');
      await expect(
        service.rejectExpense(
          draft.id,
          { reason: 'again' } as any,
          'approver-1',
        ),
      ).rejects.toThrow(BadRequestException);

      const resubmitted = await service.submitExpense(draft.id);
      expect(resubmitted.status).toBe('pending');
      expect(resubmitted.rejectionReason).toBeNull();
      expect(resubmitted.rejectedBy).toBeNull();
      expect(resubmitted.rejectedAt).toBeNull();

      const approved = await service.approveExpense(draft.id, 'approver-2', {
        notes: 'Approved after review',
      });
      expect(approved.status).toBe('approved');
      expect(approved.approvedBy).toBe('approver-2');
      expect(approved.notes).toBe(
        'initial note\nApproval: Approved after review',
      );
      await expect(
        service.approveExpense(draft.id, 'approver-2'),
      ).rejects.toThrow(BadRequestException);
      await expect(service.deleteExpense(draft.id)).rejects.toThrow(
        BadRequestException,
      );

      const pending = await service.createExpense(baseDto() as any, 'user-1');
      fake.expenses.get(pending.id).receiptPath = '/uploads/expenses/old.pdf';
      await expect(service.deleteExpense(pending.id)).resolves.toEqual({
        message: 'Expense deleted successfully',
      });
      expect(storage.remove).toHaveBeenCalledWith('/uploads/expenses/old.pdf');
      expect(fake.expenses.has(pending.id)).toBe(false);
    });

    it('uploads a valid receipt and returns a signed content URL', async () => {
      const created = await service.createExpense(baseDto() as any, 'user-1');

      const result = await service.uploadReceipt(created.id, {
        originalname: 'receipt.pdf',
        mimetype: 'application/pdf',
        size: 128,
        buffer: Buffer.from('pdf-bytes'),
      });

      expect(result.receiptPath).toMatch(/^\/uploads\/expense-receipts\//);
      expect(result.receiptFileName).toBe('receipt.pdf');
      expect(result.receiptMimeType).toBe('application/pdf');
      expect(result.receiptContentUrl).toMatch(
        new RegExp(`^/api/v1/files/expense/${created.id}\\?token=`),
      );
      expect(storage.save).toHaveBeenCalledTimes(1);
      expect(storage.save).toHaveBeenCalledWith(
        'expense-receipts',
        expect.stringMatching(/\.pdf$/),
        expect.any(Buffer),
      );

      const firstPath = result.receiptPath;
      const replaced = await service.uploadReceipt(created.id, {
        originalname: 'receipt-2.png',
        mimetype: 'image/png',
        size: 64,
        buffer: Buffer.from('png-bytes'),
      });
      expect(replaced.receiptMimeType).toBe('image/png');
      expect(storage.remove).toHaveBeenCalledWith(firstPath);

      await expect(
        service.uploadReceipt(created.id, {
          originalname: 'notes.txt',
          mimetype: 'text/plain',
          size: 10,
          buffer: Buffer.from('hello'),
        }),
      ).rejects.toThrow(BadRequestException);
      await expect(
        service.uploadReceipt(created.id, {
          originalname: 'big.pdf',
          mimetype: 'application/pdf',
          size: 6 * 1024 * 1024,
          buffer: Buffer.alloc(1),
        }),
      ).rejects.toThrow(BadRequestException);
    });
  });

  describe('findAll / findById', () => {
    it('supports search and date basis filters and enforces branch scope on detail', async () => {
      const created = await service.createExpense(
        baseDto({ branch_id: 'branch-1', payment_ref: 'SEARCHME-123' }) as any,
        'user-1',
      );

      const list = await service.findAll({
        search: 'searchme-123',
        dateBasis: 'transaction',
        startDate: '2026-11-01',
        endDate: '2026-12-31',
        page: 1,
        limit: 10,
      });
      expect(list.data).toHaveLength(1);
      expect(list.meta.total).toBe(1);
      expect(list.data[0].receiptContentUrl).toBeNull();

      const journalList = await service.findAll({
        dateBasis: 'journal',
        startDate: '2026-12-01',
        endDate: '2026-12-02',
      });
      expect(journalList.data).toHaveLength(0);

      await expect(
        service.findById(created.id, { all: false, branchIds: ['branch-2'] }),
      ).rejects.toThrow(ForbiddenException);
      await expect(
        service.findById(created.id, ['branch-2']),
      ).rejects.toThrow(ForbiddenException);
      const detail = await service.findById(created.id, {
        all: false,
        branchIds: ['branch-1'],
      });
      expect(detail.id).toBe(created.id);
      const arrayDetail = await service.findById(created.id, ['branch-1']);
      expect(arrayDetail.id).toBe(created.id);
      await expect(
        service.findAll({ branchId: 'branch-1', branchIds: ['branch-2'] }),
      ).rejects.toThrow(ForbiddenException);
    });
  });

  describe('payExpense', () => {
    const markApproved = (expenseId: string) => {
      fake.expenses.get(expenseId).status = 'approved';
    };

    const sumLines = (lines: any[], side: 'debitAmount' | 'creditAmount') =>
      lines.reduce((sum, line) => sum + Number(line[side]), 0);

    it('rejects paying a non-approved expense', async () => {
      const created = await service.createExpense(baseDto() as any, 'user-1');
      await expect(
        service.payExpense(
          created.id,
          { payment_method: 'transfer' } as any,
          'finance-1',
        ),
      ).rejects.toThrow(BadRequestException);
      expect(fake.journalEntries.size).toBe(0);
    });

    it('posts a balanced journal with no tax (multi-line DR items, CR bank)', async () => {
      const created = await service.createExpense(
        baseDto({
          ppn_rate: 0,
          pph23_rate: 0,
          items: [
            { gl_account_id: 'acc-exp-1', amount: 100000, description: 'Gaji' },
            { gl_account_id: 'acc-exp-2', amount: 50000, description: 'Listrik' },
          ],
        }) as any,
        'user-1',
      );
      markApproved(created.id);

      const paid = await service.payExpense(
        created.id,
        {
          payment_method: 'transfer',
          payment_ref: 'PAY-1',
          payment_date: '2026-12-05',
        } as any,
        'finance-1',
      );

      expect(paid.status).toBe('paid');
      expect(paid.journalEntryId).toBeTruthy();
      expect(paid.journalDate.toISOString().slice(0, 10)).toBe('2026-12-05');
      expect(paid.paidBy).toBe('finance-1');
      expect(fake.journalEntries.size).toBe(1);

      const entry = fake.journalEntries.get(paid.journalEntryId);
      expect(entry.status).toBe('posted');
      expect(entry.entryType).toBe('auto');
      expect(entry.referenceType).toBe('expense');
      expect(entry.referenceId).toBe(created.id);
      expect(entry.entryDate.toISOString().slice(0, 10)).toBe('2026-12-05');
      expect(entry.postedBy).toBe('finance-1');
      expect(entry.createdBy).toBe('finance-1');

      const lines = entry.lines;
      expect(lines).toHaveLength(3);
      expect(
        lines.find((line: any) => line.accountId === 'acc-exp-1').debitAmount.toString(),
      ).toBe('100000');
      expect(
        lines.find((line: any) => line.accountId === 'acc-exp-2').debitAmount.toString(),
      ).toBe('50000');
      expect(
        lines.find((line: any) => line.accountId === 'acc-bank').creditAmount.toString(),
      ).toBe('150000');
      expect(sumLines(lines, 'debitAmount')).toBe(150000);
      expect(sumLines(lines, 'creditAmount')).toBe(150000);
    });

    it('posts a balanced journal with PPN input tax', async () => {
      const created = await service.createExpense(
        baseDto({
          ppn_rate: 0.11,
          pph23_rate: 0,
          items: [{ gl_account_id: 'acc-exp-1', amount: 100000 }],
        }) as any,
        'user-1',
      );
      markApproved(created.id);

      const paid = await service.payExpense(
        created.id,
        { payment_method: 'transfer' } as any,
        'finance-1',
      );

      const entry = fake.journalEntries.get(paid.journalEntryId);
      expect(entry.lines).toHaveLength(3);
      expect(
        entry.lines.find((line: any) => line.accountId === 'acc-ppn').debitAmount.toString(),
      ).toBe('11000');
      expect(
        entry.lines.find((line: any) => line.accountId === 'acc-bank').creditAmount.toString(),
      ).toBe('111000');
      expect(sumLines(entry.lines, 'debitAmount')).toBe(111000);
      expect(sumLines(entry.lines, 'creditAmount')).toBe(111000);
    });

    it('posts a balanced journal with PPh 23 withholding', async () => {
      const created = await service.createExpense(
        baseDto({
          ppn_rate: 0,
          pph23_rate: 0.02,
          items: [{ gl_account_id: 'acc-exp-1', amount: 200000 }],
        }) as any,
        'user-1',
      );
      markApproved(created.id);

      const paid = await service.payExpense(
        created.id,
        { payment_method: 'transfer' } as any,
        'finance-1',
      );

      const entry = fake.journalEntries.get(paid.journalEntryId);
      expect(entry.lines).toHaveLength(3);
      expect(
        entry.lines.find((line: any) => line.accountId === 'acc-pph').creditAmount.toString(),
      ).toBe('4000');
      expect(
        entry.lines.find((line: any) => line.accountId === 'acc-bank').creditAmount.toString(),
      ).toBe('196000');
      expect(sumLines(entry.lines, 'debitAmount')).toBe(200000);
      expect(sumLines(entry.lines, 'creditAmount')).toBe(200000);
    });

    it('posts a balanced journal with both PPN and PPh 23', async () => {
      const created = await service.createExpense(
        baseDto({
          ppn_rate: 0.11,
          pph23_rate: 0.02,
          items: [{ gl_account_id: 'acc-exp-1', amount: 100000 }],
        }) as any,
        'user-1',
      );
      markApproved(created.id);

      const paid = await service.payExpense(
        created.id,
        { payment_method: 'transfer' } as any,
        'finance-1',
      );

      const entry = fake.journalEntries.get(paid.journalEntryId);
      expect(entry.lines).toHaveLength(4);
      expect(
        entry.lines.find((line: any) => line.accountId === 'acc-ppn').debitAmount.toString(),
      ).toBe('11000');
      expect(
        entry.lines.find((line: any) => line.accountId === 'acc-pph').creditAmount.toString(),
      ).toBe('2000');
      expect(
        entry.lines.find((line: any) => line.accountId === 'acc-bank').creditAmount.toString(),
      ).toBe('109000');
      expect(sumLines(entry.lines, 'debitAmount')).toBe(111000);
      expect(sumLines(entry.lines, 'creditAmount')).toBe(111000);
    });

    it('guards against concurrent double-pay via conditional updateMany', async () => {
      const created = await service.createExpense(
        baseDto({
          ppn_rate: 0,
          pph23_rate: 0,
          items: [{ gl_account_id: 'acc-exp-1', amount: 100000 }],
        }) as any,
        'user-1',
      );
      markApproved(created.id);
      fake.prisma.expense.updateMany = jest.fn(async () => ({ count: 0 }));

      await expect(
        service.payExpense(
          created.id,
          { payment_method: 'transfer' } as any,
          'finance-1',
        ),
      ).rejects.toThrow(ConflictException);

      expect(fake.journalEntries.size).toBe(0);
      expect(fake.expenses.get(created.id).status).toBe('approved');
    });
  });
});
