import { Test, TestingModule } from '@nestjs/testing';
import { ConflictException, BadRequestException, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../shared/services/prisma.service';
import { WarehousesService } from './warehouses.service';

type CountModel = {
  count: jest.Mock;
  findMany?: jest.Mock;
};

const warehouseRow = (overrides: any = {}) => ({
  id: 'wh-1',
  name: 'Gudang Pusat',
  code: 'WH-001',
  type: 'GOOD',
  scope: 'OUTLET',
  outletId: 'br-1',
  isActive: true,
  ...overrides,
});

describe('WarehousesService warehouse identity invariants', () => {
  let service: WarehousesService;
  let prisma: {
    warehouse: {
      findUnique: jest.Mock;
      findFirst: jest.Mock;
      findMany: jest.Mock;
      create: jest.Mock;
      update: jest.Mock;
      count: jest.Mock;
    };
    branch: { findFirst: jest.Mock };
    productStock: CountModel;
    stockMovement: CountModel;
    stockTransfer: CountModel;
    stockOpname: CountModel;
    stockIn: CountModel;
    stockOut: CountModel;
    salesTransaction: CountModel;
    serviceOrder: CountModel;
  };

  beforeEach(async () => {
    prisma = {
      warehouse: {
        findUnique: jest.fn(),
        findFirst: jest.fn(),
        findMany: jest.fn(),
        create: jest.fn(),
        update: jest.fn(),
        count: jest.fn(),
      },
      branch: { findFirst: jest.fn().mockResolvedValue({ id: 'br-1', isActive: true, deletedAt: null }) },
      productStock: { count: jest.fn().mockResolvedValue(0) },
      stockMovement: { count: jest.fn().mockResolvedValue(0) },
      stockTransfer: { count: jest.fn().mockResolvedValue(0) },
      stockOpname: { count: jest.fn().mockResolvedValue(0), findMany: jest.fn().mockResolvedValue([]) },
      stockIn: { count: jest.fn().mockResolvedValue(0) },
      stockOut: { count: jest.fn().mockResolvedValue(0) },
      salesTransaction: { count: jest.fn().mockResolvedValue(0) },
      serviceOrder: { count: jest.fn().mockResolvedValue(0) },
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        WarehousesService,
        {
          provide: PrismaService,
          useValue: prisma,
        },
      ],
    }).compile();

    service = module.get<WarehousesService>(WarehousesService);
  });

  it('rejects creating a second active system BAD warehouse', async () => {
    prisma.warehouse.findFirst.mockResolvedValue({
      id: 'central-bad-existing',
      type: 'BAD',
      scope: 'SYSTEM',
      outletId: null,
      isActive: true,
    });

    await expect(
      service.create({
        name: 'Another Bad Stock',
        type: 'BAD',
        scope: 'SYSTEM',
        outletId: null,
      } as any),
    ).rejects.toThrow(ConflictException);

    expect(prisma.warehouse.create).not.toHaveBeenCalled();
  });

  it('allows creating a system GOOD warehouse (central-good, IGDERP-159)', async () => {
    prisma.warehouse.findFirst.mockResolvedValue(null);
    prisma.warehouse.create.mockResolvedValue({
      id: 'central-good',
      type: 'GOOD',
      scope: 'SYSTEM',
      outletId: null,
      isActive: true,
    });

    await service.create({
      name: 'Central Good Stock',
      code: 'CENTRAL-GOOD',
      type: 'GOOD',
      scope: 'SYSTEM',
      outletId: null,
    } as any);

    expect(prisma.warehouse.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          code: 'CENTRAL-GOOD',
          type: 'GOOD',
          scope: 'SYSTEM',
          outletId: null,
        }),
      }),
    );
  });

  it('allows creating an outlet BAD warehouse (outlet bad stock)', async () => {
    prisma.branch.findFirst.mockResolvedValue({ id: 'br-1' });
    prisma.warehouse.findFirst.mockResolvedValue(null);
    prisma.warehouse.create.mockImplementation(async ({ data }: any) => ({ id: 'wh-bad-1', ...data }));

    await service.create({
      name: 'Gudang Bad Stock Outlet',
      code: 'WH-BAD-01',
      type: 'BAD',
      scope: 'OUTLET',
      outletId: 'br-1',
    } as any);

    expect(prisma.warehouse.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          code: 'WH-BAD-01',
          type: 'BAD',
          scope: 'OUTLET',
          outletId: 'br-1',
        }),
      }),
    );
  });

  it('rejects creating a second outlet BAD warehouse for the same outlet', async () => {
    prisma.branch.findFirst.mockResolvedValue({ id: 'br-1' });
    prisma.warehouse.findFirst.mockResolvedValue({ id: 'wh-bad-existing' });

    await expect(
      service.create({
        name: 'Another Bad Stock',
        code: 'WH-BAD-02',
        type: 'BAD',
        scope: 'OUTLET',
        outletId: 'br-1',
      } as any),
    ).rejects.toThrow('This outlet already has an active Bad Stock warehouse');

    expect(prisma.warehouse.create).not.toHaveBeenCalled();
  });

  it('rejects creating an outlet warehouse for a NON_SALES branch', async () => {
    prisma.branch.findFirst.mockResolvedValue({
      id: 'br-1',
      isActive: true,
      type: 'NON_SALES',
    });

    await expect(
      service.create({
        name: 'Gudang Outlet Non Sales',
        code: 'WH-NS-01',
        type: 'GOOD',
        scope: 'OUTLET',
        outletId: 'br-1',
      } as any),
    ).rejects.toThrow(
      'Gudang outlet hanya dapat dibuat untuk cabang penjualan (sales) yang aktif',
    );

    expect(prisma.warehouse.create).not.toHaveBeenCalled();
  });

  it('rejects updating an outlet warehouse whose branch is NON_SALES', async () => {
    prisma.warehouse.findFirst.mockResolvedValue(warehouseRow({ type: 'GOOD' }));
    prisma.branch.findFirst.mockResolvedValue({
      id: 'br-1',
      isActive: true,
      type: 'NON_SALES',
    });

    await expect(
      service.update('wh-1', { city: 'Jember' } as any),
    ).rejects.toThrow(
      'Gudang outlet hanya dapat dibuat untuk cabang penjualan (sales) yang aktif',
    );

    expect(prisma.warehouse.update).not.toHaveBeenCalled();
  });

  it('rejects switching an outlet warehouse to BAD when the outlet already has one', async () => {
    prisma.warehouse.findFirst
      .mockResolvedValueOnce(warehouseRow({ type: 'GOOD' }))
      .mockResolvedValueOnce({ id: 'wh-bad-existing' });

    await expect(
      service.update('wh-1', { type: 'BAD' } as any),
    ).rejects.toThrow('This outlet already has an active Bad Stock warehouse');

    expect(prisma.warehouse.update).not.toHaveBeenCalled();
  });

  it('rejects creating a second active system GOOD warehouse', async () => {
    prisma.warehouse.findFirst.mockImplementation(async ({ where }: any) =>
      where?.isMarketplace === true
        ? null
        : {
            id: 'central-good-existing',
            type: 'GOOD',
            scope: 'SYSTEM',
            outletId: null,
            isActive: true,
          },
    );

    await expect(
      service.create({
        name: 'Another Central Good',
        type: 'GOOD',
        scope: 'SYSTEM',
        outletId: null,
      } as any),
    ).rejects.toThrow(ConflictException);

    expect(prisma.warehouse.create).not.toHaveBeenCalled();
  });

  it('allows creating a marketplace warehouse beside central-good (IGDERP-340)', async () => {
    prisma.warehouse.findFirst.mockImplementation(async ({ where }: any) =>
      where?.type && where?.scope
        ? {
            id: 'central-good-existing',
            type: 'GOOD',
            scope: 'SYSTEM',
            outletId: null,
            isActive: true,
          }
        : null,
    );
    prisma.warehouse.create.mockImplementation(async ({ data }: any) => ({ id: 'wh-mp', ...data }));

    const created = await service.create({
      name: 'Central Marketplace Stock',
      code: 'CENTRAL-MP',
      type: 'GOOD',
      scope: 'SYSTEM',
      outletId: null,
      isMarketplace: true,
    } as any);

    expect((created as any).isMarketplace).toBe(true);
    expect(prisma.warehouse.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ code: 'CENTRAL-MP', isMarketplace: true }) }),
    );
  });

  it('allows flagging CENTRAL-MP as marketplace despite central-good (IGDERP-340)', async () => {
    prisma.warehouse.findFirst
      .mockResolvedValueOnce({
        id: 'wh-mp',
        name: 'Central Marketplace Stock',
        code: 'CENTRAL-MP',
        type: 'GOOD',
        scope: 'SYSTEM',
        outletId: null,
        isActive: true,
        isMarketplace: false,
      })
      .mockResolvedValueOnce(null);
    prisma.warehouse.update.mockImplementation(async ({ data }: any) => ({ id: 'wh-mp', ...data }));

    await service.update('wh-mp', { isMarketplace: true } as any);

    expect(prisma.warehouse.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ isMarketplace: true }) }),
    );
  });

  it('rejects deactivating the active Central Good Stock warehouse', async () => {
    prisma.warehouse.findFirst.mockResolvedValue({
      id: 'central-good',
      type: 'GOOD',
      scope: 'SYSTEM',
      outletId: null,
      isActive: true,
      name: 'Central Good Stock',
      code: 'CENTRAL-GOOD',
    });

    await expect(
      service.update('central-good', { isActive: false } as any),
    ).rejects.toThrow(BadRequestException);

    expect(prisma.warehouse.update).not.toHaveBeenCalled();
  });

  it('rejects deactivating the active Central Bad Stock warehouse', async () => {
    prisma.warehouse.findFirst.mockResolvedValue({
      id: 'central-bad',
      type: 'BAD',
      scope: 'SYSTEM',
      outletId: null,
      isActive: true,
      name: 'Central Bad Stock',
      code: 'BAD-SYSTEM',
    });

    await expect(
      service.update('central-bad', { isActive: false } as any),
    ).rejects.toThrow(BadRequestException);

    expect(prisma.warehouse.update).not.toHaveBeenCalled();
  });

  it('excludes system warehouses from normal active selectors and scopes outlets to active SALES branches', async () => {
    prisma.warehouse.findMany.mockResolvedValue([]);

    await service.findActive();

    expect(prisma.warehouse.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          isActive: true,
          deletedAt: null,
          scope: 'OUTLET',
          OR: [
            { outletId: null },
            { outlet: { is: { type: 'SALES', isActive: true, deletedAt: null } } },
          ],
        },
      }),
    );
  });

  it('retains branchless system warehouses while excluding NON_SALES outlet warehouses in findAll', async () => {
    prisma.warehouse.findMany.mockResolvedValue([]);
    prisma.warehouse.count.mockResolvedValue(0);

    await service.findAll({ page: 1, limit: 20, search: 'gudang' } as any);

    expect(prisma.warehouse.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          deletedAt: null,
          OR: [
            { outletId: null },
            { outlet: { is: { type: 'SALES', isActive: true, deletedAt: null } } },
          ],
          AND: expect.anything(),
        }),
      }),
    );
  });

  it('keeps inactive filter scoped to deletedAt null', async () => {
    prisma.warehouse.findMany.mockResolvedValue([]);
    prisma.warehouse.count.mockResolvedValue(0);

    await service.findAll({ page: 1, limit: 20, status: 'inactive' } as any);

    expect(prisma.warehouse.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ deletedAt: null, isActive: false }),
      }),
    );
  });

  it('keeps the SALES-outlet guard when an outletId is explicitly requested', async () => {
    prisma.warehouse.findMany.mockResolvedValue([]);
    prisma.warehouse.count.mockResolvedValue(0);

    await service.findAll({ page: 1, limit: 20, outletId: 'br-1' } as any);
    expect(prisma.warehouse.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          deletedAt: null,
          outletId: 'br-1',
          OR: [
            { outletId: null },
            { outlet: { is: { type: 'SALES', isActive: true, deletedAt: null } } },
          ],
        }),
      }),
    );

    await service.findActive('br-1');
    expect(prisma.warehouse.findMany).toHaveBeenLastCalledWith(
      expect.objectContaining({
        where: {
          isActive: true,
          deletedAt: null,
          outletId: 'br-1',
          scope: 'OUTLET',
          OR: [
            { outletId: null },
            { outlet: { is: { type: 'SALES', isActive: true, deletedAt: null } } },
          ],
        },
      }),
    );
  });

  it('flags warehouses locked by an unresolved FREEZE session', async () => {
    prisma.warehouse.findMany.mockResolvedValue([warehouseRow({ id: 'wh-1' }), warehouseRow({ id: 'wh-2' })]);
    prisma.stockOpname.findMany!.mockResolvedValue([
      { warehouseId: 'wh-1', opnameNumber: 'OP-1', code: null },
    ]);

    const rows = await service.findActive(undefined, true);

    expect(prisma.stockOpname.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ opnameType: 'FREEZE' }),
      }),
    );
    expect(rows.find((r: any) => r.id === 'wh-1')).toMatchObject({
      hasActiveOpname: true,
      activeOpnameNumber: 'OP-1',
    });
    expect(rows.find((r: any) => r.id === 'wh-2')).toMatchObject({ hasActiveOpname: false });
  });
});

describe('WarehousesService D8 delete/deactivate guard', () => {
  let service: WarehousesService;
  let prisma: any;

  const seedCleanCounts = () => {
    prisma.productStock.count.mockResolvedValue(0);
    prisma.stockMovement.count.mockResolvedValue(0);
    prisma.stockTransfer.count.mockResolvedValue(0);
    prisma.stockOpname.count.mockResolvedValue(0);
    prisma.stockIn.count.mockResolvedValue(0);
    prisma.stockOut.count.mockResolvedValue(0);
    prisma.salesTransaction.count.mockResolvedValue(0);
    prisma.serviceOrder.count.mockResolvedValue(0);
  };

  beforeEach(async () => {
    prisma = {
      warehouse: {
        findUnique: jest.fn(),
        findFirst: jest.fn().mockResolvedValue(warehouseRow()),
        findMany: jest.fn().mockResolvedValue([]),
        create: jest.fn(),
        update: jest.fn().mockResolvedValue(warehouseRow()),
        count: jest.fn(),
      },
      branch: { findFirst: jest.fn().mockResolvedValue({ id: 'br-1', isActive: true, deletedAt: null }) },
      productStock: { count: jest.fn() },
      stockMovement: { count: jest.fn() },
      stockTransfer: { count: jest.fn() },
      stockOpname: { count: jest.fn() },
      stockIn: { count: jest.fn() },
      stockOut: { count: jest.fn() },
      salesTransaction: { count: jest.fn() },
      serviceOrder: { count: jest.fn() },
    };
    seedCleanCounts();

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        WarehousesService,
        { provide: PrismaService, useValue: prisma },
      ],
    }).compile();

    service = module.get<WarehousesService>(WarehousesService);
  });

  it('blocks delete when the warehouse has product stock, naming the reference', async () => {
    prisma.productStock.count.mockResolvedValue(55);

    await expect(service.delete('wh-1')).rejects.toThrow(BadRequestException);
    await expect(service.delete('wh-1')).rejects.toThrow('55 stok produk');
    expect(prisma.warehouse.update).not.toHaveBeenCalled();
  });

  it('blocks delete when the warehouse has stock movements, naming the reference', async () => {
    prisma.stockMovement.count.mockResolvedValue(3);

    await expect(service.delete('wh-1')).rejects.toThrow('3 pergerakan stok');
    expect(prisma.warehouse.update).not.toHaveBeenCalled();
  });

  it('blocks delete when referenced by stock transfers, opname, stock in/out, sales or service orders', async () => {
    prisma.stockTransfer.count.mockResolvedValueOnce(1); // from
    prisma.stockTransfer.count.mockResolvedValueOnce(0); // to
    prisma.stockOpname.count.mockResolvedValue(1);

    await expect(service.delete('wh-1')).rejects.toThrow('stock opname');
    expect(prisma.warehouse.update).not.toHaveBeenCalled();

    seedCleanCounts();
    prisma.salesTransaction.count.mockResolvedValue(2);
    await expect(service.delete('wh-1')).rejects.toThrow('2 transaksi penjualan');
  });

  it('soft-deletes an unencumbered outlet BAD warehouse (central-only guard)', async () => {
    prisma.warehouse.findFirst.mockResolvedValue(
      warehouseRow({ type: 'BAD', scope: 'OUTLET', outletId: 'br-1' }),
    );

    await service.delete('wh-1');

    expect(prisma.warehouse.update).toHaveBeenCalledWith({
      where: { id: 'wh-1' },
      data: { isActive: false, deletedAt: expect.any(Date) },
    });
  });

  it('soft-deletes an unencumbered warehouse (all counts zero)', async () => {
    await service.delete('wh-1');

    expect(prisma.warehouse.findFirst).toHaveBeenCalledWith({
      where: { id: 'wh-1', deletedAt: null },
    });
    expect(prisma.warehouse.update).toHaveBeenCalledWith({
      where: { id: 'wh-1' },
      data: { isActive: false, deletedAt: expect.any(Date) },
    });
  });

  it('throws 404 on soft-deleted rows for findById, update and delete', async () => {
    prisma.warehouse.findFirst.mockResolvedValue(null);

    await expect(service.findById('deleted')).rejects.toBeInstanceOf(NotFoundException);
    await expect(service.update('deleted', { city: 'Jember' } as any)).rejects.toBeInstanceOf(
      NotFoundException,
    );
    await expect(service.delete('deleted')).rejects.toBeInstanceOf(NotFoundException);
    expect(prisma.warehouse.update).not.toHaveBeenCalled();
  });

  it('blocks deactivation via update when the warehouse has stock', async () => {
    prisma.productStock.count.mockResolvedValue(7);

    await expect(
      service.update('wh-1', { isActive: false } as any),
    ).rejects.toThrow(BadRequestException);
    await expect(
      service.update('wh-1', { isActive: false } as any),
    ).rejects.toThrow('7 stok produk');
    expect(prisma.warehouse.update).not.toHaveBeenCalled();
  });

  it('allows deactivation via update when the warehouse is unencumbered', async () => {
    await service.update('wh-1', { isActive: false } as any);

    expect(prisma.warehouse.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'wh-1' },
        data: expect.objectContaining({ isActive: false }),
      }),
    );
  });

  it('allows non-deactivation edits even when the warehouse has stock', async () => {
    prisma.productStock.count.mockResolvedValue(55);

    await service.update('wh-1', { city: 'Jember' } as any);

    expect(prisma.warehouse.update).toHaveBeenCalled();
  });

  it('does not re-check references when deactivating an already-inactive warehouse', async () => {
    prisma.warehouse.findFirst.mockResolvedValue(warehouseRow({ isActive: false }));

    await service.update('wh-1', { isActive: false } as any);

    expect(prisma.productStock.count).not.toHaveBeenCalled();
    expect(prisma.warehouse.update).toHaveBeenCalled();
  });
});
