import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../../shared/services/prisma.service';
import { assertNoFreezeOpname } from '../inventory/opname-freeze.guard';
import { recordOpenOpnameMovements } from '../inventory/opname-movement.recorder';
import type { OpenMovementEntry } from '../inventory/opname-movement.recorder';
import {
  CreateTransferStockDto,
  TransferStockItemDto,
} from './dto/create-transfer-stock.dto';
import { Decimal } from '@prisma/client/runtime/library';
import { buildPerWordSearch, rankByPhrase } from '../../shared/services/search.utils';
import { outletOnlyWhere } from '../../shared/utils/outlet-scope';
import {
  assertBranchAllowed,
  resolveBranchFilter,
} from '../../common/branch-access.util';

interface MergedLine {
  productId: string;
  quantity: number;
}

@Injectable()
export class TransferStockService {
  constructor(private prisma: PrismaService) {}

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
    return `TRF-${dateStr}-${random}`;
  }

  /**
   * Merge duplicate product lines: sum quantity.
   */
  private mergeItems(items: TransferStockItemDto[]): MergedLine[] {
    const merged = new Map<string, MergedLine>();
    for (const item of items) {
      const existing = merged.get(item.productId);
      if (existing) {
        existing.quantity += item.quantity;
      } else {
        merged.set(item.productId, {
          productId: item.productId,
          quantity: item.quantity,
        });
      }
    }
    return Array.from(merged.values());
  }

  /**
   * Create a completed Transfer Stock (v2) document atomically — INTRA-OUTLET:
   * - StockTransfer + StockTransferItem rows (status 'completed', transferType 'transfer')
   * - Source ProductStock decrement (must exist with enough quantity)
   * - Destination ProductStock increment (row created when missing)
   * - StockMovement OUT row at source + IN row at destination
   *   (referenceType TRANSFER, referenceId = transfer id)
   * Source and destination are GOOD/OUTLET warehouses of the SAME outlet and
   * must differ. No GL / cash / sales / purchase / finance transaction is
   * created — the movement is quantity-only.
   * Central/outlet + outlet↔outlet moves belong to Mutasi (IGDERP-140).
   */
  async create(dto: CreateTransferStockDto, userId: string, req?: any) {
    if (!dto.items || dto.items.length === 0) {
      throw new BadRequestException('At least one product line is required');
    }

    const lines = this.mergeItems(dto.items);

    // ── Source: outlet + outlet-owned GOOD warehouse ──
    const outlet = await this.prisma.branch.findUnique({
      where: { id: dto.outletId },
    });
    if (!outlet || outlet.isActive === false || outlet.type === 'NON_SALES') {
      throw new BadRequestException(
        'Cabang non-sales atau tidak aktif tidak dapat digunakan untuk transfer stok',
      );
    }

    const fromWarehouse = await this.prisma.warehouse.findUnique({
      where: { id: dto.warehouseId },
    });
    if (!fromWarehouse) {
      throw new NotFoundException('Source warehouse not found');
    }
    if (!fromWarehouse.isActive) {
      throw new BadRequestException('Cannot transfer from an inactive warehouse');
    }
    if (fromWarehouse.type !== 'GOOD' || fromWarehouse.scope !== 'OUTLET') {
      throw new BadRequestException(
        'Source must be an outlet GOOD warehouse',
      );
    }
    if (fromWarehouse.outletId !== dto.outletId) {
      throw new BadRequestException(
        'Source warehouse must belong to the selected source outlet',
      );
    }
    if (req) {
      assertBranchAllowed(req, fromWarehouse.outletId);
    }

    // ── Destination: GOOD/OUTLET warehouse of the SAME outlet, different from source ──
    if (!dto.toWarehouseId) {
      throw new BadRequestException('Destination warehouse is required');
    }
    if (dto.toWarehouseId === dto.warehouseId) {
      throw new BadRequestException(
        'Destination warehouse must differ from the source warehouse',
      );
    }
    const dest = await this.prisma.warehouse.findUnique({
      where: { id: dto.toWarehouseId },
    });
    if (!dest) {
      throw new NotFoundException('Destination warehouse not found');
    }
    if (!dest.isActive) {
      throw new BadRequestException('Cannot transfer to an inactive warehouse');
    }
    if (dest.type !== 'GOOD' || dest.scope !== 'OUTLET') {
      throw new BadRequestException(
        'Destination must be an outlet GOOD warehouse',
      );
    }
    if (dest.outletId !== dto.outletId) {
      throw new BadRequestException(
        'Transfer Stock v2 is intra-outlet: destination warehouse must belong to the source outlet (cross-outlet moves are Mutasi, IGDERP-140)',
      );
    }
    const toWarehouse = dest;

    // IGDERP-233 (OP1): strict FREEZE — transfers blocked while a FREEZE opname covers either side
    await assertNoFreezeOpname(this.prisma, fromWarehouse.id, 'transfer stock');
    await assertNoFreezeOpname(this.prisma, toWarehouse.id, 'transfer stock');

    // ── Products + snapshots ──
    const productIds = lines.map((l) => l.productId);
    const products = await this.prisma.product.findMany({
      where: { id: { in: productIds } },
    });
    const productMap = new Map(products.map((p) => [p.id, p]));

    const resolvedLines = lines.map((line) => {
      const product = productMap.get(line.productId);
      if (!product) {
        throw new NotFoundException(`Product ${line.productId} not found`);
      }
      return {
        productId: line.productId,
        productName: product.name,
        productSku: product.sku,
        quantity: line.quantity,
      };
    });

    const documentNumber = this.generateDocumentNumber();

    return await this.prisma.$transaction(async (tx) => {
      const transfer = await tx.stockTransfer.create({
        data: {
          transferNumber: documentNumber,
          fromWarehouseId: fromWarehouse.id,
          toWarehouseId: toWarehouse.id,
          transferType: 'transfer',
          status: 'completed',
          requestedBy: userId,
          notes: dto.notes,
          items: {
            create: resolvedLines.map((line) => ({
              productId: line.productId,
              productName: line.productName,
              productSku: line.productSku,
              quantityRequested: new Decimal(line.quantity),
              quantitySent: new Decimal(line.quantity),
              quantityReceived: new Decimal(line.quantity),
            })),
          },
        },
        include: { items: true },
      });

      // Per-line: source OUT + destination IN + StockMovement rows
      // IGDERP-235 (OP3): collect outlet movements for OPEN opname sessions
      const openMovements: OpenMovementEntry[] = [];
      for (const line of resolvedLines) {
        // ── Source OUT ──
        const srcStock = await tx.productStock.findUnique({
          where: {
            productId_warehouseId: {
              productId: line.productId,
              warehouseId: fromWarehouse.id,
            },
          },
        });
        const srcBefore = srcStock ? Number(srcStock.quantityAvailable) : 0;
        if (!srcStock || srcBefore < line.quantity) {
          throw new BadRequestException(
            `Insufficient stock for "${line.productName}" (available: ${srcBefore}, requested: ${line.quantity})`,
          );
        }
        const srcAfter = srcBefore - line.quantity;
        await tx.productStock.update({
          where: {
            productId_warehouseId: {
              productId: line.productId,
              warehouseId: fromWarehouse.id,
            },
          },
          data: {
            quantityAvailable: new Decimal(srcAfter),
          },
        });
        await tx.stockMovement.create({
          data: {
            productId: line.productId,
            warehouseId: fromWarehouse.id,
            movementType: 'OUT',
            referenceType: 'TRANSFER',
            referenceId: transfer.id,
            quantityChange: new Decimal(-line.quantity),
            quantityBefore: new Decimal(srcBefore),
            quantityAfter: new Decimal(srcAfter),
            notes: `Transfer: ${documentNumber} - ${fromWarehouse.name} → ${toWarehouse.name}`,
            createdBy: userId,
          },
        });

        openMovements.push({
          warehouseId: fromWarehouse.id,
          productId: line.productId,
          quantityChange: -line.quantity,
          movementType: 'TRANSFER',
          referenceType: 'TRANSFER',
          referenceId: transfer.id,
          createdBy: userId,
        });

        // ── Destination IN (create row when missing) ──
        const dstStock = await tx.productStock.findUnique({
          where: {
            productId_warehouseId: {
              productId: line.productId,
              warehouseId: toWarehouse.id,
            },
          },
        });
        const dstBefore = dstStock ? Number(dstStock.quantityAvailable) : 0;
        const dstAfter = dstBefore + line.quantity;
        if (dstStock) {
          await tx.productStock.update({
            where: {
              productId_warehouseId: {
                productId: line.productId,
                warehouseId: toWarehouse.id,
              },
            },
            data: {
              quantityAvailable: new Decimal(dstAfter),
            },
          });
        } else {
          await tx.productStock.create({
            data: {
              productId: line.productId,
              warehouseId: toWarehouse.id,
              quantityAvailable: new Decimal(dstAfter),
              quantityReserved: new Decimal(0),
              quantityDamaged: new Decimal(0),
            },
          });
        }
        await tx.stockMovement.create({
          data: {
            productId: line.productId,
            warehouseId: toWarehouse.id,
            movementType: 'IN',
            referenceType: 'TRANSFER',
            referenceId: transfer.id,
            quantityChange: new Decimal(line.quantity),
            quantityBefore: new Decimal(dstBefore),
            quantityAfter: new Decimal(dstAfter),
            notes: `Transfer: ${documentNumber} - ${fromWarehouse.name} → ${toWarehouse.name}`,
            createdBy: userId,
          },
        });

        openMovements.push({
          warehouseId: toWarehouse.id,
          productId: line.productId,
          quantityChange: line.quantity,
          movementType: 'TRANSFER',
          referenceType: 'TRANSFER',
          referenceId: transfer.id,
          createdBy: userId,
        });
      }
      await recordOpenOpnameMovements(tx, openMovements);

      const doc = await tx.stockTransfer.findUnique({
        where: { id: transfer.id },
        include: {
          items: { include: { product: true } },
          fromWarehouse: { include: { outlet: true } },
          toWarehouse: { include: { outlet: true } },
        },
      });
      return this.serialize(doc);
    });
  }

  async findAll(query: {
    page?: number;
    limit?: number;
    outletId?: string;
    branchIds?: string[];
    warehouseId?: string;
    transferType?: string;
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
    if (query.transferType) {
      where.transferType = query.transferType;
    }
    if (outletId) {
      where.OR = [
        { fromWarehouse: { outletId } },
        { toWarehouse: { outletId } },
      ];
    }
    if (query.warehouseId) {
      where.OR = [
        { fromWarehouseId: query.warehouseId },
        { toWarehouseId: query.warehouseId },
      ];
    }
    if (branchIds?.length) {
      where.AND = [
        ...(Array.isArray(where.AND) ? where.AND : where.AND ? [where.AND] : []),
        {
          OR: [
            { fromWarehouse: { outletId: { in: branchIds } } },
            { toWarehouse: { outletId: { in: branchIds } } },
          ],
        },
      ];
    }

    const [data, total] = await Promise.all([
      this.prisma.stockTransfer.findMany({
        where,
        include: {
          items: { include: { product: true } },
          fromWarehouse: { include: { outlet: true } },
          toWarehouse: { include: { outlet: true } },
        },
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit,
      }),
      this.prisma.stockTransfer.count({ where }),
    ]);

    const requestedBys = Array.from(
      new Set(data.map((d) => d.requestedBy).filter(Boolean)),
    );
    const users = requestedBys.length
      ? await this.prisma.user.findMany({
          where: { id: { in: requestedBys } },
          select: { id: true, fullName: true },
        })
      : [];
    const userMap = new Map(users.map((u) => [u.id, u.fullName]));

    return {
      data: data.map((doc) => ({
        ...this.serialize(doc),
        picName: doc.requestedBy ? userMap.get(doc.requestedBy) || null : null,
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
    const doc = await this.prisma.stockTransfer.findUnique({
      where: { id },
      include: {
        items: { include: { product: true } },
        fromWarehouse: { include: { outlet: true } },
        toWarehouse: { include: { outlet: true } },
      },
    });
    if (!doc) {
      throw new NotFoundException('Transfer document not found');
    }
    if (req) {
      assertBranchAllowed(
        req,
        doc.fromWarehouse?.outletId ?? doc.toWarehouse?.outletId ?? null,
      );
    }

    let picName: string | null = null;
    if (doc.requestedBy) {
      const user = await this.prisma.user.findUnique({
        where: { id: doc.requestedBy },
        select: { id: true, fullName: true },
      });
      picName = user?.fullName || null;
    }

    return { ...this.serialize(doc), picName };
  }

  private serialize(doc: any) {
    return {
      ...doc,
      fromBranchId: doc.fromWarehouse?.outletId ?? null,
      toBranchId: doc.toWarehouse?.outletId ?? null,
      fromBranch: doc.fromWarehouse?.outlet ?? null,
      toBranch: doc.toWarehouse?.outlet ?? null,
      items: (doc.items || []).map((item: any) => ({
        ...item,
        quantityRequested: Number(item.quantityRequested),
        quantitySent: item.quantitySent !== null ? Number(item.quantitySent) : null,
        quantityReceived:
          item.quantityReceived !== null ? Number(item.quantityReceived) : null,
      })),
    };
  }

  // ── Supporting lists for the Transfer Stock form ──

  /**
   * Active GOOD OUTLET warehouses — optionally scoped to an outlet.
   * Used for both the source warehouse and the destination warehouse
   * (outlet mode).
   */
  async findWarehouses(outletId?: string, req?: any) {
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

  /**
   * Product search for the line picker. When warehouseId (the source
   * warehouse) is provided, each result carries the available quantity in
   * that warehouse so the picker can show remaining stock.
   */
  async searchProducts(q?: string, limit = 15, warehouseId?: string, req?: any) {
    await this.assertWarehouseBranchAllowed(req, warehouseId);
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
        unitId: true,
        unit: { select: { id: true, name: true } },
      },
      orderBy: { name: 'asc' },
      take: Math.min(limit, 50),
    });
    // IGDERP-392: exact-phrase hits float to the top.
    const rankedProducts = rankByPhrase(products, q, (p: any) => [p.name, p.sku, p.barcode]);

    let stockMap = new Map<string, number>();
    if (warehouseId) {
      const stocks = await this.prisma.productStock.findMany({
        where: {
          productId: { in: products.map((p) => p.id) },
          warehouseId,
        },
        select: { productId: true, quantityAvailable: true },
      });
      stockMap = new Map(
        stocks.map((s) => [s.productId, Number(s.quantityAvailable)]),
      );
    }

    return rankedProducts.map((p: any) => ({
      ...p,
      availableQuantity: stockMap.get(p.id) ?? 0,
    }));
  }
}
