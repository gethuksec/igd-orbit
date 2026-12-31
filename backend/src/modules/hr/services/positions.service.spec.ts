import { Test, TestingModule } from '@nestjs/testing';
import { PrismaService } from '../../../shared/services/prisma.service';
import { PositionsService } from './positions.service';
import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';

function mockDelegate() {
  return {
    findUnique: jest.fn(),
    findFirst: jest.fn(),
    findMany: jest.fn(),
    count: jest.fn(),
    create: jest.fn(),
    createMany: jest.fn(),
    update: jest.fn(),
    updateMany: jest.fn(),
    upsert: jest.fn(),
  };
}

async function boot() {
  const delegates: any = {
    position: mockDelegate(),
    positionGrade: mockDelegate(),
    division: mockDelegate(),
    department: mockDelegate(),
    grade: mockDelegate(),
    role: mockDelegate(),
    shift: { findFirst: jest.fn() },
    $transaction: jest.fn(async (ops: any[]) => Promise.all(ops)),
  };
  const module: TestingModule = await Test.createTestingModule({
    providers: [PositionsService, { provide: PrismaService, useValue: delegates }],
  }).compile();
  return { service: module.get(PositionsService), prisma: delegates };
}

const ACTIVE = { id: 'x', isActive: true };
const G1 = { id: 'g1', code: 'G1', rank: 1, isActive: true };
const GRADES_6 = [1, 2, 3, 4, 5, 6].map((r) => ({ id: `g${r}`, code: `G${r}`, rank: r, isActive: true }));

describe('PositionsService (IGDERP-277, pivot IGDERP-380)', () => {
  it('creates one staff row with G1-G6 pivots (no gradeId input)', async () => {
    const { service, prisma }: any = await boot();
    prisma.position.findFirst
      .mockResolvedValueOnce(null) // code free
      .mockResolvedValue({ id: 'p-1', code: 'WH', name: 'STAFF WAREHOUSE', rank: 6 }); // findById
    prisma.grade.findMany.mockResolvedValue(GRADES_6);
    prisma.position.create.mockImplementation(async ({ data }: any) => ({ id: 'p-1', ...data }));
    prisma.positionGrade.createMany.mockResolvedValue({ count: 6 });
    const res: any = await service.create({ code: 'WH', name: 'STAFF WAREHOUSE', rank: 6 });
    expect(res.code).toBe('WH');
    expect(res.gradeId).toBeUndefined();
    expect(prisma.position.create).toHaveBeenCalledTimes(1);
    const pivotData = prisma.positionGrade.createMany.mock.calls[0][0].data;
    expect(pivotData).toHaveLength(6);
  });

  it('creates non-staff title with a single G1 pivot', async () => {
    const { service, prisma }: any = await boot();
    prisma.position.findFirst
      .mockResolvedValueOnce(null)
      .mockResolvedValue({ id: 'p-2', code: 'MU', rank: 2 });
    prisma.role.findFirst.mockResolvedValue(ACTIVE);
    prisma.grade.findFirst.mockResolvedValue(G1);
    prisma.position.create.mockImplementation(async ({ data }: any) => ({ id: 'p-2', ...data }));
    prisma.positionGrade.createMany.mockResolvedValue({ count: 1 });
    const res: any = await service.create({
      code: 'MU',
      name: 'MANAGER UNIT',
      rank: 2,
      minSalary: 8000000,
      defaultRoleId: 'r-mu',
    });
    expect(res.rank).toBe(2);
    const pivotData = prisma.positionGrade.createMany.mock.calls[0][0].data;
    expect(pivotData).toEqual([{ positionId: 'p-2', gradeId: 'g1', isActive: true }]);
  });

  it('rejects duplicate code', async () => {
    const { service, prisma }: any = await boot();
    prisma.position.findFirst.mockResolvedValue({ id: 'dup' });
    await expect(service.create({ code: 'WH', name: 'X', rank: 6 } as any)).rejects.toBeInstanceOf(
      ConflictException,
    );
  });

  it('rejects unknown division reference', async () => {
    const { service, prisma }: any = await boot();
    prisma.position.findFirst.mockResolvedValue(null);
    prisma.division.findFirst.mockResolvedValue(null);
    await expect(
      service.create({ code: 'WH', name: 'X', rank: 6, divisionId: 'nope' } as any),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('blocks deactivation while employees attached', async () => {
    const { service, prisma }: any = await boot();
    prisma.position.findFirst.mockResolvedValue({ id: 'p-1', _count: { employees: 2 } });
    await expect(service.remove('p-1')).rejects.toBeInstanceOf(BadRequestException);
  });

  it('throws 404 for unknown position', async () => {
    const { service, prisma }: any = await boot();
    prisma.position.findFirst.mockResolvedValue(null);
    await expect(service.findById('nope')).rejects.toBeInstanceOf(NotFoundException);
  });
});

describe('PositionsService.updateGrades (IGDERP-380 pivot)', () => {
  it('replaces the staff rung set', async () => {
    const { service, prisma }: any = await boot();
    prisma.position.findFirst.mockResolvedValue({ id: 'p-wh', code: 'WH', rank: 6 });
    prisma.grade.findMany.mockResolvedValue([GRADES_6[0], GRADES_6[1], GRADES_6[2]]);
    const res: any = await service.updateGrades('p-wh', ['g1', 'g2', 'g3']);
    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    expect(res).toBeDefined();
  });

  it('rejects an empty rung set', async () => {
    const { service, prisma }: any = await boot();
    prisma.position.findFirst.mockResolvedValue({ id: 'p-wh', code: 'WH', rank: 6 });
    await expect(service.updateGrades('p-wh', [])).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rejects unknown grades', async () => {
    const { service, prisma }: any = await boot();
    prisma.position.findFirst.mockResolvedValue({ id: 'p-wh', code: 'WH', rank: 6 });
    prisma.grade.findMany.mockResolvedValue([G1]);
    await expect(service.updateGrades('p-wh', ['g1', 'nope'])).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });

  it('rejects non-G1 rungs on non-staff titles', async () => {
    const { service, prisma }: any = await boot();
    prisma.position.findFirst.mockResolvedValue({ id: 'p-mu', code: 'MU', rank: 2 });
    prisma.grade.findMany.mockResolvedValue([G1, GRADES_6[1]]);
    await expect(service.updateGrades('p-mu', ['g1', 'g2'])).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });

  it('accepts G1 on non-staff titles', async () => {
    const { service, prisma }: any = await boot();
    prisma.position.findFirst.mockResolvedValue({ id: 'p-mu', code: 'MU', rank: 2 });
    prisma.grade.findMany.mockResolvedValue([G1]);
    await service.updateGrades('p-mu', ['g1']);
    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
  });

  it('404s unknown position ids', async () => {
    const { service, prisma }: any = await boot();
    prisma.position.findFirst.mockResolvedValue(null);
    await expect(service.updateGrades('nope', ['g1'])).rejects.toBeInstanceOf(NotFoundException);
  });
});

describe('PositionsService.getGradesByPosition (IGDERP-301 matrix, pivot)', () => {
  it('returns active pivot rungs as grades plus the full rung matrix', async () => {
    const { service, prisma }: any = await boot();
    prisma.position.findFirst.mockResolvedValue({ id: 'p-wh', code: 'WH', rank: 6 });
    prisma.positionGrade.findMany.mockResolvedValue([
      { positionId: 'p-wh', gradeId: 'g1', isActive: true, grade: GRADES_6[0] },
      { positionId: 'p-wh', gradeId: 'g3', isActive: true, grade: GRADES_6[2] },
    ]);
    prisma.grade.findMany.mockResolvedValue(GRADES_6);
    const res: any = await service.getGradesByPosition('p-wh');
    expect(res.titleCode).toBe('WH');
    expect(res.grades.map((g: any) => g.code)).toEqual(['G1', 'G3']);
    expect(res.rungs).toHaveLength(6);
    expect(res.rungs.find((r: any) => r.code === 'G2').allowed).toBe(false);
    expect(res.rungs.find((r: any) => r.code === 'G3').active).toBe(true);
    expect(res.positions).toEqual([]);
  });

  it('returns the single G1 rung for non-staff titles', async () => {
    const { service, prisma }: any = await boot();
    prisma.position.findFirst.mockResolvedValue({ id: 'p-mu', code: 'MU', rank: 2 });
    prisma.positionGrade.findMany.mockResolvedValue([
      { positionId: 'p-mu', gradeId: 'g1', isActive: true, grade: G1 },
    ]);
    prisma.grade.findMany.mockResolvedValue(GRADES_6);
    const res: any = await service.getGradesByPosition('p-mu');
    expect(res.grades.map((g: any) => g.code)).toEqual(['G1']);
    expect(res.positions).toEqual([]);
  });

  it('404s unknown position ids', async () => {
    const { service, prisma }: any = await boot();
    prisma.position.findFirst.mockResolvedValue(null);
    await expect(service.getGradesByPosition('nope')).rejects.toBeInstanceOf(NotFoundException);
  });
});

describe('PositionsService N+1 (vertical atasan edge)', () => {
  const PARENT = { id: 'p-as', code: 'AS-SE', rank: 5, isActive: true, parentPositionId: 'p-hs' };
  const GRANDPARENT = { id: 'p-hs', code: 'HS', rank: 4, isActive: true, parentPositionId: null };

  it('accepts a higher-rank active parent on create', async () => {
    const { service, prisma }: any = await boot();
    let calls = 0;
    prisma.position.findFirst.mockImplementation(async ({ where }: any) => {
      calls += 1;
      if (calls === 1) return null; // code free
      if (where.id === 'p-as') return PARENT;
      if (where.id === 'p-hs') return GRANDPARENT;
      return { id: 'p-se', code: 'SE', rank: 6 }; // findById
    });
    prisma.grade.findMany.mockResolvedValue(GRADES_6);
    prisma.position.create.mockImplementation(async ({ data }: any) => ({ id: 'p-se', ...data }));
    const res: any = await service.create({
      code: 'SE',
      name: 'STAFF SE',
      rank: 6,
      parentPositionId: 'p-as',
    } as any);
    expect(res.code).toBe('SE');
  });

  it('rejects self as parent on update', async () => {
    const { service, prisma }: any = await boot();
    prisma.position.findFirst.mockResolvedValue({ id: 'p-as', rank: 5 });
    await expect(
      service.update('p-as', { parentPositionId: 'p-as' } as any),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rejects a same-or-lower-rank parent', async () => {
    const { service, prisma }: any = await boot();
    prisma.position.findFirst.mockResolvedValueOnce(null); // code free
    prisma.position.findFirst.mockResolvedValue({ id: 'p-peer', rank: 6, isActive: true, parentPositionId: null });
    await expect(
      service.create({ code: 'SE', name: 'X', rank: 6, parentPositionId: 'p-peer' } as any),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rejects an inactive parent', async () => {
    const { service, prisma }: any = await boot();
    prisma.position.findFirst.mockResolvedValueOnce(null); // code free
    prisma.position.findFirst.mockResolvedValue({ id: 'p-old', rank: 4, isActive: false, parentPositionId: null });
    await expect(
      service.create({ code: 'SE', name: 'X', rank: 6, parentPositionId: 'p-old' } as any),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rejects a reporting cycle', async () => {
    const { service, prisma }: any = await boot();
    // p-mid (rank 5) tries to take p-a (rank 4) whose own chain loops back to p-mid.
    prisma.position.findFirst.mockImplementation(async ({ where }: any) => {
      if (where.code) return null;
      if (where.id === 'p-mid') return { id: 'p-mid', rank: 5 };
      if (where.id === 'p-a') return { id: 'p-a', rank: 4, isActive: true, parentPositionId: 'p-mid' };
      return null;
    });
    await expect(
      service.update('p-mid', { parentPositionId: 'p-a' } as any),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('blocks deactivation while titles point at it as N+1', async () => {
    const { service, prisma }: any = await boot();
    prisma.position.findFirst.mockResolvedValue({ id: 'p-as', _count: { employees: 0 } });
    prisma.position.count.mockResolvedValue(2);
    await expect(service.remove('p-as')).rejects.toBeInstanceOf(BadRequestException);
  });

  it('IGDERP-393: create persists the picker-eligibility flags', async () => {
    const { service, prisma }: any = await boot();
    prisma.position.findFirst
      .mockResolvedValueOnce(null) // code free
      .mockResolvedValue({ id: 'p-cs', code: 'CS', name: 'CUSTOMER SERVICE', rank: 6 });
    prisma.grade.findMany.mockResolvedValue(GRADES_6);
    prisma.position.create.mockImplementation(async ({ data }: any) => ({ id: 'p-cs', ...data }));
    prisma.positionGrade.createMany.mockResolvedValue({ count: 6 });
    await service.create({
      code: 'CS',
      name: 'CUSTOMER SERVICE',
      rank: 6,
      showOnPosPicker: true,
      showOnSrPicker: true,
    } as any);
    expect(prisma.position.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ showOnPosPicker: true, showOnSrPicker: true }),
      }),
    );
  });

  it('IGDERP-393: update persists the picker-eligibility flags', async () => {
    const { service, prisma }: any = await boot();
    prisma.position.findFirst.mockResolvedValue({ id: 'p-se', code: 'SE', rank: 6 });
    prisma.position.update.mockImplementation(async ({ data }: any) => ({ id: 'p-se', ...data }));
    await service.update('p-se', { showOnPosPicker: false, showOnSrPicker: true } as any);
    expect(prisma.position.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'p-se' },
        data: expect.objectContaining({ showOnPosPicker: false, showOnSrPicker: true }),
      }),
    );
  });
});

describe('PositionsService true soft delete', () => {
  it('scopes lists to deletedAt:null and supports status/includeInactive', async () => {
    const { service, prisma }: any = await boot();
    prisma.position.findMany.mockResolvedValue([]);
    prisma.position.count.mockResolvedValue(0);

    await service.findAll();
    expect(prisma.position.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { isActive: true, deletedAt: null } }),
    );

    await service.findAllPaginated(1, 10);
    expect(prisma.position.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { deletedAt: null, isActive: true } }),
    );

    await service.findAllPaginated(1, 10, undefined, undefined, true);
    expect(prisma.position.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { deletedAt: null } }),
    );

    await service.findAllPaginated(1, 10, undefined, undefined, false, 'inactive');
    expect(prisma.position.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { deletedAt: null, isActive: false } }),
    );
  });

  it('writes deletedAt + isActive=false and checks live references on remove', async () => {
    const { service, prisma }: any = await boot();
    prisma.position.findFirst.mockResolvedValue({ id: 'p-1', _count: { employees: 0 } });
    prisma.position.count.mockResolvedValue(0);
    prisma.position.update.mockResolvedValue({});
    await service.remove('p-1');
    expect(prisma.position.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'p-1', deletedAt: null },
        include: expect.objectContaining({
          _count: expect.objectContaining({
            select: { employees: { where: { deletedAt: null } } },
          }),
        }),
      }),
    );
    expect(prisma.position.count).toHaveBeenCalledWith({
      where: { parentPositionId: 'p-1', isActive: true, deletedAt: null },
    });
    expect(prisma.position.update).toHaveBeenCalledWith({
      where: { id: 'p-1' },
      data: { isActive: false, deletedAt: expect.any(Date) },
    });
  });

  it('code duplicate checks only consider live rows', async () => {
    const { service, prisma }: any = await boot();
    prisma.position.findFirst
      .mockResolvedValueOnce(null) // code free
      .mockResolvedValue({ id: 'p-new', code: 'WH', name: 'WAREHOUSE', rank: 6 }); // findById
    prisma.grade.findMany.mockResolvedValue(GRADES_6);
    prisma.position.create.mockImplementation(async ({ data }: any) => ({ id: 'p-new', ...data }));
    prisma.positionGrade.createMany.mockResolvedValue({ count: 6 });
    await service.create({ code: 'WH', name: 'WAREHOUSE', rank: 6 } as any);
    expect(prisma.position.findFirst).toHaveBeenCalledWith({
      where: { code: 'WH', deletedAt: null },
    });
  });

  it('defaults non-staff G1 lookup to live rows', async () => {
    const { service, prisma }: any = await boot();
    prisma.position.findFirst
      .mockResolvedValueOnce(null)
      .mockResolvedValue({ id: 'p-mu', code: 'MU', rank: 2 });
    prisma.grade.findFirst.mockResolvedValue(G1);
    prisma.position.create.mockImplementation(async ({ data }: any) => ({ id: 'p-mu', ...data }));
    prisma.positionGrade.createMany.mockResolvedValue({ count: 1 });
    await service.create({ code: 'MU', name: 'MANAGER UNIT', rank: 2 } as any);
    expect(prisma.grade.findFirst).toHaveBeenCalledWith({
      where: { code: 'G1', deletedAt: null },
    });
  });
});
