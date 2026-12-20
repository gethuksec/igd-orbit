import { Test, TestingModule } from '@nestjs/testing';
import { Decimal } from '@prisma/client/runtime/library';
import { PrismaService } from '../../shared/services/prisma.service';
import { CoaResolverService } from '../finance/services/coa-resolver.service';
import { JournalEntriesService } from '../finance/services/journal-entries.service';
import { SalesReturnsService, CENTRAL_BAD_WAREHOUSE_ID } from './sales-returns.service';

/**
 * Sales-return rack flow (IGDERP-326 R2):
 * returned goods land in -B bad racks (same numbering as good side).
 */
describe('SalesReturnsService — rack flow (IGDERP-326 R2)', () => {
  let service: SalesReturnsService;
  let prisma: any;
  let tx: any;

  const superadminUser = {
    id: 'user-sa',
    userBranches: [{ role: { code: 'SUPERADMIN' } }],
  };

  const completedTransaction = {
    id: 'trx-1',
    transactionNumber: 'TRX-20261201-000001',
    status: 'completed',
    branchId: 'branch-1',
    customerId: 'cust-1',
    total: new Decimal(500000),
    paymentStatus: 'paid',
    items: [
      {
        productId: 'prod-1',
        quantity: new Decimal(2),
        batchNumber: null,
        serialNumber: null,
      },
    ],
    customer: { id: 'cust-1', name: 'Budi Santoso' },
    payments: [{ id: 'pay-1', status: 'completed' }],
  };

  const badWarehouse = {
    id: CENTRAL_BAD_WAREHOUSE_ID,
    code: 'CENTRAL-BAD',
    type: 'BAD',
    scope: 'SYSTEM',
  };

  const createdRetur = {
    id: 'retur-1',
    returnNumber: 'RET-20261201-000001',
    transactionId: 'trx-1',
    branchId: 'branch-1',
    customerId: 'cust-1',
    processedBy: 'user-sa',
    reason: 'barang cacat',
    settlementType: 'cash',
    coaId: null,
    refundAmount: new Decimal(500000),
  };

  beforeEach(async () => {
    const racks: any[] = [];
    const stocks: Record<string, any> = {};
    tx = {
      racks,
      salesReturn: {
        create: jest.fn().mockResolvedValue(createdRetur),
        findUniqueOrThrow: jest.fn().mockResolvedValue(createdRetur),
      },
      salesTransaction: { update: jest.fn().mockResolvedValue({ id: 'trx-1' }) },
      payment: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
      warehouse: { findUnique: jest.fn().mockResolvedValue(badWarehouse) },
      stockOpname: { findFirst: jest.fn().mockResolvedValue(null) },
      productStock: {
        findUnique: jest.fn().mockResolvedValue(null),
        upsert: jest.fn().mockResolvedValue({ id: 'ps-bad' }),
      },
      stockMovement: { create: jest.fn().mockResolvedValue({ id: 'sm-1' }) },
      product: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'prod-1',
          categoryId: 'cat-acc',
          grade: 'A',
          gradeId: null,
        }),
      },
      rack: {
        findMany: jest.fn().mockImplementation(async () => [...racks].sort((a, b) => (a.code < b.code ? -1 : 1))),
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
        findUnique: jest.fn().mockResolvedValue({ rackPrefix: 'ACC', name: 'Accessories' }),
      },
      productGrade: {
        findUnique: jest.fn().mockResolvedValue({ name: 'A', code: 'A' }),
      },
    };

    prisma = {
      user: { findUnique: jest.fn().mockResolvedValue(superadminUser) },
      salesTransaction: { findUnique: jest.fn().mockResolvedValue(completedTransaction) },
      $transaction: jest.fn(async (cb: any) => cb(tx)),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        SalesReturnsService,
        { provide: PrismaService, useValue: prisma },
        {
          provide: CoaResolverService,
          useValue: {
            resolve: jest.fn(async (_tx: any, key: string) => ({ id: `coa-${key}` })),
            resolveSettlementAccount: jest.fn(async () => ({ id: 'coa-cash' })),
          },
        },
        {
          provide: JournalEntriesService,
          useValue: { postAutoEntry: jest.fn().mockResolvedValue({ id: 'je-1' }) },
        },
      ],
    }).compile();

    service = module.get(SalesReturnsService);
  });

  it('places returned qty into a new -B bad rack', async () => {
    await service.create(
      { transactionId: 'trx-1', reason: 'barang cacat', settlementType: 'cash' } as any,
      'user-sa',
    );

    expect(tx.racks.map((r: any) => r.code)).toEqual(['ACCA00001-B']);
    expect(Number(tx.racks[0].quantity)).toBe(2);
    expect(tx.racks[0].warehouseId).toBe(CENTRAL_BAD_WAREHOUSE_ID);
  });
});
