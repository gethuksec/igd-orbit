import { Decimal } from '@prisma/client/runtime/library';
import { PettyCashService } from './petty-cash.service';

describe('PettyCashService CoA posting', () => {
  let service: PettyCashService;
  let prisma: any;
  let coaResolver: any;
  let journalEntries: any;

  const accounts: Record<string, any> = {
    PETTY_CASH: { id: 'coa-petty-cash', code: '1101-001' },
    BANK_SPP: { id: 'coa-bank-spp', code: '1102-001' },
    AR_WRITEOFF: { id: 'coa-writeoff', code: '6100-003' },
  };

  const baseFund = () => ({
    id: 'fund-1',
    fundNumber: 'PC-BR-001-202612',
    branchId: 'br-1',
    isActive: true,
    currentBalance: new Decimal(1000000),
  });

  beforeEach(() => {
    prisma = {
      pettyCash: {
        findUnique: jest.fn(async () => baseFund()),
        update: jest.fn(async ({ data }: any) => ({
          ...baseFund(),
          ...data,
        })),
      },
      pettyCashTransaction: {
        create: jest.fn(async ({ data }: any) => ({
          id: 'pct-1',
          ...data,
        })),
      },
      $transaction: jest.fn(async (cb: any) => cb(prisma)),
    };

    coaResolver = {
      resolve: jest.fn(async (_tx: any, mappingKey: string, options: any = {}) => {
        if (options.explicitCoaId) {
          return { id: options.explicitCoaId, code: 'EXPLICIT' };
        }
        return accounts[mappingKey];
      }),
    };

    journalEntries = {
      postAutoEntry: jest.fn(async (_tx: any, input: any) => ({
        id: 'je-pc-1',
        ...input,
      })),
    };

    service = new PettyCashService(prisma, coaResolver, journalEntries);
  });

  it('posts disbursement DR admin expense (AR_WRITEOFF) / CR petty cash inside tx', async () => {
    const res: any = await service.recordTransaction(
      'fund-1',
      {
        transaction_type: 'disbursement',
        amount: 150000,
        category: 'Operasional',
        description: 'Pembelian ATK',
      } as any,
      'user-1',
    );

    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    expect(prisma.pettyCashTransaction.create).toHaveBeenCalledTimes(1);
    expect(prisma.pettyCash.update).toHaveBeenCalledWith({
      where: { id: 'fund-1' },
      data: { currentBalance: new Decimal(850000) },
    });
    expect(res.id).toBe('pct-1');

    expect(coaResolver.resolve).toHaveBeenCalledWith(
      expect.anything(),
      'AR_WRITEOFF',
      { branchId: 'br-1', explicitCoaId: null },
    );
    expect(coaResolver.resolve).toHaveBeenCalledWith(
      expect.anything(),
      'PETTY_CASH',
      { branchId: 'br-1' },
    );

    const [tx, input] = journalEntries.postAutoEntry.mock.calls[0];
    expect(tx).toBe(prisma);
    expect(input).toMatchObject({
      referenceType: 'petty_cash_tx',
      referenceId: 'pct-1',
      createdBy: 'user-1',
    });
    expect(input.entryDate).toBeInstanceOf(Date);
    expect(input.lines).toEqual([
      expect.objectContaining({
        accountId: 'coa-writeoff',
        debitAmount: 150000,
        creditAmount: 0,
        branchId: 'br-1',
      }),
      expect.objectContaining({
        accountId: 'coa-petty-cash',
        debitAmount: 0,
        creditAmount: 150000,
        branchId: 'br-1',
      }),
    ]);
  });

  it('uses explicit glAccountId for disbursement debit when provided', async () => {
    await service.recordTransaction(
      'fund-1',
      {
        transaction_type: 'disbursement',
        amount: 100000,
        category: 'Operasional',
        description: 'Biaya lain',
        glAccountId: 'coa-expense-explicit',
      } as any,
      'user-1',
    );

    expect(coaResolver.resolve).toHaveBeenCalledWith(
      expect.anything(),
      'AR_WRITEOFF',
      { branchId: 'br-1', explicitCoaId: 'coa-expense-explicit' },
    );
    const input = journalEntries.postAutoEntry.mock.calls[0][1];
    expect(input.lines[0]).toMatchObject({
      accountId: 'coa-expense-explicit',
      debitAmount: 100000,
      creditAmount: 0,
    });
    expect(input.lines[1]).toMatchObject({
      accountId: 'coa-petty-cash',
      debitAmount: 0,
      creditAmount: 100000,
    });
  });

  it('posts replenishment DR petty cash / CR BANK_SPP inside tx', async () => {
    await service.recordTransaction(
      'fund-1',
      {
        transaction_type: 'replenishment',
        amount: 200000,
        category: 'Replenishment',
        description: 'Isi ulang kas kecil',
      } as any,
      'user-1',
    );

    expect(prisma.pettyCash.update).toHaveBeenCalledWith({
      where: { id: 'fund-1' },
      data: { currentBalance: new Decimal(1200000) },
    });
    expect(coaResolver.resolve).toHaveBeenCalledWith(
      expect.anything(),
      'PETTY_CASH',
      { branchId: 'br-1' },
    );
    expect(coaResolver.resolve).toHaveBeenCalledWith(
      expect.anything(),
      'BANK_SPP',
      { branchId: 'br-1' },
    );

    const input = journalEntries.postAutoEntry.mock.calls[0][1];
    expect(input).toMatchObject({
      referenceType: 'petty_cash_tx',
      referenceId: 'pct-1',
      createdBy: 'user-1',
    });
    expect(input.lines).toEqual([
      expect.objectContaining({
        accountId: 'coa-petty-cash',
        debitAmount: 200000,
        creditAmount: 0,
        branchId: 'br-1',
      }),
      expect.objectContaining({
        accountId: 'coa-bank-spp',
        debitAmount: 0,
        creditAmount: 200000,
        branchId: 'br-1',
      }),
    ]);
  });

  it('posts shortage variance DR admin expense / CR petty cash', async () => {
    const res: any = await service.reconcileFund(
      'fund-1',
      { physical_count: 900000, variance_explanation: 'Kurang catatan' } as any,
      'user-1',
    );

    expect(res.variance).toBe(-100000);
    expect(prisma.pettyCash.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'fund-1' },
        data: expect.objectContaining({
          isActive: false,
          currentBalance: new Decimal(900000),
        }),
      }),
    );
    const [tx, input] = journalEntries.postAutoEntry.mock.calls[0];
    expect(tx).toBe(prisma);
    expect(input).toMatchObject({
      referenceType: 'petty_cash_variance',
      referenceId: 'fund-1',
      createdBy: 'user-1',
    });
    expect(input.lines).toEqual([
      expect.objectContaining({
        accountId: 'coa-writeoff',
        debitAmount: 100000,
        creditAmount: 0,
        branchId: 'br-1',
      }),
      expect.objectContaining({
        accountId: 'coa-petty-cash',
        debitAmount: 0,
        creditAmount: 100000,
        branchId: 'br-1',
      }),
    ]);
  });

  it('posts overage variance DR petty cash / CR admin expense', async () => {
    await service.reconcileFund(
      'fund-1',
      { physical_count: 1100000, variance_explanation: 'Lebih catatan' } as any,
      'user-1',
    );

    const input = journalEntries.postAutoEntry.mock.calls[0][1];
    expect(input).toMatchObject({
      referenceType: 'petty_cash_variance',
      referenceId: 'fund-1',
    });
    expect(input.lines).toEqual([
      expect.objectContaining({
        accountId: 'coa-petty-cash',
        debitAmount: 100000,
        creditAmount: 0,
        branchId: 'br-1',
      }),
      expect.objectContaining({
        accountId: 'coa-writeoff',
        debitAmount: 0,
        creditAmount: 100000,
        branchId: 'br-1',
      }),
    ]);
  });

  it('does not post variance journal when reconciliation has zero variance', async () => {
    const res: any = await service.reconcileFund(
      'fund-1',
      { physical_count: 1000000 } as any,
      'user-1',
    );
    expect(res.variance).toBe(0);
    expect(journalEntries.postAutoEntry).not.toHaveBeenCalled();
  });
});
