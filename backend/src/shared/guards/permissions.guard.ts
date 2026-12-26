import {
  Injectable,
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Optional,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ConfigService } from '@nestjs/config';
import { PERMISSIONS_KEY } from '../decorators';
import { hasAnyUserPermission } from '../utils/permissions.util';

/**
 * Permissions Guard
 * Checks if user has required permission(s) to access route
 *
 * This guard is OPTIONAL and works alongside RolesGuard.
 * It only activates if @Permissions() decorator is present.
 *
 * Feature Flag: USE_PERMISSION_GUARD (default: true / active)
 * - If explicitly disabled ('false'), guard always returns true (skip permission check)
 * - Otherwise checks permissions as specified
 */
@Injectable()
export class PermissionsGuard implements CanActivate {
  private readonly usePermissionGuard: boolean;

  constructor(
    private reflector: Reflector,
    @Optional() private configService?: ConfigService,
  ) {
    const flag =
      this.configService?.get<string>('USE_PERMISSION_GUARD') ??
      process.env.USE_PERMISSION_GUARD;
    this.usePermissionGuard = flag !== 'false';
  }

  /**
   * Check if user has required permissions
   * @param context - Execution context
   * @returns True if user has required permission or guard is disabled, throws ForbiddenException otherwise
   */
  canActivate(context: ExecutionContext): boolean {
    // If feature flag is disabled, skip permission check (backward compatible)
    if (!this.usePermissionGuard) {
      return true;
    }

    // Get required permissions from decorator
    const requiredPermissions = this.reflector.getAllAndOverride<string[]>(
      PERMISSIONS_KEY,
      [context.getHandler(), context.getClass()],
    );

    // If no @Permissions() decorator, allow access (guard is optional)
    if (!requiredPermissions || requiredPermissions.length === 0) {
      return true;
    }

    const request = context.switchToHttp().getRequest();
    const user = request.user;

    if (!user) {
      throw new ForbiddenException('User not authenticated');
    }

    // SUPERADMIN: Bypass all permission checks - full access, no restrictions
    const userRoles = user.roles || [];
    if (userRoles.includes('SUPERADMIN')) {
      return true;
    }

    // Check if user has any of the required permissions (OR logic)
    const hasPermission = hasAnyUserPermission(user, requiredPermissions);

    if (!hasPermission) {
      const errorMessage = `Access denied. Required permissions: ${requiredPermissions.join(', ')}`;
      const exception = new ForbiddenException(errorMessage);
      (exception as any).requiredPermissions = requiredPermissions;
      throw exception;
    }

    return true;
  }
}

