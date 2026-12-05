import { Test, TestingModule } from '@nestjs/testing';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { Decimal } from '@prisma/client/runtime/library';
import { PrismaService } from '../../shared/services/prisma.service';
import { WarehousesService } from './warehouses.service';

/**
 * Empty-avalon delete (IGDERP-345 follow-up).
 */
describe('WarehousesService — delete empty avalon (IGDERP-345)', () => {
  let service: WarehousesService;
  let prisma: any;

  const centralGood = { id: 'wh-good', type: 'GOOD', scope: 'SYSTEM', isActive: true };
  const outletWh = { id: 'wh-out', type: 'GOOD', scope: 'OUTLET', outletId: 'br-1', isActive: true };

  beforeEach(async () => {
    prisma = {
      warehouse: { findUnique: jest.fn().mockResolvedValue(centralGood), findFirst: jest.fn() },
      rack: {
        findFirst: jest.fn(),
        delete: jest.fn().mockImplementation(async ({ where }: any) => ({ id: where.id })),
      },
      rackStock: {
        findMany: jest.fn().mockResolvedValue([]),
        deleteMany: jest.fn().mockResolvedValue({ count: 0 }),
      },
      physicalRack: {
        findUnique: jest.fn().mockResolvedValue({ id: 'pr-1', slotUsed: 7 }),
        update: jest.fn().mockResolvedValue({}),
      },
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [WarehousesService, { provide: PrismaService, useValue: prisma }],
    }).compile();

    service = module.get(WarehousesService);
  });

  it('deletes an empty avalon and frees one slot', async () => {
    prisma.rack.findFirst.mockResolvedValue({
      id: 'r1',
      code: 'ACCA00009',
      quantity: new Decimal(0),
      physicalRackId: 'pr-1',
    });
    await expect(service.deleteAvalon('wh-good', 'r1')).resolves.toMatchObject({
      id: 'r1',
      code: 'ACCA00009',
      physicalRackId: 'pr-1',
    });
    expect(prisma.rack.delete).toHaveBeenCalledWith({ where: { id: 'r1' } });
    expect(prisma.physicalRack.update).toHaveBeenCalledWith({
      where: { id: 'pr-1' },
      data: { slotUsed: 6 },
    });
  });

  it('rejects non-empty avalons (filled or leftover rows)', async () => {
    prisma.rack.findFirst.mockResolvedValue({
      id: 'r1',
      code: 'ACCA00001',
      quantity: new Decimal(5),
      physicalRackId: null,
    });
    await expect(service.deleteAvalon('wh-good', 'r1')).rejects.toThrow('Hanya avalon kosong');

    prisma.rack.findFirst.mockResolvedValue({
      id: 'r2',
      code: 'ACCA00002',
      quantity: new Decimal(0),
      physicalRackId: null,
    });
    prisma.rackStock.findMany.mockResolvedValue([{ quantity: new Decimal(2) }]);
    await expect(service.deleteAvalon('wh-good', 'r2')).rejects.toThrow('Hanya avalon kosong');
    expect(prisma.rack.delete).not.toHaveBeenCalled();
  });

  it('404s unknown avalons and rejects outlets', async () => {
    prisma.rack.findFirst.mockResolvedValue(null);
    await expect(service.deleteAvalon('wh-good', 'nope')).rejects.toThrow(NotFoundException);

    prisma.warehouse.findUnique.mockResolvedValue(outletWh);
    await expect(service.deleteAvalon('wh-out', 'r1')).rejects.toThrow(BadRequestException);
  });
});
