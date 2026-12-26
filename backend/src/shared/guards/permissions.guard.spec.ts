import { Test, TestingModule } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import { ExecutionContext, ForbiddenException } from '@nestjs/common';
import { PermissionsGuard } from './permissions.guard';

describe('PermissionsGuard', () => {
  let guard: PermissionsGuard;
  let reflector: Reflector;
  let configService: ConfigService;

  const mockExecutionContext = (user: any) => {
    const request = {
      user: user,
    };

    return {
      switchToHttp: () => ({
        getRequest: () => request,
      }),
      getHandler: () => ({}),
      getClass: () => ({}),
    } as ExecutionContext;
  };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        PermissionsGuard,
        {
          provide: Reflector,
          useValue: {
            getAllAndOverride: jest.fn(),
          },
        },
        {
          provide: ConfigService,
          useValue: {
            get: jest.fn().mockReturnValue(undefined), // unset => active by default
          },
        },
      ],
    }).compile();

    guard = module.get<PermissionsGuard>(PermissionsGuard);
    reflector = module.get<Reflector>(Reflector);
    configService = module.get<ConfigService>(ConfigService);
  });

  describe('Active by default', () => {
    it('enforces permissions when USE_PERMISSION_GUARD is unset', () => {
      jest.spyOn(configService, 'get').mockReturnValue(undefined);
      guard = new PermissionsGuard(reflector, configService);
      jest
        .spyOn(reflector, 'getAllAndOverride')
        .mockReturnValue(['sales.retur.create']);
      const context = mockExecutionContext({ permissions: ['sales.history.view'] });

      expect(() => guard.canActivate(context)).toThrow(ForbiddenException);
    });

    it('opt-out only when USE_PERMISSION_GUARD is explicitly false', () => {
      jest.spyOn(configService, 'get').mockReturnValue('false');
      guard = new PermissionsGuard(reflector, configService);
      const context = mockExecutionContext({ id: 'user-1' });

      expect(guard.canActivate(context)).toBe(true);
    });
  });

  describe('Feature Flag Enabled', () => {
    beforeEach(() => {
      jest.spyOn(configService, 'get').mockReturnValue('true');
      guard = new PermissionsGuard(reflector, configService);
    });

    it('should allow access when no @Permissions() decorator is present', () => {
      jest.spyOn(reflector, 'getAllAndOverride').mockReturnValue(undefined);
      const context = mockExecutionContext({ id: 'user-1' });

      expect(guard.canActivate(context)).toBe(true);
    });

    it('should allow access when user has required permission', () => {
      jest
        .spyOn(reflector, 'getAllAndOverride')
        .mockReturnValue(['sales.pos.create']);
      const context = mockExecutionContext({
        id: 'user-1',
        permissions: ['sales.pos.create'],
      });

      expect(guard.canActivate(context)).toBe(true);
    });

    it('should throw ForbiddenException when user does not have required permission', () => {
      jest
        .spyOn(reflector, 'getAllAndOverride')
        .mockReturnValue(['sales.pos.create']);
      const context = mockExecutionContext({
        id: 'user-1',
        permissions: ['inventory.stock.view'],
      });

      expect(() => guard.canActivate(context)).toThrow(ForbiddenException);
    });

    it('attaches requiredPermissions to the ForbiddenException', () => {
      jest
        .spyOn(reflector, 'getAllAndOverride')
        .mockReturnValue(['finance.coa.create', 'admin.audit_log.view']);
      const context = mockExecutionContext({ permissions: [] });

      try {
        guard.canActivate(context);
        throw new Error('expected ForbiddenException');
      } catch (err: any) {
        expect(err).toBeInstanceOf(ForbiddenException);
        expect(err.requiredPermissions).toEqual([
          'finance.coa.create',
          'admin.audit_log.view',
        ]);
      }
    });

    it('should allow access when user has any of multiple required permissions (OR logic)', () => {
      jest
        .spyOn(reflector, 'getAllAndOverride')
        .mockReturnValue(['sales.pos.create', 'sales.pos.view']);
      const context = mockExecutionContext({
        id: 'user-1',
        permissions: ['sales.pos.view'],
      });

      expect(guard.canActivate(context)).toBe(true);
    });

    it('supports 4-segment smart-repair keys', () => {
      jest
        .spyOn(reflector, 'getAllAndOverride')
        .mockReturnValue(['action.service.smart_repair.queue_all']);
      const context = mockExecutionContext({
        permissions: ['action.service.smart_repair.queue_all'],
      });

      expect(guard.canActivate(context)).toBe(true);
    });

    it('supports wildcard permission matching', () => {
      jest
        .spyOn(reflector, 'getAllAndOverride')
        .mockReturnValue(['sales.*.create']);
      const context = mockExecutionContext({
        permissions: ['sales.pos.create'],
      });

      expect(guard.canActivate(context)).toBe(true);
    });

    it('supports wildcard submodule permission', () => {
      jest
        .spyOn(reflector, 'getAllAndOverride')
        .mockReturnValue(['sales.pos.*']);
      const context = mockExecutionContext({
        permissions: ['sales.pos.create'],
      });

      expect(guard.canActivate(context)).toBe(true);
    });

    it('bypasses all checks for SUPERADMIN', () => {
      jest
        .spyOn(reflector, 'getAllAndOverride')
        .mockReturnValue(['admin.audit_log.view']);
      const context = mockExecutionContext({
        roles: ['SUPERADMIN'],
        permissions: [],
      });

      expect(guard.canActivate(context)).toBe(true);
    });

    it('should throw ForbiddenException when user is not authenticated', () => {
      jest
        .spyOn(reflector, 'getAllAndOverride')
        .mockReturnValue(['sales.pos.create']);
      const context = {
        switchToHttp: () => ({
          getRequest: () => ({ user: null }),
        }),
        getHandler: () => ({}),
        getClass: () => ({}),
      } as ExecutionContext;

      expect(() => guard.canActivate(context)).toThrow(ForbiddenException);
      expect(() => guard.canActivate(context)).toThrow('User not authenticated');
    });
  });
});
