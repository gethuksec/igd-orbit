import { Test, TestingModule } from '@nestjs/testing';
import { BadRequestException } from '@nestjs/common';
import { PrismaService } from '../../shared/services/prisma.service';
import { PaymentTermsService } from './payment-terms.service';

/**
 * IGDERP-387 — system Tunai guards, delete-in-use guard, allowed-term
 * resolution for the caller's roles.
 */
describe('PaymentTermsService IGDERP-387 guards', () => {
  let service: PaymentTermsService;
  let prisma: any;

  beforeEach(async () => {
    prisma = {
      paymentTerm: {
        findMany: jest.fn().mockResolvedValue([]),
        count: jest.fn().mockResolvedValue(0),
        findFirst: jest.fn(),
        findUnique: jest.fn(),
        create: jest.fn(),
        update: jest.fn(),
      },
      paymentTermRole: {
        count: jest.fn().mockResolvedValue(0),
        createMany: jest.fn(),
        deleteMany: jest.fn(),
      },
      role: { findMany: jest.fn().mockResolvedValue([]) },
      customer: { count: jest.fn().mockResolvedValue(0) },
      supplier: { count: jest.fn().mockResolvedValue(0) },
      serviceOrder: { count: jest.fn().mockResolvedValue(0) },
      salesTransaction: { count: jest.fn().mockResolvedValue(0) },
      $transaction: jest.fn(async (cb: any) => cb(prisma)),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        PaymentTermsService,
        { provide: PrismaService, useValue: prisma },
      ],
    }).compile();

    service = module.get<PaymentTermsService>(PaymentTermsService);
  });

  it('update() rejects the system term', async () => {
    prisma.paymentTerm.findFirst.mockResolvedValue({
      id: 'tunai',
      code: 'TUNAI',
      name: 'Tunai',
      days: 0,
      isSystem: true,
    });

    await expect(service.update('tunai', { name: 'Cash' } as any)).rejects.toThrow(
      new BadRequestException('Termin sistem tidak dapat diubah'),
    );
    expect(prisma.paymentTerm.update).not.toHaveBeenCalled();
  });

  it('delete() rejects the system term', async () => {
    prisma.paymentTerm.findFirst.mockResolvedValue({
      id: 'tunai',
      code: 'TUNAI',
      isSystem: true,
    });

    await expect(service.delete('tunai')).rejects.toThrow(
      new BadRequestException('Termin sistem tidak dapat dihapus'),
    );
    expect(prisma.paymentTerm.update).not.toHaveBeenCalled();
  });

  it('delete() blocks a term still referenced by master/transactions', async () => {
    prisma.paymentTerm.findFirst.mockResolvedValue({
      id: 't30',
      code: 'PYM-30',
      isSystem: false,
    });
    prisma.customer.count.mockResolvedValue(2);
    prisma.serviceOrder.count.mockResolvedValue(1);

    await expect(service.delete('t30')).rejects.toThrow(/masih dipakai/);
    expect(prisma.customer.count).toHaveBeenCalledWith({
      where: { paymentTermId: 't30', deletedAt: null },
    });
    expect(prisma.supplier.count).toHaveBeenCalledWith({
      where: { paymentTermId: 't30', deletedAt: null },
    });
    expect(prisma.paymentTerm.update).not.toHaveBeenCalled();
  });

  it('delete() soft-deletes an unused non-system term', async () => {
    prisma.paymentTerm.findFirst.mockResolvedValue({
      id: 't90',
      code: 'PYM-90',
      isSystem: false,
    });

    await service.delete('t90');
    expect(prisma.paymentTerm.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 't90' },
        data: expect.objectContaining({ isActive: false }),
      }),
    );
  });

  it('delete() returns 404 for missing or soft-deleted term', async () => {
    prisma.paymentTerm.findFirst.mockResolvedValue(null);

    await expect(service.delete('gone')).rejects.toThrow(/not found/);
  });

  it('allowedForRoles() returns every active term for SUPERADMIN', async () => {
    prisma.paymentTerm.findMany.mockResolvedValue([
      { id: 'tunai', days: 0, isSystem: true },
      { id: 't30', days: 30, isSystem: false },
    ]);

    const result = await service.allowedForRoles(['SUPERADMIN']);

    expect(result).toHaveLength(2);
    const where = prisma.paymentTerm.findMany.mock.calls[0][0].where;
    expect(where.OR).toBeUndefined();
  });

  it('allowedForRoles() returns every active term for OWNER', async () => {
    prisma.paymentTerm.findMany.mockResolvedValue([
      { id: 'tunai', days: 0, isSystem: true },
      { id: 't30', days: 30, isSystem: false },
    ]);

    const result = await service.allowedForRoles(['OWNER']);

    expect(result).toHaveLength(2);
    const where = prisma.paymentTerm.findMany.mock.calls[0][0].where;
    expect(where.OR).toBeUndefined();
    expect(prisma.role.findMany).not.toHaveBeenCalled();
  });

  it('create() strips SUPERADMIN/OWNER ids from the allow-list', async () => {
    prisma.paymentTerm.findFirst.mockResolvedValue(null);
    prisma.paymentTerm.create.mockImplementation(() => Promise.resolve({ id: 't90', roleAccess: [] }));
    prisma.role.findMany
      .mockResolvedValueOnce([
        { id: 'role-hs' },
        { id: 'role-owner' },
        { id: 'role-su' },
      ])
      .mockResolvedValueOnce([
        { id: 'role-hs', code: 'HS' },
        { id: 'role-owner', code: 'OWNER' },
        { id: 'role-su', code: 'SUPERADMIN' },
      ]);

    await service.create({ name: '90 Hari', days: 90, allowedRoleIds: ['role-hs', 'role-owner', 'role-su'] } as any);

    expect(prisma.paymentTerm.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          roleAccess: { create: [{ roleId: 'role-hs' }] },
        }),
      }),
    );
  });

  it('allowedForRoles() filters on system + role access for other roles', async () => {
    prisma.role.findMany.mockResolvedValue([{ id: 'role-as-se' }]);
    prisma.paymentTerm.findMany.mockResolvedValue([
      { id: 'tunai', days: 0, isSystem: true },
      { id: 't30', days: 30, isSystem: false },
    ]);

    const result = await service.allowedForRoles(['AS-SE']);

    expect(result).toHaveLength(2);
    const where = prisma.paymentTerm.findMany.mock.calls[0][0].where;
    expect(where.OR).toEqual([
      { isSystem: true },
      { roleAccess: { some: { roleId: { in: ['role-as-se'] } } } },
    ]);
  });

  it('allowedForRoles() without a known role only returns system terms', async () => {
    prisma.role.findMany.mockResolvedValue([]);
    prisma.paymentTerm.findMany.mockResolvedValue([{ id: 'tunai', days: 0, isSystem: true }]);

    await service.allowedForRoles(['CS']);

    const where = prisma.paymentTerm.findMany.mock.calls[0][0].where;
    expect(where.OR).toEqual([{ isSystem: true }]);
  });
});
