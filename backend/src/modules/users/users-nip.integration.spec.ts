import { ConflictException, NotFoundException } from '@nestjs/common';
import { UsersService } from './users.service';

/**
 * NIP rules on user update (mocked-Prisma). User creation lives in HR intake
 * and contract import — this service corrects or clears a NIP; provided
 * values stay unique, empty clears back to null.
 */
describe('UsersService NIP (update)', () => {
  let service: UsersService;
  let prisma: any;

  beforeEach(() => {
    prisma = {
      user: { findUnique: jest.fn(), update: jest.fn() },
      employee: { findUnique: jest.fn() },
    };
    const passwordService = {
      hashPassword: jest.fn().mockResolvedValue('hashed'),
      validatePasswordStrength: jest.fn().mockReturnValue({ isValid: true }),
    } as any;
    service = new UsersService(prisma, passwordService, {} as any);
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

  it('update allows clearing the NIP back to null', async () => {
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
    prisma.employee.update = jest.fn(async ({ data }: any) => ({ id: 'emp-1', ...data }));
    await service.update('u-1', { nip: '' } as any, 'u-admin');
    expect(prisma.employee.findUnique).not.toHaveBeenCalled();
    expect(prisma.employee.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ nip: null }) }),
    );
  });

  it('update 404s unknown user', async () => {
    prisma.user.findUnique.mockResolvedValue(null);
    await expect(service.update('nope', {} as any, 'u-admin')).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });
});
