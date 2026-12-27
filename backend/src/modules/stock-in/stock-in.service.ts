import {
  BadRequestException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { PrismaService } from '../../shared/services/prisma.service';
import { CostingService } from '../costing/costing.service';
import { CoaResolverService } from '../finance/services/coa-resolver.service';
import { JournalEntriesService } from '../finance/services/journal-entries.service';
import { resolveProductPriceView } from '../../shared/utils/tier-pricing';
import { assertNoFreezeOpname } from '../inventory/opname-freeze.guard';
import { recordOpenOpnameMovements } from '../inventory/opname-movement.recorder';
import type { OpenMovementEntry } from '../inventory/opname-movement.recorder';
import { CreateStockInDto, StockInItemDto } from './dto/create-stock-in.dto';
import { ConfirmImportDto } from './dto/confirm-import.dto';
import {
  buildImportTemplate,
  buildSnapshotWorkbook,
  parseImportBuffer,
  parseImportNumber,
  RawImportRow,
} from '../../shared/utils/stock-import-template';
import { Decimal } from '@prisma/client/runtime/library';
import { buildPerWordSearch, rankByPhrase } from '../../shared/services/search.utils';
import { outletOnlyWhere } from '../../shared/utils/outlet-scope';
import {
  assertBranchAllowed,
  resolveBranchFilter,
} from '../../common/branch-access.util';

/** IGDERP-97 (I4) — one merged preview row (read-only, pre-confirm). */
export interface ImportPreviewRow {
  rowNumbers: number[];
  productId: string | null;
  sku?: string;
  barcode?: string;
  productName?: string;
  quantity: number | null;
  stockValue?: number;
  notes?: string;
  available?: number;
  overQty?: boolean;
  merged?: boolean;
  errors: string[];
}

/** Sentinel persisted when a Stock In has no supplier (explicit choice, not NULL). */
export const NO_SUPPLIER = 'NO_SUPPLIER';

interface MergedLine {
  productId: string;
  quantity: number;
  unitId?: string;
  stockValue?: number;
}

@Injectable()
export class StockInService {
  constructor(
    private prisma: PrismaService,
    @Optional() private costing?: CostingService,
    @Optional() private coaResolver?: CoaResolverService,
    @Optional() private journalEntries?: JournalEntriesService,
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

  private generateDocumentNumber(): string {
    const dateStr = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    const random = Math.floor(Math.random() * 1000000)
      .toString()
      .padStart(6, '0');
    return `SIN-${dateStr}-${random}`;
  }

  /**
   * Merge duplicate product lines: sum quantity, keep the first explicit
   * stockValue/unitId for the line.
   */
  private mergeItems(items: StockInItemDto[]): MergedLine[] {
    const merged = new Map<string, MergedLine>();
    for (const item of items) {
      const existing = merged.get(item.productId);
      if (existing) {
        existing.quantity += item.quantity;
        if (existing.stockValue === undefined && item.stockValue !== undefined) {
          existing.stockValue = item.stockValue;
        }
        if (!existing.unitId && item.unitId) {
          existing.unitId = item.unitId;
        }
      } else {
        merged.set(item.productId, {
          productId: item.productId,
          quantity: item.quantity,
          unitId: item.unitId,
          stockValue: item.stockValue,
        });
      }
    }
    return Array.from(merged.values());
  }

  /**
   * Create a Stock In document atomically:
   * - StockIn + StockInItem rows
   * - ProductStock increment by warehouse (create row when absent)
   * - StockMovement IN rows (referenceType STOCK_IN)
   * No GL / cash / sales / purchase transaction is created.
   */
  async create(dto: CreateStockInDto, userId: string, req?: any) {
    if (!dto.items || dto.items.length === 0) {
      throw new BadRequestException('At least one product line is required');
    }

    const lines = this.mergeItems(dto.items);

    // ── Outlet ──
    const outlet = await this.prisma.branch.findUnique({
      where: { id: dto.outletId },
    });
    if (!outlet || outlet.isActive === false || outlet.type === 'NON_SALES') {
      throw new BadRequestException(
        'Cabang non-sales atau tidak aktif tidak dapat digunakan untuk transaksi stok masuk',
      );
    }

    // ── Warehouse: must belong to the selected outlet and be an active GOOD outlet warehouse ──
    const warehouse = await this.prisma.warehouse.findUnique({
      where: { id: dto.warehouseId },
    });
    if (!warehouse) {
      throw new NotFoundException('Warehouse not found');
    }
    if (warehouse.outletId !== dto.outletId) {
      throw new BadRequestException(
        'Selected warehouse must belong to the selected outlet',
      );
    }
    if (warehouse.type !== 'GOOD' || warehouse.scope !== 'OUTLET') {
      throw new BadRequestException('Selected warehouse must be a GOOD outlet warehouse');
    }
    if (!warehouse.isActive) {
      throw new BadRequestException('Cannot receive stock in an inactive warehouse');
    }

    if (req) {
      assertBranchAllowed(req, warehouse.outletId);
    }

    // IGDERP-233 (OP1): strict FREEZE — stock-in blocked while a FREEZE opname covers this warehouse
    await assertNoFreezeOpname(this.prisma, warehouse.id, 'receive stock');

    // ── Supplier: real supplier or the NO_SUPPLIER sentinel ──
    let supplierName: string | null = null;
    if (dto.supplierId && dto.supplierId !== NO_SUPPLIER) {
      const supplier = await this.prisma.supplier.findUnique({
        where: { id: dto.supplierId },
      });
      if (!supplier || supplier.deletedAt) {
        throw new BadRequestException('Supplier not found');
      }
      supplierName = supplier.name;
    }

    // ── Products + stock value defaults (Product.minSellingPrice) ──
    const productIds = lines.map((l) => l.productId);
    const products = await this.prisma.product.findMany({
      where: { id: { in: productIds } },
      include: {
        unit: true,
        tierPrices: { include: { tier: { select: { level: true, code: true } } } },
      },
    });
    const productMap = new Map(products.map((p) => [p.id, p]));

    const unitIds = lines
      .map((l) => l.unitId || productMap.get(l.productId)?.unitId)
      .filter((id): id is string => !!id);
    const units = unitIds.length
      ? await this.prisma.unit.findMany({ where: { id: { in: unitIds } } })
      : [];
    const unitMap = new Map(units.map((u) => [u.id, u]));

    const resolvedLines = lines.map((line) => {
      const product = productMap.get(line.productId);
      if (!product) {
        throw new NotFoundException(`Product ${line.productId} not found`);
      }
      const view = resolveProductPriceView(product);
      const stockValue =
        line.stockValue !== undefined
          ? line.stockValue
          : view.minSellingPrice || Number(product.costPrice ?? 0);
      const unitId = line.unitId || product.unitId || undefined;
      const unitName = unitId ? unitMap.get(unitId)?.name || null : null;
      return {
        productId: line.productId,
        productName: product.name,
        productSku: product.sku,
        quantity: line.quantity,
        unitId,
        unitName,
        stockValue,
      };
    });

    const documentDate = dto.date ? new Date(dto.date) : new Date();
    const documentNumber = this.generateDocumentNumber();

    return await this.prisma.$transaction(async (tx) => {
      const stockIn = await tx.stockIn.create({
        data: {
          documentNumber,
          outletId: dto.outletId,
          warehouseId: dto.warehouseId,
          poNumber: dto.poNumber?.trim() || null,
          supplierId: dto.supplierId || NO_SUPPLIER,
          supplierName,
          documentDate,
          reason: dto.reason,
          createdBy: userId,
          items: {
            create: resolvedLines.map((line) => {
              const lineTotal = new Decimal(line.quantity)
                .mul(new Decimal(line.stockValue))
                .toDecimalPlaces(2);
              return {
                productId: line.productId,
                productName: line.productName,
                productSku: line.productSku,
                quantity: new Decimal(line.quantity),
                unitId: line.unitId,
                unitName: line.unitName,
                stockValue: new Decimal(line.stockValue),
                lineTotal,
              };
            }),
          },
        },
        include: { items: true },
      });

      // Per-line stock increment + StockMovement IN rows
      // IGDERP-235 (OP3): collect outlet movements for OPEN opname sessions
      const openMovements: OpenMovementEntry[] = [];
      for (const line of resolvedLines) {
        let stock = await tx.productStock.findUnique({
          where: {
            productId_warehouseId: {
              productId: line.productId,
              warehouseId: warehouse.id,
            },
          },
        });

        const quantityBefore = stock ? Number(stock.quantityAvailable) : 0;
        const quantityAfter = quantityBefore + line.quantity;

        if (stock) {
          await tx.productStock.update({
            where: {
              productId_warehouseId: {
                productId: line.productId,
                warehouseId: warehouse.id,
              },
            },
            data: {
              quantityAvailable: new Decimal(quantityAfter),
            },
          });
        } else {
          await tx.productStock.create({
            data: {
              productId: line.productId,
              warehouseId: warehouse.id,
              quantityAvailable: new Decimal(quantityAfter),
              quantityReserved: new Decimal(0),
              quantityDamaged: new Decimal(0),
            },
          });
        }

        await tx.stockMovement.create({
          data: {
            productId: line.productId,
            warehouseId: warehouse.id,
            movementType: 'IN',
            referenceType: 'STOCK_IN',
            referenceId: stockIn.id,
            quantityChange: new Decimal(line.quantity),
            quantityBefore: new Decimal(quantityBefore),
            quantityAfter: new Decimal(quantityAfter),
            unitCost: new Decimal(line.stockValue),
            notes: `Stock In: ${documentNumber} - ${dto.reason}`,
            createdBy: userId,
          },
        });

        // IGDERP-385: stock-in lines are costed batches too.
        await this.costing?.createLot(tx as any, {
          productId: line.productId,
          warehouseId: warehouse.id,
          sourceType: 'STOCK_IN',
          sourceId: stockIn.id,
          sourceNumber: documentNumber,
          unitCost: line.stockValue,
          quantity: line.quantity,
          receivedAt: new Date(),
        });

        openMovements.push({
          warehouseId: warehouse.id,
          productId: line.productId,
          quantityChange: line.quantity,
          movementType: 'INBOUND',
          referenceType: 'STOCK_IN',
          referenceId: stockIn.id,
          createdBy: userId,
        });
      }
      await recordOpenOpnameMovements(tx, openMovements);

      const totalValue = resolvedLines.reduce(
        (sum, line) => sum.add(new Decimal(line.quantity).mul(new Decimal(line.stockValue))),
        new Decimal(0),
      );

      if (totalValue.greaterThan(0) && this.coaResolver && this.journalEntries) {
        const branchId = warehouse.outletId;
        const inventoryAccount = await this.coaResolver.resolve(tx as any, 'INVENTORY', { branchId });
        const contraAccount = await this.coaResolver.resolve(tx as any, 'STOCK_IN_DEFAULT', {
          branchId,
          explicitCoaId: dto.contraCoaId,
        });
        const amount = totalValue.toDecimalPlaces(2).toNumber();
        await this.journalEntries.postAutoEntry(tx as any, {
          entryDate: documentDate,
          description: `Stock In ${documentNumber} - ${dto.reason}`,
          referenceType: 'stock_in',
          referenceId: stockIn.id,
          createdBy: userId,
          lines: [
            {
              accountId: inventoryAccount.id,
              debitAmount: amount,
              creditAmount: 0,
              lineDescription: `Stock In ${documentNumber}`,
              branchId,
            },
            {
              accountId: contraAccount.id,
              debitAmount: 0,
              creditAmount: amount,
              lineDescription: `Stock In ${documentNumber} contra`,
              branchId,
            },
          ],
        });
      }

      return tx.stockIn.update({
        where: { id: stockIn.id },
        data: { totalValue: totalValue.toDecimalPlaces(2) },
        include: {
          items: { include: { product: true } },
          outlet: true,
          warehouse: true,
        },
      });
    }).then((doc) => this.serialize(doc));
  }

  async findAll(query: {
    page?: number;
    limit?: number;
    outletId?: string;
    branchIds?: string[];
    warehouseId?: string;
    supplierId?: string;
    operator?: string;
    startDate?: string;
    endDate?: string;
  }, req?: any) {
    const page = query.page && query.page > 0 ? query.page : 1;
    const limit = query.limit && query.limit > 0 ? Math.min(query.limit, 100) : 20;
    const skip = (page - 1) * limit;

    await this.assertWarehouseBranchAllowed(req, query.warehouseId);

    let outletId = query.outletId;
    let branchIds = query.branchIds;
    if (req) {
      const filter = resolveBranchFilter(req, query.outletId);
      outletId = filter.branchId;
      branchIds = filter.all ? undefined : filter.branchIds;
    }

    const where: any = {};
    if (outletId) where.outletId = outletId;
    else if (branchIds?.length) where.outletId = { in: branchIds };
    if (query.warehouseId) where.warehouseId = query.warehouseId;
    if (query.supplierId) where.supplierId = query.supplierId;
    if (query.operator?.trim()) {
      const operators = await this.prisma.user.findMany({
        where: {
          ...(buildPerWordSearch(query.operator, ['fullName', 'username']) ?? {}),
        },
        select: { id: true },
      });
      where.createdBy = { in: operators.map((u) => u.id) };
    }
    if (query.startDate || query.endDate) {
      where.documentDate = {};
      if (query.startDate) where.documentDate.gte = new Date(query.startDate);
      if (query.endDate) where.documentDate.lte = new Date(query.endDate);
    }

    const [data, total] = await Promise.all([
      this.prisma.stockIn.findMany({
        where,
        include: {
          items: { include: { product: true } },
          outlet: true,
          warehouse: true,
        },
        orderBy: { documentDate: 'desc' },
        skip,
        take: limit,
      }),
      this.prisma.stockIn.count({ where }),
    ]);

    const operatorNameById = await this.operatorNameMap(data);

    return {
      data: data.map((doc) => ({
        ...this.serialize(doc),
        operatorName: doc.createdBy ? operatorNameById.get(doc.createdBy) || null : null,
      })),
      meta: {
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  async findById(id: string, req?: any) {
    const doc = await this.prisma.stockIn.findUnique({
      where: { id },
      include: {
        items: { include: { product: true } },
        outlet: true,
        warehouse: true,
      },
    });
    if (!doc) {
      throw new NotFoundException('Stock In document not found');
    }
    if (req) {
      assertBranchAllowed(req, doc.outletId);
    }
    return { ...this.serialize(doc), operatorName: await this.operatorNameOf(doc.createdBy) };
  }

  /** Creator display name for one doc (transfer-stock picName pattern). */
  private async operatorNameOf(createdBy?: string | null): Promise<string | null> {
    if (!createdBy) return null;
    const user = await this.prisma.user.findUnique({
      where: { id: createdBy },
      select: { id: true, fullName: true },
    });
    return user?.fullName || null;
  }

  /** Batch-load creator display names for a page of docs. */
  private async operatorNameMap(docs: any[]): Promise<Map<string, string>> {
    const ids = Array.from(new Set(docs.map((d) => d.createdBy).filter(Boolean)));
    if (ids.length === 0) return new Map();
    const users = await this.prisma.user.findMany({
      where: { id: { in: ids } },
      select: { id: true, fullName: true },
    });
    return new Map(users.map((u) => [u.id, u.fullName || '']));
  }

  private serialize(doc: any) {
    return {
      ...doc,
      totalValue: Number(doc.totalValue),
      items: doc.items.map((item: any) => ({
        ...item,
        quantity: Number(item.quantity),
        stockValue: Number(item.stockValue),
        lineTotal: Number(item.lineTotal),
      })),
    };
  }

  // ── Supporting lists for the Stock In form ──

  /** Active GOOD OUTLET warehouses for an outlet (destination candidates). */
  async findGoodWarehouses(outletId?: string, req?: any) {
    const where: any = {
      type: 'GOOD',
      scope: 'OUTLET',
      isActive: true,
      outlet: { is: outletOnlyWhere() },
    };
    if (req) {
      const filter = resolveBranchFilter(req, outletId);
      if (filter.branchId) where.outletId = filter.branchId;
      else if (!filter.all && filter.branchIds) where.outletId = { in: filter.branchIds };
    } else if (outletId) {
      where.outletId = outletId;
    }
    return this.prisma.warehouse.findMany({
      where,
      select: { id: true, code: true, name: true, type: true, scope: true, outletId: true },
      orderBy: { name: 'asc' },
    });
  }

  /** Product search for the line picker (includes pricing defaults for lines). */
  async searchProducts(q?: string, limit = 15) {
    const where: any = {
      isActive: true,
      deletedAt: null,
    };
    if (q && q.trim().length > 0) {
      where.AND = buildPerWordSearch(q, ['name', 'sku', 'barcode']);
    }
    const products = await this.prisma.product.findMany({
      where,
      select: {
        id: true,
        name: true,
        sku: true,
        barcode: true,
        tierPrices: { include: { tier: { select: { id: true, code: true, level: true } } } },
        unitId: true,
        unit: { select: { id: true, name: true } },
      },
      orderBy: { name: 'asc' },
      take: Math.min(limit, 50),
    });
    // IGDERP-392: exact-phrase hits float to the top.
    const rankedProducts = rankByPhrase(products, q, (p: any) => [p.name, p.sku, p.barcode]);
    return rankedProducts.map((p: any) => {
      // Pivot rework: API-compat memberPricing map ({tierId: {price}}).
      const memberPricing: Record<string, { price: number }> = {};
      for (const r of (p as any).tierPrices ?? []) {
        const pv = Number(r.price);
        if (r.tierId && Number.isFinite(pv) && pv > 0) memberPricing[String(r.tierId)] = { price: pv };
      }
      const { tierPrices, ...rest } = p as any;
      const priceView = resolveProductPriceView(p);
      return {
        ...rest,
        memberPricing,
        sellingPrice: priceView.sellingPrice,
        minSellingPrice: priceView.minSellingPrice,
      };
    });
  }

  /** Active customer tiers (rank order, USER first) for the Add Product dialog. */
  async getTiers() {
    const tiers = await this.prisma.customerTier.findMany({
      where: { isActive: true },
      select: { id: true, code: true, name: true, level: true },
      orderBy: { level: 'asc' },
    });
    return tiers;
  }

  // ═══════════════════════════════════════════════════════════
  // IGDERP-97 (I4) — Excel import: template / preview / confirm / export
  // Template === export columns (round-trip). Files are never stored.
  // ═══════════════════════════════════════════════════════════

  async buildImportTemplate(): Promise<Buffer> {
    return buildImportTemplate();
  }

  /**
   * Parse + validate an uploaded workbook. READ-ONLY: no stock, product,
   * or document mutation. Duplicate SKUs are merged (quantities summed).
   */
  async previewImport(buffer: Buffer) {
    let raw: RawImportRow[];
    try {
      raw = await parseImportBuffer(buffer);
    } catch (e: any) {
      throw new BadRequestException(e.message || 'File Excel tidak valid');
    }

    const skus = [...new Set(raw.filter((r) => r.sku).map((r) => r.sku!))];
    const barcodes = [...new Set(raw.filter((r) => r.barcode).map((r) => r.barcode!))];
    const ors: any[] = [];
    if (skus.length) ors.push({ sku: { in: skus } });
    if (barcodes.length) ors.push({ barcode: { in: barcodes } });
    const products = ors.length
      ? await this.prisma.product.findMany({ where: { OR: ors }, include: { unit: true } })
      : [];
    const bySku = new Map(products.map((p) => [p.sku.toLowerCase(), p]));
    const byBarcode = new Map(
      products.filter((p) => p.barcode).map((p) => [(p.barcode as string).toLowerCase(), p]),
    );

    // Group by resolved product (merge duplicate identifier rows)
    const groups = new Map<string, { product: any | null; raws: RawImportRow[] }>();
    for (const r of raw) {
      const product =
        (r.sku && bySku.get(r.sku.toLowerCase())) ||
        (r.barcode && byBarcode.get(r.barcode.toLowerCase())) ||
        null;
      const key = product ? product.id : `unknown:${(r.sku || r.barcode || '').toLowerCase()}`;
      if (!groups.has(key)) groups.set(key, { product, raws: [] });
      groups.get(key)!.raws.push(r);
    }

    const rows: ImportPreviewRow[] = [];
    for (const { product, raws } of groups.values()) {
      const rowNumbers = raws.map((r) => r.rowNumber);
      const errors: string[] = [];
      if (!product) {
        const id = raws[0].sku || raws[0].barcode || '(kosong)';
        errors.push(`Produk tidak ditemukan (SKU/Barcode: ${id})`);
      }
      let quantity: number | null = null;
      let qtyOk = true;
      let total = 0;
      for (const r of raws) {
        const q = parseImportNumber(r.quantityRaw);
        if (q === null || !(q > 0)) {
          qtyOk = false;
          errors.push(`Baris ${r.rowNumber}: Qty tidak valid`);
        } else {
          total += q;
        }
      }
      if (qtyOk) quantity = total;
      let stockValue: number | null | undefined;
      for (const r of raws) {
        if (r.stockValueRaw === '' || r.stockValueRaw === undefined) continue;
        const v = parseImportNumber(r.stockValueRaw);
        if (v === null || v < 0) {
          errors.push(`Baris ${r.rowNumber}: Nilai Stok tidak valid`);
        } else if (stockValue === undefined || stockValue === null) {
          stockValue = v;
        }
      }
      rows.push({
        rowNumbers,
        productId: product ? product.id : null,
        sku: raws[0].sku,
        barcode: raws[0].barcode,
        productName: product ? product.name : raws[0].name,
        quantity,
        stockValue: stockValue ?? undefined,
        notes: raws.map((r) => r.notes).find((n) => !!n),
        merged: raws.length > 1,
        errors,
      });
    }
    rows.sort((a, b) => a.rowNumbers[0] - b.rowNumbers[0]);
    return {
      rows,
      validCount: rows.filter((r) => r.errors.length === 0).length,
      errorCount: rows.filter((r) => r.errors.length > 0).length,
      mergedCount: rows.filter((r) => r.merged).length,
    };
  }

  /**
   * Confirm a previewed import. TAMBAH reuses create() — the exact manual
   * path. REPLACE sets each listed SKU to the file quantity. Always writes
   * a StockImportLog row (audit); per-item history rides on StockMovement.
   */
  async confirmImport(dto: ConfirmImportDto, userId: string, req?: any) {
    if (!dto.rows || dto.rows.length === 0) {
      throw new BadRequestException('Tidak ada baris valid untuk diimport');
    }
    if (dto.mode !== 'TAMBAH' && dto.mode !== 'REPLACE') {
      throw new BadRequestException('Mode must be TAMBAH or REPLACE');
    }
    await this.assertWarehouseBranchAllowed(req, dto.warehouseId);
    const reason = dto.reason?.trim() || `Import ${dto.mode} dari file ${dto.fileName}`;
    try {
      const doc =
        dto.mode === 'TAMBAH'
          ? await this.create(
              {
                outletId: dto.outletId,
                warehouseId: dto.warehouseId,
                supplierId: NO_SUPPLIER,
                poNumber: dto.poNumber,
                reason,
                items: dto.rows.map((r) => ({
                  productId: r.productId,
                  quantity: r.quantity,
                  stockValue: r.stockValue,
                })),
              },
              userId,
              req,
            )
          : await this.confirmReplace(dto, reason, userId, req);
      const log = await this.prisma.stockImportLog.create({
        data: {
          type: 'STOCK_IN',
          fileName: dto.fileName,
          mode: dto.mode,
          outletId: dto.outletId,
          warehouseId: dto.warehouseId,
          totalRows: dto.rows.length,
          successRows: dto.rows.length,
          skippedRows: 0,
          status: 'SUCCESS',
          referenceId: (doc as any).id,
          createdBy: userId,
        },
      });
      return { doc, skipped: [], logId: log.id };
    } catch (e: any) {
      await this.writeFailedLog('STOCK_IN', dto, userId, e);
      throw e;
    }
  }

  /** REPLACE: set each listed SKU to the file quantity (same-warehouse only). */
  private async confirmReplace(dto: ConfirmImportDto, reason: string, userId: string, req?: any) {
    const outlet = await this.prisma.branch.findUnique({ where: { id: dto.outletId } });
    if (!outlet || outlet.isActive === false || outlet.type === 'NON_SALES') {
      throw new BadRequestException(
        'Cabang non-sales atau tidak aktif tidak dapat digunakan untuk transaksi stok masuk',
      );
    }
    const warehouse = await this.prisma.warehouse.findUnique({ where: { id: dto.warehouseId } });
    if (!warehouse) throw new NotFoundException('Warehouse not found');
    if (warehouse.outletId !== dto.outletId) {
      throw new BadRequestException('Selected warehouse must belong to the selected outlet');
    }
    if (req) {
      assertBranchAllowed(req, warehouse.outletId);
    }
    if (warehouse.type !== 'GOOD' || warehouse.scope !== 'OUTLET') {
      throw new BadRequestException('Selected warehouse must be a GOOD outlet warehouse');
    }
    if (!warehouse.isActive) {
      throw new BadRequestException('Cannot receive stock in an inactive warehouse');
    }

    // IGDERP-233 (OP1): strict FREEZE — import replace blocked while a FREEZE opname covers this warehouse
    await assertNoFreezeOpname(this.prisma, warehouse.id, 'receive stock');

    const products = await this.prisma.product.findMany({
      where: { id: { in: dto.rows.map((r) => r.productId) } },
      include: {
        unit: true,
        tierPrices: { include: { tier: { select: { level: true, code: true } } } },
      },
    });
    const productMap = new Map(products.map((p) => [p.id, p]));
    const resolved = dto.rows.map((r) => {
      const product = productMap.get(r.productId);
      if (!product) throw new NotFoundException(`Product ${r.productId} not found`);
      const view = resolveProductPriceView(product);
      const stockValue =
        r.stockValue !== undefined
          ? r.stockValue
          : view.minSellingPrice || Number(product.costPrice ?? 0);
      return {
        productId: r.productId,
        productName: product.name,
        productSku: product.sku,
        quantity: r.quantity,
        unitId: product.unitId || undefined,
        unitName: (product as any).unit?.name || null,
        stockValue,
      };
    });

    const documentNumber = this.generateDocumentNumber();
    const fileName = dto.fileName;
    return await this.prisma.$transaction(async (tx) => {
      const stockIn = await tx.stockIn.create({
        data: {
          documentNumber,
          outletId: dto.outletId,
          warehouseId: dto.warehouseId,
          poNumber: dto.poNumber?.trim() || null,
          supplierId: NO_SUPPLIER,
          supplierName: null,
          documentDate: new Date(),
          reason,
          createdBy: userId,
          items: {
            create: resolved.map((line) => {
              const lineTotal = new Decimal(line.quantity)
                .mul(new Decimal(line.stockValue))
                .toDecimalPlaces(2);
              return {
                productId: line.productId,
                productName: line.productName,
                productSku: line.productSku,
                quantity: new Decimal(line.quantity),
                unitId: line.unitId,
                unitName: line.unitName,
                stockValue: new Decimal(line.stockValue),
                lineTotal,
              };
            }),
          },
        },
        include: { items: true },
      });

      // IGDERP-235 (OP3): collect outlet movements for OPEN opname sessions
      const replaceMovements: OpenMovementEntry[] = [];
      for (const line of resolved) {
        const stock = await tx.productStock.findUnique({
          where: {
            productId_warehouseId: { productId: line.productId, warehouseId: warehouse.id },
          },
        });
        const quantityBefore = stock ? Number(stock.quantityAvailable) : 0;
        const quantityAfter = line.quantity;
        if (stock) {
          await tx.productStock.update({
            where: {
              productId_warehouseId: { productId: line.productId, warehouseId: warehouse.id },
            },
            data: { quantityAvailable: new Decimal(quantityAfter) },
          });
        } else {
          await tx.productStock.create({
            data: {
              productId: line.productId,
              warehouseId: warehouse.id,
              quantityAvailable: new Decimal(quantityAfter),
              quantityReserved: new Decimal(0),
              quantityDamaged: new Decimal(0),
            },
          });
        }
        await tx.stockMovement.create({
          data: {
            productId: line.productId,
            warehouseId: warehouse.id,
            movementType: 'IN',
            referenceType: 'STOCK_IN',
            referenceId: stockIn.id,
            quantityChange: new Decimal(quantityAfter - quantityBefore),
            quantityBefore: new Decimal(quantityBefore),
            quantityAfter: new Decimal(quantityAfter),
            unitCost: new Decimal(line.stockValue),
            notes: `Import REPLACE ${fileName}: ${documentNumber} - ${reason}`,
            createdBy: userId,
          },
        });

        // IGDERP-385: REPLACE-import increments are costed batches as well.
        await this.costing?.createLot(tx as any, {
          productId: line.productId,
          warehouseId: warehouse.id,
          sourceType: 'STOCK_IN',
          sourceId: stockIn.id,
          sourceNumber: documentNumber,
          unitCost: line.stockValue,
          quantity: quantityAfter - quantityBefore,
          receivedAt: new Date(),
        });

        replaceMovements.push({
          warehouseId: warehouse.id,
          productId: line.productId,
          quantityChange: quantityAfter - quantityBefore,
          movementType: 'INBOUND',
          referenceType: 'STOCK_IN',
          referenceId: stockIn.id,
          createdBy: userId,
        });
      }
      await recordOpenOpnameMovements(tx, replaceMovements);

      const totalValue = resolved.reduce(
        (sum, line) => sum.add(new Decimal(line.quantity).mul(new Decimal(line.stockValue))),
        new Decimal(0),
      );
      return tx.stockIn.update({
        where: { id: stockIn.id },
        data: { totalValue: totalValue.toDecimalPlaces(2) },
        include: {
          items: { include: { product: true } },
          outlet: true,
          warehouse: true,
        },
      });
    }).then((doc) => this.serialize(doc));
  }

  /** Best-effort FAILED audit row — never masks the original error. */
  private async writeFailedLog(
    type: string,
    dto: { fileName: string; mode: string; outletId?: string; warehouseId: string; rows: any[] },
    userId: string,
    e: any,
  ) {
    try {
      await this.prisma.stockImportLog.create({
        data: {
          type,
          fileName: dto.fileName,
          mode: dto.mode,
          outletId: dto.outletId || null,
          warehouseId: dto.warehouseId,
          totalRows: dto.rows?.length || 0,
          successRows: 0,
          skippedRows: dto.rows?.length || 0,
          status: 'FAILED',
          errorSummary: String(e?.message || e).slice(0, 1000),
          createdBy: userId,
        },
      });
    } catch {
      // audit must never break the error path
    }
  }

  /** Current warehouse stock as xlsx — identical columns to the template. */
  async exportSnapshot(warehouseId: string, req?: any) {
    const warehouse = await this.prisma.warehouse.findUnique({ where: { id: warehouseId } });
    if (!warehouse) throw new NotFoundException('Warehouse not found');
    if (req) {
      assertBranchAllowed(req, warehouse.outletId);
    }
    const stocks = await this.prisma.productStock.findMany({
      where: { warehouseId },
      include: {
        product: {
          include: { tierPrices: { include: { tier: { select: { level: true, code: true } } } } },
        },
      },
      orderBy: { product: { name: 'asc' } },
    });
    const buffer = await buildSnapshotWorkbook(
      stocks.map((s) => ({
        sku: s.product.sku,
        barcode: s.product.barcode,
        name: s.product.name,
        quantity: Number(s.quantityAvailable),
        stockValue: (() => {
          const view = resolveProductPriceView(s.product);
          return view.minSellingPrice || Number(s.product.costPrice ?? 0);
        })(),
      })),
    );
    const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    return { buffer, filename: `stok-${warehouse.code}-${stamp}.xlsx` };
  }
}
