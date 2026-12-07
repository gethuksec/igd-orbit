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
      employeeCode: 'EMP-0001',
      nik: 'IGD-2021-048',
      position: { name: 'Manager Operasional' },
      division: { name: 'Operasional' },
      department: { name: 'Operasi' },
      branch: { name: 'Kantor Pusat Jakarta', headOfService: branchHead },
      hireDate: new Date('2021-03-12'),
      employmentType: 'full-time',
    },
  };

  beforeEach(async () => {
    prisma = { user: { findUnique: jest.fn().mockResolvedValue(userRow) } };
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
      employeeCode: 'EMP-0001',
      nik: 'IGD-2021-048',
      phone: '+6281288402190',
      position: 'Manager Operasional',
      division: 'Operasional',
      department: 'Operasi',
      branch: 'Kantor Pusat Jakarta',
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

  it('omits the manager when the outlet has no head', async () => {
    prisma.user.findUnique.mockResolvedValue({
      ...userRow,
      employee: { ...userRow.employee, branch: { name: 'Outlet X', headOfService: null } },
    });
    const me: any = await service.getCurrentUser('u-1');
    expect(me.employee.branch).toBe('Outlet X');
    expect(me.employee.manager).toBeUndefined();
  });

  it('still 401s for inactive users', async () => {
    prisma.user.findUnique.mockResolvedValue({ ...userRow, isActive: false });
    await expect(service.getCurrentUser('u-1')).rejects.toBeInstanceOf(UnauthorizedException);
  });
});
