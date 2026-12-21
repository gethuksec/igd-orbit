import { Test, TestingModule } from '@nestjs/testing';
import { Decimal } from '@prisma/client/runtime/library';
import { PrismaService } from '../../shared/services/prisma.service';
import { ApprovalSettingsService } from '../approval-settings/approval-settings.service';
import { LabelPrintingService } from '../label-printing/label-printing.service';
import { JournalEntriesService } from '../finance/services/journal-entries.service';
import { CoaResolverService } from '../finance/services/coa-resolver.service';
import { GoodsReceiptsService } from './services/goods-receipts.service';
import { PurchaseReturnsService } from './services/purchase-returns.service';
import { ApService } from './services/ap.service';

const coa = (key: string) => ({ id: `coa-${key}`, code: key, name: key });

describe('Purchasing CoA posting integration', () => {
  describe('GoodsReceiptsService.approve', () => {
    const receiptDate = new Date('2026-12-20T00:00:00.000Z');
    let service: GoodsReceiptsService;
    let prisma: any;
    let tx: any;
    let journalEntries: { postAutoEntry: jest.Mock };
    let coaResolver: { resolve: jest.Mock };

    beforeEach(async () => {
      tx = {
        productStock: {
          findUnique: jest.fn().mockResolvedValue({ quantityAvailable: new Decimal(0) }),
          create: jest.fn().mockResolvedValue({ quantityAvailable: new Decimal(0) }),
          update: jest.fn().mockResolvedValue({}),
        },
        stockMovement: { create: jest.fn().mockResolvedValue({}) },
        purchaseOrderItem: { findUnique: jest.fn() },
        purchaseOrder: { findUnique: jest.fn(), update: jest.fn().mockResolvedValue({}) },
        goodsReceiptEvent: { create: jest.fn().mockResolvedValue({}) },
        goodsReceipt: {
          update: jest.fn().mockResolvedValue({
            id: 'gr-1',
            variancePercent: null,
            items: [
              {
                id: 'gri-1',
                productId: 'prod-1',
                quantityReceived: new Decimal(2),
                quantityAccepted: new Decimal(2),
                quantityRejected: new Decimal(0),
                unitPrice: new Decimal(50000),
                notes: null,
              },
            ],
          }),
        },
      };

      const gr = {
        id: 'gr-1',
        grNumber: 'GR-20261220-000001',
        status: 'received',
        branchId: 'branch-1',
        purchaseOrderId: 'po-1',
        purchaseOrder: {
          id: 'po-1',
          poNumber: 'PO-20261220-000001',
          invoiceNumber: 'INV-1',
          subtotal: new Decimal(100000),
          discountAmount: new Decimal(10000),
          taxAmount: new Decimal(11000),
          journalEntryId: null,
          items: [],
        },
        receiptDate,
        internalNotes: null,
        items: [
          {
            id: 'gri-1',
            productId: 'prod-1',
            purchaseOrderItemId: null,
            quantityReceived: new Decimal(2),
            quantityAccepted: new Decimal(2),
            quantityRejected: new Decimal(0),
            unitPrice: new Decimal(50000),
            batchNumber: null,
            serialNumber: null,
            expiryDate: null,
            product: { id: 'prod-1', name: 'Produk A' },
          },
        ],
      };

      prisma = {
        goodsReceipt: { findUnique: jest.fn().mockResolvedValue(gr), update: jest.fn() },
        warehouse: {
          findFirst: jest
            .fn()
            .mockResolvedValueOnce({ id: 'wh-good', type: 'GOOD', scope: 'SYSTEM', isActive: true })
            .mockResolvedValueOnce(null),
        },
        purchaseAttachment: { count: jest.fn().mockResolvedValue(0) },
        stockOpname: { findFirst: jest.fn().mockResolvedValue(null) },
        $transaction: jest.fn(async (cb: any) => cb(tx)),
      };
      journalEntries = { postAutoEntry: jest.fn().mockResolvedValue({ id: 'je-gr-1' }) };
      coaResolver = { resolve: jest.fn(async (_tx: any, key: string) => coa(key)) };

      const module: TestingModule = await Test.createTestingModule({
        providers: [
          GoodsReceiptsService,
          { provide: PrismaService, useValue: prisma },
          {
            provide: ApprovalSettingsService,
            useValue: {
              assertApprover: jest.fn().mockResolvedValue({}),
              getRow: jest.fn().mockResolvedValue(null),
            },
          },
          { provide: LabelPrintingService, useValue: { buildJobsForReceipt: jest.fn().mockReturnValue([]) } },
          { provide: JournalEntriesService, useValue: journalEntries },
          { provide: CoaResolverService, useValue: coaResolver },
        ],
      }).compile();
      service = module.get(GoodsReceiptsService);
    });

    it('posts atomic GR journal (DR Inventory + PPN_IN, CR AP + Purchase Discount) and links PO', async () => {
      await service.approve('gr-1', { inspection_status: 'passed' } as any, 'user-1', ['CSO']);

      expect(coaResolver.resolve).toHaveBeenCalledWith(tx, 'INVENTORY', { branchId: 'branch-1' });
      expect(coaResolver.resolve).toHaveBeenCalledWith(tx, 'AP', { branchId: 'branch-1' });
      expect(coaResolver.resolve).toHaveBeenCalledWith(tx, 'PPN_IN', { branchId: 'branch-1' });
      expect(coaResolver.resolve).toHaveBeenCalledWith(tx, 'PURCHASE_DISCOUNT', { branchId: 'branch-1' });

      expect(journalEntries.postAutoEntry).toHaveBeenCalledTimes(1);
      const input = journalEntries.postAutoEntry.mock.calls[0][1];
      expect(input).toEqual(
        expect.objectContaining({
          referenceType: 'goods_receipt',
          referenceId: 'gr-1',
          entryDate: receiptDate,
          createdBy: 'user-1',
        }),
      );
      const byAccount = Object.fromEntries(input.lines.map((l: any) => [l.accountId, l]));
      expect(byAccount['coa-INVENTORY'].debitAmount).toBe(100000);
      expect(byAccount['coa-PPN_IN'].debitAmount).toBe(11000);
      expect(byAccount['coa-AP'].creditAmount).toBe(101000);
      expect(byAccount['coa-PURCHASE_DISCOUNT'].creditAmount).toBe(10000);
      const debit = input.lines.reduce((s: number, l: any) => s + l.debitAmount, 0);
      const credit = input.lines.reduce((s: number, l: any) => s + l.creditAmount, 0);
      expect(debit).toBe(credit);

      expect(tx.purchaseOrder.update).toHaveBeenCalledWith({
        where: { id: 'po-1' },
        data: { journalEntryId: 'je-gr-1' },
      });
    });
  });

  describe('PurchaseReturnsService.complete', () => {
    let service: PurchaseReturnsService;
    let prisma: any;
    let tx: any;
    let journalEntries: { postAutoEntry: jest.Mock };
    let coaResolver: { resolve: jest.Mock };

    beforeEach(async () => {
      const ret = {
        id: 'ret-1',
        returnNumber: 'RTP-20261220-000001',
        status: 'pending',
        totalValue: new Decimal(50000),
        purchaseOrder: { id: 'po-1', branchId: 'branch-1', poNumber: 'PO-1' },
        items: [{ id: 'ri-1', productId: 'prod-1', quantity: new Decimal(1) }],
      };
      tx = {
        productStock: {
          findUnique: jest.fn().mockResolvedValue({ quantityAvailable: new Decimal(2) }),
          update: jest.fn().mockResolvedValue({}),
        },
        stockMovement: { create: jest.fn().mockResolvedValue({}) },
        purchaseReturn: {
          update: jest.fn().mockResolvedValue({
            ...ret,
            status: 'completed',
            items: [{ ...ret.items[0], unitPrice: new Decimal(50000), subtotal: new Decimal(50000) }],
          }),
        },
      };
      prisma = {
        purchaseReturn: { findUnique: jest.fn().mockResolvedValue(ret) },
        warehouse: { findFirst: jest.fn().mockResolvedValue({ id: 'wh-bad', type: 'BAD', scope: 'SYSTEM' }) },
        stockOpname: { findFirst: jest.fn().mockResolvedValue(null) },
        $transaction: jest.fn(async (cb: any) => cb(tx)),
      };
      journalEntries = { postAutoEntry: jest.fn().mockResolvedValue({ id: 'je-pr-1' }) };
      coaResolver = { resolve: jest.fn(async (_tx: any, key: string) => coa(key)) };

      const module: TestingModule = await Test.createTestingModule({
        providers: [
          PurchaseReturnsService,
          { provide: PrismaService, useValue: prisma },
          { provide: JournalEntriesService, useValue: journalEntries },
          { provide: CoaResolverService, useValue: coaResolver },
        ],
      }).compile();
      service = module.get(PurchaseReturnsService);
    });

    it('posts GR-style balanced return journal DR AP / CR PURCHASE_RETURN on completion', async () => {
      await service.complete('ret-1', 'user-1', 'Dikirim');

      expect(coaResolver.resolve).toHaveBeenCalledWith(tx, 'AP', { branchId: 'branch-1' });
      expect(coaResolver.resolve).toHaveBeenCalledWith(tx, 'PURCHASE_RETURN', { branchId: 'branch-1' });
      const input = journalEntries.postAutoEntry.mock.calls[0][1];
      expect(input).toEqual(
        expect.objectContaining({
          referenceType: 'purchase_return',
          referenceId: 'ret-1',
          createdBy: 'user-1',
        }),
      );
      expect(input.lines).toEqual([
        expect.objectContaining({ accountId: 'coa-AP', debitAmount: 50000, creditAmount: 0, branchId: 'branch-1' }),
        expect.objectContaining({ accountId: 'coa-PURCHASE_RETURN', debitAmount: 0, creditAmount: 50000, branchId: 'branch-1' }),
      ]);
    });

    it('supports cash refund: DR Kas/Bank instead of AP', async () => {
      await service.complete('ret-1', 'user-1', undefined, { method: 'cash' });

      expect(coaResolver.resolve).toHaveBeenCalledWith(tx, 'CASH_SPP', { branchId: 'branch-1' });
      const input = journalEntries.postAutoEntry.mock.calls[0][1];
      expect(input.lines[0]).toEqual(
        expect.objectContaining({ accountId: 'coa-CASH_SPP', debitAmount: 50000, creditAmount: 0 }),
      );
    });
  });

  describe('ApService.recordPayment', () => {
    let service: ApService;
    let prisma: any;
    let tx: any;
    let journalEntries: { postAutoEntry: jest.Mock };
    let coaResolver: { resolve: jest.Mock };

    beforeEach(async () => {
      tx = {
        purchaseOrder: {
          findUnique: jest.fn().mockResolvedValue({
            id: 'po-1',
            poNumber: 'PO-1',
            status: 'received',
            branchId: 'branch-1',
            totalAmount: new Decimal(100000),
            supplier: { id: 'sup-1', name: 'Supplier A' },
          }),
        },
        journalEntry: {
          findMany: jest.fn().mockResolvedValue([
            {
              referenceId: 'po-1:old-payment',
              lines: [{ debitAmount: new Decimal(20000) }],
            },
          ]),
        },
      };
      prisma = { $transaction: jest.fn(async (cb: any) => cb(tx)) };
      journalEntries = { postAutoEntry: jest.fn().mockResolvedValue({ id: 'je-ap-1' }) };
      coaResolver = { resolve: jest.fn(async (_tx: any, key: string) => coa(key)) };

      const module: TestingModule = await Test.createTestingModule({
        providers: [
          ApService,
          { provide: PrismaService, useValue: prisma },
          { provide: JournalEntriesService, useValue: journalEntries },
          { provide: CoaResolverService, useValue: coaResolver },
        ],
      }).compile();
      service = module.get(ApService);
    });

    it('records AP payment in tx with DR AP / CR selected bank CoA', async () => {
      const result = await service.recordPayment(
        'po-1',
        { amount: 30000, coaId: 'bank-coa-id', paymentDate: '2026-12-20' },
        'user-1',
      );

      expect(coaResolver.resolve).toHaveBeenCalledWith(tx, 'AP', { branchId: 'branch-1' });
      expect(coaResolver.resolve).toHaveBeenCalledWith(tx, 'EXPLICIT', {
        branchId: 'branch-1',
        explicitCoaId: 'bank-coa-id',
      });
      const input = journalEntries.postAutoEntry.mock.calls[0][1];
      expect(input).toEqual(
        expect.objectContaining({
          referenceType: 'ap_payment',
          createdBy: 'user-1',
          description: 'AP Payment PO-1',
        }),
      );
      expect(input.referenceId).toMatch(/^po-1:/);
      expect(input.lines).toEqual([
        expect.objectContaining({ accountId: 'coa-AP', debitAmount: 30000, creditAmount: 0, branchId: 'branch-1' }),
        expect.objectContaining({ accountId: 'coa-EXPLICIT', debitAmount: 0, creditAmount: 30000, branchId: 'branch-1' }),
      ]);
      expect(result).toEqual(
        expect.objectContaining({
          poId: 'po-1',
          total: 100000,
          paid: 50000,
          remaining: 50000,
          status: 'partial',
        }),
      );
    });

    it('rejects payment exceeding remaining AP', async () => {
      await expect(
        service.recordPayment('po-1', { amount: 90000, coaId: 'bank-coa-id' }, 'user-1'),
      ).rejects.toThrow('Jumlah pembayaran melebihi sisa hutang');
      expect(journalEntries.postAutoEntry).not.toHaveBeenCalled();
    });
  });
});
