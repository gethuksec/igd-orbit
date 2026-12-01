import { Test, TestingModule } from '@nestjs/testing';
import { Decimal } from '@prisma/client/runtime/library';
import { PrismaService } from '../../../shared/services/prisma.service';
import { PurchaseReturnsService } from './purchase-returns.service';

/**
 * Purchase-return rack flow (IGDERP-326 R2):
 * returned units leave the good racks (FIFO) and park in -B bad racks.
 */
describe('PurchaseReturnsService — rack flow (IGDERP-326 R2)', () => {
  let service: PurchaseReturnsService;
  let prisma: any;
  let tx: any;

  const goodWarehouse = { id: 'wh-good', type: 'GOOD', scope: 'SYSTEM' };
  const badWarehouse = { id: 'wh-bad', type: 'BAD', scope: 'SYSTEM' };

  function buildTx() {
    const racks: any[] = [
      {
        id: 'r1',
        code: 'ACCA00001',
        warehouseId: 'wh-good',
        prefix: 'ACCA',
        seq: 1,
        capacity: 30,
        quantity: new Decimal(30),
      },
    ];
    const stocks: Record<string, any> = {
      'r1:prod-1': { id: 's1', rackId: 'r1', productId: 'prod-1', quantity: new Decimal(30) },
    };
    return {
      racks,
      purchaseReturn: {
        create: jest.fn().mockResolvedValue({ id: 'ret-1' }),
        findUnique: jest.fn().mockResolvedValue({ id: 'ret-1', items: [] }),
      },
      productStock: {
        findUnique: jest.fn().mockResolvedValue({ quantityAvailable: new Decimal(10) }),
        create: jest.fn(),
        update: jest.fn(),
      },
      stockMovement: { create: jest.fn() },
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
        findUnique: jest.fn().mockImplementation(async ({ where }: any) => {
          const key = `${where.rackId_productId.rackId}:${where.rackId_productId.productId}`;
          return stocks[key] ?? null;
        }),
        create: jest.fn().mockImplementation(async ({ data }: any) => {
          const row = { id: `rs-${data.rackId}`, ...data };
          stocks[`${data.rackId}:${data.productId}`] = row;
          return row;
        }),
        update: jest.fn().mockImplementation(async ({ where, data }: any) => {
          const row = Object.values(stocks).find((s: any) => s.id === where.id) as any;
          row.quantity = data.quantity;
          return row;
        }),
        delete: jest.fn().mockImplementation(async ({ where }: any) => {
          const key = Object.keys(stocks).find((k) => stocks[k].id === where.id)!;
          delete stocks[key];
          return { id: where.id };
        }),
      },
      category: {
        findUnique: jest.fn().mockResolvedValue({ rackPrefix: 'ACC', name: 'Accessories' }),
      },
      productGrade: {
        findUnique: jest.fn().mockResolvedValue({ name: 'A', code: 'A' }),
      },
    };
  }

  beforeEach(async () => {
    tx = buildTx();
    prisma = {
      purchaseOrder: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'po-1',
          status: 'received',
          supplierId: 'sup-1',
          invoiceNumber: 'INV-001',
          items: [
            {
              id: 'poi-1',
              productId: 'prod-1',
              quantityOrdered: new Decimal(10),
              quantityReceived: new Decimal(10),
              unitPrice: new Decimal(50000),
              product: { name: 'Charger' },
            },
          ],
        }),
      },
      purchaseReturn: { findFirst: jest.fn().mockResolvedValue(null) },
      purchaseReturnItem: { findMany: jest.fn().mockResolvedValue([]) },
      warehouse: {
        findFirst: jest.fn().mockImplementation(async ({ where }: any) =>
          where.type === 'BAD' ? badWarehouse : goodWarehouse,
        ),
      },
      stockOpname: { findFirst: jest.fn().mockResolvedValue(null) },
      product: {
        findMany: jest.fn().mockResolvedValue([
          { id: 'prod-1', name: 'Charger', categoryId: 'cat-acc', grade: 'A', gradeId: null },
        ]),
      },
      $transaction: jest.fn(async (cb: any) => cb(tx)),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [PurchaseReturnsService, { provide: PrismaService, useValue: prisma }],
    }).compile();

    service = module.get(PurchaseReturnsService);
  });

  it('issues good racks FIFO and parks in -B bad racks', async () => {
    await service.create(
      {
        purchase_order_id: 'po-1',
        reason: 'Barang rusak',
        items: [{ product_id: 'prod-1', quantity: 6, reason: 'rusak' }],
      } as any,
      'user-1',
    );

    // Good side: oldest rack decremented 30 → 24.
    const good = tx.racks.find((r: any) => r.code === 'ACCA00001');
    expect(Number(good.quantity)).toBe(24);
    // Bad side: new -B rack created with the parked 6.
    const bad = tx.racks.filter((r: any) => r.code.endsWith('-B'));
    expect(bad.map((r: any) => r.code)).toEqual(['ACCA00001-B']);
    expect(Number(bad[0].quantity)).toBe(6);
    expect(bad[0].warehouseId).toBe('wh-bad');
  });
});
