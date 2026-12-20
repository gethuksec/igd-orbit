import { Test, TestingModule } from '@nestjs/testing';
import { Decimal } from '@prisma/client/runtime/library';
import { PrismaService } from '../../shared/services/prisma.service';
import { CoaResolverService } from '../finance/services/coa-resolver.service';
import { JournalEntriesService } from '../finance/services/journal-entries.service';
import { StockOutService } from './stock-out.service';
import { CreateStockOutDto } from './dto/create-stock-out.dto';

describe('StockOutService — CoA journal posting', () => {
  let service: StockOutService;
  let prisma: any;
  let tx: any;
  let coaResolver: { resolve: jest.Mock };
  let journalEntries: { postAutoEntry: jest.Mock };

  const outlet = { id: 'outlet-1', name: 'Kalisat', code: 'KLS' };
  const warehouse = {
    id: 'wh-1',
    code: 'KLS-GDG',
    name: 'Kalisat – Gudang',
    type: 'GOOD',
    scope: 'OUTLET',
    outletId: 'outlet-1',
    isActive: true,
  };
  const product = {
    id: 'prod-1',
    name: 'iPhone 15',
    sku: 'IP15-128',
    costPrice: new Decimal(9000),
    minSellingPrice: new Decimal(10000),
    sellingPrice: new Decimal(12000),
    unitId: 'unit-1',
    unit: { id: 'unit-1', name: 'pcs' },
  };

  const baseDto: CreateStockOutDto = {
    outletId: 'outlet-1',
    warehouseId: 'wh-1',
    date: '2026-08-21',
    reason: 'Barang kadaluarsa',
    items: [{ productId: 'prod-1', quantity: 2 }],
  };

  beforeEach(async () => {
    coaResolver = {
      resolve: jest.fn(async (_tx: any, mappingKey: string) => {
        if (mappingKey === 'INVENTORY') return { id: 'acc-inventory' };
        return { id: 'acc-contra' };
      }),
    };
    journalEntries = {
      postAutoEntry: jest.fn().mockResolvedValue({ id: 'je-1' }),
    };

    tx = {
      stockOut: {
        create: jest.fn(async (args: any) => ({
          id: 'stockout-1',
          documentNumber: 'SOUT-20260821-123456',
          ...args.data,
        })),
        update: jest.fn(async (args: any) => ({
          id: 'stockout-1',
          documentNumber: 'SOUT-20260821-123456',
          outletId: 'outlet-1',
          warehouseId: 'wh-1',
          reason: 'Barang kadaluarsa',
          totalValue: args.data.totalValue,
          items: [],
        })),
      },
      productStock: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'ps-1',
          productId: 'prod-1',
          warehouseId: 'wh-1',
          quantityAvailable: new Decimal(10),
        }),
        update: jest.fn().mockResolvedValue({}),
      },
      stockMovement: { create: jest.fn().mockResolvedValue({}) },
    };

    prisma = {
      branch: { findUnique: jest.fn().mockResolvedValue(outlet) },
      warehouse: { findUnique: jest.fn().mockResolvedValue(warehouse) },
      product: { findMany: jest.fn().mockResolvedValue([product]) },
      unit: { findMany: jest.fn().mockResolvedValue([{ id: 'unit-1', name: 'pcs' }]) },
      stockOpname: { findFirst: jest.fn().mockResolvedValue(null) },
      $transaction: jest.fn(async (callback: any) => callback(tx)),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        StockOutService,
        { provide: PrismaService, useValue: prisma },
        { provide: CoaResolverService, useValue: coaResolver },
        { provide: JournalEntriesService, useValue: journalEntries },
      ],
    }).compile();

    service = module.get<StockOutService>(StockOutService);
  });

  it('posts DR contra / CR INVENTORY inside the create transaction', async () => {
    const contraId = '22222222-2222-4222-8222-222222222222';
    await service.create({ ...baseDto, contraCoaId: contraId }, 'user-1');

    expect(coaResolver.resolve).toHaveBeenCalledWith(tx, 'INVENTORY', {
      branchId: 'outlet-1',
    });
    expect(coaResolver.resolve).toHaveBeenCalledWith(tx, 'STOCK_OUT_DEFAULT', {
      branchId: 'outlet-1',
      explicitCoaId: contraId,
    });
    expect(journalEntries.postAutoEntry).toHaveBeenCalledWith(
      tx,
      expect.objectContaining({
        referenceType: 'stock_out',
        referenceId: 'stockout-1',
        entryDate: new Date('2026-08-21'),
        createdBy: 'user-1',
        lines: [
          expect.objectContaining({
            accountId: 'acc-contra',
            debitAmount: 18000,
            creditAmount: 0,
            branchId: 'outlet-1',
          }),
          expect.objectContaining({
            accountId: 'acc-inventory',
            debitAmount: 0,
            creditAmount: 18000,
            branchId: 'outlet-1',
          }),
        ],
      }),
    );
  });

  it('lets the mapping default apply when contraCoaId is omitted', async () => {
    await service.create(baseDto, 'user-1');

    expect(coaResolver.resolve).toHaveBeenCalledWith(tx, 'STOCK_OUT_DEFAULT', {
      branchId: 'outlet-1',
      explicitCoaId: undefined,
    });
    expect(journalEntries.postAutoEntry).toHaveBeenCalledTimes(1);
  });

  it('skips posting when total value is zero', async () => {
    await service.create(
      {
        ...baseDto,
        items: [{ productId: 'prod-1', quantity: 2, stockValue: 0 }],
      },
      'user-1',
    );

    expect(coaResolver.resolve).not.toHaveBeenCalled();
    expect(journalEntries.postAutoEntry).not.toHaveBeenCalled();
  });
});
