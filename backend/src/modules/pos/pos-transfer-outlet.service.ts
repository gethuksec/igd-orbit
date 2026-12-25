import { BadRequestException, Injectable, Optional } from '@nestjs/common';
import { randomBytes } from 'crypto';
import { assertNoFreezeOpname } from '../inventory/opname-freeze.guard';
import { CostingService } from '../costing/costing.service';
import { CoaResolverService } from '../finance/services/coa-resolver.service';
import { JournalEntriesService } from '../finance/services/journal-entries.service';

export interface TransferOutletItemInput {
  productId: string;
  quantity: number;
  unitPrice?: number | string | null;
  discountAmount?: number | string | null;
  subtotal?: number | string | null;
  itemNetUnitPrice?: number | string | null;
  netUnitPrice?: number | string | null;
  batchNumber?: string | null;
  serialNumber?: string | null;
  product?: any;
}

export interface ValidateTransferOutletInput {
  branchId?: string | null;
  sellerBranchId?: string | null;
  customerId?: string | null;
  paymentTermId?: string | null;
  paymentTerm?: any | null;
  isManualNote?: boolean;
  targetWarehouseId?: string | null;
  dpAmount?: number | string | null;
  grandTotal: number | string;
  items: TransferOutletItemInput[];
  products?: any[];
  requireStock?: boolean;
  sourceWarehouseId?: string | null;
  warehouseId?: string | null;
}

export interface TransferOutletFinalizeContext {
  sale: any;
  sellerBranch: any;
  targetBranch: any;
  sellerSupplier: any;
  targetWarehouse: any;
  paymentTerm?: { name?: string | null; days?: number | null } | null;
  items: TransferOutletItemInput[];
  subtotal: number | string;
  discountAmount?: number | string;
  taxAmount?: number | string;
  shippingCost?: number | string;
  totalAmount: number | string;
  dpAmount?: number | string | null;
  dpMethod?: string | null;
  userId: string;
}

@Injectable()
export class PosTransferOutletService {
  constructor(
    @Optional() private readonly costing?: CostingService,
    @Optional() private readonly coaResolver?: CoaResolverService,
    @Optional() private readonly journalEntries?: JournalEntriesService,
  ) {}

  private toNumber(value: any, fallback = 0): number {
    if (value === null || value === undefined) return fallback;
    if (typeof value === 'number') return Number.isFinite(value) ? value : fallback;
    if (typeof value?.toNumber === 'function') {
      const n = Number(value.toNumber());
      return Number.isFinite(n) ? n : fallback;
    }
    const n = Number(value);
    return Number.isFinite(n) ? n : fallback;
  }

  private parseDate(value: any): Date | null {
    if (!value) return null;
    const date = value instanceof Date ? value : new Date(value);
    return Number.isNaN(date.getTime()) ? null : date;
  }

  private generateCode(prefix: string): string {
    const dateStr = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    const suffix = randomBytes(3).toString('hex').toUpperCase();
    return `${prefix}-${dateStr}-${suffix}`;
  }

  private itemNetUnitPrice(item: TransferOutletItemInput): number {
    const explicit = item.itemNetUnitPrice ?? item.netUnitPrice;
    if (explicit !== undefined && explicit !== null) {
      return this.toNumber(explicit);
    }
    const quantity = this.toNumber(item.quantity);
    const subtotal =
      item.subtotal !== undefined && item.subtotal !== null
        ? this.toNumber(item.subtotal)
        : this.toNumber(item.unitPrice) * quantity - this.toNumber(item.discountAmount);
    return quantity > 0 ? subtotal / quantity : this.toNumber(item.unitPrice);
  }

  async isCompanyOptionEnabled(tx: any): Promise<boolean> {
    if (!tx?.companySetting?.findUnique) return true;
    const row = await tx.companySetting.findUnique({
      where: { key: 'pos_transfer_outlet_enabled' },
    });
    if (!row) return true;
    return row.value === true || (row.value as any)?.enabled === true;
  }

  async validateTransferOutlet(tx: any, input: ValidateTransferOutletInput) {
    // a) company option
    if (!(await this.isCompanyOptionEnabled(tx))) {
      throw new BadRequestException(
        'Fitur Penjualan Transfer Antar Outlet belum diaktifkan di Pengaturan Umum',
      );
    }

    const sellerBranchId = input.branchId ?? input.sellerBranchId ?? null;

    // b) seller branch must be an active Level-1 sales outlet
    const sellerBranch = sellerBranchId
      ? await tx.branch.findUnique({ where: { id: sellerBranchId } })
      : null;
    if (
      !sellerBranch ||
      sellerBranch.isActive === false ||
      sellerBranch.type === 'NON_SALES' ||
      Number(sellerBranch.outletLevel) !== 1
    ) {
      throw new BadRequestException(
        'Transfer Outlet hanya dapat dilakukan oleh outlet Level 1',
      );
    }

    // c) payment term must be present and non-system credit (days > 0)
    let term = input.paymentTerm ?? null;
    if (!term && input.paymentTermId && tx.paymentTerm?.findUnique) {
      term = await tx.paymentTerm.findUnique({
        where: { id: input.paymentTermId },
      });
    }
    if (!term || term.isSystem === true || !(Number(term.days) > 0)) {
      throw new BadRequestException(
        'Transfer Outlet wajib menggunakan termin Kredit',
      );
    }

    // d) manual note is not allowed with Transfer Outlet
    if (input.isManualNote === true) {
      throw new BadRequestException(
        'Transfer Outlet tidak dapat digunakan bersama Nota Manual',
      );
    }

    // e) customer must be linked to a valid, different active target outlet
    const customer = input.customerId
      ? await tx.customer.findUnique({ where: { id: input.customerId } })
      : null;
    const targetBranchId = customer?.linkedBranchId ?? null;
    let targetBranch: any = null;
    if (targetBranchId && targetBranchId !== sellerBranch.id) {
      targetBranch = await tx.branch.findUnique({ where: { id: targetBranchId } });
    }
    if (
      !customer ||
      !targetBranchId ||
      targetBranchId === sellerBranch.id ||
      !targetBranch ||
      targetBranch.isActive === false ||
      targetBranch.type === 'NON_SALES'
    ) {
      throw new BadRequestException(
        'Pelanggan yang dipilih bukan outlet tujuan yang valid untuk Transfer Outlet',
      );
    }

    // f) seller outlet must have an active linked internal supplier
    const sellerSupplier = await tx.supplier.findFirst({
      where: { linkedBranchId: sellerBranch.id, isActive: true },
    });
    if (!sellerSupplier) {
      throw new BadRequestException(
        'Outlet penjual belum terhubung ke data Supplier internal; atur di detail cabang',
      );
    }

    // g) target warehouse must be an active GOOD OUTLET warehouse of target branch
    let targetWarehouse: any = null;
    if (input.targetWarehouseId) {
      targetWarehouse = await tx.warehouse.findUnique({
        where: { id: input.targetWarehouseId },
      });
    }
    if (
      !input.targetWarehouseId ||
      !targetWarehouse ||
      targetWarehouse.isActive === false ||
      targetWarehouse.type !== 'GOOD' ||
      targetWarehouse.scope !== 'OUTLET' ||
      targetWarehouse.outletId !== targetBranch.id
    ) {
      throw new BadRequestException(
        'Gudang Tujuan tidak valid atau bukan milik outlet tujuan',
      );
    }

    // h) target warehouse must not be locked by an active FREEZE stock opname
    await assertNoFreezeOpname(
      tx,
      targetWarehouse.id,
      'melakukan Transfer Outlet',
    );

    // i) forward-compatible package product guard
    const productIds = [...new Set((input.items ?? []).map((i) => i.productId))];
    const products: any[] = Array.isArray(input.products)
      ? input.products
      : productIds.length > 0 && tx.product?.findMany
        ? await tx.product.findMany({ where: { id: { in: productIds } } })
        : [];
    const productById = new Map<string, any>(
      products.map((p: any) => [p.id, p]),
    );
    for (const item of input.items ?? []) {
      const product = productById.get(item.productId) ?? item.product;
      if (
        product &&
        ((product as any).productType === 'PACKAGE' ||
          (product as any).isPackage === true)
      ) {
        throw new BadRequestException(
          'Produk paket tidak dapat diproses dengan Modul Transfer Outlet',
        );
      }
    }

    // j) DP must be >= 0 and strictly smaller than the grand total
    if (input.dpAmount !== undefined && input.dpAmount !== null) {
      const dpAmount = this.toNumber(input.dpAmount);
      const grandTotal = this.toNumber(input.grandTotal);
      if (!Number.isFinite(dpAmount) || dpAmount < 0 || dpAmount >= grandTotal) {
        throw new BadRequestException(
          'Uang muka (DP) untuk Transfer Outlet Kredit harus lebih kecil dari total transaksi',
        );
      }
    }

    // k) on finalize, seller source warehouse stock must cover every line
    if (input.requireStock) {
      const sourceWarehouseId = input.sourceWarehouseId ?? input.warehouseId ?? null;
      for (const item of input.items ?? []) {
        const product = productById.get(item.productId) ?? item.product;
        let stock: any = null;
        if (Array.isArray(product?.productStocks)) {
          stock = sourceWarehouseId
            ? product.productStocks.find(
                (s: any) => s.warehouseId === sourceWarehouseId,
              ) ?? product.productStocks[0]
            : product.productStocks[0];
        }
        if (!stock && sourceWarehouseId && tx.productStock?.findUnique) {
          stock = await tx.productStock.findUnique({
            where: {
              productId_warehouseId: {
                productId: item.productId,
                warehouseId: sourceWarehouseId,
              },
            },
          });
        }
        if (!stock && sourceWarehouseId && tx.productStock?.findFirst) {
          stock = await tx.productStock.findFirst({
            where: {
              productId: item.productId,
              warehouseId: sourceWarehouseId,
            },
          });
        }
        const available = this.toNumber(stock?.quantityAvailable);
        if (available < this.toNumber(item.quantity)) {
          throw new BadRequestException(
            'Stok di gudang asal tidak mencukupi untuk Transfer Outlet',
          );
        }
      }
    }

    return { sellerBranch, targetBranch, sellerSupplier, targetWarehouse };
  }

  async executeOnFinalize(tx: any, ctx: TransferOutletFinalizeContext) {
    const saleDate = this.parseDate(ctx.sale?.invoiceDate) ?? new Date();
    const dueDate = this.parseDate(ctx.sale?.dueDate);
    const subtotal = this.toNumber(ctx.subtotal);
    const discountAmount = this.toNumber(ctx.discountAmount);
    const taxAmount = this.toNumber(ctx.taxAmount);
    const shippingCost = this.toNumber(ctx.shippingCost);
    const totalAmount = this.toNumber(ctx.totalAmount);
    const dpAmount = this.toNumber(ctx.dpAmount);
    const { sale, sellerBranch, targetBranch, sellerSupplier, targetWarehouse, userId } = ctx;
    const transactionNumber = sale.transactionNumber;

    // a) receive stock into target warehouse + movement + FIFO lot
    for (const item of ctx.items) {
      const quantity = this.toNumber(item.quantity);
      const netUnitPrice = this.itemNetUnitPrice(item);
      const updatedStock = await tx.productStock.upsert({
        where: {
          productId_warehouseId: {
            productId: item.productId,
            warehouseId: targetWarehouse.id,
          },
        },
        update: {
          quantityAvailable: { increment: quantity },
          branchId: targetBranch.id,
        },
        create: {
          productId: item.productId,
          warehouseId: targetWarehouse.id,
          branchId: targetBranch.id,
          quantityAvailable: quantity,
        },
      });
      const quantityAfter =
        this.toNumber(updatedStock?.quantityAvailable, quantity) || quantity;
      const quantityBefore = quantityAfter - quantity;

      await tx.stockMovement.create({
        data: {
          productId: item.productId,
          warehouseId: targetWarehouse.id,
          branchId: targetBranch.id,
          movementType: 'IN',
          referenceType: 'TRANSFER_OUTLET',
          referenceId: sale.id,
          quantityChange: quantity,
          quantityBefore,
          quantityAfter,
          unitCost: netUnitPrice,
          batchNumber: item.batchNumber ?? null,
          serialNumber: item.serialNumber ?? null,
          notes: 'Transfer Outlet dari ' + sellerBranch.name,
          createdBy: userId,
        },
      });

      if (this.costing) {
        await this.costing.createLot(tx, {
          productId: item.productId,
          warehouseId: targetWarehouse.id,
          sourceType: 'TRANSFER_OUTLET' as any,
          sourceId: sale.id,
          sourceNumber: transactionNumber,
          supplierId: sellerSupplier.id,
          unitCost: netUnitPrice,
          quantity,
          receivedAt: saleDate,
        });
      }
    }

    // b) mirror purchase order at target branch
    const po = await tx.purchaseOrder.create({
      data: {
        poNumber: this.generateCode('PO-TO'),
        invoiceNumber: transactionNumber,
        invoiceDate: saleDate,
        orderDate: saleDate,
        dueDate,
        supplierId: sellerSupplier.id,
        branchId: targetBranch.id,
        targetWarehouseId: targetWarehouse.id,
        isTransferOutlet: true,
        sourceSalesTransactionId: sale.id,
        paymentTerms: ctx.paymentTerm?.name ?? null,
        paymentTermDays: ctx.paymentTerm?.days ?? null,
        subtotal,
        discountAmount,
        taxAmount,
        shippingCost,
        totalAmount,
        status: 'received',
        createdBy: userId,
        approvedBy: userId,
        approvedAt: new Date(),
        notes: `Transfer Outlet dari ${sellerBranch.name} (${transactionNumber})`,
        items: {
          create: ctx.items.map((item) => {
            const quantity = this.toNumber(item.quantity);
            const unitPrice = this.toNumber(item.unitPrice);
            const itemDiscount = this.toNumber(item.discountAmount);
            const itemSubtotal =
              item.subtotal !== undefined && item.subtotal !== null
                ? this.toNumber(item.subtotal)
                : unitPrice * quantity - itemDiscount;
            return {
              productId: item.productId,
              quantityOrdered: quantity,
              quantityReceived: quantity,
              unitPrice,
              discountAmount: itemDiscount,
              subtotal: itemSubtotal,
            };
          }),
        },
      },
      include: { items: true },
    });

    // c) auto-approved goods receipt
    const poItems: any[] = Array.isArray(po?.items) ? po.items : [];
    const poItemIdAt = (item: TransferOutletItemInput, index: number): string | null => {
      if (poItems.length === ctx.items.length) {
        return poItems[index]?.id ?? null;
      }
      return (
        poItems.find((pi: any) => pi?.productId === item.productId)?.id ?? null
      );
    };
    const gr = await tx.goodsReceipt.create({
      data: {
        grNumber: this.generateCode('GR-TO'),
        purchaseOrderId: po.id,
        branchId: targetBranch.id,
        warehouseId: targetWarehouse.id,
        isTransferOutlet: true,
        receiptDate: saleDate,
        status: 'approved',
        inspectionStatus: 'passed',
        receivedBy: userId,
        approvedBy: userId,
        approvedAt: new Date(),
        notes: `Penerimaan otomatis Transfer Outlet ${transactionNumber}`,
        items: {
          create: ctx.items.map((item, index) => {
            const quantity = this.toNumber(item.quantity);
            return {
              purchaseOrderItemId: poItemIdAt(item, index),
              productId: item.productId,
              quantityReceived: quantity,
              quantityAccepted: quantity,
              quantityRejected: 0,
              unitPrice: this.itemNetUnitPrice(item),
              batchNumber: item.batchNumber ?? null,
              serialNumber: item.serialNumber ?? null,
            };
          }),
        },
      },
      include: { items: true },
    });

    // d) buyer inventory GL (DR Inventory + PPN_IN, CR AP)
    if (this.journalEntries && this.coaResolver) {
      const buyerInventoryAmount = totalAmount - taxAmount;
      const branchId = targetBranch.id;
      const lines: any[] = [];
      if (buyerInventoryAmount > 0) {
        const inventoryAccount = await this.coaResolver.resolve(tx, 'INVENTORY', {
          branchId,
        });
        lines.push({
          accountId: inventoryAccount.id,
          debitAmount: buyerInventoryAmount,
          creditAmount: 0,
          lineDescription: `Persediaan Transfer Outlet ${transactionNumber}`,
          branchId,
        });
      }
      if (taxAmount > 0) {
        const ppnInAccount = await this.coaResolver.resolve(tx, 'PPN_IN', {
          branchId,
        });
        lines.push({
          accountId: ppnInAccount.id,
          debitAmount: taxAmount,
          creditAmount: 0,
          lineDescription: `PPN Masukan Transfer Outlet ${transactionNumber}`,
          branchId,
        });
      }
      if (totalAmount > 0) {
        const apAccount = await this.coaResolver.resolve(tx, 'AP', { branchId });
        lines.push({
          accountId: apAccount.id,
          debitAmount: 0,
          creditAmount: totalAmount,
          lineDescription: `Hutang Transfer Outlet ${transactionNumber}`,
          branchId,
        });
      }
      if (lines.length >= 2) {
        const buyerJe = await this.journalEntries.postAutoEntry(tx, {
          entryDate: saleDate,
          description: `Penerimaan Transfer Outlet ${transactionNumber}`,
          referenceType: 'goods_receipt',
          referenceId: gr.id,
          createdBy: userId,
          lines,
        });
        if (buyerJe?.id) {
          await tx.purchaseOrder.update({
            where: { id: po.id },
            data: { journalEntryId: buyerJe.id },
          });
          po.journalEntryId = buyerJe.id;
        }
      }

      // e) buyer DP GL (DR AP, CR cash/bank)
      if (dpAmount > 0) {
        const branchId = targetBranch.id;
        const apAccount = await this.coaResolver.resolve(tx, 'AP', { branchId });
        const paymentMapping =
          ctx.dpMethod === 'cash' ? 'CASH_SPP' : 'BANK_SPP';
        const paymentAccount = await this.coaResolver.resolve(
          tx,
          paymentMapping,
          { branchId },
        );
        await this.journalEntries.postAutoEntry(tx, {
          entryDate: saleDate,
          description: `Uang Muka Transfer Outlet ${transactionNumber}`,
          referenceType: 'ap_payment',
          referenceId: `${po.id}:dp`,
          createdBy: userId,
          lines: [
            {
              accountId: apAccount.id,
              debitAmount: dpAmount,
              creditAmount: 0,
              lineDescription: `Pembayaran Uang Muka Transfer Outlet ${transactionNumber}`,
              branchId,
            },
            {
              accountId: paymentAccount.id,
              debitAmount: 0,
              creditAmount: dpAmount,
              lineDescription: `Uang Muka Transfer Outlet ${transactionNumber}`,
              branchId,
            },
          ],
        });
      }
    }

    return { purchaseOrder: po, goodsReceipt: gr };
  }
}
