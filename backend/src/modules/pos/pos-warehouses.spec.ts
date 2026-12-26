import { Test, TestingModule } from '@nestjs/testing';
import { PrismaService } from '../../shared/services/prisma.service';
import { PosService } from './pos.service';

describe('PosService.listWarehouses (outlet BAD hidden)', () => {
  let service: PosService;
  let prisma: {
    warehouse: { findMany: jest.Mock };
    stockOpname: { findMany: jest.Mock };
  };

  beforeEach(async () => {
    prisma = {
      warehouse: { findMany: jest.fn().mockResolvedValue([]) },
      stockOpname: { findMany: jest.fn().mockResolvedValue([]) },
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [PosService, { provide: PrismaService, useValue: prisma }],
    }).compile();

    service = module.get<PosService>(PosService);
  });

  const salesOrSystemOutlet = [
    { outletId: null },
    { outlet: { is: { type: 'SALES', isActive: true } } },
  ];

  it('lists only active GOOD warehouses for the outlet', async () => {
    await service.listWarehouses('br-1');

    expect(prisma.warehouse.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { isActive: true, type: 'GOOD', outletId: 'br-1', OR: salesOrSystemOutlet },
      }),
    );
  });

  it('excludes NON_SALES outlet warehouses while keeping system warehouses', async () => {
    await service.listWarehouses();

    expect(prisma.warehouse.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          isActive: true,
          type: 'GOOD',
          OR: [
            { outletId: null },
            { outlet: { is: { type: 'SALES', isActive: true } } },
          ],
        },
      }),
    );
  });

  it('keeps the GOOD filter without an outlet scope', async () => {
    await service.listWarehouses();

    expect(prisma.warehouse.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ isActive: true, type: 'GOOD' }),
      }),
    );
  });

  it('IGDERP-393: usage=pos adds the showOnPos toggle', async () => {
    await service.listWarehouses('br-1', 'pos');

    expect(prisma.warehouse.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          isActive: true,
          type: 'GOOD',
          showOnPos: true,
          outletId: 'br-1',
          OR: salesOrSystemOutlet,
        },
      }),
    );
  });

  it('IGDERP-393: usage=sr adds the showOnSr toggle', async () => {
    await service.listWarehouses('br-1', 'sr');

    expect(prisma.warehouse.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          isActive: true,
          type: 'GOOD',
          showOnSr: true,
          outletId: 'br-1',
          OR: salesOrSystemOutlet,
        },
      }),
    );
  });
});
