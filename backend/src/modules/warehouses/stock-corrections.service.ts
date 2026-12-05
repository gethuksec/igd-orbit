import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Decimal } from '@prisma/client/runtime/library';
import { PrismaService } from '../../shared/services/prisma.service';
import { assertNoFreezeOpname } from '../inventory/opname-freeze.guard';
import { placeIntoRacks } from './rack-codegen';
import { rackDefaultCapacity } from './rack-codegen';
import { ListCorrectionsDto } from './dto/list-corrections.dto';
import { RequestStockCorrectionDto } from './dto/request-stock-correction.dto';

/**
 * Per-avalon stock corrections with approval (IGDERP-339).
 *
 * - MISCOUNT: fixes the avalon in place (rack stock + product ledger move
 *   together, roll-up like mutasi).
 * - DAMAGE_FOUND: found-damaged units leave the source avalon and park in
 *   central-bad -B racks (purchase-returns semantics).
 * - |new - old| above the RackSetting threshold stays PENDING until a
 *   reviewer approves; at/below applies immediately. Everything is
 *   append-only: the correction row keeps before/after + actor + timestamp.
 */
export const CORRECTION_KINDS = ['MISCOUNT', 'DAMAGE_FOUND'] as const;
export type CorrectionKind = (typeof CORRECTION_KINDS)[number];

export const CORRECTION_STATUSES = ['PENDING', 'APPROVED', 'REJECTED'] as const;

/** Mandatory reason dropdown values (IGDERP-339). */
export const CORRECTION_REASONS = [
  'Salah hitung awal',
  'Selisih opname',
  'Barang rusak ditemukan',
  'Label/kode tertukar',
  'Retur belum tercatat',
  'Lainnya',
] as const;

export const DEFAULT_CORRECTION_THRESHOLD = 5;

@Injectable()
export class StockCorrectionsService {
  constructor(private readonly prisma: PrismaService) {}

  async getThreshold(): Promise<number> {
    const row = await this.prisma.rackSetting.upsert({
      where: { id: 'global' },
      create: { id: 'global', defaultCapacity: 30 },
      update: {},
    });
    const v = Number((row as any).correctionThreshold ?? DEFAULT_CORRECTION_THRESHOLD);
    return Number.isInteger(v) && v >= 0 ? v : DEFAULT_CORRECTION_THRESHOLD;
  }

  /**
   * File a correction for one product in one avalon.
   * Auto-applies when |delta| <= threshold, else leaves PENDING.
   */
  async requestCorrection(
    warehouseId: string,
    rackId: string,
    dto: RequestStockCorrectionDto,
    userId: string,
  ) {
    const warehouse = await this.prisma.warehouse.findUnique({ where: { id: warehouseId } });
    if (!warehouse || warehouse.scope !== 'SYSTEM') {
      throw new BadRequestException('Corrections are only available in central warehouses');
    }
    const rack = await this.prisma.rack.findFirst({ where: { id: rackId, warehouseId } });
    if (!rack) throw new NotFoundException('Avalon not found');
    const product = await this.prisma.product.findUnique({ where: { id: dto.productId } });
    if (!product) throw new NotFoundException('Product not found');

    if (!CORRECTION_KINDS.includes(dto.kind as CorrectionKind)) {
      throw new BadRequestException('kind must be MISCOUNT or DAMAGE_FOUND');
    }
    if (!CORRECTION_REASONS.includes(dto.reason as (typeof CORRECTION_REASONS)[number])) {
      throw new BadRequestException('reason must be one of the allowed values');
    }
    if (dto.reason === 'Lainnya' && !dto.notes?.trim()) {
      throw new BadRequestException('notes are required when reason is Lainnya');
    }
    const newQty = Number(dto.newQuantity);
    if (!Number.isFinite(newQty) || newQty < 0) {
      throw new BadRequestException('newQuantity must be a non-negative number');
    }

    const stockRow = await this.prisma.rackStock.findUnique({
      where: { rackId_productId: { rackId, productId: dto.productId } },
    });
    const oldQty = Number(stockRow?.quantity ?? 0);
    const delta = newQty - oldQty;
    if (delta === 0) throw new BadRequestException('No change to correct');
    if (dto.kind === 'DAMAGE_FOUND' && delta > 0) {
      throw new BadRequestException('DAMAGE_FOUND can only reduce stock (damaged units found)');
    }
    await assertNoFreezeOpname(this.prisma, warehouseId, 'stock correction');

    const threshold = await this.getThreshold();
    const needsApproval = Math.abs(delta) > threshold;

    const created = await this.prisma.stockCorrection.create({
      data: {
        warehouseId,
        rackId,
        productId: dto.productId,
        oldQuantity: new Decimal(oldQty),
        newQuantity: new Decimal(newQty),
        kind: dto.kind,
        reason: dto.reason,
        notes: dto.notes?.trim() || null,
        status: needsApproval ? 'PENDING' : 'APPROVED',
        approvalThreshold: threshold,
        requestedBy: userId,
        ...(needsApproval ? {} : { appliedAt: new Date() }),
      },
    });

    if (!needsApproval) {
      await this.prisma.$transaction(async (tx: any) => {
        await this.applyCorrection(tx, created, warehouse, rack, product, oldQty, newQty, userId);
      });
    }
    return this.enrichOne(created);
  }

  /** Approve a pending correction and apply its stock effect. */
  async approveCorrection(id: string, reviewerId: string) {
    const corr = await this.prisma.stockCorrection.findUnique({ where: { id } });
    if (!corr) throw new NotFoundException('Correction not found');
    if (corr.status !== 'PENDING') {
      throw new BadRequestException('Only PENDING corrections can be approved');
    }
    await assertNoFreezeOpname(this.prisma, corr.warehouseId, 'stock correction approval');

    const [warehouse, rack, product] = await Promise.all([
      this.prisma.warehouse.findUnique({ where: { id: corr.warehouseId } }),
      this.prisma.rack.findFirst({ where: { id: corr.rackId, warehouseId: corr.warehouseId } }),
      this.prisma.product.findUnique({ where: { id: corr.productId } }),
    ]);
    if (!warehouse || !rack || !product) {
      throw new BadRequestException('Correction target no longer exists');
    }
    const oldQty = Number(corr.oldQuantity);
    const newQty = Number(corr.newQuantity);

    await this.prisma.$transaction(async (tx: any) => {
      await this.applyCorrection(tx, corr, warehouse, rack, product, oldQty, newQty, reviewerId);
      await tx.stockCorrection.update({
        where: { id },
        data: { status: 'APPROVED', reviewedBy: reviewerId, reviewedAt: new Date(), appliedAt: new Date() },
      });
    });
    return this.enrichOne({ ...corr, status: 'APPROVED' } as any);
  }

  /** Reject a pending correction — no stock effect. */
  async rejectCorrection(id: string, reviewerId: string, notes?: string) {
    const corr = await this.prisma.stockCorrection.findUnique({ where: { id } });
    if (!corr) throw new NotFoundException('Correction not found');
    if (corr.status !== 'PENDING') {
      throw new BadRequestException('Only PENDING corrections can be rejected');
    }
    const updated = await this.prisma.stockCorrection.update({
      where: { id },
      data: {
        status: 'REJECTED',
        reviewedBy: reviewerId,
        reviewedAt: new Date(),
        ...(notes?.trim() ? { notes: notes.trim() } : {}),
      },
    });
    return this.enrichOne(updated);
  }

  /**
   * Apply the stock effect of a correction inside a transaction.
   * MISCOUNT rewrites the avalon row; DAMAGE_FOUND evacuates the damaged
   * units to central-bad -B racks (purchase-returns semantics).
   */
  private async applyCorrection(
    tx: any,
    corr: any,
    warehouse: any,
    rack: any,
    product: any,
    oldQty: number,
    newQty: number,
    actorId: string,
  ) {
    const delta = newQty - oldQty;
    const label = `${corr.reason}${corr.notes ? ` - ${corr.notes}` : ''}`;

    if (corr.kind === 'MISCOUNT') {
      const row = await tx.rackStock.findUnique({
        where: { rackId_productId: { rackId: rack.id, productId: product.id } },
      });
      if (row) {
        await tx.rackStock.update({ where: { id: row.id }, data: { quantity: new Decimal(newQty) } });
      } else {
        await tx.rackStock.create({
          data: { rackId: rack.id, productId: product.id, quantity: new Decimal(newQty) },
        });
      }
      await tx.rack.update({
        where: { id: rack.id },
        data: { quantity: new Decimal(Number(rack.quantity ?? 0) + delta) },
      });
      const stock = await tx.productStock.findUnique({
        where: { productId_warehouseId: { productId: product.id, warehouseId: warehouse.id } },
      });
      if (stock) {
        await tx.productStock.update({
          where: { id: stock.id },
          data: { quantityAvailable: new Decimal(Number(stock.quantityAvailable) + delta) },
        });
      } else {
        await tx.productStock.create({
          data: {
            productId: product.id,
            warehouseId: warehouse.id,
            branchId: warehouse.outletId ?? null,
            quantityAvailable: new Decimal(Math.max(newQty, 0)),
            quantityReserved: new Decimal(0),
            quantityDamaged: new Decimal(0),
          },
        });
      }
      await tx.stockMovement.create({
        data: {
          productId: product.id,
          warehouseId: warehouse.id,
          branchId: warehouse.outletId ?? null,
          movementType: 'ADJUSTMENT',
          referenceType: 'CORRECTION',
          referenceId: corr.id,
          quantityChange: new Decimal(delta),
          quantityBefore: new Decimal(oldQty),
          quantityAfter: new Decimal(newQty),
          notes: `Koreksi ${rack.code}: ${label}`,
          createdBy: actorId,
        },
      });
      return;
    }

    // DAMAGE_FOUND: delta < 0 guaranteed by validation.
    const damaged = -delta;
    const row = await tx.rackStock.findUnique({
      where: { rackId_productId: { rackId: rack.id, productId: product.id } },
    });
    if (row) {
      await tx.rackStock.update({ where: { id: row.id }, data: { quantity: new Decimal(newQty) } });
    }
    await tx.rack.update({
      where: { id: rack.id },
      data: { quantity: new Decimal(Math.max(Number(rack.quantity ?? 0) - damaged, 0)) },
    });
    const srcStock = await tx.productStock.findUnique({
      where: { productId_warehouseId: { productId: product.id, warehouseId: warehouse.id } },
    });
    if (srcStock) {
      await tx.productStock.update({
        where: { id: srcStock.id },
        data: { quantityAvailable: new Decimal(Number(srcStock.quantityAvailable) - damaged) },
      });
    }
    await tx.stockMovement.create({
      data: {
        productId: product.id,
        warehouseId: warehouse.id,
        branchId: warehouse.outletId ?? null,
        movementType: 'ADJUSTMENT',
        referenceType: 'CORRECTION',
        referenceId: corr.id,
        quantityChange: new Decimal(-damaged),
        quantityBefore: new Decimal(oldQty),
        quantityAfter: new Decimal(newQty),
        notes: `Koreksi rusak ${rack.code}: ${label}`,
        createdBy: actorId,
      },
    });

    // Park the damaged units in central-bad -B racks.
    const badWarehouse = await tx.warehouse.findFirst({
      where: { type: 'BAD', scope: 'SYSTEM', isActive: true },
      orderBy: { createdAt: 'asc' },
    });
    if (!badWarehouse) throw new BadRequestException('Central Bad Stock warehouse not found');
    let badStock = await tx.productStock.findUnique({
      where: { productId_warehouseId: { productId: product.id, warehouseId: badWarehouse.id } },
    });
    if (!badStock) {
      badStock = await tx.productStock.create({
        data: {
          productId: product.id,
          warehouseId: badWarehouse.id,
          branchId: null,
          quantityAvailable: new Decimal(0),
          quantityReserved: new Decimal(0),
          quantityDamaged: new Decimal(0),
        },
      });
    }
    const badBefore = Number(badStock.quantityAvailable);
    await tx.productStock.update({
      where: { id: badStock.id },
      data: { quantityAvailable: new Decimal(badBefore + damaged) },
    });
    await tx.stockMovement.create({
      data: {
        productId: product.id,
        warehouseId: badWarehouse.id,
        branchId: null,
        movementType: 'ADJUSTMENT',
        referenceType: 'CORRECTION',
        referenceId: corr.id,
        quantityChange: new Decimal(damaged),
        quantityBefore: new Decimal(badBefore),
        quantityAfter: new Decimal(badBefore + damaged),
        notes: `Parkir rusak dari koreksi ${rack.code}: ${label}`,
        createdBy: actorId,
      },
    });
    await placeIntoRacks(tx, {
      warehouseId: badWarehouse.id,
      product: {
        productId: product.id,
        categoryId: product.categoryId ?? null,
        gradeText: product.grade ?? null,
        gradeId: product.gradeId ?? null,
      },
      warehouse: { type: badWarehouse.type ?? 'BAD', isMarketplace: (badWarehouse as any).isMarketplace ?? null },
      quantity: damaged,
      capacity: await rackDefaultCapacity(tx),
      isBad: true,
    });
  }

  /** Correction history for one avalon (optionally one product). */
  async listByRack(warehouseId: string, rackId: string, productId?: string) {
    const corrections = await this.prisma.stockCorrection.findMany({
      where: {
        warehouseId,
        rackId,
        ...(productId ? { productId } : {}),
      },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
    return this.enrichMany(corrections);
  }

  /** Global correction log with filters + pagination. */
  async listCorrections(query: ListCorrectionsDto) {
    const page = Math.max(Number(query.page ?? 1), 1);
    const limit = Math.min(Math.max(Number(query.limit ?? 20), 1), 100);
    const where: any = {};
    if (query.warehouseId) where.warehouseId = query.warehouseId;
    if (query.rackId) where.rackId = query.rackId;
    if (query.productId) where.productId = query.productId;
    if (query.status) where.status = query.status;
    if (query.kind) where.kind = query.kind;
    if (query.from || query.to) {
      where.createdAt = {};
      if (query.from) where.createdAt.gte = new Date(query.from);
      if (query.to) where.createdAt.lte = new Date(query.to);
    }
    const [total, rows] = await Promise.all([
      this.prisma.stockCorrection.count({ where }),
      this.prisma.stockCorrection.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
      }),
    ]);
    return {
      data: await this.enrichMany(rows),
      meta: { total, page, limit, totalPages: Math.max(Math.ceil(total / limit), 1) },
    };
  }

  /** XLSX export of the filtered log (IGD exports Excel only). */
  async exportCorrectionsXlsx(query: ListCorrectionsDto): Promise<Buffer> {
    const where: any = {};
    if (query.warehouseId) where.warehouseId = query.warehouseId;
    if (query.status) where.status = query.status;
    if (query.kind) where.kind = query.kind;
    if (query.from || query.to) {
      where.createdAt = {};
      if (query.from) where.createdAt.gte = new Date(query.from);
      if (query.to) where.createdAt.lte = new Date(query.to);
    }
    const rows = await this.prisma.stockCorrection.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      take: 5000,
    });
    const enriched = await this.enrichMany(rows);
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const ExcelJS = require('exceljs');
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Koreksi Stok');
    ws.columns = [
      { header: 'Tanggal', key: 'date', width: 20 },
      { header: 'Gudang', key: 'warehouse', width: 28 },
      { header: 'Avalon', key: 'rack', width: 16 },
      { header: 'Produk', key: 'product', width: 32 },
      { header: 'Jenis', key: 'kind', width: 14 },
      { header: 'Alasan', key: 'reason', width: 28 },
      { header: 'Qty Lama', key: 'oldQty', width: 12 },
      { header: 'Qty Baru', key: 'newQty', width: 12 },
      { header: 'Selisih', key: 'delta', width: 12 },
      { header: 'Status', key: 'status', width: 12 },
      { header: 'Diminta Oleh', key: 'requestedBy', width: 22 },
      { header: 'Direview Oleh', key: 'reviewedBy', width: 22 },
    ];
    for (const r of enriched) {
      ws.addRow({
        date: r.createdAt,
        warehouse: (r as any).warehouseName ?? '',
        rack: (r as any).rackCode ?? '',
        product: (r as any).productName ?? '',
        kind: r.kind === 'DAMAGE_FOUND' ? 'Rusak ditemukan' : 'Salah hitung',
        reason: r.reason,
        oldQty: Number(r.oldQuantity),
        newQty: Number(r.newQuantity),
        delta: Number(r.newQuantity) - Number(r.oldQuantity),
        status: r.status,
        requestedBy: (r as any).requestedByName ?? '',
        reviewedBy: (r as any).reviewedByName ?? '',
      });
    }
    ws.getRow(1).font = { bold: true };
    return Buffer.from(await wb.xlsx.writeBuffer());
  }

  private async enrichOne(corr: any) {
    const [enriched] = await this.enrichMany([corr]);
    return enriched;
  }

  private async enrichMany(corrections: any[]) {
    if (corrections.length === 0) return [];
    const productIds = [...new Set(corrections.map((c) => String(c.productId)))];
    const rackIds = [...new Set(corrections.map((c) => String(c.rackId)))];
    const warehouseIds = [...new Set(corrections.map((c) => String(c.warehouseId)))];
    const userIds = [...new Set(corrections.flatMap((c) => [c.requestedBy, c.reviewedBy].filter(Boolean).map(String)))];
    const [products, racks, warehouses, users] = await Promise.all([
      this.prisma.product.findMany({ where: { id: { in: productIds } }, select: { id: true, name: true } }),
      this.prisma.rack.findMany({ where: { id: { in: rackIds } }, select: { id: true, code: true } }),
      this.prisma.warehouse.findMany({ where: { id: { in: warehouseIds } }, select: { id: true, name: true } }),
      userIds.length > 0
        ? this.prisma.user.findMany({ where: { id: { in: userIds } }, select: { id: true, fullName: true } }).catch(() => [])
        : [],
    ]);
    const productMap = new Map(products.map((p: any) => [p.id, p.name]));
    const rackMap = new Map(racks.map((r: any) => [r.id, r.code]));
    const warehouseMap = new Map(warehouses.map((w: any) => [w.id, w.name]));
    const userMap = new Map((users as any[]).map((u: any) => [u.id, u.fullName ?? u.id]));
    return corrections.map((c) => ({
      ...c,
      oldQuantity: Number(c.oldQuantity),
      newQuantity: Number(c.newQuantity),
      productName: productMap.get(String(c.productId)) ?? null,
      rackCode: rackMap.get(String(c.rackId)) ?? null,
      warehouseName: warehouseMap.get(String(c.warehouseId)) ?? null,
      requestedByName: userMap.get(String(c.requestedBy)) ?? null,
      reviewedByName: c.reviewedBy ? (userMap.get(String(c.reviewedBy)) ?? null) : null,
    }));
  }
}
