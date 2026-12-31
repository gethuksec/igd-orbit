import { Test, TestingModule } from '@nestjs/testing';
import { PrismaService } from '../../../shared/services/prisma.service';
import { WorkingLocationsService } from './working-locations.service';
import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';

function mockDelegate() {
  return {
    findUnique: jest.fn(),
    findFirst: jest.fn(),
    findMany: jest.fn(),
    count: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
  };
}

async function boot() {
  const delegates = { workingLocation: mockDelegate(), branch: mockDelegate() };
  const module: TestingModule = await Test.createTestingModule({
    providers: [WorkingLocationsService, { provide: PrismaService, useValue: delegates }],
  }).compile();
  return { service: module.get(WorkingLocationsService), prisma: delegates };
}

describe('WorkingLocationsService (IGDERP-270)', () => {
  it('creates with code and optional branch link', async () => {
    const { service, prisma }: any = await boot();
    prisma.workingLocation.findFirst.mockResolvedValue(null);
    prisma.branch.findFirst.mockResolvedValue({ id: 'b1', isActive: true, deletedAt: null });
    prisma.workingLocation.create.mockImplementation(async ({ data }: any) => ({ id: 'wl-1', ...data }));
    const res: any = await service.create({
      code: 'HQ-JBR',
      name: 'HQ Jember',
      branchId: 'b1',
      latitude: -8.1845,
      longitude: 113.6687,
      radiusM: 100,
    });
    expect(res.code).toBe('HQ-JBR');
    expect(res.branchId).toBe('b1');
    expect(prisma.branch.findFirst).toHaveBeenCalledWith({
      where: { id: 'b1', isActive: true, deletedAt: null },
    });
  });

  it('creates HQ-style rows with no branch link', async () => {
    const { service, prisma }: any = await boot();
    prisma.workingLocation.findFirst.mockResolvedValue(null);
    prisma.workingLocation.create.mockImplementation(async ({ data }: any) => ({ id: 'wl-2', ...data }));
    const res: any = await service.create({ code: 'HQ-X', name: 'HQ X' });
    expect(res.branchId).toBeNull();
  });

  it('auto-generates a code when omitted', async () => {
    const { service, prisma }: any = await boot();
    prisma.workingLocation.findFirst.mockResolvedValue(null);
    prisma.workingLocation.create.mockImplementation(async ({ data }: any) => ({ id: 'wl-3', ...data }));
    const res: any = await service.create({ name: 'Baru' });
    expect(res.code).toMatch(/^WL-[0-9A-F]{6}$/);
  });

  it('rejects duplicate code', async () => {
    const { service, prisma }: any = await boot();
    prisma.workingLocation.findFirst.mockResolvedValue({ id: 'dup' });
    await expect(service.create({ code: 'HQ-JBR', name: 'X' })).rejects.toBeInstanceOf(
      ConflictException,
    );
    expect(prisma.workingLocation.findFirst).toHaveBeenCalledWith({
      where: { code: 'HQ-JBR', deletedAt: null },
    });
  });

  it('rejects missing or inactive branch link', async () => {
    const { service, prisma }: any = await boot();
    prisma.workingLocation.findFirst.mockResolvedValue(null);
    prisma.branch.findFirst.mockResolvedValue(null);
    await expect(
      service.create({ code: 'X', name: 'X', branchId: 'nope' }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('soft-deletes on remove', async () => {
    const { service, prisma }: any = await boot();
    prisma.workingLocation.findFirst.mockResolvedValue({ id: 'wl-1' });
    await service.remove('wl-1');
    expect(prisma.workingLocation.findFirst).toHaveBeenCalledWith({
      where: { id: 'wl-1', deletedAt: null },
    });
    expect(prisma.workingLocation.update).toHaveBeenCalledWith({
      where: { id: 'wl-1' },
      data: { isActive: false, deletedAt: expect.any(Date) },
    });
  });

  it('throws 404 for unknown location', async () => {
    const { service, prisma }: any = await boot();
    prisma.workingLocation.findFirst.mockResolvedValue(null);
    await expect(service.findById('nope')).rejects.toBeInstanceOf(NotFoundException);
  });

  it('throws 404 for soft-deleted rows on findById, update and remove', async () => {
    const { service, prisma }: any = await boot();
    prisma.workingLocation.findFirst.mockResolvedValue(null);
    await expect(service.findById('deleted')).rejects.toBeInstanceOf(NotFoundException);
    await expect(service.update('deleted', { name: 'X' })).rejects.toBeInstanceOf(NotFoundException);
    await expect(service.remove('deleted')).rejects.toBeInstanceOf(NotFoundException);
    expect(prisma.workingLocation.update).not.toHaveBeenCalled();
  });

  it('findAll excludes soft-deleted rows', async () => {
    const { service, prisma }: any = await boot();
    prisma.workingLocation.findMany.mockResolvedValue([]);
    await service.findAll();
    expect(prisma.workingLocation.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { isActive: true, deletedAt: null },
      }),
    );
  });

  it('paginated list defaults to active and always scopes deletedAt null', async () => {
    const { service, prisma }: any = await boot();
    prisma.workingLocation.findMany.mockResolvedValue([]);
    prisma.workingLocation.count.mockResolvedValue(0);

    await service.findAllPaginated(1, 20);
    expect(prisma.workingLocation.findMany).toHaveBeenLastCalledWith(
      expect.objectContaining({ where: { deletedAt: null, isActive: true } }),
    );

    await service.findAllPaginated(1, 20, undefined, 'inactive');
    expect(prisma.workingLocation.findMany).toHaveBeenLastCalledWith(
      expect.objectContaining({ where: { deletedAt: null, isActive: false } }),
    );

    await service.findAllPaginated(1, 20, undefined, 'all');
    const allArgs =
      prisma.workingLocation.findMany.mock.calls[
        prisma.workingLocation.findMany.mock.calls.length - 1
      ][0];
    expect(allArgs.where).toEqual({ deletedAt: null });
    expect(allArgs.where).not.toHaveProperty('isActive');
  });
});
