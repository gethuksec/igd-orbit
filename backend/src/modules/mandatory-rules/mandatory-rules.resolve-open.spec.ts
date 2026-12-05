import { Reflector } from '@nestjs/core';
import { ExecutionContext } from '@nestjs/common';
import { RolesGuard } from '../../shared/guards/roles.guard';
import { ROLES_KEY } from '../../shared/decorators';
import { MandatoryRulesController } from './mandatory-rules.controller';

/**
 * IGDERP-349/351 follow-up (dev-354): GET /mandatory-rules/resolve must be
 * reachable by any authenticated user. The class gate is SUPERADMIN-only;
 * without a handler-level @Roles() override the cashier gets 403 and PoS
 * silently falls back to legacy mode (no termin fail-fast, no outlet lock).
 */
describe('MandatoryRulesController.resolve (IGDERP-349/351)', () => {
  const cashierCtx = () =>
    ({
      getHandler: () => ({}),
      getClass: () => ({}),
      switchToHttp: () => ({ getRequest: () => ({ user: { roles: ['CR'] } }) }),
    }) as unknown as ExecutionContext;

  it('carries an empty @Roles() override so the class SUPERADMIN gate is bypassed', () => {
    const roles = new Reflector().getAllAndOverride<string[]>(ROLES_KEY, [
      MandatoryRulesController.prototype.resolve,
      MandatoryRulesController,
    ]);
    expect(roles).toEqual([]);
  });

  it('RolesGuard lets a cashier through when the override resolves to []', () => {
    const reflector = new Reflector();
    jest.spyOn(reflector, 'getAllAndOverride').mockReturnValue([]);
    expect(new RolesGuard(reflector).canActivate(cashierCtx())).toBe(true);
  });

  it('RolesGuard still blocks a cashier under the SUPERADMIN gate', () => {
    const reflector = new Reflector();
    jest.spyOn(reflector, 'getAllAndOverride').mockReturnValue(['SUPERADMIN']);
    expect(() => new RolesGuard(reflector).canActivate(cashierCtx())).toThrow(
      /Access denied/,
    );
  });

  it('other rule endpoints keep the SUPERADMIN class gate', () => {
    const reflector = new Reflector();
    for (const m of ['getRules', 'toggle', 'bulkUpdate'] as const) {
      const roles = reflector.getAllAndOverride<string[]>(ROLES_KEY, [
        (MandatoryRulesController.prototype as any)[m],
        MandatoryRulesController,
      ]);
      expect(roles).toEqual(['SUPERADMIN']);
    }
  });
});
