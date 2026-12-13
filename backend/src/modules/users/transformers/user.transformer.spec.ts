import { UserTransformer } from './user.transformer';

/**
 * IGDERP-298 follow-up: the payroll NIP lives on employee_code AND is mirrored
 * into nip. The admin employee form loads `employee.nip` from this payload, so
 * omitting it silently blanked the field (and a save then wiped a stored NIP).
 */
describe('UserTransformer employee NIP identity', () => {
  const baseUser: any = {
    id: 'u-1',
    email: 'ayu@igd.local',
    username: null,
    fullName: 'AYU LESTARI',
    phone: '0811',
    profilePhotoUrl: null,
    isActive: true,
    isVerified: true,
    twoFactorEnabled: false,
    canChangePassword: true,
    createdAt: new Date('2026-01-01'),
    updatedAt: new Date('2026-01-01'),
    deletedAt: null,
    userBranches: [],
    employee: {
      id: 'emp-1',
      nip: 'IGD.26-0001',
      branchId: null,
      departmentId: null,
      divisionId: null,
      positionId: null,
      hireDate: null,
      employmentType: 'contract',
      basicSalary: null,
      hourlyRate: null,
      bankAccount: null,
      bankName: null,
      taxId: null,
      bpjsNumber: null,
      isActive: true,
    },
  };

  it('exposes nip on the employee block', () => {
    const out = UserTransformer.transform(baseUser);
    expect(out.employee).toMatchObject({
      nip: 'IGD.26-0001',
    });
  });

  it('returns null nip instead of omitting the key', () => {
    const emp = { ...baseUser.employee, nip: null };
    const out = UserTransformer.transform({ ...baseUser, employee: emp });
    expect(out.employee).toHaveProperty('nip', null);
  });
});
