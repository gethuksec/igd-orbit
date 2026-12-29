import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { ServiceOrdersService } from './service-orders.service';
import { ServiceOrdersController } from './service-orders.controller';
import { encryptPassword, decryptPassword } from './utils/password-encryption.util';
import { SalesTransactionsService } from '../sales/sales-transactions.service';

const TEST_SECRET = 'test-secret-0123456789abcdef-test';

describe('ServiceOrdersService lock credential lifecycle (IGDERP-185)', () => {
  let service: ServiceOrdersService;
  let prisma: any;

  const tx = {
    serviceOrder: { update: jest.fn() },
    serviceStatusHistory: { create: jest.fn() },
  };

  const salesMock = {
    findByServiceOrderId: jest.fn(() => Promise.resolve(null)),
    createNoServiceFromParts: jest.fn((a: any) => Promise.resolve({ id: 'tx-1', ...a })),
    markPaidForServiceOrder: jest.fn(() => Promise.resolve(null)),
  } as unknown as SalesTransactionsService;

  beforeEach(() => {
    process.env.DEVICE_PASSWORD_SECRET = TEST_SECRET;
    prisma = {
      serviceOrder: { findUnique: jest.fn(), update: jest.fn() },
      serviceStatusHistory: { create: jest.fn() },
      serviceType: { findUnique: jest.fn() },
      $transaction: jest.fn((fn: any) => fn(tx)),
    };
    service = new ServiceOrdersService(prisma, undefined, salesMock);
    jest.clearAllMocks();
  });

  afterEach(() => {
    delete process.env.DEVICE_PASSWORD_SECRET;
  });

  it('wipes devicePassword + deviceLockType on done', async () => {
    prisma.serviceOrder.findUnique.mockResolvedValue({
      id: 'so-1', status: 'ready', branchId: 'br-1', partsUsed: [],
    });
    tx.serviceOrder.update.mockImplementation((args: any) =>
      Promise.resolve({ id: 'so-1', ...args.data }),
    );
    tx.serviceStatusHistory.create.mockResolvedValue({ id: 'h-1' });

    await service.updateStatus('so-1', { status: 'done', pickedUpBy: 'Siti' } as any, 'u-1');

    expect(tx.serviceOrder.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ devicePassword: null, deviceLockType: 'none' }),
      }),
    );
  });

  it('revealLock decrypts + writes an audit line', async () => {
    const enc = encryptPassword('pattern:0-3-4-5-8');
    prisma.serviceOrder.findUnique.mockResolvedValue({
      id: 'so-1', status: 'in-progress', deviceLockType: 'pattern', devicePassword: enc,
    });
    prisma.serviceStatusHistory.create.mockResolvedValue({ id: 'h-1' });

    const out = await service.revealLock('so-1', 'tc-1');

    expect(out).toEqual({ lockType: 'pattern', value: 'pattern:0-3-4-5-8' });
    expect(prisma.serviceStatusHistory.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ serviceOrderId: 'so-1', notes: 'Kunci layar dilihat', changedBy: 'tc-1' }),
      }),
    );
  });

  it('revealLock returns none without touching history when no credential', async () => {
    prisma.serviceOrder.findUnique.mockResolvedValue({
      id: 'so-1', status: 'ready', deviceLockType: 'none', devicePassword: null,
    });

    const out = await service.revealLock('so-1', 'tc-1');

    expect(out).toEqual({ lockType: 'none', value: null });
    expect(prisma.serviceStatusHistory.create).not.toHaveBeenCalled();
  });

  it('update preserves unchanged credential when devicePassword is omitted (restricted save)', async () => {
    prisma.serviceOrder.findUnique.mockResolvedValue({
      id: 'so-1', status: 'pending', deviceLockType: 'pin', devicePassword: encryptPassword('1234'),
    });
    prisma.serviceOrder.update.mockResolvedValue({ id: 'so-1' });
    const received = '2026-12-01T10:00:00.000Z';

    await service.update('so-1', { deviceLockType: 'pin', receivedDate: received } as any, 'u-1');

    const data = prisma.serviceOrder.update.mock.calls[0][0].data;
    expect(data.devicePassword).toBeUndefined();
    expect(data.deviceLockType).toBe('pin');
    expect(data.receivedDate).toEqual(new Date(received));
  });

  it('update clears credential when lock type is reset to none', async () => {
    prisma.serviceOrder.findUnique.mockResolvedValue({
      id: 'so-1', status: 'pending', deviceLockType: 'pin', devicePassword: encryptPassword('1234'),
    });
    prisma.serviceOrder.update.mockResolvedValue({ id: 'so-1' });

    await service.update('so-1', { deviceLockType: 'none' } as any, 'u-1');

    const data = prisma.serviceOrder.update.mock.calls[0][0].data;
    expect(data.devicePassword).toBeNull();
    expect(data.deviceLockType).toBe('none');
  });

  it('update encrypts a replacement credential when provided', async () => {
    prisma.serviceOrder.findUnique.mockResolvedValue({
      id: 'so-1', status: 'pending', deviceLockType: 'pin', devicePassword: encryptPassword('1234'),
    });
    prisma.serviceOrder.update.mockResolvedValue({ id: 'so-1' });

    await service.update('so-1', { deviceLockType: 'pin', devicePassword: '5678' } as any, 'u-1');

    const data = prisma.serviceOrder.update.mock.calls[0][0].data;
    expect(data.devicePassword).not.toBe('5678');
    expect(decryptPassword(data.devicePassword)).toBe('5678');
    expect(data.deviceLockType).toBe('pin');
  });

  it('update rejects an empty devicePassword for a non-none lock type', async () => {
    prisma.serviceOrder.findUnique.mockResolvedValue({
      id: 'so-1', status: 'pending', deviceLockType: 'pin', devicePassword: encryptPassword('1234'),
    });

    await expect(
      service.update('so-1', { deviceLockType: 'pin', devicePassword: '' } as any, 'u-1'),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.serviceOrder.update).not.toHaveBeenCalled();
  });
});

describe('ServiceOrdersController lock credential access', () => {
  let service: any;
  let controller: ServiceOrdersController;
  const makeReq = (user: any) => ({ user }) as any;
  const scope = {
    id: 'so-1',
    branchId: 'br-1',
    technicianId: 'tech-1',
    createdById: 'cs-1',
  };

  beforeEach(() => {
    service = {
      getOrderAccessScope: jest.fn().mockResolvedValue(scope),
      findById: jest.fn().mockResolvedValue({ id: 'so-1' }),
      revealLock: jest.fn().mockResolvedValue({ lockType: 'pattern', value: 'pattern:0-3-4-5-8' }),
    };
    controller = new ServiceOrdersController(service as any);
  });

  it('OWNER can include password in detail and reveal lock across branches', async () => {
    const owner = { id: 'owner-1', roles: ['OWNER'], branchIds: [], permissions: [] };
    await controller.findById('so-1', makeReq(owner));
    expect(service.findById).toHaveBeenCalledWith('so-1', true);

    await controller.revealLock('so-1', makeReq(owner));
    expect(service.revealLock).toHaveBeenCalledWith('so-1', 'owner-1');
  });

  it('action.service.edit user can include password and reveal lock in branch', async () => {
    const editor = {
      id: 'editor-1',
      roles: ['CS'],
      branchIds: ['br-1'],
      permissions: ['action.service.edit'],
    };
    await controller.findById('so-1', makeReq(editor));
    expect(service.findById).toHaveBeenCalledWith('so-1', true);

    await controller.revealLock('so-1', makeReq(editor));
    expect(service.revealLock).toHaveBeenCalledWith('so-1', 'editor-1');
  });

  it('rejects action.service.edit user outside the order branch', async () => {
    const editor = {
      id: 'editor-1',
      roles: ['CS'],
      branchIds: ['br-2'],
      permissions: ['action.service.edit'],
    };
    await expect(
      controller.revealLock('so-1', makeReq(editor)),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(service.revealLock).not.toHaveBeenCalled();
  });
});
