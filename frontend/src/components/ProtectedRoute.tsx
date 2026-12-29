import type { ReactNode } from 'react';
import { useEffect, useMemo, useState } from 'react';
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

// Map route paths to module permissions (string[] = any-of match).
// Aligned 1-to-1 with the canonical keys in PERMISSION_CATALOG.
export const ROUTE_PERMISSIONS: Record<string, string | string[]> = {
  // Smart Repair (explicit routes before general service routes)
  '/services/smart-repair/queue': [
    'action.service.smart_repair.work',
    'action.service.smart_repair.queue_all',
    'service.order.view',
  ],
  '/services/smart-repair/': [
    'action.service.smart_repair.create',
    'action.service.smart_repair.work',
    'action.service.smart_repair.queue_all',
    'service.order.view',
  ],
  '/services/smart-repair': [
    'action.service.smart_repair.create',
    'action.service.smart_repair.work',
    'action.service.smart_repair.queue_all',
  ],

  // Dashboards & Administrator
  '/admin': [
    'dashboard.view',
    'dashboard.sales.view',
    'dashboard.inventory.view',
    'dashboard.service.view',
  ],
  '/admin/executive': 'dashboard.view',
  '/admin/sales': ['dashboard.sales.view', 'dashboard.view'],
  '/admin/inventory': ['dashboard.inventory.view', 'dashboard.view'],
  '/admin/service': ['dashboard.service.view', 'dashboard.view'],
  '/admin/activity-logs': ['admin.audit_log.view'],
  '/admin/approval': ['admin.approval.view'],
  '/admin/general/barcode': ['admin.general.barcode.view'],
  '/admin/general/notifications': ['admin.general.notifications.view'],
  '/admin/general': ['admin.general.view'],
  '/admin/sync': [
    'admin.sync.whatsapp.view',
    'admin.sync.marketplace.view',
    'admin.sync.website.view',
    'admin.sync.platform.view',
  ],
  '/admin/sync/whatsapp': ['admin.sync.whatsapp.view'],
  '/admin/sync/marketplace': ['admin.sync.marketplace.view'],
  '/admin/sync/website': ['admin.sync.website.view'],
  '/admin/sync/platform': ['admin.sync.platform.view'],

  // Master Data — Customer
  '/customers': 'master_data.customer.view',
  '/customers/new': 'master_data.customer.create',
  '/customers/:id': 'master_data.customer.view',
  '/customers/:id/edit': 'master_data.customer.edit',
  '/customer-types': 'master_data.customer_type.view',
  '/customer-types/new': 'master_data.customer_type.view',
  '/customer-types/:id': 'master_data.customer_type.view',
  '/customer-types/:id/edit': 'master_data.customer_type.view',
  '/customer-tiers': 'master_data.customer_tier.view',
  '/customer-tiers/:id': 'master_data.customer_tier.view',
  '/customer-tiers/:id/edit': 'master_data.customer_tier.view',
  '/payment-terms': 'master_data.payment_term.view',
  '/payment-terms/new': 'master_data.payment_term.view',
  '/payment-terms/:id': 'master_data.payment_term.view',
  '/payment-terms/:id/edit': 'master_data.payment_term.view',
  '/payment-methods': 'master_data.payment_method.view',

  // Master Data — Product
  '/products': 'master_data.product.view',
  '/products/new': 'master_data.product.create',
  '/products/:id': 'master_data.product.view',
  '/products/:id/edit': 'master_data.product.edit',
  '/categories': 'master_data.category.view',
  '/categories/new': 'master_data.category.create',
  '/categories/:id': 'master_data.category.view',
  '/categories/:id/edit': 'master_data.category.edit',
  '/brands': 'master_data.brand.view',
  '/brands/new': 'master_data.brand.create',
  '/brands/:id': 'master_data.brand.view',
  '/brands/:id/edit': 'master_data.brand.edit',
  '/colors': 'master_data.color.view',
  '/colors/new': 'master_data.color.view',
  '/colors/:id': 'master_data.color.view',
  '/colors/:id/edit': 'master_data.color.view',
  '/units': 'master_data.unit.view',
  '/units/new': 'master_data.unit.view',
  '/units/:id': 'master_data.unit.view',
  '/units/:id/edit': 'master_data.unit.view',
  '/sizes': 'master_data.size.view',
  '/sizes/new': 'master_data.size.view',
  '/sizes/:id': 'master_data.size.view',
  '/sizes/:id/edit': 'master_data.size.view',
  '/product-grades': 'master_data.product_grade.view',
  '/racks': 'master_data.rack.view',
  '/racks/:warehouseId/:id': 'master_data.rack.view',

  // Master Data — Logistik / Outlet / Gudang / Servis
  '/suppliers': 'master_data.supplier.view',
  '/suppliers/new': 'master_data.supplier.create',
  '/suppliers/:id': 'master_data.supplier.view',
  '/suppliers/:id/edit': 'master_data.supplier.edit',
  '/expeditions': 'master_data.expedition.view',
  '/expeditions/new': 'master_data.expedition.view',
  '/expeditions/:id': 'master_data.expedition.view',
  '/expeditions/:id/edit': 'master_data.expedition.view',
  '/branches': 'master_data.branch.view',
  '/branches/new': 'master_data.branch.view',
  '/branches/:id': 'master_data.branch.view',
  '/branches/:id/edit': 'master_data.branch.view',
  '/warehouse': 'master_data.warehouse.view',
  '/warehouses': 'master_data.warehouse.view',
  '/warehouses/corrections': 'master_data.stock_correction.view',
  '/warehouses/:id': 'master_data.warehouse.view',
  '/service-types': 'master_data.service_type.view',
  '/service-types/new': 'master_data.service_type.create',
  '/service-types/:id': 'master_data.service_type.view',
  '/service-types/:id/edit': 'master_data.service_type.edit',
  '/service-checkpoints': 'master_data.service_checkpoint.view',
  '/device-types': 'master_data.device_type.view',

  // Sales
  '/sales': ['sales.history.view', 'action.pos.create', 'action.pos.edit'],
  '/sales/history': 'sales.history.view',
  '/sales/transactions/:id': 'sales.history.view',
  '/sales/transactions/:id/print': 'sales.history.view',
  '/pos': ['action.pos.create', 'action.pos.edit'],
  '/pos/offline-receipt/:key': ['action.pos.create', 'action.pos.edit'],
  '/sales/returns': ['sales.retur.view'],
  '/sales/returns/new': ['sales.retur.create'],
  '/sales/returns/:id': ['sales.retur.view'],

  // Service
  '/services': [
    'service.order.view',
    'action.service.create',
    'action.service.smart_repair.create',
    'action.service.smart_repair.work',
  ],
  '/service-orders': 'service.order.view',
  '/service-orders/my': 'service.order.view',
  '/service-orders/new': 'action.service.create',
  '/service-orders/:id': 'service.order.view',
  '/service-orders/:id/edit': ['action.service.edit', 'action.service.assign'],
  '/service-orders/:id/print': 'service.order.view',
  '/service-returns': ['service.return.view'],
  '/service-returns/new': ['service.return.create'],
  '/service-returns/:id': ['service.return.view'],

  // Inventory
  '/inventory': ['inventory.stock.view', 'inventory.history.view'],
  '/inventory/stock': 'inventory.stock.view',
  '/inventory/stock-in': 'inventory.stock_in.view',
  '/inventory/stock-out': 'inventory.stock_out.view',
  '/inventory/requests': 'inventory.request.view',
  '/inventory/transfer': 'inventory.transfer.view',
  '/inventory/transfer/new': 'inventory.transfer.create',
  '/inventory/transfer/:id': 'inventory.transfer.view',
  '/inventory/mutasi': 'inventory.mutasi.view',
  '/inventory/mutasi/new': 'inventory.mutasi.create',
  '/inventory/mutasi/:id': 'inventory.mutasi.view',
  '/inventory/mutasi/:id/checklist': 'inventory.mutasi.view',
  '/inventory/opname': 'inventory.opname.view',
  '/inventory/opname/:id': 'inventory.opname.view',
  '/inventory/opname/:id/count': 'inventory.opname.create',
  '/inventory/opname/:id/dokumen': 'inventory.opname.view',
  '/inventory/adjustment': 'inventory.stock.adjust',
  '/inventory/movements': 'inventory.history.view',
  '/inventory/alerts': 'inventory.alert.view',

  // Accounting
  '/finance': [
    'finance.coa.view',
    'finance.journal.view',
    'finance.cash_transfer.view',
    'finance.ap.view',
    'finance.expense.view',
    'finance.ar.view',
    'finance.asset.view',
    'finance.prive.view',
    'finance.petty_cash.view',
    'finance.report.view',
  ],
  '/finance/coa': 'finance.coa.view',
  '/finance/coa/mappings': 'finance.coa.view',
  '/finance/coa/new': 'finance.coa.create',
  '/finance/coa/:id/edit': 'finance.coa.edit',
  '/finance/coa/:id': 'finance.coa.view',
  '/finance/journal': 'finance.journal.view',
  '/finance/journal/new': 'finance.journal.create',
  '/finance/journal/:id': 'finance.journal.view',
  '/finance/journal/:id/edit': 'finance.journal.create',
  '/finance/cash-transfer': 'finance.cash_transfer.view',
  '/finance/expenses': 'finance.expense.view',
  '/finance/expenses/new': 'finance.expense.create',
  '/finance/expenses/:id': 'finance.expense.view',
  '/finance/expenses/:id/edit': 'finance.expense.create',
  '/finance/petty-cash': 'finance.petty_cash.view',
  '/finance/petty-cash/new': 'finance.petty_cash.create',
  '/finance/petty-cash/:id': 'finance.petty_cash.view',
  '/finance/ar': 'finance.ar.view',
  '/finance/ar/:customerId': 'finance.ar.view',
  '/finance/ap': 'finance.ap.view',
  '/finance/assets': 'finance.asset.view',
  '/finance/prive': 'finance.prive.view',
  '/finance/reports': 'finance.report.view',

  // Staff / HR
  '/hr': [
    'hr.employee.view',
    'hr.attendance.view',
    'hr.contract.view',
    'hr.kpi.view',
    'hr.payroll.view',
    'hr.libur.view',
    'hr.shift.view',
    'hr.leave.view',
    'hr.overtime.view',
  ],
  '/employees': 'hr.employee.view',
  '/hr/employees': 'hr.employee.view',
  '/hr/employees/new': 'hr.employee.create',
  '/hr/employees/:id': 'hr.employee.view',
  '/hr/employees/:id/edit': 'hr.employee.edit',
  '/hr/departments': 'hr.department.view',
  '/hr/divisions': 'hr.division.view',
  '/hr/attendance': 'hr.attendance.view',
  '/hr/attendance/:id': 'hr.attendance.view',
  '/hr/leave': 'hr.leave.view',
  '/hr/leave/new': 'hr.leave.view',
  '/hr/contracts': 'hr.contract.view',
  '/hr/payroll': 'hr.payroll.view',
  '/hr/payroll/calculate': 'hr.payroll.view',
  '/hr/payroll/my-slips': 'hr.payroll.view',
  '/hr/payroll/:id': 'hr.payroll.view',
  '/hr/payroll/:id/payslip': 'hr.payroll.view',
  '/hr/kpi': 'hr.kpi.view',
  '/hr/kpi/assign': 'hr.kpi.create',
  '/hr/kpi/division/:id': 'hr.kpi.view',
  '/hr/kpi/employee/:id': 'hr.kpi.view',
  '/hr/shift-swap': ['hr.shift.view', 'hr.shift_swap.approve'],
  '/hr/shift-swap/new': 'hr.shift.view',
  '/hr/approvals': [
    'hr.leave.approve',
    'hr.libur.approve',
    'hr.attendance.approve',
    'hr.shift_swap.approve',
    'hr.overtime.approve',
  ],
  '/hr/approval/cuti': 'hr.leave.approve',
  '/hr/approval/pengajuan-libur': 'hr.libur.approve',
  '/hr/approval/presensi': 'hr.attendance.approve',
  '/hr/approval/tukar-shift': 'hr.shift_swap.approve',
  '/hr/approval/lembur': 'hr.overtime.approve',
  '/hr/libur': 'hr.libur.view',
  '/hr/shifting': 'hr.shift.view',
  '/hr/shifting/assign/:employeeId': 'hr.shift.view',
  '/hr/kasbon': 'hr.payroll.view',
  '/hr/master-data/cuti': 'hr.leave_type.view',
  '/hr/master-data/denda': 'hr.penalty_type.view',
  '/hr/master-data/komponen-payroll': 'hr.payroll_component.view',
  '/hr/master-data/grade': 'hr.grade.view',
  '/hr/master-data/jabatan': 'hr.position.view',
  '/hr/master-data/working-location': 'master_data.branch.view',
  '/hr/master-data/shift': 'hr.shift_master.view',
  '/hr/master-data/kpi': 'hr.kpi_aspect.view',
  '/hr/master-data/kpi/:divisionId': 'hr.kpi_aspect.view',

  // Purchase / Purchasing
  '/purchasing': [
    'purchasing.po.view',
    'purchasing.goods_receipt.view',
    'purchasing.return.view',
    'purchasing.approval.view',
  ],
  '/purchasing/suppliers': 'master_data.supplier.view',
  '/purchasing/suppliers/new': 'master_data.supplier.create',
  '/purchasing/suppliers/:id': 'master_data.supplier.view',
  '/purchasing/suppliers/:id/edit': 'master_data.supplier.edit',
  '/purchasing/po': 'purchasing.po.view',
  '/purchasing/po/new': 'purchasing.po.create',
  '/purchasing/po/:id': 'purchasing.po.view',
  '/purchasing/po/:id/edit': ['purchasing.po.create', 'purchasing.edit_after_approval'],
  '/purchasing/goods-receipt': 'purchasing.goods_receipt.view',
  '/purchasing/goods-receipt/new': 'purchasing.po.receive',
  '/purchasing/goods-receipt/new/:poId': 'purchasing.po.receive',
  '/purchasing/goods-receipt/:id': 'purchasing.goods_receipt.view',
  '/purchasing/gr': 'purchasing.goods_receipt.view',
  '/purchasing/gr/new': 'purchasing.po.receive',
  '/purchasing/gr/new/:poId': 'purchasing.po.receive',
  '/purchasing/gr/:id': 'purchasing.goods_receipt.view',
  '/purchasing/returns': 'purchasing.return.view',
  '/purchasing/returns/new': 'purchasing.return.view',
  '/purchasing/returns/:id': 'purchasing.return.view',
  '/purchasing/approval': 'purchasing.approval.view',
  '/purchasing/invoices': 'purchasing.po.view',
  '/purchasing/label-print/sheet': 'purchasing.po.view',

  // Users / Roles / Mandatory Rules / Password Requests
  '/users': 'users.user.view',
  '/users/new': 'users.user.create',
  '/users/:id': 'users.user.view',
  '/roles': 'roles.role.view',
  '/roles/new': 'roles.role.create',
  '/roles/:id': 'roles.role.view',
  '/roles/:id/permissions': ['roles.role.view', 'roles.role.edit'],
  '/mandatory-rules': 'roles.mandatory.view',
  '/mandatory-rules/:roleId': 'roles.mandatory.view',
  '/password-requests': 'users.password.approve',

  // Reports
  '/reports/purchase': 'report.purchase.view',
  '/reports/sales': 'report.sales.view',
  '/reports/service': 'report.service.view',
  '/reports/inventory': 'report.inventory.view',
  '/reports/staff': 'report.staff.view',
  '/reports/outlet': 'report.outlet.view',

  // Profile / settings: any authenticated user
  '/profile': [],
  '/settings': [],
  '/unauthorized': [],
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
  return [
    'dashboard.view',
    'dashboard.sales.view',
    'dashboard.inventory.view',
    'dashboard.service.view',
  ];
}

export default function ProtectedRoute({ children }: ProtectedRouteProps) {
  const navigate = useNavigate();
  const location = useLocation();
  const { hasAnyPermission } = usePermissions();
  const [user, setUser] = useState<any>(() => getUser());

  // Re-sync after silent refresh merges updated roles/permissions.
  useEffect(() => {
    const syncUser = () => setUser(getUser());
    window.addEventListener('auth:user-updated', syncUser);
    window.addEventListener('storage', syncUser);
    return () => {
      window.removeEventListener('auth:user-updated', syncUser);
      window.removeEventListener('storage', syncUser);
    };
  }, []);

  // Get required module permissions for current route (any-of)
  const requiredPermissions = useMemo(
    () => getRequiredPermissions(location.pathname),
    [location.pathname],
  );

  // Get user roles to check SUPERADMIN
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

  // HS/SPV/SPV-* may edit their outlet's Kop & Logo even without
  // master_data.branch.view (matches backend branches.controller.ts).
  const canEditBranchBrandingByRole = useMemo(() => {
    if (!matchesRoutePattern('/branches/:id/edit', location.pathname)) {
      return false;
    }
    return userRoles.some(
      (role: string) =>
        role === 'HS' ||
        role === 'SPV' ||
        (typeof role === 'string' && role.startsWith('SPV-')),
    );
  }, [location.pathname, userRoles]);

  // Check if user has permissions array (indicating permission system is active)
  // If no permissions property exists, allow access (backward compatible).
  // An empty permissions array IS active and fails closed.
  const hasPermissionsInUser = useMemo(() => {
    if (!user) return false;
    return 'permissions' in user && Array.isArray(user.permissions);
  }, [user]);

  const userPermissions = useMemo<string[]>(
    () => (Array.isArray(user?.permissions) ? user.permissions : []),
    [user],
  );

  const hasAccess = useMemo(() => {
    // Only bypass when the permission system has not been seeded into the user
    if (!hasPermissionsInUser) {
      return true;
    }

    if (canEditBranchBrandingByRole) {
      return true;
    }

    // Enforce required permission(s) strictly (any-of); no role fallbacks.
    return hasAnyPermission(requiredPermissions);
  }, [
    hasPermissionsInUser,
    hasAnyPermission,
    requiredPermissions,
    canEditBranchBrandingByRole,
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

  if (hasPermissionsInUser && !hasAccess) {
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
