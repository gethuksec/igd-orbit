import { Decimal } from '@prisma/client/runtime/library';
import { ServiceOrdersService } from './service-orders.service';

describe('ServiceOrdersService external spareparts stock bypass', () => {
  const makeContext = () => {
    const tx: any = {
      product: {
        findUnique: jest.fn().mockResolvedValue({ id: 'p-1', name: 'LCD' }),
      },
      productStock: {
        findUnique: jest.fn().mockResolvedValue(null),
        update: jest.fn().mockResolvedValue({}),
      },
      stockMovement: { create: jest.fn().mockResolvedValue({}) },
      stockOpname: {
        findFirst: jest.fn().mockResolvedValue(null),
        findMany: jest.fn().mockResolvedValue([]),
      },
      opnameMovement: { createMany: jest.fn().mockResolvedValue({ count: 0 }) },
      servicePartsUsed: {
        create: jest.fn().mockResolvedValue({}),
        delete: jest.fn().mockResolvedValue({}),
        findMany: jest.fn().mockResolvedValue([]),
      },
      serviceStatusHistory: { create: jest.fn().mockResolvedValue({}) },
      serviceOrder: {
        update: jest.fn((args: any) =>
          Promise.resolve({ id: 'so-1', ...args.data }),
        ),
      },
      warehouse: {
        findUnique: jest.fn().mockResolvedValue(null),
        findFirst: jest.fn().mockResolvedValue(null),
      },
    };

    const prisma: any = {
      serviceOrder: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'so-1',
          status: 'in-progress',
          branchId: 'br-1',
          serviceNumber: 'SVC-1',
          warehouseId: null,
          partsCost: new Decimal(0),
        }),
      },
      servicePartsUsed: { findUnique: jest.fn() },
      warehouse: {
        findUnique: jest.fn().mockResolvedValue(null),
        findFirst: jest.fn().mockResolvedValue(null),
      },
      $transaction: jest.fn((callback: (client: typeof tx) => unknown) =>
        callback(tx),
      ),
    };

    const service = new ServiceOrdersService(prisma, {} as any, {} as any);
    return { prisma, tx, service };
  };

  const setInternalWarehouse = (prisma: any) => {
    const warehouse = {
      id: 'wh-1',
      name: 'Gudang SP',
      isActive: true,
      type: 'GOOD',
      scope: 'OUTLET',
      outletId: 'br-1',
    };
    prisma.warehouse.findUnique.mockResolvedValue(warehouse);
    prisma.warehouse.findFirst.mockResolvedValue(warehouse);
  };

  it('addParts external succeeds with zero stock and never touches stock', async () => {
    const { prisma, tx, service } = makeContext();
    // Even with no configured warehouse and no stock row, external parts work.
    prisma.warehouse.findUnique.mockResolvedValue(null);
    prisma.warehouse.findFirst.mockResolvedValue(null);
    tx.productStock.findUnique.mockResolvedValue(null);

    await service.addParts(
      'so-1',
      {
        parts: [
          {
            productId: 'p-1',
            quantity: 2,
            unitCost: 100,
            unitPrice: 150,
            purchaseType: 'external',
          },
        ],
      } as any,
      'u-1',
    );

    expect(prisma.warehouse.findUnique).not.toHaveBeenCalled();
    expect(prisma.warehouse.findFirst).not.toHaveBeenCalled();
    expect(tx.productStock.findUnique).not.toHaveBeenCalled();
    expect(tx.productStock.update).not.toHaveBeenCalled();
    expect(tx.stockMovement.create).not.toHaveBeenCalled();
    expect(tx.stockOpname.findFirst).not.toHaveBeenCalled();
    expect(tx.opnameMovement.createMany).not.toHaveBeenCalled();

    const partRow = tx.servicePartsUsed.create.mock.calls[0][0].data;
    expect(partRow.purchaseType).toBe('external');
    expect(partRow.warehouseId).toBeNull();
    expect(Number(partRow.quantity)).toBe(2);

    expect(tx.serviceOrder.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'so-1' },
        data: expect.objectContaining({ partsCost: expect.any(Decimal) }),
      }),
    );
    expect(Number(tx.serviceOrder.update.mock.calls[0][0].data.partsCost)).toBe(300);
  });

  it('addParts internal still enforces stock availability and deducts stock', async () => {
    const { prisma, tx, service } = makeContext();
    setInternalWarehouse(prisma);

    // No stock row -> rejected like before.
    tx.productStock.findUnique.mockResolvedValue(null);
    await expect(
      service.addParts(
        'so-1',
        {
          parts: [
            {
              productId: 'p-1',
              quantity: 2,
              unitCost: 100,
              unitPrice: 150,
              purchaseType: 'internal',
            },
          ],
        } as any,
        'u-1',
      ),
    ).rejects.toThrow('has no stock at branch');
    expect(tx.servicePartsUsed.create).not.toHaveBeenCalled();

    // Stock available -> deducts ProductStock and writes stock movement.
    tx.productStock.findUnique.mockResolvedValue({
      quantityAvailable: new Decimal(5),
    });
    await service.addParts(
      'so-1',
      {
        parts: [
          {
            productId: 'p-1',
            quantity: 2,
            unitCost: 100,
            unitPrice: 150,
            purchaseType: 'internal',
          },
        ],
      } as any,
      'u-1',
    );

    const partRow = tx.servicePartsUsed.create.mock.calls[0][0].data;
    expect(partRow.purchaseType).toBe('internal');
    expect(partRow.warehouseId).toBe('wh-1');
    expect(tx.productStock.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: { quantityAvailable: new Decimal(3) },
      }),
    );
    expect(tx.stockMovement.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          movementType: 'OUT',
          warehouseId: 'wh-1',
        }),
      }),
    );
    expect(tx.stockOpname.findFirst).toHaveBeenCalled();
  });

  it('removePart external deletes part and updates partsCost without touching stock', async () => {
    const { prisma, tx, service } = makeContext();
    prisma.warehouse.findUnique.mockResolvedValue(null);
    prisma.warehouse.findFirst.mockResolvedValue(null);
    prisma.serviceOrder.findUnique.mockResolvedValue({
      id: 'so-1',
      status: 'in-progress',
      branchId: 'br-1',
      serviceNumber: 'SVC-1',
      warehouseId: null,
      partsCost: new Decimal(300),
    });
    prisma.servicePartsUsed.findUnique.mockResolvedValue({
      id: 'part-1',
      serviceOrderId: 'so-1',
      productId: 'p-1',
      purchaseType: 'external',
      quantity: new Decimal(2),
      totalPrice: new Decimal(300),
      batchNumber: null,
      serialNumber: null,
      product: { name: 'LCD' },
    });

    await service.removePart('so-1', 'part-1', 'u-1');

    expect(prisma.warehouse.findUnique).not.toHaveBeenCalled();
    expect(prisma.warehouse.findFirst).not.toHaveBeenCalled();
    expect(tx.productStock.findUnique).not.toHaveBeenCalled();
    expect(tx.productStock.update).not.toHaveBeenCalled();
    expect(tx.stockMovement.create).not.toHaveBeenCalled();
    expect(tx.stockOpname.findFirst).not.toHaveBeenCalled();
    expect(tx.servicePartsUsed.delete).toHaveBeenCalledWith({ where: { id: 'part-1' } });
    expect(tx.serviceStatusHistory.create).toHaveBeenCalled();
    expect(tx.serviceOrder.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ partsCost: expect.any(Decimal) }),
      }),
    );
    expect(Number(tx.serviceOrder.update.mock.calls[0][0].data.partsCost)).toBe(0);
  });

  it('removePart internal still restores stock', async () => {
    const { prisma, tx, service } = makeContext();
    setInternalWarehouse(prisma);
    prisma.serviceOrder.findUnique.mockResolvedValue({
      id: 'so-1',
      status: 'in-progress',
      branchId: 'br-1',
      serviceNumber: 'SVC-1',
      warehouseId: 'wh-1',
      partsCost: new Decimal(300),
    });
    prisma.servicePartsUsed.findUnique.mockResolvedValue({
      id: 'part-1',
      serviceOrderId: 'so-1',
      productId: 'p-1',
      purchaseType: 'internal',
      quantity: new Decimal(2),
      warehouseId: 'wh-1',
      totalPrice: new Decimal(300),
      batchNumber: null,
      serialNumber: null,
      product: { name: 'LCD' },
    });
    tx.productStock.findUnique.mockResolvedValue({
      quantityAvailable: new Decimal(5),
    });

    await service.removePart('so-1', 'part-1', 'u-1');

    expect(tx.productStock.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: { quantityAvailable: new Decimal(7) },
      }),
    );
    expect(tx.stockMovement.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          movementType: 'IN',
          warehouseId: 'wh-1',
        }),
      }),
    );
    expect(tx.stockOpname.findFirst).toHaveBeenCalled();
    expect(tx.servicePartsUsed.delete).toHaveBeenCalledWith({ where: { id: 'part-1' } });
  });
});
