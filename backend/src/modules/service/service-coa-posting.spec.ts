import { Decimal } from '@prisma/client/runtime/library';
import { ServiceOrdersService } from './service-orders.service';
import { ServiceReturnsService } from './service-returns.service';

describe('Service CoA journal posting', () => {
  const accounts: Record<string, { id: string; code: string }> = {
    CASH_SRV: { id: 'acc-cash-srv', code: '1101-005' },
    BANK_SRV: { id: 'acc-bank-srv', code: '1102-005' },
    DEPOSIT_SRV: { id: 'acc-deposit-srv', code: '2100-003' },
    AR: { id: 'acc-ar', code: '1103-001' },
    SALES_DISCOUNT: { id: 'acc-discount', code: '4100-005' },
    SERVICE_REVENUE: { id: 'acc-service-revenue', code: '4100-003' },
    SERVICE_PARTS_REVENUE: { id: 'acc-service-parts-revenue', code: '4100-006' },
    PPN_OUT: { id: 'acc-ppn-out', code: '2100-004' },
    COGS: { id: 'acc-cogs', code: '5100-001' },
    INVENTORY: { id: 'acc-inventory', code: '1104-001' },
    SERVICE_RETURN: { id: 'acc-service-return', code: '4100-004' },
  };

  let journal: { postAutoEntry: jest.Mock };
  let coa: {
    resolveSettlementAccount: jest.Mock;
    resolve: jest.Mock;
  };

  beforeEach(() => {
    journal = {
      postAutoEntry: jest.fn(async (_tx: any, input: any) => ({
        id: 'je-1',
        ...input,
      })),
    };
    coa = {
      resolveSettlementAccount: jest.fn(async (_tx: any, opts: any) =>
        opts.paymentMethod === 'cash' ? accounts.CASH_SRV : accounts.BANK_SRV,
      ),
      resolve: jest.fn(async (_tx: any, key: string) => accounts[key]),
    };
  });

  const makeOrder = (over: Record<string, any> = {}) => ({
    id: 'so-1',
    serviceNumber: 'SRV-1',
    status: 'done',
    branchId: 'br-1',
    customerId: 'cust-1',
    invoiceNumber: 'INV-1',
    paymentStatus: 'pending',
    paymentMethod: null,
    paidAt: null,
    internalNotes: null,
    totalPrice: new Decimal(150000),
    partsCost: new Decimal(50000),
    laborCost: new Decimal(100000),
    taxAmount: new Decimal(0),
    discountAmount: new Decimal(0),
    downPayment: new Decimal(0),
    partsUsed: [
      {
        productId: 'prod-1',
        quantity: new Decimal(2),
        unitCost: new Decimal(30000),
        totalCost: new Decimal(60000),
        unitPrice: new Decimal(25000),
        totalPrice: new Decimal(50000),
      },
    ],
    ...over,
  });

  const setupOrders = (order: any, term?: any) => {
    const tx = {
      serviceOrder: {
        update: jest.fn(async ({ data }: any) => ({ ...order, ...data })),
      },
      serviceStatusHistory: { create: jest.fn() },
    };
    const prisma = {
      serviceOrder: {
        findUnique: jest.fn(async () => order),
        update: jest.fn(),
      },
      paymentMethod: {
        findFirst: jest.fn(async ({ where }: any) => ({
          code: where.code,
          name: where.code,
          isActive: true,
          showInPos: true,
          showInSr: true,
          showInService: true,
        })),
      },
      $transaction: jest.fn(async (fn: any) => fn(tx)),
    };
    const mandatory = {
      assertTermChoice: jest.fn(async () => term ?? null),
    };
    const service = new ServiceOrdersService(
      prisma as any,
      journal as any,
      undefined,
      undefined,
      mandatory as any,
      coa as any,
    );
    return { service, tx, prisma };
  };

  const lineFor = (input: any, accountId: string, side: 'debit' | 'credit') =>
    input.lines.find(
      (l: any) =>
        l.accountId === accountId &&
        (side === 'debit' ? l.debitAmount > 0 : l.creditAmount > 0),
    );

  describe('ServiceOrdersService.processPayment', () => {
    it('posts service_dp for a partial payment / DP before full settlement', async () => {
      const order = makeOrder();
      const { service } = setupOrders(order);

      await service.processPayment(
        'so-1',
        { paymentMethod: 'cash', amount: 50000 } as any,
        'user-1',
      );

      expect(journal.postAutoEntry).toHaveBeenCalledTimes(1);
      const input = journal.postAutoEntry.mock.calls[0][1];
      expect(input.referenceType).toBe('service_dp');
      expect(input.referenceId).toBe('so-1:dp:50000');
      expect(input.entryDate).toBeInstanceOf(Date);
      expect(lineFor(input, accounts.CASH_SRV.id, 'debit')?.debitAmount).toBe(50000);
      expect(lineFor(input, accounts.DEPOSIT_SRV.id, 'credit')?.creditAmount).toBe(50000);
      expect(input.lines.every((l: any) => l.branchId === 'br-1')).toBe(true);
    });

    it('posts full cash settlement with service/parts revenue and COGS', async () => {
      const order = makeOrder();
      const { service } = setupOrders(order);

      await service.processPayment(
        'so-1',
        { paymentMethod: 'cash', amount: 150000 } as any,
        'user-1',
      );

      const input = journal.postAutoEntry.mock.calls[0][1];
      expect(input.referenceType).toBe('service_settlement');
      expect(input.referenceId).toBe('so-1');
      expect(input.entryDate).toBeInstanceOf(Date);
      expect(lineFor(input, accounts.CASH_SRV.id, 'debit')?.debitAmount).toBe(150000);
      expect(lineFor(input, accounts.SERVICE_REVENUE.id, 'credit')?.creditAmount).toBe(100000);
      expect(lineFor(input, accounts.SERVICE_PARTS_REVENUE.id, 'credit')?.creditAmount).toBe(50000);
      expect(lineFor(input, accounts.COGS.id, 'debit')?.debitAmount).toBe(60000);
      expect(lineFor(input, accounts.INVENTORY.id, 'credit')?.creditAmount).toBe(60000);
      expect(input.lines.every((l: any) => l.branchId === 'br-1')).toBe(true);
    });

    it('posts transfer settlement using the bank settlement account and consumes prior DP', async () => {
      const order = makeOrder({ downPayment: new Decimal(50000) });
      const { service } = setupOrders(order);

      await service.processPayment(
        'so-1',
        { paymentMethod: 'transfer', amount: 100000 } as any,
        'user-1',
      );

      const input = journal.postAutoEntry.mock.calls[0][1];
      expect(input.referenceType).toBe('service_settlement');
      expect(lineFor(input, accounts.BANK_SRV.id, 'debit')?.debitAmount).toBe(100000);
      expect(lineFor(input, accounts.DEPOSIT_SRV.id, 'debit')?.debitAmount).toBe(50000);
      expect(lineFor(input, accounts.SERVICE_REVENUE.id, 'credit')?.creditAmount).toBe(100000);
      expect(lineFor(input, accounts.SERVICE_PARTS_REVENUE.id, 'credit')?.creditAmount).toBe(50000);
    });

    it('posts AR settlement for a non-Tunai term invoice', async () => {
      const order = makeOrder();
      const { service } = setupOrders(order, {
        id: 'term-30',
        days: 30,
        isSystem: false,
      });

      await service.processPayment(
        'so-1',
        { paymentMethod: 'credit', amount: 0, paymentTermId: 'term-30' } as any,
        'user-1',
      );

      const input = journal.postAutoEntry.mock.calls[0][1];
      expect(input.referenceType).toBe('service_settlement');
      expect(input.referenceId).toBe('so-1');
      expect(lineFor(input, accounts.AR.id, 'debit')?.debitAmount).toBe(150000);
      expect(lineFor(input, accounts.CASH_SRV.id, 'debit')).toBeUndefined();
      expect(lineFor(input, accounts.SERVICE_REVENUE.id, 'credit')?.creditAmount).toBe(100000);
      expect(lineFor(input, accounts.SERVICE_PARTS_REVENUE.id, 'credit')?.creditAmount).toBe(50000);
      expect(lineFor(input, accounts.COGS.id, 'debit')?.debitAmount).toBe(60000);
      expect(lineFor(input, accounts.INVENTORY.id, 'credit')?.creditAmount).toBe(60000);
      expect(input.lines.every((l: any) => l.branchId === 'br-1')).toBe(true);
    });
  });

  describe('ServiceReturnsService.resolve', () => {
    const setupReturns = (serviceReturn: any) => {
      const tx = {
        serviceReturn: {
          updateMany: jest.fn(async ({ data }: any) => ({
            count: 1,
            ...data,
          })),
        },
        warehouse: {
          findFirst: jest.fn(async () => ({
            id: 'wh-bad',
            type: 'BAD',
            scope: 'SYSTEM',
            isActive: true,
            deletedAt: null,
          })),
        },
        stockOpname: {
          findFirst: jest.fn(async () => null),
          findMany: jest.fn(async () => []),
        },
        opnameMovement: { createMany: jest.fn() },
        productStock: {
          findUnique: jest.fn(async () => ({
            quantityAvailable: new Decimal(3),
          })),
          upsert: jest.fn(),
        },
        stockMovement: { create: jest.fn() },
        serviceStatusHistory: { create: jest.fn() },
        serviceOrder: { update: jest.fn() },
      };
      const prisma = {
        serviceReturn: {
          findUnique: jest.fn(async () => serviceReturn),
          findMany: jest.fn(async () => []),
        },
        $transaction: jest.fn(async (fn: any) => fn(tx)),
      };
      const service = new ServiceReturnsService(
        prisma as any,
        {} as any,
        coa as any,
        journal as any,
      );
      return { service, tx };
    };

    it('posts service_return refund and restock lines', async () => {
      const serviceReturn = {
        id: 'sr-1',
        returnNumber: 'RET-SRV-1',
        status: 'approved',
        resolutionType: 'refund',
        refundAmount: new Decimal(100000),
        restockParts: true,
        serviceOrder: {
          id: 'so-1',
          branchId: 'br-1',
          paymentMethod: 'cash',
          warehouseId: 'wh-1',
          partsUsed: [
            {
              id: 'part-1',
              productId: 'prod-1',
              purchaseType: 'internal',
              quantity: new Decimal(1),
              unitCost: new Decimal(30000),
              totalCost: new Decimal(30000),
              warehouseId: 'wh-1',
            },
          ],
        },
      };
      const { service, tx } = setupReturns(serviceReturn);

      await service.resolve('sr-1', 'user-1');

      expect(tx.serviceReturn.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'sr-1', status: 'approved' },
          data: expect.objectContaining({ status: 'resolved' }),
        }),
      );
      expect(journal.postAutoEntry).toHaveBeenCalledTimes(1);
      const input = journal.postAutoEntry.mock.calls[0][1];
      expect(input.referenceType).toBe('service_return');
      expect(input.referenceId).toBe('sr-1');
      expect(input.entryDate).toBeInstanceOf(Date);
      expect(lineFor(input, accounts.SERVICE_RETURN.id, 'debit')?.debitAmount).toBe(100000);
      expect(lineFor(input, accounts.CASH_SRV.id, 'credit')?.creditAmount).toBe(100000);
      expect(lineFor(input, accounts.INVENTORY.id, 'debit')?.debitAmount).toBe(30000);
      expect(lineFor(input, accounts.COGS.id, 'credit')?.creditAmount).toBe(30000);
      expect(input.lines.every((l: any) => l.branchId === 'br-1')).toBe(true);
      expect(tx.warehouse.findFirst).toHaveBeenCalledWith({
        where: {
          type: 'BAD',
          scope: 'SYSTEM',
          isActive: true,
          deletedAt: null,
        },
      });
      expect(tx.productStock.upsert).toHaveBeenCalledWith(
        expect.objectContaining({
          create: expect.objectContaining({
            productId: 'prod-1',
            warehouseId: 'wh-bad',
            branchId: null,
          }),
        }),
      );
      expect(tx.stockMovement.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            warehouseId: 'wh-bad',
            branchId: null,
            movementType: 'IN',
            referenceType: 'SERVICE_RETURN',
          }),
        }),
      );
    });

    it('refunds to AR for a credit-term order', async () => {
      const serviceReturn = {
        id: 'sr-2',
        returnNumber: 'RET-SRV-2',
        status: 'approved',
        resolutionType: 'discount',
        refundAmount: new Decimal(40000),
        restockParts: false,
        serviceOrder: {
          id: 'so-2',
          branchId: 'br-1',
          paymentMethod: 'credit',
          partsUsed: [],
        },
      };
      const { service } = setupReturns(serviceReturn);

      await service.resolve('sr-2', 'user-1');

      const input = journal.postAutoEntry.mock.calls[0][1];
      expect(lineFor(input, accounts.SERVICE_RETURN.id, 'debit')?.debitAmount).toBe(40000);
      expect(lineFor(input, accounts.AR.id, 'credit')?.creditAmount).toBe(40000);
    });
  });
});
