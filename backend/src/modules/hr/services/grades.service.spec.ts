import { Test, TestingModule } from '@nestjs/testing';
import { PrismaService } from '../../../shared/services/prisma.service';
import { GradesService } from './grades.service';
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
  const delegates = { grade: mockDelegate() };
  const module: TestingModule = await Test.createTestingModule({
    providers: [GradesService, { provide: PrismaService, useValue: delegates }],
  }).compile();
  return { service: module.get(GradesService), prisma: delegates };
}

describe('GradesService (IGDERP-277)', () => {
  it('creates G1-G6 rows with unique rank', async () => {
    const { service, prisma }: any = await boot();
    prisma.grade.findFirst.mockResolvedValue(null);
    prisma.grade.create.mockImplementation(async ({ data }: any) => ({ id: 'g-1', ...data }));
    const res: any = await service.create({ code: 'G1', name: 'Grade 1', rank: 1 });
    expect(res.code).toBe('G1');
    expect(res.rank).toBe(1);
    expect(prisma.grade.findFirst).toHaveBeenCalledWith({
      where: { code: 'G1', deletedAt: null },
    });
  });

  it('rejects duplicate rank', async () => {
    const { service, prisma }: any = await boot();
    prisma.grade.findFirst
      .mockResolvedValueOnce(null) // code free
      .mockResolvedValueOnce({ id: 'g-1', code: 'G1' }); // rank taken
    await expect(service.create({ code: 'GX', name: 'X', rank: 1 } as any)).rejects.toBeInstanceOf(
      ConflictException,
    );
  });

  it('rejects duplicate code', async () => {
    const { service, prisma }: any = await boot();
    prisma.grade.findFirst.mockResolvedValue({ id: 'dup' });
    await expect(service.create({ code: 'G1', name: 'X', rank: 9 } as any)).rejects.toBeInstanceOf(
      ConflictException,
    );
    expect(prisma.grade.findFirst).toHaveBeenCalledWith({
      where: { code: 'G1', deletedAt: null },
    });
  });

  it('blocks deactivation while titles attached', async () => {
    const { service, prisma }: any = await boot();
    prisma.grade.findFirst.mockResolvedValue({ id: 'g-1', _count: { positionGrades: 3 } });
    await expect(service.remove('g-1')).rejects.toBeInstanceOf(BadRequestException);
  });

  it('throws 404 for unknown grade', async () => {
    const { service, prisma }: any = await boot();
    prisma.grade.findFirst.mockResolvedValue(null);
    await expect(service.findById('nope')).rejects.toBeInstanceOf(NotFoundException);
  });
});

describe('GradesService true soft delete', () => {
  it('filters deletedAt:null in list, read and update lookups', async () => {
    const { service, prisma }: any = await boot();
    prisma.grade.findMany.mockResolvedValue([]);
    prisma.grade.count.mockResolvedValue(0);
    await service.findAll();
    expect(prisma.grade.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { isActive: true, deletedAt: null } }),
    );
    await service.findAllPaginated(1, 10);
    expect(prisma.grade.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { isActive: true, deletedAt: null } }),
    );

    prisma.grade.findFirst.mockResolvedValue({ id: 'g-1', rank: 1 });
    prisma.grade.update.mockResolvedValue({ id: 'g-1' });
    await service.update('g-1', { name: 'X' });
    expect(prisma.grade.findFirst).toHaveBeenCalledWith({
      where: { id: 'g-1', deletedAt: null },
    });
  });

  it('writes deletedAt + isActive=false on remove', async () => {
    const { service, prisma }: any = await boot();
    prisma.grade.findFirst.mockResolvedValue({
      id: 'g-1',
      _count: { positionGrades: 0 },
    });
    prisma.grade.update.mockResolvedValue({});
    await service.remove('g-1');
    expect(prisma.grade.update).toHaveBeenCalledWith({
      where: { id: 'g-1' },
      data: { isActive: false, deletedAt: expect.any(Date) },
    });
  });

  it('update duplicate-code and rank checks ignore soft-deleted rows', async () => {
    const { service, prisma }: any = await boot();
    prisma.grade.findFirst
      .mockResolvedValueOnce({ id: 'g-2', rank: 2 }) // existing
      .mockResolvedValueOnce(null); // rank free
    prisma.grade.update.mockResolvedValue({});
    await service.update('g-2', { rank: 3 });
    expect(prisma.grade.findFirst).toHaveBeenLastCalledWith({
      where: { rank: 3, deletedAt: null },
    });
  });
});
