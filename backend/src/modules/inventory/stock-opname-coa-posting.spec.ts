import { Test, TestingModule } from '@nestjs/testing';
import { Decimal } from '@prisma/client/runtime/library';
import { PrismaService } from '../../shared/services/prisma.service';
import { CoaResolverService } from '../finance/services/coa-resolver.service';
import { JournalEntriesService } from '../finance/services/journal-entries.service';
import { StockOpnameService } from './stock-opname.service';

describe('StockOpnameService — CoA journal posting', () => {
  let service: StockOpnameService;
  let prisma: any;
  let tx: any;
  let coaResolver: { resolve: jest.Mock };
  let journalEntries: { postAutoEntry: jest.Mock };

  const opname = (items: any[], overrides: any = {}) => ({
    id: 'op-1',
    opnameNumber: 'OP-20260821-123456',
    warehouseId: 'wh-1',
    warehouse: {
      id: 'wh-1',
      outletId: 'branch-1',
      outlet: { id: 'branch-1', name: 'Cabang 1', code: 'BR-1' },
    },
    opnameDate: new Date('2026-08-21'),
    status: 'completed',
    approverId: 'spv-1',
    items: items.map((i) => ({
      id: i.id ?? 'i1',
      productId: i.productId ?? 'prod-1',
      systemQuantity: new Decimal(i.systemQuantity),
      systemQuantityAtCount: new Decimal(i.systemQuantity),
      physicalQuantity: new Decimal(i.physical),
      discrepancy: new Decimal(i.physical - i.systemQuantity),
      condition: 'good',
      product: { costPrice: new Decimal(i.costPrice) },
    })),
    ...overrides,
  });

  beforeEach(async () => {
    coaResolver = {
      resolve: jest.fn(async (_tx: any, mappingKey: string) => {
        if (mappingKey === 'INVENTORY') return { id: 'acc-inventory' };
        return { id: 'acc-variance' };
      }),
    };
    journalEntries = {
      postAutoEntry: jest.fn().mockResolvedValue({ id: 'je-1' }),
    };

    tx = {
      productStock: {
        findUnique: jest.fn().mockResolvedValue({
          quantityAvailable: new Decimal(10),
          quantityDamaged: new Decimal(0),
        }),
        create: jest.fn(),
        update: jest.fn().mockResolvedValue({}),
      },
      stockMovement: { create: jest.fn().mockResolvedValue({}) },
      opnameApproval: { create: jest.fn().mockResolvedValue({}) },
      stockOpname: {
        update: jest.fn().mockResolvedValue({
          id: 'op-1',
          status: 'approved',
          warehouse: {
            outletId: 'branch-1',
            outlet: { id: 'branch-1', name: 'Cabang 1', code: 'BR-1' },
          },
        }),
      },
    };

    prisma = {
      stockOpname: { findUnique: jest.fn(), update: jest.fn() },
      $transaction: jest.fn(async (callback: any) => callback(tx)),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        StockOpnameService,
        { provide: PrismaService, useValue: prisma },
        { provide: CoaResolverService, useValue: coaResolver },
        { provide: JournalEntriesService, useValue: journalEntries },
      ],
    }).compile();

    service = module.get<StockOpnameService>(StockOpnameService);
  });

  it('posts DR INVENTORY / CR variance for a positive net variance', async () => {
    prisma.stockOpname.findUnique.mockResolvedValue(
      opname([{ systemQuantity: 5, physical: 8, costPrice: 1000 }]),
    );

    await service.approveOpname('op-1', 'spv-1');

    expect(coaResolver.resolve).toHaveBeenCalledWith(tx, 'INVENTORY', {
      branchId: 'branch-1',
    });
    expect(coaResolver.resolve).toHaveBeenCalledWith(tx, 'STOCK_OPNAME_VARIANCE', {
      branchId: 'branch-1',
    });
    const movementData = tx.stockMovement.create.mock.calls[0][0].data;
    expect(movementData).not.toHaveProperty('branchId');
    expect(movementData.warehouseId).toBe('wh-1');
    expect(journalEntries.postAutoEntry).toHaveBeenCalledWith(
      tx,
      expect.objectContaining({
        referenceType: 'stock_opname',
        referenceId: 'op-1',
        entryDate: new Date('2026-08-21'),
        createdBy: 'spv-1',
        lines: [
          expect.objectContaining({
            accountId: 'acc-inventory',
            debitAmount: 3000,
            creditAmount: 0,
            branchId: 'branch-1',
          }),
          expect.objectContaining({
            accountId: 'acc-variance',
            debitAmount: 0,
            creditAmount: 3000,
            branchId: 'branch-1',
          }),
        ],
      }),
    );
  });

  it('posts DR variance / CR INVENTORY for a negative net variance', async () => {
    prisma.stockOpname.findUnique.mockResolvedValue(
      opname([{ systemQuantity: 8, physical: 5, costPrice: 1000 }]),
    );

    await service.approveOpname('op-1', 'spv-1');

    expect(journalEntries.postAutoEntry).toHaveBeenCalledWith(
      tx,
      expect.objectContaining({
        lines: [
          expect.objectContaining({
            accountId: 'acc-variance',
            debitAmount: 3000,
            creditAmount: 0,
          }),
          expect.objectContaining({
            accountId: 'acc-inventory',
            debitAmount: 0,
            creditAmount: 3000,
          }),
        ],
      }),
    );
  });

  it('nets variance value across opname items (or cancels out to zero)', async () => {
    prisma.stockOpname.findUnique.mockResolvedValue(
      opname([
        { id: 'i1', productId: 'prod-1', systemQuantity: 5, physical: 7, costPrice: 1000 },
        { id: 'i2', productId: 'prod-2', systemQuantity: 4, physical: 3, costPrice: 1000 },
      ]),
    );

    await service.approveOpname('op-1', 'spv-1');

    expect(journalEntries.postAutoEntry).toHaveBeenCalledWith(
      tx,
      expect.objectContaining({
        lines: [
          expect.objectContaining({ accountId: 'acc-inventory', debitAmount: 1000 }),
          expect.objectContaining({ accountId: 'acc-variance', creditAmount: 1000 }),
        ],
      }),
    );
  });

  it('skips posting when net variance is zero', async () => {
    prisma.stockOpname.findUnique.mockResolvedValue(
      opname([
        { id: 'i1', productId: 'prod-1', systemQuantity: 5, physical: 7, costPrice: 1000 },
        { id: 'i2', productId: 'prod-2', systemQuantity: 4, physical: 2, costPrice: 1000 },
      ]),
    );

    await service.approveOpname('op-1', 'spv-1');

    expect(coaResolver.resolve).not.toHaveBeenCalled();
    expect(journalEntries.postAutoEntry).not.toHaveBeenCalled();
  });
});
