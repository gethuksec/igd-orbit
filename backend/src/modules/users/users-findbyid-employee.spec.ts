import { UsersService } from './users.service';

/**
 * IGDERP-373 (Karyawan directory fix): GET /users/:id must carry the same
 * employee shape as the list — jabatan (position), outlet (branch), division
 * and active-contract grade. The PWA detail screen reads employee.position /
 * positionDetail / branch; findById used to include only branch+department,
 * so Jabatan always rendered '-'.
 */
describe('UsersService findById — employee directory fields (IGDERP-373)', () => {
  let service: UsersService;
  let prisma: any;

  const adminUser = { id: 'admin-1', roles: ['SUPERADMIN'], branchIds: null };

  const makeUserRow = () => ({
    id: 'u-1',
    email: 'evandri@igd.test',
    username: null,
    fullName: 'EVANDRI AGAZI ADITTIA',
    phone: '0811',
    profilePhotoUrl: null,
    isActive: true,
    isVerified: true,
    twoFactorEnabled: false,
    canChangePassword: true,
    createdAt: new Date(),
    updatedAt: new Date(),
    deletedAt: null,
    userBranches: [
      {
        id: 'ub-1',
        branchId: 'br-1',
        isPrimary: true,
        deniedPermissions: [],
        grantedPermissions: [],
        role: { id: 'r-1', code: 'STAFF', name: 'Staff', isActive: true },
        branch: { id: 'br-1', code: 'BR-001', name: 'IGD Jember' },
      },
    ],
    employee: {
      id: 'emp-1',
      nip: 'IGD.26-0070',
      branchId: 'br-1',
      departmentId: 'dep-1',
      divisionId: 'div-1',
      positionId: 'pos-1',
      position: {
        id: 'pos-1',
        code: 'SALES-EXEC',
        name: 'STAFF SALES EXECUTIVE',
        rank: 6,
        minSalary: 3000000,
        positionGrades: [],
      },
      contracts: [{ grade: { id: 'g-1', code: 'G7', name: 'Grade 7', rank: 7 } }],
      hireDate: new Date('2026-01-05'),
      employmentType: 'full-time',
      basicSalary: 3500000,
      hourlyRate: null,
      bankAccount: null,
      bankName: null,
      taxId: null,
      bpjsNumber: null,
      isActive: true,
      branch: { id: 'br-1', code: 'BR-001', name: 'IGD Jember' },
      department: { id: 'dep-1', name: 'Sales' },
      division: { id: 'div-1', code: 'DIV-S', name: 'Sales Division' },
    },
  });

  beforeEach(() => {
    prisma = { user: { findUnique: jest.fn() } };
    prisma.user.findUnique.mockResolvedValue(makeUserRow());
    service = new UsersService(prisma, {} as any, {} as any);
  });

  it('includes position, division, branch and active contract grade in the query', async () => {
    await service.findById('u-1', adminUser as any);

    expect(prisma.user.findUnique).toHaveBeenCalledTimes(1);
    expect(prisma.user.findUnique.mock.calls[0][0].where).toEqual({
      id: 'u-1',
      deletedAt: null,
    });
    const include = prisma.user.findUnique.mock.calls[0][0].include;
    expect(include.employee.include.position).toBeDefined();
    expect(include.employee.include.position.select.name).toBe(true);
    expect(include.employee.include.division).toBeDefined();
    expect(include.employee.include.branch).toBeDefined();
    expect(include.employee.include.contracts).toBeDefined();
  });

  it('exposes jabatan + outlet + grade on the transformed employee', async () => {
    const result = await service.findById('u-1', adminUser as any);

    expect(result.employee?.position).toBe('STAFF SALES EXECUTIVE');
    expect(result.employee?.positionDetail?.name).toBe('STAFF SALES EXECUTIVE');
    expect(result.employee?.branch).toEqual({
      id: 'br-1',
      code: 'BR-001',
      name: 'IGD Jember',
    });
    expect(result.employee?.division?.name).toBe('Sales Division');
    expect(result.employee?.grade?.code).toBe('G7');
  });

  it('maps a position-less employee to nulls (FE renders "-" fallback)', async () => {
    const row: any = makeUserRow();
    row.employee.positionId = null;
    row.employee.position = null;
    row.employee.branchId = null;
    row.employee.branch = null;
    prisma.user.findUnique.mockResolvedValue(row);

    const result = await service.findById('u-1', adminUser as any);

    expect(result.employee?.position).toBeNull();
    expect(result.employee?.positionDetail).toBeNull();
    expect(result.employee?.branch).toBeNull();
  });
});
