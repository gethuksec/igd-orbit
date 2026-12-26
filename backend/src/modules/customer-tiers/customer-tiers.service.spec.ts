/**
 * dev2-389 — true soft delete pilot contract for customer tiers.
 * delete() sets deletedAt + isActive=false (no hard delete); every read
 * hides soft-deleted rows; codes are reusable after delete.
 */
import { CustomerTiersService } from './customer-tiers.service';

function mockPrisma(tierRow: any = null) {
  return {
    customerTier: {
      findMany: jest.fn().mockResolvedValue([]),
      findFirst: jest.fn().mockResolvedValue(tierRow),
      findUnique: jest.fn(),
      create: jest.fn(),
      update: jest.fn().mockResolvedValue({}),
      delete: jest.fn(),
      count: jest.fn().mockResolvedValue(0),
    },
    productTierPrice: {
      deleteMany: jest.fn().mockResolvedValue({ count: 0 }),
    },
  } as any;
}

describe('CustomerTiersService true soft delete (dev2-389)', () => {
  it('delete() updates deletedAt+isActive instead of hard-deleting', async () => {
    const prisma = mockPrisma({
      id: 't1',
      code: 'TIER-X',
      deletedAt: null,
      _count: { customers: 0 },
    });
    const svc = new CustomerTiersService(prisma);
    await svc.delete('t1');
    expect(prisma.customerTier.delete).not.toHaveBeenCalled();
    expect(prisma.customerTier.update).toHaveBeenCalledWith({
      where: { id: 't1' },
      data: expect.objectContaining({ isActive: false }),
    });
    const data = prisma.customerTier.update.mock.calls[0][0].data;
    expect(data.deletedAt).toBeInstanceOf(Date);
  });

  it('delete() is blocked by live customers only', async () => {
    const prisma = mockPrisma({
      id: 't2',
      _count: { customers: 2 },
    });
    const svc = new CustomerTiersService(prisma);
    await expect(svc.delete('t2')).rejects.toThrow();
    expect(prisma.customerTier.update).not.toHaveBeenCalled();
    // guard counts live customers, not soft-deleted ones
    expect(prisma.customerTier.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ deletedAt: null }) }),
    );
  });

  it('delete() on an already-deleted tier behaves as not found', async () => {
    const prisma = mockPrisma(null);
    const svc = new CustomerTiersService(prisma);
    await expect(svc.delete('gone')).rejects.toThrow('Customer tier not found');
  });

  it('create() allows reusing a soft-deleted code', async () => {
    const prisma = mockPrisma(null);
    prisma.customerTier.create.mockResolvedValue({ id: 'new', code: 'TIER-GOLD' });
    const svc = new CustomerTiersService(prisma);
    await svc.create({
      code: 'TIER-GOLD',
      name: 'Gold',
      level: 1,
      creditLimit: 1000000,
    } as any);
    expect(prisma.customerTier.findFirst).toHaveBeenCalledWith({
      where: { code: 'TIER-GOLD', deletedAt: null },
    });
    expect(prisma.customerTier.create).toHaveBeenCalled();
  });

  it('delete() prunes pivot price rows for the tier', async () => {
    const prisma = mockPrisma({
      id: 't1',
      code: 'TIER-X',
      deletedAt: null,
      _count: { customers: 0 },
    });
    const svc = new CustomerTiersService(prisma);
    await svc.delete('t1');
    expect(prisma.productTierPrice.deleteMany).toHaveBeenCalledWith({ where: { tierId: 't1' } });
  });

  it('findAll/findById never return soft-deleted tiers', async () => {
    const prisma = mockPrisma(null);
    const svc = new CustomerTiersService(prisma);
    await svc.findAll();
    expect(prisma.customerTier.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ deletedAt: null }) }),
    );
    await expect(svc.findById('del')).rejects.toThrow('Customer tier not found');
  });
});

describe('CustomerTiersService minPurchaseAmount persistence', () => {
  it('create() persists a numeric minPurchaseAmount', async () => {
    const prisma = mockPrisma(null);
    prisma.customerTier.create.mockResolvedValue({ id: 'new' });
    const svc = new CustomerTiersService(prisma);
    await svc.create({
      code: 'TIER-SILVER',
      name: 'Silver',
      minPurchaseAmount: 250000,
    } as any);
    const data = prisma.customerTier.create.mock.calls[0][0].data;
    expect(data.minPurchaseAmount).toBe(250000);
  });

  it('create() persists minPurchaseAmount of 0 rather than converting to null', async () => {
    const prisma = mockPrisma(null);
    prisma.customerTier.create.mockResolvedValue({ id: 'new' });
    const svc = new CustomerTiersService(prisma);
    await svc.create({
      code: 'TIER-ZERO',
      name: 'Zero',
      minPurchaseAmount: 0,
    } as any);
    const data = prisma.customerTier.create.mock.calls[0][0].data;
    expect(data.minPurchaseAmount).toBe(0);
  });

  it('create() persists null minPurchaseAmount as null', async () => {
    const prisma = mockPrisma(null);
    prisma.customerTier.create.mockResolvedValue({ id: 'new' });
    const svc = new CustomerTiersService(prisma);
    await svc.create({
      code: 'TIER-NULL',
      name: 'Null',
      minPurchaseAmount: null,
    } as any);
    const data = prisma.customerTier.create.mock.calls[0][0].data;
    expect(data.minPurchaseAmount).toBeNull();
  });

  it('create() persists undefined minPurchaseAmount as null', async () => {
    const prisma = mockPrisma(null);
    prisma.customerTier.create.mockResolvedValue({ id: 'new' });
    const svc = new CustomerTiersService(prisma);
    await svc.create({
      code: 'TIER-UNDEF',
      name: 'Undef',
    } as any);
    const data = prisma.customerTier.create.mock.calls[0][0].data;
    expect(data.minPurchaseAmount).toBeNull();
  });

  it('update() persists a numeric minPurchaseAmount', async () => {
    const prisma = mockPrisma({ id: 't1', code: 'TIER-X', isActive: true });
    const svc = new CustomerTiersService(prisma);
    await svc.update('t1', { minPurchaseAmount: 500000 } as any);
    const data = prisma.customerTier.update.mock.calls[0][0].data;
    expect(data.minPurchaseAmount).toBe(500000);
  });

  it('update() persists minPurchaseAmount of 0 rather than converting to null', async () => {
    const prisma = mockPrisma({ id: 't1', code: 'TIER-X', isActive: true });
    const svc = new CustomerTiersService(prisma);
    await svc.update('t1', { minPurchaseAmount: 0 } as any);
    const data = prisma.customerTier.update.mock.calls[0][0].data;
    expect(data.minPurchaseAmount).toBe(0);
  });

  it('update() clears minPurchaseAmount when set to null', async () => {
    const prisma = mockPrisma({ id: 't1', code: 'TIER-X', isActive: true });
    const svc = new CustomerTiersService(prisma);
    await svc.update('t1', { minPurchaseAmount: null } as any);
    const data = prisma.customerTier.update.mock.calls[0][0].data;
    expect(data.minPurchaseAmount).toBeNull();
  });

  it('update() leaves minPurchaseAmount untouched when undefined', async () => {
    const prisma = mockPrisma({ id: 't1', code: 'TIER-X', isActive: true });
    const svc = new CustomerTiersService(prisma);
    await svc.update('t1', { name: 'Renamed' } as any);
    const data = prisma.customerTier.update.mock.calls[0][0].data;
    expect(data).not.toHaveProperty('minPurchaseAmount');
  });
});
