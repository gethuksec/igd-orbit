import { Decimal } from '@prisma/client/runtime/library';
import { SalesTransactionsService } from './sales-transactions.service';

describe('SalesTransactionsService — CoA atomic posting (Wave 2)', () => {
  let prisma: any;
  let tx: any;
  let service: SalesTransactionsService;
  let coaResolver: { resolve: jest.Mock; resolveSettlementAccount: jest.Mock };
  let journalEntriesService: { postAutoEntry: jest.Mock };
  let inTransaction: boolean;

  const transactionDate = new Date('2026-12-19T00:00:00.000Z');

  const baseDto = () => ({
    transactionType: 'pos',
    branchId: 'branch-1',
    warehouseId: 'wh-1',
    items: [{ productId: 'prod-1', quantity: 2, unitPrice: 100000 }],
    discountAmount: 10000,
    taxPercentage: 10,
    payment: { method: 'cash', amount: 209000 },
  });

  beforeEach(() => {
    inTransaction = false;
    tx = {
      salesTransaction: {
        create: jest.fn().mockResolvedValue({
          id: 'trx-1',
          transactionNumber: 'TRX-20261219-TU-0001',
          transactionDate,
          createdAt: transactionDate,
          invoiceDate: null,
          branchId: 'branch-1',
        }),
        update: jest.fn().mockResolvedValue({ id: 'trx-1' }),
      },
      salesTransactionItem: {
        create: jest.fn().mockImplementation(async ({ data }: any) => ({
          id: 'item-1',
          ...data,
          quantity: new Decimal(data.quantity),
          unitPrice: new Decimal(data.unitPrice),
        })),
      },
      productStock: { update: jest.fn().mockResolvedValue({ id: 'ps-1' }) },
      stockMovement: { create: jest.fn().mockResolvedValue({ id: 'sm-1' }) },
      payment: { create: jest.fn().mockResolvedValue({ id: 'pay-1' }) },
    };

    prisma = {
      paymentMethod: {
        findFirst: jest.fn().mockResolvedValue({
          code: 'cash',
          name: 'Tunai',
          isActive: true,
          showInPos: true,
        }),
      },
      branch: { findUnique: jest.fn().mockResolvedValue({ id: 'branch-1' }) },
      warehouse: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'wh-1',
          isActive: true,
          type: 'GOOD',
          outletId: 'branch-1',
        }),
      },
      stockOpname: { findFirst: jest.fn().mockResolvedValue(null) },
      expedition: {
        findFirst: jest.fn().mockResolvedValue({
          id: 'exp-1',
          code: 'JNE',
          name: 'JNE',
        }),
      },
      product: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: 'prod-1',
            name: 'LCD',
            sku: 'SKU-1',
            costPrice: new Decimal(50000),
            trackSerial: false,
            trackBatch: false,
            productStocks: [
              {
                id: 'ps-1',
                warehouseId: 'wh-1',
                branchId: 'branch-1',
                quantityAvailable: new Decimal(10),
                quantityReserved: new Decimal(0),
              },
            ],
            tierPrices: [],
          },
        ]),
      },
      $transaction: jest.fn(async (cb: any) => {
        inTransaction = true;
        try {
          return await cb(tx);
        } finally {
          inTransaction = false;
        }
      }),
    };

    coaResolver = {
      resolve: jest.fn(async (_tx: any, key: string) => ({ id: `coa-${key}` })),
      resolveSettlementAccount: jest.fn(async (_tx: any, opts: any) => ({
        id: `coa-${opts.paymentMethod}`,
      })),
    };
    journalEntriesService = {
      postAutoEntry: jest.fn(async (client: any) => {
        expect(client).toBe(tx);
        expect(inTransaction).toBe(true);
        return { id: 'je-1' };
      }),
    };

    service = new SalesTransactionsService(
      prisma,
      {} as any,
      {} as any,
      journalEntriesService as any,
      undefined,
      undefined,
      coaResolver as any,
    );
    jest
      .spyOn(service, 'generateTransactionNumber')
      .mockResolvedValue('TRX-20261219-TU-0001');
  });

  afterEach(() => jest.clearAllMocks());

  it('posts balanced gross-revenue/discount/PPN/settlement/COGS journal inside tx', async () => {
    await service.create(baseDto() as any, 'user-1', 'branch-1');

    expect(coaResolver.resolveSettlementAccount).toHaveBeenCalledWith(tx, {
      branchId: 'branch-1',
      line: 'SPP',
      paymentMethod: 'cash',
    });
    expect(journalEntriesService.postAutoEntry).toHaveBeenCalledTimes(1);
    const input = journalEntriesService.postAutoEntry.mock.calls[0][1];
    expect(input).toEqual(
      expect.objectContaining({
        entryDate: transactionDate,
        referenceType: 'sales_transaction',
        referenceId: 'trx-1',
        createdBy: 'user-1',
      }),
    );
    expect(input.lines).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          accountId: 'coa-cash',
          debitAmount: 209000,
          creditAmount: 0,
          branchId: 'branch-1',
        }),
        expect.objectContaining({
          accountId: 'coa-SALES_DISCOUNT',
          debitAmount: 10000,
          creditAmount: 0,
        }),
        expect.objectContaining({
          accountId: 'coa-SALES_REVENUE_SPP',
          debitAmount: 0,
          creditAmount: 200000,
        }),
        expect.objectContaining({
          accountId: 'coa-PPN_OUT',
          debitAmount: 0,
          creditAmount: 19000,
        }),
        expect.objectContaining({
          accountId: 'coa-COGS',
          debitAmount: 100000,
          creditAmount: 0,
        }),
        expect.objectContaining({
          accountId: 'coa-INVENTORY',
          debitAmount: 0,
          creditAmount: 100000,
        }),
      ]),
    );
    // Balanced: total debit == total credit
    const totalDebit = input.lines.reduce((s: number, l: any) => s + l.debitAmount, 0);
    const totalCredit = input.lines.reduce((s: number, l: any) => s + l.creditAmount, 0);
    expect(totalDebit).toBe(totalCredit);
    expect(coaResolver.resolve).not.toHaveBeenCalledWith(
      tx,
      'SALES_SHIPPING',
      expect.anything(),
    );
  });

  it('adds non-taxable shipping to total and credits SALES_SHIPPING when shippingCost > 0', async () => {
    await service.create(
      {
        ...baseDto(),
        shippingCost: 15000,
        isShipped: true,
        shippingBearer: 'BUYER',
        expeditionId: 'exp-1',
        trackingNumber: 'RESI-1',
        shippingAddress: 'Jl. Kirim',
        payment: { method: 'cash', amount: 224000 },
      } as any,
      'user-1',
      'branch-1',
    );

    expect(prisma.expedition.findFirst).toHaveBeenCalledWith({
      where: { id: 'exp-1', isActive: true, deletedAt: null },
    });
    expect(coaResolver.resolve).toHaveBeenCalledWith(tx, 'SALES_SHIPPING', {
      branchId: 'branch-1',
    });
    expect(journalEntriesService.postAutoEntry).toHaveBeenCalledTimes(1);
    const input = journalEntriesService.postAutoEntry.mock.calls[0][1];
    expect(input.lines).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          accountId: 'coa-cash',
          debitAmount: 224000,
          creditAmount: 0,
        }),
        expect.objectContaining({
          accountId: 'coa-SALES_SHIPPING',
          debitAmount: 0,
          creditAmount: 15000,
        }),
      ]),
    );
    const totalDebit = input.lines.reduce((s: number, l: any) => s + l.debitAmount, 0);
    const totalCredit = input.lines.reduce((s: number, l: any) => s + l.creditAmount, 0);
    expect(totalDebit).toBe(totalCredit);
  });

  it('succeeds with shippingBearer NONE and shippingCost 0 without resolving SALES_SHIPPING', async () => {
    await service.create(
      {
        ...baseDto(),
        shippingCost: 0,
        isShipped: true,
        shippingBearer: 'NONE',
        expeditionId: 'exp-1',
        trackingNumber: 'RESI-1',
        shippingAddress: 'Jl. Kirim',
        payment: { method: 'cash', amount: 209000 },
      } as any,
      'user-1',
      'branch-1',
    );

    expect(coaResolver.resolve).not.toHaveBeenCalledWith(
      tx,
      'SALES_SHIPPING',
      expect.anything(),
    );
    expect(journalEntriesService.postAutoEntry).toHaveBeenCalledTimes(1);
  });

  it('respects skipJournal and does not resolve/post CoA', async () => {
    await service.create(baseDto() as any, 'user-1', 'branch-1', [], {
      skipJournal: true,
    });

    expect(journalEntriesService.postAutoEntry).not.toHaveBeenCalled();
    expect(coaResolver.resolveSettlementAccount).not.toHaveBeenCalled();
  });

  it('preserves Excel import explicit paymentAccountId override', async () => {
    await service.create(baseDto() as any, 'user-1', 'branch-1', [], {
      paymentAccountId: 'coa-import',
    });

    expect(coaResolver.resolveSettlementAccount).toHaveBeenCalledWith(tx, {
      branchId: 'branch-1',
      line: 'SPP',
      paymentMethod: 'cash',
      explicitCoaId: 'coa-import',
    });
    const input = journalEntriesService.postAutoEntry.mock.calls[0][1];
    expect(input.lines[0]).toEqual(
      expect.objectContaining({
        accountId: 'coa-cash',
        debitAmount: 209000,
      }),
    );
  });

  describe('void reversal', () => {
    beforeEach(() => {
      prisma.salesTransaction = {
        findUnique: jest.fn().mockResolvedValue({
          id: 'trx-1',
          transactionNumber: 'TRX-1',
          branchId: 'branch-1',
          warehouseId: null,
          status: 'completed',
          paymentStatus: 'pending',
          customerId: null,
          createdAt: new Date(),
          items: [],
          customer: null,
          payments: [],
        }),
        update: jest.fn().mockResolvedValue({ id: 'trx-1' }),
      };
      prisma.user = {
        findUnique: jest.fn().mockResolvedValue({ userBranches: [] }),
      };
      tx.journalEntry = {
        findFirst: jest.fn().mockResolvedValue({
          id: 'je-orig',
          entryNumber: 'JE-20261219-000001',
          status: 'posted',
          lines: [
            {
              accountId: 'coa-cash',
              debitAmount: new Decimal(209000),
              creditAmount: new Decimal(0),
              lineDescription: 'Settlement',
              branchId: 'branch-1',
              departmentId: null,
            },
            {
              accountId: 'coa-SALES_REVENUE_SPP',
              debitAmount: new Decimal(0),
              creditAmount: new Decimal(209000),
              lineDescription: 'Revenue',
              branchId: 'branch-1',
              departmentId: null,
            },
          ],
        }),
        create: jest.fn().mockResolvedValue({ id: 'je-rev' }),
        update: jest.fn().mockResolvedValue({ id: 'je-orig', status: 'reversed' }),
      };
    });

    it('posts reversal inside tx for the original sales journal', async () => {
      await service.void('trx-1', { reason: 'salah input' } as any, 'user-1');

      expect(tx.journalEntry.findFirst).toHaveBeenCalledWith({
        where: { referenceType: 'sales_transaction', referenceId: 'trx-1' },
        include: { lines: true },
      });
      const reversal = tx.journalEntry.create.mock.calls[0][0].data;
      expect(reversal).toEqual(
        expect.objectContaining({
          originalEntryId: 'je-orig',
          status: 'posted',
          entryType: 'manual',
          postedBy: 'user-1',
          reversalReason: 'salah input',
          description: expect.stringContaining('Reversal of JE-20261219-000001'),
        }),
      );
      expect(reversal.lines.create).toEqual([
        expect.objectContaining({
          accountId: 'coa-cash',
          debitAmount: new Decimal(0),
          creditAmount: new Decimal(209000),
        }),
        expect.objectContaining({
          accountId: 'coa-SALES_REVENUE_SPP',
          debitAmount: new Decimal(209000),
          creditAmount: new Decimal(0),
        }),
      ]);
      expect(tx.journalEntry.update).toHaveBeenCalledWith({
        where: { id: 'je-orig' },
        data: expect.objectContaining({
          status: 'reversed',
          reversedBy: 'user-1',
          reversalReason: 'salah input',
        }),
      });
    });

    it('skips reversal when no original journal is present', async () => {
      tx.journalEntry.findFirst.mockResolvedValue(null);

      await service.void('trx-1', { reason: 'salah input' } as any, 'user-1');

      expect(tx.journalEntry.create).not.toHaveBeenCalled();
      expect(tx.journalEntry.update).not.toHaveBeenCalled();
    });
  });
});
