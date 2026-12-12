import { UserTransformer } from './user.transformer';

/**
 * IGDERP-298 follow-up: the payroll NIP lives on employee_code AND is mirrored
 * into nik. The admin employee form loads `employee.nik` from this payload, so
 * omitting it silently blanked the field (and a save then wiped a stored NIK).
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
      employeeCode: 'IGD.26-0001',
      nik: 'IGD.26-0001',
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

  it('exposes nik on the employee block', () => {
    const out = UserTransformer.transform(baseUser);
    expect(out.employee).toMatchObject({
      employeeCode: 'IGD.26-0001',
      nik: 'IGD.26-0001',
    });
  });

  it('returns null nik instead of omitting the key', () => {
    const emp = { ...baseUser.employee, nik: null };
    const out = UserTransformer.transform({ ...baseUser, employee: emp });
    expect(out.employee).toHaveProperty('nik', null);
  });
});
