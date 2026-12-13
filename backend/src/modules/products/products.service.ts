import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ConflictException,
  Optional,
} from '@nestjs/common';
import { PrismaService } from '../../shared/services';
import { CostingService } from '../costing/costing.service';
import { buildPerWordSearch, rankByPhrase } from '../../shared/services/search.utils';
import { CreateProductDto, UpdateProductDto, ListProductsDto } from './dto';
import { ProductTransformer, TransformedProduct, ProductListAnnotations, emptyAnnotations } from './transformers/product.transformer';
import { Prisma } from '@prisma/client';
import { assertNoFreezeOpname } from '../inventory/opname-freeze.guard';
import { rackDefaultCapacity, reconcileImportPlacement } from '../warehouses/rack-codegen';
import { randomBytes } from 'crypto';
import { generateMasterCode } from '../../common/master-code.util';
import {
  rankTiers,
  toTierPriceMap,
  normalizeTierPrices,
  ladderErrors,
  priceViewFromTierRows,
  type RankedTier,
} from '../../shared/utils/tier-pricing';

type CompareOp = 'gt' | 'lt' | 'eq';

/**
 * Master product rework A (IGDERP-309): 12-digit numeric barcode.
 * Format = DDMMYYYY (Asia/Jakarta date) + lifetime sequence, min 4 digits,
 * zero-padded, growing past 9999 (so barcodes become 13+ digits eventually).
 * The sequence never resets — uniqueness comes from the global counter.
 */
export const PRODUCT_BARCODE_RE = /^\d{12,}$/;

export function buildProductBarcode(at: Date, seq: number): string {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Jakarta',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).formatToParts(at);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '';
  return `${get('day')}${get('month')}${get('year')}${String(seq).padStart(4, '0')}`;
}

/** Apply a gt/lt/eq compare operator onto a Prisma numeric filter object. */
function applyCompareOp(existing: any, op: CompareOp, value: number): any {
  const next = existing && typeof existing === 'object' ? { ...existing } : {};
  if (op === 'gt') next.gt = value;
  else if (op === 'lt') next.lt = value;
  else next.equals = value;
  return next;
}

/** JS-side numeric comparison for aggregation-filter id matching. */
function compareNumbers(actual: number, op: CompareOp, expected: number, float = false): boolean {
  if (op === 'gt') return actual > expected;
  if (op === 'lt') return actual < expected;
  return float ? Math.abs(actual - expected) < 1e-9 : actual === expected;
}

/** Convert an age value in the given unit to days. */
function toDays(value: number, unit: 'days' | 'months' | 'years'): number {
  if (unit === 'months') return value * 30;
  if (unit === 'years') return value * 365;
  return value;
}

/**
 * Products Service
 * Handles product management operations
 */
@Injectable()
export class ProductsService {
  constructor(
    private prisma: PrismaService,
    @Optional() private costing?: CostingService,
  ) {}

  /**
   * IGDERP-385 — FIFO cost-origin payload for the product-detail tab:
   * on-hand + weighted average + per-batch supplier/price/remaining rows.
   */
  async getCostOrigin(id: string) {
    const origin = this.costing
      ? await this.costing.getCostOrigin(this.prisma, id)
      : null;
    if (!origin) {
      throw new NotFoundException('Product not found');
    }
    return origin;
  }

  /**
   * Generate unique SKU
   * Format: PROD-{timestamp}-{random}
   * @returns Generated SKU string
   */
  async generateSKU(): Promise<string> {
    let sku: string;
    let isUnique = false;
    let attempts = 0;
    const maxAttempts = 10;

    while (!isUnique && attempts < maxAttempts) {
      const timestamp = Date.now().toString(36).toUpperCase();
      const random = randomBytes(3).toString('hex').toUpperCase();
      sku = `PROD-${timestamp}-${random}`;

      const existing = await this.prisma.product.findUnique({
        where: { sku },
      });

      if (!existing) {
        isUnique = true;
      }

      attempts++;
    }

    if (!isUnique) {
      throw new BadRequestException('Failed to generate unique SKU after multiple attempts');
    }

    return sku!;
  }

  /**
   * Validate barcode uniqueness
   * @param barcode - Barcode to validate
   * @param excludeProductId - Product ID to exclude from check (for updates)
   * @returns True if unique, throws ConflictException otherwise
   */
  async validateBarcode(barcode: string, excludeProductId?: string): Promise<boolean> {
    const existing = await this.prisma.product.findUnique({
      where: { barcode },
    });

    if (existing && existing.id !== excludeProductId) {
      throw new ConflictException('Barcode already exists');
    }

    return true;
  }

  /**
   * Master product rework A (IGDERP-309): generate the next 12-digit barcode.
   * Consumes one value from the global `product_barcode_seq` (concurrency-safe:
   * Postgres sequences never hand out the same value twice) and prefixes it
   * with the DDMMYYYY creation date. The sequence never resets.
   */
  async generateBarcode(at: Date = new Date()): Promise<string> {
    let rows: Array<{ next: unknown }>;
    try {
      rows = await this.prisma.$queryRaw<Array<{ next: unknown }>>`
        SELECT nextval('product_barcode_seq') AS next
      `;
    } catch {
      throw new BadRequestException(
        'Urutan barcode belum tersedia — jalankan migrasi database terbaru',
      );
    }
    const seq = Number(rows?.[0]?.next);
    if (!Number.isFinite(seq) || seq <= 0) {
      throw new BadRequestException('Gagal membuat barcode baru');
    }
    return buildProductBarcode(at, seq);
  }

  /**
   * Enforce the 12-digit numeric scheme on newly provided barcodes.
   * Unchanged values on update are skipped by the caller (legacy rows are
   * normalised by the backfill migration instead of rejected here).
   */
  assertBarcodeFormat(barcode: string): void {
    if (!PRODUCT_BARCODE_RE.test(barcode)) {
      throw new BadRequestException('Barcode harus berupa angka dengan minimal 12 digit');
    }
  }

  /**
   * IGDERP-333 — resolve a global grade to its display name.
   * The grade must exist and be active. Category scoping was dropped with
   * CategoryGrade — any active global grade links to any product.
   * Returns the grade name (kept in sync with legacy `grade` text).
   */
  async resolveGradeName(gradeId: string): Promise<string> {
    const grade = await this.prisma.productGrade.findUnique({
      where: { id: gradeId },
      select: { id: true, name: true, isActive: true },
    });
    if (!grade) {
      throw new NotFoundException('Grade not found');
    }
    if (!grade.isActive) {
      throw new BadRequestException('Grade is not active');
    }
    return grade.name;
  }

  /**
   * IGDERP-333 — find-or-create a grade by name in the GLOBAL master
   * (import auto-create path). Matches case-insensitively; creates with a
   * fresh generated code when missing. Returns { id, name }.
   */
  async findOrCreateGrade(name: string): Promise<{ id: string; name: string }> {
    const trimmed = (name || '').trim();
    if (!trimmed) {
      throw new BadRequestException('Grade name is required');
    }
    const existing = await this.prisma.productGrade.findFirst({
      where: { name: { equals: trimmed, mode: 'insensitive' } },
      select: { id: true, name: true, isActive: true },
    });
    if (existing) {
      return { id: existing.id, name: existing.name };
    }
    let code: string | undefined;
    let attempts = 0;
    while (attempts < 10) {
      const candidate = generateMasterCode();
      const taken = await this.prisma.productGrade.findUnique({
        where: { code: candidate },
        select: { id: true },
      });
      if (!taken) {
        code = candidate;
        break;
      }
      attempts++;
    }
    if (!code) {
      throw new BadRequestException('Failed to generate unique grade code after multiple attempts');
    }
    const created = await this.prisma.productGrade.create({
      data: { name: trimmed, code },
      select: { id: true, name: true },
    });
    return created;
  }

  /**
   * Check if product can be deleted
   * @param productId - Product ID
   * @returns True if can be deleted, throws BadRequestException otherwise
   */
  async checkStockBeforeDelete(productId: string): Promise<boolean> {
    const product = await this.prisma.product.findUnique({
      where: { id: productId },
      include: {
        productStocks: true,
      },
    });

    if (!product) {
      throw new NotFoundException('Product not found');
    }

    // Check if product has stock
    const totalStock = product.productStocks.reduce(
      (sum, stock) => sum + stock.quantityAvailable.toNumber(),
      0,
    );

    if (totalStock > 0) {
      throw new BadRequestException(
        `Cannot delete product with existing stock (${totalStock} units). Please clear stock first.`,
      );
    }

    // TODO: Check transaction history
    // For now, we'll just check stock
    // In future: Check sales_transactions, purchase_orders, etc.

    return true;
  }

  /**
   * Calculate stock summary across all branches
   * @param productId - Product ID
   * @returns Stock summary object
   */
  async calculateStockSummary(productId: string) {
    const stocks = await this.prisma.productStock.findMany({
      where: { productId },
      include: {
        branch: {
          select: {
            id: true,
            name: true,
            code: true,
          },
        },
      },
    });

    const totalAvailable = stocks.reduce(
      (sum, stock) => sum + stock.quantityAvailable.toNumber(),
      0,
    );
    const totalReserved = stocks.reduce(
      (sum, stock) => sum + stock.quantityReserved.toNumber(),
      0,
    );
    const totalDamaged = stocks.reduce(
      (sum, stock) => sum + stock.quantityDamaged.toNumber(),
      0,
    );

    return {
      totalAvailable,
      totalReserved,
      totalDamaged,
      totalStock: totalAvailable - totalReserved,
      branches: stocks.map((stock) => ({
        warehouseId: stock.warehouseId,
        branchId: stock.branchId,
        branchCode: stock.branch?.code || 'SYSTEM',
        branchName: stock.branch?.name || (stock as any).warehouse?.name || 'Gudang Pusat',
        available: stock.quantityAvailable.toNumber(),
        reserved: stock.quantityReserved.toNumber(),
        damaged: stock.quantityDamaged.toNumber(),
        minStock: stock.minStock?.toNumber() || null,
        maxStock: stock.maxStock?.toNumber() || null,
        reorderPoint: stock.reorderPoint?.toNumber() || null,
      })),
    };
  }

  /**
   * Find all products with pagination and filters
   * @param query - Query parameters
   * @returns Paginated list of products
   */
  async findAll(query: ListProductsDto) {
    const {
      page = 1,
      limit = 20,
      search,
      'filter[category]': filterCategory,
      'filter[subCategory]': filterSubCategory,
      'filter[brand]': filterBrand,
      'filter[color]': filterColor,
      'filter[size]': filterSize,
      'filter[unit]': filterUnit,
      'filter[supplier]': filterSupplier,
      'filter[status]': filterStatus = 'active',
      'filter[minPrice]': filterMinPrice,
      'filter[maxPrice]': filterMaxPrice,
      'filter[priceOp]': filterPriceOp,
      'filter[priceValue]': filterPriceValue,
      'filter[costOp]': filterCostOp,
      'filter[costValue]': filterCostValue,
      'filter[stockOp]': filterStockOp,
      'filter[stockValue]': filterStockValue,
      'filter[soldOp]': filterSoldOp,
      'filter[soldValue]': filterSoldValue,
      'filter[ageOp]': filterAgeOp,
      'filter[ageValue]': filterAgeValue,
      'filter[ageUnit]': filterAgeUnit = 'days',
      'filter[type]': filterType = 'all',
      sort = 'name',
      order = 'asc',
      include = ['category', 'brand', 'unit', 'size', 'color'],
    } = query;

    // Ensure page and limit are numbers (fallback if transform didn't work)
    const pageNum = typeof page === 'string' ? parseInt(page, 10) : page || 1;
    const limitNum = typeof limit === 'string' ? parseInt(limit, 10) : limit || 20;

    const skip = (pageNum - 1) * limitNum;
    const where: Prisma.ProductWhereInput = {
      deletedAt: filterStatus === 'all' ? undefined : filterStatus === 'active' ? null : { not: null },
    };

    // Search filter - per-word AND search across fields
    if (search) {
      where.AND = buildPerWordSearch(search, [
        'name',
        'sku',
        'barcode',
      ]);
    }

    // Category filter
    if (filterCategory) {
      where.categoryId = filterCategory;
    }

    // Sub-category filter
    if (filterSubCategory) {
      where.subCategoryId = filterSubCategory;
    }

    // Brand filter
    if (filterBrand) {
      where.brandId = filterBrand;
    }

    // Color / size / unit filters
    if (filterColor) {
      where.colorId = filterColor;
    }
    if (filterSize) {
      where.sizeId = filterSize;
    }
    if (filterUnit) {
      where.unitId = filterUnit;
    }

    // Supplier filter
    if (filterSupplier) {
      where.supplierId = filterSupplier;
    }

    // Price range filter (legacy min/max on rank0 selling price — now tier rows)
    if (filterMinPrice !== undefined || filterMaxPrice !== undefined) {
      const priceRange: any = {};
      if (filterMinPrice !== undefined) priceRange.gte = filterMinPrice;
      if (filterMaxPrice !== undefined) priceRange.lte = filterMaxPrice;
      where.tierPrices = {
        some: { tier: { level: 0, deletedAt: null }, price: priceRange },
      };
    }

    // Selling-price compare filter (harga jual < / > / =)
    if (filterPriceOp !== undefined && filterPriceValue !== undefined) {
      where.tierPrices = {
        some: {
          tier: { level: 0, deletedAt: null },
          price: applyCompareOp({} as any, filterPriceOp, filterPriceValue),
        },
      };
    }

    // Cost-price compare filter (harga modal < / > / =)
    if (filterCostOp !== undefined && filterCostValue !== undefined) {
      where.costPrice = applyCompareOp(where.costPrice, filterCostOp, filterCostValue);
    }

    // Service/Product type filter
    if (filterType === 'service') {
      where.isService = true;
    } else if (filterType === 'product') {
      where.isService = false;
    }
    // If filterType === 'all', don't filter by isService

    // Aggregation filters (perkiraan jumlah, total terjual, umur) resolve to an
    // id-set first: groupBy cannot filter on the aggregate, so match ids in JS
    // against the same base `where`, then constrain the main query.
    const needsAggregation =
      (filterStockOp !== undefined && filterStockValue !== undefined) ||
      (filterSoldOp !== undefined && filterSoldValue !== undefined) ||
      (filterAgeOp !== undefined && filterAgeValue !== undefined);
    if (needsAggregation) {
      const matchedIds = await this.matchAggregationFilters(where, {
        stockOp: filterStockOp,
        stockValue: filterStockValue,
        soldOp: filterSoldOp,
        soldValue: filterSoldValue,
        ageOp: filterAgeOp,
        ageValue: filterAgeValue,
        ageUnit: filterAgeUnit,
      });
      if (matchedIds.length === 0) {
        return {
          data: [],
          meta: { total: 0, page: pageNum, limit: limitNum, totalPages: 0 },
        };
      }
      where.id = { in: matchedIds };
    }

    // Build include object - optimize by selecting only needed fields
    const includeObj: Prisma.ProductInclude = {};
    if (include.includes('category')) {
      includeObj.category = {
        select: {
          id: true,
          name: true,
          code: true,
        },
      };
    }
    if (include.includes('brand')) {
      includeObj.brand = {
        select: {
          id: true,
          name: true,
        },
      };
    }
        if (include.includes('unit')) {
      includeObj.unit = {
        select: { id: true, name: true },
      };
    }
    if (include.includes('size')) {
      includeObj.size = {
        select: { id: true, name: true },
      };
    }
    if (include.includes('color')) {
      includeObj.color = {
        select: { id: true, name: true },
      };
    }
    if (include.includes('subCategory')) {
      includeObj.subCategory = {
        select: { id: true, code: true, name: true },
      };
    }
    if (include.includes('supplier')) {
      includeObj.supplier = {
        select: { id: true, name: true, supplierCode: true },
      };
    }
    if (include.includes('stock')) {
      includeObj.productStocks = {
        select: {
          id: true,
          warehouseId: true,
          branchId: true,
          quantityAvailable: true,
          quantityReserved: true,
          quantityDamaged: true,
          warehouse: {
            select: {
              id: true,
              code: true,
              name: true,
              type: true,
              scope: true,
              outletId: true,
            },
          },
          branch: {
            select: {
              id: true,
              name: true,
              code: true,
            },
          },
        },
      };
    }

    // Determine sort field
    let orderBy: Prisma.ProductOrderByWithRelationInput;
    if (sort === 'price') {
      // IGDERP-385: price lives on tier rows, so the page is resolved by a
      // rank0-price join below instead of a product column.
      orderBy = { name: order };
    } else if (sort === 'createdAt') {
      orderBy = { createdAt: order };
    } else if (sort === 'stock') {
      // For stock sorting, we'll need to use a different approach
      // For now, sort by name
      orderBy = { name: order };
    } else {
      orderBy = { name: order };
    }

    // Pivot rework: tier ladder is served on every list row — always include.
    includeObj.tierPrices = {
      include: { tier: { select: { id: true, code: true, name: true, level: true } } },
    };

    let products, total;
    try {
      if (sort === 'price') {
        // Two-phase price sort: matching ids (all filters applied) → rank0
        // price map → ordered page → hydrate.
        const idRows = await this.prisma.product.findMany({ where, select: { id: true } });
        const ids = idRows.map((r) => r.id);
        total = ids.length;
        let priceById = new Map<string, number>();
        if (ids.length) {
          const priceRows = await this.prisma.$queryRaw<Array<{ product_id: string; price: number }>>`
            SELECT ptp.product_id, MAX(ptp.price)::float8 AS price
            FROM product_tier_prices ptp
            JOIN customer_tiers ct ON ct.id = ptp.tier_id
            WHERE ct.level = 0 AND ct.deleted_at IS NULL AND ptp.product_id = ANY(${ids})
            GROUP BY ptp.product_id
          `;
          priceById = new Map((priceRows ?? []).map((r) => [String(r.product_id), Number(r.price)]));
        }
        const dir = order === 'desc' ? -1 : 1;
        const orderedIds = ids
          .slice()
          .sort((a, b) => ((priceById.get(a) ?? 0) - (priceById.get(b) ?? 0)) * dir)
          .slice(skip, skip + limitNum);
        const hydrated = orderedIds.length
          ? await this.prisma.product.findMany({ where: { id: { in: orderedIds } }, include: includeObj })
          : [];
        const byId = new Map(hydrated.map((p: any) => [p.id, p]));
        products = orderedIds.map((id) => byId.get(id)).filter(Boolean) as any[];
      } else {
        [products, total] = await Promise.all([
          this.prisma.product.findMany({
            where,
            skip,
            take: limitNum,
            orderBy,
            include: includeObj,
          }),
          this.prisma.product.count({ where }),
        ]);
      }
    } catch (error) {
      console.error('Database error in products.findAll:', error);
      throw error;
    }

    // IGDERP-392: exact-phrase hits float to the top of the fetched page.
    const rankedProducts = rankByPhrase(products, search, (p: any) => [
      p.name,
      p.sku,
      p.barcode,
    ]);

    try {
      const annotations = await this.buildListAnnotations(rankedProducts.map((p: any) => p.id));
      for (const p of rankedProducts as any[]) {
        p.memberPricing = this.tierPriceMapOf(p);
        p.warrantyByTier = this.warrantyMapOf(p);
      }
      return {
        data: ProductTransformer.transformMany(rankedProducts, include.includes('stock'), annotations),
        meta: {
          total,
          page: pageNum,
          limit: limitNum,
          totalPages: Math.ceil(total / limitNum),
        },
      };
    } catch (error) {
      console.error('Error transforming products:', error);
      throw error;
    }
  }

  /**
   * List-filter aggregation matching (perkiraan jumlah, total terjual, umur).
   * Resolves each active aggregation filter to a matching product id-set
   * scoped to the same base `where`, then intersects the sets.
   */
  private async matchAggregationFilters(
    baseWhere: Prisma.ProductWhereInput,
    filters: {
      stockOp?: 'gt' | 'lt' | 'eq';
      stockValue?: number;
      soldOp?: 'gt' | 'lt' | 'eq';
      soldValue?: number;
      ageOp?: 'gt' | 'lt' | 'eq';
      ageValue?: number;
      ageUnit?: 'days' | 'months' | 'years';
    },
  ): Promise<string[]> {
    let matched: Set<string> | null = null;
    const intersect = (ids: string[]) => {
      matched = matched === null ? new Set(ids) : new Set(ids.filter((id) => matched!.has(id)));
    };

    // Perkiraan jumlah: total quantityAvailable across all warehouses.
    // Products without any stock row count as 0.
    if (filters.stockOp !== undefined && filters.stockValue !== undefined) {
      const sums = await this.prisma.productStock.groupBy({
        by: ['productId'],
        where: { product: baseWhere },
        _sum: { quantityAvailable: true },
      });
      const sumById = new Map(sums.map((s) => [s.productId, Number(s._sum.quantityAvailable ?? 0)]));
      const candidates = await this.prisma.product.findMany({
        where: baseWhere,
        select: { id: true },
      });
      intersect(
        candidates
          .map((c) => c.id)
          .filter((id) => compareNumbers(sumById.get(id) ?? 0, filters.stockOp!, filters.stockValue!)),
      );
    }

    // Total unit terjual: all-time sum of sales item quantities (never sold = 0)
    if (filters.soldOp !== undefined && filters.soldValue !== undefined) {
      const sums = await this.prisma.salesTransactionItem.groupBy({
        by: ['productId'],
        where: { product: baseWhere },
        _sum: { quantity: true },
      });
      const soldById = new Map(sums.map((s) => [s.productId, Number(s._sum.quantity ?? 0)]));
      const candidates = await this.prisma.product.findMany({
        where: baseWhere,
        select: { id: true },
      });
      intersect(
        candidates
          .map((c) => c.id)
          .filter((id) => compareNumbers(soldById.get(id) ?? 0, filters.soldOp!, filters.soldValue!)),
      );
    }

    // Umur produk: days since last restock (latest IN movement; falls back to
    // product createdAt when the product was never restocked)
    if (filters.ageOp !== undefined && filters.ageValue !== undefined) {
      const days = toDays(filters.ageValue, filters.ageUnit ?? 'days');
      const [candidates, lastIns] = await Promise.all([
        this.prisma.product.findMany({ where: baseWhere, select: { id: true, createdAt: true } }),
        this.prisma.stockMovement.groupBy({
          by: ['productId'],
          where: { movementType: 'IN', product: baseWhere },
          _max: { createdAt: true },
        }),
      ]);
      const lastInById = new Map(lastIns.map((r) => [r.productId, r._max.createdAt]));
      const now = Date.now();
      intersect(
        candidates
          .filter((c) => {
            const last = lastInById.get(c.id) ?? c.createdAt;
            const ageDays = (now - new Date(last).getTime()) / 86400000;
            return compareNumbers(ageDays, filters.ageOp!, days, true);
          })
          .map((c) => c.id),
      );
    }

    return matched === null ? [] : [...matched];
  }

  /**
   * Build per-row list annotations (IGDERP-310: totalSold, restock bounds,
   * windowed sales for the velocity class, and purchase-modal signals from
   * goods receipts) for the current page. Rendered by the transformer so the
   * FE table can show class/modal/umur/usia/nilai columns.
   */
  private async buildListAnnotations(productIds: string[]): Promise<Map<string, ProductListAnnotations>> {
    const annotations = new Map<string, ProductListAnnotations>();
    if (productIds.length === 0) return annotations;
    for (const id of productIds) annotations.set(id, emptyAnnotations());
    const now = Date.now();
    const d90 = new Date(now - 90 * 86400000);
    const d30 = new Date(now - 30 * 86400000);
    const d7 = new Date(now - 7 * 86400000);
    const [soldSums, inBounds, sold90, sold30, sold7, lastSales, purchases] = await Promise.all([
      this.prisma.salesTransactionItem.groupBy({
        by: ['productId'],
        where: { productId: { in: productIds } },
        _sum: { quantity: true },
      }),
      this.prisma.stockMovement.groupBy({
        by: ['productId'],
        where: { productId: { in: productIds }, movementType: 'IN' },
        _max: { createdAt: true },
        _min: { createdAt: true },
      }),
      this.prisma.salesTransactionItem.groupBy({
        by: ['productId'],
        where: { productId: { in: productIds }, createdAt: { gte: d90 } },
        _sum: { quantity: true },
      }),
      this.prisma.salesTransactionItem.groupBy({
        by: ['productId'],
        where: { productId: { in: productIds }, createdAt: { gte: d30 } },
        _sum: { quantity: true },
      }),
      this.prisma.salesTransactionItem.groupBy({
        by: ['productId'],
        where: { productId: { in: productIds }, createdAt: { gte: d7 } },
        _sum: { quantity: true },
      }),
      this.prisma.salesTransactionItem.groupBy({
        by: ['productId'],
        where: { productId: { in: productIds } },
        _max: { createdAt: true },
      }),
      this.buildPurchaseStats(productIds),
    ]);
    for (const s of soldSums) {
      annotations.get(s.productId)!.totalSold = Number(s._sum.quantity ?? 0);
    }
    for (const r of inBounds) {
      annotations.get(r.productId)!.lastRestockAt = r._max?.createdAt ?? null;
      annotations.get(r.productId)!.firstStockAt = r._min?.createdAt ?? null;
    }
    for (const s of sold90) {
      annotations.get(s.productId)!.sold90d = Number(s._sum.quantity ?? 0);
    }
    for (const s of sold30) {
      annotations.get(s.productId)!.sold30d = Number(s._sum.quantity ?? 0);
    }
    for (const s of sold7) {
      annotations.get(s.productId)!.sold7d = Number(s._sum.quantity ?? 0);
    }
    for (const r of lastSales) {
      annotations.get(r.productId)!.lastSaleAt = r._max?.createdAt ?? null;
    }
    for (const [id, p] of purchases) {
      const ann = annotations.get(id)!;
      ann.lastPurchaseAt = p.lastDate;
      ann.lastPurchasePrice = p.lastPrice;
      ann.avgPurchasePrice = p.avgPrice;
    }
    return annotations;
  }

  /**
   * Purchase-modal signals per product from goods receipts (IGDERP-310):
   * weighted-average unit price (modal purata) plus the latest receipt's
   * unit price + date (modal terakhir). Products with no receipt history are
   * absent from the map and fall back to costPrice at presentation.
   * Degrades to empty on query failure (e.g. table missing pre-migration).
   */
  private async buildPurchaseStats(
    productIds: string[],
  ): Promise<Map<string, { avgPrice: number | null; lastPrice: number | null; lastDate: Date | null }>> {
    const stats = new Map<string, { avgPrice: number | null; lastPrice: number | null; lastDate: Date | null }>();
    if (productIds.length === 0) return stats;
    let rows: Array<{ product_id: string; avg_price: number | null; last_price: number | null; last_date: Date | null }>;
    try {
      rows = await this.prisma.$queryRaw<
        Array<{ product_id: string; avg_price: number | null; last_price: number | null; last_date: Date | null }>
      >`
        SELECT a.product_id,
          (a.total_value / NULLIF(a.total_qty, 0))::float8 AS avg_price,
          l.unit_price::float8 AS last_price,
          l.last_date
        FROM (
          SELECT product_id,
            SUM(quantity_accepted * unit_price) AS total_value,
            SUM(quantity_accepted) AS total_qty
          FROM goods_receipt_items
          WHERE product_id = ANY(${productIds})
          GROUP BY product_id
        ) a
        LEFT JOIN (
          SELECT DISTINCT ON (gri.product_id)
            gri.product_id,
            gri.unit_price,
            gr.receipt_date AS last_date
          FROM goods_receipt_items gri
          JOIN goods_receipts gr ON gr.id = gri.goods_receipt_id
          WHERE gri.product_id = ANY(${productIds})
          ORDER BY gri.product_id, gr.receipt_date DESC, gri.created_at DESC
        ) l ON l.product_id = a.product_id
      `;
    } catch (error) {
      console.warn('buildPurchaseStats degraded (no purchase signals):', (error as Error)?.message || error);
      return stats;
    }
    for (const r of rows || []) {
      stats.set(r.product_id, {
        avgPrice: r.avg_price !== null && r.avg_price !== undefined ? Number(r.avg_price) : null,
        lastPrice: r.last_price !== null && r.last_price !== undefined ? Number(r.last_price) : null,
        lastDate: r.last_date ? new Date(r.last_date) : null,
      });
    }
    return stats;
  }

  /**
   * Find product by ID with relations
   * @param id - Product ID
   * @param includeStock - Whether to include stock summary
   * @returns Product detail
   */
  async findById(id: string, includeStock: boolean = true): Promise<TransformedProduct> {
    const product = await this.prisma.product.findUnique({
      where: { id },
      include: {
        category: true,
        subCategory: {
          select: {
            id: true,
            name: true,
            code: true,
          },
        },
        brand: true,
                unit: { select: { id: true, name: true } },
        size: { select: { id: true, name: true } },
        color: { select: { id: true, name: true } },
        productGrade: { select: { id: true, code: true, name: true } },
        supplier: {
          select: {
            id: true,
            name: true,
            supplierCode: true,
          },
        },
        productStocks: includeStock
          ? {
              include: {
                warehouse: {
                  select: {
                    id: true,
                    code: true,
                    name: true,
                    type: true,
                    scope: true,
                    outletId: true,
                  },
                },
                branch: {
                  select: {
                    id: true,
                    name: true,
                    code: true,
                  },
                },
              },
            }
          : false,
        tierPrices: { include: { tier: { select: { id: true, code: true, name: true, level: true } } } },
      },
    });

    if (!product) {
      throw new NotFoundException('Product not found');
    }
    (product as any).memberPricing = this.tierPriceMapOf(product);
    (product as any).warrantyByTier = this.warrantyMapOf(product);

    return ProductTransformer.transform(product, includeStock);
  }

  /**
   * Get product sales statistics (total sold, total revenue)
   * Includes both sales transactions and service order usage
   * @param id - Product ID
   * @returns Sales statistics
   */
  async getProductSalesStats(id: string): Promise<{
    totalSold: number;
    totalRevenue: number;
    totalUsedInService: number;
    totalServiceRevenue: number;
    totalReturned: number;
    totalReturnedRevenue: number;
  }> {
    // Get ALL sales items that were ever sold (including those later returned)
    // This includes completed/paid transactions, even if they were later voided/cancelled
    // We need to check the transaction status at the time of sale, not current status
    // Since we can't track historical status, we'll count all completed/paid transactions
    // and separately count void/cancelled transactions
    
    // Get all items from completed/paid transactions (regardless of current status)
    // This represents all items that were ever sold
    const allSoldItems = await this.prisma.salesTransactionItem.findMany({
      where: {
        productId: id,
        transaction: {
          OR: [
            { status: 'completed' },
            { paymentStatus: 'paid' },
          ],
        },
      },
      select: {
        quantity: true,
        unitPrice: true,
        transaction: {
          select: {
            status: true,
          },
        },
      },
    });

    // Get items from void/cancelled transactions (returns)
    const returnedItems = allSoldItems.filter((item) =>
      ['void', 'cancelled'].includes(item.transaction.status),
    );

    // Total sold = all items that were ever sold (from active + returned transactions)
    const totalSold = allSoldItems.reduce((sum, item) => sum + Number(item.quantity || 0), 0);
    const totalRevenue = allSoldItems.reduce(
      (sum, item) => sum + Number(item.quantity || 0) * Number(item.unitPrice || 0),
      0,
    );

    // Total returned = items from void/cancelled transactions
    const totalReturned = returnedItems.reduce((sum, item) => sum + Number(item.quantity || 0), 0);
    const totalReturnedRevenue = returnedItems.reduce(
      (sum, item) => sum + Number(item.quantity || 0) * Number(item.unitPrice || 0),
      0,
    );

    // Get from service orders (parts used)
    const serviceParts = await this.prisma.servicePartsUsed.findMany({
      where: {
        productId: id,
        serviceOrder: {
          status: {
            in: ['completed', 'delivered'], // Only count completed/delivered service orders
          },
        },
      },
      select: {
        quantity: true,
        unitPrice: true,
      },
    });

    const totalUsedInService = serviceParts.reduce((sum, item) => sum + Number(item.quantity || 0), 0);
    const totalServiceRevenue = serviceParts.reduce(
      (sum, item) => sum + Number(item.quantity || 0) * Number(item.unitPrice || 0),
      0,
    );

    // Net sold = total sold - total returned
    // This gives us the actual quantity still "sold" (not returned)
    const netSold = totalSold - totalReturned;
    const netRevenue = totalRevenue - totalReturnedRevenue;

    return {
      totalSold: netSold, // Net sold (total ever sold minus returns)
      totalRevenue: netRevenue, // Net revenue (total revenue minus returns)
      totalUsedInService,
      totalServiceRevenue,
      totalReturned,
      totalReturnedRevenue,
    };
  }

  /**
   * Pivot rework: single place that turns tier-price input into validated
   * pivot rows. Accepts tier ids or codes (legacy), numbers or {price}
   * objects; {discount} shapes and unknown tiers are errors, never stored.
   * Empty/zero/blank values are skipped (sparse rows = fallback sellingPrice).
   * memberPricing field name is kept for API compat (now tier-id keyed).
   */
  private async resolveTierPriceWrite(
    memberPricingInput: Record<string, any> | null | undefined,
    warrantyInput: Record<string, any> | null | undefined,
    fallbackSellingPrice = 0,
  ): Promise<{ rows: Array<{ tierId: string; price: number; warrantyDays?: number }>; prices: Record<string, number>; ranked: RankedTier[] }> {
    const combined: Record<string, any> = {};
    for (const [k, v] of Object.entries(memberPricingInput ?? {})) {
      combined[k] = typeof v === 'object' && v !== null ? { ...v } : { price: v };
    }
    for (const [k, v] of Object.entries(warrantyInput ?? {})) {
      if (v === '' || v === null || v === undefined) continue;
      const cur = combined[k];
      // Warranty-only tier: materialize with the selling-price snapshot
      // (same rule as the pivot backfill — behavior-identical to fallback).
      if (typeof cur === 'object' && cur !== null) {
        if (cur.price === undefined) cur.price = fallbackSellingPrice;
        cur.warrantyDays = v;
      } else combined[k] = { price: cur ?? fallbackSellingPrice, warrantyDays: v };
    }
    const liveTiers = await this.prisma.customerTier.findMany({
      where: { isActive: true, deletedAt: null },
      orderBy: { level: 'asc' },
    });
    const ranked = rankTiers(liveTiers as any[]);
    const { rows, errors } = normalizeTierPrices(combined, ranked);
    if (errors.length) throw new BadRequestException(errors.join('; '));
    const prices = Object.fromEntries(rows.map((r) => [r.tierId, r.price]));
    const ladder = ladderErrors(prices, ranked);
    if (ladder.length) throw new BadRequestException(ladder.join('; '));
    return { rows, prices, ranked };
  }

  private async replaceTierPrices(
    productId: string,
    rows: Array<{ tierId: string; price: number; warrantyDays?: number }>,
  ): Promise<void> {
    if (!(this.prisma as any).productTierPrice) return; // mock/test client
    await this.prisma.$transaction([
      this.prisma.productTierPrice.deleteMany({ where: { productId } }),
      ...(rows.length
        ? [
            this.prisma.productTierPrice.createMany({
              data: rows.map((r) => ({
                productId,
                tierId: r.tierId,
                price: r.price,
                warrantyDays: r.warrantyDays ?? null,
              })),
            }),
          ]
        : []),
    ]);
  }

  /** API-compat memberPricing map ({tierId: {price}}) sourced from pivot rows. */
  private tierPriceMapOf(product: any): Record<string, { price: number }> {
    return toTierPriceMap(
      (product?.tierPrices ?? []).map((r: any) => ({ tierId: r.tierId ?? r.tier?.id, price: Number(r.price) })),
    );
  }

  /** API-compat warranty map ({tierId: days}) sourced from pivot rows. */
  private warrantyMapOf(product: any): Record<string, number> {
    const out: Record<string, number> = {};
    for (const r of product?.tierPrices ?? []) {
      const id = r.tierId ?? r.tier?.id;
      if (id && r.warrantyDays !== null && r.warrantyDays !== undefined) out[String(id)] = Number(r.warrantyDays);
    }
    return out;
  }

  /**
   * Create new product
   * @param createProductDto - Product creation data
   * @param _userId - User ID who created this product (for audit trail)
   * @returns Created product
   */
  async create(createProductDto: CreateProductDto, _userId: string): Promise<TransformedProduct> {
    // Generate SKU if not provided
    let sku = createProductDto.sku;
    if (!sku) {
      sku = await this.generateSKU();
    } else {
      // Check SKU uniqueness
      const existing = await this.prisma.product.findUnique({
        where: { sku },
      });
      if (existing) {
        throw new ConflictException('SKU already exists');
      }
    }

    // Validate barcode if provided (IGDERP-309: 12-digit numeric scheme)
    if (createProductDto.barcode) {
      this.assertBarcodeFormat(createProductDto.barcode);
      await this.validateBarcode(createProductDto.barcode);
    }

    // Validate category exists
    const category = await this.prisma.category.findUnique({
      where: { id: createProductDto.categoryId },
    });
    if (!category) {
      throw new NotFoundException('Category not found');
    }

    // Validate brand if provided
    if (createProductDto.brandId) {
      const brand = await this.prisma.brand.findUnique({
        where: { id: createProductDto.brandId },
      });
      if (!brand) {
        throw new NotFoundException('Brand not found');
      }
    }

    // IGDERP-333: validate global grade (must exist, active — no category scoping)
    let gradeName: string | null = null;
    const gradeId = (createProductDto as any).gradeId || null;
    if (gradeId) {
      gradeName = await this.resolveGradeName(gradeId);
    }

    // IGDERP-385: prices live only in product_tier_prices. Legacy callers may
    // still send sellingPrice/minSellingPrice (PO quick-add, old importers) —
    // those are translated into USER/SILVER rows, never stored on the product.
    const legacySelling = Number((createProductDto as any).sellingPrice ?? 0);
    const legacyMin = Number((createProductDto as any).minSellingPrice ?? 0);

    // Warning: Selling price < cost price (not error, just warning)
    if (legacySelling > 0 && legacySelling < createProductDto.costPrice) {
      console.warn(
        `Warning: Product ${sku} has selling price (${legacySelling}) less than cost price (${createProductDto.costPrice})`,
      );
    }

    const hasTierInput =
      (createProductDto.memberPricing && typeof createProductDto.memberPricing === 'object' && Object.keys(createProductDto.memberPricing).length > 0) ||
      ((createProductDto as any).warrantyByTier && typeof (createProductDto as any).warrantyByTier === 'object' && Object.keys((createProductDto as any).warrantyByTier).length > 0);
    let tierWrite: { rows: Array<{ tierId: string; price: number; warrantyDays?: number }>; prices: Record<string, number>; ranked: RankedTier[] } | null = null;
    if (hasTierInput) {
      tierWrite = await this.resolveTierPriceWrite(
        createProductDto.memberPricing,
        (createProductDto as any).warrantyByTier,
        legacySelling,
      );
    } else if (legacySelling > 0 || legacyMin > 0) {
      const liveTiers = (await (this.prisma as any).customerTier?.findMany?.({
        where: { isActive: true, deletedAt: null },
        orderBy: { level: 'asc' },
      })) ?? [];
      const ranked = rankTiers(liveTiers);
      const legacyPrices: Record<string, number> = {};
      if (legacySelling > 0 && ranked[0]) legacyPrices[ranked[0].id] = legacySelling;
      if (legacyMin > 0 && ranked[1]) legacyPrices[ranked[1].id] = legacyMin;
      const normalized = normalizeTierPrices(legacyPrices, liveTiers);
      if (normalized.errors.length) {
        throw new BadRequestException(normalized.errors.join('; '));
      }
      tierWrite = {
        rows: normalized.rows,
        prices: Object.fromEntries(normalized.rows.map((r) => [r.tierId, r.price])),
        ranked,
      };
    }

    // IGDERP-195 (PROD-003 data check): minimum price above selling price is
    // invalid data — reject instead of storing it (legacy pair only).
    if (legacyMin > 0 && legacyMin > legacySelling) {
      throw new BadRequestException(
        `Harga jual minimum (${legacyMin}) tidak boleh lebih besar dari harga jual (${legacySelling})`,
      );
    }

    // Prepare product data
    const productData: any = {
      sku,
      barcode: createProductDto.barcode || (await this.generateBarcode()),
      name: createProductDto.name,
      printedName: createProductDto.printedName || null,
      description: createProductDto.description || null,
      categoryId: createProductDto.categoryId,
      subCategoryId: createProductDto.subCategoryId || null,
      brandId: createProductDto.brandId || null,
      supplierId: createProductDto.supplierId || null,
      costPrice: createProductDto.costPrice,
      unitId: createProductDto.unitId,
      sizeId: createProductDto.sizeId || null,
      colorId: createProductDto.colorId || null,
      lengthCm: createProductDto.lengthCm ? new Prisma.Decimal(createProductDto.lengthCm) : null,
      widthCm: createProductDto.widthCm ? new Prisma.Decimal(createProductDto.widthCm) : null,
      heightCm: createProductDto.heightCm ? new Prisma.Decimal(createProductDto.heightCm) : null,
      weightGrams: createProductDto.weightGrams ? new Prisma.Decimal(createProductDto.weightGrams) : null,
      packageWeightGrams: createProductDto.packageWeightGrams ? new Prisma.Decimal(createProductDto.packageWeightGrams) : null,
      isActive: createProductDto.isActive !== undefined ? createProductDto.isActive : true,
      isService: createProductDto.isService !== undefined ? createProductDto.isService : false,
      trackSerial: createProductDto.trackSerial || false,
      trackBatch: createProductDto.trackBatch || false,
      trackExpiry: createProductDto.trackExpiry || false,
      expiryReturnLimitDays: createProductDto.expiryReturnLimitDays || null,
      grade: gradeName ?? (createProductDto as any).grade ?? null,
      gradeId: gradeId,
      images: createProductDto.images || null,
    };

    // Create product
    const product = await this.prisma.product.create({
      data: productData,
      include: {
        category: true,
        brand: true,
        productStocks: true,
        productGrade: { select: { id: true, code: true, name: true } },
        tierPrices: { include: { tier: { select: { id: true, code: true, name: true, level: true } } } },
      },
    });
    if (tierWrite && (tierWrite.rows.length > 0 || hasTierInput)) {
      await this.replaceTierPrices(product.id, tierWrite.rows);
      (product as any).tierPrices = tierWrite.rows.map((r) => ({ tierId: r.tierId, price: r.price, warrantyDays: r.warrantyDays ?? null }));
      (product as any).memberPricing = this.tierPriceMapOf(product);
      (product as any).warrantyByTier = this.warrantyMapOf(product);
      return ProductTransformer.transform(product);
    }
    (product as any).memberPricing = this.tierPriceMapOf(product);
    (product as any).warrantyByTier = this.warrantyMapOf(product);

    return ProductTransformer.transform(product);
  }

  /**
   * Update product
   * @param id - Product ID
   * @param updateProductDto - Product update data
   * @param _userId - User ID who updated this product (for audit trail)
   * @returns Updated product
   */
  async update(
    id: string,
    updateProductDto: UpdateProductDto,
    _userId: string,
  ): Promise<TransformedProduct> {
    const product = await this.prisma.product.findUnique({
      where: { id },
    });

    if (!product) {
      throw new NotFoundException('Product not found');
    }

    // Check SKU uniqueness if updating
    if (updateProductDto.sku && updateProductDto.sku !== product.sku) {
      const existing = await this.prisma.product.findUnique({
        where: { sku: updateProductDto.sku },
      });
      if (existing) {
        throw new ConflictException('SKU already exists');
      }
    }

    // Validate barcode if updating (IGDERP-309: changed values must fit the 12-digit scheme)
    if (updateProductDto.barcode && updateProductDto.barcode !== product.barcode) {
      this.assertBarcodeFormat(updateProductDto.barcode);
      await this.validateBarcode(updateProductDto.barcode, id);
    }

    if (updateProductDto.categoryId) {
      const category = await this.prisma.category.findUnique({
        where: { id: updateProductDto.categoryId },
      });
      if (!category) {
        throw new NotFoundException('Category not found');
      }
    }

    // Validate brand if updating
    if (updateProductDto.brandId !== undefined) {
      if (updateProductDto.brandId) {
        const brand = await this.prisma.brand.findUnique({
          where: { id: updateProductDto.brandId },
        });
        if (!brand) {
          throw new NotFoundException('Brand not found');
        }
      }
    }

    // Prepare update data
    const updateData: any = {};

    // IGDERP-333: validate global grade (category changes no longer invalidate it)
    if ((updateProductDto as any).gradeId !== undefined) {
      const nextGradeId = (updateProductDto as any).gradeId || null;
      if (nextGradeId) {
        const gradeName = await this.resolveGradeName(nextGradeId);
        updateData.gradeId = nextGradeId;
        updateData.grade = gradeName;
      } else {
        updateData.gradeId = null;
      }
    }

    if (updateProductDto.sku !== undefined) {
      updateData.sku = updateProductDto.sku;
    }
    if (updateProductDto.barcode !== undefined) {
      updateData.barcode = updateProductDto.barcode || null;
    }
    if (updateProductDto.name !== undefined) {
      updateData.name = updateProductDto.name;
    }
    if (updateProductDto.printedName !== undefined) {
      updateData.printedName = updateProductDto.printedName || null;
    }
    if (updateProductDto.description !== undefined) {
      updateData.description = updateProductDto.description || null;
    }
    if (updateProductDto.categoryId !== undefined) {
      updateData.categoryId = updateProductDto.categoryId;
    }
    if (updateProductDto.subCategoryId !== undefined) {
      updateData.subCategoryId = updateProductDto.subCategoryId || null;
    }
    if (updateProductDto.brandId !== undefined) {
      updateData.brandId = updateProductDto.brandId || null;
    }
    if (updateProductDto.supplierId !== undefined) {
      updateData.supplierId = updateProductDto.supplierId || null;
    }
    if (updateProductDto.costPrice !== undefined) {
      updateData.costPrice = updateProductDto.costPrice;
    }
    // IGDERP-385: price columns are gone — updates flow into tier rows only.
    {
      const effSelling =
        updateProductDto.sellingPrice !== undefined
          ? Number(updateProductDto.sellingPrice)
          : null;
      const effMin =
        updateProductDto.minSellingPrice !== undefined
          ? Number(updateProductDto.minSellingPrice || 0)
          : null;
      if (effSelling !== null && effMin !== null && effMin > 0 && effMin > effSelling) {
        throw new BadRequestException(
          `Harga jual minimum (${effMin}) tidak boleh lebih besar dari harga jual (${effSelling})`,
        );
      }
    }
    if (updateProductDto.unitId !== undefined) {
      updateData.unitId = updateProductDto.unitId;
    }
    if (updateProductDto.trackSerial !== undefined) {
      updateData.trackSerial = updateProductDto.trackSerial;
    }
    if (updateProductDto.trackBatch !== undefined) {
      updateData.trackBatch = updateProductDto.trackBatch;
    }
    // IGDERP-385: tier input present (even empty) replaces the pivot rows.
    // Legacy sellingPrice/minSellingPrice input (PO quick-add, old clients)
    // merges into the existing rows as USER/SILVER overrides.
    const hasTierInput =
      updateProductDto.memberPricing !== undefined || (updateProductDto as any).warrantyByTier !== undefined;
    let tierWrite: { rows: Array<{ tierId: string; price: number; warrantyDays?: number }>; prices: Record<string, number>; ranked: RankedTier[] } | null = null;
    if (hasTierInput) {
      tierWrite = await this.resolveTierPriceWrite(
        updateProductDto.memberPricing ?? null,
        (updateProductDto as any).warrantyByTier ?? null,
        Number((updateProductDto as any).sellingPrice ?? 0),
      );
    } else if (
      Number((updateProductDto as any).sellingPrice ?? 0) > 0 ||
      Number((updateProductDto as any).minSellingPrice ?? 0) > 0
    ) {
      const liveTiers = (await (this.prisma as any).customerTier?.findMany?.({
        where: { isActive: true, deletedAt: null },
        orderBy: { level: 'asc' },
      })) ?? [];
      const ranked = rankTiers(liveTiers);
      const existingRows = (await (this.prisma as any).productTierPrice?.findMany?.({
        where: { productId: id },
      })) ?? [];
      const byTier = new Map<string, number>(
        existingRows.map((r: any) => [String(r.tierId), Number(r.price)]),
      );
      const legacySelling = Number((updateProductDto as any).sellingPrice ?? 0);
      const legacyMin = Number((updateProductDto as any).minSellingPrice ?? 0);
      if (legacySelling > 0 && ranked[0]) byTier.set(ranked[0].id, legacySelling);
      if (legacyMin > 0 && ranked[1]) byTier.set(ranked[1].id, legacyMin);
      const rows = [...byTier.entries()].map(([tierId, price]) => ({ tierId, price }));
      tierWrite = {
        rows,
        prices: Object.fromEntries(rows.map((r) => [r.tierId, r.price])),
        ranked,
      };
    }
    if (updateProductDto.images !== undefined) {
      updateData.images = updateProductDto.images || null;
    }
    if (updateProductDto.sizeId !== undefined) {
      updateData.sizeId = updateProductDto.sizeId || null;
    }
    if (updateProductDto.colorId !== undefined) {
      updateData.colorId = updateProductDto.colorId || null;
    }
    if (updateProductDto.lengthCm !== undefined) {
      updateData.lengthCm = updateProductDto.lengthCm ? new Prisma.Decimal(updateProductDto.lengthCm) : null;
    }
    if (updateProductDto.widthCm !== undefined) {
      updateData.widthCm = updateProductDto.widthCm ? new Prisma.Decimal(updateProductDto.widthCm) : null;
    }
    if (updateProductDto.heightCm !== undefined) {
      updateData.heightCm = updateProductDto.heightCm ? new Prisma.Decimal(updateProductDto.heightCm) : null;
    }
    if (updateProductDto.weightGrams !== undefined) {
      updateData.weightGrams = updateProductDto.weightGrams ? new Prisma.Decimal(updateProductDto.weightGrams) : null;
    }
    if (updateProductDto.packageWeightGrams !== undefined) {
      updateData.packageWeightGrams = updateProductDto.packageWeightGrams ? new Prisma.Decimal(updateProductDto.packageWeightGrams) : null;
    }
    if (updateProductDto.isActive !== undefined) {
      updateData.isActive = updateProductDto.isActive;
    }
    if (updateProductDto.isService !== undefined) {
      updateData.isService = updateProductDto.isService;
    }
    if (updateProductDto.trackExpiry !== undefined) {
      updateData.trackExpiry = updateProductDto.trackExpiry;
    }
    if (updateProductDto.expiryReturnLimitDays !== undefined) {
      updateData.expiryReturnLimitDays = updateProductDto.expiryReturnLimitDays || null;
    }
    if ((updateProductDto as any).grade !== undefined) {
      updateData.grade = (updateProductDto as any).grade || null;
      // Legacy free-text grade set explicitly clears the scoped link
      if (updateData.gradeId === undefined) {
        updateData.gradeId = null;
      }
    }

    // Update product
    const updatedProduct = await this.prisma.product.update({
      where: { id },
      data: updateData,
      include: {
        category: true,
        brand: true,
        productGrade: { select: { id: true, code: true, name: true } },
        tierPrices: { include: { tier: { select: { id: true, code: true, name: true, level: true } } } },
        productStocks: {
          include: {
            warehouse: {
              select: {
                id: true,
                code: true,
                name: true,
                type: true,
                scope: true,
                outletId: true,
              },
            },
            branch: {
              select: {
                id: true,
                name: true,
                code: true,
              },
            },
          },
        },
      },
    });

    if (tierWrite && (tierWrite.rows.length > 0 || hasTierInput)) {
      await this.replaceTierPrices(id, tierWrite.rows);
      (updatedProduct as any).tierPrices = tierWrite.rows.map((r) => ({ tierId: r.tierId, price: r.price, warrantyDays: r.warrantyDays ?? null }));
      (updatedProduct as any).memberPricing = this.tierPriceMapOf(updatedProduct);
      (updatedProduct as any).warrantyByTier = this.warrantyMapOf(updatedProduct);
      return ProductTransformer.transform(updatedProduct, true);
    }
    (updatedProduct as any).memberPricing = this.tierPriceMapOf(updatedProduct);
    (updatedProduct as any).warrantyByTier = this.warrantyMapOf(updatedProduct);
    return ProductTransformer.transform(updatedProduct, true);
  }

  /**
   * Soft delete product
   * @param id - Product ID
   * @param _userId - User ID who deleted this product (for audit trail)
   */
  async softDelete(id: string, _userId: string): Promise<void> {
    // Check if product can be deleted
    await this.checkStockBeforeDelete(id);

    // Soft delete
    await this.prisma.product.update({
      where: { id },
      data: {
        deletedAt: new Date(),
        isActive: false,
      },
    });
  }

  /**
   * Duplicate product with new SKU
   * @param id - Product ID to duplicate
   * @param _userId - User ID who duplicated this product (for audit trail)
   * @returns Duplicated product
   */
  async duplicate(id: string, _userId: string): Promise<TransformedProduct> {
    const originalProduct = await this.prisma.product.findUnique({
      where: { id },
      include: {
        category: true,
        brand: true,
        tierPrices: true,
      },
    });

    if (!originalProduct) {
      throw new NotFoundException('Product not found');
    }

    // Generate new SKU
    const newSku = await this.generateSKU();

    // Prepare duplicate data
    const duplicateData: any = {
      sku: newSku,
      barcode: await this.generateBarcode(), // Fresh lifetime barcode (must be unique)
      name: `${originalProduct.name} (Copy)`,
      description: originalProduct.description,
      categoryId: originalProduct.categoryId,
      brandId: originalProduct.brandId,
      costPrice: originalProduct.costPrice,
      unitId: originalProduct.unitId,
      isActive: true,
      trackSerial: originalProduct.trackSerial,
      trackBatch: originalProduct.trackBatch,
      images: originalProduct.images,
    };

    // Copy optional fields
    // Note: size, color, weightGrams, isService are not all in Prisma Product schema
    // They are kept in DTO for future use but not saved to Product table directly

    // Create duplicated product
    const duplicatedProduct = await this.prisma.product.create({
      data: duplicateData,
      include: {
        category: true,
        brand: true,
        productStocks: true,
        tierPrices: { include: { tier: { select: { id: true, code: true, name: true, level: true } } } },
      },
    });
    const sourceRows = (originalProduct as any).tierPrices ?? [];
    if (sourceRows.length) {
      const copied = sourceRows.map((r: any) => ({ tierId: r.tierId, price: Number(r.price), warrantyDays: r.warrantyDays ?? undefined }));
      await this.replaceTierPrices(duplicatedProduct.id, copied);
      (duplicatedProduct as any).tierPrices = copied.map(
        (r: { tierId: string; price: number; warrantyDays?: number }) => ({ ...r, warrantyDays: r.warrantyDays ?? null }),
      );
      (duplicatedProduct as any).memberPricing = this.tierPriceMapOf(duplicatedProduct);
      (duplicatedProduct as any).warrantyByTier = this.warrantyMapOf(duplicatedProduct);
      return ProductTransformer.transform(duplicatedProduct);
    }
    (duplicatedProduct as any).memberPricing = this.tierPriceMapOf(duplicatedProduct);
    (duplicatedProduct as any).warrantyByTier = this.warrantyMapOf(duplicatedProduct);

    return ProductTransformer.transform(duplicatedProduct);
  }

  /**
   * Get stock across all branches
   * @param id - Product ID
   * @returns Stock summary
   */
  async getStock(id: string) {
    const product = await this.prisma.product.findUnique({
      where: { id },
    });

    if (!product) {
      throw new NotFoundException('Product not found');
    }

    return this.calculateStockSummary(id);
  }

  /**
   * Get product activity history (stock movements, sales, service usage, etc.)
   * @param productId - Product ID
   * @param page - Page number
   * @param limit - Items per page
   * @returns Activity history with pagination
   */
  async getActivityHistory(productId: string, page: number = 1, limit: number = 3) {
    const skip = (page - 1) * limit;

    // Get stock movements
    const stockMovements = await this.prisma.stockMovement.findMany({
      where: { productId },
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        productId: true,
        movementType: true,
        referenceType: true,
        referenceId: true,
        quantityChange: true,
        quantityBefore: true,
        quantityAfter: true,
        notes: true,
        createdAt: true,
        createdBy: true,
        branch: {
          select: {
            id: true,
            name: true,
            code: true,
          },
        },
      },
    });

    // Get sales transactions
    const salesItems = await this.prisma.salesTransactionItem.findMany({
      where: { productId },
      include: {
        transaction: {
          select: {
            id: true,
            transactionNumber: true,
            status: true,
            createdAt: true,
            branch: {
              select: {
                id: true,
                name: true,
                code: true,
              },
            },
          },
        },
      },
      orderBy: { createdAt: 'desc' },
    });

    // Get service parts usage
    const serviceParts = await this.prisma.servicePartsUsed.findMany({
      where: { productId },
      include: {
        serviceOrder: {
          select: {
            id: true,
            serviceNumber: true,
            status: true,
            createdAt: true,
            branch: {
              select: {
                id: true,
                name: true,
                code: true,
              },
            },
          },
        },
      },
      orderBy: { createdAt: 'desc' },
    });

    // Combine all activities
    const allActivities: any[] = [];

    // Add stock movements
    stockMovements.forEach((movement) => {
      const qtyChange = movement.quantityChange.toNumber();
      let activityType = '';
      let description = '';

      switch (movement.movementType) {
        case 'IN':
          activityType = 'STOCK_IN';
          description = `Penambahan stok: +${Math.abs(qtyChange)} unit`;
          break;
        case 'OUT':
          activityType = 'STOCK_OUT';
          description = `Penggunaan stok: -${Math.abs(qtyChange)} unit`;
          break;
        case 'TRANSFER':
          activityType = 'STOCK_TRANSFER';
          description = `Pemindahan stok: ${qtyChange > 0 ? '+' : ''}${qtyChange} unit`;
          break;
        case 'ADJUSTMENT':
          activityType = 'STOCK_ADJUSTMENT';
          description = `Penyesuaian stok: ${qtyChange > 0 ? '+' : ''}${qtyChange} unit`;
          break;
        default:
          activityType = 'STOCK_CHANGE';
          description = `Perubahan stok: ${qtyChange > 0 ? '+' : ''}${qtyChange} unit`;
      }

      if (movement.referenceType) {
        description += ` (${movement.referenceType})`;
      }

      allActivities.push({
        id: movement.id,
        type: activityType,
        description,
        branch: movement.branch,
        quantityBefore: movement.quantityBefore.toNumber(),
        quantityAfter: movement.quantityAfter.toNumber(),
        quantityChange: qtyChange,
        referenceType: movement.referenceType,
        referenceId: movement.referenceId,
        notes: movement.notes,
        createdAt: movement.createdAt,
        createdBy: movement.createdBy,
      });
    });

    // Add sales transactions - get stock movement data for quantityBefore/After
    for (const item of salesItems) {
      const qty = item.quantity.toNumber();
      const price = item.unitPrice.toNumber();
      const status = item.transaction.status;
      
      // Find related stock movement for this transaction
      const relatedMovement = stockMovements.find(
        (m) => m.referenceType === 'SALE' && m.referenceId === item.transaction.id
      );
      
      allActivities.push({
        id: `sales-${item.id}`,
        type: status === 'completed' ? 'SALES' : status === 'void' || status === 'cancelled' ? 'SALES_RETURN' : 'SALES_PENDING',
        description: status === 'completed' 
          ? `Terjual: ${qty} unit (${item.transaction.transactionNumber})`
          : status === 'void' || status === 'cancelled'
          ? `Retur penjualan: ${qty} unit (${item.transaction.transactionNumber})`
          : `Penjualan pending: ${qty} unit (${item.transaction.transactionNumber})`,
        branch: item.transaction.branch,
        quantityBefore: relatedMovement ? relatedMovement.quantityBefore.toNumber() : undefined,
        quantityAfter: relatedMovement ? relatedMovement.quantityAfter.toNumber() : undefined,
        quantityChange: status === 'void' || status === 'cancelled' ? qty : -qty,
        referenceType: 'SALES_TRANSACTION',
        referenceId: item.transaction.id,
        notes: `Total: ${this.formatCurrency(qty * price)}`,
        createdAt: item.transaction.createdAt,
        createdBy: null,
      });
    }

    // Add service parts usage - get stock movement data for quantityBefore/After
    for (const part of serviceParts) {
      const qty = part.quantity.toNumber();
      const price = part.unitPrice.toNumber();
      const status = part.serviceOrder.status;
      
      // Find related stock movement for this service order
      // Service parts create stock movements with referenceType='SERVICE' and notes containing serviceNumber
      const relatedMovement = stockMovements.find(
        (m) => m.referenceType === 'SERVICE' && 
        m.productId === productId &&
        m.notes?.includes(part.serviceOrder.serviceNumber)
      );
      
      allActivities.push({
        id: `service-${part.id}`,
        type: status === 'completed' || status === 'delivered' ? 'SERVICE_USAGE' : 'SERVICE_USAGE_PENDING',
        description: `Digunakan untuk service: ${qty} unit (${part.serviceOrder.serviceNumber})`,
        branch: part.serviceOrder.branch,
        quantityBefore: relatedMovement ? relatedMovement.quantityBefore.toNumber() : undefined,
        quantityAfter: relatedMovement ? relatedMovement.quantityAfter.toNumber() : undefined,
        quantityChange: -qty,
        referenceType: 'SERVICE_ORDER',
        referenceId: part.serviceOrder.id,
        notes: `Total: ${this.formatCurrency(qty * price)}`,
        createdAt: part.serviceOrder.createdAt,
        createdBy: null,
      });
    }

    // Sort by date (newest first) and paginate
    allActivities.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    const total = allActivities.length;
    const paginatedActivities = allActivities.slice(skip, skip + limit);

    return {
      data: paginatedActivities,
      meta: {
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  // Helper function for currency formatting
  private formatCurrency(amount: number): string {
    return new Intl.NumberFormat('id-ID', {
      style: 'currency',
      currency: 'IDR',
      minimumFractionDigits: 0,
    }).format(amount);
  }

  /**
   * Get overall product statistics from entire database
   * IGDERP-310: Nilai Stok uses the purchase-based modal (weighted-average
   * goods-receipt price, falling back to costPrice when a product has no
   * receipt history); also returns summed Harga Reguler (sellingPrice) and
   * Harga Silver (minSellingPrice) across active products for the Produk
   * Aktif card.
   * @returns Product statistics (total, stock value, low stock count, active count)
   */
  async getStatistics() {
    // Get all products (not paginated)
    const allProducts = await this.prisma.product.findMany({
      where: {
        deletedAt: null, // Only active products
      },
      include: {
        productStocks: {
          select: {
            quantityAvailable: true,
            quantityReserved: true,
            minStock: true,
          },
        },
      },
    });

    // Purchase-based modal per product (weighted-average receipt price) for
    // the Nilai Stok figure; falls back to costPrice per product when absent.
    // Degrades to the legacy costPrice loop on query failure.
    let avgModalById = new Map<string, number>();
    try {
      const rows = await this.prisma.$queryRaw<Array<{ product_id: string; avg_price: number | null }>>`
        SELECT product_id,
          (SUM(quantity_accepted * unit_price) / NULLIF(SUM(quantity_accepted), 0))::float8 AS avg_price
        FROM goods_receipt_items
        GROUP BY product_id
      `;
      for (const r of rows || []) {
        if (r.avg_price !== null && r.avg_price !== undefined) {
          avgModalById.set(r.product_id, Number(r.avg_price));
        }
      }
    } catch (error) {
      console.warn('getStatistics degraded (costPrice-based stock value):', (error as Error)?.message || error);
    }

    // Summed Harga Reguler + Harga Silver across active products (Produk Aktif
    // card). IGDERP-385: summed from tier rows (rank0 / rank1).
    let sumRegular = 0;
    let sumSilver = 0;
    try {
      const priceRows = await this.prisma.$queryRaw<Array<{ level: number; total: number }>>`
        SELECT ct.level, SUM(ptp.price)::float8 AS total
        FROM product_tier_prices ptp
        JOIN customer_tiers ct ON ct.id = ptp.tier_id
        JOIN products p ON p.id = ptp.product_id
        WHERE ct.deleted_at IS NULL AND p.deleted_at IS NULL
          AND p.is_active = true AND ct.level IN (0, 1)
        GROUP BY ct.level
      `;
      for (const row of priceRows ?? []) {
        if (Number(row.level) === 0) sumRegular = Number(row.total ?? 0);
        if (Number(row.level) === 1) sumSilver = Number(row.total ?? 0);
      }
    } catch (error) {
      console.warn('getStatistics price split degraded:', (error as Error)?.message || error);
    }

    // Calculate statistics
    const totalProducts = allProducts.length;
    let totalStockValue = 0;
    let lowStockCount = 0;
    let activeCount = 0;

    for (const product of allProducts) {
      // Calculate total stock for this product
      const totalStock = product.productStocks.reduce(
        (sum, stock) => sum + stock.quantityAvailable.toNumber() - stock.quantityReserved.toNumber(),
        0,
      );

      // Add to total stock value (purchase-based modal, fallback cost price)
      const effModal = avgModalById.get(product.id) ?? product.costPrice.toNumber();
      totalStockValue += effModal * totalStock;

      // Check if low stock (minStock is in ProductStock, use the minimum minStock across all branches)
      const minStocks = product.productStocks
        .map((stock) => stock.minStock?.toNumber() || 0)
        .filter((min) => min > 0);
      const minStock = minStocks.length > 0 ? Math.min(...minStocks) : 0;
      
      if (totalStock < minStock) {
        lowStockCount++;
      }

      // Count active products
      if (product.isActive) {
        activeCount++;
      }
    }

    return {
      total: totalProducts,
      totalStockValue,
      lowStockCount,
      activeCount,
      sumRegular,
      sumSilver,
    };
  }

  /**
   * Export products to CSV
   * @param _query - List products query parameters (not used, exports all products)
   * @returns CSV string
   */
  async exportToCSV(_query: ListProductsDto): Promise<string> {
    // Get all products (no pagination for export) with all relations
    const products = await this.prisma.product.findMany({
      where: {
        deletedAt: null,
      },
      include: {
        category: true,
        subCategory: true,
        brand: true,
                unit: { select: { id: true, name: true } },
        size: { select: { id: true, name: true } },
        color: { select: { id: true, name: true } },
        productGrade: { select: { id: true, code: true, name: true } },
        supplier: {
          select: {
            id: true,
            name: true,
          },
        },
        tierPrices: { include: { tier: { select: { id: true, code: true } } } },
        productStocks: {
          include: {
            warehouse: {
              select: {
                id: true,
                code: true,
                name: true,
                type: true,
                scope: true,
                outletId: true,
              },
            },
            branch: {
              select: {
                id: true,
                name: true,
                code: true,
              },
            },
          },
        },
      },
    });
    const data = products;

    // CSV Headers - sesuai dengan example_import_produk.csv
    const headers = [
      'Barcode',
      'Kode Ref',
      'Nama Produk',
      'Nama Tercetak',
      'Satuan',
      'Kategori',
      'Sub Kategori',
      'Merek',
      'Ukuran',
      'Warna',
      'Panjang(cm)',
      'Lebar(cm)',
      'Tinggi(cm)',
      'Berat Barang (gram)',
      'Berat Paket (gram)',
      'Harga Jual',
      'Diskon',
      'Harga Diskon',
      'Harga Jual Minimum',
      'Jasa(Y/N)',
      'SN(1)/Bahan(2)',
      'Menggunakan No Batch(Y/N)',
      'Menggunakan Tgl Kadaluarsa(Y/N)',
      'Batas Retur Kadaluarsa',
      'Harga Modal',
      'Supplier',
      'Stok IGD Jember - Spare Part - IGD Group MWH',
      'Stok IGD Kalisat - Spare Part - IGD Kalisat - Spare Part',
      'Stok IGD Jember - Spare Part - IGD Jember - Spare Part',
      'Stok IGD Kalisat - Service - IGD Kalisat - Service',
      'IGD Jember - Spare Part - Harga Outlet',
      'IGD Jember - Spare Part - Diskon',
      'IGD Kalisat - Service - Harga Outlet',
      'IGD Kalisat - Service - Diskon',
      'IGD Kalisat - Spare Part - Harga Outlet',
      'IGD Kalisat - Spare Part - Diskon',
      'Platinum',
      'Gold',
      'Silver',
      'User',
      'Qty 1',
      'Harga Qty 1',
      'Qty 2',
      'Harga Qty 2',
      'Qty 3',
      'Harga Qty 3',
      'Qty 4',
      'Harga Qty 4',
      'Qty 5',
      'Harga Qty 5',
      'Qty 6',
      'Harga Qty 6',
      'Qty 7',
      'Harga Qty 7',
      'Qty 8',
      'Harga Qty 8',
      'Qty 9',
      'Harga Qty 9',
      'Qty 10',
      'Harga Qty 10',
    ];

    // Build CSV content (semicolon-separated)
    const csvLines = [headers.join(';')];

    // Get all branches for stock mapping (if needed in future)
    // const branches = await this.prisma.branch.findMany();

    for (const product of data) {
      // Pivot rework: tier prices + warranty from product_tier_prices.
      // No quantity-break pricing in the pivot (no writer ever produced qty
      // rows) — Qty columns export blank, same as rows that never had them.
      const tierRows = (product as any).tierPrices ?? [];
      const priceByCode = new Map<string, number>(
        tierRows.map((r: any) => [String(r.tier?.code ?? '').toUpperCase(), Number(r.price)] as [string, number]),
      );
      const tierPrice = (code: string) => {
        const v = priceByCode.get(code.toUpperCase());
        return v !== undefined && Number.isFinite(v) && v > 0 ? String(v) : '';
      };
      const platinum = tierPrice('platinum');
      const gold = tierPrice('gold');
      const silver = tierPrice('silver');
      const user = tierPrice('user');

      // Get stock per branch
      const branchStocks: Record<string, number> = {};
      product.productStocks.forEach((stock) => {
        const branchName = stock.branch?.name || stock.warehouse?.name || 'Gudang Pusat';
        branchStocks[branchName] = stock.quantityAvailable.toNumber() - stock.quantityReserved.toNumber();
      });

      // No quantity-break pricing in the pivot — export blank.
      const qtyPricing: Record<number, { qty: string; price: string }> = {};
      for (let i = 1; i <= 10; i++) {
        qtyPricing[i] = { qty: '', price: '' };
      }

      // Calculate effective price (selling price - discount)
      const priceView = priceViewFromTierRows((product as any).tierPrices);
      const discountPercent = (product as any).discountPercentage || 0;
      const effectivePrice = priceView.sellingPrice * (1 - discountPercent / 100);

      const row = [
        this.escapeCSV(product.barcode || '', ';'),
        this.escapeCSV(product.sku || '', ';'),
        this.escapeCSV(product.name || '', ';'),
        this.escapeCSV(product.printedName || product.name || '', ';'),
        product.unitId || '',
        product.category?.name || '',
        product.subCategory?.name || '',
        product.brand?.name || '',
        product.sizeId || '',
        product.colorId || '',
        product.lengthCm ? String(product.lengthCm.toNumber()) : '',
        product.widthCm ? String(product.widthCm.toNumber()) : '',
        product.heightCm ? String(product.heightCm.toNumber()) : '',
        product.weightGrams ? String(product.weightGrams.toNumber()) : '',
        product.packageWeightGrams ? String(product.packageWeightGrams.toNumber()) : '',
        priceView.sellingPrice ? String(priceView.sellingPrice) : '',
        discountPercent ? String(discountPercent) : '0',
        String(effectivePrice),
        priceView.minSellingPrice ? String(priceView.minSellingPrice) : '',
        product.isService ? 'Y' : 'N',
        product.trackSerial ? '1' : '2',
        product.trackBatch ? 'Y' : 'N',
        product.trackExpiry ? 'Y' : 'N',
        product.expiryReturnLimitDays ? String(product.expiryReturnLimitDays) : '0',
        product.costPrice ? String(product.costPrice.toNumber()) : '',
        product.supplier?.name || '',
        String(branchStocks['IGD Jember - Spare Part - IGD Group MWH'] || 0),
        String(branchStocks['IGD Kalisat - Spare Part - IGD Kalisat - Spare Part'] || 0),
        String(branchStocks['IGD Jember - Spare Part - IGD Jember - Spare Part'] || 0),
        String(branchStocks['IGD Kalisat - Service - IGD Kalisat - Service'] || 0),
        '', // IGD Jember - Spare Part - Harga Outlet (not in schema)
        '', // IGD Jember - Spare Part - Diskon (not in schema)
        '', // IGD Kalisat - Service - Harga Outlet (not in schema)
        '', // IGD Kalisat - Service - Diskon (not in schema)
        '', // IGD Kalisat - Spare Part - Harga Outlet (not in schema)
        '', // IGD Kalisat - Spare Part - Diskon (not in schema)
        platinum ? String(platinum) : '',
        gold ? String(gold) : '',
        silver ? String(silver) : '',
        user ? String(user) : '',
        qtyPricing[1].qty, qtyPricing[1].price,
        qtyPricing[2].qty, qtyPricing[2].price,
        qtyPricing[3].qty, qtyPricing[3].price,
        qtyPricing[4].qty, qtyPricing[4].price,
        qtyPricing[5].qty, qtyPricing[5].price,
        qtyPricing[6].qty, qtyPricing[6].price,
        qtyPricing[7].qty, qtyPricing[7].price,
        qtyPricing[8].qty, qtyPricing[8].price,
        qtyPricing[9].qty, qtyPricing[9].price,
        qtyPricing[10].qty, qtyPricing[10].price,
      ];
      csvLines.push(row.join(';'));
    }

    return csvLines.join('\n');
  }

  /**
   * Import products from CSV
   * @param csvContent - CSV file content
   * @param userId - User ID performing the import
   */
  async importFromCSV(csvContent: string, userId: string): Promise<{
    success: number;
    updated: number;
    created: number;
    failed: number;
    errors: Array<{ row: number; error: string }>;
  }> {
    const lines = csvContent.split('\n').filter((line) => line.trim());
    if (lines.length < 2) {
      throw new BadRequestException('CSV file is empty or invalid');
    }

    // Detect delimiter (semicolon or comma)
    const firstLine = lines[0];
    const isSemicolonDelimited = firstLine.includes(';') && firstLine.split(';').length > firstLine.split(',').length;
    const delimiter = isSemicolonDelimited ? ';' : ',';

    // Parse header
    const headers = this.parseCSVLine(lines[0], delimiter);
    const headerMap: Record<string, number> = {};
    headers.forEach((h, i) => {
      headerMap[h.toLowerCase().trim()] = i;
    });

    // Validate required headers (name in any language)
    const hasName = headerMap['nama produk'] !== undefined || headerMap['nama_produk'] !== undefined || headerMap['name'] !== undefined;
    
    if (!hasName) {
      throw new BadRequestException('Required column "Nama Produk" or "Name" not found in CSV');
    }

    const results = {
      success: 0,
      updated: 0,
      created: 0,
      failed: 0,
      errors: [] as Array<{ row: number; error: string }>,
    };

    // Get all categories and brands for lookup
    const categories = await this.prisma.category.findMany();
    const brands = await this.prisma.brand.findMany();
    const categoryMap = new Map(categories.map(c => [c.name.toLowerCase(), c.id]));
    const brandMap = new Map(brands.map(b => [b.name.toLowerCase(), b.id]));
    const allUnits = await this.prisma.unit.findMany({ where: { isActive: true } });
    const allSizes = await this.prisma.size.findMany({ where: { isActive: true } });
    const allColors = await this.prisma.color.findMany({ where: { isActive: true } });
    const unitMap = new Map(allUnits.map(u => [u.name.toLowerCase(), u.id]));
    const sizeMap = new Map(allSizes.map(s => [s.name.toLowerCase(), s.id]));
    const colorMap = new Map(allColors.map(c => [c.name.toLowerCase(), c.id]));

    // Process each row
    for (let i = 1; i < lines.length; i++) {
      const line = lines[i].trim();
      if (!line) continue;

      try {
        const values = this.parseCSVLine(line, delimiter);
        const rowData: any = {};
        headers.forEach((header, index) => {
          const value = values[index]?.trim() || '';
          rowData[header.toLowerCase().trim()] = value;
        });

        // Map CSV columns to DTO - support both Indonesian and English column names
        const productName = rowData['nama produk'] || rowData['nama_produk'] || rowData['name'] || '';
        if (!productName) {
          throw new BadRequestException('Nama Produk wajib diisi');
        }

        // Find or create category
        const categoryName = rowData['kategori'] || rowData['category'] || '';
        let categoryId: string | undefined;
        if (categoryName) {
          const categoryLower = categoryName.toLowerCase();
          categoryId = categoryMap.get(categoryLower);
          if (!categoryId) {
            // Try to find by partial match
            const foundCategory = categories.find(c => c.name.toLowerCase().includes(categoryLower) || categoryLower.includes(c.name.toLowerCase()));
            if (foundCategory) {
              categoryId = foundCategory.id;
            } else {
              // Auto-create category if not found
              const catCode = await this.generateCategoryCode(categoryName.trim());
              const newCat = await this.prisma.category.create({
                data: { name: categoryName.trim(), code: catCode },
              });
              categoryId = newCat.id;
              categories.push(newCat);
              categoryMap.set(categoryLower, newCat.id);
            }
          }
        }

        // Find or create brand (optional)
        let brandId: string | undefined;
        const brandName = rowData['merek'] || rowData['brand'] || '';
        if (brandName) {
          const brandLower = brandName.toLowerCase();
          brandId = brandMap.get(brandLower);
          if (!brandId) {
            const foundBrand = brands.find(b => b.name.toLowerCase().includes(brandLower) || brandLower.includes(b.name.toLowerCase()));
            if (foundBrand) {
              brandId = foundBrand.id;
            } else {
              // Auto-create brand if not found
              const brandCode = await this.generateBrandCode(brandName.trim());
              const newBrand = await this.prisma.brand.create({
                data: { name: brandName.trim(), code: brandCode },
              });
              brandId = newBrand.id;
              brands.push(newBrand);
              brandMap.set(brandLower, newBrand.id);
            }
          }
        }

        // Find or create sub category (optional)
        let subCategoryId: string | undefined;
        const subCategoryName = rowData['sub kategori'] || rowData['sub_kategori'] || rowData['subcategory'] || '';
        if (subCategoryName && categoryId) {
          const subCategoryLower = subCategoryName.toLowerCase();
          const foundSubCategory = categories.find(c => 
            c.parentCategoryId === categoryId && 
            (c.name.toLowerCase() === subCategoryLower || c.name.toLowerCase().includes(subCategoryLower))
          );
          if (foundSubCategory) {
            subCategoryId = foundSubCategory.id;
          } else {
            // Auto-create sub category under the parent
            const subCatCode = await this.generateCategoryCode(subCategoryName.trim());
            const newSubCat = await this.prisma.category.create({
              data: { name: subCategoryName.trim(), code: subCatCode, parentCategoryId: categoryId },
            });
            subCategoryId = newSubCat.id;
            categories.push(newSubCat);
          }
        }

        // Find supplier (optional) - lookup by name in the suppliers table
        let supplierId: string | undefined;
        const supplierName = rowData['supplier'] || '';
        if (supplierName) {
          const supplier = await this.prisma.supplier.findFirst({
            where: {
              name: { equals: supplierName, mode: 'insensitive' },
              deletedAt: null,
            },
          });
          if (supplier) {
            supplierId = supplier.id;
          }
        }

        const productData: any = {
          name: productName,
          printedName: rowData['nama tercetak'] || rowData['nama_tercetak'] || rowData['printed_name'] || productName,
          sku: rowData['kode ref'] || rowData['kode_ref'] || rowData['sku'] || undefined,
          barcode: rowData['barcode'] || undefined,
          categoryId: categoryId!,
          subCategoryId: subCategoryId || undefined,
          brandId: brandId || undefined,
          supplierId: supplierId || undefined,
          unitId: unitMap.get((rowData['satuan'] || rowData['unit'] || '').toLowerCase()) || undefined,
          sizeId: sizeMap.get((rowData['ukuran'] || rowData['size'] || '').toLowerCase()) || undefined,
          colorId: colorMap.get((rowData['warna'] || rowData['color'] || '').toLowerCase()) || undefined,
          lengthCm: rowData['panjang(cm)'] || rowData['panjang'] || rowData['length_cm'] ? parseFloat(rowData['panjang(cm)'] || rowData['panjang'] || rowData['length_cm']) || undefined : undefined,
          widthCm: rowData['lebar(cm)'] || rowData['lebar'] || rowData['width_cm'] ? parseFloat(rowData['lebar(cm)'] || rowData['lebar'] || rowData['width_cm']) || undefined : undefined,
          heightCm: rowData['tinggi(cm)'] || rowData['tinggi'] || rowData['height_cm'] ? parseFloat(rowData['tinggi(cm)'] || rowData['tinggi'] || rowData['height_cm']) || undefined : undefined,
          weightGrams: rowData['berat barang (gram)'] || rowData['berat_barang'] || rowData['weight_grams'] ? parseFloat(rowData['berat barang (gram)'] || rowData['berat_barang'] || rowData['weight_grams']) || undefined : undefined,
          packageWeightGrams: rowData['berat paket (gram)'] || rowData['berat_paket'] || rowData['package_weight_grams'] ? parseFloat(rowData['berat paket (gram)'] || rowData['berat_paket'] || rowData['package_weight_grams']) || undefined : undefined,
          costPrice: rowData['harga modal'] || rowData['harga_modal'] || rowData['cost_price'] ? parseFloat(rowData['harga modal'] || rowData['harga_modal'] || rowData['cost_price']) || 0 : 0,
          sellingPrice: rowData['harga jual'] || rowData['harga_jual'] || rowData['selling_price'] ? parseFloat(rowData['harga jual'] || rowData['harga_jual'] || rowData['selling_price']) || 0 : 0,
          minSellingPrice: rowData['harga jual minimum'] || rowData['harga_jual_minimum'] || rowData['min_selling_price'] ? parseFloat(rowData['harga jual minimum'] || rowData['harga_jual_minimum'] || rowData['min_selling_price']) || undefined : undefined,
          discountPercentage: rowData['diskon'] || rowData['discount'] ? parseFloat(rowData['diskon'] || rowData['discount']) || 0 : 0,
          description: rowData['deskripsi'] || rowData['description'] || undefined,
          isActive: true, // Default to active
          isService: rowData['jasa(y/n)'] || rowData['jasa'] ? (rowData['jasa(y/n)'] || rowData['jasa']).toUpperCase() === 'Y' : false,
          trackSerial: rowData['sn(1)/bahan(2)'] || rowData['sn'] ? (rowData['sn(1)/bahan(2)'] || rowData['sn']) === '1' : false,
          trackBatch: rowData['menggunakan no batch(y/n)'] || rowData['batch'] ? (rowData['menggunakan no batch(y/n)'] || rowData['batch']).toUpperCase() === 'Y' : false,
          trackExpiry: rowData['menggunakan tgl kadaluarsa(y/n)'] || rowData['expiry'] ? (rowData['menggunakan tgl kadaluarsa(y/n)'] || rowData['expiry']).toUpperCase() === 'Y' : false,
          expiryReturnLimitDays: rowData['batas retur kadaluarsa'] || rowData['expiry_return_limit'] ? parseInt(rowData['batas retur kadaluarsa'] || rowData['expiry_return_limit']) || undefined : undefined,
        };

        // Validate required fields
        if (!productData.categoryId) {
          throw new BadRequestException('Kategori wajib diisi');
        }
        if (!productData.costPrice || productData.costPrice <= 0) {
          throw new BadRequestException('Harga Modal wajib diisi dan harus lebih dari 0');
        }
        if (!productData.sellingPrice || productData.sellingPrice <= 0) {
          throw new BadRequestException('Harga Jual wajib diisi dan harus lebih dari 0');
        }

        // Check for duplicate - by SKU or barcode or name
        let existing = null;
        if (productData.sku) {
          existing = await this.prisma.product.findFirst({
            where: {
              sku: productData.sku,
              deletedAt: null,
            },
          });
        }
        if (!existing && productData.barcode) {
          existing = await this.prisma.product.findFirst({
            where: {
              barcode: productData.barcode,
              deletedAt: null,
            },
          });
        }
        if (!existing) {
          existing = await this.prisma.product.findFirst({
            where: {
              name: { equals: productData.name, mode: 'insensitive' },
              deletedAt: null,
            },
          });
        }

        if (existing) {
          // Update existing product
          await this.update(existing.id, productData, userId);
          results.updated++;
          results.success++;
        } else {
          // Create new product
          await this.create(productData, userId);
          results.created++;
          results.success++;
        }
      } catch (error: any) {
        results.failed++;
        results.errors.push({
          row: i + 1,
          error: error.message || 'Unknown error',
        });
      }
    }

    return results;
  }

  /**
   * Build the product XLSX import template (fixated: single Data sheet +
   * live anchor sheets, headers generated from current masters).
   */
  async buildProductImportTemplate(): Promise<Buffer> {
    const { buildProductImportTemplate } = require('../../shared/utils/product-import-template');
    const [tiers, branches, warehouses, categories, grades, brands, colors, units] = await Promise.all([
      this.prisma.customerTier.findMany({ where: { isActive: true }, orderBy: { level: 'asc' } }).catch(() => []),
      this.prisma.branch.findMany({ where: { isActive: true }, orderBy: { name: 'asc' } }).catch(() => []),
      this.prisma.warehouse.findMany({ where: { isActive: true }, orderBy: { name: 'asc' } }).catch(() => []),
      this.prisma.category.findMany({ where: { isActive: true }, orderBy: { name: 'asc' } }).catch(() => []),
      this.prisma.productGrade.findMany({ where: { isActive: true }, orderBy: { name: 'asc' } }).catch(() => []),
      this.prisma.brand.findMany({ orderBy: { name: 'asc' } }).catch(() => []),
      this.prisma.color.findMany({ where: { isActive: true }, orderBy: { name: 'asc' } }).catch(() => []),
      this.prisma.unit.findMany({ where: { isActive: true }, orderBy: { name: 'asc' } }).catch(() => []),
    ]);
    return buildProductImportTemplate({
      tiers: (tiers as any[]).map((t) => t.code),
      branches: (branches as any[]).map((b) => b.name),
      warehouses: (warehouses as any[]).map((w) => w.name),
      categories: (categories as any[]).map((c) => c.name),
      grades: (grades as any[]).map((g) => g.name),
      brands: (brands as any[]).map((b) => b.name),
      colors: (colors as any[]).map((c) => c.name),
      units: (units as any[]).map((u) => u.name),
    });
  }

  /**
   * Export all active non-deleted products to XLSX with headers byte-identical
   * to the import template (29 cols, exact order). Stock columns map by
   * warehouse name (case-insensitive): quantityAvailable number (0 when the
   * warehouse exists but has no stock row); labels with no warehouse match
   * export as blank (skipped on re-import). Re-uploading the exported file
   * yields 0 stock errors against the same DB.
   */
  async exportProductsToXlsx(): Promise<Buffer> {
    const {
      buildProductExportWorkbook,
    } = require('../../shared/utils/product-import-template');
    const [products, warehouses, tiers, branches] = await Promise.all([
      this.prisma.product.findMany({
        where: { deletedAt: null, isActive: true },
        include: {
          category: { select: { id: true, name: true } },
          brand: { select: { id: true, name: true } },
          unit: { select: { id: true, name: true } },
          size: { select: { id: true, name: true } },
          color: { select: { id: true, name: true } },
        productGrade: { select: { id: true, code: true, name: true } },
          supplier: { select: { id: true, name: true } },
          tierPrices: { include: { tier: { select: { id: true, code: true } } } },
          productStocks: {
            include: {
              warehouse: { select: { id: true, name: true } },
              branch: { select: { id: true, name: true } },
            },
          },
        },
        orderBy: { name: 'asc' },
      }),
      this.prisma.warehouse.findMany({ where: { isActive: true }, orderBy: { name: 'asc' } }),
      this.prisma.customerTier.findMany({ where: { isActive: true }, orderBy: { level: 'asc' } }).catch(() => []),
      this.prisma.branch.findMany({ where: { isActive: true }, orderBy: { name: 'asc' } }).catch(() => []),
    ]);
    const masters = {
      tiers: (tiers as any[]).map((t) => t.code),
      branches: (branches as any[]).map((b) => b.name),
      warehouses: (warehouses as any[]).map((w) => w.name),
    };
    const warehouseByName = new Map(
      (warehouses as any[]).map((w) => [String(w.name).toLowerCase(), w]),
    );
    const num = (v: any): number => {
      if (v === null || v === undefined || v === '') return 0;
      if (typeof v === 'number') return v;
      const n = Number(typeof v.toNumber === 'function' ? v.toNumber() : String(v));
      return Number.isFinite(n) ? n : 0;
    };
    const rows = (products as any[]).map((p) => {
      // Pivot rework: tier cells sourced from product_tier_prices.
      const priceByCode = new Map<string, number>();
      const warrantyByCode = new Map<string, number>();
      for (const r of (p.tierPrices ?? []) as any[]) {
        const code = String(r.tier?.code ?? '').toLowerCase();
        if (!code) continue;
        const pv = Number(r.price);
        if (Number.isFinite(pv) && pv > 0) priceByCode.set(code, pv);
        if (r.warrantyDays !== null && r.warrantyDays !== undefined) warrantyByCode.set(code, Number(r.warrantyDays));
      }
      const stockByWarehouseId = new Map(
        (p.productStocks || []).map((s: any) => [s.warehouseId, num(s.quantityAvailable)]),
      );
      const branchPriceByBranch = new Map(
        (p.productStocks || [])
          .filter((s: any) => s.branch?.name && s.branchPrice !== null && s.branchPrice !== undefined)
          .map((s: any) => [String(s.branch.name).toLowerCase(), num(s.branchPrice)]),
      );
      const rec: Record<string, any> = {
        Barcode: p.barcode ?? '',
        Item: p.name ?? '',
        'Nama Tercetak': p.printedName || p.name || '',
        Satuan: p.unit?.name || '',
        Kategori: p.category?.name || '',
        Grade: p.grade || '',
        Merek: p.brand?.name || '',
        Ukuran: p.size?.name || '',
        Warna: p.color?.name || '',
        'Harga Reguler': priceByCode.get('user') ?? 0,
        'Jasa(Y/N)': p.isService ? 'Y' : 'N',
        'SN(1)/Bahan(2)': p.trackSerial ? '1' : '2',
        'Harga Modal': num(p.costPrice),
        Supplier: p.supplier?.name || '',
      };
      for (const t of masters.tiers) rec[`Harga ${t}`] = priceByCode.get(String(t).toLowerCase()) ?? 0;
      for (const b of masters.branches) rec[`Harga ${b}`] = branchPriceByBranch.get(String(b).toLowerCase()) ?? 0;
      for (const t of masters.tiers) rec[`Masa Garansi ${t}`] = warrantyByCode.get(String(t).toLowerCase()) ?? 30;
      for (const w of masters.warehouses) {
        const wh = warehouseByName.get(String(w).toLowerCase());
        rec[`Stok ${w}`] = wh ? (stockByWarehouseId.get((wh as any).id) ?? 0) : '';
      }
      return rec;
    });
    return buildProductExportWorkbook(rows, masters);
  }

  /**
   * Preview a product XLSX import — READ-ONLY, no writes.
   * Resolves names to ids; unknown category/brand names are flagged for
   * auto-create at confirm time, unknown unit/size/color are row errors.
   */
  async previewProductImport(buffer: Buffer): Promise<{
    rows: any[];
    validCount: number;
    errorCount: number;
  }> {
    const {
      parseProductImportBuffer,
      parseProductImportNumber,
      buildProductImportHeaders,
      resolveProductImportMasters,
      readProductImportHeaderInfo,
      PRODUCT_STOCK_LABELS,
    } = require('../../shared/utils/product-import-template');
    const rawRows = await parseProductImportBuffer(buffer);

    const [categories, productGrades, brands, units, sizes, colors, warehouses, suppliers, liveTiers, liveBranches] = await Promise.all([
      this.prisma.category.findMany(),
      this.prisma.productGrade.findMany({ where: { isActive: true } }).catch(() => []),
      this.prisma.brand.findMany(),
      this.prisma.unit.findMany({ where: { isActive: true } }),
      this.prisma.size.findMany({ where: { isActive: true } }),
      this.prisma.color.findMany({ where: { isActive: true } }),
      this.prisma.warehouse.findMany({ where: { isActive: true } }),
      this.prisma.supplier.findMany({ where: { deletedAt: null } }),
      this.prisma.customerTier.findMany({ where: { isActive: true }, orderBy: { level: 'asc' } }).catch(() => []),
      this.prisma.branch.findMany({ where: { isActive: true }, orderBy: { name: 'asc' } }).catch(() => []),
    ]);
    // Stale-template hard stop: the uploaded headers must cover every
    // dynamic column the CURRENT masters generate (new tier/outlet/warehouse
    // after download => re-download). Unknown headers already failed in parse.
    {
      const liveMasters = resolveProductImportMasters({
        tiers: (liveTiers as any[]).map((t) => t.code),
        branches: (liveBranches as any[]).map((b) => b.name),
        warehouses: (warehouses as any[]).map((w) => w.name),
      });
      const expected = buildProductImportHeaders(liveMasters);
      const { headers: uploaded } = await readProductImportHeaderInfo(buffer);
      const normHeader = (s: string) =>
        String(s ?? '')
          .toLowerCase()
          .replace(/\(.*?\)/g, '')
          .replace(/[_\s*]+/g, '');
      const have = new Set(uploaded.map(normHeader));
      const missing = expected.filter((h: string) => !have.has(normHeader(h)));
      if (missing.length > 0) {
        const shown = missing.slice(0, 8).join(', ');
        const more = missing.length > 8 ? ` (+${missing.length - 8} kolom lain)` : '';
        throw new BadRequestException(
          `Template kedaluwarsa: ${missing.length} kolom master tidak ada di file (${shown}${more}). Unduh template terbaru dari menu Import lalu isi ulang.`,
        );
      }
    }
    const byName = (list: any[]) => new Map(list.map((e) => [String(e.name).toLowerCase(), e]));
    const categoryMap = byName(categories);
    const brandMap = byName(brands);
    const unitMap = byName(units);
    const sizeMap = byName(sizes);
    const colorMap = byName(colors);
    const warehouseMap = byName(warehouses);
    const supplierMap = byName(suppliers);

    // Bulk identity prefetch: ONE query for the whole file instead of two
    // findFirst calls per row (4896 rows ≈ 9.8k queries ≈ >100s → nginx 504).
    const existingProducts = await this.prisma.product.findMany({
      where: { deletedAt: null },
      select: { barcode: true, name: true },
    });
    const existingByBarcode = new Set<string>();
    const existingByName = new Set<string>();
    for (const p of existingProducts as any[]) {
      if (p?.barcode) existingByBarcode.add(String(p.barcode));
      if (p?.name) existingByName.add(String(p.name).trim().toLowerCase());
    }

    const rows: any[] = [];
    for (const raw of rawRows) {
      const errors: string[] = [];
      const name = raw.name?.trim() || '';
      if (!name) errors.push('Item (nama produk) wajib diisi');

      const sellingPrice = parseProductImportNumber(raw.sellingPriceRaw);
      if (sellingPrice === null || sellingPrice <= 0) errors.push('Harga Reguler wajib diisi dan harus lebih dari 0');
      const costPrice = parseProductImportNumber(raw.costPriceRaw);
      if (costPrice === null || costPrice <= 0) errors.push('Harga Modal wajib diisi dan harus lebih dari 0');

      // Category — anchor only (R8): must exist, never auto-create
      let categoryId: string | null = null;
      let categoryName: string | undefined;
      const willCreateCategory = false;
      if (raw.category) {
        const found = categoryMap.get(raw.category.toLowerCase());
        if (found) categoryId = found.id;
        else {
          categoryName = raw.category.trim();
          errors.push(`Kategori '${categoryName}' tidak dikenal — pilih dari master (tidak auto-create)`);
        }
      } else {
        errors.push('Kategori wajib diisi');
      }

      // Grade — anchor only (R8 over IGDERP-333 global master): must exist
      // in the global ProductGrade master, never auto-create from imports.
      let gradeId: string | null = null;
      let gradeName: string | undefined;
      if (raw.grade) {
        const g = String(raw.grade).trim();
        const found = (productGrades as any[]).find((x) => String(x.name).toLowerCase() === g.toLowerCase());
        if (found) {
          gradeId = found.id;
          gradeName = found.name;
        } else {
          gradeName = g;
          errors.push(`Grade '${g}' tidak dikenal — pilih dari master (tidak auto-create)`);
        }
      } else {
        errors.push('Grade wajib diisi');
      }

      // Brand — resolve or auto-create at confirm (optional)
      let brandId: string | null = null;
      let brandName: string | undefined;
      let willCreateBrand = false;
      if (raw.brand) {
        const found = brandMap.get(raw.brand.toLowerCase());
        if (found) brandId = found.id;
        else {
          brandName = raw.brand.trim();
          willCreateBrand = true;
        }
      }

      // Unit (mandatory red) / size — error if not found. Color auto-creates (R8).
      let unitId: string | undefined;
      let unitName: string | undefined;
      if (raw.unit) {
        const found = unitMap.get(raw.unit.toLowerCase());
        if (found) {
          unitId = found.id;
          unitName = found.name;
        } else errors.push(`Satuan '${raw.unit}' tidak ditemukan`);
      } else {
        errors.push('Satuan wajib diisi');
      }
      let sizeId: string | undefined;
      let sizeName: string | undefined;
      if (raw.size) {
        const found = sizeMap.get(raw.size.toLowerCase());
        if (found) {
          sizeId = found.id;
          sizeName = found.name;
        } else errors.push(`Ukuran '${raw.size}' tidak ditemukan`);
      }
      // Color — resolve or auto-create at confirm (R8, green header)
      let colorId: string | undefined;
      let colorName: string | undefined;
      let willCreateColor = false;
      if (raw.color) {
        const found = colorMap.get(raw.color.toLowerCase());
        if (found) {
          colorId = found.id;
          colorName = found.name;
        } else {
          colorName = raw.color.trim();
          willCreateColor = true;
        }
      }

      // Supplier — optional, null when not found (no error)
      let supplierId: string | null = null;
      let supplierName: string | undefined;
      if (raw.supplier) {
        const found = supplierMap.get(raw.supplier.toLowerCase());
        if (found) {
          supplierId = found.id;
          supplierName = found.name;
        }
      }

      // Per-tier selling prices (pivot rework): base `Harga Reguler` is the
      // rank0 input (D5); tier columns (SILVER+ / customs, plus legacy
      // Harga REGULAR → USER) resolve to tier ids. memberPricing stays on
      // the row keyed by tier id (API compat); confirm writes the pivot.
      // A filled tier column whose tier no longer exists is a row error.
      const ranked = rankTiers(liveTiers as any[]);
      const tierByCode = new Map(ranked.map((t) => [String(t.code).toLowerCase(), t]));
      const tierCells: Record<string, any> = {};
      for (const [code, v] of Object.entries(raw.tierPricesRaw ?? {})) {
        const c = String(code).toLowerCase() === 'regular' ? 'user' : String(code).toLowerCase();
        if (tierCells[c] === undefined) tierCells[c] = v;
      }
      for (const [code, v] of [
        ['platinum', raw.platinumRaw],
        ['gold', raw.goldRaw],
        ['silver', raw.silverRaw],
        ['user', raw.userRaw],
      ] as Array<[string, any]>) {
        if ((tierCells[code] === undefined || tierCells[code] === '') && v !== '' && v !== null && v !== undefined) {
          tierCells[code] = v;
        }
      }
      const tierInput: Record<string, any> = {};
      for (const [code, v] of Object.entries(tierCells)) {
        const c = String(code).toLowerCase() === 'regular' ? 'user' : String(code).toLowerCase();
        const t = tierByCode.get(c);
        tierInput[t ? t.id : code] = v;
      }
      const { rows: tierRows, errors: tierErrs } = normalizeTierPrices(tierInput, ranked);
      errors.push(...tierErrs);
      // Rank0 defaults to the base Harga Reguler (explicit tier cell wins).
      if (ranked[0] && sellingPrice !== null && !tierRows.some((r) => r.tierId === ranked[0].id)) {
        tierRows.push({ tierId: ranked[0].id, price: sellingPrice });
      }
      const memberPricing = toTierPriceMap(tierRows);
      errors.push(
        ...ladderErrors(Object.fromEntries(tierRows.map((r) => [r.tierId, r.price])), ranked),
      );

      // Per-tier warranty days (IGDERP-359 v3, optional, integer days >= 0).
      // Blank = no value (30d fallback at transaction). Deleted-tier fill = error.
      const warrantyByTier: Record<string, number> = {};
      for (const [tier, rawDays] of Object.entries(raw.warrantyDaysRaw ?? {})) {
        const code = String(tier).toLowerCase() === 'regular' ? 'user' : String(tier).toLowerCase();
        const t = tierByCode.get(code);
        const empty = rawDays === '' || rawDays === null || rawDays === undefined;
        if (!t) {
          if (!empty) {
            errors.push(`Tier '${tier}' tidak dikenal — tier mungkin sudah dihapus, unduh template terbaru dari menu Import`);
          }
          continue;
        }
        if (empty) continue;
        const n = parseProductImportNumber(rawDays);
        if (n === null || !Number.isInteger(n) || n < 0) {
          errors.push(`Masa Garansi ${code.toUpperCase()} harus berupa hari >= 0`);
          continue;
        }
        warrantyByTier[t.id] = n;
      }

      // Unknown `Harga {X}` guard: a priced column matching neither a live
      // tier nor a live branch is almost certainly a typo — fail loudly
      // instead of silently ignoring the column.
      {
        const normName = (s: string) =>
          String(s ?? '')
            .toLowerCase()
            .replace(/\(.*?\)/g, '')
            .replace(/[_\s*]+/g, '');
        const tierNorm = new Set((liveTiers as any[]).map((t) => normName(t.code)));
        const branchNorm = new Set((liveBranches as any[]).map((b) => normName(b.name)));
        for (const label of Object.keys(raw.branchPricesRaw ?? {})) {
          const rest = normName(label).replace(/^harga/, '');
          if (!tierNorm.has(rest) && !branchNorm.has(rest)) {
            errors.push(`Kolom '${label}' tidak dikenal — periksa nama tier/outlet atau unduh template terbaru`);
          }
        }
      }

      // Per-warehouse opening stocks — stock columns whose label has no DB
      // warehouse match are SKIPPED (no error, no stock entry). Blank cells
      // on matched warehouses default to 0 (the downloaded template ships
      // unfilled stock blank); only non-numeric or negative values error.
      // Both legacy static labels and dynamic `Stok {Warehouse}` headers
      // from the fixated template are accepted here.
      const stocks: Array<{ warehouseId: string; warehouseName: string; quantity: number }> = [];
      const seenStockLabels = new Set<string>();
      for (const label of PRODUCT_STOCK_LABELS as string[]) {
        const wh = warehouseMap.get(label.toLowerCase());
        if (!wh || seenStockLabels.has(label)) continue;
        seenStockLabels.add(label);
        const qtyRaw = raw.stocksRaw[label];
        if (qtyRaw === '' || qtyRaw === null || qtyRaw === undefined) {
          stocks.push({ warehouseId: wh.id, warehouseName: wh.name, quantity: 0 });
          continue;
        }
        const qty = parseProductImportNumber(qtyRaw);
        if (qty === null || qty < 0) {
          errors.push(`Stok '${label}' wajib diisi angka >= 0`);
          continue;
        }
        stocks.push({ warehouseId: wh.id, warehouseName: wh.name, quantity: qty });
      }
      for (const [label, qtyRaw] of Object.entries(raw.stocksRaw ?? {})) {
        if (seenStockLabels.has(label)) continue;
        const wh = warehouseMap.get(String(label).toLowerCase());
        if (!wh) {
          // Also match dynamic `Stok {Warehouse}` headers by warehouse name.
          const m = /^stok\s+(.+)$/i.exec(String(label));
          const byWhName = m ? warehouseMap.get(m[1].toLowerCase()) : undefined;
          if (!byWhName) continue;
          if (qtyRaw === '' || qtyRaw === null || qtyRaw === undefined) {
            stocks.push({ warehouseId: (byWhName as any).id, warehouseName: (byWhName as any).name, quantity: 0 });
            continue;
          }
          const qty = parseProductImportNumber(qtyRaw);
          if (qty === null || qty < 0) {
            errors.push(`Stok '${label}' wajib diisi angka >= 0`);
            continue;
          }
          stocks.push({ warehouseId: (byWhName as any).id, warehouseName: (byWhName as any).name, quantity: qty });
          continue;
        }
        if (qtyRaw === '' || qtyRaw === null || qtyRaw === undefined) {
          stocks.push({ warehouseId: wh.id, warehouseName: wh.name, quantity: 0 });
          continue;
        }
        const qty = parseProductImportNumber(qtyRaw);
        if (qty === null || qty < 0) {
          errors.push(`Stok '${label}' wajib diisi angka >= 0`);
          continue;
        }
        stocks.push({ warehouseId: wh.id, warehouseName: wh.name, quantity: qty });
      }

      // Identity check (read-only): barcode first, then name insensitive.
      // Prefetched maps — the previous per-row findFirst pair cost ~20ms/row,
      // so a 4900-row preview ran >100s and nginx cut it at its 60s
      // proxy_read_timeout (surfacing as a bogus "File tidak valid" toast).
      let action: 'create' | 'update' = 'create';
      if (raw.barcode && existingByBarcode.has(raw.barcode)) action = 'update';
      if (action === 'create' && name && existingByName.has(name.trim().toLowerCase())) {
        action = 'update';
      }

      rows.push({
        rowNumbers: [raw.rowNumber],
        barcode: raw.barcode,
        name,
        printedName: raw.printedName?.trim() || name || undefined,
        categoryId,
        categoryName,
        willCreateCategory,
        brandId: brandId ?? undefined,
        brandName,
        willCreateBrand,
        unitId,
        unitName,
        sizeId,
        sizeName,
        colorId,
        colorName,
        willCreateColor,
        gradeId,
        grade: (gradeName ?? raw.grade?.trim()) || undefined,
        sellingPrice: sellingPrice ?? undefined,
        costPrice: costPrice ?? undefined,
        isService: String(raw.isServiceRaw ?? '').trim().toUpperCase() === 'Y',
        trackSerial: String(raw.trackSerialRaw ?? '').trim() === '1',
        supplierId: supplierId ?? undefined,
        supplierName,
        memberPricing,
        warrantyByTier,
        stocks,
        action,
        errors,
      });
    }

    return {
      rows,
      validCount: rows.filter((r) => r.errors.length === 0).length,
      errorCount: rows.filter((r) => r.errors.length > 0).length,
    };
  }

  /**
   * Confirm a previewed product XLSX import — creates/updates products via the
   * existing create()/update() paths, then upserts per-warehouse stocks.
   * Stocks are re-validated here the same way as preview (required numeric
   * >= 0 only for template stock columns matching a current warehouse;
   * unmatched labels are skipped); any violation fails that row before
   * any write for it (never partial). duplicateMode 'skip' leaves existing
   * products (barcode→name) untouched and counts them as skipped.
   */
  async confirmProductImport(
    dto: { fileName: string; rows: any[]; duplicateMode?: 'overwrite' | 'skip' },
    userId: string,
  ): Promise<{
    created: number;
    updated: number;
    skipped: number;
    failed: number;
    errors: Array<{ row: string; error: string }>;
    productIds: string[];
  }> {
    const { PRODUCT_STOCK_LABELS: CONFIRM_STOCK_LABELS } = require('../../shared/utils/product-import-template');
    // IGDERP-384 follow-up: the template and preview only ever consider ACTIVE
    // warehouses, so the stock-coverage guard must too. Querying every row
    // (inactive legacy duplicates included — prod still carries two disabled
    // JBR-*-BD rows) demanded a stock entry the file could not possibly have,
    // failing all 4901 rows with "Stok 'Stok IGD Jember SLS - Bad' wajib diisi".
    const warehouses = await this.prisma.warehouse.findMany({ where: { isActive: true } });
    const warehouseByName = new Map(
      (warehouses as any[]).map((w) => [String(w.name).toLowerCase(), w]),
    );
    const warehouseById = new Map((warehouses as any[]).map((w) => [w.id, w]));
    const duplicateMode = dto.duplicateMode ?? 'overwrite';
    const result = { created: 0, updated: 0, skipped: 0, failed: 0, errors: [] as Array<{ row: string; error: string }>, productIds: [] as string[] };
    // IGDERP-324 import follow-up: shared resolve cache + capacity for rack reconcile.
    const importRackCache = new Map<string, { categoryId: string | null; prefix3: string | null; gradeDisplay: string | null; productGradeId: string | null }>();
    const importRackCapacity = await rackDefaultCapacity(this.prisma as any);

    for (const row of dto.rows) {
      const label = row.rowNumbers ? `baris ${row.rowNumbers.join(',')}` : `produk '${row.name}'`;
      try {
        if (!row.name) throw new BadRequestException('Nama produk wajib diisi');
        if (!row.sellingPrice || row.sellingPrice <= 0) throw new BadRequestException('Harga Reguler wajib > 0');
        if (!row.costPrice || row.costPrice <= 0) throw new BadRequestException('Harga Modal wajib > 0');

        // Identity: barcode first, then name insensitive
        let existing: any = null;
        if (row.barcode) {
          existing = await this.prisma.product.findFirst({
            where: { barcode: row.barcode, deletedAt: null },
          });
        }
        if (!existing) {
          existing = await this.prisma.product.findFirst({
            where: { name: { equals: row.name, mode: 'insensitive' }, deletedAt: null },
          });
        }
        if (existing && duplicateMode === 'skip') {
          result.skipped++;
          continue;
        }

        // Re-validate opening stocks the same way as preview (before any
        // write for this row): required numeric >= 0 only for template
        // stock columns that match a current warehouse; unmatched labels
        // are skipped.
        for (const s of row.stocks || []) {
          if (!s || !warehouseById.get(s.warehouseId)) {
            throw new BadRequestException(`Gudang tidak dikenal (id: ${s?.warehouseId})`);
          }
        }
        const stocksByWarehouse = new Map((row.stocks || []).map((s: any) => [s?.warehouseId, s]));
        for (const stockLabel of CONFIRM_STOCK_LABELS as string[]) {
          const wh = warehouseByName.get(stockLabel.toLowerCase());
          if (!wh) continue;
          const qty = (stocksByWarehouse.get(wh.id) as any)?.quantity;
          if (typeof qty !== 'number' || !Number.isFinite(qty) || qty < 0) {
            throw new BadRequestException(`Stok '${stockLabel}' wajib diisi angka >= 0`);
          }
        }
        // Live-warehouse enforcement (stale-row guard): every current
        // warehouse must have a stock entry, even when the confirm payload
        // was previewed before a warehouse was added.
        for (const wh of warehouses as any[]) {
          const qty = (stocksByWarehouse.get(wh.id) as any)?.quantity;
          if (typeof qty !== 'number' || !Number.isFinite(qty) || qty < 0) {
            throw new BadRequestException(
              `Stok 'Stok ${wh.name}' wajib diisi angka >= 0 (template mungkin kedaluwarsa — ulangi preview)`,
            );
          }
        }

        // Resolve category (anchor only, R8): id wins; else find by name,
        // unknown names FAIL — never auto-create categories from imports.
        let categoryId: string | undefined = row.categoryId || undefined;
        const categoryName = row.categoryName?.trim();
        if (!categoryId && categoryName) {
          const existing = await this.prisma.category.findFirst({
            where: { name: { equals: categoryName, mode: 'insensitive' } },
          });
          if (existing) categoryId = existing.id;
          else throw new BadRequestException(`Kategori '${categoryName}' tidak dikenal — pilih dari master (tidak auto-create)`);
        }
        if (!categoryId) throw new BadRequestException('Kategori wajib diisi');

        // Resolve brand (optional; same find-or-create)
        let brandId: string | undefined = row.brandId || undefined;
        const brandName = row.brandName?.trim();
        if (!brandId && brandName) {
          const existing = await this.prisma.brand.findFirst({
            where: { name: { equals: brandName, mode: 'insensitive' } },
          });
          if (existing) brandId = existing.id;
          else {
            const code = await this.generateBrandCode(brandName);
            const created = await this.prisma.brand.create({ data: { name: brandName, code } });
            brandId = created.id;
          }
        }

        // Resolve color (optional; same find-or-create, R8 auto-create)
        let colorId: string | undefined = row.colorId || undefined;
        const colorName = row.colorName?.trim();
        if (!colorId && colorName) {
          const existing = await this.prisma.color.findFirst({
            where: { name: { equals: colorName, mode: 'insensitive' } },
          });
          if (existing) colorId = existing.id;
          else {
            const code = await this.generateColorCode(colorName);
            const created = await this.prisma.color.create({ data: { name: colorName, code } });
            colorId = created.id;
          }
        }

        // IGDERP-333 + R8: resolve grade text against the GLOBAL ProductGrade
        // master (match case-insensitive). Unknown grades FAIL — never
        // auto-create from imports; the anchor sheet is the contract.
        // Row gradeId wins.
        let gradeId: string | undefined = row.gradeId || undefined;
        let gradeText: string | undefined = row.grade?.trim() || undefined;
        if (!gradeId && gradeText) {
          const grade = await this.prisma.productGrade.findFirst({
            where: { name: { equals: gradeText, mode: 'insensitive' }, isActive: true },
          });
          if (!grade) throw new BadRequestException(`Grade '${gradeText}' tidak dikenal — pilih dari master (tidak auto-create)`);
          gradeId = grade.id;
          gradeText = grade.name;
        } else if (gradeId) {
          const grade = await this.prisma.productGrade.findUnique({ where: { id: gradeId } });
          if (!grade || !grade.isActive) {
            throw new BadRequestException('Grade tidak valid');
          }
          gradeText = grade.name;
        }
        if (!gradeText) throw new BadRequestException('Grade wajib diisi');

        const productData: any = {
          name: row.name,
          printedName: row.printedName || row.name,
          barcode: row.barcode || undefined,
          categoryId,
          brandId: brandId || undefined,
          supplierId: row.supplierId || undefined,
          unitId: row.unitId || undefined,
          sizeId: row.sizeId || undefined,
          colorId: colorId || row.colorId || undefined,
          grade: gradeText || undefined,
          gradeId: gradeId || undefined,
          costPrice: row.costPrice,
          sellingPrice: row.sellingPrice,
          isService: row.isService || false,
          trackSerial: row.trackSerial || false,
          memberPricing: row.memberPricing && Object.keys(row.memberPricing).length > 0 ? row.memberPricing : undefined,
          // IGDERP-359: per-tier warranty days (blank map = leave untouched on update).
          warrantyByTier: row.warrantyByTier && Object.keys(row.warrantyByTier).length > 0 ? row.warrantyByTier : undefined,
        };

        let productId: string;
        if (existing) {
          const updated = await this.update(existing.id, productData, userId);
          productId = (updated as any).id;
          result.updated++;
        } else {
          const created = await this.create(productData, userId);
          productId = (created as any).id;
          result.created++;
        }
        result.productIds.push(productId);

        // Opening stocks — upsert quantityAvailable, never touch reserved
        for (const s of row.stocks || []) {
          if (!s.warehouseId || !(s.quantity > 0)) continue;
          // IGDERP-259: freeze — active SO warehouse cannot transact (product import)
          await assertNoFreezeOpname(this.prisma, s.warehouseId, 'import opening stock');
          let prevQty = 0;
          try {
            const prevStock = await this.prisma.productStock.findUnique({
              where: { productId_warehouseId: { productId, warehouseId: s.warehouseId } },
            });
            prevQty = Number((prevStock as any)?.quantityAvailable ?? 0);
            if (!Number.isFinite(prevQty)) prevQty = 0;
          } catch {
            prevQty = 0;
          }
          await this.prisma.productStock.upsert({
            where: { productId_warehouseId: { productId, warehouseId: s.warehouseId } },
            create: { productId, warehouseId: s.warehouseId, quantityAvailable: s.quantity },
            update: { quantityAvailable: s.quantity },
          });
          // IGDERP-324 import follow-up: auto-fill racks on delta (new − old),
          // same as other intakes. Enhancement-only — rack failures degrade to
          // stock-only instead of failing the import row.
          try {
            await reconcileImportPlacement(this.prisma as any, {
              warehouse: (warehouseById.get(s.warehouseId) as any) ?? { id: s.warehouseId },
              product: {
                productId,
                categoryId: categoryId ?? null,
                gradeText: gradeText ?? null,
                gradeId: gradeId ?? null,
              },
              oldQuantity: prevQty,
              newQuantity: s.quantity,
              capacity: importRackCapacity,
              cache: importRackCache as any,
            });
          } catch (rackErr) {
            console.warn('[rack] placement skipped (import continues stock-only):', (rackErr as Error)?.message);
          }
        }
      } catch (error: any) {
        result.failed++;
        result.errors.push({ row: label, error: error.message || 'Unknown error' });
      }
    }

    return result;
  }

  /**
   * Parse CSV line handling quoted values
   */
  private parseCSVLine(line: string, delimiter: string = ','): string[] {
    const result: string[] = [];
    let current = '';
    let inQuotes = false;

    for (let i = 0; i < line.length; i++) {
      const char = line[i];
      const nextChar = line[i + 1];

      if (char === '"') {
        if (inQuotes && nextChar === '"') {
          current += '"';
          i++; // Skip next quote
        } else {
          inQuotes = !inQuotes;
        }
      } else if (char === delimiter && !inQuotes) {
        result.push(current);
        current = '';
      } else {
        current += char;
      }
    }
    result.push(current);
    return result;
  }

  /**
   * Generate a unique category code (IGDERP-316: flat 10-char [A-Z0-9]).
   */
  private async generateCategoryCode(name: string): Promise<string> {
    void name;
    let attempts = 0;
    while (attempts < 10) {
      const code = generateMasterCode();
      const existing = await this.prisma.category.findUnique({ where: { code } });
      if (!existing) return code;
      attempts++;
    }
    throw new BadRequestException('Failed to generate unique category code');
  }

  /**
   * Generate a unique brand code (IGDERP-316: flat 10-char [A-Z0-9]).
   */
  private async generateBrandCode(brandName: string): Promise<string> {
    void brandName;
    let attempts = 0;
    while (attempts < 10) {
      const code = generateMasterCode();
      const existing = await this.prisma.brand.findUnique({ where: { code } });
      if (!existing) return code;
      attempts++;
    }
    throw new BadRequestException('Failed to generate unique brand code');
  }

  /**
   * Generate a unique color code (flat 10-char [A-Z0-9], like brands).
   */
  private async generateColorCode(colorName: string): Promise<string> {
    void colorName;
    let attempts = 0;
    while (attempts < 10) {
      const code = generateMasterCode();
      const existing = await this.prisma.color.findUnique({ where: { code } });
      if (!existing) return code;
      attempts++;
    }
    throw new BadRequestException('Failed to generate unique color code');
  }

  /**
   * Escape CSV value
   */
  private escapeCSV(value: string, delimiter: string = ','): string {
    if (!value) return '';
    // If value contains delimiter, quote, or newline, wrap in quotes and escape quotes
    if (value.includes(delimiter) || value.includes('"') || value.includes('\n')) {
      return `"${value.replace(/"/g, '""')}"`;
    }
    return value;
  }
}

