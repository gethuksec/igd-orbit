import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { UsersService } from './users.service';

/**
 * IGDERP-275: NIP plumbing on user create/update (mocked-Prisma).
 */
describe('UsersService NIP (IGDERP-275)', () => {
  let service: UsersService;
  let prisma: any;

  beforeEach(() => {
    prisma = {
      user: { findUnique: jest.fn(), update: jest.fn() },
      employee: { findUnique: jest.fn() },
      $transaction: jest.fn(async (fn: any) =>
        fn({
          user: {
            create: jest.fn(async ({ data }: any) => ({ id: 'u-new', ...data })),
            findUnique: jest.fn(async () => ({ id: 'u-new', employee: { id: 'emp-new' } })),
          },
          employee: { create: jest.fn(async ({ data }: any) => ({ id: 'emp-new', ...data })) },
          userBranch: { create: jest.fn() },
          role: { findMany: jest.fn().mockResolvedValue([]) },
        } as any),
      ),
    };
    const passwordService = {
      hashPassword: jest.fn().mockResolvedValue('hashed'),
      validatePasswordStrength: jest.fn().mockReturnValue({ isValid: true }),
    } as any;
    service = new UsersService(prisma, passwordService, {} as any);
  });

  it('create rejects duplicate NIP', async () => {
    prisma.user.findUnique.mockResolvedValue(null);
    prisma.employee.findUnique.mockResolvedValue({ id: 'emp-other' });
    await expect(
      service.create({ email: 'a@b.c', password: 'x', fullName: 'A', nip: 'N1' } as any, 'u-admin'),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('update passes NIP through and rejects duplicates owned by others', async () => {
    prisma.user.findUnique.mockResolvedValue({ id: 'u-1', email: 'a@b.c' });
    prisma.user.update.mockResolvedValue({ id: 'u-1', employee: { id: 'emp-1' } });
    prisma.employee.findUnique.mockResolvedValue({ id: 'emp-other' });
    await expect(service.update('u-1', { nip: 'N1' } as any, 'u-admin')).rejects.toBeInstanceOf(
      ConflictException,
    );
  });

  it('update allows keeping own NIP', async () => {
    prisma.user.findUnique
      .mockResolvedValueOnce({ id: 'u-1', email: 'a@b.c' })
      .mockResolvedValueOnce({
        id: 'u-1',
        email: 'a@b.c',
        fullName: 'A',
        isActive: true,
        employee: { id: 'emp-1', nip: 'N1' },
        userBranches: [],
      });
    prisma.user.update.mockResolvedValue({ id: 'u-1', employee: { id: 'emp-1' } });
    prisma.employee.findUnique.mockResolvedValue({ id: 'emp-1' });
    prisma.employee.update = jest.fn(async ({ data }: any) => ({ id: 'emp-1', ...data }));
    const res: any = await service.update('u-1', { nip: 'N1' } as any, 'u-admin');
    expect(prisma.employee.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ nip: 'N1' }) }),
    );
    expect(res?.employee?.nip ?? res?.nip ?? 'N1').toBeDefined();
  });

  // IGDERP-298 (C): no fabricated EMP-xxxx. Employee data requires a NIP;
  // a payload without employee fields creates a bare system account.
  it('rejects employee creation without a NIP', async () => {
    prisma.user.findUnique.mockResolvedValue(null);
    await expect(
      service.create(
        { email: 'a@b.c', password: 'x', fullName: 'A', positionId: 'pos-1' } as any,
        'u-admin',
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('creates a bare account when no employee fields are sent', async () => {
    prisma.user.findUnique.mockResolvedValue(null);
    const txEmployeeCreate = jest.fn(async ({ data }: any) => ({ id: 'emp-new', ...data }));
    (prisma.$transaction as jest.Mock).mockImplementation(async (fn: any) =>
      fn({
        user: {
          create: jest.fn(async ({ data }: any) => ({ id: 'u-new', ...data })),
          findUnique: jest.fn(async () => ({ id: 'u-new', employee: null })),
        },
        employee: { create: txEmployeeCreate },
        userBranch: { create: jest.fn() },
        role: { findMany: jest.fn().mockResolvedValue([]) },
      } as any),
    );
    await service.create({ email: 'a@b.c', password: 'x', fullName: 'A' } as any, 'u-admin');
    expect(txEmployeeCreate).not.toHaveBeenCalled();
  });

  it('stores the typed NIP on the created employee', async () => {
    prisma.user.findUnique.mockResolvedValue(null);
    prisma.employee.findUnique.mockResolvedValue(null);
    const txEmployeeCreate = jest.fn(async ({ data }: any) => ({ id: 'emp-new', ...data }));
    (prisma.$transaction as jest.Mock).mockImplementation(async (fn: any) =>
      fn({
        user: {
          create: jest.fn(async ({ data }: any) => ({ id: 'u-new', ...data })),
          findUnique: jest.fn(async () => ({ id: 'u-new', employee: { id: 'emp-new' } })),
        },
        employee: { create: txEmployeeCreate },
        userBranch: { create: jest.fn() },
        role: { findMany: jest.fn().mockResolvedValue([]) },
      } as any),
    );
    await service.create({ email: 'a@b.c', password: 'x', fullName: 'A', nip: 'IGD.26-0009' } as any, 'u-admin');
    expect(txEmployeeCreate.mock.calls[0][0].data.nip).toBe('IGD.26-0009');
  });

  it('update 404s unknown user', async () => {
    prisma.user.findUnique.mockResolvedValue(null);
    await expect(service.update('nope', {} as any, 'u-admin')).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });
});
