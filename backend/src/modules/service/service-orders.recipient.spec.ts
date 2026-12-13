import { ServiceOrdersService } from './service-orders.service';

/**
 * IGDERP-393 — Smart Repair Recipient staff picker (client SR spec).
 * recipientStaffId persists on create and must belong to the outlet with
 * an SR-flagged jabatan; pickedUpBy (customer free-text) is untouched.
 */
describe('ServiceOrdersService.create — Recipient staff (IGDERP-393)', () => {
  const mkPrisma = (userRow: any) => {
    const tx = {
      serviceOrder: {
        create: jest.fn().mockResolvedValue({ id: 'so-1', status: 'pending' }),
      },
      serviceStatusHistory: { create: jest.fn().mockResolvedValue({}) },
      servicePartsUsed: { createMany: jest.fn().mockResolvedValue({ count: 0 }) },
    };
    const prisma = {
      customer: { findUnique: jest.fn() },
      deviceType: { findFirst: jest.fn().mockResolvedValue({ code: 'handphone' }) },
      serviceType: {
        findUnique: jest.fn().mockResolvedValue({ id: 'st-1', slaHours: 24 }),
        findMany: jest.fn().mockResolvedValue([{ id: 'st-1', name: 'Ganti LCD', slaHours: 24, basePrice: 950000 }]),
      },
      product: { findMany: jest.fn().mockResolvedValue([]) },
      warehouse: {
        findUnique: jest
          .fn()
          .mockResolvedValue({ id: 'wh-1', isActive: true, type: 'GOOD', scope: 'OUTLET', outletId: 'br-1' }),
      },
      user: { findFirst: jest.fn().mockResolvedValue(userRow) },
      $transaction: jest.fn((callback: (client: typeof tx) => unknown) => callback(tx)),
    };
    return { tx, prisma };
  };

  const dto = (over: Record<string, any> = {}) => ({
    branchId: 'br-1',
    customerName: 'Budi Santoso',
    customerPhone: '081234567890',
    deviceType: 'handphone',
    deviceUnit: 'Samsung A54',
    deviceCondition: 'Layar retak',
    complaint: 'Layar retak',
    serviceSubType: 'quick',
    assignedTechnicianId: 'tech-1',
    layananIds: ['st-1'],
    finalPrice: 1100000,
    warehouseId: 'wh-1',
    taxPpn: false,
    taxIncPpn: false,
    taxPph22: false,
    taxPph23: false,
    ...over,
  });

  it('persists recipientStaffId when the staffer is SR-eligible', async () => {
    const { tx, prisma } = mkPrisma({
      id: 'u-cs',
      employee: { position: { showOnSrPicker: true } },
      userBranches: [],
    });
    const service = new ServiceOrdersService(prisma as any, {} as any, {} as any);

    await service.create(dto({ recipientStaffId: 'u-cs' }) as any, 'user-1', 'br-1');

    expect(tx.serviceOrder.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ recipientStaffId: 'u-cs' }),
      }),
    );
  });

  it('stores null recipient when no picker value is sent', async () => {
    const { tx, prisma } = mkPrisma(null);
    const service = new ServiceOrdersService(prisma as any, {} as any, {} as any);

    await service.create(dto() as any, 'user-1', 'br-1');

    expect(tx.serviceOrder.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ recipientStaffId: null }),
      }),
    );
    expect(prisma.user.findFirst).not.toHaveBeenCalled();
  });

  it('rejects a recipient outside the outlet or without SR flag', async () => {
    const { prisma } = mkPrisma({
      id: 'u-x',
      employee: { position: { showOnSrPicker: false } },
      userBranches: [],
    });
    const service = new ServiceOrdersService(prisma as any, {} as any, {} as any);

    await expect(service.create(dto({ recipientStaffId: 'u-x' }) as any, 'user-1', 'br-1')).rejects.toThrow(
      'Recipient tidak valid untuk outlet ini',
    );
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('rejects an unknown recipient user', async () => {
    const { prisma } = mkPrisma(null);
    const service = new ServiceOrdersService(prisma as any, {} as any, {} as any);

    await expect(service.create(dto({ recipientStaffId: 'u-ghost' }) as any, 'user-1', 'br-1')).rejects.toThrow(
      'Recipient tidak valid untuk outlet ini',
    );
  });

  it('accepts a recipient via the no-employee role fallback', async () => {
    const { tx, prisma } = mkPrisma({
      id: 'u-legacy',
      employee: null,
      userBranches: [{ role: { showOnPos: true } }],
    });
    const service = new ServiceOrdersService(prisma as any, {} as any, {} as any);

    await service.create(dto({ recipientStaffId: 'u-legacy' }) as any, 'user-1', 'br-1');

    expect(tx.serviceOrder.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ recipientStaffId: 'u-legacy' }),
      }),
    );
  });
});
