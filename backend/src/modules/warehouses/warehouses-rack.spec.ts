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
      warehouse: { findUnique: jest.fn().mockResolvedValue(centralGood) },
      rack: { findMany: jest.fn(), findFirst: jest.fn() },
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
      { id: 'r1', code: 'ACCA00001', category: 'Accessories', grade: 'A', filled: 12, capacity: 30 },
      { id: 'r2', code: 'ACCA00001-B', category: 'Accessories', grade: 'A', filled: 5, capacity: 30 },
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
});
