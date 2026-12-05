import { Test, TestingModule } from '@nestjs/testing';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { Decimal } from '@prisma/client/runtime/library';
import { PrismaService } from '../../shared/services/prisma.service';
import { WarehousesService } from './warehouses.service';

/**
 * Rack list/detail + default capacity (IGDERP-324 R3/R4).
 */
describe('WarehousesService — racks (IGDERP-324 R3/R4)', () => {
  let service: WarehousesService;
  let prisma: any;

  const centralGood = { id: 'wh-good', type: 'GOOD', scope: 'SYSTEM', isActive: true };
  const outletWh = { id: 'wh-out', type: 'GOOD', scope: 'OUTLET', outletId: 'br-1', isActive: true };

  beforeEach(async () => {
    prisma = {
      warehouse: { findUnique: jest.fn().mockResolvedValue(centralGood), findFirst: jest.fn() },
      rack: { findMany: jest.fn(), findFirst: jest.fn(), update: jest.fn() },
      physicalRack: { findMany: jest.fn(), findFirst: jest.fn(), create: jest.fn() },
      rackSetting: { upsert: jest.fn() },
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [WarehousesService, { provide: PrismaService, useValue: prisma }],
    }).compile();

    service = module.get(WarehousesService);
  });

  it('rejects rack listing for outlet warehouses (central only)', async () => {
    prisma.warehouse.findUnique.mockResolvedValue(outletWh);
    await expect(service.listRacks('wh-out')).rejects.toThrow(BadRequestException);
  });

  it('rejects unknown warehouses', async () => {
    prisma.warehouse.findUnique.mockResolvedValue(null);
    await expect(service.listRacks('nope')).rejects.toThrow(NotFoundException);
  });

  it('lists racks with category/grade names + fill, ordered by code', async () => {
    prisma.rack.findMany.mockResolvedValue([
      {
        id: 'r1',
        code: 'ACCA00001',
        quantity: new Decimal(12),
        capacity: 30,
        category: { name: 'Accessories' },
        productGrade: { name: 'A' },
      },
      {
        id: 'r2',
        code: 'ACCA00001-B',
        quantity: new Decimal(5),
        capacity: 30,
        category: { name: 'Accessories' },
        productGrade: { name: 'A' },
      },
    ]);

    const rows = await service.listRacks('wh-good');
    expect(rows).toEqual([
      { id: 'r1', code: 'ACCA00001', category: 'Accessories', grade: 'A', filled: 12, capacity: 30, physicalRackId: null, physicalRackCode: null, isMarkedFull: false, isFull: false },
      { id: 'r2', code: 'ACCA00001-B', category: 'Accessories', grade: 'A', filled: 5, capacity: 30, physicalRackId: null, physicalRackCode: null, isMarkedFull: false, isFull: false },
    ]);
    expect(prisma.rack.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { warehouseId: 'wh-good' }, orderBy: { code: 'asc' } }),
    );
  });

  it('searches code, category, and grade (case-insensitive)', async () => {
    prisma.rack.findMany.mockResolvedValue([
      {
        id: 'r1',
        code: 'ACCA00001',
        quantity: new Decimal(1),
        capacity: 30,
        category: { name: 'Accessories' },
        productGrade: { name: 'A' },
      },
    ]);

    expect((await service.listRacks('wh-good', 'acc')).length).toBe(1);
    expect((await service.listRacks('wh-good', 'aksesoris')).length).toBe(0);
    expect((await service.listRacks('wh-good', 'ACCA00001-b')).length).toBe(0);
    expect((await service.listRacks('wh-good', 'a')).length).toBe(1);
  });

  it('returns rack contents with product rows + last-fill time', async () => {
    const updatedAt = new Date('2026-12-01T10:00:00Z');
    prisma.rack.findFirst.mockResolvedValue({
      id: 'r1',
      code: 'ACCA00001',
      quantity: new Decimal(12),
      capacity: 30,
      category: { name: 'Accessories' },
      productGrade: { name: 'A' },
      stocks: [
        {
          productId: 'p1',
          quantity: new Decimal(12),
          updatedAt,
          product: { id: 'p1', name: 'ADAPTOR DUAL PORT' },
        },
      ],
    });

    const detail = await service.getRack('wh-good', 'r1');
    expect(detail.code).toBe('ACCA00001');
    expect(detail.items).toEqual([
      { productId: 'p1', productName: 'ADAPTOR DUAL PORT', quantity: 12, lastFilled: updatedAt },
    ]);
  });

  it('404s unknown racks', async () => {
    prisma.rack.findFirst.mockResolvedValue(null);
    await expect(service.getRack('wh-good', 'nope')).rejects.toThrow(NotFoundException);
  });

  it('get-or-creates the global capacity (default 30)', async () => {
    prisma.rackSetting.upsert.mockResolvedValue({
      defaultCapacity: 30,
      updatedBy: null,
      updatedAt: new Date(),
    });
    const out = await service.getRackDefaultCapacity();
    expect(out.defaultCapacity).toBe(30);
    expect(prisma.rackSetting.upsert).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 'global' } }),
    );
  });

  it('rejects out-of-range capacity (1..500)', async () => {
    await expect(service.setRackDefaultCapacity(0, 'u1')).rejects.toThrow(BadRequestException);
    await expect(service.setRackDefaultCapacity(501, 'u1')).rejects.toThrow(BadRequestException);
    expect(prisma.rackSetting.upsert).not.toHaveBeenCalled();
  });

  it('persists capacity with actor audit', async () => {
    prisma.rackSetting.upsert.mockResolvedValue({
      defaultCapacity: 50,
      updatedBy: 'user-mu',
      updatedAt: new Date(),
    });
    const out = await service.setRackDefaultCapacity(50, 'user-mu');
    expect(out).toMatchObject({ defaultCapacity: 50, updatedBy: 'user-mu' });
    expect(prisma.rackSetting.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        create: expect.objectContaining({ defaultCapacity: 50, updatedBy: 'user-mu' }),
        update: expect.objectContaining({ defaultCapacity: 50, updatedBy: 'user-mu' }),
      }),
    );
  });

  it('lists physical racks with slot usage + avalon flags', async () => {
    prisma.physicalRack.findMany.mockResolvedValue([
      {
        id: 'pr-1',
        code: 'RAK-G0001',
        letter: 'G',
        seq: 1,
        slotCapacity: 7,
        avalons: [
          {
            id: 'a1',
            code: 'ACCA00001',
            quantity: new Decimal(30),
            capacity: 30,
            isMarkedFull: false,
            stocks: [
              {
                productId: 'p1',
                quantity: new Decimal(20),
                updatedAt: new Date('2026-12-01T10:00:00Z'),
                product: { id: 'p1', name: 'SKU1' },
              },
              {
                productId: 'p2',
                quantity: new Decimal(10),
                updatedAt: new Date('2026-12-01T11:00:00Z'),
                product: { id: 'p2', name: 'SKU2' },
              },
            ],
          },
          { id: 'a2', code: 'ACCA00002', quantity: new Decimal(5), capacity: 30, isMarkedFull: true, stocks: [] },
        ],
      },
    ]);
    const rows = await service.listPhysicalRacks('wh-good');
    expect(rows).toEqual([
      expect.objectContaining({
        id: 'pr-1',
        code: 'RAK-G0001',
        slotCapacity: 7,
        slotUsed: 2,
        openSlots: 5,
        avalonCount: 2,
        filled: 35,
        isFull: false,
        avalons: [
          expect.objectContaining({
            id: 'a1',
            isMarkedFull: false,
            isFull: true,
            items: [
              expect.objectContaining({ productId: 'p1', productName: 'SKU1', quantity: 20 }),
              expect.objectContaining({ productId: 'p2', productName: 'SKU2', quantity: 10 }),
            ],
          }),
          expect.objectContaining({ id: 'a2', isMarkedFull: true, isFull: true, items: [] }),
        ],
      }),
    ]);
  });

  it('lists physical racks with empty items when avalons have no stocks field (legacy mock tolerance)', async () => {
    prisma.physicalRack.findMany.mockResolvedValue([
      {
        id: 'pr-9',
        code: 'RAK-G0009',
        letter: 'G',
        seq: 9,
        slotCapacity: 7,
        avalons: [
          { id: 'a9', code: 'ACCA00009', quantity: new Decimal(0), capacity: 30, isMarkedFull: false },
        ],
      },
    ]);
    const rows = await service.listPhysicalRacks('wh-good');
    expect(rows[0].avalons).toEqual([
      expect.objectContaining({ id: 'a9', items: [] }),
    ]);
  });

  it('rejects physical-rack listing for outlet warehouses', async () => {
    prisma.warehouse.findUnique.mockResolvedValue(outletWh);
    await expect(service.listPhysicalRacks('wh-out')).rejects.toThrow(BadRequestException);
  });

  it('returns physical-rack detail with avalon contents', async () => {
    const updatedAt = new Date('2026-12-01T10:00:00Z');
    prisma.physicalRack.findFirst.mockResolvedValue({
      id: 'pr-1',
      code: 'RAK-G0001',
      letter: 'G',
      seq: 1,
      slotCapacity: 7,
      avalons: [
        {
          id: 'a1',
          code: 'ACCA00001',
          quantity: new Decimal(12),
          capacity: 30,
          isMarkedFull: false,
          category: { name: 'Accessories' },
          productGrade: { name: 'A' },
          stocks: [{ productId: 'p1', quantity: new Decimal(12), updatedAt, product: { id: 'p1', name: 'ADAPTOR' } }],
        },
      ],
    });
    const detail = await service.getPhysicalRack('wh-good', 'pr-1');
    expect(detail.code).toBe('RAK-G0001');
    expect(detail.openSlots).toBe(6);
    expect(detail.avalons[0]).toMatchObject({ code: 'ACCA00001', isFull: false });
    expect(detail.avalons[0].items).toEqual([
      { productId: 'p1', productName: 'ADAPTOR', quantity: 12, lastFilled: updatedAt },
    ]);
  });

  it('404s unknown physical racks', async () => {
    prisma.physicalRack.findFirst.mockResolvedValue(null);
    await expect(service.getPhysicalRack('wh-good', 'nope')).rejects.toThrow(NotFoundException);
  });

  it('manual-creates the next RAK-G code with 7 slots', async () => {
    prisma.physicalRack.findMany.mockResolvedValue([{ seq: 3 }]);
    prisma.physicalRack.create.mockImplementation(async ({ data }: any) => ({ id: 'pr-new', ...data }));
    const row = await service.createPhysicalRack('wh-good');
    expect(row).toMatchObject({ code: 'RAK-G0004', seq: 4, slotCapacity: 7, slotUsed: 0 });
    expect(prisma.physicalRack.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ warehouseId: 'wh-good', letter: 'G' }) }),
    );
  });

  it('manual-creates RAK-B for bad warehouses and RAK-M for marketplace', async () => {
    prisma.warehouse.findUnique.mockResolvedValue({ id: 'wh-bad', type: 'BAD', scope: 'SYSTEM' });
    prisma.physicalRack.findMany.mockResolvedValue([]);
    prisma.physicalRack.create.mockImplementation(async ({ data }: any) => ({ id: 'pr-b', ...data }));
    await expect(service.createPhysicalRack('wh-bad')).resolves.toMatchObject({ code: 'RAK-B0001' });

    prisma.warehouse.findUnique.mockResolvedValue({ id: 'wh-m', type: 'GOOD', scope: 'SYSTEM', isMarketplace: true });
    prisma.physicalRack.create.mockImplementation(async ({ data }: any) => ({ id: 'pr-m', ...data }));
    await expect(service.createPhysicalRack('wh-m')).resolves.toMatchObject({ code: 'RAK-M0001' });
  });

  it('toggles tandai-penuh on and off (reversible)', async () => {
    prisma.rack.findFirst.mockResolvedValue({ id: 'a1', quantity: new Decimal(10), capacity: 30 });
    prisma.rack.update.mockImplementation(async ({ data }: any) => ({
      id: 'a1',
      code: 'ACCA00001',
      quantity: new Decimal(10),
      capacity: 30,
      physicalRackId: 'pr-1',
      isMarkedFull: data.isMarkedFull,
      physicalRack: { id: 'pr-1', code: 'RAK-G0001' },
    }));
    await expect(service.setAvalonMarkedFull('wh-good', 'a1', true)).resolves.toMatchObject({
      isMarkedFull: true,
      isFull: true,
    });
    await expect(service.setAvalonMarkedFull('wh-good', 'a1', false)).resolves.toMatchObject({
      isMarkedFull: false,
      isFull: false,
    });
  });

  it('404s mark-full for unknown avalons', async () => {
    prisma.rack.findFirst.mockResolvedValue(null);
    await expect(service.setAvalonMarkedFull('wh-good', 'nope', true)).rejects.toThrow(NotFoundException);
  });
});
