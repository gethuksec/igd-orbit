import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { Decimal } from '@prisma/client/runtime/library';
import { assertNoFreezeOpname } from '../inventory/opname-freeze.guard';
import { PrismaService } from '../../shared/services/prisma.service';
import { CoaResolverService } from '../finance/services/coa-resolver.service';
import { JournalEntriesService } from '../finance/services/journal-entries.service';
import { CostingService } from '../costing/costing.service';
import { resolvePaymentMethodOrThrow } from '../payment-methods/payment-methods.service';
import { placeIntoRacks, rackDefaultCapacity } from '../warehouses/rack-codegen';
import { CreateSalesReturnDto } from './dto';
import { buildPerWordOrSearch } from '../../shared/services/search.utils';

/**
 * Stable ID of the one centralized system-scoped BAD warehouse
 * (seeded by backend/prisma/inventory-warehouse-stock.sql).
 * Returned goods land here directly — no manual transfer, never resold.
 */
export const CENTRAL_BAD_WAREHOUSE_ID = '00000000-0000-4000-8000-000000000001';

@Injectable()
export class SalesReturnsService {
  constructor(
    private prisma: PrismaService,
    private readonly coaResolver: CoaResolverService,
    private readonly journalEntriesService: JournalEntriesService,
    @Optional() private readonly costing?: CostingService,
  ) {}

  private generateReturnNumber(): string {
    const dateStr = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    const random = Math.floor(Math.random() * 1000000)
      .toString()
      .padStart(6, '0');
    return `RET-${dateStr}-${random}`;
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

  /**
   * Create a full-invoice sales return atomically:
   * - SUPERADMIN only (v1 per design decision; perm sales.retur.* later)
   * - source transaction status must be 'completed' -> flipped to 'retur'
   * - goods booked into the Central BAD warehouse (+available, movement IN / SALES_RETURN)
   * - settlement cash -> payments + paymentStatus marked refunded
   * - settlement exchange -> refund note only (manual: new transaction with alasan = retur no. X)
   * - nominal immutable = original invoice total
   */
  async create(dto: CreateSalesReturnDto, userId: string) {
    await this.assertSuperadmin(userId);

    const transaction = await this.prisma.salesTransaction.findUnique({
      where: { id: dto.transactionId },
      include: {
        items: { include: { product: true } },
        customer: true,
        payments: true,
      },
    });
    if (!transaction) {
      throw new NotFoundException('Transaksi tidak ditemukan');
    }
    // Status 'retur' is not 'completed', so already-returned transactions are rejected here.
    if (transaction.status !== 'completed') {
      throw new BadRequestException(
        'Retur hanya dapat dibuat dari transaksi berstatus Selesai',
      );
    }

    const refundAmount = transaction.total;

    // IGDERP-388: cash settlements record the refund method (master code
    // enabled for SR). Legacy callers may omit it — stored null.
    let refundMethod: string | null = null;
    if (dto.settlementType === 'cash' && dto.refundMethod) {
      const method = await resolvePaymentMethodOrThrow(
        this.prisma,
        dto.refundMethod,
        'sr',
      );
      refundMethod = method.code;
    }

    return this.prisma.$transaction(async (tx) => {
      // 1. Create the retur record (snapshots COA pick)
      const retur = await tx.salesReturn.create({
        data: {
          returnNumber: this.generateReturnNumber(),
          transactionId: transaction.id,
          branchId: transaction.branchId,
          customerId: transaction.customerId,
          processedBy: userId,
          reason: dto.reason,
          settlementType: dto.settlementType,
          refundMethod,
          coaId: dto.coaId ?? null,
          refundAmount,
        },
      });

      // 2. Flip source transaction status to RETUR (≠ BATAL)
      await tx.salesTransaction.update({
        where: { id: transaction.id },
        data: {
          status: 'retur',
          paymentStatus:
            dto.settlementType === 'cash' ? 'refunded' : transaction.paymentStatus,
        },
      });

      // 3. Settlement cash -> mark payments refunded
      if (dto.settlementType === 'cash') {
        await tx.payment.updateMany({
          where: { transactionId: transaction.id },
          data: { status: 'refunded' },
        });
      }

      let transferPurchaseReturn: any = null;
      if ((transaction as any).isTransferOutlet === true) {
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

        const targetWarehouseId = (transaction as any).targetWarehouseId;
        const targetBranchId = (transaction as any).targetBranchId ?? null;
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
          const available = targetStock
            ? Number(targetStock.quantityAvailable)
            : 0;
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
        transferPurchaseReturn = await (tx as any).purchaseReturn.create({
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
            reason: `Retur otomatis dari Transfer Outlet ${transaction.transactionNumber}: ${dto.reason}`,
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
                  reason: dto.reason,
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
      } else {
      // 4. Stock: returned goods -> Central BAD warehouse (no manual transfer)
      const badWarehouse = await tx.warehouse.findUnique({
        where: { id: CENTRAL_BAD_WAREHOUSE_ID },
      });
      if (!badWarehouse) {
        throw new BadRequestException('Gudang BAD (Central Bad Stock) belum dikonfigurasi');
      }
      // IGDERP-259: freeze — active SO warehouse cannot transact (sales return)
      await assertNoFreezeOpname(tx, badWarehouse.id, 'process a sales return');

      // IGDERP-326 R2: returned goods also land in -B bad racks.
      const rackProductCache = new Map<string, { categoryId: string | null; gradeText: string | null; gradeId: string | null }>();
      for (const item of transaction.items) {
        const qty = item.quantity.toNumber();
        const stock = await tx.productStock.findUnique({
          where: {
            productId_warehouseId: {
              productId: item.productId,
              warehouseId: badWarehouse.id,
            },
          },
        });
        const before = stock ? stock.quantityAvailable.toNumber() : 0;
        const after = before + qty;

        await tx.productStock.upsert({
          where: {
            productId_warehouseId: {
              productId: item.productId,
              warehouseId: badWarehouse.id,
            },
          },
          create: {
            productId: item.productId,
            warehouseId: badWarehouse.id,
            branchId: null, // system-scoped warehouse
            quantityAvailable: new Decimal(after),
          },
          update: { quantityAvailable: new Decimal(after) },
        });

        await tx.stockMovement.create({
          data: {
            productId: item.productId,
            warehouseId: badWarehouse.id,
            branchId: null, // system-scoped warehouse
            movementType: 'IN',
            referenceType: 'SALES_RETURN',
            referenceId: retur.id,
            quantityChange: new Decimal(qty),
            quantityBefore: new Decimal(before),
            quantityAfter: new Decimal(after),
            batchNumber: item.batchNumber || null,
            serialNumber: item.serialNumber || null,
            createdBy: userId,
            notes: `Retur ${retur.returnNumber} · ${transaction.transactionNumber}`,
          },
        });

        // IGDERP-326 R2: returned qty into -B bad racks (enhancement-only).
        try {
          let ref = rackProductCache.get(item.productId);
          if (!ref) {
            const prod = await tx.product.findUnique({ where: { id: item.productId } });
            ref = {
              categoryId: prod?.categoryId ?? null,
              gradeText: prod?.grade ?? null,
              gradeId: prod?.gradeId ?? null,
            };
            rackProductCache.set(item.productId, ref);
          }
          await placeIntoRacks(tx as any, {
            warehouseId: badWarehouse.id,
            product: { productId: item.productId, ...ref },
            warehouse: { type: (badWarehouse as any).type ?? 'BAD', isMarketplace: (badWarehouse as any).isMarketplace ?? null },
            quantity: qty,
            capacity: await rackDefaultCapacity(tx as any),
            isBad: true,
          });
        } catch (rackErr) {
          console.warn('[rack] bad placement skipped (sales return continues stock-only):', (rackErr as Error)?.message);
        }
      }
      }

      // CoA Wave 2: atomic sales-return journal inside the same Prisma tx.
      const branchId = retur.branchId ?? transaction.branchId;
      const returnDate = retur.createdAt ? new Date(retur.createdAt) : new Date();
      const returnAmount = Number(retur.refundAmount ?? transaction.total ?? 0);
      const taxAmount = Math.max(
        0,
        Math.min(Number(transaction.taxAmount ?? 0), returnAmount),
      );
      const netReturnAmount = returnAmount - taxAmount;

      if (returnAmount > 0) {
        const lines: Array<{
          accountId: string;
          debitAmount: number;
          creditAmount: number;
          lineDescription?: string;
          branchId?: string | null;
        }> = [];

        // DR sales return (net of PPN when applicable)
        if (netReturnAmount > 0) {
          const returnAccount = await this.coaResolver.resolve(
            tx as any,
            'SALES_RETURN_SPP',
            { branchId },
          );
          lines.push({
            accountId: returnAccount.id,
            debitAmount: netReturnAmount,
            creditAmount: 0,
            lineDescription: `Retur penjualan ${retur.returnNumber || retur.id}`,
            branchId,
          });
        }

        // DR PPN keluaran reversal (if any)
        if (taxAmount > 0) {
          const ppnAccount = await this.coaResolver.resolve(tx as any, 'PPN_OUT', {
            branchId,
          });
          lines.push({
            accountId: ppnAccount.id,
            debitAmount: taxAmount,
            creditAmount: 0,
            lineDescription: `Pengembalian PPN keluaran ${retur.returnNumber || retur.id}`,
            branchId,
          });
        }

        // CR refund account
        const refundMethod = (retur.refundMethod || '').toLowerCase();
        let refundAccount: { id: string };
        if (retur.coaId) {
          refundAccount = await this.coaResolver.resolve(tx as any, 'SALES_RETURN_SPP', {
            branchId,
            explicitCoaId: retur.coaId,
          });
        } else if (refundMethod === 'deposit') {
          refundAccount = await this.coaResolver.resolve(tx as any, 'DEPOSIT_SPP', {
            branchId,
          });
        } else if (refundMethod === 'credit' || refundMethod === 'ar') {
          refundAccount = await this.coaResolver.resolve(tx as any, 'AR', { branchId });
        } else {
          refundAccount = await this.coaResolver.resolveSettlementAccount(tx as any, {
            branchId,
            line: 'SPP',
            paymentMethod: refundMethod || 'cash',
          });
        }
        lines.push({
          accountId: refundAccount.id,
          debitAmount: 0,
          creditAmount: returnAmount,
          lineDescription: `Pengembalian dana retur ${retur.returnNumber || retur.id}`,
          branchId,
        });

        // Restocked goods: DR INVENTORY / CR COGS (if cost > 0)
        const restockCost = (transaction.items || []).reduce((sum: number, item: any) => {
          const qty = Number(item.quantity ?? 0);
          const unitCost = Number(
            item.unitCost ?? item.costPrice ?? item.product?.costPrice ?? 0,
          );
          return sum + qty * (Number.isFinite(unitCost) ? unitCost : 0);
        }, 0);
        if (restockCost > 0) {
          const [inventoryAccount, cogsAccount] = await Promise.all([
            this.coaResolver.resolve(tx as any, 'INVENTORY', { branchId }),
            this.coaResolver.resolve(tx as any, 'COGS', { branchId }),
          ]);
          lines.push(
            {
              accountId: inventoryAccount.id,
              debitAmount: restockCost,
              creditAmount: 0,
              lineDescription: `Persediaan retur ${retur.returnNumber || retur.id}`,
              branchId,
            },
            {
              accountId: cogsAccount.id,
              debitAmount: 0,
              creditAmount: restockCost,
              lineDescription: `Pengembalian HPP retur ${retur.returnNumber || retur.id}`,
              branchId,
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

      const createdReturn: any = await (tx.salesReturn as any).findUniqueOrThrow({
        where: { id: retur.id },
        include: {
          transaction: true,
          customer: true,
          coa: true,
          ...((transaction as any).isTransferOutlet === true
            ? { transferPurchaseReturn: true }
            : {}),
        },
      });
      if (
        (transaction as any).isTransferOutlet === true &&
        transferPurchaseReturn
      ) {
        return {
          ...createdReturn,
          transferPurchaseReturn:
            createdReturn?.transferPurchaseReturn ?? transferPurchaseReturn,
        };
      }
      return createdReturn;
    });
  }

  async findAll(query: {
    page?: number;
    limit?: number;
    search?: string;
    transactionId?: string;
  }) {
    const page = Math.max(1, query.page || 1);
    const limit = Math.min(100, Math.max(1, query.limit || 20));
    const where: any = {};

    if (query.transactionId) {
      where.transactionId = query.transactionId;
    }
    if (query.search) {
      const q = query.search;
      const salesReturnFilter = buildPerWordOrSearch(q, (word) => [
        { returnNumber: { contains: word, mode: 'insensitive' } },
        { reason: { contains: word, mode: 'insensitive' } },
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

  async findOne(id: string) {
    const retur = await this.prisma.salesReturn.findUnique({
      where: { id },
      include: {
        transaction: { include: { items: true, branch: true } },
        customer: true,
        coa: true,
      },
    });
    if (!retur) {
      throw new NotFoundException('Retur tidak ditemukan');
    }
    return retur;
  }

  /** Retur info for a transaction, used on the transaction detail page. */
  async findByTransaction(transactionId: string) {
    return this.prisma.salesReturn.findFirst({
      where: { transactionId },
      include: {
        transaction: { select: { transactionNumber: true, status: true } },
        customer: { select: { id: true, name: true } },
        coa: { select: { id: true, code: true, name: true } },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  private async assertSuperadmin(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        userBranches: {
          select: { role: { select: { code: true } } },
        },
      },
    });
    const roles = user?.userBranches?.map((ub: any) => ub.role.code) || [];
    if (!roles.includes('SUPERADMIN')) {
      throw new ForbiddenException('Hanya SUPERADMIN yang dapat membuat retur (v1)');
    }
  }
}
