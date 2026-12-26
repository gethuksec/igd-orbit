import {
  BadRequestException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { PrismaService } from '../../../shared/services/prisma.service';
import { CostingService } from '../../costing/costing.service';
import { buildPerWordOrSearch } from '../../../shared/services/search.utils';
import { CreatePurchaseReturnDto } from '../dto/create-purchase-return.dto';
import { Decimal } from '@prisma/client/runtime/library';
import { assertNoFreezeOpname } from '../../inventory/opname-freeze.guard';
import { placeIntoRacks, removeFromRacks, rackDefaultCapacity } from '../../warehouses/rack-codegen';
import { JournalEntriesService } from '../../finance/services/journal-entries.service';
import { CoaResolverService } from '../../finance/services/coa-resolver.service';
import {
  assertBranchAllowed,
  resolveBranchFilter,
} from '../../../common/branch-access.util';

/**
 * IGDERP-84 (S4): Retur Pembelian — purchase returns per supplier invoice.
 *
 * Two creation modes:
 *  - PO mode: pick a received PO → lines capped at received − already returned,
 *    unit price snapshotted from the PO; 1 invoice = 1 return (second → blocked).
 *  - Manual mode (first system deploy / pre-system invoices without PO data):
 *    supplier + free invoice number + manual unit prices; no cap from a PO
 *    (limited by available central-good stock).
 *
 * Stock semantics (locked decisions): central-good −qty (leaves the sellable
 * pool); the physical unit parks in central-bad until shipped back to supplier.
 */
@Injectable()
export class PurchaseReturnsService {
  constructor(
    private prisma: PrismaService,
    @Optional() private costing?: CostingService,
    @Optional() private journalEntriesService?: JournalEntriesService,
    @Optional() private coaResolver?: CoaResolverService,
  ) {}

  /** Generate return number: RTP-YYYYMMDD-XXXXXX. */
  private generateReturnNumber(): string {
    const date = new Date();
    const dateStr = date.toISOString().slice(0, 10).replace(/-/g, '');
    const random = Math.floor(Math.random() * 1000000)
      .toString()
      .padStart(6, '0');
    return `RTP-${dateStr}-${random}`;
  }

  private async getCentralWarehouses() {
    const goodWarehouse = await this.prisma.warehouse.findFirst({
      // IGDERP-340: the flagged marketplace warehouse is not central-good.
      where: { type: 'GOOD', scope: 'SYSTEM', isActive: true, isMarketplace: false },
      orderBy: { createdAt: 'asc' },
    });
    const badWarehouse = await this.prisma.warehouse.findFirst({
      where: { type: 'BAD', scope: 'SYSTEM', isActive: true },
      orderBy: { createdAt: 'asc' },
    });
    if (!goodWarehouse || !badWarehouse) {
      throw new BadRequestException(
        'Central Good/Bad Stock warehouse not found — apply prisma/inventory-warehouse-stock.sql',
      );
    }
    return { goodWarehouse, badWarehouse };
  }

  async create(dto: CreatePurchaseReturnDto, userId: string, req?: any) {
    if (!dto.reason || !dto.reason.trim()) {
      throw new BadRequestException('Alasan retur wajib diisi');
    }
    if (!dto.items || dto.items.length === 0) {
      throw new BadRequestException('Minimal satu item untuk diretur');
    }

    // Merge duplicate lines for the same product.
    const merged = new Map<
      string,
      { quantity: number; unitPrice?: number; reason?: string; notes?: string }
    >();
    for (const line of dto.items) {
      if (!line.quantity || line.quantity <= 0) {
        throw new BadRequestException('Jumlah retur harus lebih dari 0');
      }
      const prev = merged.get(line.product_id);
      merged.set(line.product_id, {
        quantity: (prev?.quantity || 0) + line.quantity,
        unitPrice: line.unit_price ?? prev?.unitPrice,
        reason: line.reason ?? prev?.reason,
        notes: line.notes ?? prev?.notes,
      });
    }

    const productIds = [...merged.keys()];
    const products = await this.prisma.product.findMany({
      where: { id: { in: productIds } },
      select: { id: true, name: true, categoryId: true, grade: true, gradeId: true },
    });
    const productById = new Map(products.map((p) => [p.id, p]));
    for (const pid of productIds) {
      if (!productById.has(pid)) {
        throw new BadRequestException(`Produk ${pid} tidak ditemukan`);
      }
    }

    const isManual = !dto.purchase_order_id;
    let po: any = null;
    let supplierId: string;
    let invoiceNumber: string;
    const returnedByProduct = new Map<string, number>();

    if (isManual) {
      // Manual mode — pre-system invoices (no PO data in the system yet).
      if (!dto.supplier_id) {
        throw new BadRequestException('Supplier wajib diisi untuk retur manual');
      }
      if (!dto.invoice_number || !dto.invoice_number.trim()) {
        throw new BadRequestException('Nomor invoice supplier wajib diisi');
      }
      const supplier = await this.prisma.supplier.findUnique({
        where: { id: dto.supplier_id },
        select: { id: true },
      });
      if (!supplier) {
        throw new NotFoundException('Supplier not found');
      }
      supplierId = dto.supplier_id;
      invoiceNumber = dto.invoice_number.trim();
    } else {
      // PO mode — lines capped at received − already returned (1 invoice = 1 return).
      po = await this.prisma.purchaseOrder.findUnique({
        where: { id: dto.purchase_order_id },
        include: { items: true },
      });
      if (!po) {
        throw new NotFoundException('Purchase order not found');
      }
      if (po.status !== 'received' && po.status !== 'partially_received') {
        throw new BadRequestException(
          'Retur pembelian hanya untuk PO yang sudah diterima (received / partially_received)',
        );
      }
      const existing = await this.prisma.purchaseReturn.findFirst({
        where: { purchaseOrderId: po.id },
        select: { returnNumber: true },
      });
      if (existing) {
        throw new BadRequestException(
          `Retur untuk invoice ini sudah dibuat (${existing.returnNumber})`,
        );
      }
      const priorReturns = await this.prisma.purchaseReturnItem.findMany({
        where: { purchaseReturn: { purchaseOrderId: po.id } },
        select: { productId: true, quantity: true },
      });
      for (const r of priorReturns) {
        returnedByProduct.set(
          r.productId,
          (returnedByProduct.get(r.productId) || 0) + Number(r.quantity),
        );
      }
      supplierId = po.supplierId;
      invoiceNumber = po.invoiceNumber || '';
    }

    if (req) {
      assertBranchAllowed(req, po?.branchId ?? null);
    }

    const poItemByProduct = new Map<string, any>(
      (po?.items || []).map((i: any) => [i.productId, i] as [string, any]),
    );
    const lines: Array<{
      productId: string;
      quantity: Decimal;
      unitPrice: Decimal;
      subtotal: Decimal;
      reason?: string;
      notes?: string;
      productName: string;
      categoryId: string | null;
      gradeText: string | null;
      gradeId: string | null;
    }> = [];

    for (const [productId, { quantity, unitPrice, reason, notes }] of merged.entries()) {
      let price: Decimal;
      if (isManual) {
        if (unitPrice == null) {
          throw new BadRequestException(
            'Harga satuan wajib diisi pada retur manual',
          );
        }
        if (unitPrice <= 0) {
          throw new BadRequestException('Harga satuan harus lebih dari 0');
        }
        price = new Decimal(unitPrice);
      } else {
        const poItem = poItemByProduct.get(productId);
        if (!poItem) {
          throw new BadRequestException(
            `Produk ${productId} tidak ada pada PO ini`,
          );
        }
        const received = Number(poItem.quantityReceived);
        const already = returnedByProduct.get(productId) || 0;
        if (quantity > received - already) {
          throw new BadRequestException(
            `Jumlah retur melebihi jumlah diterima (maks ${received - already})`,
          );
        }
        price = new Decimal(poItem.unitPrice);
      }
      lines.push({
        productId,
        quantity: new Decimal(quantity),
        unitPrice: price,
        subtotal: price.times(quantity),
        reason,
        notes,
        productName: productById.get(productId)?.name || productId,
        categoryId: productById.get(productId)?.categoryId ?? null,
        gradeText: productById.get(productId)?.grade ?? null,
        gradeId: productById.get(productId)?.gradeId ?? null,
      });
    }

    const { goodWarehouse, badWarehouse } = await this.getCentralWarehouses();
    // IGDERP-259: freeze — active SO warehouse cannot transact (purchase return)
    await assertNoFreezeOpname(this.prisma, goodWarehouse.id, 'return stock to supplier');
    await assertNoFreezeOpname(this.prisma, badWarehouse.id, 'return stock to supplier');
    const returnNumber = this.generateReturnNumber();

    return await this.prisma.$transaction(async (tx) => {
      const totalQty = lines.reduce((s, l) => s + Number(l.quantity), 0);
      const totalValue = lines.reduce(
        (s, l) => s.plus(l.subtotal),
        new Decimal(0),
      );

      const created = await tx.purchaseReturn.create({
        data: {
          returnNumber,
          purchaseOrderId: po?.id ?? null,
          supplierId,
          invoiceNumber: invoiceNumber || null,
          processedBy: userId,
          reason: dto.reason.trim(),
          notes: dto.notes ?? null,
          totalQty: new Decimal(totalQty),
          totalValue,
          items: {
            create: lines.map((l) => ({
              productId: l.productId,
              quantity: l.quantity,
              unitPrice: l.unitPrice,
              subtotal: l.subtotal,
              reason: l.reason ?? null,
              notes: l.notes ?? null,
            })),
          },
        },
      });

      for (const line of lines) {
        const qty = Number(line.quantity);

        // Central-good −qty
        const goodStock = await tx.productStock.findUnique({
          where: {
            productId_warehouseId: {
              productId: line.productId,
              warehouseId: goodWarehouse.id,
            },
          },
        });
        const goodBefore = goodStock ? Number(goodStock.quantityAvailable) : 0;
        if (goodBefore < qty) {
          throw new BadRequestException(
            `Stok central-good tidak cukup untuk retur (${line.productName}: tersedia ${goodBefore})`,
          );
        }
        const goodAfter = goodBefore - qty;
        // IGDERP-385: consume FIFO at central-good; the parked bad-stock lot
        // inherits the same cost so valuation survives the return.
        const fifo = this.costing
          ? await this.costing.consumeFifo(tx as any, {
              productId: line.productId,
              warehouseId: goodWarehouse.id,
              quantity: qty,
              referenceType: 'PURCHASE_RETURN',
              referenceId: created.id,
              fallbackUnitCost: (line as any).costPrice ?? (line as any).unitPrice ?? 0,
            })
          : null;
        await tx.productStock.update({
          where: {
            productId_warehouseId: {
              productId: line.productId,
              warehouseId: goodWarehouse.id,
            },
          },
          data: { quantityAvailable: new Decimal(goodAfter) },
        });
        await tx.stockMovement.create({
          data: {
            productId: line.productId,
            warehouseId: goodWarehouse.id,
            movementType: 'OUT',
            referenceType: 'PURCHASE_RETURN',
            referenceId: created.id,
            quantityChange: new Decimal(-qty),
            quantityBefore: new Decimal(goodBefore),
            quantityAfter: new Decimal(goodAfter),
            unitCost: fifo ? fifo.unitCost : null,
            notes: `Retur pembelian ${returnNumber} — ${line.productName} (${qty} unit)`,
            createdBy: userId,
          },
        });

        // IGDERP-326 R2: returned units leave the good racks (FIFO, oldest first).
        try {
          await removeFromRacks(tx as any, {
            warehouseId: goodWarehouse.id,
            productId: line.productId,
            quantity: qty,
          });
        } catch (rackErr) {
          console.warn('[rack] good issue skipped (purchase return continues):', (rackErr as Error)?.message);
        }

        // Central-bad +qty (parks until shipped back to the supplier)
        let badStock = await tx.productStock.findUnique({
          where: {
            productId_warehouseId: {
              productId: line.productId,
              warehouseId: badWarehouse.id,
            },
          },
        });
        if (!badStock) {
          badStock = await tx.productStock.create({
            data: {
              productId: line.productId,
              warehouseId: badWarehouse.id,
              quantityAvailable: new Decimal(0),
              quantityReserved: new Decimal(0),
              quantityDamaged: new Decimal(0),
            },
          });
        }
        const badBefore = Number(badStock.quantityAvailable);
        const badAfter = badBefore + qty;
        await tx.productStock.update({
          where: {
            productId_warehouseId: {
              productId: line.productId,
              warehouseId: badWarehouse.id,
            },
          },
          data: { quantityAvailable: new Decimal(badAfter) },
        });
        await tx.stockMovement.create({
          data: {
            productId: line.productId,
            warehouseId: badWarehouse.id,
            movementType: 'IN',
            referenceType: 'PURCHASE_RETURN',
            referenceId: created.id,
            quantityChange: new Decimal(qty),
            quantityBefore: new Decimal(badBefore),
            quantityAfter: new Decimal(badAfter),
            unitCost: fifo ? fifo.unitCost : null,
            notes: `Retur pembelian ${returnNumber} — parkir central-bad (menunggu dikirim ke supplier)`,
            createdBy: userId,
          },
        });

        // IGDERP-385: parked units keep their FIFO cost in central-bad.
        await this.costing?.createLot(tx as any, {
          productId: line.productId,
          warehouseId: badWarehouse.id,
          sourceType: 'PURCHASE_RETURN',
          sourceId: created.id,
          sourceNumber: returnNumber,
          unitCost: fifo ? fifo.unitCost : Number((line as any).costPrice ?? 0),
          quantity: qty,
          receivedAt: new Date(),
        });

        // IGDERP-326 R2: parked units land in -B bad racks.
        try {
          await placeIntoRacks(tx as any, {
            warehouseId: badWarehouse.id,
            product: {
              productId: line.productId,
              categoryId: line.categoryId,
              gradeText: line.gradeText,
              gradeId: line.gradeId,
            },
            warehouse: { type: (badWarehouse as any).type ?? 'BAD', isMarketplace: (badWarehouse as any).isMarketplace ?? null },
            quantity: qty,
            capacity: await rackDefaultCapacity(tx as any),
            isBad: true,
          });
        } catch (rackErr) {
          console.warn('[rack] bad placement skipped (purchase return continues):', (rackErr as Error)?.message);
        }
      }

      const full = await tx.purchaseReturn.findUnique({
        where: { id: created.id },
        include: {
          purchaseOrder: {
            select: { id: true, poNumber: true, invoiceNumber: true, status: true },
          },
          supplier: { select: { id: true, name: true, supplierCode: true } },
          processedByUser: { select: { id: true, fullName: true } },
          items: {
            include: { product: { select: { id: true, name: true, sku: true } } },
          },
        },
      });
      return this.mapReturn(full);
    });
  }

  async findAll(params: {
    page?: number;
    limit?: number;
    search?: string;
    purchaseOrderId?: string;
    branchId?: string;
    branchIds?: string[];
  }, req?: any) {
    if (req) {
      const requestedBranchId =
        params.branchId === 'all' ? undefined : params.branchId;
      const filter = resolveBranchFilter(req, requestedBranchId);
      params.branchId = filter.branchId;
      params.branchIds = filter.all ? undefined : filter.branchIds;
    }
    const page = params.page && params.page > 0 ? params.page : 1;
    const limit = Math.min(params.limit || 20, 100);
    const where: any = {};
    if (params.purchaseOrderId) where.purchaseOrderId = params.purchaseOrderId;
    if (params.branchId && params.branchId !== 'all') {
      where.branchId = params.branchId;
    } else if (params.branchIds?.length) {
      where.branchId = { in: params.branchIds };
    }
    if (params.search && params.search.trim()) {
      const q = params.search.trim();
      const prFilter = buildPerWordOrSearch(q, (word) => [
        { returnNumber: { contains: word, mode: 'insensitive' } },
        { invoiceNumber: { contains: word, mode: 'insensitive' } },
        { purchaseOrder: { poNumber: { contains: word, mode: 'insensitive' } } },
        { supplier: { name: { contains: word, mode: 'insensitive' } } },
      ]);
      if (prFilter) where.AND = prFilter;
    }
    const [data, total] = await Promise.all([
      this.prisma.purchaseReturn.findMany({
        where,
        include: {
          purchaseOrder: { select: { id: true, poNumber: true, status: true } },
          supplier: { select: { id: true, name: true, supplierCode: true } },
          branch: { select: { id: true, code: true, name: true } },
          warehouse: { select: { id: true, code: true, name: true } },
          sourceSalesReturn: {
            select: { id: true, returnNumber: true, transactionId: true },
          },
          processedByUser: { select: { id: true, fullName: true } },
          items: { select: { id: true, quantity: true } },
        },
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
      }),
      this.prisma.purchaseReturn.count({ where }),
    ]);
    return {
      data: data.map((r) => this.mapReturn(r)),
      meta: { total, page, limit, totalPages: Math.ceil(total / limit) },
    };
  }

  async findById(id: string, req?: any) {
    const found = await this.prisma.purchaseReturn.findUnique({
      where: { id },
      include: {
        purchaseOrder: {
          select: { id: true, poNumber: true, invoiceNumber: true, status: true, branchId: true },
        },
        supplier: { select: { id: true, name: true, supplierCode: true } },
        branch: { select: { id: true, code: true, name: true } },
        warehouse: { select: { id: true, code: true, name: true } },
        sourceSalesReturn: {
          select: { id: true, returnNumber: true, transactionId: true },
        },
        processedByUser: { select: { id: true, fullName: true } },
        completedByUser: { select: { id: true, fullName: true } },
        items: {
          include: { product: { select: { id: true, name: true, sku: true } } },
        },
      },
    });
    if (!found) {
      throw new NotFoundException('Purchase return not found');
    }
    if (req) {
      assertBranchAllowed(req, found.branchId ?? found.purchaseOrder?.branchId ?? null);
    }
    return this.mapReturn(found);
  }

  /**
   * Completion: the physical units are shipped back to the supplier —
   * central-bad −qty + an audit movement. One-way (pending → completed).
   */
  async complete(
    id: string,
    userId: string,
    notes?: string,
    refund?: { method?: string; coaId?: string },
    req?: any,
  ) {
    const ret = await this.prisma.purchaseReturn.findUnique({
      where: { id },
      include: { items: true, purchaseOrder: { select: { id: true, branchId: true, poNumber: true } } },
    });
    if (!ret) {
      throw new NotFoundException('Purchase return not found');
    }
    if (req) {
      assertBranchAllowed(req, ret.branchId ?? ret.purchaseOrder?.branchId ?? null);
    }
    if (ret.status === 'completed') {
      throw new BadRequestException('Retur ini sudah diselesaikan');
    }

    const badWarehouse = await this.prisma.warehouse.findFirst({
      where: { type: 'BAD', scope: 'SYSTEM', isActive: true },
      orderBy: { createdAt: 'asc' },
    });
    if (!badWarehouse) {
      throw new BadRequestException(
        'Central Bad Stock warehouse not found — apply prisma/inventory-warehouse-stock.sql',
      );
    }
    // IGDERP-259: freeze — active SO warehouse cannot transact (complete purchase return)
    await assertNoFreezeOpname(this.prisma, badWarehouse.id, 'complete a purchase return');

    return await this.prisma.$transaction(async (tx) => {
      for (const item of ret.items) {
        const qty = Number(item.quantity);
        const badStock = await tx.productStock.findUnique({
          where: {
            productId_warehouseId: {
              productId: item.productId,
              warehouseId: badWarehouse.id,
            },
          },
        });
        const before = badStock ? Number(badStock.quantityAvailable) : 0;
        if (before < qty) {
          throw new BadRequestException(
            `Stok central-bad tidak cukup untuk menyelesaikan retur (butuh ${qty}, tersedia ${before})`,
          );
        }
        const after = before - qty;
        await tx.productStock.update({
          where: {
            productId_warehouseId: {
              productId: item.productId,
              warehouseId: badWarehouse.id,
            },
          },
          data: { quantityAvailable: new Decimal(after) },
        });
        await tx.stockMovement.create({
          data: {
            productId: item.productId,
            warehouseId: badWarehouse.id,
            movementType: 'OUT',
            referenceType: 'PURCHASE_RETURN',
            referenceId: ret.id,
            quantityChange: new Decimal(-qty),
            quantityBefore: new Decimal(before),
            quantityAfter: new Decimal(after),
            notes: `Retur pembelian ${ret.returnNumber} — dikirim ke supplier (selesai)`,
            createdBy: userId,
          },
        });
      }

      const updated = await tx.purchaseReturn.update({
        where: { id },
        data: {
          status: 'completed',
          completedAt: new Date(),
          completedBy: userId,
          completionNotes: notes?.trim() || null,
        },
        include: {
          purchaseOrder: {
            select: { id: true, poNumber: true, invoiceNumber: true, status: true },
          },
          supplier: { select: { id: true, name: true, supplierCode: true } },
          processedByUser: { select: { id: true, fullName: true } },
          completedByUser: { select: { id: true, fullName: true } },
          items: {
            include: { product: { select: { id: true, name: true, sku: true } } },
          },
        },
      });

      // Atomic CoA posting: DR AP (or Kas/Bank for cash refund), CR Purchase Return
      if (this.journalEntriesService && this.coaResolver) {
        const amount = Number(ret.totalValue ?? 0);
        if (amount > 0) {
          const branchId = (ret as any).purchaseOrder?.branchId ?? null;
          const refundMethod = (refund?.method || 'ap').toLowerCase();
          let debitAccount;
          if (refundMethod !== 'ap' || refund?.coaId) {
            if (refund?.coaId) {
              debitAccount = await this.coaResolver.resolve(tx as any, 'EXPLICIT', {
                branchId,
                explicitCoaId: refund.coaId,
              });
            } else {
              const mappingKey = refundMethod === 'cash' ? 'CASH_SPP' : 'BANK_SPP';
              debitAccount = await this.coaResolver.resolve(tx as any, mappingKey, { branchId });
            }
          } else {
            debitAccount = await this.coaResolver.resolve(tx as any, 'AP', { branchId });
          }
          const purchaseReturnAccount = await this.coaResolver.resolve(tx as any, 'PURCHASE_RETURN', { branchId });
          await this.journalEntriesService.postAutoEntry(tx as any, {
            entryDate: new Date(),
            description: `Purchase Return ${ret.returnNumber}`,
            referenceType: 'purchase_return',
            referenceId: ret.id,
            createdBy: userId,
            notes,
            lines: [
              {
                accountId: debitAccount.id,
                debitAmount: amount,
                creditAmount: 0,
                lineDescription: `Retur pembelian ${ret.returnNumber}`,
                branchId,
              },
              {
                accountId: purchaseReturnAccount.id,
                debitAmount: 0,
                creditAmount: amount,
                lineDescription: `Retur pembelian ${ret.returnNumber}`,
                branchId,
              },
            ],
          });
        }
      }

      return this.mapReturn(updated);
    });
  }

  /** Decimal → number mapping for API output (Prisma Decimals serialize as strings). */
  private mapReturn(r: any) {
    if (!r) return r;
    const num = (v: any) =>
      v instanceof Decimal ? v.toNumber() : v == null ? v : Number(v);
    return {
      ...r,
      totalQty: num(r.totalQty),
      totalValue: num(r.totalValue),
      items: (r.items || []).map((i: any) => ({
        ...i,
        quantity: num(i.quantity),
        unitPrice: num(i.unitPrice),
        subtotal: num(i.subtotal),
      })),
    };
  }
}
