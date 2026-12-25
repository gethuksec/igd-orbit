import { Decimal } from '@prisma/client/runtime/library';
import { SalesTransactionsService } from './sales-transactions.service';
import { SalesReturnsService } from './sales-returns.service';

describe('Transfer Outlet cascades', () => {
  const now = new Date('2026-12-25T00:00:00.000Z');

  describe('SalesTransactionsService.void — Transfer Outlet', () => {
    let prisma: any;
    let tx: any;
    let service: SalesTransactionsService;
    let costing: { consumeFifo: jest.Mock; createLot: jest.Mock };

    const sourceWarehouseId = 'wh-src';
    const targetWarehouseId = 'wh-dst';
    const sourceBranchId = 'branch-src';
    const targetBranchId = 'branch-dst';

    const transaction = {
      id: 'trx-1',
      transactionNumber: 'TRX-TO-1',
      branchId: sourceBranchId,
      warehouseId: sourceWarehouseId,
      isTransferOutlet: true,
      targetBranchId,
      targetWarehouseId,
      status: 'completed',
      paymentStatus: 'pending',
      customerId: null,
      createdAt: now,
      payments: [],
      customer: null,
      items: [
        {
          productId: 'prod-1',
          quantity: new Decimal(3),
          batchNumber: 'BATCH-1',
          serialNumber: 'SER-1',
          product: { costPrice: new Decimal(40000) },
        },
      ],
    };

    const linkedPo = {
      id: 'po-1',
      poNumber: 'PO-TO-1',
      supplierId: 'sup-1',
      status: 'received',
      goodsReceipts: [{ id: 'gr-1', status: 'received' }],
    };

    const grEntry = {
      id: 'je-gr',
      entryNumber: 'JE-GR-1',
      status: 'posted',
      lines: [
        {
          accountId: 'coa-inv',
          debitAmount: new Decimal(100000),
          creditAmount: new Decimal(0),
          lineDescription: 'GR inventory',
          branchId: targetBranchId,
          departmentId: null,
        },
        {
          accountId: 'coa-ap',
          debitAmount: new Decimal(0),
          creditAmount: new Decimal(100000),
          lineDescription: 'GR AP',
          branchId: targetBranchId,
          departmentId: null,
        },
      ],
    };
    const dpEntry = {
      id: 'je-dp',
      entryNumber: 'JE-DP-1',
      status: 'posted',
      lines: [
        {
          accountId: 'coa-ap',
          debitAmount: new Decimal(25000),
          creditAmount: new Decimal(0),
          lineDescription: 'DP AP',
          branchId: targetBranchId,
          departmentId: null,
        },
        {
          accountId: 'coa-cash',
          debitAmount: new Decimal(0),
          creditAmount: new Decimal(25000),
          lineDescription: 'DP cash',
          branchId: targetBranchId,
          departmentId: null,
        },
      ],
    };
    const posEntry = {
      id: 'je-pos',
      entryNumber: 'JE-POS-1',
      status: 'posted',
      lines: [
        {
          accountId: 'coa-cash',
          debitAmount: new Decimal(150000),
          creditAmount: new Decimal(0),
          lineDescription: 'POS settlement',
          branchId: sourceBranchId,
          departmentId: null,
        },
        {
          accountId: 'coa-rev',
          debitAmount: new Decimal(0),
          creditAmount: new Decimal(150000),
          lineDescription: 'POS revenue',
          branchId: sourceBranchId,
          departmentId: null,
        },
      ],
    };

    const buildTx = () => ({
      salesTransaction: { update: jest.fn().mockResolvedValue({ id: 'trx-1' }) },
      purchaseOrder: {
        findUnique: jest.fn().mockResolvedValue(linkedPo),
        update: jest.fn().mockResolvedValue({ id: 'po-1' }),
      },
      goodsReceipt: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
      productStock: {
        findUnique: jest.fn().mockImplementation(async ({ where }: any) => {
          const warehouseId = where.productId_warehouseId.warehouseId;
          if (warehouseId === targetWarehouseId) {
            return {
              id: 'ps-dst',
              warehouseId: targetWarehouseId,
              quantityAvailable: new Decimal(5),
            };
          }
          if (warehouseId === sourceWarehouseId) {
            return {
              id: 'ps-src',
              warehouseId: sourceWarehouseId,
              quantityAvailable: new Decimal(2),
            };
          }
          return null;
        }),
        update: jest.fn().mockResolvedValue({ id: 'ps' }),
        create: jest.fn().mockResolvedValue({ id: 'ps-new' }),
      },
      stockMovement: { create: jest.fn().mockResolvedValue({ id: 'sm-1' }) },
      journalEntry: {
        findFirst: jest.fn().mockImplementation(async ({ where }: any) => {
          if (where.referenceType === 'ap_payment') {
            if (where.referenceId === 'po-1:dp') return dpEntry;
            return null;
          }
          if (
            where.referenceType &&
            typeof where.referenceType === 'object' &&
            where.referenceType.in?.includes('pos_sale')
          ) {
            return posEntry;
          }
          return null;
        }),
        findMany: jest.fn().mockImplementation(async ({ where }: any) => {
          if (where.referenceType === 'goods_receipt') return [grEntry];
          return [];
        }),
        create: jest.fn().mockResolvedValue({ id: 'je-rev' }),
        update: jest.fn().mockResolvedValue({ id: 'je-orig', status: 'reversed' }),
      },
      customerDeposit: { create: jest.fn().mockResolvedValue({}) },
      customer: { update: jest.fn().mockResolvedValue({}) },
      warehouse: { findFirst: jest.fn().mockResolvedValue({ id: sourceWarehouseId }) },
      stockOpname: { findFirst: jest.fn().mockResolvedValue(null) },
    });

    beforeEach(() => {
      tx = buildTx();
      prisma = {
        salesTransaction: { findUnique: jest.fn().mockResolvedValue(transaction) },
        user: { findUnique: jest.fn().mockResolvedValue({ userBranches: [] }) },
        purchaseOrder: { findUnique: jest.fn().mockResolvedValue(null) },
        $transaction: jest.fn(async (cb: any) => cb(tx)),
      };
      costing = {
        consumeFifo: jest.fn().mockResolvedValue({
          unitCost: new Decimal(45000),
          portions: [],
          shortfall: new Decimal(0),
          fromFallback: false,
        }),
        createLot: jest.fn().mockResolvedValue({ id: 'lot-1' }),
      };
      service = new SalesTransactionsService(
        prisma,
        {} as any,
        {} as any,
        {} as any,
        undefined,
        costing as any,
        undefined,
      );
    });

    afterEach(() => jest.clearAllMocks());

    it('happy path: moves stock target->source, cancels PO/GR, reverses GR, DP and POS journals', async () => {
      await service.void('trx-1', { reason: 'batal transfer' } as any, 'user-1');

      expect(tx.salesTransaction.update).toHaveBeenCalledWith({
        where: { id: 'trx-1' },
        data: expect.objectContaining({ status: 'void', voidReason: 'batal transfer' }),
      });

      // Stock back: target 5 -> 2, source 2 -> 5 (never damaged)
      expect(tx.productStock.update).toHaveBeenCalledWith({
        where: { id: 'ps-dst' },
        data: { quantityAvailable: new Decimal(2) },
      });
      expect(tx.productStock.update).toHaveBeenCalledWith({
        where: { id: 'ps-src' },
        data: { quantityAvailable: new Decimal(5) },
      });
      const movements = tx.stockMovement.create.mock.calls.map((c: any) => c[0].data);
      expect(movements).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            productId: 'prod-1',
            warehouseId: targetWarehouseId,
            branchId: targetBranchId,
            movementType: 'OUT',
            referenceType: 'TRANSFER_OUTLET_VOID',
            referenceId: 'trx-1',
            quantityChange: new Decimal(-3),
            batchNumber: 'BATCH-1',
            serialNumber: 'SER-1',
          }),
          expect.objectContaining({
            productId: 'prod-1',
            warehouseId: sourceWarehouseId,
            branchId: sourceBranchId,
            movementType: 'IN',
            referenceType: 'TRANSFER_OUTLET_VOID',
            referenceId: 'trx-1',
            quantityChange: new Decimal(3),
            batchNumber: 'BATCH-1',
            serialNumber: 'SER-1',
          }),
        ]),
      );
      expect(costing.consumeFifo).toHaveBeenCalledWith(
        tx,
        expect.objectContaining({
          productId: 'prod-1',
          warehouseId: targetWarehouseId,
          quantity: 3,
          referenceId: 'trx-1',
        }),
      );
      expect(costing.createLot).toHaveBeenCalledWith(
        tx,
        expect.objectContaining({
          productId: 'prod-1',
          warehouseId: sourceWarehouseId,
          quantity: 3,
          sourceId: 'trx-1',
        }),
      );

      // Buyer PO + GR cancelled
      expect(tx.purchaseOrder.update).toHaveBeenCalledWith({
        where: { id: 'po-1' },
        data: expect.objectContaining({
          status: 'cancelled',
          cancelledBy: 'user-1',
          cancellationReason: 'batal transfer',
          cancelledAt: expect.any(Date),
        }),
      });
      expect(tx.goodsReceipt.updateMany).toHaveBeenCalledWith({
        where: { id: { in: ['gr-1'] } },
        data: expect.objectContaining({
          status: 'cancelled',
          cancelledBy: 'user-1',
          cancellationReason: 'batal transfer',
        }),
      });

      // Seller POS + buyer GR + buyer DP journals all reversed
      expect(tx.journalEntry.findFirst).toHaveBeenCalledWith({
        where: {
          referenceType: { in: ['sales_transaction', 'pos_sale'] },
          referenceId: 'trx-1',
        },
        include: { lines: true },
      });
      const createdReversals = tx.journalEntry.create.mock.calls.map(
        (c: any) => c[0].data,
      );
      expect(createdReversals.map((d: any) => d.originalEntryId)).toEqual(
        expect.arrayContaining(['je-gr', 'je-dp', 'je-pos']),
      );
      expect(tx.journalEntry.update).toHaveBeenCalledWith({
        where: { id: 'je-pos' },
        data: expect.objectContaining({ status: 'reversed', reversedBy: 'user-1' }),
      });
      expect(tx.journalEntry.update).toHaveBeenCalledWith({
        where: { id: 'je-dp' },
        data: expect.objectContaining({ status: 'reversed', reversedBy: 'user-1' }),
      });
      expect(tx.journalEntry.update).toHaveBeenCalledWith({
        where: { id: 'je-gr' },
        data: expect.objectContaining({ status: 'reversed', reversedBy: 'user-1' }),
      });
    });

    it('rejects void when target warehouse stock is insufficient', async () => {
      tx.productStock.findUnique.mockImplementation(async ({ where }: any) => {
        if (where.productId_warehouseId.warehouseId === targetWarehouseId) {
          return {
            id: 'ps-dst',
            warehouseId: targetWarehouseId,
            quantityAvailable: new Decimal(1),
          };
        }
        return null;
      });

      await expect(
        service.void('trx-1', { reason: 'batal transfer' } as any, 'user-1'),
      ).rejects.toThrow(
        'Stok di gudang tujuan tidak mencukupi untuk membatalkan Transfer Outlet (barang mungkin sudah terjual/dipindahkan)',
      );
      expect(tx.productStock.update).not.toHaveBeenCalled();
      expect(tx.stockMovement.create).not.toHaveBeenCalled();
      expect(tx.purchaseOrder.update).not.toHaveBeenCalled();
    });

    it('rejects void when linked buyer invoice already has a manual AP payment', async () => {
      tx.purchaseOrder.findUnique.mockResolvedValue(linkedPo);
      tx.journalEntry.findFirst.mockImplementation(async ({ where }: any) => {
        if (where.referenceType === 'ap_payment') {
          return {
            id: 'je-manual-ap',
            referenceType: 'ap_payment',
            referenceId: 'po-1:payment-1',
            status: 'posted',
            lines: [],
          };
        }
        return null;
      });

      await expect(
        service.void('trx-1', { reason: 'batal transfer' } as any, 'user-1'),
      ).rejects.toThrow(
        'Faktur pembelian Transfer Outlet sudah memiliki pembayaran hutang; batalkan pembayaran terlebih dahulu',
      );
      expect(tx.productStock.findUnique).not.toHaveBeenCalled();
      expect(tx.purchaseOrder.update).not.toHaveBeenCalled();
      expect(tx.stockMovement.create).not.toHaveBeenCalled();
    });
  });

  describe('SalesReturnsService.create — Transfer Outlet', () => {
    let prisma: any;
    let tx: any;
    let service: SalesReturnsService;
    let coaResolver: { resolve: jest.Mock; resolveSettlementAccount: jest.Mock };
    let journalEntriesService: { postAutoEntry: jest.Mock };
    let costing: { consumeFifo: jest.Mock; createLot: jest.Mock };

    const sourceWarehouseId = 'wh-src';
    const targetWarehouseId = 'wh-dst';
    const sourceBranchId = 'branch-src';
    const targetBranchId = 'branch-dst';

    const transaction = {
      id: 'trx-1',
      transactionNumber: 'TRX-TO-1',
      status: 'completed',
      branchId: sourceBranchId,
      warehouseId: sourceWarehouseId,
      isTransferOutlet: true,
      targetBranchId,
      targetWarehouseId,
      customerId: null,
      total: new Decimal(330000),
      taxAmount: new Decimal(30000),
      paymentStatus: 'pending',
      customer: null,
      payments: [],
      items: [
        {
          productId: 'prod-1',
          quantity: new Decimal(2),
          unitPrice: new Decimal(150000),
          subtotal: new Decimal(300000),
          batchNumber: 'BATCH-1',
          serialNumber: 'SER-1',
          notes: null,
          product: { costPrice: new Decimal(40000) },
        },
      ],
    };

    const linkedPo = {
      id: 'po-1',
      poNumber: 'PO-TO-1',
      supplierId: 'sup-1',
      status: 'received',
      goodsReceipts: [{ id: 'gr-1', status: 'received' }],
    };

    const createdRetur = {
      id: 'retur-1',
      returnNumber: 'RET-20261225-000001',
      transactionId: 'trx-1',
      branchId: sourceBranchId,
      customerId: null,
      processedBy: 'user-1',
      reason: 'barang rusak',
      settlementType: 'cash',
      refundMethod: null,
      coaId: null,
      refundAmount: new Decimal(330000),
      createdAt: now,
    };

    const createdPurchaseReturn = {
      id: 'pr-1',
      returnNumber: 'RTP-TO-20261225-123456',
      purchaseOrderId: 'po-1',
      supplierId: 'sup-1',
      branchId: targetBranchId,
      warehouseId: targetWarehouseId,
      sourceSalesReturnId: 'retur-1',
      invoiceNumber: 'TRX-TO-1',
      status: 'completed',
      totalQty: new Decimal(2),
      totalValue: new Decimal(330000),
    };

    const buildTx = () => ({
      salesReturn: {
        create: jest.fn().mockResolvedValue(createdRetur),
        findUniqueOrThrow: jest.fn().mockResolvedValue({
          ...createdRetur,
          transferPurchaseReturn: createdPurchaseReturn,
        }),
      },
      salesTransaction: { update: jest.fn().mockResolvedValue({ id: 'trx-1' }) },
      payment: { updateMany: jest.fn().mockResolvedValue({ count: 0 }) },
      productStock: {
        findUnique: jest.fn().mockImplementation(async ({ where }: any) => {
          const warehouseId = where.productId_warehouseId.warehouseId;
          if (warehouseId === targetWarehouseId) {
            return {
              id: 'ps-dst',
              warehouseId: targetWarehouseId,
              quantityAvailable: new Decimal(5),
            };
          }
          if (warehouseId === sourceWarehouseId) {
            return {
              id: 'ps-src',
              warehouseId: sourceWarehouseId,
              quantityAvailable: new Decimal(1),
            };
          }
          return null;
        }),
        update: jest.fn().mockResolvedValue({ id: 'ps' }),
        create: jest.fn().mockResolvedValue({ id: 'ps-new' }),
        upsert: jest.fn().mockResolvedValue({ id: 'ps-upsert' }),
      },
      stockMovement: { create: jest.fn().mockResolvedValue({ id: 'sm-1' }) },
      purchaseOrder: { findUnique: jest.fn().mockResolvedValue(linkedPo) },
      purchaseReturn: {
        create: jest.fn().mockResolvedValue(createdPurchaseReturn),
      },
      warehouse: { findUnique: jest.fn() },
      stockOpname: { findFirst: jest.fn().mockResolvedValue(null) },
      product: { findUnique: jest.fn() },
    });

    beforeEach(() => {
      tx = buildTx();
      prisma = {
        user: {
          findUnique: jest.fn().mockResolvedValue({
            id: 'user-1',
            userBranches: [{ role: { code: 'SUPERADMIN' } }],
          }),
        },
        salesTransaction: { findUnique: jest.fn().mockResolvedValue(transaction) },
        paymentMethod: { findFirst: jest.fn() },
        purchaseOrder: { findUnique: jest.fn().mockResolvedValue(linkedPo) },
        $transaction: jest.fn(async (cb: any) => cb(tx)),
      };
      coaResolver = {
        resolve: jest.fn(async (_tx: any, key: string) => ({ id: `coa-${key}` })),
        resolveSettlementAccount: jest.fn(async (_tx: any, opts: any) => ({
          id: `coa-settle-${opts.paymentMethod}`,
        })),
      };
      journalEntriesService = {
        postAutoEntry: jest.fn().mockResolvedValue({ id: 'je-1' }),
      };
      costing = {
        consumeFifo: jest.fn().mockResolvedValue({
          unitCost: new Decimal(45000),
          portions: [],
          shortfall: new Decimal(0),
          fromFallback: false,
        }),
        createLot: jest.fn().mockResolvedValue({ id: 'lot-1' }),
      };
      service = new SalesReturnsService(
        prisma,
        coaResolver as any,
        journalEntriesService as any,
        costing as any,
      );
    });

    afterEach(() => jest.clearAllMocks());

    it('happy path: creates completed PurchaseReturn with sourceSalesReturnId, moves stock target->source, posts buyer purchase_return GL', async () => {
      const result: any = await service.create(
        {
          transactionId: 'trx-1',
          reason: 'barang rusak',
          settlementType: 'cash',
        } as any,
        'user-1',
      );

      // Auto-created & completed linked PurchaseReturn
      expect(tx.purchaseReturn.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          returnNumber: expect.stringMatching(/^RTP-TO-\d{8}-\d{6}$/),
          purchaseOrderId: 'po-1',
          supplierId: 'sup-1',
          branchId: targetBranchId,
          warehouseId: targetWarehouseId,
          sourceSalesReturnId: 'retur-1',
          invoiceNumber: 'TRX-TO-1',
          processedBy: 'user-1',
          completedBy: 'user-1',
          completedAt: expect.any(Date),
          reason: 'Retur otomatis dari Transfer Outlet TRX-TO-1: barang rusak',
          totalQty: new Decimal(2),
          totalValue: new Decimal(330000),
          status: 'completed',
          items: {
            create: [
              expect.objectContaining({
                productId: 'prod-1',
                quantity: new Decimal(2),
                unitPrice: new Decimal(150000),
                subtotal: new Decimal(300000),
              }),
            ],
          },
        }),
      });

      // Stock moved target->source
      expect(tx.productStock.update).toHaveBeenCalledWith({
        where: { id: 'ps-dst' },
        data: { quantityAvailable: new Decimal(3) },
      });
      expect(tx.productStock.update).toHaveBeenCalledWith({
        where: { id: 'ps-src' },
        data: { quantityAvailable: new Decimal(3) },
      });
      const movements = tx.stockMovement.create.mock.calls.map((c: any) => c[0].data);
      expect(movements).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            productId: 'prod-1',
            warehouseId: targetWarehouseId,
            branchId: targetBranchId,
            movementType: 'OUT',
            referenceType: 'PURCHASE_RETURN',
            referenceId: 'pr-1',
            quantityChange: new Decimal(-2),
          }),
          expect.objectContaining({
            productId: 'prod-1',
            warehouseId: sourceWarehouseId,
            branchId: sourceBranchId,
            movementType: 'IN',
            referenceType: 'SALES_RETURN',
            referenceId: 'retur-1',
            quantityChange: new Decimal(2),
          }),
        ]),
      );
      expect(costing.consumeFifo).toHaveBeenCalledWith(
        tx,
        expect.objectContaining({
          productId: 'prod-1',
          warehouseId: targetWarehouseId,
          quantity: 2,
          referenceType: 'PURCHASE_RETURN',
          referenceId: 'pr-1',
        }),
      );
      expect(costing.createLot).toHaveBeenCalledWith(
        tx,
        expect.objectContaining({
          productId: 'prod-1',
          warehouseId: sourceWarehouseId,
          quantity: 2,
        }),
      );

      // Buyer-side Purchase Return GL
      expect(journalEntriesService.postAutoEntry).toHaveBeenCalledWith(
        tx,
        expect.objectContaining({
          description: 'Retur Pembelian Transfer Outlet TRX-TO-1',
          referenceType: 'purchase_return',
          referenceId: 'pr-1',
          createdBy: 'user-1',
          lines: [
            expect.objectContaining({
              accountId: 'coa-AP',
              debitAmount: 330000,
              creditAmount: 0,
              branchId: targetBranchId,
            }),
            expect.objectContaining({
              accountId: 'coa-INVENTORY',
              debitAmount: 0,
              creditAmount: 300000,
              branchId: targetBranchId,
            }),
            expect.objectContaining({
              accountId: 'coa-PPN_IN',
              debitAmount: 0,
              creditAmount: 30000,
              branchId: targetBranchId,
            }),
          ],
        }),
      );

      expect(result.id).toBe('retur-1');
      expect(result.transferPurchaseReturn).toEqual(
        expect.objectContaining({
          id: 'pr-1',
          sourceSalesReturnId: 'retur-1',
          status: 'completed',
        }),
      );
    });
  });
});
