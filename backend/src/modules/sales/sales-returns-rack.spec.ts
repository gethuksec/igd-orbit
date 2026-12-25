import { Test, TestingModule } from '@nestjs/testing';
import { Decimal } from '@prisma/client/runtime/library';
import { PrismaService } from '../../shared/services/prisma.service';
import { CoaResolverService } from '../finance/services/coa-resolver.service';
import { JournalEntriesService } from '../finance/services/journal-entries.service';
import { CostingService } from '../costing/costing.service';
import {
  SalesReturnsService,
  CENTRAL_BAD_WAREHOUSE_ID,
} from './sales-returns.service';

/**
 * Sales-return rack flow (IGDERP-326 R2):
 * returned goods land in -B bad racks (same numbering as good side).
 */
describe('SalesReturnsService — rack flow (IGDERP-326 R2)', () => {
  let service: SalesReturnsService;
  let prisma: any;
  let tx: any;
  let costingService: { createLot: jest.Mock };

  const product = {
    id: 'prod-1',
    name: 'Barang Uji',
    sku: 'SKU-1',
    costPrice: new Decimal(300000),
    categoryId: 'cat-acc',
    grade: 'A',
    gradeId: null,
  };

  const completedTransaction = {
    id: 'trx-1',
    transactionNumber: 'TRX-20261201-000001',
    status: 'completed',
    branchId: 'branch-1',
    customerId: 'cust-1',
    subtotal: new Decimal(500000),
    discountAmount: new Decimal(0),
    taxAmount: new Decimal(0),
    total: new Decimal(500000),
    paymentStatus: 'paid',
    items: [
      {
        id: 'ti-1',
        productId: 'prod-1',
        productName: 'Barang Uji',
        productSku: 'SKU-1',
        quantity: new Decimal(2),
        unitPrice: new Decimal(250000),
        discountAmount: new Decimal(0),
        subtotal: new Decimal(500000),
        batchNumber: null,
        serialNumber: null,
        product,
      },
    ],
    customer: { id: 'cust-1', name: 'Budi Santoso' },
    payments: [
      {
        id: 'pay-1',
        paymentMethod: 'cash',
        amount: new Decimal(500000),
        status: 'completed',
      },
    ],
  };

  const badWarehouse = {
    id: CENTRAL_BAD_WAREHOUSE_ID,
    code: 'CENTRAL-BAD',
    type: 'BAD',
    scope: 'SYSTEM',
    outletId: null,
    isActive: true,
    deletedAt: null,
  };

  const createdRetur = {
    id: 'retur-1',
    returnNumber: 'RET-20261201-000001',
    transactionId: 'trx-1',
    branchId: 'branch-1',
    customerId: 'cust-1',
    processedBy: 'user-1',
    mode: 'invoice',
    reason: 'barang cacat',
    settlementType: 'cash',
    coaId: null,
    refundAmount: new Decimal(500000),
    cashReturnAmount: new Decimal(500000),
    creditReturnAmount: new Decimal(0),
  };

  beforeEach(async () => {
    const racks: any[] = [];
    const stocks: Record<string, any> = {};
    tx = {
      racks,
      salesReturn: {
        create: jest.fn().mockResolvedValue(createdRetur),
        findMany: jest.fn().mockResolvedValue([]),
        findUniqueOrThrow: jest.fn().mockResolvedValue({
          ...createdRetur,
          items: [],
        }),
      },
      salesTransaction: {
        findUnique: jest.fn().mockResolvedValue(completedTransaction),
        update: jest.fn().mockResolvedValue({ id: 'trx-1' }),
      },
      payment: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
      customer: { update: jest.fn().mockResolvedValue({ id: 'cust-1' }) },
      customerDeposit: {
        create: jest.fn().mockResolvedValue({ id: 'cd-1' }),
        findMany: jest.fn().mockResolvedValue([]),
      },
      warehouse: {
        findFirst: jest.fn().mockResolvedValue(badWarehouse),
        findUnique: jest.fn().mockResolvedValue(badWarehouse),
      },
      stockOpname: {
        findFirst: jest.fn().mockResolvedValue(null),
        findMany: jest.fn().mockResolvedValue([]),
      },
      opnameMovement: { createMany: jest.fn().mockResolvedValue({ count: 0 }) },
      productStock: {
        findUnique: jest.fn().mockResolvedValue(null),
        upsert: jest.fn().mockResolvedValue({ id: 'ps-bad' }),
      },
      stockMovement: {
        create: jest.fn().mockResolvedValue({ id: 'sm-1' }),
        findFirst: jest
          .fn()
          .mockResolvedValue({ unitCost: new Decimal(300000) }),
      },
      product: { findUnique: jest.fn().mockResolvedValue(product) },
      stockLot: { create: jest.fn().mockResolvedValue({ id: 'lot-1' }) },
      chartOfAccount: {
        findFirst: jest.fn().mockResolvedValue({
          id: 'coa-explicit',
          accountType: 'ASSET',
          isActive: true,
          isHeader: false,
        }),
      },
      aRPayment: { findMany: jest.fn().mockResolvedValue([]) },
      rack: {
        findMany: jest
          .fn()
          .mockImplementation(async () =>
            [...racks].sort((a, b) => (a.code < b.code ? -1 : 1)),
          ),
        create: jest.fn().mockImplementation(async ({ data }: any) => {
          const row = { id: `r-${data.code}`, ...data };
          racks.push(row);
          return row;
        }),
        update: jest.fn().mockImplementation(async ({ where, data }: any) => {
          const row = racks.find((r) => r.id === where.id)!;
          row.quantity = data.quantity;
          return row;
        }),
      },
      rackStock: {
        findUnique: jest.fn().mockResolvedValue(null),
        create: jest.fn().mockImplementation(async ({ data }: any) => {
          const row = { id: `rs-${data.rackId}`, ...data };
          stocks[`${data.rackId}:${data.productId}`] = row;
          return row;
        }),
        update: jest.fn(),
      },
      category: {
        findUnique: jest
          .fn()
          .mockResolvedValue({ rackPrefix: 'ACC', name: 'Accessories' }),
      },
      productGrade: {
        findUnique: jest.fn().mockResolvedValue({ name: 'A', code: 'A' }),
      },
    };

    prisma = {
      salesTransaction: { findUnique: jest.fn().mockResolvedValue(completedTransaction) },
      paymentMethod: { findFirst: jest.fn() },
      $transaction: jest.fn(async (cb: any) => cb(tx)),
    };
    costingService = {
      createLot: jest.fn().mockResolvedValue({ id: 'lot-1' }),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        SalesReturnsService,
        { provide: PrismaService, useValue: prisma },
        {
          provide: CoaResolverService,
          useValue: {
            resolve: jest.fn(async (_tx: any, key: string) => ({
              id: `coa-${key}`,
            })),
            resolveSettlementAccount: jest.fn(async () => ({ id: 'coa-cash' })),
          },
        },
        {
          provide: JournalEntriesService,
          useValue: { postAutoEntry: jest.fn().mockResolvedValue({ id: 'je-1' }) },
        },
        {
          provide: CostingService,
          useValue: costingService,
        },
      ],
    }).compile();

    service = module.get(SalesReturnsService);
  });

  it('places returned qty into a new -B bad rack and creates FIFO lot', async () => {
    await service.create(
      { transactionId: 'trx-1', reason: 'barang cacat', settlementType: 'cash' },
      'user-1',
    );

    expect(tx.racks.map((r: any) => r.code)).toEqual(['ACCA00001-B']);
    expect(Number(tx.racks[0].quantity)).toBe(2);
    expect(tx.racks[0].warehouseId).toBe(CENTRAL_BAD_WAREHOUSE_ID);
    expect(costingService.createLot).toHaveBeenCalledWith(
      tx,
      expect.objectContaining({
        productId: 'prod-1',
        warehouseId: CENTRAL_BAD_WAREHOUSE_ID,
        sourceType: 'SALES_RETURN',
        unitCost: 300000,
        quantity: 2,
      }),
    );
  });
});
