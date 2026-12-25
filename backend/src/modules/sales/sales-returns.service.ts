import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { Decimal } from '@prisma/client/runtime/library';
import { assertNoFreezeOpname } from '../inventory/opname-freeze.guard';
import {
  recordOpenOpnameMovements,
  type OpenMovementEntry,
} from '../inventory/opname-movement.recorder';
import { PrismaService } from '../../shared/services/prisma.service';
import { CoaResolverService } from '../finance/services/coa-resolver.service';
import { JournalEntriesService } from '../finance/services/journal-entries.service';
import { resolvePaymentMethodOrThrow } from '../payment-methods/payment-methods.service';
import { placeIntoRacks, rackDefaultCapacity } from '../warehouses/rack-codegen';
import { CostingService } from '../costing/costing.service';
import { StorageService } from '../../shared/services/storage.service';
import { BranchFilter } from '../../common/branch-access.util';
import { CreateSalesReturnDto } from './dto';
import { buildPerWordOrSearch } from '../../shared/services/search.utils';

/**
 * Kept for backward-compatible imports/reference only. The service resolves
 * the centralized BAD warehouse dynamically by master-data attributes — never
 * by this UUID.
 */
export const CENTRAL_BAD_WAREHOUSE_ID = '00000000-0000-4000-8000-000000000001';

const PROOF_MAX_SIZE = 10 * 1024 * 1024;
const PROOF_MIME_EXTENSIONS: Record<string, string> = {
  'application/pdf': 'pdf',
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};
const PROOF_ALLOWED_EXTENSIONS = ['pdf', 'jpg', 'jpeg', 'png', 'webp'];
const EXPLICIT_COA_ALLOWED_TYPES = ['ASSET', 'LIABILITY'];
const ROUNDING_TOLERANCE = 0.01;

type ReturnItemInput = NonNullable<CreateSalesReturnDto['items']>[number];

interface ReturnLine {
  transactionItemId: string | null;
  productId: string;
  productName: string;
  productSku: string | null;
  product: any;
  quantity: number;
  unitPrice: number;
  discount: number;
  subtotal: number;
  unitCost: number;
  batchNumber: string | null;
  serialNumber: string | null;
}

@Injectable()
export class SalesReturnsService {
  constructor(
    private prisma: PrismaService,
    private readonly coaResolver: CoaResolverService,
    private readonly journalEntriesService: JournalEntriesService,
    @Optional() private readonly costing?: CostingService,
    @Optional() private readonly storage?: StorageService,
  ) {}

  private num(value: any): number {
    if (value === null || value === undefined) return 0;
    if (typeof value === 'number') return Number.isFinite(value) ? value : 0;
    if (typeof value?.toNumber === 'function') {
      const n = value.toNumber();
      return Number.isFinite(n) ? n : 0;
    }
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : 0;
  }

  private round2(value: any): number {
    const n = this.num(value);
    return Math.round((n + Number.EPSILON) * 100) / 100;
  }

  private cents(value: any): number {
    return Math.round(this.round2(value) * 100);
  }

  private centsToNumber(cents: number): number {
    return Math.round(cents) / 100;
  }

  private generateReturnNumber(): string {
    const dateStr = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    const random = Math.floor(Math.random() * 1000000)
      .toString()
      .padStart(6, '0');
    return `RET-${dateStr}-${random}`;
  }

  private normalizeBranchFilter(raw: any): BranchFilter | undefined {
    if (!raw) return undefined;
    if (typeof raw === 'object' && 'all' in raw) {
      return raw as BranchFilter;
    }
    if (typeof raw === 'object' && Array.isArray(raw.branchIds)) {
      return { branchIds: raw.branchIds, all: false };
    }
    return undefined;
  }

  private assertBranchAllowed(branchId: string | null | undefined, rawFilter?: any) {
    const branchFilter = this.normalizeBranchFilter(rawFilter);
    if (!branchFilter) return;
    if (branchFilter.all) return;

    if (Array.isArray(branchFilter.branchIds) && branchFilter.branchIds.length === 0) {
      throw new ForbiddenException('Anda tidak memiliki akses ke cabang ini');
    }
    if (branchFilter.branchId) {
      if (!branchId || branchFilter.branchId !== branchId) {
        throw new ForbiddenException('Anda tidak memiliki akses ke cabang ini');
      }
      return;
    }
    if (
      Array.isArray(branchFilter.branchIds) &&
      branchFilter.branchIds.length > 0 &&
      (!branchId || !branchFilter.branchIds.includes(branchId))
    ) {
      throw new ForbiddenException('Anda tidak memiliki akses ke cabang ini');
    }
  }

  private generateTransferPurchaseReturnNumber(): string {
    const dateStr = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    const suffix = Math.floor(Math.random() * 1000000)
      .toString()
      .padStart(6, '0');
    return `RTP-TO-${dateStr}-${suffix}`;
  }

  private async findLinkedPurchaseOrder(
    client: any,
    transactionId: string,
    includeGoodsReceipts = false,
  ): Promise<any> {
    const delegate = client?.purchaseOrder;
    if (!delegate) return null;
    const args: any = { where: { sourceSalesTransactionId: transactionId } };
    if (includeGoodsReceipts) args.include = { goodsReceipts: true };
    if (typeof delegate.findUnique === 'function') {
      const found = await delegate.findUnique(args);
      if (found) return found;
    }
    if (typeof delegate.findFirst === 'function') {
      return await delegate.findFirst(args);
    }
    return null;
  }

  private async createTransferOutletCascade(
    tx: any,
    transaction: any,
    retur: any,
    reason: string,
    userId: string,
  ): Promise<any> {
    let linkedPo = await this.findLinkedPurchaseOrder(
      tx,
      transaction.id,
      false,
    );
    if (!linkedPo) {
      linkedPo = await this.findLinkedPurchaseOrder(
        this.prisma,
        transaction.id,
        false,
      );
    }
    if (!linkedPo) {
      throw new BadRequestException(
        'Purchase Order Transfer Outlet tidak ditemukan',
      );
    }

    const targetWarehouseId = transaction.targetWarehouseId;
    const targetBranchId = transaction.targetBranchId ?? null;
    if (!targetWarehouseId) {
      throw new BadRequestException(
        'Stok di gudang tujuan tidak mencukupi untuk retur Transfer Outlet',
      );
    }
    const stockChecks: Array<{ item: any; targetStock: any }> = [];
    for (const item of transaction.items) {
      const targetStock = await tx.productStock.findUnique({
        where: {
          productId_warehouseId: {
            productId: item.productId,
            warehouseId: targetWarehouseId,
          },
        },
      });
      const available = targetStock ? Number(targetStock.quantityAvailable) : 0;
      if (!targetStock || available < Number(item.quantity)) {
        throw new BadRequestException(
          'Stok di gudang tujuan tidak mencukupi untuk retur Transfer Outlet',
        );
      }
      stockChecks.push({ item, targetStock });
    }

    const totalQty = transaction.items.reduce(
      (sum: number, item: any) => sum + Number(item.quantity),
      0,
    );
    const transferPurchaseReturn = await (tx as any).purchaseReturn.create({
      data: {
        returnNumber: this.generateTransferPurchaseReturnNumber(),
        purchaseOrderId: linkedPo.id,
        supplierId: linkedPo.supplierId,
        branchId: targetBranchId,
        warehouseId: targetWarehouseId,
        sourceSalesReturnId: retur.id,
        invoiceNumber: transaction.transactionNumber,
        processedBy: userId,
        completedBy: userId,
        completedAt: new Date(),
        reason: `Retur otomatis dari Transfer Outlet ${transaction.transactionNumber}: ${reason}`,
        totalQty: new Decimal(totalQty),
        totalValue: transaction.total,
        status: 'completed',
        items: {
          create: transaction.items.map((item: any) => {
            const qty = new Decimal(item.quantity ?? 0);
            const unitPrice = new Decimal(item.unitPrice ?? 0);
            const subtotal =
              item.subtotal != null
                ? new Decimal(item.subtotal)
                : qty.mul(unitPrice);
            return {
              productId: item.productId,
              quantity: qty,
              unitPrice,
              subtotal,
              reason,
              notes: item.notes ?? null,
            };
          }),
        },
      },
    });

    const sourceWarehouseId = transaction.warehouseId;
    for (const { item, targetStock } of stockChecks) {
      const qty = Number(item.quantity);
      const fallbackCost = Number((item as any).product?.costPrice ?? 0);
      let fifo: any = null;
      if (
        this.costing &&
        typeof (this.costing as any).consumeFifo === 'function'
      ) {
        fifo = await (this.costing as any).consumeFifo(tx as any, {
          productId: item.productId,
          warehouseId: targetWarehouseId,
          quantity: qty,
          referenceType: 'PURCHASE_RETURN',
          referenceId: transferPurchaseReturn?.id,
          fallbackUnitCost: fallbackCost,
        });
      }
      const targetBefore = Number(targetStock.quantityAvailable);
      const targetAfter = targetBefore - qty;
      await tx.productStock.update({
        where: { id: targetStock.id },
        data: { quantityAvailable: new Decimal(targetAfter) },
      });
      await tx.stockMovement.create({
        data: {
          productId: item.productId,
          warehouseId: targetWarehouseId,
          branchId: targetBranchId,
          movementType: 'OUT',
          referenceType: 'PURCHASE_RETURN',
          referenceId: transferPurchaseReturn?.id ?? null,
          quantityChange: new Decimal(-qty),
          quantityBefore: new Decimal(targetBefore),
          quantityAfter: new Decimal(targetAfter),
          unitCost: fifo?.unitCost ?? null,
          batchNumber: item.batchNumber || null,
          serialNumber: item.serialNumber || null,
          createdBy: userId,
          notes: `Retur Transfer Outlet ${retur.returnNumber} - keluar dari gudang tujuan`,
        },
      });

      if (sourceWarehouseId) {
        const sourceStock = await tx.productStock.findUnique({
          where: {
            productId_warehouseId: {
              productId: item.productId,
              warehouseId: sourceWarehouseId,
            },
          },
        });
        const sourceBefore = sourceStock
          ? Number(sourceStock.quantityAvailable)
          : 0;
        const sourceAfter = sourceBefore + qty;
        if (sourceStock) {
          await tx.productStock.update({
            where: { id: sourceStock.id },
            data: { quantityAvailable: new Decimal(sourceAfter) },
          });
        } else if (typeof tx.productStock.create === 'function') {
          await tx.productStock.create({
            data: {
              productId: item.productId,
              warehouseId: sourceWarehouseId,
              branchId: transaction.branchId ?? null,
              quantityAvailable: new Decimal(sourceAfter),
              quantityReserved: new Decimal(0),
              quantityDamaged: new Decimal(0),
            },
          });
        } else if (typeof (tx.productStock as any).upsert === 'function') {
          await (tx.productStock as any).upsert({
            where: {
              productId_warehouseId: {
                productId: item.productId,
                warehouseId: sourceWarehouseId,
              },
            },
            create: {
              productId: item.productId,
              warehouseId: sourceWarehouseId,
              branchId: transaction.branchId ?? null,
              quantityAvailable: new Decimal(sourceAfter),
            },
            update: { quantityAvailable: new Decimal(sourceAfter) },
          });
        }
        const inboundUnitCost =
          fifo?.unitCost != null
            ? new Decimal(fifo.unitCost as any)
            : new Decimal(fallbackCost);
        await tx.stockMovement.create({
          data: {
            productId: item.productId,
            warehouseId: sourceWarehouseId,
            branchId: transaction.branchId,
            movementType: 'IN',
            referenceType: 'SALES_RETURN',
            referenceId: retur.id,
            quantityChange: new Decimal(qty),
            quantityBefore: new Decimal(sourceBefore),
            quantityAfter: new Decimal(sourceAfter),
            unitCost: inboundUnitCost,
            batchNumber: item.batchNumber || null,
            serialNumber: item.serialNumber || null,
            createdBy: userId,
            notes: `Retur Transfer Outlet ${retur.returnNumber} - kembali ke gudang asal`,
          },
        });
        if (
          this.costing &&
          typeof (this.costing as any).createLot === 'function'
        ) {
          await (this.costing as any).createLot(tx as any, {
            productId: item.productId,
            warehouseId: sourceWarehouseId,
            sourceType: 'PURCHASE_RETURN',
            sourceId: retur.id,
            sourceNumber: retur.returnNumber,
            unitCost: fifo?.unitCost ?? fallbackCost,
            quantity: qty,
            receivedAt: new Date(),
          });
        }
      }
    }

    // Buyer-side Purchase Return GL
    const total = Number(transaction.total ?? 0);
    const taxAmount = Math.max(
      0,
      Math.min(Number(transaction.taxAmount ?? 0), total),
    );
    const netAmount = total - taxAmount;
    const buyerBranchId = targetBranchId ?? null;
    const description = `Retur Pembelian Transfer Outlet ${transaction.transactionNumber}`;
    const lines: Array<{
      accountId: string;
      debitAmount: number;
      creditAmount: number;
      lineDescription?: string;
      branchId?: string | null;
    }> = [];
    const apAccount = await this.coaResolver.resolve(tx as any, 'AP', {
      branchId: buyerBranchId,
    });
    lines.push({
      accountId: apAccount.id,
      debitAmount: total,
      creditAmount: 0,
      lineDescription: description,
      branchId: buyerBranchId,
    });
    if (netAmount > 0) {
      const inventoryAccount = await this.coaResolver.resolve(
        tx as any,
        'INVENTORY',
        { branchId: buyerBranchId },
      );
      lines.push({
        accountId: inventoryAccount.id,
        debitAmount: 0,
        creditAmount: netAmount,
        lineDescription: description,
        branchId: buyerBranchId,
      });
    }
    if (taxAmount > 0) {
      const ppnInAccount = await this.coaResolver.resolve(
        tx as any,
        'PPN_IN',
        { branchId: buyerBranchId },
      );
      lines.push({
        accountId: ppnInAccount.id,
        debitAmount: 0,
        creditAmount: taxAmount,
        lineDescription: description,
        branchId: buyerBranchId,
      });
    }
    if (lines.length >= 2) {
      await this.journalEntriesService.postAutoEntry(tx as any, {
        entryDate: new Date(),
        description,
        referenceType: 'purchase_return',
        referenceId: transferPurchaseReturn?.id,
        createdBy: userId,
        lines,
      });
    }
    return transferPurchaseReturn;
  }

  private async loadPriorReturns(tx: any, transactionId: string): Promise<any[]> {
    if (typeof tx?.salesReturn?.findMany === 'function') {
      const rows = await tx.salesReturn.findMany({
        where: { transactionId },
        include: { items: true },
      });
      if (Array.isArray(rows)) return rows;
    }
    if (typeof tx?.salesReturnItem?.findMany === 'function') {
      const items = await tx.salesReturnItem.findMany({
        where: { salesReturn: { transactionId } },
      });
      if (Array.isArray(items)) return [{ items }];
    }
    return [];
  }

  private sumPriorReturnedAmount(priorReturns: any[]): number {
    let totalCents = 0;
    for (const ret of priorReturns ?? []) {
      if (ret?.refundAmount !== undefined && ret?.refundAmount !== null) {
        totalCents += this.cents(ret.refundAmount);
        continue;
      }
      if (
        ret?.cashReturnAmount !== undefined ||
        ret?.creditReturnAmount !== undefined
      ) {
        totalCents +=
          this.cents(ret.cashReturnAmount) + this.cents(ret.creditReturnAmount);
        continue;
      }
      const itemsSubtotal = (ret?.items ?? []).reduce(
        (sum: number, item: any) => sum + this.cents(item.subtotal),
        0,
      );
      totalCents +=
        itemsSubtotal +
        this.cents(ret?.shippingRefund) -
        this.cents(ret?.discountAdjustment) +
        this.cents(ret?.roundingAdjustment);
    }
    return this.centsToNumber(totalCents);
  }

  private subtractMoney(a: number, b: number): number {
    return this.centsToNumber(this.cents(a) - this.cents(b));
  }

  private clampNonNegative(value: number): number {
    return Math.max(0, this.round2(value));
  }

  private async findTransactionInsideTx(
    tx: any,
    transactionId: string,
    include: any,
  ): Promise<any> {
    if (typeof tx?.salesTransaction?.findUnique === 'function') {
      return tx.salesTransaction.findUnique({
        where: { id: transactionId },
        include,
      });
    }
    return this.prisma.salesTransaction.findUnique({
      where: { id: transactionId },
      include,
    });
  }

  private txItemUnitPrice(txItem: any, transaction: any): number {
    if (txItem?.unitPrice !== undefined && txItem?.unitPrice !== null) {
      return this.round2(txItem.unitPrice);
    }
    const qty = this.num(txItem?.quantity);
    if (
      txItem?.subtotal !== undefined &&
      txItem?.subtotal !== null &&
      qty > 0
    ) {
      return this.round2(this.num(txItem.subtotal) / qty);
    }
    const totalQty = (transaction?.items ?? []).reduce(
      (sum: number, item: any) => sum + this.num(item.quantity),
      0,
    );
    if (qty > 0 && totalQty > 0) {
      return this.round2(this.num(transaction?.total) / totalQty);
    }
    return 0;
  }

  private txItemDiscountTotal(txItem: any, unitPrice: number): number {
    if (txItem?.discountAmount !== undefined && txItem?.discountAmount !== null) {
      return this.round2(txItem.discountAmount);
    }
    const qty = this.num(txItem?.quantity);
    const subtotal = txItem?.subtotal;
    if (subtotal !== undefined && subtotal !== null) {
      return Math.max(0, this.round2(qty * unitPrice - this.num(subtotal)));
    }
    return 0;
  }

  private async resolveUnitCost(
    tx: any,
    transactionId: string | null | undefined,
    productId: string,
    txItem: any,
    product: any,
  ): Promise<number> {
    if (transactionId && typeof tx?.stockMovement?.findFirst === 'function') {
      const movement = await tx.stockMovement.findFirst({
        where: {
          referenceId: transactionId,
          productId,
          referenceType: 'SALE',
          movementType: 'OUT',
        },
        orderBy: { createdAt: 'desc' },
      });
      if (movement?.unitCost !== undefined && movement?.unitCost !== null) {
        return this.round2(movement.unitCost);
      }
    }
    if (txItem?.unitCost !== undefined && txItem?.unitCost !== null) {
      return this.round2(txItem.unitCost);
    }
    return this.round2(product?.costPrice ?? 0);
  }

  private async resolveProduct(tx: any, productId: string): Promise<any> {
    if (typeof tx?.product?.findUnique === 'function') {
      const product = await tx.product.findUnique({ where: { id: productId } });
      if (product) return product;
    }
    return null;
  }

  private async resolveTargetWarehouse(tx: any, dto: CreateSalesReturnDto) {
    let warehouse: any;
    if (dto.warehouseId) {
      if (typeof tx?.warehouse?.findUnique === 'function') {
        warehouse = await tx.warehouse.findUnique({
          where: { id: dto.warehouseId },
        });
      } else if (typeof tx?.warehouse?.findFirst === 'function') {
        warehouse = await tx.warehouse.findFirst({
          where: { id: dto.warehouseId, deletedAt: null },
        });
      }
      if (!warehouse || warehouse.isActive === false || warehouse.deletedAt) {
        throw new BadRequestException(
          'Gudang tujuan tidak ditemukan atau tidak aktif',
        );
      }
      return warehouse;
    }

    if (typeof tx?.warehouse?.findFirst === 'function') {
      warehouse = await tx.warehouse.findFirst({
        where: {
          type: 'BAD',
          scope: 'SYSTEM',
          isActive: true,
          deletedAt: null,
        },
      });
    }
    if (!warehouse) {
      throw new BadRequestException(
        'Gudang BAD (Central Bad Stock) belum dikonfigurasi',
      );
    }
    return warehouse;
  }

  private async validateExplicitCoa(tx: any, coaId: string): Promise<any | null> {
    if (typeof tx?.chartOfAccount?.findFirst !== 'function') {
      return null;
    }
    const account = await tx.chartOfAccount.findFirst({
      where: { id: coaId, isActive: true, isHeader: false },
    });
    if (!account) {
      throw new BadRequestException(
        `Akun CoA yang dipilih (${coaId}) tidak ditemukan, tidak aktif, atau merupakan akun header`,
      );
    }
    if (
      account.accountType &&
      !EXPLICIT_COA_ALLOWED_TYPES.includes(account.accountType)
    ) {
      throw new BadRequestException(
        `Akun CoA yang dipilih (${coaId}) memiliki tipe yang tidak diizinkan`,
      );
    }
    return account;
  }

  private async resolvePaidAmount(tx: any, transaction: any): Promise<number> {
    const payments = Array.isArray(transaction?.payments)
      ? transaction.payments
      : [];
    const paymentPaidCents = payments
      .filter(
        (p: any) =>
          p?.paymentMethod !== 'credit' &&
          (!p?.status || p.status === 'completed' || p.status === 'paid'),
      )
      .reduce((sum: number, p: any) => sum + this.cents(p.amount), 0);

    let arPayments: any[] = [];
    if (typeof tx?.aRPayment?.findMany === 'function') {
      const rows = await tx.aRPayment.findMany({
        where: { invoiceId: transaction.id },
      });
      if (Array.isArray(rows)) arPayments = rows;
    } else if (typeof this.prisma?.aRPayment?.findMany === 'function') {
      const rows = await this.prisma.aRPayment.findMany({
        where: { invoiceId: transaction.id },
      });
      if (Array.isArray(rows)) arPayments = rows;
    }
    const arPaidCents = arPayments.reduce(
      (sum: number, p: any) => sum + this.cents(p.amount),
      0,
    );
    return this.centsToNumber(paymentPaidCents + arPaidCents);
  }

  private mapReturnItemLine(rawLine: ReturnLine) {
    return {
      transactionItemId: rawLine.transactionItemId ?? null,
      productId: rawLine.productId,
      productName: rawLine.productName,
      productSku: rawLine.productSku,
      quantity: new Decimal(rawLine.quantity),
      unitPrice: new Decimal(this.round2(rawLine.unitPrice)),
      discount: new Decimal(this.round2(rawLine.discount)),
      subtotal: new Decimal(this.round2(rawLine.subtotal)),
      unitCost: new Decimal(this.round2(rawLine.unitCost)),
      batchNumber: rawLine.batchNumber ?? null,
      serialNumber: rawLine.serialNumber ?? null,
    };
  }

  /**
   * Create a sales return atomically.
   * Supports invoice mode (partial/multiple per invoice) and manual/Tanpa
   * Faktur mode, AR/Cash split, deposit/exchange Option A, dynamic BAD
   * warehouse, FIFO StockLot, mirrored journal and complete audit trail.
   */
  async create(
    dto: CreateSalesReturnDto,
    userId: string,
    rawBranchFilter?: BranchFilter,
  ) {
    const branchFilter = this.normalizeBranchFilter(rawBranchFilter);
    const mode = dto.mode ?? 'invoice';
    if (mode !== 'invoice' && mode !== 'manual') {
      throw new BadRequestException('Mode retur tidak valid');
    }

    const reason = String(dto.reason ?? '').trim();
    if (!reason) {
      throw new BadRequestException('Alasan retur wajib diisi');
    }

    const settlementType = dto.settlementType;
    if (!['cash', 'deposit', 'exchange', 'credit'].includes(settlementType)) {
      throw new BadRequestException('Penyelesaian retur tidak valid');
    }

    const shippingRefund = this.round2(dto.shippingRefund ?? 0);
    const discountAdjustment = this.round2(dto.discountAdjustment ?? 0);
    const roundingAdjustment = this.round2(dto.roundingAdjustment ?? 0);
    if (shippingRefund < 0) {
      throw new BadRequestException('Ongkir retur tidak boleh negatif');
    }
    if (discountAdjustment < 0) {
      throw new BadRequestException('Potongan retur tidak boleh negatif');
    }

    const refundMethodInput = String(dto.refundMethod ?? '').trim();
    const isDepositSettlement =
      settlementType === 'deposit' ||
      refundMethodInput.toLowerCase() === 'deposit';
    const isExchangeSettlement = settlementType === 'exchange';

    let returnDate = new Date();
    if (dto.returnDate) {
      returnDate = new Date(dto.returnDate);
      if (Number.isNaN(returnDate.getTime())) {
        throw new BadRequestException('Tanggal retur tidak valid');
      }
    }

    if (mode === 'invoice') {
      if (!dto.transactionId) {
        throw new BadRequestException('transactionId wajib diisi untuk mode invoice');
      }
    } else {
      if (!dto.branchId) {
        throw new BadRequestException('branchId wajib diisi untuk mode manual');
      }
      if (!dto.customerId) {
        throw new BadRequestException('customerId wajib diisi untuk mode manual');
      }
      if (!dto.items || dto.items.length === 0) {
        throw new BadRequestException('Minimal satu item untuk diretur');
      }
      this.assertBranchAllowed(dto.branchId, branchFilter);
    }

    // IGDERP-388: validate and canonicalize cash refund method before writes.
    let refundMethod: string | null = null;
    if (settlementType === 'cash' && refundMethodInput) {
      const method = await resolvePaymentMethodOrThrow(
        this.prisma,
        refundMethodInput,
        'sr',
      );
      refundMethod = method.code;
    } else if (refundMethodInput) {
      refundMethod = refundMethodInput;
    }

    for (let attempt = 0; attempt < 5; attempt++) {
      try {
        return await this.prisma.$transaction(async (tx) => {
          let transaction: any = null;
          let targetBranchId: string;
          let targetCustomerId: string | null;
          let returnedLines: ReturnLine[] = [];
          let priorReturns: any[] = [];
          let totalReturnedBefore = 0;
          let maxReturnAmount: number | null = null;
          let paidAmount = 0;
          let unpaidAmount = 0;
          let allItemsReturned = false;
          let remainingAmountAfter = 0;
          let transactionItemMap = new Map<string, any>();
          let isTransferOutlet = false;
          let transferPurchaseReturn: any = null;

          if (mode === 'invoice') {
            transaction = await this.findTransactionInsideTx(
              tx,
              dto.transactionId as string,
              {
                items: { include: { product: true } },
                customer: true,
                payments: true,
              },
            );
            if (!transaction) {
              throw new NotFoundException('Transaksi tidak ditemukan');
            }
            this.assertBranchAllowed(transaction.branchId, branchFilter);
            if (!['completed', 'partial_retur'].includes(transaction.status)) {
              throw new BadRequestException(
                'Retur hanya dapat dibuat dari transaksi berstatus Selesai atau Retur Sebagian',
              );
            }

            isTransferOutlet = (transaction as any).isTransferOutlet === true;
            targetBranchId = transaction.branchId;
            targetCustomerId = transaction.customerId ?? dto.customerId ?? null;

            priorReturns = await this.loadPriorReturns(tx, transaction.id);
            const priorItems = priorReturns.flatMap((ret: any) =>
              Array.isArray(ret?.items) ? ret.items : [],
            );
            const returnedQtyByItem = new Map<string, number>();
            const returnedQtyByProduct = new Map<string, number>();
            for (const priorItem of priorItems) {
              const qty = this.num(priorItem.quantity);
              if (priorItem.transactionItemId) {
                returnedQtyByItem.set(
                  priorItem.transactionItemId,
                  (returnedQtyByItem.get(priorItem.transactionItemId) ?? 0) + qty,
                );
              } else if (priorItem.productId) {
                returnedQtyByProduct.set(
                  priorItem.productId,
                  (returnedQtyByProduct.get(priorItem.productId) ?? 0) + qty,
                );
              }
            }
            totalReturnedBefore = this.sumPriorReturnedAmount(priorReturns);
            const transactionTotal = this.round2(transaction.total);
            maxReturnAmount = this.clampNonNegative(
              this.subtractMoney(transactionTotal, totalReturnedBefore),
            );
            paidAmount = await this.resolvePaidAmount(tx, transaction);
            unpaidAmount = this.clampNonNegative(
              this.round2(maxReturnAmount - paidAmount),
            );

            const txItems = Array.isArray(transaction.items)
              ? transaction.items
              : [];
            txItems.forEach((item: any) => {
              if (item?.id) transactionItemMap.set(item.id, item);
            });

            const remainingQtyFor = (txItem: any): number => {
              const sold = this.num(txItem.quantity);
              const returned = txItem?.id
                ? returnedQtyByItem.get(txItem.id) ?? 0
                : returnedQtyByProduct.get(txItem.productId) ?? 0;
              return Math.max(0, sold - returned);
            };

            const inputItems: ReturnItemInput[] =
              dto.items && dto.items.length > 0
                ? dto.items
                : txItems
                    .filter((item: any) => remainingQtyFor(item) > 0)
                    .map((item: any) => ({
                      transactionItemId: item.id,
                      productId: item.productId,
                      quantity: remainingQtyFor(item),
                    }));

            if (inputItems.length === 0) {
              throw new BadRequestException(
                'Semua item transaksi sudah diretur',
              );
            }

            const requestedQtyByTxItem = new Map<string, number>();
            for (const raw of inputItems) {
              const quantity = this.num(raw.quantity);
              if (!Number.isFinite(quantity) || quantity <= 0) {
                throw new BadRequestException('Jumlah retur harus lebih dari 0');
              }

              let txItem: any = null;
              if (raw.transactionItemId) {
                txItem = transactionItemMap.get(raw.transactionItemId);
              } else if (raw.productId) {
                txItem = txItems.find(
                  (item: any) =>
                    item.productId === raw.productId && remainingQtyFor(item) > 0,
                );
              }
              if (!txItem) {
                throw new BadRequestException(
                  'Item transaksi tidak ditemukan pada faktur ini',
                );
              }
              if (raw.productId && raw.productId !== txItem.productId) {
                throw new BadRequestException(
                  'productId tidak sesuai dengan item transaksi',
                );
              }
              const key = txItem.id ?? `${txItem.productId}:${txItem.quantity}`;
              const alreadyRequested = requestedQtyByTxItem.get(key) ?? 0;
              const remaining = remainingQtyFor(txItem);
              if (alreadyRequested + quantity > remaining + 0.0001) {
                throw new BadRequestException(
                  `Jumlah retur melebihi sisa yang dapat diretur (maks ${remaining})`,
                );
              }
              requestedQtyByTxItem.set(key, alreadyRequested + quantity);

              const product =
                txItem.product ?? (await this.resolveProduct(tx, txItem.productId));
              const unitPrice =
                raw.unitPrice !== undefined && raw.unitPrice !== null
                  ? this.round2(raw.unitPrice)
                  : this.txItemUnitPrice(txItem, transaction);
              if (unitPrice < 0) {
                throw new BadRequestException('Harga satuan tidak boleh negatif');
              }
              const qtySold = this.num(txItem.quantity);
              const originalDiscount = this.txItemDiscountTotal(txItem, unitPrice);
              const discount =
                raw.discount !== undefined && raw.discount !== null
                  ? this.round2(raw.discount)
                  : qtySold > 0
                    ? this.round2(originalDiscount * (quantity / qtySold))
                    : 0;
              if (discount < 0) {
                throw new BadRequestException('Diskon tidak boleh negatif');
              }
              const gross = this.round2(quantity * unitPrice);
              const subtotal = this.round2(gross - discount);
              if (subtotal < 0) {
                throw new BadRequestException(
                  'Diskon melebihi nilai barang yang diretur',
                );
              }
              const unitCost = await this.resolveUnitCost(
                tx,
                transaction.id,
                txItem.productId,
                txItem,
                product,
              );

              returnedLines.push({
                transactionItemId: txItem.id ?? null,
                productId: txItem.productId,
                productName:
                  txItem.productName ?? product?.name ?? txItem.productId,
                productSku: txItem.productSku ?? product?.sku ?? null,
                product,
                quantity,
                unitPrice,
                discount,
                subtotal,
                unitCost,
                batchNumber: txItem.batchNumber ?? null,
                serialNumber: txItem.serialNumber ?? null,
              });
            }

            allItemsReturned = txItems.every((item: any) => {
              const key = item.id ?? `${item.productId}:${item.quantity}`;
              const remaining = remainingQtyFor(item);
              const requested = requestedQtyByTxItem.get(key) ?? 0;
              return remaining - requested <= 0.0001;
            });
          } else {
            targetBranchId = dto.branchId as string;
            targetCustomerId = dto.customerId ?? null;

            for (const raw of dto.items ?? []) {
              if (!raw.productId) {
                throw new BadRequestException('productId wajib diisi');
              }
              const quantity = this.num(raw.quantity);
              if (!Number.isFinite(quantity) || quantity <= 0) {
                throw new BadRequestException('Jumlah retur harus lebih dari 0');
              }
              if (
                raw.unitPrice === undefined ||
                raw.unitPrice === null ||
                !Number.isFinite(Number(raw.unitPrice)) ||
                Number(raw.unitPrice) < 0
              ) {
                throw new BadRequestException(
                  'Harga satuan wajib diisi dan tidak boleh negatif',
                );
              }
              const unitPrice = this.round2(raw.unitPrice);
              const discount = this.round2(raw.discount ?? 0);
              if (discount < 0) {
                throw new BadRequestException('Diskon tidak boleh negatif');
              }
              const gross = this.round2(quantity * unitPrice);
              const subtotal = this.round2(gross - discount);
              if (subtotal < 0) {
                throw new BadRequestException(
                  'Diskon melebihi nilai barang yang diretur',
                );
              }

              const product = await this.resolveProduct(tx, raw.productId);
              const unitCost = await this.resolveUnitCost(
                tx,
                null,
                raw.productId,
                null,
                product,
              );
              returnedLines.push({
                transactionItemId: null,
                productId: raw.productId,
                productName: product?.name ?? raw.productId,
                productSku: product?.sku ?? null,
                product,
                quantity,
                unitPrice,
                discount,
                subtotal,
                unitCost,
                batchNumber: null,
                serialNumber: null,
              });
            }
            if (returnedLines.length === 0) {
              throw new BadRequestException('Minimal satu item untuk diretur');
            }
          }

          const subtotal = this.round2(
            returnedLines.reduce((sum, line) => sum + this.cents(line.subtotal), 0) / 100,
          );
          let totalReturn = this.round2(
            subtotal + shippingRefund - discountAdjustment + roundingAdjustment,
          );
          if (mode === 'invoice') {
            if (totalReturn <= 0) {
              throw new BadRequestException(
                'Total retur harus lebih dari 0',
              );
            }
            if (
              maxReturnAmount !== null &&
              totalReturn > maxReturnAmount + ROUNDING_TOLERANCE
            ) {
              throw new BadRequestException(
                `Total retur melebihi sisa nilai faktur (maks ${maxReturnAmount})`,
              );
            }
            if (maxReturnAmount !== null && totalReturn > maxReturnAmount) {
              totalReturn = maxReturnAmount;
            }
          } else if (totalReturn < 0) {
            throw new BadRequestException('Total retur tidak boleh negatif');
          }

          if (isTransferOutlet) {
            totalReturn = this.round2(transaction.total);
          }

          let creditReturnAmount = 0;
          let cashReturnAmount = 0;

          if (mode === 'invoice') {
            creditReturnAmount = this.round2(
              Math.min(totalReturn, Math.max(0, unpaidAmount)),
            );
            cashReturnAmount = this.round2(totalReturn - creditReturnAmount);
            const maxCash = this.clampNonNegative(paidAmount);
            if (cashReturnAmount > maxCash + ROUNDING_TOLERANCE) {
              const excess = this.round2(cashReturnAmount - maxCash);
              cashReturnAmount = maxCash;
              creditReturnAmount = this.round2(creditReturnAmount + excess);
            } else if (cashReturnAmount > maxCash) {
              cashReturnAmount = maxCash;
              creditReturnAmount = this.round2(
                totalReturn - cashReturnAmount,
              );
            }
          } else {
            creditReturnAmount =
              dto.isConsignment === true && settlementType === 'credit'
                ? totalReturn
                : 0;
            cashReturnAmount = this.round2(totalReturn - creditReturnAmount);
          }

          if (isDepositSettlement && !targetCustomerId) {
            throw new BadRequestException(
              'Customer wajib diisi untuk retur dengan penyelesaian deposit',
            );
          }

          let targetWarehouse: any = null;
          if (!isTransferOutlet) {
            targetWarehouse = await this.resolveTargetWarehouse(tx, dto);
            await assertNoFreezeOpname(
              tx,
              targetWarehouse.id,
              'process a sales return',
            );
          }

          let explicitCoaAccount: any = null;
          if (dto.coaId) {
            explicitCoaAccount = await this.validateExplicitCoa(tx, dto.coaId);
            if (!explicitCoaAccount) {
              explicitCoaAccount = await this.coaResolver.resolve(
                tx as any,
                'SALES_RETURN_SPP',
                { branchId: targetBranchId, explicitCoaId: dto.coaId },
              );
            }
          }

          const returnData = {
            returnNumber: this.generateReturnNumber(),
            transactionId: transaction?.id ?? null,
            branchId: targetBranchId,
            customerId: targetCustomerId,
            processedBy: userId,
            mode,
            warehouseId: isTransferOutlet ? null : targetWarehouse.id,
            salesPersonId:
              dto.salesPersonId ?? transaction?.salesPersonId ?? null,
            returnDate,
            reason,
            reasonCategory: dto.reasonCategory?.trim() || null,
            notes: dto.notes ?? null,
            isConsignment: dto.isConsignment === true,
            settlementType,
            refundMethod,
            coaId: dto.coaId ?? null,
            subtotal: new Decimal(subtotal),
            shippingRefund: new Decimal(shippingRefund),
            discountAdjustment: new Decimal(discountAdjustment),
            roundingAdjustment: new Decimal(roundingAdjustment),
            creditReturnAmount: new Decimal(creditReturnAmount),
            cashReturnAmount: new Decimal(cashReturnAmount),
            refundAmount: new Decimal(totalReturn),
            referenceNumber: dto.referenceNumber?.trim() || null,
            items: {
              create: returnedLines.map((line) =>
                this.mapReturnItemLine(line),
              ),
            },
          };

          const retur = await tx.salesReturn.create({ data: returnData });

          if (isTransferOutlet && transaction) {
            await tx.salesTransaction.update({
              where: { id: transaction.id },
              data: {
                status: 'retur',
                paymentStatus:
                  settlementType === 'cash'
                    ? 'refunded'
                    : transaction.paymentStatus,
              },
            });
            if (settlementType === 'cash') {
              await tx.payment.updateMany({
                where: { transactionId: transaction.id },
                data: { status: 'refunded' },
              });
            }
            transferPurchaseReturn = await this.createTransferOutletCascade(
              tx,
              transaction,
              retur,
              reason,
              userId,
            );
          } else {
          if (mode === 'invoice' && transaction) {
            remainingAmountAfter =
              maxReturnAmount !== null
                ? this.clampNonNegative(
                    this.subtractMoney(maxReturnAmount, totalReturn),
                  )
                : 0;
            const isFullReturn =
              allItemsReturned || remainingAmountAfter <= 0.01;
            const refunded =
              isFullReturn &&
              cashReturnAmount > 0 &&
              (settlementType === 'cash' ||
                settlementType === 'deposit' ||
                isDepositSettlement);
            const nextPaymentStatus = refunded
              ? 'refunded'
              : transaction.paymentStatus;
            await tx.salesTransaction.update({
              where: { id: transaction.id },
              data: {
                status: isFullReturn ? 'retur' : 'completed',
                paymentStatus: nextPaymentStatus,
              },
            });

            if (refunded && typeof tx.payment?.updateMany === 'function') {
              await tx.payment.updateMany({
                where: {
                  transactionId: transaction.id,
                  status: { in: ['completed', 'paid'] },
                },
                data: { status: 'refunded' },
              });
            }
          }

          // AR split: reduce Customer.creditUsed only for the AR portion.
          if (
            mode === 'invoice' &&
            creditReturnAmount > 0 &&
            targetCustomerId &&
            typeof tx.customer?.update === 'function'
          ) {
            await tx.customer.update({
              where: { id: targetCustomerId },
              data: {
                creditUsed: {
                  decrement: new Decimal(creditReturnAmount),
                },
              },
            });
          }

          // Deposit / Exchange Option A subledger.
          const shouldCreditDeposit =
            isDepositSettlement || isExchangeSettlement;
          if (isDepositSettlement && !targetCustomerId) {
            throw new BadRequestException(
              'Customer wajib diisi untuk retur dengan penyelesaian deposit',
            );
          }
          if (
            shouldCreditDeposit &&
            targetCustomerId &&
            cashReturnAmount > 0
          ) {
            if (typeof tx.customerDeposit?.create === 'function') {
              await tx.customerDeposit.create({
                data: {
                  customerId: targetCustomerId,
                  amount: new Decimal(cashReturnAmount),
                  type: 'return_credit',
                  referenceId: retur.id,
                  notes: `Retur ${retur.returnNumber} (${settlementType})`,
                },
              });
            }
            if (typeof tx.customer?.update === 'function') {
              await tx.customer.update({
                where: { id: targetCustomerId },
                data: {
                  depositBalance: {
                    increment: new Decimal(cashReturnAmount),
                  },
                },
              });
            }
          }

          // Inventory destination + FIFO lot + racks + open opname capture.
          const stockBranchId =
            targetWarehouse.scope === 'SYSTEM'
              ? null
              : targetWarehouse.outletId ?? null;
          const openMovements: OpenMovementEntry[] = [];

          for (const line of returnedLines) {
            const qty = line.quantity;
            const stock = await tx.productStock.findUnique({
              where: {
                productId_warehouseId: {
                  productId: line.productId,
                  warehouseId: targetWarehouse.id,
                },
              },
            });
            const before = stock ? this.num(stock.quantityAvailable) : 0;
            const after = before + qty;
            await tx.productStock.upsert({
              where: {
                productId_warehouseId: {
                  productId: line.productId,
                  warehouseId: targetWarehouse.id,
                },
              },
              create: {
                productId: line.productId,
                warehouseId: targetWarehouse.id,
                branchId: stockBranchId,
                quantityAvailable: new Decimal(after),
              },
              update: { quantityAvailable: new Decimal(after) },
            });

            await tx.stockMovement.create({
              data: {
                productId: line.productId,
                warehouseId: targetWarehouse.id,
                branchId: stockBranchId,
                movementType: 'IN',
                referenceType: 'SALES_RETURN',
                referenceId: retur.id,
                quantityChange: new Decimal(qty),
                quantityBefore: new Decimal(before),
                quantityAfter: new Decimal(after),
                unitCost: new Decimal(this.round2(line.unitCost)),
                batchNumber: line.batchNumber ?? null,
                serialNumber: line.serialNumber ?? null,
                createdBy: userId,
                notes: `Retur ${retur.returnNumber} · ${
                  transaction?.transactionNumber ?? dto.referenceNumber ?? 'Tanpa Faktur'
                }`,
              },
            });

            openMovements.push({
              warehouseId: targetWarehouse.id,
              productId: line.productId,
              quantityChange: qty,
              movementType: 'RETURN',
              referenceType: 'SALES_RETURN',
              referenceId: retur.id,
              createdBy: userId,
            });

            const lotArgs = {
              productId: line.productId,
              warehouseId: targetWarehouse.id,
              sourceType: 'SALES_RETURN' as const,
              sourceId: retur.id,
              sourceNumber: retur.returnNumber,
              unitCost: this.round2(line.unitCost),
              quantity: qty,
              receivedAt: returnDate,
            };
            if (this.costing) {
              await this.costing.createLot(tx as any, lotArgs);
            } else if (typeof (tx as any)?.stockLot?.create === 'function') {
              await new CostingService().createLot(tx as any, lotArgs);
            }

            if ((targetWarehouse.type ?? 'BAD') === 'BAD') {
              await placeIntoRacks(tx as any, {
                warehouseId: targetWarehouse.id,
                product: {
                  productId: line.productId,
                  categoryId: line.product?.categoryId ?? null,
                  gradeText: line.product?.grade ?? null,
                  gradeId: line.product?.gradeId ?? null,
                },
                warehouse: {
                  type: targetWarehouse.type ?? 'BAD',
                  isMarketplace: targetWarehouse.isMarketplace ?? null,
                },
                quantity: qty,
                capacity: await rackDefaultCapacity(tx as any),
                isBad: true,
              });
            }
          }
          await recordOpenOpnameMovements(tx as any, openMovements);

          // Mirrored accounting journal (sales reversal + restock COGS).
          const lines: Array<{
            accountId: string;
            debitAmount: number;
            creditAmount: number;
            lineDescription?: string;
            branchId?: string | null;
          }> = [];
          const returLabel = retur.returnNumber || retur.id;
          const invoiceTaxCents =
            transaction?.taxAmount !== undefined
              ? this.cents(transaction.taxAmount)
              : 0;
          let taxPortionCents = 0;
          if (invoiceTaxCents > 0 && transaction) {
            const invoiceBaseCents = Math.max(
              0,
              transaction?.subtotal !== undefined &&
                transaction?.subtotal !== null
                ? this.cents(transaction.subtotal)
                : this.cents(transaction.total) - invoiceTaxCents,
            );
            const subtotalCents = this.cents(subtotal);
            if (invoiceBaseCents > 0) {
              const ratio = Math.min(1, subtotalCents / invoiceBaseCents);
              taxPortionCents = Math.min(
                subtotalCents,
                Math.round(invoiceTaxCents * ratio),
              );
            }
          }

          if (totalReturn > 0 || subtotal > 0 || shippingRefund > 0 || discountAdjustment > 0) {
            const subtotalCents = this.cents(subtotal);
            const shippingCents = this.cents(shippingRefund);
            const discountCents = this.cents(discountAdjustment);
            const roundingCents = this.cents(roundingAdjustment);
            const salesReturnDebitCents =
              subtotalCents - taxPortionCents + roundingCents;

            if (salesReturnDebitCents > 0) {
              const returnAccount = await this.coaResolver.resolve(
                tx as any,
                'SALES_RETURN_SPP',
                { branchId: targetBranchId },
              );
              lines.push({
                accountId: returnAccount.id,
                debitAmount: this.centsToNumber(salesReturnDebitCents),
                creditAmount: 0,
                lineDescription: `Retur penjualan ${returLabel}`,
                branchId: targetBranchId,
              });
            }

            if (shippingCents > 0) {
              const shippingAccount = await this.coaResolver.resolve(
                tx as any,
                'SALES_SHIPPING',
                { branchId: targetBranchId },
              );
              lines.push({
                accountId: shippingAccount.id,
                debitAmount: this.centsToNumber(shippingCents),
                creditAmount: 0,
                lineDescription: `Pengembalian ongkir ${returLabel}`,
                branchId: targetBranchId,
              });
            }

            if (taxPortionCents > 0) {
              const ppnAccount = await this.coaResolver.resolve(
                tx as any,
                'PPN_OUT',
                { branchId: targetBranchId },
              );
              lines.push({
                accountId: ppnAccount.id,
                debitAmount: this.centsToNumber(taxPortionCents),
                creditAmount: 0,
                lineDescription: `Pengembalian PPN keluaran ${returLabel}`,
                branchId: targetBranchId,
              });
            }

            if (discountCents > 0) {
              const discountAccount = await this.coaResolver.resolve(
                tx as any,
                'SALES_DISCOUNT',
                { branchId: targetBranchId },
              );
              lines.push({
                accountId: discountAccount.id,
                debitAmount: 0,
                creditAmount: this.centsToNumber(discountCents),
                lineDescription: `Penyesuaian potongan retur ${returLabel}`,
                branchId: targetBranchId,
              });
            }

            if (creditReturnAmount > 0) {
              const arAccount = await this.coaResolver.resolve(
                tx as any,
                'AR',
                { branchId: targetBranchId },
              );
              lines.push({
                accountId: arAccount.id,
                debitAmount: 0,
                creditAmount: new Decimal(creditReturnAmount).toNumber(),
                lineDescription: `Pengurangan piutang retur ${returLabel}`,
                branchId: targetBranchId,
              });
            }

            if (cashReturnAmount > 0) {
              let refundAccount: { id: string };
              if (explicitCoaAccount) {
                refundAccount = explicitCoaAccount;
              } else if (isDepositSettlement || isExchangeSettlement) {
                refundAccount = await this.coaResolver.resolve(
                  tx as any,
                  'DEPOSIT_SPP',
                  { branchId: targetBranchId },
                );
              } else {
                const method =
                  settlementType === 'credit' && refundMethod
                    ? refundMethod
                    : refundMethod || 'cash';
                refundAccount = await this.coaResolver.resolveSettlementAccount(
                  tx as any,
                  {
                    branchId: targetBranchId,
                    line: 'SPP',
                    paymentMethod: method.toLowerCase(),
                  },
                );
              }
              lines.push({
                accountId: refundAccount.id,
                debitAmount: 0,
                creditAmount: new Decimal(cashReturnAmount).toNumber(),
                lineDescription: `Pengembalian dana retur ${returLabel}`,
                branchId: targetBranchId,
              });
            }
          }

          const restockCost = this.round2(
            returnedLines.reduce(
              (sum, line) => sum + line.quantity * this.round2(line.unitCost),
              0,
            ),
          );
          if (restockCost > 0) {
            const [inventoryAccount, cogsAccount] = await Promise.all([
              this.coaResolver.resolve(tx as any, 'INVENTORY', {
                branchId: targetBranchId,
              }),
              this.coaResolver.resolve(tx as any, 'COGS', {
                branchId: targetBranchId,
              }),
            ]);
            lines.push(
              {
                accountId: inventoryAccount.id,
                debitAmount: restockCost,
                creditAmount: 0,
                lineDescription: `Persediaan retur ${returLabel}`,
                branchId: targetBranchId,
              },
              {
                accountId: cogsAccount.id,
                debitAmount: 0,
                creditAmount: restockCost,
                lineDescription: `Pengembalian HPP retur ${returLabel}`,
                branchId: targetBranchId,
              },
            );
          }

          if (lines.length >= 2) {
            await this.journalEntriesService.postAutoEntry(tx as any, {
              entryDate: returnDate,
              description: `Auto-generated from sales return ${retur.id}`,
              referenceType: 'sales_return',
              referenceId: retur.id,
              createdBy: userId,
              lines,
            });
          }
          }

          const createdReturn: any = await tx.salesReturn.findUniqueOrThrow({
            where: { id: retur.id },
            include: {
              items: true,
              transaction: true,
              warehouse: true,
              customer: true,
              coa: true,
              processedByUser: {
                select: { id: true, fullName: true, email: true },
              },
              ...(isTransferOutlet ? { transferPurchaseReturn: true } : {}),
            },
          });
          if (isTransferOutlet && transferPurchaseReturn) {
            return {
              ...createdReturn,
              transferPurchaseReturn:
                createdReturn?.transferPurchaseReturn ?? transferPurchaseReturn,
            };
          }
          return createdReturn;
        });
      } catch (error: any) {
        if (error?.code === 'P2002' && attempt < 4) {
          continue;
        }
        throw error;
      }
    }
    throw new BadRequestException('Gagal membuat nomor retur yang unik');
  }

  async findAll(query: {
    page?: number;
    limit?: number;
    search?: string;
    transactionId?: string;
    branchId?: string;
    branchFilter?: BranchFilter;
    mode?: string;
    settlementType?: string;
    startDate?: string | Date;
    endDate?: string | Date;
  }) {
    const page = Math.max(1, query.page || 1);
    const limit = Math.min(100, Math.max(1, query.limit || 20));
    const where: any = {};
    const branchFilter = this.normalizeBranchFilter(query.branchFilter);

    if (branchFilter) {
      if (branchFilter.branchId) {
        where.branchId = branchFilter.branchId;
      } else if (
        !branchFilter.all &&
        Array.isArray(branchFilter.branchIds)
      ) {
        where.branchId = { in: branchFilter.branchIds };
      }
    } else if (query.branchId) {
      where.branchId = query.branchId;
    }
    if (query.transactionId) {
      where.transactionId = query.transactionId;
    }
    if (query.mode) {
      where.mode = query.mode;
    }
    if (query.settlementType) {
      where.settlementType = query.settlementType;
    }
    if (query.startDate || query.endDate) {
      const returnDate: any = {};
      if (query.startDate) {
        const start = new Date(query.startDate);
        if (!Number.isNaN(start.getTime())) returnDate.gte = start;
      }
      if (query.endDate) {
        const end = new Date(query.endDate);
        if (!Number.isNaN(end.getTime())) {
          end.setHours(23, 59, 59, 999);
          returnDate.lte = end;
        }
      }
      if (Object.keys(returnDate).length > 0) where.returnDate = returnDate;
    }
    if (query.search) {
      const q = query.search;
      const salesReturnFilter = buildPerWordOrSearch(q, (word) => [
        { returnNumber: { contains: word, mode: 'insensitive' } },
        { reason: { contains: word, mode: 'insensitive' } },
        { notes: { contains: word, mode: 'insensitive' } },
        { referenceNumber: { contains: word, mode: 'insensitive' } },
        {
          transaction: {
            transactionNumber: { contains: word, mode: 'insensitive' },
          },
        },
        { customer: { name: { contains: word, mode: 'insensitive' } } },
      ]);
      if (salesReturnFilter) where.AND = salesReturnFilter;
    }

    const [data, total] = await Promise.all([
      this.prisma.salesReturn.findMany({
        where,
        include: {
          transaction: { select: { transactionNumber: true, status: true } },
          customer: { select: { id: true, name: true } },
          coa: { select: { id: true, code: true, name: true } },
          warehouse: { select: { id: true, name: true, code: true, type: true } },
          branch: { select: { id: true, name: true } },
        },
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
      }),
      this.prisma.salesReturn.count({ where }),
    ]);

    return {
      data,
      meta: { page, limit, total, totalPages: Math.ceil(total / limit) },
    };
  }

  async findOne(id: string, rawBranchFilter?: BranchFilter) {
    const retur = await this.prisma.salesReturn.findUnique({
      where: { id },
      include: {
        items: true,
        transaction: { include: { items: true, branch: true } },
        warehouse: true,
        branch: true,
        customer: true,
        coa: true,
        processedByUser: {
          select: { id: true, fullName: true, email: true },
        },
      },
    });
    if (!retur) {
      throw new NotFoundException('Retur tidak ditemukan');
    }
    this.assertBranchAllowed((retur as any).branchId, rawBranchFilter);

    const salesPersonId = (retur as any).salesPersonId;
    const [journalEntries, stockMovements, customerDeposits, salesPerson] =
      await Promise.all([
        typeof (this.prisma as any)?.journalEntry?.findMany === 'function'
          ? (this.prisma as any).journalEntry.findMany({
              where: { referenceType: 'sales_return', referenceId: id },
              include: { lines: { include: { account: true } } },
              orderBy: { createdAt: 'desc' },
            })
          : [],
        typeof (this.prisma as any)?.stockMovement?.findMany === 'function'
          ? (this.prisma as any).stockMovement.findMany({
              where: { referenceType: 'SALES_RETURN', referenceId: id },
              include: {
                warehouse: {
                  select: { id: true, name: true, code: true, type: true },
                },
                product: { select: { id: true, name: true, sku: true } },
              },
              orderBy: { createdAt: 'asc' },
            })
          : [],
        typeof (this.prisma as any)?.customerDeposit?.findMany === 'function'
          ? (this.prisma as any).customerDeposit.findMany({
              where: { referenceId: id },
              orderBy: { createdAt: 'desc' },
            })
          : [],
        salesPersonId &&
        typeof (this.prisma as any)?.user?.findUnique === 'function'
          ? (this.prisma as any).user.findUnique({
              where: { id: salesPersonId },
              select: { id: true, fullName: true },
            })
          : null,
      ]);

    return {
      ...(retur as any),
      salesPerson: salesPerson ?? null,
      journalEntries: journalEntries ?? [],
      stockMovements: stockMovements ?? [],
      customerDeposits: customerDeposits ?? [],
    };
  }

  /** Returnable invoice snapshot (per-item remaining qty + AR/cash split info). */
  async returnable(transactionId: string, rawBranchFilter?: BranchFilter) {
    const transaction: any = await this.prisma.salesTransaction.findUnique({
      where: { id: transactionId },
      include: {
        items: {
          include: {
            product: {
              include: { unit: true },
            },
          },
        },
        branch: true,
        customer: true,
        payments: true,
        warehouse: true,
      },
    });
    if (!transaction) {
      throw new NotFoundException('Transaksi tidak ditemukan');
    }
    this.assertBranchAllowed(transaction.branchId, rawBranchFilter);

    let paymentTerm: any = null;
    if (
      transaction.paymentTermId &&
      typeof (this.prisma as any)?.paymentTerm?.findUnique === 'function'
    ) {
      paymentTerm = await (this.prisma as any).paymentTerm.findUnique({
        where: { id: transaction.paymentTermId },
        select: { id: true, name: true, isSystem: true },
      });
    }
    transaction.paymentTerm = paymentTerm;

    const priorReturns = await this.loadPriorReturns(
      this.prisma as any,
      transactionId,
    );
    const priorItems = priorReturns.flatMap((ret: any) =>
      Array.isArray(ret?.items) ? ret.items : [],
    );
    const returnedQtyByItem = new Map<string, number>();
    const returnedQtyByProduct = new Map<string, number>();
    for (const priorItem of priorItems) {
      const qty = this.num(priorItem.quantity);
      if (priorItem.transactionItemId) {
        returnedQtyByItem.set(
          priorItem.transactionItemId,
          (returnedQtyByItem.get(priorItem.transactionItemId) ?? 0) + qty,
        );
      } else if (priorItem.productId) {
        returnedQtyByProduct.set(
          priorItem.productId,
          (returnedQtyByProduct.get(priorItem.productId) ?? 0) + qty,
        );
      }
    }

    const totalFaktur = this.round2(transaction.total);
    const totalReturnedBefore = this.sumPriorReturnedAmount(priorReturns);
    const maxReturnAmount = this.clampNonNegative(
      this.subtractMoney(totalFaktur, totalReturnedBefore),
    );
    const paidAmount = await this.resolvePaidAmount(
      this.prisma as any,
      transaction,
    );
    const unpaidAmount = this.clampNonNegative(
      this.round2(maxReturnAmount - paidAmount),
    );

    const items = [];
    for (const item of transaction.items ?? []) {
      const product = item.product ?? {};
      const qtySold = this.num(item.quantity);
      const qtyReturned = item?.id
        ? returnedQtyByItem.get(item.id) ??
          returnedQtyByProduct.get(item.productId) ??
          0
        : returnedQtyByProduct.get(item.productId) ?? 0;
      const unitPrice = this.txItemUnitPrice(item, transaction);
      const unitCost = await this.resolveUnitCost(
        this.prisma as any,
        transaction.id,
        item.productId,
        item,
        product,
      );
      items.push({
        transactionItemId: item.id,
        productId: item.productId,
        productName: item.productName ?? product.name ?? null,
        productSku: item.productSku ?? product.sku ?? null,
        barcode: product.barcode ?? null,
        unitName: product.unit?.name ?? null,
        quantitySold: qtySold,
        quantityReturned: qtyReturned,
        quantityRemaining: Math.max(0, qtySold - qtyReturned),
        unitPrice,
        discountAmount: this.txItemDiscountTotal(item, unitPrice),
        unitCost,
      });
    }

    return {
      transaction,
      totalFaktur,
      totalReturnedBefore,
      maxReturnAmount,
      paidAmount,
      unpaidAmount,
      items,
    };
  }

  async getReturnable(transactionId: string, rawBranchFilter?: BranchFilter) {
    return this.returnable(transactionId, rawBranchFilter);
  }

  /** Returns all returns for an invoice (oldest → newest), used on detail. */
  async findByTransaction(transactionId: string, rawBranchFilter?: BranchFilter) {
    const branchFilter = this.normalizeBranchFilter(rawBranchFilter);
    if (branchFilter && !branchFilter.all) {
      const transaction = await this.prisma.salesTransaction.findUnique({
        where: { id: transactionId },
        select: { id: true, branchId: true },
      });
      if (!transaction) {
        throw new NotFoundException('Transaksi tidak ditemukan');
      }
      this.assertBranchAllowed((transaction as any).branchId, branchFilter);
    }
    const rows = await this.prisma.salesReturn.findMany({
      where: { transactionId },
      include: {
        items: true,
        transaction: { select: { transactionNumber: true, status: true } },
        customer: { select: { id: true, name: true } },
        coa: { select: { id: true, code: true, name: true } },
        warehouse: true,
        processedByUser: {
          select: { id: true, fullName: true, email: true },
        },
      },
      orderBy: { createdAt: 'asc' },
    });
    return rows ?? [];
  }

  async uploadProof(
    id: string,
    file: {
      originalname?: string;
      mimetype?: string;
      size?: number;
      buffer?: Buffer;
    },
    _userId?: string,
    rawBranchFilter?: BranchFilter,
  ) {
    const retur = await this.prisma.salesReturn.findUnique({ where: { id } });
    if (!retur) {
      throw new NotFoundException('Retur tidak ditemukan');
    }
    this.assertBranchAllowed((retur as any).branchId, rawBranchFilter);

    if (!file || !file.buffer) {
      throw new BadRequestException('File bukti retur wajib diunggah');
    }
    if ((file.size ?? file.buffer.length) > PROOF_MAX_SIZE) {
      throw new BadRequestException('File bukti retur maksimal 10MB');
    }

    const mimetype = String(file.mimetype ?? '').toLowerCase();
    let ext = PROOF_MIME_EXTENSIONS[mimetype];
    if (!ext) {
      const nameExt = String(file.originalname ?? '')
        .split('.')
        .pop()
        ?.toLowerCase();
      if (nameExt && PROOF_ALLOWED_EXTENSIONS.includes(nameExt)) {
        ext = nameExt === 'jpeg' ? 'jpg' : nameExt;
      }
    }
    if (!ext) {
      throw new BadRequestException(
        'File bukti retur harus berupa PDF, JPG, JPEG, PNG, atau WEBP',
      );
    }

    const filename = `${id}-${Date.now()}-${Math.floor(
      Math.random() * 1e6,
    )}.${ext}`;
    const storage = this.storage ?? new StorageService();
    const storedPath = storage.save('sales-return-proofs', filename, file.buffer);

    const updated = await this.prisma.salesReturn.update({
      where: { id },
      data: { paymentProofPath: storedPath },
    });

    const oldPath = (retur as any).paymentProofPath;
    if (oldPath && oldPath !== storedPath) {
      try {
        storage.remove(oldPath);
      } catch {
        // best-effort cleanup only
      }
    }

    return updated;
  }
}
