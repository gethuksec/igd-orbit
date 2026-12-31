import { CostingService } from './costing.service';
import { Prisma } from '@prisma/client';

/**
 * IGDERP-385 — FIFO cost layer unit tests. Uses a tiny in-memory fake of the
 * Prisma transaction client so lot arithmetic is verified without a DB.
 */
type Lot = {
  id: string;
  productId: string;
  warehouseId: string;
  sourceType: string;
  sourceId?: string | null;
  sourceNumber?: string | null;
  supplierId?: string | null;
  unitCost: Prisma.Decimal;
  quantityReceived: Prisma.Decimal;
  quantityRemaining: Prisma.Decimal;
  receivedAt: Date;
  lastMovedAt?: Date | null;
  createdAt: Date;
  updatedAt: Date;
};

function makeTx(seed: Lot[] = []) {
  const lots = seed.map((l) => ({ ...l }));
  const consumptions: any[] = [];
  const tx: any = {
    stockLot: {
      findMany: jest.fn(async ({ where }: any) =>
        lots
          .filter(
            (l) =>
              (!where?.productId || l.productId === where.productId) &&
              (!where?.warehouseId || l.warehouseId === where.warehouseId) &&
              (!where?.quantityRemaining?.gt || l.quantityRemaining.gt(0)),
          )
          .sort(
            (a, b) =>
              a.receivedAt.getTime() - b.receivedAt.getTime() ||
              a.createdAt.getTime() - b.createdAt.getTime(),
          ),
      ),
      update: jest.fn(async ({ where, data }: any) => {
        const lot = lots.find((l) => l.id === where.id)!;
        if (data.quantityRemaining?.decrement !== undefined) {
          lot.quantityRemaining = lot.quantityRemaining.sub(data.quantityRemaining.decrement);
        }
        if (data.lastMovedAt) lot.lastMovedAt = data.lastMovedAt;
        return lot;
      }),
      create: jest.fn(async ({ data }: any) => {
        const row: Lot = {
          id: `lot-${lots.length + 1}`,
          productId: data.productId,
          warehouseId: data.warehouseId,
          sourceType: data.sourceType,
          sourceId: data.sourceId ?? null,
          sourceNumber: data.sourceNumber ?? null,
          supplierId: data.supplierId ?? null,
          unitCost: new Prisma.Decimal(data.unitCost),
          quantityReceived: new Prisma.Decimal(data.quantityReceived),
          quantityRemaining: new Prisma.Decimal(data.quantityRemaining),
          receivedAt: data.receivedAt,
          lastMovedAt: null,
          createdAt: new Date(),
          updatedAt: new Date(),
        };
        lots.push(row);
        return row;
      }),
    },
    stockLotConsumption: {
      create: jest.fn(async ({ data }: any) => {
        consumptions.push(data);
        return data;
      }),
    },
  };
  return { tx, lots, consumptions };
}

const lot = (id: string, cost: number, qty: number, daysAgo: number, warehouseId = 'wh-1'): Lot => ({
  id,
  productId: 'p-1',
  warehouseId,
  sourceType: 'GR',
  sourceId: null,
  sourceNumber: `GR-${id}`,
  supplierId: null,
  unitCost: new Prisma.Decimal(cost),
  quantityReceived: new Prisma.Decimal(qty),
  quantityRemaining: new Prisma.Decimal(qty),
  receivedAt: new Date(Date.now() - daysAgo * 86400000),
  lastMovedAt: null,
  createdAt: new Date(Date.now() - daysAgo * 86400000),
  updatedAt: new Date(),
});

describe('CostingService — FIFO layers (IGDERP-385)', () => {
  const service = new CostingService();

  it('consumes the oldest lot first and books the weighted unit cost', async () => {
    const { tx, lots, consumptions } = makeTx([lot('a', 450, 10, 10), lot('b', 470, 5, 3)]);
    const res = await service.consumeFifo(tx, {
      productId: 'p-1',
      warehouseId: 'wh-1',
      quantity: 12,
      referenceType: 'SALE',
      referenceId: 'trx-1',
    });
    // 10*450 + 2*470 = 5440 / 12 = 453.33
    expect(Number(res.unitCost)).toBeCloseTo(453.33, 2);
    expect(res.shortfall.toNumber()).toBe(0);
    expect(res.portions).toHaveLength(2);
    expect(res.portions[0].quantity.toNumber()).toBe(10);
    expect(res.portions[1].quantity.toNumber()).toBe(2);
    expect(lots.find((l) => l.id === 'a')!.quantityRemaining.toNumber()).toBe(0);
    expect(lots.find((l) => l.id === 'b')!.quantityRemaining.toNumber()).toBe(3);
    expect(consumptions).toHaveLength(2);
  });

  it('falls back to Harga Modal for stock with no lot backing', async () => {
    const { tx } = makeTx([]);
    const res = await service.consumeFifo(tx, {
      productId: 'p-1',
      warehouseId: 'wh-1',
      quantity: 3,
      referenceType: 'SALE',
      fallbackUnitCost: 120000,
    });
    expect(Number(res.unitCost)).toBe(120000);
    expect(res.fromFallback).toBe(true);
    expect(res.shortfall.toNumber()).toBe(3);
    expect(res.portions).toHaveLength(0);
  });

  it('mixes lot cost and fallback for partially backed stock', async () => {
    const { tx } = makeTx([lot('a', 100, 2, 5)]);
    const res = await service.consumeFifo(tx, {
      productId: 'p-1',
      warehouseId: 'wh-1',
      quantity: 4,
      referenceType: 'STOCK_OUT',
      fallbackUnitCost: 50,
    });
    // 2*100 + 2*50 = 300 / 4 = 75
    expect(Number(res.unitCost)).toBe(75);
    expect(res.shortfall.toNumber()).toBe(2);
  });

  it('carries cost layers across a transfer (source FIFO → destination lots)', async () => {
    const { tx, lots } = makeTx([lot('a', 450, 3, 5), lot('b', 470, 2, 1)]);
    const res = await service.transferLots(tx, {
      productId: 'p-1',
      fromWarehouseId: 'wh-1',
      toWarehouseId: 'wh-2',
      quantity: 4,
      referenceType: 'TRANSFER',
      referenceId: 'trf-1',
    });
    expect(res.portions.map((p) => Number(p.unitCost))).toEqual([450, 470]);
    const dest = lots.filter((l) => l.warehouseId === 'wh-2');
    expect(dest).toHaveLength(2);
    expect(dest.reduce((s, l) => s + l.quantityRemaining.toNumber(), 0)).toBe(4);
    expect(dest.map((l) => Number(l.unitCost))).toEqual([450, 470]);
  });

  it('creates a lot for an opname surplus and consumes FIFO for a shrink', async () => {
    const { tx, lots } = makeTx([lot('a', 450, 5, 3)]);
    await service.adjustLots(tx, {
      productId: 'p-1',
      warehouseId: 'wh-1',
      quantityChange: 2,
      referenceType: 'OPNAME',
      referenceId: 'so-1',
      unitCost: 500,
    });
    const created = lots.find((l) => l.sourceType === 'OPNAME')!;
    expect(created.quantityRemaining.toNumber()).toBe(2);
    expect(Number(created.unitCost)).toBe(500);

    await service.adjustLots(tx, {
      productId: 'p-1',
      warehouseId: 'wh-1',
      quantityChange: -4,
      referenceType: 'OPNAME',
      referenceId: 'so-1',
      fallbackUnitCost: 0,
    });
    expect(lots.find((l) => l.id === 'a')!.quantityRemaining.toNumber()).toBe(1);
  });
});

describe('CostingService — getCostOrigin soft delete', () => {
  const service = new CostingService();

  it('returns null for a soft-deleted product without querying lots', async () => {
    const prisma: any = {
      product: { findFirst: jest.fn().mockResolvedValue(null) },
      stockLot: { findMany: jest.fn() },
    };

    await expect(service.getCostOrigin(prisma, 'prod-deleted')).resolves.toBeNull();
    expect(prisma.product.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 'prod-deleted', deletedAt: null } }),
    );
    expect(prisma.stockLot.findMany).not.toHaveBeenCalled();
  });
});
