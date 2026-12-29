import { UsersService } from './users.service';

/**
 * IGDERP-393 — staff picker for PoS Sales (pos) and Smart Repair Recipient (sr).
 * Eligibility via jabatan flags; no-employee fallback to role.showOnPos.
 */
describe('UsersService.findStaff (IGDERP-393)', () => {
  let service: UsersService;
  let prisma: any;

  beforeEach(() => {
    prisma = { user: { findMany: jest.fn().mockResolvedValue([]) } };
    service = new UsersService(prisma, {} as any, {} as any);
    jest.clearAllMocks();
  });

  it('pos usage filters by showOnPosPicker scoped to the outlet', async () => {
    await service.findStaff({ branchId: 'br-1', usage: 'pos' });

    const where = prisma.user.findMany.mock.calls[0][0].where;
    const outletBranch = where.OR.find(
      (branch: any) => branch.userBranches?.some?.branchId === 'br-1',
    );
    expect(outletBranch.OR).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          employee: { position: { showOnPosPicker: true } },
        }),
      ]),
    );
    expect(JSON.stringify(where)).not.toContain('showOnSrPicker');
  });

  it('allows global-role candidates for any outlet when position or role is eligible', async () => {
    await service.findStaff({ branchId: 'br-1', usage: 'pos' });

    const where = prisma.user.findMany.mock.calls[0][0].where;
    const globalBranch = where.OR.find((branch: any) =>
      JSON.stringify(branch).includes('SUPERADMIN'),
    );
    expect(globalBranch).toEqual(
      expect.objectContaining({
        userBranches: {
          some: { role: { code: { in: ['SUPERADMIN', 'OWNER'] } } },
        },
      }),
    );
    expect(JSON.stringify(globalBranch)).toContain('OWNER');
    expect(globalBranch.OR).toEqual(
      expect.arrayContaining([
        { employee: { position: { showOnPosPicker: true } } },
        { userBranches: { some: { role: { showOnPos: true } } } },
      ]),
    );
  });

  it('sr usage filters by showOnSrPicker', async () => {
    await service.findStaff({ branchId: 'br-1', usage: 'sr' });

    const where = prisma.user.findMany.mock.calls[0][0].where;
    const outletBranch = where.OR.find(
      (branch: any) => branch.userBranches?.some?.branchId === 'br-1',
    );
    expect(outletBranch.OR).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          employee: { position: { showOnSrPicker: true } },
        }),
      ]),
    );
  });

  it('keeps the no-employee role.showOnPos fallback branch', async () => {
    await service.findStaff({ branchId: 'br-1' });

    const where = prisma.user.findMany.mock.calls[0][0].where;
    const outletBranch = where.OR.find(
      (branch: any) => branch.userBranches?.some?.branchId === 'br-1',
    );
    expect(outletBranch.OR).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          employee: null,
          userBranches: { some: { branchId: 'br-1', role: { showOnPos: true } } },
        }),
      ]),
    );
  });

  it('applies the search text and returns the picker shape', async () => {
    prisma.user.findMany.mockResolvedValueOnce([
      {
        id: 'u1',
        fullName: 'Rina CS',
        email: 'rina@x.id',
        phone: '081',
        employee: { nip: 'NIP-1', position: { name: 'Customer Service' } },
      },
    ]);

    const rows = await service.findStaff({ branchId: 'br-1', search: 'rina' });

    const where = prisma.user.findMany.mock.calls[0][0].where;
    expect(JSON.stringify(where.AND)).toContain('rina');
    expect(rows).toEqual([
      {
        id: 'u1',
        fullName: 'Rina CS',
        email: 'rina@x.id',
        phone: '081',
        nip: 'NIP-1',
        position: 'Customer Service',
      },
    ]);
  });
});

/**
 * Technician picker eligibility: Position.showOnTechnicianPicker, with
 * no-employee fallback to TC role; branch scope and search preserved.
 */
describe('UsersService.findTechnicians', () => {
  let service: UsersService;
  let prisma: any;

  beforeEach(() => {
    prisma = { user: { findMany: jest.fn().mockResolvedValue([]) } };
    service = new UsersService(prisma, {} as any, {} as any);
    jest.clearAllMocks();
  });

  it('filters by showOnTechnicianPicker with TC role fallback even when employee exists', async () => {
    await service.findTechnicians({ branchId: 'br-1' });

    const where = prisma.user.findMany.mock.calls[0][0].where;
    expect(where.isActive).toBe(true);
    expect(where.deletedAt).toBeNull();
    expect(where.userBranches).toEqual({ some: { branchId: 'br-1' } });
    expect(where.OR).toEqual(
      expect.arrayContaining([
        { employee: { position: { showOnTechnicianPicker: true } } },
        {
          userBranches: { some: { role: { code: 'TC' }, branchId: 'br-1' } },
        },
      ]),
    );
    expect(JSON.stringify(where.OR)).not.toContain('"employee":null');
  });

  it('preserves search filter and returns picker shape', async () => {
    prisma.user.findMany.mockResolvedValueOnce([
      {
        id: 'u2',
        fullName: 'Andi Teknisi',
        email: 'andi@x.id',
        phone: '082',
        employee: { nip: 'NIP-2', position: { name: 'STAFF TEKNISI' } },
      },
    ]);

    const rows = await service.findTechnicians({ branchId: 'br-1', search: 'Andi' });

    const where = prisma.user.findMany.mock.calls[0][0].where;
    expect(JSON.stringify(where.AND)).toContain('Andi');
    expect(rows).toEqual([
      {
        id: 'u2',
        fullName: 'Andi Teknisi',
        email: 'andi@x.id',
        phone: '082',
        nip: 'NIP-2',
        position: 'STAFF TEKNISI',
      },
    ]);
  });
});
