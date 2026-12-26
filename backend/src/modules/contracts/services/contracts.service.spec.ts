import { Test, TestingModule } from '@nestjs/testing';
import { PrismaService } from '../../../shared/services/prisma.service';
import { PasswordService } from '../../../shared/services/password.service';
import {
  ContractsService,
  resolveTenureAnchor,
  hasActiveContract,
  isStartDateDue,
} from './contracts.service';
import { BadRequestException, ConflictException, Logger, NotFoundException } from '@nestjs/common';

function mockDelegate(extra: any = {}) {
  return {
    findUnique: jest.fn(),
    findFirst: jest.fn(),
    findMany: jest.fn(),
    count: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
    updateMany: jest.fn(async () => ({ count: 0 })),
    delete: jest.fn(),
    findUniqueOrThrow: jest.fn(),
    ...extra,
  };
}

async function boot(overrides: any = {}, redis?: any) {
  const delegates: any = {
    contract: mockDelegate(),
    employee: mockDelegate(),
    workingLocation: mockDelegate(),
    position: mockDelegate(),
    positionGrade: mockDelegate(),
    grade: mockDelegate(),
    division: mockDelegate(),
    department: mockDelegate(),
    branch: mockDelegate(),
    user: mockDelegate(),
    userBranch: mockDelegate(),
    role: mockDelegate(),
    $transaction: jest.fn(),
    ...overrides,
  };
  const passwordService = {
    validatePasswordStrength: jest.fn(() => ({ isValid: true })),
    hashPassword: jest.fn(async () => 'hashed'),
    generateStrongPassword: jest.fn(() => 'Unused#1234'),
  };
  const providers: any[] = [
    ContractsService,
    { provide: PrismaService, useValue: delegates },
    { provide: PasswordService, useValue: passwordService },
  ];
  if (redis) providers.push({ provide: 'REDIS_CLIENT', useValue: redis });
  const module: TestingModule = await Test.createTestingModule({ providers }).compile();
  return { service: module.get(ContractsService), prisma: delegates, passwordService, redis };
}

const EMP = 'emp-1';

describe('ContractsService caps (IGDERP-270)', () => {
  it('rejects a second trial (1x cap)', async () => {
    const { service, prisma }: any = await boot();
    prisma.employee.findUnique.mockResolvedValue({ id: EMP });
    prisma.contract.count.mockResolvedValue(1);
    await expect(
      service.create({ employeeId: EMP, type: 'trial', startDate: '2026-01-05', endDate: '2026-02-04' } as any),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rejects trial longer than 1 month', async () => {
    const { service, prisma }: any = await boot();
    prisma.employee.findUnique.mockResolvedValue({ id: EMP });
    prisma.contract.count.mockResolvedValue(0);
    await expect(
      service.create({ employeeId: EMP, type: 'trial', startDate: '2026-01-05', endDate: '2026-04-05' } as any),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rejects a third PKWT (2x cap)', async () => {
    const { service, prisma }: any = await boot();
    prisma.employee.findUnique.mockResolvedValue({ id: EMP });
    prisma.contract.count.mockResolvedValue(2);
    await expect(
      service.create({ employeeId: EMP, type: 'pkwt', startDate: '2026-01-01', endDate: '2026-12-31' } as any),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rejects PKWT longer than 1 year', async () => {
    const { service, prisma }: any = await boot();
    prisma.employee.findUnique.mockResolvedValue({ id: EMP });
    prisma.contract.count.mockResolvedValue(0);
    await expect(
      service.create({ employeeId: EMP, type: 'pkwt', startDate: '2026-01-01', endDate: '2027-06-30' } as any),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rejects PKWTT with an end date (permanent)', async () => {
    const { service, prisma }: any = await boot();
    prisma.employee.findUnique.mockResolvedValue({ id: EMP });
    prisma.contract.count.mockResolvedValue(0);
    await expect(
      service.create({ employeeId: EMP, type: 'pkwtt', startDate: '2026-01-01', endDate: '2027-01-01' } as any),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rejects a second PKWTT (terminal 1x)', async () => {
    const { service, prisma }: any = await boot();
    prisma.employee.findUnique.mockResolvedValue({ id: EMP });
    prisma.contract.count.mockResolvedValue(1);
    await expect(
      service.create({ employeeId: EMP, type: 'pkwtt', startDate: '2026-01-01' } as any),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rejects probationEndDate on PKWT', async () => {
    const { service }: any = await boot();
    await expect(
      service.create({
        employeeId: EMP,
        type: 'pkwt',
        startDate: '2026-01-01',
        endDate: '2026-12-31',
        probationEndDate: '2026-04-01',
      } as any),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('creates a valid trial with generated number', async () => {
    const { service, prisma }: any = await boot();
    prisma.employee.findUnique.mockResolvedValue({ id: EMP });
    prisma.contract.count.mockResolvedValue(0);
    prisma.contract.findUnique.mockResolvedValue(null);
    prisma.contract.create.mockImplementation(async ({ data }: any) => ({ id: 'c-1', ...data }));
    const res: any = await service.create({
      employeeId: EMP,
      type: 'trial',
      startDate: '2026-01-05',
      endDate: '2026-02-04',
    } as any);
    expect(res.contractNumber).toMatch(/^CTR-\d{6}-[0-9A-F]{6}$/);
    expect(res.changeReason).toBe('initial');
  });

  it('uses a manual contract number when provided', async () => {
    const { service, prisma }: any = await boot();
    prisma.employee.findUnique.mockResolvedValue({ id: EMP });
    prisma.contract.count.mockResolvedValue(0);
    prisma.contract.findUnique.mockResolvedValue(null);
    prisma.contract.create.mockImplementation(async ({ data }: any) => ({ id: 'c-1', ...data }));
    const res: any = await service.create({
      employeeId: EMP,
      type: 'trial',
      startDate: '2026-01-05',
      endDate: '2026-02-04',
      contractNumber: 'CTR-MANUAL-001',
    } as any);
    expect(res.contractNumber).toBe('CTR-MANUAL-001');
  });

  it('rejects a duplicate manual contract number', async () => {
    const { service, prisma }: any = await boot();
    prisma.employee.findUnique.mockResolvedValue({ id: EMP });
    prisma.contract.count.mockResolvedValue(0);
    prisma.contract.findUnique.mockResolvedValue({ id: 'c-taken', contractNumber: 'CTR-MANUAL-001' });
    await expect(
      service.create({
        employeeId: EMP,
        type: 'trial',
        startDate: '2026-01-05',
        endDate: '2026-02-04',
        contractNumber: 'CTR-MANUAL-001',
      } as any),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('persists a grade snapshot when provided', async () => {
    const { service, prisma }: any = await boot();
    prisma.employee.findUnique.mockResolvedValue({ id: EMP });
    prisma.grade.findUnique.mockResolvedValue({ id: '11111111-1111-4111-8111-111111111111', code: 'G3' });
    prisma.contract.count.mockResolvedValue(0);
    prisma.contract.findUnique.mockResolvedValue(null);
    prisma.contract.create.mockImplementation(async ({ data }: any) => ({ id: 'c-1', ...data }));
    const res: any = await service.create({
      employeeId: EMP,
      type: 'pkwt',
      startDate: '2026-01-01',
      endDate: '2026-12-01',
      gradeId: '11111111-1111-4111-8111-111111111111',
    } as any);
    expect(res.gradeId).toBe('11111111-1111-4111-8111-111111111111');
  });

  it('rejects an unknown grade', async () => {
    const { service, prisma }: any = await boot();
    prisma.employee.findUnique.mockResolvedValue({ id: EMP });
    prisma.grade.findUnique.mockResolvedValue(null);
    await expect(
      service.create({
        employeeId: EMP,
        type: 'pkwt',
        startDate: '2026-01-01',
        endDate: '2026-12-01',
        gradeId: 'g-nope',
      } as any),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('marks the previous row renewed on renewal', async () => {
    const { service, prisma }: any = await boot();
    prisma.employee.findUnique.mockResolvedValue({ id: EMP });
    prisma.contract.findUnique.mockImplementation(async ({ where }: any) => {
      if (where.contractNumber) return null;
      return { id: 'c-prev', employeeId: EMP, status: 'active' };
    });
    prisma.contract.count.mockResolvedValue(0);
    prisma.contract.create.mockImplementation(async ({ data }: any) => ({ id: 'c-new', ...data }));
    const res: any = await service.create({
      employeeId: EMP,
      type: 'pkwt',
      startDate: '2026-06-01',
      endDate: '2027-05-31',
      previousContractId: 'c-prev',
    } as any);
    expect(res.changeReason).toBe('renewal');
    expect(prisma.contract.update).toHaveBeenCalledWith({
      where: { id: 'c-prev' },
      data: { status: 'renewed' },
    });
  });
});

describe('ContractsService lifecycle guards (IGDERP-270)', () => {
  it('refuses to edit terminal history rows', async () => {
    const { service, prisma }: any = await boot();
    prisma.contract.findUnique.mockResolvedValue({ id: 'c-1', status: 'expired', type: 'trial' });
    await expect(service.update('c-1', { endDate: '2026-03-01' } as any)).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });

  it('refuses illegal status transitions', async () => {
    const { service, prisma }: any = await boot();
    prisma.contract.findUnique.mockResolvedValue({ id: 'c-1', status: 'draft', type: 'trial' });
    await expect(service.update('c-1', { status: 'expired' } as any)).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });

  it('refuses to delete non-draft rows', async () => {
    const { service, prisma }: any = await boot();
    prisma.contract.findUnique.mockResolvedValue({ id: 'c-1', status: 'active' });
    await expect(service.remove('c-1')).rejects.toBeInstanceOf(BadRequestException);
  });

  it('refuses ref edits on non-draft rows (D2 draft-only guard)', async () => {
    const { service, prisma }: any = await boot();
    prisma.contract.findUnique.mockResolvedValue({ id: 'c-1', status: 'active', type: 'pkwt', employeeId: EMP });
    await expect(service.update('c-1', { positionId: 'pos-x' } as any)).rejects.toBeInstanceOf(
      BadRequestException,
    );
    await expect(service.update('c-1', { gradeId: 'g-x' } as any)).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });

  it('404s unknown contracts', async () => {
    const { service, prisma }: any = await boot();
    prisma.contract.findUnique.mockResolvedValue(null);
    await expect(service.findById('nope')).rejects.toBeInstanceOf(NotFoundException);
  });
});

describe('ContractsService grade pivot (IGDERP-380)', () => {
  const draftCombo = { positionId: 'pos-wh', gradeId: 'g3' };

  function refsOk(prisma: any) {
    prisma.employee.findUnique.mockResolvedValue({ id: EMP });
    prisma.position.findUnique.mockResolvedValue({ id: 'pos-wh', code: 'WH' });
    prisma.grade.findUnique.mockResolvedValue({ id: 'g3', code: 'G3' });
  }

  it('accepts a grade on an active rung at create', async () => {
    const { service, prisma }: any = await boot();
    refsOk(prisma);
    prisma.positionGrade.findFirst.mockResolvedValue({ positionId: 'pos-wh', gradeId: 'g3' });
    prisma.contract.findUnique.mockResolvedValue(null);
    prisma.contract.create.mockImplementation(async ({ data }: any) => ({ id: 'c-1', ...data }));
    const res: any = await service.create({
      employeeId: EMP,
      type: 'pkwt',
      startDate: '2026-01-01',
      endDate: '2026-12-01',
      ...draftCombo,
    } as any);
    expect(res.positionId).toBe('pos-wh');
    expect(res.gradeId).toBe('g3');
  });

  it('rejects a grade outside the active rungs at create', async () => {
    const { service, prisma }: any = await boot();
    refsOk(prisma);
    prisma.positionGrade.findFirst.mockResolvedValue(null);
    await expect(
      service.create({
        employeeId: EMP,
        type: 'pkwt',
        startDate: '2026-01-01',
        endDate: '2026-12-01',
        ...draftCombo,
      } as any),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rejects a draft edit that leaves the pivot on update', async () => {
    const { service, prisma }: any = await boot();
    prisma.employee.findUnique.mockResolvedValue({ id: EMP });
    prisma.contract.findUnique.mockResolvedValue({
      id: 'c-1',
      status: 'draft',
      type: 'pkwt',
      employeeId: EMP,
      positionId: 'pos-wh',
      gradeId: 'g1',
    });
    prisma.position.findUnique.mockResolvedValue({ id: 'pos-mu', code: 'MU' });
    prisma.grade.findUnique.mockResolvedValue({ id: 'g3', code: 'G3' });
    prisma.positionGrade.findFirst.mockResolvedValue(null);
    await expect(
      service.update('c-1', { positionId: 'pos-mu', gradeId: 'g3' } as any),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rejects activation when the grade left the active rungs', async () => {
    const { service, prisma }: any = await boot();
    prisma.contract.findUnique.mockResolvedValue({
      id: 'c-1',
      status: 'draft',
      type: 'pkwt',
      employeeId: EMP,
      startDate: new Date('2026-01-01'),
      endDate: new Date('2026-12-31'),
      positionId: 'pos-wh',
      gradeId: 'g3',
      basicSalary: 3000000,
      contractWorkingLocations: [{ workingLocationId: 'wl-1' }],
      contractBranches: [{ branchId: 'b-1' }],
    });
    prisma.positionGrade.findFirst.mockResolvedValue(null);
    await expect(service.update('c-1', { status: 'active' } as any)).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });
});

describe('Tenure anchor (IGDERP-270)', () => {
  it('returns the earliest start of an unbroken chain', async () => {
    const prisma: any = {
      contract: {
        findMany: jest.fn(async () => [
          { startDate: new Date('2026-06-01'), endDate: new Date('2027-05-31') },
          { startDate: new Date('2025-06-01'), endDate: new Date('2026-05-31') },
          { startDate: new Date('2025-02-01'), endDate: new Date('2025-05-31') },
        ]),
      },
    };
    const anchor = await resolveTenureAnchor(prisma, EMP, new Date('2025-02-01'));
    expect(anchor?.toISOString()).toBe(new Date('2025-02-01').toISOString());
  });

  it('resets only on a real service gap', async () => {
    const prisma: any = {
      contract: {
        findMany: jest.fn(async () => [
          { startDate: new Date('2026-06-01'), endDate: new Date('2027-05-31') },
          // gap: previous row ended 2024, new chain starts 2026
          { startDate: new Date('2023-01-01'), endDate: new Date('2024-12-31') },
        ]),
      },
    };
    const anchor = await resolveTenureAnchor(prisma, EMP, null);
    expect(anchor?.toISOString()).toBe(new Date('2026-06-01').toISOString());
  });

  it('falls back to hireDate with no contracts', async () => {
    const prisma: any = { contract: { findMany: jest.fn(async () => []) } };
    const anchor = await resolveTenureAnchor(prisma, EMP, new Date('2024-03-01'));
    expect(anchor?.toISOString()).toBe(new Date('2024-03-01').toISOString());
  });

  it('falls back to hireDate when the delegate predates contracts', async () => {
    const anchor = await resolveTenureAnchor({} as any, EMP, new Date('2024-03-01'));
    expect(anchor?.toISOString()).toBe(new Date('2024-03-01').toISOString());
  });
});

describe('hasActiveContract (IGDERP-270 login gate)', () => {
  it('finds a covering active contract', async () => {
    const prisma: any = { contract: { findFirst: jest.fn(async () => ({ id: 'c-1' })) } };
    await expect(hasActiveContract(prisma, EMP)).resolves.toBe(true);
    const where = prisma.contract.findFirst.mock.calls[0][0].where;
    expect(where.status).toBe('active');
    expect(where.OR).toEqual([{ endDate: null }, { endDate: { gte: expect.any(Date) } }]);
  });

  it('returns false with no covering contract', async () => {
    const prisma: any = { contract: { findFirst: jest.fn(async () => null) } };
    await expect(hasActiveContract(prisma, EMP)).resolves.toBe(false);
  });
});

describe('ContractsService intake (IGDERP-270)', () => {
  function txBoot() {
    const tx: any = {
      user: mockDelegate(),
      employee: mockDelegate(),
      contract: mockDelegate(),
      userBranch: { create: jest.fn() },
    };
    return tx;
  }

  it('writes user + employee + contract + branches in one transaction', async () => {
    const tx = txBoot();
    const { service, prisma }: any = await boot({
      $transaction: jest.fn(async (cb: any) => cb(tx)),
    } as any);
    prisma.user.findUnique.mockResolvedValue(null);
    prisma.position.findUnique.mockResolvedValue({
      id: 'pos-1',
      isActive: true,
      defaultRoleId: 'role-cashier',
      divisionId: null,
    });
    prisma.role.findUnique.mockResolvedValue({ id: 'role-cashier', isActive: true });
    prisma.branch.findMany.mockResolvedValue([{ id: 'b-1', isActive: true }]);
    prisma.contract.findUnique.mockResolvedValue(null);
    prisma.employee.findFirst.mockResolvedValue(null);
    tx.user.create.mockImplementation(async ({ data }: any) => ({ id: 'u-1', ...data }));
    tx.employee.findUniqueOrThrow.mockImplementation(async () => ({ id: 'emp-9', userId: 'u-1' }));
    tx.contract.create.mockImplementation(async ({ data }: any) => ({ id: 'c-9', ...data }));
    tx.user.findUniqueOrThrow.mockImplementation(async () => ({ id: 'u-1' }));

    const res: any = await service.intake({
      fullName: 'Eka Putri',
      nip: 'IGD.26-0001',
      email: 'eka@igdgroup.com',
      type: 'trial',
      startDate: '2026-12-01',
      endDate: '2026-12-31',
      positionId: 'pos-1',
      branchIds: ['b-1'],
    } as any);
    // IGDERP-298 (C): the typed NIP is the employee number — nothing invented.
    expect(tx.employee.create.mock.calls[0][0].data.nip).toBe('IGD.26-0001');
    // First-login flow: unusable hash + must-change flag, no HR password.
    expect(tx.user.create.mock.calls[0][0].data).toMatchObject({
      email: 'eka@igdgroup.com',
      passwordHash: 'hashed',
      mustChangePassword: true,
    });

    expect(res.id).toBe('u-1');
    expect(tx.contract.create).toHaveBeenCalled();
    const contractData = tx.contract.create.mock.calls[0][0].data;
    expect(contractData.status).toBe('active');
    expect(contractData.changeReason).toBe('initial');
    expect(contractData.contractBranches.create).toEqual([{ branchId: 'b-1', isPrimary: true }]);
    expect(tx.userBranch.create).toHaveBeenCalledWith({
      data: { userId: 'u-1', roleId: 'role-cashier', branchId: 'b-1', isPrimary: true },
    });
  });

  it('requires a role when the position suggests none', async () => {
    const { service, prisma }: any = await boot();
    prisma.user.findUnique.mockResolvedValue(null);
    prisma.position.findUnique.mockResolvedValue({
      id: 'pos-2',
      isActive: true,
      defaultRoleId: null,
      divisionId: null,
    });
    await expect(
      service.intake({
        fullName: 'X',
        nip: 'IGD.26-0002',
        email: 'x@igdgroup.com',
        type: 'trial',
        startDate: '2026-12-01',
        endDate: '2026-12-31',
        positionId: 'pos-2',
      } as any),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('accepts intake without a NIP (null until HR fills it)', async () => {
    const tx = txBoot();
    const { service, prisma }: any = await boot({
      $transaction: jest.fn(async (cb: any) => cb(tx)),
    } as any);
    prisma.user.findUnique.mockResolvedValue(null);
    prisma.employee.findUnique.mockResolvedValue(null);
    prisma.contract.findUnique.mockResolvedValue(null);
    prisma.position.findUnique.mockResolvedValue({
      id: 'pos-1',
      isActive: true,
      defaultRoleId: 'role-cashier',
      divisionId: null,
    });
    prisma.role.findUnique.mockResolvedValue({ id: 'role-cashier', isActive: true });
    prisma.branch.findMany.mockResolvedValue([{ id: 'b-1', isActive: true }]);
    tx.user.create.mockImplementation(async ({ data }: any) => ({ id: 'u-1', ...data }));
    tx.employee.findUniqueOrThrow.mockImplementation(async () => ({ id: 'emp-9', userId: 'u-1' }));
    tx.contract.create.mockImplementation(async ({ data }: any) => ({ id: 'c-9', ...data }));
    tx.user.findUniqueOrThrow.mockImplementation(async () => ({ id: 'u-1' }));
    const res: any = await service.intake({
      fullName: 'Tanpa NIP',
      email: 'nonip@igdgroup.com',
      type: 'trial',
      startDate: '2026-12-01',
      endDate: '2026-12-31',
      positionId: 'pos-1',
      branchIds: ['b-1'],
    } as any);
    expect(prisma.employee.findUnique).not.toHaveBeenCalled();
    expect(tx.employee.create.mock.calls[0][0].data.nip).toBeNull();
    expect(tx.user.create.mock.calls[0][0].data.mustChangePassword).toBe(true);
    expect(res).toBeDefined();
  });

  it('multi-branch intake creates all ContractBranch rows but UserBranch only for primary', async () => {
    const tx = txBoot();
    const { service, prisma }: any = await boot({
      $transaction: jest.fn(async (cb: any) => cb(tx)),
    } as any);
    prisma.user.findUnique.mockResolvedValue(null);
    prisma.position.findUnique.mockResolvedValue({
      id: 'pos-1',
      isActive: true,
      defaultRoleId: 'role-cashier',
      divisionId: null,
    });
    prisma.role.findUnique.mockResolvedValue({ id: 'role-cashier', isActive: true });
    prisma.branch.findMany.mockResolvedValue([
      { id: 'b-1', isActive: true },
      { id: 'b-2', isActive: true },
    ]);
    tx.user.create.mockImplementation(async ({ data }: any) => ({ id: 'u-1', ...data }));
    tx.employee.findUniqueOrThrow.mockImplementation(async () => ({ id: 'emp-9', userId: 'u-1' }));
    tx.contract.create.mockImplementation(async ({ data }: any) => ({ id: 'c-9', ...data }));
    tx.user.findUniqueOrThrow.mockImplementation(async () => ({ id: 'u-1' }));

    await service.intake({
      fullName: 'Eka Putri',
      email: 'eka@igdgroup.com',
      type: 'trial',
      startDate: '2026-12-01',
      endDate: '2026-12-31',
      positionId: 'pos-1',
      branchIds: ['b-1', 'b-2'],
      primaryBranchId: 'b-1',
    } as any);

    const contractData = tx.contract.create.mock.calls[0][0].data;
    expect(contractData.contractBranches.create).toEqual([
      { branchId: 'b-1', isPrimary: true },
      { branchId: 'b-2', isPrimary: false },
    ]);
    expect(tx.userBranch.create).toHaveBeenCalledTimes(1);
    expect(tx.userBranch.create).toHaveBeenCalledWith({
      data: { userId: 'u-1', roleId: 'role-cashier', branchId: 'b-1', isPrimary: true },
    });
  });

  it('multi-branch intake grants access only to explicit accessBranchIds', async () => {
    const tx = txBoot();
    const { service, prisma }: any = await boot({
      $transaction: jest.fn(async (cb: any) => cb(tx)),
    } as any);
    prisma.user.findUnique.mockResolvedValue(null);
    prisma.position.findUnique.mockResolvedValue({
      id: 'pos-1',
      isActive: true,
      defaultRoleId: 'role-cashier',
      divisionId: null,
    });
    prisma.role.findUnique.mockResolvedValue({ id: 'role-cashier', isActive: true });
    prisma.branch.findMany.mockResolvedValue([
      { id: 'b-1', isActive: true },
      { id: 'b-2', isActive: true },
    ]);
    tx.user.create.mockImplementation(async ({ data }: any) => ({ id: 'u-1', ...data }));
    tx.employee.findUniqueOrThrow.mockImplementation(async () => ({ id: 'emp-9', userId: 'u-1' }));
    tx.contract.create.mockImplementation(async ({ data }: any) => ({ id: 'c-9', ...data }));
    tx.user.findUniqueOrThrow.mockImplementation(async () => ({ id: 'u-1' }));

    await service.intake({
      fullName: 'Eka Putri',
      email: 'eka@igdgroup.com',
      type: 'trial',
      startDate: '2026-12-01',
      endDate: '2026-12-31',
      positionId: 'pos-1',
      branchIds: ['b-1', 'b-2'],
      primaryBranchId: 'b-1',
      accessBranchIds: ['b-2'],
    } as any);

    const contractData = tx.contract.create.mock.calls[0][0].data;
    expect(contractData.contractBranches.create).toEqual([
      { branchId: 'b-1', isPrimary: true },
      { branchId: 'b-2', isPrimary: false },
    ]);
    expect(tx.userBranch.create).toHaveBeenCalledTimes(1);
    expect(tx.userBranch.create).toHaveBeenCalledWith({
      data: { userId: 'u-1', roleId: 'role-cashier', branchId: 'b-2', isPrimary: false },
    });
  });

  it('rejects accessBranchIds outside branchIds', async () => {
    const { service, prisma }: any = await boot();
    prisma.user.findUnique.mockResolvedValue(null);
    prisma.position.findUnique.mockResolvedValue({
      id: 'pos-1',
      isActive: true,
      defaultRoleId: 'role-cashier',
      divisionId: null,
    });
    prisma.role.findUnique.mockResolvedValue({ id: 'role-cashier', isActive: true });
    prisma.branch.findMany.mockResolvedValue([{ id: 'b-1', isActive: true }]);

    await expect(
      service.intake({
        fullName: 'Eka Putri',
        email: 'eka@igdgroup.com',
        type: 'trial',
        startDate: '2026-12-01',
        endDate: '2026-12-31',
        positionId: 'pos-1',
        branchIds: ['b-1'],
        primaryBranchId: 'b-1',
        accessBranchIds: ['b-2'],
      } as any),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('rejects duplicate email', async () => {
    const { service, prisma }: any = await boot();
    prisma.user.findUnique.mockResolvedValue({ id: 'taken' });
    await expect(
      service.intake({ fullName: 'X', email: 'x@igdgroup.com', type: 'trial', startDate: '2026-12-01', endDate: '2026-12-31' } as any),
    ).rejects.toBeInstanceOf(ConflictException);
  });
});

describe('ContractsService intakeFromImport NIP identity (IGDERP-298)', () => {
  function txBoot() {
    const tx: any = {
      user: mockDelegate(),
      employee: mockDelegate(),
      contract: mockDelegate(),
      userBranch: mockDelegate(),
    };
    return tx;
  }

  const dto = {
    fullName: 'AYU LESTARI',
    email: 'ayu@igd.local',
    phone: '0811',
    nip: 'IGD.26-0001',
    education: 'S1',
    familyStatus: 'K-2',
    type: 'trial',
    startDate: '2026-11-14',
    endDate: '2026-12-13',
    branchIds: [],
    passwordHash: 'hashed',
  } as any;

  it('stores the payroll NIP in both nip and nip', async () => {
    const tx = txBoot();
    const { service, prisma }: any = await boot({
      $transaction: jest.fn(async (cb: any) => cb(tx)),
    } as any);
    prisma.user.findUnique.mockResolvedValue(null); // email free
    prisma.employee.findUnique.mockResolvedValue(null); // code + nip both free
    prisma.contract.findUnique.mockResolvedValue(null); // number free
    tx.user.create.mockImplementation(async ({ data }: any) => ({ id: 'u-1', ...data }));
    tx.employee.create.mockImplementation(async ({ data }: any) => ({ id: 'emp-9', ...data }));
    tx.employee.findUniqueOrThrow.mockResolvedValue({ id: 'emp-9', userId: 'u-1' });
    tx.contract.create.mockImplementation(async ({ data }: any) => ({ id: 'c-9', ...data }));

    await service.intakeFromImport(dto);

    const empData = tx.employee.create.mock.calls[0][0].data;
    expect(empData.nip).toBe('IGD.26-0001');
    expect(empData.nip).toBe('IGD.26-0001');
    // The import never rewrites HR-entered identity: NIP conflict aborts intake.
    expect(prisma.employee.findUnique).toHaveBeenCalledWith({ where: { nip: 'IGD.26-0001' } });
  });

  it('multi-branch import creates all ContractBranch rows but UserBranch only for primary', async () => {
    const tx = txBoot();
    const { service, prisma }: any = await boot({
      $transaction: jest.fn(async (cb: any) => cb(tx)),
    } as any);
    prisma.user.findUnique.mockResolvedValue(null);
    prisma.employee.findUnique.mockResolvedValue(null);
    prisma.position.findUnique.mockResolvedValue({
      id: 'pos-1',
      isActive: true,
      defaultRoleId: 'role-cashier',
    });
    prisma.branch.findMany.mockResolvedValue([
      { id: 'b-1', isActive: true },
      { id: 'b-2', isActive: true },
    ]);
    tx.user.create.mockImplementation(async ({ data }: any) => ({ id: 'u-1', ...data }));
    tx.employee.create.mockImplementation(async ({ data }: any) => ({ id: 'emp-9', ...data }));
    tx.employee.findUniqueOrThrow.mockResolvedValue({ id: 'emp-9', userId: 'u-1' });
    tx.contract.create.mockImplementation(async ({ data }: any) => ({ id: 'c-9', ...data }));

    await service.intakeFromImport({
      ...dto,
      positionId: 'pos-1',
      branchIds: ['b-1', 'b-2'],
      primaryBranchId: 'b-1',
    });

    const contractData = tx.contract.create.mock.calls[0][0].data;
    expect(contractData.contractBranches.create).toEqual([
      { branchId: 'b-1', isPrimary: true },
      { branchId: 'b-2', isPrimary: false },
    ]);
    expect(tx.userBranch.create).toHaveBeenCalledTimes(1);
    expect(tx.userBranch.create).toHaveBeenCalledWith({
      data: { userId: 'u-1', roleId: 'role-cashier', branchId: 'b-1', isPrimary: true },
    });
  });

  it('rejects a NIP already used as another employee NIP', async () => {
    const tx = txBoot();
    const { service, prisma }: any = await boot({
      $transaction: jest.fn(async (cb: any) => cb(tx)),
    } as any);
    prisma.user.findUnique.mockResolvedValue(null);
    prisma.employee.findUnique.mockImplementation(async (a: any) =>
      a.where.nip ? { id: 'emp-other' } : null,
    );

    await expect(service.intakeFromImport(dto)).rejects.toBeInstanceOf(ConflictException);
  });
});

describe('isStartDateDue (draft auto-activation)', () => {
  it('compares YYYY-MM-DD date keys in Asia/Jakarta', () => {
    // 17:00 UTC = 00:00 next day in Jakarta.
    expect(isStartDateDue('2026-12-24', new Date('2026-12-23T17:00:00Z'))).toBe(true);
    expect(isStartDateDue('2026-12-24', new Date('2026-12-23T16:59:59Z'))).toBe(false);
    expect(isStartDateDue('2026-12-20', new Date('2026-12-23T17:00:00Z'))).toBe(true);
  });
});

describe('ContractsService draft auto-activation', () => {
  function completeDraft(over: any = {}) {
    return {
      id: 'c-draft',
      status: 'draft',
      employeeId: EMP,
      type: 'pkwt',
      startDate: new Date('2099-01-01'),
      endDate: new Date('2099-12-01'),
      positionId: 'pos-wh',
      gradeId: 'g3',
      basicSalary: 3000000,
      contractWorkingLocations: [{ workingLocationId: 'wl-1' }],
      contractBranches: [{ branchId: 'b-1' }],
      ...over,
    };
  }

  function stubActivation(prisma: any, existing: any, prev: any = null, otherActive: any = null) {
    prisma.contract.findUnique.mockResolvedValue(existing);
    prisma.contract.count.mockResolvedValue(0);
    prisma.positionGrade.findFirst.mockResolvedValue({ positionId: 'pos-wh', gradeId: 'g3' });
    const tx: any = {
      contractWorkingLocation: mockDelegate(),
      contractBranch: mockDelegate(),
      contract: {
        ...mockDelegate(),
        findFirst: jest.fn(async (args: any) => {
          if (args?.where?.status === 'active') {
            return otherActive ?? (prev?.status === 'active' ? prev : null);
          }
          return prev;
        }),
        update: jest.fn(async (a: any) => ({ id: a.where.id, ...a.data })),
      },
    };
    prisma.$transaction.mockImplementation(async (cb: any) => cb(tx));
    return tx;
  }

  it('keeps a future draft as draft when startDate is edited', async () => {
    const { service, prisma }: any = await boot();
    const existing = completeDraft({ endDate: new Date('2099-12-01') });
    prisma.contract.findUnique.mockResolvedValue(existing);
    prisma.contract.count.mockResolvedValue(0);
    prisma.contract.update.mockImplementation(async (a: any) => ({ ...existing, ...a.data }));

    const res: any = await service.update('c-draft', { startDate: '2099-02-01' } as any);

    expect(res.status).toBe('draft');
    expect(prisma.contract.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'c-draft' },
        data: expect.objectContaining({ startDate: new Date('2099-02-01') }),
      }),
    );
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('auto-activates a draft when the edited start date is in the past', async () => {
    const { service, prisma }: any = await boot();
    const existing = completeDraft({ endDate: new Date('2020-12-01') });
    const tx = stubActivation(prisma, existing);

    const res: any = await service.update('c-draft', { startDate: '2020-01-01' } as any);

    expect(res.status).toBe('active');
    expect(tx.contract.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ startDate: { lte: new Date('2020-01-01') } }),
      }),
    );
    expect(tx.contract.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'c-draft' },
        data: expect.objectContaining({
          startDate: new Date('2020-01-01'),
          status: 'active',
          changeReason: 'initial',
        }),
      }),
    );
  });

  it('auto-activates a draft when the effective start date is today in Asia/Jakarta', async () => {
    jest.useFakeTimers().setSystemTime(new Date('2026-12-23T18:00:00Z')); // 2026-12-24 01:00 WIB
    try {
      const { service, prisma }: any = await boot();
      const existing = completeDraft({ endDate: new Date('2027-06-30') });
      stubActivation(prisma, existing);

      const res: any = await service.update('c-draft', { startDate: '2026-12-24' } as any);

      expect(res.status).toBe('active');
    } finally {
      jest.useRealTimers();
    }
  });

  it('activates a draft with branches and empty working locations', async () => {
    const { service, prisma }: any = await boot();
    const existing = completeDraft({
      startDate: new Date('2020-01-01'),
      endDate: new Date('2020-12-01'),
      contractWorkingLocations: [],
      contractBranches: [{ branchId: 'b-1' }],
    });
    prisma.contract.findUnique.mockResolvedValue(existing);
    prisma.contract.count.mockResolvedValue(0);
    prisma.employee.findUnique.mockResolvedValue({ id: EMP });
    prisma.branch.findMany.mockResolvedValue([{ id: 'b-1', isActive: true }]);
    prisma.positionGrade.findFirst.mockResolvedValue({ positionId: 'pos-wh', gradeId: 'g3' });
    const tx: any = {
      contractWorkingLocation: mockDelegate({ deleteMany: jest.fn(), createMany: jest.fn() }),
      contractBranch: mockDelegate({ deleteMany: jest.fn(), createMany: jest.fn() }),
      contract: {
        ...mockDelegate(),
        findFirst: jest.fn(async () => null),
        update: jest.fn(async (a: any) => ({ id: a.where.id, ...a.data })),
      },
    };
    prisma.$transaction.mockImplementation(async (cb: any) => cb(tx));

    const res: any = await service.update('c-draft', {
      status: 'active',
      branchIds: ['b-1'],
      primaryBranchId: 'b-1',
      workingLocationIds: [],
    } as any);

    expect(res.status).toBe('active');
    expect(tx.contractWorkingLocation.deleteMany).toHaveBeenCalledWith({
      where: { contractId: 'c-draft' },
    });
    expect(tx.contractWorkingLocation.createMany).not.toHaveBeenCalled();
    expect(tx.contractBranch.createMany).toHaveBeenCalledWith({
      data: [{ contractId: 'c-draft', branchId: 'b-1', isPrimary: true }],
    });
  });

  it('rejects activation when a required field is missing and writes nothing', async () => {
    const { service, prisma }: any = await boot();
    const existing = completeDraft({ startDate: new Date('2020-01-01'), endDate: new Date('2020-12-01'), basicSalary: null });
    prisma.contract.findUnique.mockResolvedValue(existing);

    await expect(service.update('c-draft', { status: 'active' } as any)).rejects.toBeInstanceOf(
      BadRequestException,
    );
    expect(prisma.contract.update).not.toHaveBeenCalled();
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('rejects startDate edits on non-draft contracts', async () => {
    const { service, prisma }: any = await boot();
    prisma.contract.findUnique.mockResolvedValue(
      completeDraft({ status: 'active', startDate: new Date('2026-01-01'), endDate: new Date('2026-12-01') }),
    );

    await expect(
      service.update('c-draft', { startDate: '2026-02-01' } as any),
    ).rejects.toThrow(/Only drafts can edit start date/);
    expect(prisma.contract.update).not.toHaveBeenCalled();
  });

  it('revalidates caps against a new effective startDate', async () => {
    const { service, prisma }: any = await boot();
    const existing = completeDraft({
      startDate: new Date('2026-01-01'),
      endDate: new Date('2026-12-01'),
    });
    prisma.contract.findUnique.mockResolvedValue(existing);
    prisma.contract.count.mockResolvedValue(0);

    await expect(
      service.update('c-draft', { startDate: '2025-01-01' } as any),
    ).rejects.toThrow(/exceeds the 12-month cap/);
    expect(prisma.contract.update).not.toHaveBeenCalled();
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('chain-links and renews the previous active contract on auto-activation', async () => {
    const { service, prisma }: any = await boot();
    const existing = completeDraft({
      startDate: new Date('2020-01-01'),
      endDate: new Date('2020-12-01'),
    });
    const tx = stubActivation(prisma, existing, { id: 'c-prev', status: 'active' });

    const res: any = await service.update('c-draft', {} as any);

    expect(res.status).toBe('active');
    expect(res.previousContractId).toBe('c-prev');
    expect(res.changeReason).toBe('renewal');
    expect(tx.contract.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          employeeId: EMP,
          id: { not: 'c-draft' },
          status: { not: 'draft' },
          startDate: { lte: new Date('2020-01-01') },
        }),
      }),
    );
    expect(tx.contract.update).toHaveBeenCalledWith({
      where: { id: 'c-prev' },
      data: { status: 'renewed' },
    });
  });

  it('flips the previous active contract before setting this row active', async () => {
    const { service, prisma }: any = await boot();
    const existing = completeDraft({
      startDate: new Date('2020-01-01'),
      endDate: new Date('2020-12-01'),
    });
    const tx = stubActivation(prisma, existing, { id: 'c-prev', status: 'active' });

    const res: any = await service.update('c-draft', { status: 'active' } as any);

    expect(res.status).toBe('active');
    const calls = tx.contract.update.mock.calls;
    const prevIdx = calls.findIndex((call: any) => call[0].where.id === 'c-prev');
    const rowIdx = calls.findIndex((call: any) => call[0].where.id === 'c-draft');
    expect(prevIdx).toBeGreaterThanOrEqual(0);
    expect(rowIdx).toBeGreaterThan(prevIdx);
    expect(tx.contract.update.mock.invocationCallOrder[prevIdx]).toBeLessThan(
      tx.contract.update.mock.invocationCallOrder[rowIdx],
    );
  });

  it('rejects activation when another unrelated active contract exists', async () => {
    const { service, prisma }: any = await boot();
    const existing = completeDraft({
      startDate: new Date('2020-01-01'),
      endDate: new Date('2020-12-01'),
    });
    const tx = stubActivation(
      prisma,
      existing,
      { id: 'c-prev', status: 'expired' },
      { id: 'c-other-active', status: 'active' },
    );

    await expect(service.update('c-draft', { status: 'active' } as any)).rejects.toThrow(
      'Karyawan sudah memiliki kontrak aktif lain',
    );
    expect(tx.contract.update).not.toHaveBeenCalled();
  });

  it('activateDueDrafts ignores future drafts, skips incomplete ones and activates due complete drafts', async () => {
    const warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    try {
      const { service, prisma }: any = await boot();
      const future = completeDraft({
        id: 'c-future',
        startDate: new Date('2099-01-01'),
        endDate: new Date('2099-12-01'),
      });
      const incomplete = completeDraft({
        id: 'c-incomplete',
        startDate: new Date('2020-01-01'),
        endDate: new Date('2020-12-01'),
        positionId: null,
      });
      const complete = completeDraft({
        id: 'c-complete',
        startDate: new Date('2020-02-01'),
        endDate: new Date('2020-12-01'),
      });
      prisma.contract.findMany.mockResolvedValue([
        { id: future.id, startDate: future.startDate },
        { id: incomplete.id, startDate: incomplete.startDate },
        { id: complete.id, startDate: complete.startDate },
      ]);
      prisma.contract.findUnique.mockImplementation(async (a: any) => {
        if (a.where.id === future.id) return future;
        if (a.where.id === incomplete.id) return incomplete;
        if (a.where.id === complete.id) return complete;
        return null;
      });
      prisma.contract.count.mockResolvedValue(0);
      prisma.positionGrade.findFirst.mockResolvedValue({ positionId: 'pos-wh', gradeId: 'g3' });
      const tx: any = {
        contractWorkingLocation: mockDelegate(),
        contractBranch: mockDelegate(),
        contract: {
          ...mockDelegate(),
          findFirst: jest.fn(async () => null),
          update: jest.fn(async (a: any) => ({ id: a.where.id, ...a.data })),
        },
      };
      prisma.$transaction.mockImplementation(async (cb: any) => cb(tx));

      const res = await service.activateDueDrafts(new Date('2026-12-23T12:00:00Z'));

      expect(res).toEqual({ checked: 2, activated: 1, skipped: 1 });
      expect(prisma.contract.findMany).toHaveBeenCalledWith({
        where: { status: 'draft' },
        select: { id: true, startDate: true },
      });
      expect(prisma.contract.findUnique).not.toHaveBeenCalledWith(
        expect.objectContaining({ where: { id: 'c-future' } }),
      );
      expect(warn).toHaveBeenCalledWith(expect.stringContaining('c-incomplete'));
      expect(tx.contract.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'c-complete' },
          data: expect.objectContaining({ status: 'active' }),
        }),
      );
    } finally {
      warn.mockRestore();
    }
  });
});

describe('ContractsService single draft/active invariant', () => {
  function firstByStatus(rows: Record<string, any>) {
    return jest.fn(async (args: any) => rows[args?.where?.status] ?? null);
  }

  it('rejects creating a second draft when the employee already has a draft', async () => {
    const { service, prisma }: any = await boot();
    prisma.employee.findUnique.mockResolvedValue({ id: EMP });
    prisma.contract.findFirst.mockImplementation(
      firstByStatus({ draft: { id: 'c-draft', status: 'draft' } }),
    );

    await expect(
      service.create({
        employeeId: EMP,
        type: 'trial',
        startDate: '2026-01-05',
        endDate: '2026-02-04',
      } as any),
    ).rejects.toThrow(
      'Karyawan sudah memiliki draft kontrak — edit atau aktifkan draft tersebut terlebih dahulu',
    );
    expect(prisma.contract.create).not.toHaveBeenCalled();
  });

  it('rejects creating a contract when the employee has any active contract', async () => {
    const { service, prisma }: any = await boot();
    prisma.employee.findUnique.mockResolvedValue({ id: EMP });
    prisma.contract.findFirst.mockImplementation(
      firstByStatus({ active: { id: 'c-active', status: 'active' } }),
    );

    await expect(
      service.create({
        employeeId: EMP,
        type: 'pkwt',
        startDate: '2026-01-01',
        endDate: '2026-12-31',
      } as any),
    ).rejects.toThrow('Karyawan sudah memiliki kontrak aktif');
    expect(prisma.contract.create).not.toHaveBeenCalled();
  });

  it('renews the previous active contract before creating a new active row', async () => {
    const tx: any = {
      contract: {
        update: jest.fn(async () => ({ id: 'c-prev', status: 'renewed' })),
        create: jest.fn(async ({ data }: any) => ({ id: 'c-new', ...data })),
      },
    };
    const { service, prisma }: any = await boot({
      $transaction: jest.fn(async (cb: any) => cb(tx)),
    });
    prisma.employee.findUnique.mockResolvedValue({ id: EMP });
    prisma.contract.findUnique.mockImplementation(async (args: any) => {
      if (args.where?.id === 'c-prev') return { id: 'c-prev', employeeId: EMP, status: 'active' };
      if (args.where?.contractNumber) return null;
      return null;
    });
    prisma.contract.findFirst.mockImplementation(
      firstByStatus({ active: { id: 'c-prev', status: 'active' } }),
    );
    prisma.contract.count.mockResolvedValue(0);

    const res: any = await service.create({
      employeeId: EMP,
      type: 'pkwt',
      startDate: '2026-06-01',
      endDate: '2027-05-31',
      previousContractId: 'c-prev',
      status: 'active',
    } as any);

    expect(res.id).toBe('c-new');
    expect(tx.contract.update).toHaveBeenCalledWith({
      where: { id: 'c-prev' },
      data: { status: 'renewed' },
    });
    expect(tx.contract.update.mock.invocationCallOrder[0]).toBeLessThan(
      tx.contract.create.mock.invocationCallOrder[0],
    );
    expect(prisma.contract.create).not.toHaveBeenCalled();
  });

  describe('refreshDraftFromImport', () => {
    function draftRow(over: any = {}) {
      return {
        id: 'c-draft',
        status: 'draft',
        employeeId: EMP,
        type: 'pkwt',
        startDate: new Date('2020-01-01'),
        endDate: new Date('2020-12-01'),
        basicSalary: 1000000,
        positionId: 'pos-old',
        gradeId: 'g-old',
        divisionId: 'div-old',
        departmentId: 'dept-old',
        contractNumber: 'CTR-EXIST',
        ...over,
      };
    }

    function refreshTx(existing: any) {
      return {
        contractBranch: {
          deleteMany: jest.fn(async () => ({ count: 1 })),
          createMany: jest.fn(async () => ({ count: 2 })),
        },
        contract: {
          update: jest.fn(async ({ data }: any) => ({ ...existing, ...data })),
        },
      };
    }

    it('updates fields/branches, keeps draft, skips caps and never auto-activates', async () => {
      const existing = draftRow();
      const tx = refreshTx(existing);
      const { service, prisma }: any = await boot({
        $transaction: jest.fn(async (cb: any) => cb(tx)),
      });
      prisma.contract.findUnique.mockResolvedValue(existing);
      prisma.employee.findUnique.mockResolvedValue({ id: EMP });
      prisma.position.findUnique.mockResolvedValue({ id: 'pos-new' });
      prisma.grade.findUnique.mockResolvedValue({ id: 'g-new' });
      prisma.division.findUnique.mockResolvedValue({ id: 'div-new' });
      prisma.department.findUnique.mockResolvedValue({ id: 'dept-new' });
      prisma.branch.findMany.mockResolvedValue([
        { id: 'b-1', isActive: true },
        { id: 'b-2', isActive: true },
      ]);
      prisma.positionGrade.findFirst.mockResolvedValue({ positionId: 'pos-new', gradeId: 'g-new' });

      const res: any = await service.refreshDraftFromImport('c-draft', {
        type: 'pkwt',
        startDate: '2020-01-01',
        endDate: '2027-12-31', // >12mo would fail caps if checked
        basicSalary: 5000000,
        positionId: 'pos-new',
        gradeId: 'g-new',
        divisionId: 'div-new',
        departmentId: 'dept-new',
        branchIds: ['b-1', 'b-2'],
        primaryBranchId: 'b-2',
      } as any);

      expect(res.status).toBe('draft');
      expect(res.contractNumber).toBe('CTR-EXIST');
      expect(res.type).toBe('pkwt');
      expect(res.startDate).toEqual(new Date('2020-01-01'));
      expect(res.endDate).toEqual(new Date('2027-12-31'));
      expect(res.basicSalary.toString()).toBe('5000000');
      expect(res.positionId).toBe('pos-new');
      expect(res.gradeId).toBe('g-new');
      expect(res.divisionId).toBe('div-new');
      expect(res.departmentId).toBe('dept-new');
      expect(res.changeReason).toBe('initial');
      expect(prisma.contract.count).not.toHaveBeenCalled();
      expect(prisma.contract.update).not.toHaveBeenCalled();

      const updateArgs = tx.contract.update.mock.calls[0][0];
      expect(updateArgs.where).toEqual({ id: 'c-draft' });
      expect(updateArgs.data).toMatchObject({
        type: 'pkwt',
        startDate: new Date('2020-01-01'),
        endDate: new Date('2027-12-31'),
        positionId: 'pos-new',
        gradeId: 'g-new',
        divisionId: 'div-new',
        departmentId: 'dept-new',
        changeReason: 'initial',
      });
      expect(updateArgs.data).not.toHaveProperty('status');
      expect(updateArgs.data).not.toHaveProperty('contractNumber');
      expect(updateArgs.data).not.toHaveProperty('contractWorkingLocations');

      expect(tx.contractBranch.deleteMany).toHaveBeenCalledWith({
        where: { contractId: 'c-draft' },
      });
      expect(tx.contractBranch.createMany).toHaveBeenCalledWith({
        data: [
          { contractId: 'c-draft', branchId: 'b-1', isPrimary: false },
          { contractId: 'c-draft', branchId: 'b-2', isPrimary: true },
        ],
      });
    });

    it('rejects refreshing a non-draft contract', async () => {
      const { service, prisma }: any = await boot();
      prisma.contract.findUnique.mockResolvedValue(
        draftRow({ id: 'c-active', status: 'active' }),
      );

      await expect(
        service.refreshDraftFromImport('c-active', {
          type: 'pkwt',
          startDate: '2026-01-01',
          endDate: '2026-12-31',
        } as any),
      ).rejects.toThrow('Only draft contracts can be refreshed from import');
      expect(prisma.$transaction).not.toHaveBeenCalled();
    });

    it('validates references via assertRefs', async () => {
      const { service, prisma }: any = await boot();
      prisma.contract.findUnique.mockResolvedValue(draftRow());
      prisma.employee.findUnique.mockResolvedValue({ id: EMP });
      prisma.position.findUnique.mockResolvedValue(null);

      await expect(
        service.refreshDraftFromImport('c-draft', {
          type: 'pkwt',
          startDate: '2026-01-01',
          endDate: '2026-12-31',
          positionId: 'pos-missing',
        } as any),
      ).rejects.toThrow('positionId not found');
      expect(prisma.$transaction).not.toHaveBeenCalled();
    });

    it('validates grade against merged position/grade values', async () => {
      const { service, prisma }: any = await boot();
      prisma.contract.findUnique.mockResolvedValue(draftRow());
      prisma.employee.findUnique.mockResolvedValue({ id: EMP });
      prisma.position.findUnique.mockResolvedValue({ id: 'pos-old' });
      prisma.grade.findUnique.mockResolvedValue({ id: 'g-old' });
      prisma.division.findUnique.mockResolvedValue({ id: 'div-old' });
      prisma.department.findUnique.mockResolvedValue({ id: 'dept-old' });
      prisma.positionGrade.findFirst.mockResolvedValue(null);

      await expect(
        service.refreshDraftFromImport('c-draft', {
          type: 'pkwt',
          startDate: '2026-01-01',
          endDate: '2026-12-31',
        } as any),
      ).rejects.toThrow('Grade tidak tersedia untuk jabatan ini (rung nonaktif)');
      expect(prisma.positionGrade.findFirst).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({ positionId: 'pos-old', gradeId: 'g-old' }),
        }),
      );
      expect(prisma.$transaction).not.toHaveBeenCalled();
    });
  });
});

describe('ContractsService active-contract permVer sync + expiry', () => {
  it('bumps permVer when creating an active contract', async () => {
    const redis = { incr: jest.fn().mockResolvedValue(1) };
    const { service, prisma }: any = await boot({}, redis);
    prisma.employee.findUnique.mockImplementation(async (a: any) => {
      if (a.where?.id === EMP) return { id: EMP, userId: 'user-1' };
      return { id: EMP };
    });
    prisma.contract.count.mockResolvedValue(0);
    prisma.contract.findUnique.mockResolvedValue(null);
    prisma.contract.findFirst.mockResolvedValue(null);
    prisma.contract.create.mockImplementation(async ({ data }: any) => ({
      id: 'c-1',
      status: 'active',
      ...data,
    }));

    await service.create({
      employeeId: EMP,
      type: 'pkwtt',
      startDate: '2026-01-01',
      status: 'active',
    } as any);

    expect(redis.incr).toHaveBeenCalledWith('auth:ver:user-1');
  });

  it('bumps permVer when an active contract leaves active status', async () => {
    const redis = { incr: jest.fn().mockResolvedValue(1) };
    const { service, prisma }: any = await boot({}, redis);
    prisma.contract.findUnique.mockResolvedValue({
      id: 'c-1',
      status: 'active',
      employeeId: EMP,
      type: 'pkwt',
    });
    prisma.employee.findUnique.mockResolvedValue({ id: EMP, userId: 'user-1' });
    prisma.contract.update.mockImplementation(async (a: any) => ({
      id: a.where.id,
      status: 'terminated',
    }));

    await service.update('c-1', { status: 'terminated' } as any);

    expect(redis.incr).toHaveBeenCalledWith('auth:ver:user-1');
  });

  it('bumps permVer when activating a draft', async () => {
    const redis = { incr: jest.fn().mockResolvedValue(1) };
    const { service, prisma }: any = await boot({}, redis);
    const existing = {
      id: 'c-draft',
      status: 'draft',
      employeeId: EMP,
      type: 'pkwt',
      startDate: new Date('2020-01-01'),
      endDate: new Date('2020-12-01'),
      positionId: 'pos-wh',
      gradeId: 'g3',
      basicSalary: 3000000,
      contractWorkingLocations: [{ workingLocationId: 'wl-1' }],
      contractBranches: [{ branchId: 'b-1' }],
    };
    prisma.contract.findUnique.mockResolvedValue(existing);
    prisma.contract.count.mockResolvedValue(0);
    prisma.positionGrade.findFirst.mockResolvedValue({ positionId: 'pos-wh', gradeId: 'g3' });
    prisma.employee.findUnique.mockResolvedValue({ id: EMP, userId: 'user-1' });
    const tx: any = {
      contractWorkingLocation: mockDelegate(),
      contractBranch: mockDelegate(),
      contract: {
        ...mockDelegate(),
        findFirst: jest.fn(async () => null),
        update: jest.fn(async (a: any) => ({ id: a.where.id, ...a.data })),
      },
    };
    prisma.$transaction.mockImplementation(async (cb: any) => cb(tx));

    await service.update('c-draft', { status: 'active' } as any);

    expect(redis.incr).toHaveBeenCalledWith('auth:ver:user-1');
  });

  it('bumps permVer when intake creates an active contract', async () => {
    const redis = { incr: jest.fn().mockResolvedValue(1) };
    const tx: any = {
      user: mockDelegate(),
      employee: mockDelegate(),
      contract: mockDelegate(),
      userBranch: mockDelegate(),
    };
    const { service, prisma }: any = await boot({}, redis);
    prisma.$transaction.mockImplementation(async (cb: any) => cb(tx));
    prisma.user.findUnique.mockResolvedValue(null);
    prisma.position.findUnique.mockResolvedValue({
      id: 'pos-1',
      isActive: true,
      defaultRoleId: 'role-cashier',
      divisionId: null,
    });
    prisma.role.findUnique.mockResolvedValue({ id: 'role-cashier', isActive: true });
    prisma.branch.findMany.mockResolvedValue([{ id: 'b-1', isActive: true }]);
    prisma.contract.findUnique.mockResolvedValue(null);
    prisma.employee.findUnique.mockResolvedValue({ id: 'emp-9', userId: 'user-1' });
    tx.user.create.mockImplementation(async ({ data }: any) => ({ id: 'u-1', ...data }));
    tx.employee.findUniqueOrThrow.mockResolvedValue({ id: 'emp-9', userId: 'u-1' });
    tx.contract.create.mockImplementation(async ({ data }: any) => ({ id: 'c-9', ...data }));
    tx.user.findUniqueOrThrow.mockResolvedValue({ id: 'u-1', employee: { id: 'emp-9' } });

    await service.intake({
      fullName: 'Eka Putri',
      email: 'eka@igdgroup.com',
      type: 'trial',
      startDate: '2026-12-01',
      endDate: '2026-12-31',
      positionId: 'pos-1',
      branchIds: ['b-1'],
    } as any);

    expect(redis.incr).toHaveBeenCalledWith('auth:ver:user-1');
  });

  it('expireOverdueContracts expires active contracts ended before Jakarta today and bumps permVer', async () => {
    const redis = { incr: jest.fn().mockResolvedValue(1) };
    const { service, prisma }: any = await boot({}, redis);
    prisma.contract.findMany.mockResolvedValue([
      { id: 'c-1', employeeId: 'emp-1', employee: { userId: 'user-1' } },
    ]);
    prisma.contract.updateMany.mockResolvedValue({ count: 1 });

    // 18:00 UTC = next day in Asia/Jakarta (2026-12-24).
    const expired = await service.expireOverdueContracts(
      new Date('2026-12-23T18:00:00Z'),
    );

    expect(expired).toBe(1);
    expect(prisma.contract.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          status: 'active',
          endDate: { lt: new Date('2026-12-24T00:00:00Z') },
        },
      }),
    );
    expect(prisma.contract.updateMany).toHaveBeenCalledWith({
      where: { id: { in: ['c-1'] }, status: 'active' },
      data: { status: 'expired' },
    });
    expect(redis.incr).toHaveBeenCalledWith('auth:ver:user-1');
  });

  it('expireOverdueContracts returns 0 when nothing is overdue', async () => {
    const { service, prisma }: any = await boot();
    prisma.contract.findMany.mockResolvedValue([]);
    await expect(service.expireOverdueContracts()).resolves.toBe(0);
    expect(prisma.contract.updateMany).not.toHaveBeenCalled();
  });
});
