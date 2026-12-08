import { Test, TestingModule } from '@nestjs/testing';
import { PrismaService } from '../../shared/services/prisma.service';
import { PosService } from './pos.service';

/**
 * IGDERP-383 — PoS sales-persons driven by the per-role showOnPos trigger,
 * not a hardcoded code list (CSO/bare SPV are retired codes, SMO holds no
 * users, and SE/AS-SE were excluded while service-chain CS filled it).
 */
describe('PosService.listSalesPersons (showOnPos trigger)', () => {
  let service: PosService;
  let prisma: {
    user: { findMany: jest.Mock };
  };

  beforeEach(async () => {
    prisma = {
      user: { findMany: jest.fn().mockResolvedValue([]) },
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [PosService, { provide: PrismaService, useValue: prisma }],
    }).compile();

    service = module.get<PosService>(PosService);
  });

  it('filters sales persons by role.showOnPos instead of hardcoded codes', async () => {
    await service.listSalesPersons();

    expect(prisma.user.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          isActive: true,
          deletedAt: null,
          userBranches: {
            some: { role: { showOnPos: true } },
          },
        }),
      }),
    );
    // No retired/hardcoded role codes anywhere in the query
    const where = prisma.user.findMany.mock.calls[0][0].where;
    expect(JSON.stringify(where)).not.toMatch(/CSO|SMO/);
    expect(JSON.stringify(where.userBranches)).not.toContain('"code"');
  });

  it('keeps the outlet (UserBranch) scope alongside the trigger', async () => {
    await service.listSalesPersons('branch-1');

    expect(prisma.user.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          userBranches: {
            some: { role: { showOnPos: true }, branchId: 'branch-1' },
          },
        }),
      }),
    );
  });

  it('keeps the active-user + list shape', async () => {
    prisma.user.findMany.mockResolvedValueOnce([
      { id: 'u1', fullName: 'Sales Exec', email: 'se@x.id', username: 'se' },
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
