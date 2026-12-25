import type { ReactNode } from 'react';
import { useEffect, useMemo } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { usePermissions } from '../hooks/usePermissions';

// Helper to get user from localStorage
const getUser = () => {
  try {
    const userStr = localStorage.getItem('user');
    if (userStr) return JSON.parse(userStr);
  } catch {
    // Ignore
  }
  return null;
};

interface ProtectedRouteProps {
  children: ReactNode;
}

// Map route paths to module permissions (string[] = any-of match)
export const ROUTE_PERMISSIONS: Record<string, string | string[]> = {
  // Smart Repair (explicit routes before general service routes)
  '/services/smart-repair/queue': 'action.service.smart_repair.work',
  '/services/smart-repair/': 'action.service.smart_repair.work',
  '/services/smart-repair': [
    'action.service.smart_repair.create',
    'action.service.smart_repair.work',
  ],
  '/admin': 'dashboard.*.view',
  '/admin/activity-logs': 'admin.audit_log.view',
  '/customers': 'master_data.*.view',
  '/products': 'master_data.*.view',
  '/suppliers': 'master_data.*.view',
  '/categories': 'master_data.*.view',
  '/brands': 'master_data.*.view',
  '/colors': 'master_data.*.view',
  '/units': 'master_data.*.view',
  '/sizes': 'master_data.*.view',
  '/expeditions': 'master_data.*.view',
  '/warehouses': 'master_data.*.view',
  '/customer-types': 'master_data.*.view',
  '/service-types': 'master_data.*.view',
  '/sales': 'sales.*.view',
  '/pos': ['action.pos.create', 'action.pos.edit'],
  '/sales/history': 'sales.*.view',
  '/sales/returns': ['sales.retur.view', 'sales.*.view'],
  '/sales/returns/new': ['sales.retur.create', 'sales.*.view'],
  '/service-orders': 'service.*.view',
  '/service-returns': ['service.return.view', 'service.*.view'],
  '/service-returns/new': ['service.return.create', 'service.*.view'],
  '/inventory': 'inventory.*.view',
  '/inventory/stock': 'inventory.*.view',
  '/inventory/requests': 'inventory.request.view',
  '/inventory/transfer': 'inventory.*.view',
  '/inventory/opname': 'inventory.*.view',
  '/inventory/adjustment': 'inventory.*.view',
  '/inventory/movements': 'inventory.*.view',
  '/inventory/alerts': 'inventory.*.view',
  '/finance': 'finance.*.view',
  '/finance/coa': 'finance.*.view',
  '/finance/coa/new': 'finance.coa.create',
  '/finance/coa/:id/edit': 'finance.coa.edit',
  '/finance/journal': 'finance.*.view',
  '/finance/cash-transfer': 'finance.*.view',
  '/finance/expenses': 'finance.*.view',
  '/finance/petty-cash': 'finance.*.view',
  '/finance/ar': 'finance.*.view',
  '/finance/ap': 'finance.*.view',
  '/finance/assets': 'finance.*.view',
  '/finance/prive': 'finance.*.view',
  '/finance/reports': 'finance.*.view',
  '/hr': 'hr.*.view',
  '/hr/employees': 'hr.*.view',
  '/hr/departments': 'hr.*.view',
  '/hr/attendance': 'hr.*.view',
  '/hr/leave': 'hr.*.view',
  '/hr/payroll': 'hr.*.view',
  '/hr/kpi': 'hr.*.view',
  '/purchasing': 'purchasing.*.view',
  '/purchasing/suppliers': 'purchasing.*.view',
  '/purchasing/po': 'purchasing.*.view',
  '/purchasing/goods-receipt': 'purchasing.*.view',
  '/users': 'users.*.view',
  '/roles': 'roles.*.view',
  '/roles/:id/permissions': 'roles.*.view',
  '/branches': 'master_data.*.view',
  '/profile': 'dashboard.*.view', // Profile accessible if user has dashboard access
  '/settings': 'dashboard.*.view', // Settings accessible if user has dashboard access
};

function toPermissionArray(permission: string | string[]): string[] {
  return Array.isArray(permission) ? [...permission] : [permission];
}

// Helper function to match a route pattern with ':param' segments.
function matchesRoutePattern(pattern: string, pathname: string): boolean {
  if (!pattern.includes(':')) return false;
  const patternSegments = pattern.split('/').filter(Boolean);
  const pathSegments = pathname.split('/').filter(Boolean);
  if (patternSegments.length !== pathSegments.length) return false;
  return patternSegments.every(
    (segment, index) => segment.startsWith(':') || segment === pathSegments[index],
  );
}

// Helper function to get required permissions from path (longest prefix wins)
export function getRequiredPermissions(pathname: string): string[] {
  // Check exact match first
  if (Object.prototype.hasOwnProperty.call(ROUTE_PERMISSIONS, pathname)) {
    return toPermissionArray(ROUTE_PERMISSIONS[pathname]);
  }

  // Match explicit ':param' route patterns before falling back to prefixes.
  for (const route of Object.keys(ROUTE_PERMISSIONS)) {
    if (matchesRoutePattern(route, pathname)) {
      return toPermissionArray(ROUTE_PERMISSIONS[route]);
    }
  }

  // Longest-prefix match so specific routes beat their general prefix.
  let bestMatch: string | null = null;
  for (const route of Object.keys(ROUTE_PERMISSIONS)) {
    if (pathname.startsWith(route)) {
      if (!bestMatch || route.length > bestMatch.length) {
        bestMatch = route;
      }
    }
  }

  if (bestMatch) {
    return toPermissionArray(ROUTE_PERMISSIONS[bestMatch]);
  }

  // Default: require dashboard access for unknown routes
  return ['dashboard.*.view'];
}

const SMART_REPAIR_OPERATIONAL_ROLES = [
  'CS',
  'TC',
  'HS',
  'SPV',
  'OWNER',
  'SUPERADMIN',
  'MGR',
];
const SMART_REPAIR_FALLBACK_PERMISSIONS = [
  'service.*.view',
  'service.order.view',
  'service.order.my',
];

export default function ProtectedRoute({ children }: ProtectedRouteProps) {
  const navigate = useNavigate();
  const location = useLocation();
  const { hasAnyPermission } = usePermissions();

  // Get required module permissions for current route (any-of)
  const requiredPermissions = useMemo(
    () => getRequiredPermissions(location.pathname),
    [location.pathname],
  );

  // Get user from localStorage to check if permissions exist
  const user = useMemo(() => getUser(), []);

  // Get user roles to check if SUPERADMIN
  const userRoles = useMemo(() => {
    if (!user) return [];
    if (Array.isArray(user.roles)) {
      return user.roles;
    }
    if (user.role?.code) {
      return [user.role.code];
    }
    return [];
  }, [user]);

  // SUPERADMIN: Bypass all permission checks - full access
  const isSuperAdmin = useMemo(() => {
    return userRoles.includes('SUPERADMIN');
  }, [userRoles]);

  // Check if user has permissions array (indicating permission system is active)
  // If permissions array is empty, it means permissions are not assigned yet (seed not run)
  // If permissions array is non-empty, check access
  // If no permissions property, allow access (backward compatible)
  const hasPermissionsInUser = useMemo(() => {
    if (!user) return false;
    // Check if permissions property exists (even if empty)
    return 'permissions' in user && Array.isArray(user.permissions);
  }, [user]);

  const userPermissions = useMemo<string[]>(
    () => (Array.isArray(user?.permissions) ? user.permissions : []),
    [user],
  );

  const isSmartRepairRoute =
    location.pathname === '/services/smart-repair' ||
    location.pathname.startsWith('/services/smart-repair/');

  const hasConfiguredSrPermissions = useMemo(
    () =>
      userPermissions.some(
        (p) =>
          typeof p === 'string' &&
          p.startsWith('action.service.smart_repair.'),
      ),
    [userPermissions],
  );

  const hasSmartRepairOperationalRole = useMemo(
    () =>
      userRoles.some((role: string) => {
        const code = String(role).toUpperCase();
        return (
          SMART_REPAIR_OPERATIONAL_ROLES.includes(code) ||
          code.startsWith('SPV')
        );
      }),
    [userRoles],
  );

  const hasAccess = useMemo(() => {
    // Empty/missing permissions = permission system not seeded yet (backward compatible)
    if (!hasPermissionsInUser || userPermissions.length === 0) {
      return true;
    }

    // Option-1 rollout safety: before smart_repair.* keys are configured,
    // allow service access via legacy service permissions or operational roles.
    if (isSmartRepairRoute && !hasConfiguredSrPermissions) {
      return (
        hasAnyPermission(SMART_REPAIR_FALLBACK_PERMISSIONS) ||
        hasSmartRepairOperationalRole
      );
    }

    // Once configured, enforce required permission(s) strictly (any-of).
    return hasAnyPermission(requiredPermissions);
  }, [
    hasPermissionsInUser,
    userPermissions,
    isSmartRepairRoute,
    hasConfiguredSrPermissions,
    hasAnyPermission,
    hasSmartRepairOperationalRole,
    requiredPermissions,
  ]);

  useEffect(() => {
    const token = localStorage.getItem('access_token');
    if (!token) {
      navigate('/login');
      return;
    }

    // SUPERADMIN: Bypass all permission checks - full access
    if (isSuperAdmin) {
      return; // Allow access, no need to check permissions
    }

    if (!hasAccess) {
      // Redirect to unauthorized page
      console.warn(
        `Access denied: No permission for ${requiredPermissions.join(' or ')} (route: ${location.pathname})`,
      );
      console.warn('User permissions:', userPermissions);
      navigate('/unauthorized', { replace: true });
    }
  }, [
    navigate,
    location.pathname,
    requiredPermissions,
    hasAccess,
    isSuperAdmin,
    userPermissions,
  ]);

  const token = localStorage.getItem('access_token');
  if (!token) {
    return null;
  }

  // SUPERADMIN: Bypass all permission checks - full access
  if (isSuperAdmin) {
    return <>{children}</>;
  }

  if (hasPermissionsInUser && userPermissions.length > 0 && !hasAccess) {
    // Show loading while redirecting (handled in useEffect)
    return (
      <div className="flex items-center justify-center min-h-screen">
        <div className="text-center">
          <p className="text-gray-600 dark:text-gray-400">Checking access...</p>
        </div>
      </div>
    );
  }

  return <>{children}</>;
}

