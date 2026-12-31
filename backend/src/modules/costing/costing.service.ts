import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';

export type LotSourceType =
  | 'GR'
  | 'STOCK_IN'
  | 'TRANSFER'
  | 'OPNAME'
  | 'PURCHASE_RETURN'
  | 'SALES_RETURN'
  | 'SERVICE_RETURN';

export type ConsumptionRefType =
  | 'SALE'
  | 'STOCK_OUT'
  | 'TRANSFER'
  | 'OPNAME'
  | 'PURCHASE_RETURN';

export interface CreateLotArgs {
  productId: string;
  warehouseId: string;
  sourceType: LotSourceType;
  sourceId?: string | null;
  sourceNumber?: string | null;
  supplierId?: string | null;
  unitCost: Prisma.Decimal | number;
  quantity: Prisma.Decimal | number;
  receivedAt?: Date;
}

export interface FifoConsumeArgs {
  productId: string;
  warehouseId: string;
  quantity: Prisma.Decimal | number;
  referenceType: ConsumptionRefType;
  referenceId?: string | null;
  /** Cost used for the portion not backed by any lot (legacy stock). */
  fallbackUnitCost?: Prisma.Decimal | number | null;
}

export interface ConsumedPortion {
  lotId: string;
  unitCost: Prisma.Decimal;
  quantity: Prisma.Decimal;
}

export interface FifoConsumeResult {
  /** Weighted unit cost actually booked for the whole outgoing quantity. */
  unitCost: Prisma.Decimal;
  /** Lot-paid portions, oldest lot first (used by transfers to carry cost). */
  portions: ConsumedPortion[];
  /** Quantity not covered by any lot — costed at fallbackUnitCost. */
  shortfall: Prisma.Decimal;
  fromFallback: boolean;
}

const ZERO = new Prisma.Decimal(0);

/**
 * IGDERP-385 — FIFO cost layers.
 *
 * Receipts (GR approve, stock-in approve) create one lot per received line.
 * Every outgoing path (sale, stock out, transfer, opname shrink, purchase
 * return) consumes the oldest remaining lots first and books the weighted
 * cost on the stock movement + (for sales) the COGS journal line.
 *
 * Stock that predates the feature has no lots: the uncovered quantity falls
 * back to Product.cost_price (Harga Modal), per the approved spec.
 */
@Injectable()
export class CostingService {
  async createLot(tx: Prisma.TransactionClient, args: CreateLotArgs) {
    const unitCost = new Prisma.Decimal(args.unitCost ?? 0);
    const quantity = new Prisma.Decimal(args.quantity ?? 0);
    if (quantity.lte(0)) return null;
    return tx.stockLot.create({
      data: {
        productId: args.productId,
        warehouseId: args.warehouseId,
        sourceType: args.sourceType,
        sourceId: args.sourceId ?? null,
        sourceNumber: args.sourceNumber ?? null,
        supplierId: args.supplierId ?? null,
        unitCost: unitCost.toDecimalPlaces(2),
        quantityReceived: quantity,
        quantityRemaining: quantity,
        receivedAt: args.receivedAt ?? new Date(),
      },
    });
  }

  async consumeFifo(
    tx: Prisma.TransactionClient,
    args: FifoConsumeArgs,
  ): Promise<FifoConsumeResult> {
    const need = new Prisma.Decimal(args.quantity ?? 0);
    if (need.lte(0)) {
      return { unitCost: ZERO, portions: [], shortfall: ZERO, fromFallback: false };
    }

    const lots = await tx.stockLot.findMany({
      where: {
        productId: args.productId,
        warehouseId: args.warehouseId,
        quantityRemaining: { gt: 0 },
      },
      orderBy: [{ receivedAt: 'asc' }, { createdAt: 'asc' }],
    });

    const portions: ConsumedPortion[] = [];
    let remainingNeed = need;
    let totalCost = ZERO;
    const movedAt = new Date();

    for (const lot of lots) {
      if (remainingNeed.lte(0)) break;
      const take = lot.quantityRemaining.lt(remainingNeed)
        ? lot.quantityRemaining
        : remainingNeed;
      if (take.lte(0)) continue;

      await tx.stockLot.update({
        where: { id: lot.id },
        data: {
          quantityRemaining: { decrement: take },
          lastMovedAt: movedAt,
        },
      });
      await tx.stockLotConsumption.create({
        data: {
          lotId: lot.id,
          productId: args.productId,
          warehouseId: args.warehouseId,
          quantity: take,
          unitCost: lot.unitCost,
          referenceType: args.referenceType,
          referenceId: args.referenceId ?? null,
        },
      });

      portions.push({ lotId: lot.id, unitCost: lot.unitCost, quantity: take });
      totalCost = totalCost.add(take.mul(lot.unitCost));
      remainingNeed = remainingNeed.sub(take);
    }

    let fromFallback = false;
    if (remainingNeed.gt(0)) {
      fromFallback = true;
      const fallback = new Prisma.Decimal(args.fallbackUnitCost ?? 0);
      totalCost = totalCost.add(remainingNeed.mul(fallback));
    }

    return {
      unitCost: totalCost.div(need).toDecimalPlaces(2),
      portions,
      shortfall: remainingNeed,
      fromFallback,
    };
  }

  /**
   * Move cost layers between warehouses. Consumes oldest lots at the source
   * and recreates one destination lot per consumed portion, so cost identity
   * survives transfers. Uncovered legacy stock is recreated at fallback cost.
   */
  async transferLots(
    tx: Prisma.TransactionClient,
    args: {
      productId: string;
      fromWarehouseId: string;
      toWarehouseId: string;
      quantity: Prisma.Decimal | number;
      referenceType: ConsumptionRefType;
      referenceId?: string | null;
      sourceNumber?: string | null;
      fallbackUnitCost?: Prisma.Decimal | number | null;
    },
  ): Promise<FifoConsumeResult> {
    const result = await this.consumeFifo(tx, {
      productId: args.productId,
      warehouseId: args.fromWarehouseId,
      quantity: args.quantity,
      referenceType: args.referenceType,
      referenceId: args.referenceId,
      fallbackUnitCost: args.fallbackUnitCost,
    });

    const receivedAt = new Date();
    for (const portion of result.portions) {
      await this.createLot(tx, {
        productId: args.productId,
        warehouseId: args.toWarehouseId,
        sourceType: 'TRANSFER',
        sourceId: args.referenceId ?? null,
        sourceNumber: args.sourceNumber ?? null,
        unitCost: portion.unitCost,
        quantity: portion.quantity,
        receivedAt,
      });
    }
    if (result.shortfall.gt(0)) {
      await this.createLot(tx, {
        productId: args.productId,
        warehouseId: args.toWarehouseId,
        sourceType: 'TRANSFER',
        sourceId: args.referenceId ?? null,
        sourceNumber: args.sourceNumber ?? null,
        unitCost: new Prisma.Decimal(args.fallbackUnitCost ?? 0),
        quantity: result.shortfall,
        receivedAt,
      });
    }
    return result;
  }

  /**
   * Opname reconciliation: surplus becomes a new lot at the given (or Harga
   * Modal) cost; shrink consumes FIFO like any other exit.
   */
  async adjustLots(
    tx: Prisma.TransactionClient,
    args: {
      productId: string;
      warehouseId: string;
      quantityChange: Prisma.Decimal | number;
      referenceType: ConsumptionRefType;
      referenceId?: string | null;
      sourceNumber?: string | null;
      unitCost?: Prisma.Decimal | number | null;
      fallbackUnitCost?: Prisma.Decimal | number | null;
    },
  ): Promise<FifoConsumeResult | null> {
    const change = new Prisma.Decimal(args.quantityChange ?? 0);
    if (change.gt(0)) {
      await this.createLot(tx, {
        productId: args.productId,
        warehouseId: args.warehouseId,
        sourceType: 'OPNAME',
        sourceId: args.referenceId ?? null,
        sourceNumber: args.sourceNumber ?? null,
        unitCost: new Prisma.Decimal(args.unitCost ?? args.fallbackUnitCost ?? 0),
        quantity: change,
        receivedAt: new Date(),
      });
      return null;
    }
    if (change.lt(0)) {
      return this.consumeFifo(tx, {
        productId: args.productId,
        warehouseId: args.warehouseId,
        quantity: change.abs(),
        referenceType: args.referenceType,
        referenceId: args.referenceId,
        fallbackUnitCost: args.fallbackUnitCost,
      });
    }
    return null;
  }

  /**
   * Backing query for the "Asal Stok & Harga Beli" product-detail tab.
   * Batches = remaining lots (oldest first) + one synthetic Harga Modal row
   * for legacy stock that has no lot backing.
   */
  async getCostOrigin(
    prisma: Prisma.TransactionClient | any,
    productId: string,
  ) {
    const product = await prisma.product.findFirst({
      where: { id: productId, deletedAt: null },
      include: {
        supplier: { select: { id: true, name: true } },
        tierPrices: { include: { tier: { select: { id: true, code: true, name: true, level: true } } } },
        productStocks: {
          where: { warehouse: { deletedAt: null } },
          select: { quantityAvailable: true, warehouseId: true },
        },
      },
    });
    if (!product) return null;

    const lots = await prisma.stockLot.findMany({
      where: { productId },
      include: { supplier: { select: { id: true, name: true } }, warehouse: { select: { id: true, name: true } } },
      orderBy: [{ receivedAt: 'asc' }, { createdAt: 'asc' }],
      take: 200,
    });

    const onHand = (product.productStocks ?? []).reduce(
      (sum: number, s: any) => sum + Number(s.quantityAvailable ?? 0),
      0,
    );

    const batches = lots.map((lot: any) => ({
      id: lot.id,
      unitCost: Number(lot.unitCost),
      quantityRemaining: Number(lot.quantityRemaining),
      quantityReceived: Number(lot.quantityReceived),
      value: Number(lot.quantityRemaining) * Number(lot.unitCost),
      sourceType: lot.sourceType,
      sourceNumber: lot.sourceNumber,
      supplierName: lot.supplier?.name ?? null,
      warehouseName: lot.warehouse?.name ?? null,
      receivedAt: lot.receivedAt,
      lastMovedAt: lot.lastMovedAt,
    }));

    const lotQty = batches.reduce((sum: number, b: any) => sum + b.quantityRemaining, 0);
    const lotValue = batches.reduce((sum: number, b: any) => sum + b.value, 0);
    const legacyQty = Math.max(0, Number((onHand - lotQty).toFixed(3)));
    const costPrice = Number(product.costPrice ?? 0);
    const legacyValue = legacyQty * costPrice;

    const totalValue = lotValue + legacyValue;
    const avgCost = onHand > 0 ? Math.round(totalValue / onHand) : costPrice;

    const tierRows = (product.tierPrices ?? [])
      .map((r: any) => ({
        level: Number(r.tier?.level ?? 0),
        price: Number(r.price ?? 0),
        active: r.tier ? true : false,
      }))
      .sort((a: any, b: any) => a.level - b.level);
    const sellingPrice = tierRows.length ? tierRows[0].price : 0;
    const silver = tierRows.find((t: any) => t.level === 1);
    const minSellingPrice = silver ? silver.price : sellingPrice;
    const margin = sellingPrice - avgCost;
    const marginPct = avgCost > 0 ? Math.round((margin / avgCost) * 100) : 0;

    return {
      productId: product.id,
      name: product.name,
      sku: product.sku,
      onHand,
      avgCost,
      totalValue,
      costPrice,
      sellingPrice,
      minSellingPrice,
      margin,
      marginPct,
      hasLots: batches.length > 0,
      legacyQty,
      legacyValue,
      batches,
    };
  }
}
