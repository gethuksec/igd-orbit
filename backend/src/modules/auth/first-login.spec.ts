import { Test, TestingModule } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import {
  BadRequestException,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { PrismaService } from '../../shared/services/prisma.service';
import { PasswordService } from '../../shared/services/password.service';
import { AuthService } from './auth.service';

/**
 * Email-first login (first-login flow):
 * - getFirstLoginStatus maps mustChangePassword -> isFirstLogin, 404s unknown/deleted.
 * - setFirstPassword gates on mustChangePassword, enforces login gates,
 *   clears the flag and auto-logs-in through the normal login path.
 */
describe('AuthService first login (email-first flow)', () => {
  let service: AuthService;
  let prisma: any;
  let passwordService: any;

  const baseRow = {
    id: 'u-1',
    email: 'budi@igdgroup.com',
    username: null,
    fullName: 'Budi Santoso',
    phone: null,
    profilePhotoUrl: null,
    passwordHash: 'old-hash',
    isActive: true,
    deletedAt: null,
    banReason: null,
    failedLoginAttempts: 0,
    lockedUntil: null,
    mustChangePassword: true,
    userBranches: [{ role: { code: 'STAFF' } }],
  };

  async function boot(userRow: any = baseRow, pwValid: boolean | null = null) {
    // Stateful doubles: update() mutates what findUnique() resolves,
    // so the auto-login inside setFirstPassword reads the cleared flag.
    let current: any = userRow ? { ...userRow } : null;
    prisma = {
      // No employee/contract delegates: assertActiveContract skips the gate
      // (bare system account), same as the documented test-double behavior.
      user: {
        findUnique: jest.fn(async () => (current ? { ...current } : null)),
        update: jest.fn(async ({ data }: any) => {
          current = { ...current, ...data };
          return { ...current };
        }),
      },
      userBranch: {
        findMany: jest.fn(async () => [
          {
            role: { code: 'STAFF', defaultPermissions: [] },
            branchId: null,
            deniedPermissions: [],
            grantedPermissions: [],
          },
        ]),
      },
    };
    passwordService = {
      validatePasswordStrength: jest.fn(() => ({ isValid: true })),
      hashPassword: jest.fn(async () => 'new-hash'),
      comparePassword: jest.fn(async () => true),
      generateResetToken: jest.fn(() => 'refresh-token'),
    };
    const redis: any = {
      get: jest.fn(async () => null),
      hset: jest.fn(async () => 1),
      expire: jest.fn(async () => 1),
      hgetall: jest.fn(async () => ({})),
    };
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AuthService,
        { provide: PrismaService, useValue: prisma },
        { provide: PasswordService, useValue: passwordService },
        { provide: JwtService, useValue: { sign: jest.fn(() => 'access-token') } },
        { provide: ConfigService, useValue: { get: jest.fn() } },
        { provide: 'REDIS_CLIENT', useValue: redis },
      ],
    }).compile();
    service = module.get<AuthService>(AuthService);
    if (pwValid !== null) passwordService.comparePassword.mockResolvedValue(pwValid);
  }

  describe('getFirstLoginStatus', () => {
    it('returns true for a never-activated account', async () => {
      await boot();
      await expect(service.getFirstLoginStatus('budi@igdgroup.com')).resolves.toEqual({
        isFirstLogin: true,
      });
    });

    it('returns false for an already-activated account', async () => {
      await boot({ ...baseRow, mustChangePassword: false });
      await expect(service.getFirstLoginStatus('budi@igdgroup.com')).resolves.toEqual({
        isFirstLogin: false,
      });
    });

    it('404s unknown emails as Email tidak terdaftar', async () => {
      await boot(null);
      await expect(service.getFirstLoginStatus('ghost@igdgroup.com')).rejects.toMatchObject({
        status: 404,
      });
      await expect(service.getFirstLoginStatus('ghost@igdgroup.com')).rejects.toThrow(
        NotFoundException,
      );
    });

    it('404s deleted accounts (no leak)', async () => {
      await boot({ ...baseRow, deletedAt: new Date() });
      await expect(service.getFirstLoginStatus('budi@igdgroup.com')).rejects.toBeInstanceOf(
        NotFoundException,
      );
    });
  });

  describe('setFirstPassword', () => {
    it('sets the password, clears the flag and auto-logs-in', async () => {
      await boot();
      const res: any = await service.setFirstPassword({
        email: 'budi@igdgroup.com',
        newPassword: 'BudiBaru#123',
      });
      expect(passwordService.hashPassword).toHaveBeenCalledWith('BudiBaru#123');
      expect(prisma.user.update).toHaveBeenCalledWith({
        where: { id: 'u-1' },
        data: expect.objectContaining({ passwordHash: 'new-hash', mustChangePassword: false }),
      });
      expect(res.accessToken).toBe('access-token');
      expect(res.refreshToken).toBe('refresh-token');
      expect(res.user.mustChangePassword).toBe(false);
    });

    it('404s unknown emails', async () => {
      await boot(null);
      await expect(
        service.setFirstPassword({ email: 'ghost@igdgroup.com', newPassword: 'BudiBaru#123' }),
      ).rejects.toBeInstanceOf(NotFoundException);
    });

    it('400s when the account already has a password', async () => {
      await boot({ ...baseRow, mustChangePassword: false });
      await expect(
        service.setFirstPassword({ email: 'budi@igdgroup.com', newPassword: 'BudiBaru#123' }),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(prisma.user.update).not.toHaveBeenCalled();
    });

    it('400s weak passwords without touching the row', async () => {
      await boot();
      passwordService.validatePasswordStrength.mockReturnValue({
        isValid: false,
        error: 'Password must contain at least one special character',
      });
      await expect(
        service.setFirstPassword({ email: 'budi@igdgroup.com', newPassword: 'weakpass1' }),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(prisma.user.update).not.toHaveBeenCalled();
    });

    it('401s inactive accounts (same gate as login)', async () => {
      await boot({ ...baseRow, isActive: false });
      await expect(
        service.setFirstPassword({ email: 'budi@igdgroup.com', newPassword: 'BudiBaru#123' }),
      ).rejects.toBeInstanceOf(UnauthorizedException);
      expect(passwordService.hashPassword).not.toHaveBeenCalled();
    });
  });
});
