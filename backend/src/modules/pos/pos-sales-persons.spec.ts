import { Test, TestingModule } from '@nestjs/testing';
import { PrismaService } from '../../shared/services/prisma.service';
import { PosService } from './pos.service';

/**
 * IGDERP-393 — PoS sales-persons driven by the jabatan flag
 * (Position.showOnPosPicker, client Q2), not the role.showOnPos trigger.
 * CS-side staff appear; SE does not (unless its jabatan is flagged).
 * Users without an employee row fall back to role.showOnPos (IGDERP-383).
 */
describe('PosService.listSalesPersons (jabatan picker flag)', () => {
  let service: PosService;
  let prisma: {
    user: { findMany: jest.Mock; findFirst: jest.Mock };
  };

  beforeEach(async () => {
    prisma = {
      user: { findMany: jest.fn().mockResolvedValue([]), findFirst: jest.fn() },
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [PosService, { provide: PrismaService, useValue: prisma }],
    }).compile();

    service = module.get<PosService>(PosService);
  });

  it('filters by employee.position.showOnPosPicker instead of retired role codes', async () => {
    await service.listSalesPersons();

    expect(prisma.user.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          isActive: true,
          deletedAt: null,
        }),
      }),
    );
    const where = prisma.user.findMany.mock.calls[0][0].where;
    // No retired/hardcoded role codes anywhere in the query
    expect(JSON.stringify(where)).not.toMatch(/CSO|SMO/);
    const outletBranch = where.OR.find(
      (branch: any) => branch.userBranches?.some && branch.userBranches.some.role === undefined,
    );
    expect(JSON.stringify(outletBranch)).toContain('showOnPosPicker');
    expect(outletBranch.OR).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          employee: { position: { showOnPosPicker: true } },
        }),
      ]),
    );
  });

  it('keeps the outlet (UserBranch) scope and adds global-role eligibility', async () => {
    await service.listSalesPersons('branch-1');

    const where = prisma.user.findMany.mock.calls[0][0].where;
    const outletBranch = where.OR.find(
      (branch: any) => branch.userBranches?.some?.branchId === 'branch-1',
    );
    expect(outletBranch.userBranches).toEqual({ some: { branchId: 'branch-1' } });
    expect(JSON.stringify(outletBranch)).toContain('branch-1');
    expect(where.OR).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          userBranches: {
            some: { role: { code: { in: ['SUPERADMIN', 'OWNER'] } } },
          },
        }),
      ]),
    );
  });

  it('keeps the active-user + list shape', async () => {
    prisma.user.findMany.mockResolvedValueOnce([
      { id: 'u1', fullName: 'Customer Service', email: 'cs@x.id', username: 'cs' },
    ]);

    const rows = await service.listSalesPersons();

    expect(rows).toHaveLength(1);
    expect(prisma.user.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        select: { id: true, fullName: true, email: true, username: true },
        orderBy: { fullName: 'asc' },
      }),
    );
  });
});

describe('PosService.assertSalesPersonEligible (IGDERP-393)', () => {
  let service: PosService;
  let prisma: {
    user: { findMany: jest.Mock; findFirst: jest.Mock };
  };

  beforeEach(async () => {
    prisma = {
      user: { findMany: jest.fn().mockResolvedValue([]), findFirst: jest.fn() },
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [PosService, { provide: PrismaService, useValue: prisma }],
    }).compile();

    service = module.get<PosService>(PosService);
  });

  it('accepts a flagged-jabatan staffer of the outlet', async () => {
    prisma.user.findFirst.mockResolvedValueOnce({
      id: 'u-cs',
      employee: { position: { showOnPosPicker: true } },
      userBranches: [
        { branchId: 'branch-1', role: { code: 'CS', showOnPos: false } },
      ],
    });

    await expect(service.assertSalesPersonEligible('u-cs', 'branch-1')).resolves.toBe(true);
    expect(prisma.user.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          id: 'u-cs',
          OR: expect.arrayContaining([
            { userBranches: { some: { branchId: 'branch-1' } } },
            {
              userBranches: {
                some: { role: { code: { in: ['SUPERADMIN', 'OWNER'] } } },
              },
            },
          ]),
        }),
      }),
    );
  });

  it('rejects an unflagged-jabatan staffer (e.g. SE before migration)', async () => {
    prisma.user.findFirst.mockResolvedValueOnce({
      id: 'u-se',
      employee: { position: { showOnPosPicker: false } },
      userBranches: [
        { branchId: 'branch-1', role: { code: 'SE', showOnPos: false } },
      ],
    });

    await expect(service.assertSalesPersonEligible('u-se', 'branch-1')).resolves.toBe(false);
  });

  it('falls back to role.showOnPos for users without an employee row', async () => {
    prisma.user.findFirst.mockResolvedValueOnce({
      id: 'u-legacy',
      employee: null,
      userBranches: [
        { branchId: 'branch-1', role: { showOnPos: true } },
      ],
    });

    await expect(service.assertSalesPersonEligible('u-legacy', 'branch-1')).resolves.toBe(true);
  });

  it('accepts a global-role candidate for an outlet without a UserBranch row', async () => {
    prisma.user.findFirst.mockResolvedValueOnce({
      id: 'u-owner',
      employee: { position: { showOnPosPicker: true } },
      userBranches: [
        { branchId: 'branch-1', role: { code: 'OWNER', showOnPos: false } },
      ],
    });

    await expect(service.assertSalesPersonEligible('u-owner', 'branch-2')).resolves.toBe(true);
  });

  it('accepts a global-role candidate whose role is PoS-eligible', async () => {
    prisma.user.findFirst.mockResolvedValueOnce({
      id: 'u-super',
      employee: null,
      userBranches: [
        { branchId: 'branch-1', role: { code: 'SUPERADMIN', showOnPos: true } },
      ],
    });

    await expect(service.assertSalesPersonEligible('u-super', 'branch-2')).resolves.toBe(true);
  });

  it('rejects global-role candidates when neither position nor role is PoS-eligible', async () => {
    prisma.user.findFirst.mockResolvedValueOnce({
      id: 'u-owner-off',
      employee: { position: { showOnPosPicker: false } },
      userBranches: [
        { branchId: 'branch-1', role: { code: 'OWNER', showOnPos: false } },
      ],
    });

    await expect(service.assertSalesPersonEligible('u-owner-off', 'branch-2')).resolves.toBe(false);
  });

  it('rejects users not assigned to the outlet and not global', async () => {
    prisma.user.findFirst.mockResolvedValueOnce(null);

    await expect(service.assertSalesPersonEligible('u-x', 'branch-1')).resolves.toBe(false);
  });
});
