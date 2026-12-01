import { Test, TestingModule } from '@nestjs/testing';
import { Decimal } from '@prisma/client/runtime/library';
import { PrismaService } from '../../shared/services/prisma.service';
import { ApprovalSettingsService } from '../approval-settings/approval-settings.service';
import { LabelPrintingService } from '../label-printing/label-printing.service';
import { GoodsReceiptsService } from './services/goods-receipts.service';
import { ApproveGoodsReceiptDto } from './dto/approve-goods-receipt.dto';

/**
 * GR approve → rack auto-create (IGDERP-324 R1, good-stock only).
 * R2 (IGDERP-326) adds the -B bad-stock path; here rejected qty stays
 * stock-only while accepted qty fills/creates good racks.
 */
describe('GoodsReceiptsService.approve — rack auto-create (IGDERP-324 R1)', () => {
  let service: GoodsReceiptsService;
  let prisma: any;
  let tx: any;
  const approval = {
    assertApprover: jest.fn().mockResolvedValue({ kind: 'default' }),
    getRow: jest.fn().mockResolvedValue(null),
  };

  const centralGood = {
    id: '00000000-0000-4000-8000-000000000002',
    code: 'CENTRAL-GOOD',
    name: 'Central Good Stock',
    type: 'GOOD',
    scope: 'SYSTEM',
    outletId: null,
    isActive: true,
  };

  const badWarehouse = {
    id: '00000000-0000-4000-8000-000000000003',
    code: 'CENTRAL-BAD',
    name: 'Central Bad Stock',
    type: 'BAD',
    scope: 'SYSTEM',
    outletId: null,
    isActive: true,
  };

  function buildTx(rackRows: any[] = []) {
    const racks = [...rackRows];
    const stocks: Record<string, any> = {};
    return {
      racks,
      stocks,
      productStock: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'ps-1',
          quantityAvailable: new Decimal(0),
        }),
        create: jest.fn().mockImplementation(async ({ data }: any) => ({ id: 'ps-new', ...data })),
        update: jest.fn().mockResolvedValue({ id: 'ps-1' }),
      },
      stockMovement: { create: jest.fn().mockResolvedValue({ id: 'sm-1' }) },
      purchaseOrderItem: { findUnique: jest.fn() },
      purchaseOrder: { findUnique: jest.fn() },
      goodsReceiptEvent: { create: jest.fn().mockResolvedValue({ id: 'ev-1' }) },
      labelPrintJob: { createMany: jest.fn().mockResolvedValue({ count: 0 }) },
      rack: {
        findMany: jest.fn().mockImplementation(async () => [...racks].sort((a, b) => (a.code < b.code ? -1 : 1))),
        create: jest.fn().mockImplementation(async ({ data }: any) => {
          const row = { id: `r-${data.code}`, ...data };
          racks.push(row);
          return row;
        }),
        update: jest.fn().mockImplementation(async ({ where, data }: any) => {
          const row = racks.find((r) => r.id === where.id)!;
          Object.assign(row, { quantity: data.quantity });
          return row;
        }),
      },
      rackStock: {
        findUnique: jest.fn().mockImplementation(async ({ where }: any) => {
          const key = `${where.rackId_productId.rackId}:${where.rackId_productId.productId}`;
          return stocks[key] ?? null;
        }),
        create: jest.fn().mockImplementation(async ({ data }: any) => {
          const row = { id: `rs-${data.rackId}`, ...data };
          stocks[`${data.rackId}:${data.productId}`] = row;
          return row;
        }),
        update: jest.fn().mockImplementation(async ({ where, data }: any) => {
          const row = Object.values(stocks).find((s: any) => s.id === where.id) as any;
          Object.assign(row, { quantity: data.quantity });
          return row;
        }),
      },
      category: {
        findUnique: jest.fn().mockResolvedValue({ rackPrefix: 'ACC', name: 'Accessories' }),
      },
      productGrade: {
        findUnique: jest.fn().mockResolvedValue({ name: 'A', code: 'A' }),
      },
      goodsReceipt: {
        update: jest.fn().mockImplementation(async ({ data }: any) => ({
          id: 'gr-1',
          ...data,
          variancePercent: null,
          items: [],
        })),
      },
    };
  }

  function buildGr(items: any[]) {
    return {
      id: 'gr-1',
      grNumber: 'GR-20261201-000001',
      status: 'received',
      branchId: 'branch-1',
      purchaseOrder: null,
      purchaseOrderId: null,
      internalNotes: null,
      items,
    };
  }

  const dto = { inspection_status: 'passed', inspection_notes: null, notes: null } as any as ApproveGoodsReceiptDto;

  beforeEach(async () => {
    tx = buildTx();
    prisma = {
      goodsReceipt: { findUnique: jest.fn(), update: jest.fn() },
      warehouse: { findFirst: jest.fn().mockImplementation(async ({ where }: any) => (where.type === 'BAD' ? badWarehouse : centralGood)) },
      purchaseAttachment: { count: jest.fn().mockResolvedValue(0) },
      stockOpname: { findFirst: jest.fn().mockResolvedValue(null) },
      $transaction: jest.fn(async (callback: any) => callback(tx)),
    };
    approval.assertApprover.mockClear().mockResolvedValue({ kind: 'default' });
    approval.getRow.mockClear().mockResolvedValue(null);

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        GoodsReceiptsService,
        { provide: PrismaService, useValue: prisma },
        { provide: ApprovalSettingsService, useValue: approval },
        { provide: LabelPrintingService, useValue: { buildJobsForReceipt: jest.fn().mockReturnValue([]) } },
      ],
    }).compile();

    service = module.get<GoodsReceiptsService>(GoodsReceiptsService);
  });

  it('places accepted qty into auto-created good racks (ACCA00001, capacity 30)', async () => {
    prisma.goodsReceipt.findUnique.mockResolvedValue(
      buildGr([
        {
          id: 'gri-1',
          productId: 'prod-1',
          purchaseOrderItemId: null,
          quantityReceived: new Decimal(35),
          quantityAccepted: new Decimal(35),
          quantityRejected: new Decimal(0),
          batchNumber: null,
          serialNumber: null,
          product: { id: 'prod-1', name: 'Adaptor', categoryId: 'cat-acc', grade: 'A', gradeId: null },
        },
      ]),
    );

    await service.approve('gr-1', dto, 'user-1', ['HS']);

    const codes = tx.racks.map((r: any) => r.code).sort();
    expect(codes).toEqual(['ACCA00001', 'ACCA00002']);
    expect(tx.racks.map((r: any) => Number(r.quantity))).toEqual([30, 5]);
    expect(tx.racks[0].warehouseId).toBe(centralGood.id);
    expect(tx.racks[0].capacity).toBe(30);
    expect(tx.racks[0].categoryId).toBe('cat-acc');
  });

  it('splits accepted and rejected into good and -B racks (independent counters)', async () => {
    prisma.goodsReceipt.findUnique.mockResolvedValue(
      buildGr([
        {
          id: 'gri-1',
          productId: 'prod-1',
          purchaseOrderItemId: null,
          quantityReceived: new Decimal(14),
          quantityAccepted: new Decimal(4),
          quantityRejected: new Decimal(10),
          batchNumber: null,
          serialNumber: null,
          product: { id: 'prod-1', name: 'Adaptor', categoryId: 'cat-acc', grade: 'A', gradeId: null },
        },
      ]),
    );

    await service.approve('gr-1', dto, 'user-1', ['HS']);

    // Bad-stock ledger still moves for the rejected 10 (existing behavior)…
    expect(tx.productStock.update).toHaveBeenCalled();
    // …and both sides get racks: accepted → ACCA00001 (good), rejected → ACCA00001-B (bad).
    const codes = tx.racks.map((r: any) => r.code).sort();
    expect(codes).toEqual(['ACCA00001', 'ACCA00001-B']);
    const good = tx.racks.find((r: any) => r.code === 'ACCA00001');
    const bad = tx.racks.find((r: any) => r.code === 'ACCA00001-B');
    expect(Number(good.quantity)).toBe(4);
    expect(Number(bad.quantity)).toBe(10);
    expect(good.warehouseId).toBe(centralGood.id);
    expect(bad.warehouseId).toBe(badWarehouse.id);
  });

  it('approve still succeeds pre-migration (racks table missing → stock-only)', async () => {
    const legacyTx = {
      ...tx,
      rack: undefined,
      rackStock: undefined,
      category: { findUnique: jest.fn().mockRejectedValue(new Error('relation "racks" does not exist')) },
    };
    prisma.$transaction.mockImplementation(async (callback: any) => callback(legacyTx));
    prisma.goodsReceipt.findUnique.mockResolvedValue(
      buildGr([
        {
          id: 'gri-1',
          productId: 'prod-1',
          purchaseOrderItemId: null,
          quantityReceived: new Decimal(4),
          quantityAccepted: new Decimal(4),
          quantityRejected: new Decimal(0),
          batchNumber: null,
          serialNumber: null,
          product: { id: 'prod-1', name: 'Adaptor' },
        },
      ]),
    );

    await expect(service.approve('gr-1', dto, 'user-1', ['HS'])).resolves.toBeDefined();
    expect(legacyTx.productStock.update).toHaveBeenCalled();
  });
});
