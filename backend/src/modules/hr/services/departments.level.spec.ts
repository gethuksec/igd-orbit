import { Test, TestingModule } from '@nestjs/testing';
import { PrismaService } from '../../../shared/services/prisma.service';
import { DepartmentsService } from './departments.service';
import { BadRequestException, NotFoundException } from '@nestjs/common';

async function boot(deptRow: any) {
  const department = {
    findUnique: jest.fn(),
    findFirst: jest.fn().mockImplementation(async ({ where }: any) =>
      where.id === 'parent-1' ? deptRow : null,
    ),
    findMany: jest.fn(),
    count: jest.fn(),
    create: jest.fn().mockImplementation(async ({ data }: any) => ({ id: 'd-new', ...data })),
    update: jest.fn().mockImplementation(async ({ data }: any) => ({ id: 'd-1', ...data })),
  };
  const delegates = { department };
  const module: TestingModule = await Test.createTestingModule({
    providers: [DepartmentsService, { provide: PrismaService, useValue: delegates }],
  }).compile();
  return { service: module.get(DepartmentsService), prisma: delegates };
}

describe('DepartmentsService levels (IGDERP-277)', () => {
  it('defaults roots to level 1', async () => {
    const { service }: any = await boot({ id: 'parent-1', level: 1 });
    const res: any = await service.create({ code: 'DEPT-X', name: 'X' });
    expect(res.level).toBe(1);
  });

  it('forces child to parent + 1', async () => {
    const { service }: any = await boot({ id: 'parent-1', level: 1 });
    const res: any = await service.create({ code: 'DEPT-Y', name: 'Y', parentDepartmentId: 'parent-1' });
    expect(res.level).toBe(2);
  });

  it('rejects wrong child level', async () => {
    const { service }: any = await boot({ id: 'parent-1', level: 1 });
    await expect(
      service.create({ code: 'DEPT-Z', name: 'Z', parentDepartmentId: 'parent-1', level: 5 } as any),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rejects unknown parent', async () => {
    const { service }: any = await boot({ id: 'parent-1', level: 1 });
    await expect(
      service.create({ code: 'DEPT-W', name: 'W', parentDepartmentId: 'missing' } as any),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('still throws 404 for unknown department on update', async () => {
    const { service }: any = await boot({ id: 'parent-1', level: 1 });
    // findFirst returns null for any id except parent-1; use unknown id
    await expect(service.findById('nope')).rejects.toBeInstanceOf(NotFoundException);
  });
});

describe('DepartmentsService true soft delete', () => {
  it('filters deletedAt:null in list, paginated status scopes and reads', async () => {
    const { service, prisma }: any = await boot({ id: 'parent-1', level: 1 });
    prisma.department.findMany.mockResolvedValue([]);
    prisma.department.count.mockResolvedValue(0);

    await service.findAll();
    expect(prisma.department.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { isActive: true, deletedAt: null } }),
    );

    await service.findAllPaginated(1, 10);
    expect(prisma.department.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { deletedAt: null, isActive: true } }),
    );

    await service.findAllPaginated(1, 10, undefined, 'inactive');
    expect(prisma.department.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { deletedAt: null, isActive: false } }),
    );

    await service.findAllPaginated(1, 10, undefined, 'all');
    expect(prisma.department.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { deletedAt: null } }),
    );

    prisma.department.findFirst.mockResolvedValue(null);
    await expect(service.findById('gone')).rejects.toBeInstanceOf(NotFoundException);
    expect(prisma.department.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 'gone', deletedAt: null } }),
    );
  });

  it('writes deletedAt + isActive=false on remove', async () => {
    const { service, prisma }: any = await boot({ id: 'dept-1', level: 1 });
    prisma.department.findFirst.mockResolvedValue({ id: 'dept-1', level: 1 });
    await service.remove('dept-1');
    expect(prisma.department.update).toHaveBeenCalledWith({
      where: { id: 'dept-1' },
      data: { isActive: false, deletedAt: expect.any(Date) },
    });
  });

  it('ignores soft-deleted parent when resolving level', async () => {
    const { service, prisma }: any = await boot({ id: 'parent-1', level: 1 });
    prisma.department.findFirst.mockResolvedValue(null);
    await expect(
      service.create({ code: 'DEPT-CHILD', name: 'Child', parentDepartmentId: 'parent-1' }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.department.findFirst).toHaveBeenCalledWith({
      where: { id: 'parent-1', deletedAt: null },
    });
  });
});
