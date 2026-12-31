import { BadRequestException } from '@nestjs/common';
import { RolesService } from './roles.service';
import { ROLE_TREE } from '../../../prisma/org-tree';

/**
 * IGDERP-383 — per-role PoS sales visibility trigger (roles.showOnPos).
 * Toggle lives in Roles admin; listSalesPersons() reads it.
 */
describe('RolesService showOnPos (IGDERP-383)', () => {
  const SE_ROW: any = {
    id: 'role-se',
    code: 'SE',
    name: 'Sales Executive',
    level: 6,
    isActive: true,
    isSystemRole: false,
    showOnPos: false,
    parentRoleId: null,
    defaultPermissions: [],
  };
  const SUPERADMIN_ROW: any = {
    id: 'role-superadmin',
    code: 'SUPERADMIN',
    name: 'Super Administrator',
    level: 0,
    isActive: true,
    isSystemRole: true,
    showOnPos: false,
    parentRoleId: null,
    defaultPermissions: ['*'],
  };

  let prisma: any;
  let service: RolesService;

  beforeEach(() => {
    prisma = {
      role: { findUnique: jest.fn(), findFirst: jest.fn(), create: jest.fn(), update: jest.fn() },
      userBranch: { findMany: jest.fn().mockResolvedValue([]) },
    };
    const redis: any = { incr: jest.fn() };
    service = new RolesService(prisma, redis);
  });

  it('update persists the showOnPos toggle', async () => {
    prisma.role.findFirst.mockResolvedValue(SE_ROW);
    prisma.role.update.mockResolvedValue({ ...SE_ROW, showOnPos: true });

    await service.update('role-se', { showOnPos: true } as any, 'u1');

    expect(prisma.role.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'role-se' },
        data: expect.objectContaining({ showOnPos: true }),
      }),
    );
  });

  it('update turning the toggle off persists false', async () => {
    prisma.role.findFirst.mockResolvedValue({ ...SE_ROW, showOnPos: true });
    prisma.role.update.mockResolvedValue({ ...SE_ROW, showOnPos: false });

    await service.update('role-se', { showOnPos: false } as any, 'u1');

    expect(prisma.role.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ showOnPos: false }),
      }),
    );
  });

  it('create defaults showOnPos to false unless given', async () => {
    prisma.role.findFirst.mockResolvedValue(null);
    prisma.role.create.mockImplementation(async ({ data }: any) => data);

    const created = await service.create(
      { code: 'X1', name: 'X', level: 6 } as any,
      'u1',
    );

    expect(created.showOnPos).toBe(false);
  });

  it('create honors an explicit showOnPos true', async () => {
    prisma.role.findFirst.mockResolvedValue(null);
    prisma.role.create.mockImplementation(async ({ data }: any) => data);

    const created = await service.create(
      { code: 'X1', name: 'X', level: 6, showOnPos: true } as any,
      'u1',
    );

    expect(created.showOnPos).toBe(true);
  });

  it('SUPERADMIN stays immutable for showOnPos (DB-only)', async () => {
    prisma.role.findFirst.mockResolvedValue(SUPERADMIN_ROW);

    await expect(
      service.update('role-superadmin', { showOnPos: true } as any, 'u1', {
        roles: ['SUPERADMIN'],
      }),
    ).rejects.toThrow(BadRequestException);
    expect(prisma.role.update).not.toHaveBeenCalled();
  });

  it('cloneRule carries the source showOnPos flag', async () => {
    prisma.role.findFirst
      .mockResolvedValueOnce({ ...SE_ROW, showOnPos: true }) // source role
      .mockResolvedValueOnce(null); // no code clash
    prisma.role.create.mockImplementation(async ({ data }: any) => data);

    const cloned = await service.cloneRole(
      'role-se',
      { newCode: 'SE2' } as any,
      'u1',
    );

    expect(cloned.showOnPos).toBe(true);
  });

  it('ORG tree flags exactly the agreed PoS-visible set (SE/AS-SE/CS/HS)', () => {
    const flagged = ROLE_TREE.filter((r) => r.showOnPos).map((r) => r.code);
    expect(flagged.sort()).toEqual(['AS-SE', 'CS', 'HS', 'SE']);
  });
});
