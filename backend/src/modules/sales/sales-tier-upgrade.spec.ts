import { Logger } from '@nestjs/common';
import { Decimal } from '@prisma/client/runtime/library';
import { SalesTransactionsService } from './sales-transactions.service';

describe('SalesTransactionsService — post-commit tier upgrade', () => {
  let prisma: any;
  let tx: any;
  let customersService: Record<string, jest.Mock>;
  let service: SalesTransactionsService;
  let inTransaction: boolean;
  let committedResult: any;

  const baseDto = () => ({
    transactionType: 'pos',
    branchId: 'branch-1',
    warehouseId: 'wh-1',
    customerId: 'cust-1',
    items: [{ productId: 'prod-1', quantity: 1, unitPrice: 100000 }],
    taxPercentage: 0,
    payment: { method: 'cash', amount: 100000 },
  });

  beforeEach(() => {
    inTransaction = false;
    committedResult = {
      id: 'trx-1',
      transactionNumber: 'TRX-20261226-TU-0001',
      transactionType: 'pos',
      customerId: 'cust-1',
      status: 'completed',
      paymentStatus: 'paid',
      isTransferOutlet: false,
    };

    tx = {
      salesTransaction: {
        create: jest.fn().mockResolvedValue({
          id: 'trx-1',
          transactionNumber: 'TRX-20261226-TU-0001',
          transactionDate: new Date('2026-12-26T00:00:00.000Z'),
          createdAt: new Date('2026-12-26T00:00:00.000Z'),
          invoiceDate: null,
          branchId: 'branch-1',
        }),
        update: jest.fn().mockImplementation(async () => committedResult),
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
        findFirst: jest.fn().mockImplementation(async ({ where }: any) => ({
          code: where.code,
          name: where.code,
          isActive: true,
          showInPos: true,
        })),
      },
      customer: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'cust-1',
          isBlacklisted: false,
          tierId: null,
        }),
      },
      branch: { findUnique: jest.fn().mockResolvedValue({ id: 'branch-1', isActive: true }) },
      warehouse: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'wh-1',
          isActive: true,
          type: 'GOOD',
          outletId: 'branch-1',
        }),
      },
      stockOpname: { findFirst: jest.fn().mockResolvedValue(null) },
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

    customersService = {
      checkCreditLimit: jest.fn().mockResolvedValue(true),
      updateCreditUsed: jest.fn().mockResolvedValue(undefined),
      checkAndUpgradeTier: jest.fn().mockResolvedValue(undefined),
    };

    service = new SalesTransactionsService(
      prisma,
      customersService as any,
      {} as any,
    );
    jest
      .spyOn(service, 'generateTransactionNumber')
      .mockResolvedValue('TRX-20261226-TU-0001');
  });

  afterEach(() => jest.restoreAllMocks());

  it('triggers checkAndUpgradeTier after commit for a paid completed non-service sale', async () => {
    customersService.checkAndUpgradeTier.mockImplementation(async () => {
      expect(inTransaction).toBe(false);
    });

    const result = await service.create(baseDto() as any, 'user-1', 'branch-1');

    expect(result).toBe(committedResult);
    expect(customersService.checkAndUpgradeTier).toHaveBeenCalledTimes(1);
    expect(customersService.checkAndUpgradeTier).toHaveBeenCalledWith('cust-1');
  });

  it('does not trigger checkAndUpgradeTier for a credit/unpaid sale (keeps credit update inside tx)', async () => {
    committedResult = {
      ...committedResult,
      paymentStatus: 'pending',
    };

    await service.create(
      { ...baseDto(), payment: { method: 'credit', amount: 100000 } } as any,
      'user-1',
      'branch-1',
    );

    expect(customersService.updateCreditUsed).toHaveBeenCalledWith('cust-1', 100000);
    expect(customersService.checkAndUpgradeTier).not.toHaveBeenCalled();
  });

  it('does not trigger checkAndUpgradeTier for a service transaction', async () => {
    committedResult = {
      ...committedResult,
      transactionType: 'service',
    };

    await service.create(
      { ...baseDto(), transactionType: 'service' } as any,
      'user-1',
      'branch-1',
    );

    expect(customersService.checkAndUpgradeTier).not.toHaveBeenCalled();
  });

  it('swallows checkAndUpgradeTier errors and still resolves create()', async () => {
    const warnSpy = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    customersService.checkAndUpgradeTier.mockRejectedValue(new Error('tier failure'));

    const result = await service.create(baseDto() as any, 'user-1', 'branch-1');

    expect(result).toBe(committedResult);
    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('tier failure'));
  });
});
