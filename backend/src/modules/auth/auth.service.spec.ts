import { Test, TestingModule } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { UnauthorizedException } from '@nestjs/common';
import { PrismaService } from '../../shared/services/prisma.service';
import { PasswordService } from '../../shared/services/password.service';
import { AuthService } from './auth.service';

/**
 * IGDERP-373: getCurrentUser employee enrichment for the Stitch PWA Profil screen.
 */
describe('AuthService getCurrentUser employee block (IGDERP-373)', () => {
  let service: AuthService;
  let prisma: any;

  const branchHead = { id: 'u-hs', fullName: 'Hendra Kusuma' };
  const userRow = {
    id: 'u-1',
    email: 'budi@igdgroup.com',
    username: 'budi',
    fullName: 'Budi Santoso',
    phone: '+6281288402190',
    profilePhotoUrl: null,
    isActive: true,
    isVerified: true,
    twoFactorEnabled: false,
    canChangePassword: true,
    mustChangePassword: false,
    createdAt: new Date('2021-03-12'),
    updatedAt: new Date('2026-12-01'),
    userBranches: [{ role: { code: 'STAFF', name: 'Staff' }, branchId: 'b-1' }],
    employee: {
      id: 'emp-1',
      nip: 'IGD-2021-048',
      position: { name: 'Manager Operasional' },
      division: { name: 'Operasional' },
      department: { name: 'Operasi' },
      branch: {
        id: 'b-1',
        name: 'Kantor Pusat Jakarta',
        type: 'SALES',
        latitude: { toNumber: () => -6.2 },
        longitude: { toNumber: () => 106.8166 },
        attendanceRadiusM: 120,
        headOfService: branchHead,
      },
      hireDate: new Date('2021-03-12'),
      employmentType: 'full-time',
    },
  };

  beforeEach(async () => {
    prisma = {
      user: { findUnique: jest.fn().mockResolvedValue(userRow) },
      employee: { findUnique: jest.fn() },
      contract: { findMany: jest.fn().mockResolvedValue([]), findFirst: jest.fn() },
    };
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AuthService,
        { provide: PrismaService, useValue: prisma },
        { provide: PasswordService, useValue: {} },
        { provide: JwtService, useValue: {} },
        { provide: ConfigService, useValue: { get: jest.fn() } },
        { provide: 'REDIS_CLIENT', useValue: {} },
      ],
    }).compile();
    service = module.get<AuthService>(AuthService);
  });

  it('returns the employment block with resolved master names and atasan', async () => {
    const me: any = await service.getCurrentUser('u-1');
    expect(me.id).toBe('u-1');
    expect(me.employee).toMatchObject({
      id: 'emp-1',
      nip: 'IGD-2021-048',
      phone: '+6281288402190',
      position: 'Manager Operasional',
      division: 'Operasional',
      department: 'Operasi',
      branch: 'Kantor Pusat Jakarta',
      branchDetail: {
        id: 'b-1',
        name: 'Kantor Pusat Jakarta',
        type: 'SALES',
        latitude: -6.2,
        longitude: 106.8166,
        attendanceRadiusM: 120,
      },
      employmentType: 'full-time',
      manager: 'Hendra Kusuma',
    });
    expect(me.employee.hireDate).toEqual(new Date('2021-03-12'));
  });

  it('returns employee: null for bare system accounts', async () => {
    prisma.user.findUnique.mockResolvedValue({ ...userRow, employee: null });
    const me: any = await service.getCurrentUser('u-1');
    expect(me.employee).toBeNull();
  });

  it('returns manager null when the outlet has no head', async () => {
    prisma.user.findUnique.mockResolvedValue({
      ...userRow,
      employee: {
        ...userRow.employee,
        branch: { id: 'b-2', name: 'Outlet X', type: 'SALES', headOfService: null },
      },
    });
    const me: any = await service.getCurrentUser('u-1');
    expect(me.employee.branch).toBe('Outlet X');
    expect(me.employee.branchDetail).toMatchObject({ id: 'b-2', name: 'Outlet X', type: 'SALES' });
    expect(me.employee.manager).toBeNull();
  });

  it('still 401s for inactive users', async () => {
    prisma.user.findUnique.mockResolvedValue({ ...userRow, isActive: false });
    await expect(service.getCurrentUser('u-1')).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('preserves empty active-contract branchIds as [] (never null)', async () => {
    prisma.contract.findMany.mockResolvedValue([]);
    const me: any = await service.getCurrentUser('u-1');
    expect(me.branchIds).toEqual([]);
  });

  it('resolves active contract branches and filters out inactive roles', async () => {
    prisma.user.findUnique.mockResolvedValue({
      ...userRow,
      userBranches: [
        { role: { code: 'STAFF', isActive: true, defaultPermissions: [] }, branchId: 'b-old' },
        { role: { code: 'MANAGER', isActive: false, defaultPermissions: ['finance.coa.view'] }, branchId: 'b-1' },
      ],
    });
    prisma.contract.findMany.mockResolvedValue([
      { contractBranches: [{ branchId: 'b-1' }] },
    ]);
    const me: any = await service.getCurrentUser('u-1');
    expect(me.roles).toEqual(['STAFF']);
    expect(me.branchIds).toEqual(['b-1']);
    expect(prisma.contract.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          employee: { userId: 'u-1', isActive: true, deletedAt: null },
        }),
      }),
    );
  });
});

describe('AuthService login position', () => {
  let service: AuthService;
  let prisma: any;
  let validateUserSpy: jest.SpyInstance;
  let jwtService: any;

  const baseUser = {
    id: 'u-1',
    email: 'budi@igdgroup.com',
    username: 'budi',
    fullName: 'Budi Santoso',
    phone: '+6281288402190',
    profilePhotoUrl: null,
    mustChangePassword: false,
    userBranches: [{ role: { code: 'STAFF', name: 'Staff' }, branchId: 'b-1' }],
  };

  beforeEach(async () => {
    prisma = {
      userBranch: { findMany: jest.fn().mockResolvedValue([]) },
      contract: { findMany: jest.fn().mockResolvedValue([]) },
      employee: { findUnique: jest.fn() },
    };
    const redis = {
      get: jest.fn().mockResolvedValue(null),
      hset: jest.fn().mockResolvedValue(1),
      expire: jest.fn().mockResolvedValue(1),
      hgetall: jest.fn().mockResolvedValue({}),
    };
    jwtService = { sign: jest.fn().mockReturnValue('access-token') };
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AuthService,
        { provide: PrismaService, useValue: prisma },
        {
          provide: PasswordService,
          useValue: { generateResetToken: jest.fn().mockReturnValue('refresh-token') },
        },
        { provide: JwtService, useValue: jwtService },
        { provide: ConfigService, useValue: { get: jest.fn() } },
        { provide: 'REDIS_CLIENT', useValue: redis },
      ],
    }).compile();
    service = module.get<AuthService>(AuthService);
    validateUserSpy = jest.spyOn(service, 'validateUser');
  });

  it('returns user.position from the linked employee position name', async () => {
    validateUserSpy.mockResolvedValue({
      ...baseUser,
      employee: { position: { name: 'Manager Operasional' } },
    });
    const result: any = await service.login({
      email: baseUser.email,
      password: 'secret',
    });
    expect(result.user.position).toBe('Manager Operasional');
  });

  it('returns user.position null when the user has no employee', async () => {
    validateUserSpy.mockResolvedValue({ ...baseUser, employee: null });
    const result: any = await service.login({
      email: baseUser.email,
      password: 'secret',
    });
    expect(result.user.position).toBeNull();
  });

  it('returns user.position null when the employee has no position', async () => {
    validateUserSpy.mockResolvedValue({ ...baseUser, employee: { position: null } });
    const result: any = await service.login({
      email: baseUser.email,
      password: 'secret',
    });
    expect(result.user.position).toBeNull();
  });

  it('always emits active-contract branchIds as string[] including empty []', async () => {
    validateUserSpy.mockResolvedValue(baseUser);
    prisma.userBranch.findMany.mockResolvedValue([
      {
        role: { code: 'STAFF', name: 'Staff', isActive: true, defaultPermissions: [] },
        branchId: 'b-old',
        deniedPermissions: [],
        grantedPermissions: [],
      },
    ]);
    prisma.contract.findMany.mockResolvedValue([]);
    const result: any = await service.login({ email: baseUser.email, password: 'secret' });
    expect(result.user.branchIds).toEqual([]);
    expect(jwtService.sign.mock.calls[0][0].branchIds).toEqual([]);
  });

  it('resolves branchIds from active contract branches and filters inactive roles', async () => {
    validateUserSpy.mockResolvedValue(baseUser);
    prisma.userBranch.findMany.mockResolvedValue([
      {
        role: { code: 'STAFF', name: 'Staff', isActive: true, defaultPermissions: ['dashboard.view'] },
        branchId: 'b-old',
        deniedPermissions: [],
        grantedPermissions: [],
      },
      {
        role: { code: 'MANAGER', name: 'Manager', isActive: false, defaultPermissions: ['finance.coa.view'] },
        branchId: 'b-1',
        deniedPermissions: [],
        grantedPermissions: [],
      },
    ]);
    prisma.contract.findMany.mockResolvedValue([
      { contractBranches: [{ branchId: 'b-1' }] },
    ]);
    const result: any = await service.login({ email: baseUser.email, password: 'secret' });
    expect(result.user.roles).toEqual(['STAFF']);
    expect(result.user.permissions).toEqual(['dashboard.view']);
    expect(result.user.branchIds).toEqual(['b-1']);
    expect(jwtService.sign.mock.calls[0][0].branchIds).toEqual(['b-1']);
  });

  it('global roles get undefined branchIds in JWT and null in response', async () => {
    validateUserSpy.mockResolvedValue(baseUser);
    prisma.userBranch.findMany.mockResolvedValue([
      {
        role: { code: 'OWNER', name: 'Pemilik', isActive: true, defaultPermissions: [] },
        branchId: 'b-1',
        deniedPermissions: [],
        grantedPermissions: [],
      },
    ]);
    const result: any = await service.login({ email: baseUser.email, password: 'secret' });
    expect(result.user.branchIds).toBeNull();
    expect(jwtService.sign.mock.calls[0][0].branchIds).toBeUndefined();
    expect(prisma.contract.findMany).not.toHaveBeenCalled();
  });
});
