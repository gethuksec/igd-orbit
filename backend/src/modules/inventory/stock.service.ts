import { Injectable, NotFoundException, BadRequestException, Optional } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../shared/services/prisma.service';
import { resolveProductPriceView, toTierPriceMap } from '../../shared/utils/tier-pricing';
import { StockAdjustmentDto } from './dto/stock-adjustment.dto';
import { ListStockDto } from './dto/list-stock.dto';
import { ListMovementsDto } from './dto/list-movements.dto';
import { Decimal } from '@prisma/client/runtime/library';
import { assertNoFreezeOpname } from './opname-freeze.guard';
import { recordOpenOpnameMovements } from './opname-movement.recorder';
import { buildPerWordOrSearch } from '../../shared/services/search.utils';
import { NotificationsService, RecipientResolverService } from '../notifications';
import {
  BranchFilter,
  assertBranchAllowed,
  resolveBranchFilter,
  toPrismaBranchWhere,
} from '../../common/branch-access.util';

const INVENTORY_ALERT_ROLES = ['SODO', 'HS', 'SPV-SC', 'MP', 'SPV', 'MGR'];

@Injectable()
export class StockService {
  constructor(
    private prisma: PrismaService,
    @Optional() private readonly notifications?: NotificationsService,
    @Optional() private readonly recipientResolver?: RecipientResolverService,
  ) {}

  private async assertWarehouseBranchAllowed(
    req: any,
    warehouseId?: string | null,
  ) {
    if (!req || !warehouseId) return;
    const warehouse = await this.prisma.warehouse.findUnique({
      where: { id: warehouseId },
      select: { outletId: true },
    });
    assertBranchAllowed(req, warehouse?.outletId ?? null);
  }

  private async notifyLowStock(params: {
    productId: string;
    productName?: string | null;
    stockId: string;
    branchId: string;
    warehouseName?: string | null;
    quantityAfter: number;
    minStock: number;
  }) {
    if (!this.notifications || !this.recipientResolver) return;
    try {
      const recipientUserIds = await this.recipientResolver.resolveUsersByRoles(
        INVENTORY_ALERT_ROLES,
        params.branchId,
      );
      if (!recipientUserIds.length) return;
      const dateKey = new Date().toISOString().slice(0, 10);
      await this.notifications.dispatch({
        eventType: 'inventory.low_stock',
        recipientUserIds,
        title: 'Peringatan Stok Menipis',
        body: `Stok ${params.productName ?? params.productId}${
          params.warehouseName ? ` di ${params.warehouseName}` : ''
        } tersisa ${params.quantityAfter} (minimum ${params.minStock}).`,
        actionUrl: '/inventory/low-stock',
        entityType: 'product_stock',
        entityId: params.stockId,
        branchId: params.branchId,
        dedupeKey: `low-stock-item:${params.productId}:${params.branchId}:${dateKey}`,
        metadata: {
          productId: params.productId,
          quantityAvailable: params.quantityAfter,
          minStock: params.minStock,
        },
      });
    } catch {
      // Notification failures must not break stock adjustments.
    }
  }

  parseSalesDateBounds(dateFrom?: string, dateTo?: string): {
    start?: Date;
    end?: Date;
    invoiceStart?: Date;
    invoiceEnd?: Date;
  } | undefined {
    if (!dateFrom && !dateTo) return undefined;

    const datePattern = /^\d{4}-\d{2}-\d{2}$/;
    const validateDate = (value?: string) => {
      if (!value) return;
      if (!datePattern.test(value)) {
        throw new BadRequestException('Format tanggal harus YYYY-MM-DD');
      }
      const [year, month, day] = value.split('-').map(Number);
      const utc = new Date(Date.UTC(year, month - 1, day));
      if (
        utc.getUTCFullYear() !== year ||
        utc.getUTCMonth() !== month - 1 ||
        utc.getUTCDate() !== day
      ) {
        throw new BadRequestException('Format tanggal harus YYYY-MM-DD');
      }
    };

    validateDate(dateFrom);
    validateDate(dateTo);
    if (dateFrom && dateTo && dateFrom > dateTo) {
      throw new BadRequestException('Rentang tanggal tidak valid');
    }

    return {
      start: dateFrom ? new Date(`${dateFrom}T00:00:00.000+07:00`) : undefined,
      end: dateTo ? new Date(`${dateTo}T23:59:59.999+07:00`) : undefined,
      invoiceStart: dateFrom ? new Date(`${dateFrom}T00:00:00.000Z`) : undefined,
      invoiceEnd: dateTo ? new Date(`${dateTo}T23:59:59.999Z`) : undefined,
    };
  }

  async computeNetSalesByPair(
    pairs: Array<{ productId: string; branchId: string }>,
    dateFrom?: string,
    dateTo?: string,
  ): Promise<Map<string, { soldQty: number; soldAmount: number }>> {
    const result = new Map<string, { soldQty: number; soldAmount: number }>();
    const bounds = this.parseSalesDateBounds(dateFrom, dateTo);
    const productIds = [
      ...new Set(
        (pairs ?? [])
          .map((pair) => pair?.productId)
          .filter((value): value is string => !!value),
      ),
    ];
    const branchIds = [
      ...new Set(
        (pairs ?? [])
          .map((pair) => pair?.branchId)
          .filter((value): value is string => !!value),
      ),
    ];
    if (
      !productIds.length ||
      !branchIds.length ||
      typeof (this.prisma as any).$queryRaw !== 'function'
    ) {
      return result;
    }

    let grossDateClause = Prisma.empty;
    if (bounds) {
      const invoiceFrom = bounds.invoiceStart
        ? Prisma.sql` AND st.invoice_date >= ${bounds.invoiceStart}`
        : Prisma.empty;
      const invoiceTo = bounds.invoiceEnd
        ? Prisma.sql` AND st.invoice_date <= ${bounds.invoiceEnd}`
        : Prisma.empty;
      const createdFrom = bounds.start
        ? Prisma.sql` AND st.created_at >= ${bounds.start}`
        : Prisma.empty;
      const createdTo = bounds.end
        ? Prisma.sql` AND st.created_at <= ${bounds.end}`
        : Prisma.empty;
      grossDateClause = Prisma.sql` AND (
        (st.invoice_date IS NOT NULL${invoiceFrom}${invoiceTo})
        OR (st.invoice_date IS NULL${createdFrom}${createdTo})
      )`;
    }

    let returnDateClause = Prisma.empty;
    if (bounds?.start) {
      returnDateClause = Prisma.sql`${returnDateClause} AND sr.return_date >= ${bounds.start}`;
    }
    if (bounds?.end) {
      returnDateClause = Prisma.sql`${returnDateClause} AND sr.return_date <= ${bounds.end}`;
    }

    const grossRows = await this.prisma.$queryRaw<
      Array<{
        product_id: string;
        branch_id: string;
        sold_qty: number | string;
        sold_amount: number | string;
      }>
    >(Prisma.sql`
      SELECT sti.product_id, st.branch_id,
        COALESCE(SUM(sti.quantity), 0)::float8 AS sold_qty,
        COALESCE(SUM(sti.subtotal), 0)::float8 AS sold_amount
      FROM sales_transaction_items sti
      JOIN sales_transactions st ON st.id = sti.transaction_id
      WHERE st.status IN ('completed', 'retur')
        AND st.is_transfer_outlet = false
        AND sti.product_id = ANY(${productIds})
        AND st.branch_id = ANY(${branchIds})
        ${grossDateClause}
      GROUP BY sti.product_id, st.branch_id
    `);

    const returnRows = await this.prisma.$queryRaw<
      Array<{
        product_id: string;
        branch_id: string;
        return_qty: number | string;
        return_amount: number | string;
      }>
    >(Prisma.sql`
      SELECT sri.product_id, sr.branch_id,
        COALESCE(SUM(sri.quantity), 0)::float8 AS return_qty,
        COALESCE(SUM(sri.subtotal), 0)::float8 AS return_amount
      FROM sales_return_items sri
      JOIN sales_returns sr ON sr.id = sri.sales_return_id
      LEFT JOIN sales_transactions st ON st.id = sr.transaction_id
      WHERE (st.id IS NULL OR (st.status IN ('completed', 'retur') AND st.is_transfer_outlet = false))
        AND sri.product_id = ANY(${productIds})
        AND sr.branch_id = ANY(${branchIds})
        ${returnDateClause}
      GROUP BY sri.product_id, sr.branch_id
    `);

    const totals = new Map<string, { qty: number; amount: number }>();
    for (const row of grossRows ?? []) {
      const key = `${row.product_id}::${row.branch_id}`;
      const current = totals.get(key) ?? { qty: 0, amount: 0 };
      current.qty += Number(row.sold_qty ?? 0);
      current.amount += Number(row.sold_amount ?? 0);
      totals.set(key, current);
    }
    for (const row of returnRows ?? []) {
      const key = `${row.product_id}::${row.branch_id}`;
      const current = totals.get(key) ?? { qty: 0, amount: 0 };
      current.qty -= Number(row.return_qty ?? 0);
      current.amount -= Number(row.return_amount ?? 0);
      totals.set(key, current);
    }
    for (const [key, value] of totals) {
      result.set(key, {
        soldQty: Number(value.qty.toFixed(3)),
        soldAmount: Math.round(value.amount * 100) / 100,
      });
    }
    return result;
  }

  private projectProductPrices(product: any) {
    if (!product) return product;
    const priceView = resolveProductPriceView(product);
    const memberPricing =
      Array.isArray(product.tierPrices) && product.tierPrices.length > 0
        ? toTierPriceMap(
            product.tierPrices.map((r: any) => ({
              tierId: r.tierId ?? r.tier?.id,
              price: Number(r.price),
            })),
          )
        : product.memberPricing ?? null;
    const warrantyByTier: Record<string, number> = {};
    for (const r of Array.isArray(product.tierPrices) ? product.tierPrices : []) {
      const tierId = r.tierId ?? r.tier?.id;
      if (tierId && r.warrantyDays !== null && r.warrantyDays !== undefined) {
        warrantyByTier[String(tierId)] = Number(r.warrantyDays);
      }
    }
    return {
      ...product,
      sellingPrice: priceView.sellingPrice,
      minSellingPrice: priceView.minSellingPrice,
      memberPricing,
      warrantyByTier:
        Object.keys(warrantyByTier).length > 0
          ? warrantyByTier
          : product.warrantyByTier ?? null,
    };
  }

  async getStockSummary(query: ListStockDto, req?: any) {
    if (req) {
      const filter = resolveBranchFilter(req, query.branchId);
      query.branchId = filter.branchId;
      query.branchIds = filter.all ? undefined : filter.branchIds;
    }
    const { branchId, warehouseId, categoryId, brandId, stockStatus, search, hideZero, page = 1, limit = 20 } = query;
    await this.assertWarehouseBranchAllowed(req, warehouseId);
    const skip = (page - 1) * limit;
    const effectiveBranchId = (stock: any) => stock.warehouse?.outletId ?? null;
    const getStockStatus = (
      quantityAvailable: any,
      minStock: any,
    ): 'low' | 'out' | 'available' => {
      const totalStock = Number(quantityAvailable);
      const min = minStock ? Number(minStock) : 0;
      if (totalStock === 0) return 'out';
      if (min > 0 && totalStock <= min) return 'low';
      return 'available';
    };

    this.parseSalesDateBounds(query.dateFrom, query.dateTo);

    // Build where clause
    const where: any = {
      product: {
        isActive: true,
        deletedAt: null,
      },
    };

    // IGDERP-88 threshold toggle: hide zero-stock rows
    if (hideZero) {
      where.quantityAvailable = { gt: 0 };
    }

    if (warehouseId) {
      where.warehouseId = warehouseId;
    } else if (branchId) {
      where.warehouse = { outletId: branchId };
    } else if (query.branchIds?.length) {
      // "Semua Cabang" → user's accessible branches only
      where.warehouse = { outletId: { in: query.branchIds } };
    }

    if (stockStatus === 'out') {
      where.AND = [
        ...(Array.isArray(where.AND) ? where.AND : where.AND ? [where.AND] : []),
        { quantityAvailable: { equals: 0 } },
      ];
    }

    if (categoryId) {
      where.product = {
        ...where.product,
        categoryId,
      };
    }

    if (brandId) {
      where.product = {
        ...where.product,
        brandId,
      };
    }

    if (search) {
      const productFilter = buildPerWordOrSearch(search, (word) => [
        { name: { contains: word, mode: 'insensitive' } },
        { sku: { contains: word, mode: 'insensitive' } },
        { barcode: { contains: word, mode: 'insensitive' } },
      ]);
      if (productFilter) {
        where.product = {
          ...where.product,
          ...productFilter,
        };
      }
    }

    const orderBy: any[] = [{ product: { name: 'asc' } }, { id: 'asc' }];
    const stockInclude: any = {
      product: {
        include: {
          category: true,
          brand: true,
          tierPrices: {
            select: {
              tierId: true,
              price: true,
              warrantyDays: true,
              tier: { select: { id: true, code: true, level: true } },
            },
          },
        },
      },
      warehouse: { include: { outlet: true } },
    };

    // Summary rows are filtered before pagination so stockStatus pages/counts
    // stay accurate even when matches sit beyond the raw first page.
    const [summaryRowsRaw, tiers] = await Promise.all([
      this.prisma.productStock.findMany({
        where,
        orderBy,
        select: {
          id: true,
          productId: true,
          warehouseId: true,
          quantityAvailable: true,
          product: { select: { minStock: true } },
          warehouse: { select: { outletId: true } },
        },
      }),
      this.prisma.customerTier.findMany({
        where: { isActive: true },
        orderBy: { level: 'asc' },
        select: { id: true, code: true, name: true, level: true, isActive: true },
      }),
    ]);

    const lowStockCount = summaryRowsRaw.reduce(
      (count: number, stock: any) =>
        count + (getStockStatus(stock.quantityAvailable, stock.product?.minStock) === 'low' ? 1 : 0),
      0,
    );

    const summaryRows = summaryRowsRaw
      .map((stock: any) => ({
        id: stock.id,
        productId: stock.productId,
        branchId: effectiveBranchId(stock),
        warehouseId: stock.warehouseId,
        warehouse: stock.warehouse,
        stockStatus: getStockStatus(stock.quantityAvailable, stock.product?.minStock),
      }))
      .filter((stock: any) => !stockStatus || stock.stockStatus === stockStatus);

    let stocks: any[];
    let total: number;
    if (stockStatus) {
      total = summaryRows.length;
      const pageSlice = summaryRows.slice(skip, skip + limit);
      const pageIds = pageSlice.map((row: any) => row.id);
      if (pageIds.length === 0) {
        stocks = [];
      } else {
        const pageRows = await this.prisma.productStock.findMany({
          where: { id: { in: pageIds } },
          include: stockInclude,
          orderBy,
        });
        const rowsById = new Map(pageRows.map((row: any) => [row.id, row]));
        stocks = pageIds
          .map((id: string) => rowsById.get(id))
          .filter((row: any): row is any => Boolean(row));
      }
    } else {
      const [pageRows, count] = await Promise.all([
        this.prisma.productStock.findMany({
          where,
          include: stockInclude,
          orderBy,
          skip,
          take: limit,
        }),
        this.prisma.productStock.count({ where }),
      ]);
      stocks = pageRows;
      total = count as number;
    }

    // IGDERP-91 product age: earliest date each (product, warehouse/branch)
    // pair first held stock > 0 (first positive stockMovement). Movement
    // branchId is null in production, so group by warehouseId and map both
    // warehouse and effective-branch fallbacks, taking the earliest createdAt.
    const ageByPair = new Map<string, number | null>();
    const ageProductIds = [...new Set(stocks.map((s: any) => s.productId).filter(Boolean))];
    const ageWarehouseIds = [
      ...new Set(stocks.map((s: any) => s.warehouseId).filter((v: any) => !!v)),
    ];
    const branchByWarehouse = new Map<string, string>();
    for (const stock of stocks as any[]) {
      const branchId = effectiveBranchId(stock);
      if (stock.warehouseId && branchId && !branchByWarehouse.has(stock.warehouseId)) {
        branchByWarehouse.set(stock.warehouseId, branchId);
      }
    }
    if (ageProductIds.length && ageWarehouseIds.length) {
      const firstPositive = await this.prisma.stockMovement.groupBy({
        by: ['productId', 'warehouseId'],
        where: {
          productId: { in: ageProductIds },
          warehouseId: { in: ageWarehouseIds },
          quantityAfter: { gt: 0 },
        },
        _min: { createdAt: true },
      });
      const earliestByPair = new Map<string, number>();
      for (const row of firstPositive) {
        const minDate = row._min.createdAt ? new Date(row._min.createdAt).getTime() : null;
        if (minDate === null) continue;
        const keys = [`${row.productId}::${row.warehouseId}`];
        const fallbackBranchId = row.warehouseId
          ? branchByWarehouse.get(row.warehouseId)
          : undefined;
        if (fallbackBranchId) {
          keys.push(`${row.productId}::${fallbackBranchId}`);
        }
        for (const key of keys) {
          const prev = earliestByPair.get(key);
          if (prev === undefined || minDate < prev) {
            earliestByPair.set(key, minDate);
          }
        }
      }
      const now = Date.now();
      for (const [key, minDate] of earliestByPair) {
        ageByPair.set(key, Math.max(0, Math.floor((now - minDate) / 86400000)));
      }
    }

    // Hydrate effective branch, calculate stock status, and filter
    const processedStocks = stocks
      .map((stock) => {
        const totalStock = Number(stock.quantityAvailable);
        const minStock =
          stock.product?.minStock != null ? Number(stock.product.minStock) : null;
        const branch = stock.warehouse?.outlet ?? null;
        const branchId = effectiveBranchId(stock);
        const status = getStockStatus(totalStock, minStock);

        return {
          ...stock,
          minStock,
          branch,
          branchId,
          stockStatus: status,
          totalStock,
          ageDays:
            ageByPair.get(`${stock.productId}::${stock.warehouseId}`) ??
            ageByPair.get(`${stock.productId}::${effectiveBranchId(stock)}`) ??
            null,
        };
      })
      .filter((stock) => {
        if (!stockStatus) return true;
        return stock.stockStatus === stockStatus;
      });

    const pairMap = new Map<string, { productId: string; branchId: string }>();
    for (const row of [...summaryRows, ...processedStocks]) {
      const rowBranchId = effectiveBranchId(row);
      if (!row.productId || !rowBranchId) continue;
      const key = `${row.productId}::${rowBranchId}`;
      if (!pairMap.has(key)) {
        pairMap.set(key, { productId: row.productId, branchId: rowBranchId });
      }
    }
    const salesByPair = await this.computeNetSalesByPair(
      [...pairMap.values()],
      query.dateFrom,
      query.dateTo,
    );

    const data = processedStocks.map((stock: any) => {
      const stockBranchId = effectiveBranchId(stock);
      const sold = stockBranchId
        ? salesByPair.get(`${stock.productId}::${stockBranchId}`)
        : undefined;
      return {
        ...stock,
        product: this.projectProductPrices(stock.product),
        soldQty: sold?.soldQty ?? 0,
        soldAmount: sold?.soldAmount ?? 0,
      };
    });

    let sumQty = 0;
    let sumAmount = 0;
    const summarySeen = new Set<string>();
    for (const row of summaryRows) {
      const rowBranchId = effectiveBranchId(row);
      if (!row.productId || !rowBranchId) continue;
      const key = `${row.productId}::${rowBranchId}`;
      if (summarySeen.has(key)) continue;
      summarySeen.add(key);
      const sold = salesByPair.get(key);
      if (sold) {
        sumQty += sold.soldQty;
        sumAmount += sold.soldAmount;
      }
    }

    return {
      data,
      meta: {
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit),
        tiers: (tiers as any[]).map((t) => ({
          ...t,
        })),
        summary: {
          totalSoldQty: Number(sumQty.toFixed(3)),
          totalSoldAmount: Math.round(sumAmount * 100) / 100,
          lowStockCount,
        },
      },
    };
  }

  async getProductStock(productId: string, filter?: BranchFilter) {
    const product = await this.prisma.product.findUnique({
      where: { id: productId },
      include: {
        category: true,
        brand: true,
      },
    });

    if (!product) {
      throw new NotFoundException('Product not found');
    }

    const branchWhere = filter ? toPrismaBranchWhere(filter) : undefined;
    const stocks = await this.prisma.productStock.findMany({
      where: {
        productId,
        ...(branchWhere !== undefined
          ? { warehouse: { outletId: branchWhere } }
          : {}),
      },
      include: {
        warehouse: { include: { outlet: true } },
      },
    });

    return {
      product,
      stocks: stocks.map((stock) => {
        return {
          ...stock,
          branch: stock.warehouse?.outlet ?? null,
          branchId: stock.warehouse?.outletId ?? null,
          quantityAvailable: Number(stock.quantityAvailable),
          quantityReserved: Number(stock.quantityReserved),
          quantityDamaged: Number(stock.quantityDamaged),
          minStock: product.minStock != null ? Number(product.minStock) : null,
          maxStock: stock.maxStock ? Number(stock.maxStock) : null,
        };
      }),
    };
  }

  async adjustStock(dto: StockAdjustmentDto, userId: string, req?: any) {
    const {
      productId,
      warehouseId,
      branchId: legacyBranchId,
      type,
      quantityChange,
      reason,
      notes,
      batchNumber,
      serialNumber,
    } = dto;

    const product = await this.prisma.product.findUnique({
      where: { id: productId },
    });

    if (!product) {
      throw new NotFoundException('Product not found');
    }

    // warehouseId is authoritative. Legacy branchId resolves to the outlet's
    // oldest active GOOD warehouse until all callers have migrated.
    const warehouse = warehouseId
      ? await this.prisma.warehouse.findUnique({ where: { id: warehouseId } })
      : legacyBranchId
        ? await this.prisma.warehouse.findFirst({
            where: {
              outletId: legacyBranchId,
              type: 'GOOD',
              scope: 'OUTLET',
              isActive: true,
            },
            orderBy: { createdAt: 'asc' },
          })
        : null;

    if (!warehouse) {
      throw new NotFoundException(
        warehouseId ? 'Warehouse not found' : 'An active outlet warehouse is required',
      );
    }

    if (!warehouse.isActive) {
      throw new BadRequestException('Cannot adjust stock in an inactive warehouse');
    }

    if (req) {
      assertBranchAllowed(req, warehouse.outletId);
    }

    // IGDERP-233 (OP1): strict FREEZE — manual adjustments blocked during an active FREEZE opname
    await assertNoFreezeOpname(this.prisma, warehouse.id, 'adjust stock');

    const effectiveBranchId = warehouse.outletId;
    let stock = await this.prisma.productStock.findUnique({
      where: {
        productId_warehouseId: {
          productId,
          warehouseId: warehouse.id,
        },
      },
    });

    if (!stock) {
      stock = await this.prisma.productStock.create({
        data: {
          productId,
          warehouseId: warehouse.id,
          quantityAvailable: new Decimal(0),
          quantityReserved: new Decimal(0),
          quantityDamaged: new Decimal(0),
        },
      });
    }

    let actualQuantityChange = quantityChange;
    let movementType = 'ADJUSTMENT';

    if (type === 'OUT' || type === 'DAMAGE') {
      actualQuantityChange = -Math.abs(quantityChange);
      movementType = type === 'DAMAGE' ? 'ADJUSTMENT' : 'OUT';
    } else if (type === 'IN' || type === 'FOUND' || type === 'CORRECTION') {
      actualQuantityChange = Math.abs(quantityChange);
      movementType = 'ADJUSTMENT';
    }

    if (actualQuantityChange < 0) {
      const available = Number(stock.quantityAvailable);
      if (available + actualQuantityChange < 0) {
        throw new BadRequestException('Insufficient stock for adjustment');
      }
    }

    const quantityBefore = Number(stock.quantityAvailable);
    const quantityAfter = quantityBefore + actualQuantityChange;
    const minStock = Number(product.minStock ?? 0);

    const updated = await this.prisma.$transaction(async (tx) => {
      const updatedStock = await tx.productStock.update({
        where: {
          productId_warehouseId: {
            productId,
            warehouseId: warehouse.id,
          },
        },
        data: {
          quantityAvailable: new Decimal(quantityAfter),
          quantityDamaged:
            type === 'DAMAGE'
              ? new Decimal(Number(stock.quantityDamaged) + Math.abs(quantityChange))
              : stock.quantityDamaged,
        },
      });

      await tx.stockMovement.create({
        data: {
          productId,
          warehouseId: warehouse.id,
          movementType,
          referenceType: 'ADJUSTMENT',
          quantityChange: new Decimal(actualQuantityChange),
          quantityBefore: new Decimal(quantityBefore),
          quantityAfter: new Decimal(quantityAfter),
          batchNumber,
          serialNumber,
          notes: `${reason}${notes ? ` - ${notes}` : ''}`,
          createdBy: userId,
        },
      });

      // IGDERP-235 (OP3): capture for OPEN opname sessions on this outlet
      await recordOpenOpnameMovements(tx, [
        {
          warehouseId: warehouse.id,
          productId,
          quantityChange: actualQuantityChange,
          movementType: 'ADJUSTMENT',
          referenceType: 'ADJUSTMENT',
          createdBy: userId,
        },
      ]);

      return updatedStock;
    });
    if (minStock > 0 && quantityAfter <= minStock && quantityBefore > minStock) {
      if (effectiveBranchId) {
        void this.notifyLowStock({
          productId,
          productName: product.name,
          stockId: updated?.id ?? stock.id,
          branchId: effectiveBranchId,
          warehouseName: warehouse.name,
          quantityAfter,
          minStock,
        });
      }
    }
    return updated;
  }

  async getLowStockAlerts(branchId?: string, branchIds?: string[]) {
    const where: any = {
      product: {
        isActive: true,
        deletedAt: null,
      },
    };

    if (branchId) {
      where.warehouse = { outletId: branchId };
    } else if (branchIds?.length) {
      // "Semua Cabang" → user's accessible branches only
      where.warehouse = { outletId: { in: branchIds } };
    }

    // Get stocks with global product minStock configured
    where.product = { ...where.product, minStock: { gt: 0 } };
    const stocks = await this.prisma.productStock.findMany({
      where,
      include: {
        product: {
          include: {
            category: true,
            brand: true,
          },
        },
        warehouse: { include: { outlet: true } },
      },
    });

    // Filter stocks where quantity <= min_stock
    const lowStockItems = stocks
      .map((stock) => {
        const available = Number(stock.quantityAvailable);
        const minStock = Number(stock.product.minStock);
        const costPrice = Number(stock.product.costPrice);
        const suggestedOrderQuantity = Math.max(0, minStock * 2 - available);

        return {
          ...stock,
          branch: stock.warehouse?.outlet ?? null,
          branchId: stock.warehouse?.outletId ?? null,
          quantityAvailable: available,
          minStock,
          isLowStock: available <= minStock,
          suggestedOrderQuantity,
          estimatedCost: suggestedOrderQuantity * costPrice,
        };
      })
      .filter((item) => item.isLowStock)
      .sort((a, b) => a.quantityAvailable - b.quantityAvailable); // Sort by lowest stock first

    // Group by branch
    const groupedByBranch = lowStockItems.reduce((acc, item) => {
      const branchName = item.branch?.name ?? item.warehouse.name;
      if (!acc[branchName]) {
        acc[branchName] = [];
      }
      acc[branchName].push(item);
      return acc;
    }, {} as Record<string, typeof lowStockItems>);

    return {
      totalAlerts: lowStockItems.length,
      byBranch: groupedByBranch,
      items: lowStockItems,
    };
  }

  async getStockMovementHistory(query: ListMovementsDto, req?: any) {
    if (req) {
      const filter = resolveBranchFilter(req, query.branchId);
      query.branchId = filter.branchId;
      query.branchIds = filter.all ? undefined : filter.branchIds;
    }
    const {
      productId,
      warehouseId,
      branchId,
      movementType,
      referenceType,
      startDate,
      endDate,
      search,
      page = 1,
      limit = 20,
    } = query;
    await this.assertWarehouseBranchAllowed(req, warehouseId);
    const skip = (page - 1) * limit;

    const where: any = {};

    if (productId) {
      where.productId = productId;
    }

    // IGDERP-90 detail mode: product/barcode search (global mode omits it)
    if (search) {
      where.product = buildPerWordOrSearch(search, (word) => [
        { name: { contains: word, mode: 'insensitive' } },
        { sku: { contains: word, mode: 'insensitive' } },
        { barcode: { contains: word, mode: 'insensitive' } },
      ]) ?? {};
    }

    if (warehouseId) {
      where.warehouseId = warehouseId;
    } else if (branchId) {
      where.warehouse = { outletId: branchId };
    } else if (query.branchIds?.length) {
      // "Semua Cabang" → user's accessible branches only
      where.warehouse = { outletId: { in: query.branchIds } };
    }

    if (movementType) {
      where.movementType = movementType;
    }

    if (referenceType) {
      where.referenceType = referenceType;
    }

    if (startDate || endDate) {
      where.createdAt = {};
      if (startDate) {
        where.createdAt.gte = new Date(startDate);
      }
      if (endDate) {
        where.createdAt.lte = new Date(endDate);
      }
    }

    const [movements, total] = await Promise.all([
      this.prisma.stockMovement.findMany({
        where,
        include: {
          product: {
            include: {
              category: true,
              brand: true,
            },
          },
          warehouse: { include: { outlet: true } },
        },
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit,
      }),
      this.prisma.stockMovement.count({ where }),
    ]);

    return {
      data: movements.map((movement) => ({
        ...movement,
        branch: movement.warehouse?.outlet ?? null,
        branchId: movement.warehouse?.outletId ?? null,
        quantityChange: Number(movement.quantityChange),
        quantityBefore: Number(movement.quantityBefore),
        quantityAfter: Number(movement.quantityAfter),
      })),
      meta: {
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  /**
   * IGDERP-106 — stock CSV export honoring the active list filters.
   * `columns` is a comma-separated subset of EXPORT_COLUMNS; unknown keys
   * are ignored so a stale FE selection can never break the download.
   */
  static readonly EXPORT_COLUMNS: Record<string, { header: string; pick: (row: any, tiers: any[]) => string }> = {
    sku: { header: 'SKU', pick: (r) => r.product?.sku ?? '' },
    product: { header: 'Produk', pick: (r) => r.product?.name ?? '' },
    barcode: { header: 'Barcode', pick: (r) => r.product?.barcode ?? '' },
    branch: {
      header: 'Cabang',
      pick: (r) => r.branch?.name || r.warehouse?.outlet?.name || r.warehouse?.name || '',
    },
    warehouse: { header: 'Gudang', pick: (r) => r.warehouse?.name ?? '' },
    available: { header: 'Stok Tersedia', pick: (r) => String(r.totalStock ?? r.quantityAvailable ?? 0) },
    minStock: { header: 'Min Stock', pick: (r) => String(r.minStock ?? 0) },
    regularPrice: {
      header: 'Harga Reguler',
      pick: (r) => String(resolveProductPriceView(r.product).sellingPrice),
    },
    memberPrice: {
      header: 'Harga Member (rank 1)',
      pick: (r, tiers) => {
        const base = resolveProductPriceView(r.product).sellingPrice;
        // Rank-1 tier price from the row's pivot rows; fallback = base price.
        const ranked = [...(tiers ?? [])].sort((a: any, b: any) => Number(a.level ?? 0) - Number(b.level ?? 0));
        const rank1 = ranked[1] ?? ranked[0];
        const row = ((r.product as any)?.tierPrices ?? []).find((tp: any) => String(tp.tierId ?? tp.tier?.id) === String(rank1?.id));
        const pv = row ? Number(row.price) : NaN;
        return String(Number.isFinite(pv) && pv > 0 ? Math.round(pv) : base);
      },
    },
    ageDays: { header: 'Umur Stok (hari)', pick: (r) => (r.ageDays ?? '') as string },
    soldQty: { header: 'Total Terjual (Unit)', pick: (r) => String(r.soldQty ?? 0) },
    soldAmount: { header: 'Total Terjual (Rp)', pick: (r) => String(Math.round(Number(r.soldAmount ?? 0))) },
  };

  async exportStockCsv(query: ListStockDto, columns?: string, req?: any) {
    const keys = (columns?.split(',').map((c) => c.trim()).filter(Boolean) ?? []).filter(
      (c) => c in StockService.EXPORT_COLUMNS,
    );
    const picked = keys.length ? keys : Object.keys(StockService.EXPORT_COLUMNS);

    // Reuse the list query (filters applied, no pagination for export)
    const { data, meta } = await this.getStockSummary({ ...query, page: 1, limit: 5000 }, req);
    const tiers = (meta as any).tiers ?? [];

    const escape = (v: string) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
    const lines = [picked.map((k) => StockService.EXPORT_COLUMNS[k].header).join(',')];
    for (const row of data as any[]) {
      lines.push(picked.map((k) => escape(StockService.EXPORT_COLUMNS[k].pick(row, tiers))).join(','));
    }
    return lines.join('\n');
  }
}

