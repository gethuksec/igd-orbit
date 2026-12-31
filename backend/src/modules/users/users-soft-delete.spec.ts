import { NotFoundException } from '@nestjs/common';
import { UsersService } from './users.service';

/**
 * Soft-delete filtering for user list filters and reactivation.
 */
describe('UsersService soft-delete filters', () => {
  let service: UsersService;
  let prisma: any;

  const admin = { id: 'admin-1', roles: ['SUPERADMIN'], branchIds: null };

  beforeEach(() => {
    prisma = {
      user: {
        findMany: jest.fn().mockResolvedValue([]),
        count: jest.fn().mockResolvedValue(0),
        findUnique: jest.fn(),
        update: jest.fn(),
      },
    };
    service = new UsersService(prisma, {} as any, {
      incr: jest.fn().mockResolvedValue(1),
      get: jest.fn().mockResolvedValue(null),
    } as any);
  });

  it('defaults the list filter to active, non-deleted users', async () => {
    await service.findAll({} as any, admin);

    expect(prisma.user.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { deletedAt: null, isActive: true },
      }),
    );
  });

  it('filter[status]=inactive returns only non-deleted inactive users', async () => {
    await service.findAll({ 'filter[status]': 'inactive' } as any, admin);

    expect(prisma.user.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { deletedAt: null, isActive: false },
      }),
    );
    expect(prisma.user.count).toHaveBeenCalledWith({
      where: { deletedAt: null, isActive: false },
    });
  });

  it('filter[status]=all still excludes soft-deleted users', async () => {
    await service.findAll({ 'filter[status]': 'all' } as any, admin);

    expect(prisma.user.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { deletedAt: null },
      }),
    );
  });

  it('reactivate 404s soft-deleted users', async () => {
    prisma.user.findUnique.mockResolvedValue(null);

    await expect(service.reactivate('u-deleted', 'admin-1')).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect(prisma.user.findUnique).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'u-deleted', deletedAt: null },
      }),
    );
    expect(prisma.user.update).not.toHaveBeenCalled();
  });

  it('reactivate allows live deactivated users', async () => {
    prisma.user.findUnique.mockResolvedValue({
      id: 'u-banned',
      isActive: false,
      userBranches: [{ role: { code: 'STAFF' } }],
    });
    prisma.user.update.mockResolvedValue({ id: 'u-banned', isActive: true });

    await expect(service.reactivate('u-banned', 'admin-1')).resolves.toEqual({
      message: 'User reactivated successfully',
    });
    expect(prisma.user.update).toHaveBeenCalledWith({
      where: { id: 'u-banned' },
      data: {
        isActive: true,
        failedLoginAttempts: 0,
        lockedUntil: null,
        banReason: null,
      },
    });
  });
});
