import { useEffect, useMemo, useState } from 'react';
import { patternMatchesKey } from '@/utils/permission-visibility';

/**
 * Get user from localStorage
 */
const getUser = () => {
  try {
    const userStr = localStorage.getItem('user');
    if (userStr) return JSON.parse(userStr);
  } catch {
    // Ignore parse errors
  }
  return null;
};

/**
 * Feature flag: USE_PERMISSION_HOOKS
 * Default: true (enabled for access control)
 * Can be disabled via env variable if needed for backward compatibility
 */
export const getUsePermissionHooks = () => {
  // Enable permission checking by default (access control is active)
  const envValue = import.meta.env.VITE_USE_PERMISSION_HOOKS;
  return envValue !== 'false'; // Default to true unless explicitly disabled
};

/**
 * usePermissions Hook
 * 
 * Provides permission checking utilities for components.
 * 
 * Safety: If feature flag is disabled, always returns true (backward compatible).
 * This ensures existing components continue to work without permission checks.
 * 
 * @returns Object with permission checking methods
 * 
 * @example
 * const { hasPermission } = usePermissions();
 * if (hasPermission('sales.pos.create')) {
 *   // Show create button
 * }
 */
export function usePermissions() {
  const [user, setUser] = useState<any>(() => getUser());

  useEffect(() => {
    const syncUser = () => setUser(getUser());
    window.addEventListener('auth:user-updated', syncUser);
    window.addEventListener('storage', syncUser);
    return () => {
      window.removeEventListener('auth:user-updated', syncUser);
      window.removeEventListener('storage', syncUser);
    };
  }, []);

  const userPermissions = useMemo(() => {
    if (!user) return [];
    
    // Support both formats: user.permissions (array) or user.role.permissions
    if (Array.isArray(user.permissions)) {
      return user.permissions;
    }
    
    // Fallback: return empty array if permissions not available
    // This will be handled by ProtectedRoute (allow access if no permissions = backward compatible)
    return [];
  }, [user]);

  const userRoles = useMemo(() => {
    if (!user) return [];
    
    // Support both formats: user.roles (array) or user.role.code (single)
    if (Array.isArray(user.roles)) {
      return user.roles;
    }
    if (user.role?.code) {
      return [user.role.code];
    }
    return [];
  }, [user]);

  /**
   * Check if user has a specific permission
   * Supports wildcards: 'sales.*.create', 'sales.pos.*'
   * SUPERADMIN: Always return true - full access
   */
  const hasPermission = useMemo(
    () => (permission: string): boolean => {
      // SUPERADMIN: Always return true - full access, no restrictions
      if (userRoles.includes('SUPERADMIN')) {
        return true;
      }

      // If feature flag disabled, always return true (backward compatible)
      if (!getUsePermissionHooks()) {
        return true;
      }

      if (!permission || userPermissions.length === 0) {
        return false;
      }

      // Exact match + wildcard-aware match (supports 2-, 3-, and 4-segment keys)
      return userPermissions.some(
        (userPerm: string) =>
          userPerm === permission || patternMatchesKey(userPerm, permission),
      );
    },
    [userPermissions, userRoles],
  );

  /**
   * Check if user has any of the specified permissions (OR logic)
   */
  const hasAnyPermission = useMemo(
    () => (permissions: string[]): boolean => {
      if (!getUsePermissionHooks()) {
        return true; // Backward compatible
      }

      if (!permissions || permissions.length === 0) {
        return true; // No requirements = allowed
      }

      return permissions.some((perm) => hasPermission(perm));
    },
    [hasPermission],
  );

  /**
   * Check if user has all of the specified permissions (AND logic)
   */
  const hasAllPermissions = useMemo(
    () => (permissions: string[]): boolean => {
      if (!getUsePermissionHooks()) {
        return true; // Backward compatible
      }

      if (!permissions || permissions.length === 0) {
        return true; // No requirements = allowed
      }

      return permissions.every((perm) => hasPermission(perm));
    },
    [hasPermission],
  );

  /**
   * Check if user has a specific role
   * Fallback to role check if permission system not available
   */
  const hasRole = useMemo(
    () => (role: string): boolean => {
      return userRoles.includes(role);
    },
    [userRoles],
  );

  /**
   * Check if user has any of the specified roles (OR logic)
   */
  const hasAnyRole = useMemo(
    () => (roles: string[]): boolean => {
      if (!roles || roles.length === 0) {
        return true;
      }

      return roles.some((role) => userRoles.includes(role));
    },
    [userRoles],
  );

  return {
    hasPermission,
    hasAnyPermission,
    hasAllPermissions,
    hasRole,
    hasAnyRole,
    userPermissions,
    userRoles,
    user,
  };
}

