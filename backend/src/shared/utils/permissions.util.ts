/**
 * Shared permission utilities — SINGLE source of truth for the permission model.
 *
 * Decision (Plane #61 D-PERM, 2026-08-06):
 * - Static permission-key catalog in code (no DB catalog table)
 * - ONE merge function used by login, refresh, jwt.strategy, user detail, guards
 * - Redis permVersion (`auth:ver:{userId}`) invalidates JWTs on permission changes
 *
 * NOTE: legacy RolePermission junction dropped in D1 — the merge now reads only
 * role.defaultPermissions minus assignment.deniedPermissions. Wildcard keys that
 * the junction used to serve (e.g. `master_data.*.view`) were ported into
 * defaultPermissions by the D1 data migration (d1-org-architecture.sql).
 */

/** Redis key prefix for the per-user permission version. */
export const PERM_VERSION_PREFIX = 'auth:ver:';

export function getPermissionVersionKey(userId: string): string {
  return `${PERM_VERSION_PREFIX}${userId}`;
}

/**
 * Bump a user's permission version — invalidates all currently-issued JWTs
 * (they carry an older permVer claim → jwt.strategy returns 401 → client
 * auto-refreshes via T22 and gets a fresh token with new permissions).
 */
export async function bumpPermissionVersion(
  redis: { incr(key: string): Promise<number> },
  userId: string,
): Promise<void> {
  try {
    await redis.incr(getPermissionVersionKey(userId));
  } catch (e) {
    // Redis unavailable — fail open but log. Security relies on Redis being up;
    // without the bump, changes apply at next login/refresh (≤ JWT lifetime).
    console.warn(
      `[D-PERM] Could not bump permission version for user ${userId}:`,
      e,
    );
  }
}

/**
 * Shape of a userRole row with everything the merge needs.
 * Compatible with Prisma's include: { role: true }
 */
export interface MergeUserRole {
  role: {
    code?: string;
    defaultPermissions?: string[];
  };
  deniedPermissions?: string[];
  grantedPermissions?: string[];
}

/**
 * THE single merge function.
 *
 * effective = (∪ role.defaultPermissions ∪ allowlisted grantedPermissions)
 *           − (∪ assignment.deniedPermissions)   // deny always wins (IGDERP-141)
 *
 * Used by: auth login, auth refresh, jwt.strategy, user detail, roles service.
 */
/**
 * Wildcard-aware permission matching (decision #31 deny-only rule).
 * '*' consumes zero or more segments: 'dashboard.*.view' matches 'dashboard.view'
 * and 'dashboard.pos.view'; exact keys match themselves.
 */
export function patternMatchesKey(pattern: string, key: string): boolean {
  const p = pattern.split('.');
  const k = key.split('.');
  const m = p.length;
  const n = k.length;
  const dp: boolean[][] = Array.from({ length: m + 1 }, () => Array(n + 1).fill(false));
  dp[0][0] = true;
  for (let i = 1; i <= m; i++) {
    for (let j = 0; j <= n; j++) {
      if (p[i - 1] === '*') {
        dp[i][j] = dp[i - 1][j] || (j > 0 && dp[i][j - 1]);
      } else if (j > 0) {
        dp[i][j] = dp[i - 1][j - 1] && p[i - 1] === k[j - 1];
      }
    }
  }
  return dp[m][n];
}

/** True if `permission` is covered by any of the role's default permission patterns. */
export function isPermissionWithinDefaults(
  permission: string,
  defaultPermissions: string[],
): boolean {
  return (defaultPermissions || []).some(
    (p) => p === permission || patternMatchesKey(p, permission),
  );
}

/**
 * IGDERP-141 (Plan C): allowlisted feature grants.
 * A grant may ADD only these keys beyond role defaults; deny still wins.
 * NEVER put user-management / finance / admin keys here.
 * First feature: "Akses POS" for CS (27 Aug §10 #6, decision C).
 */
export const GRANTABLE_PERMISSIONS: string[] = ['action.pos.create', 'action.pos.edit'];

export function computeEffectivePermissions(userRoles: MergeUserRole[]): string[] {
  const permissionSet = new Set<string>();
  const denied = new Set<string>();

  for (const ur of userRoles || []) {
    // New model: role.defaultPermissions (junction tables dropped in D1)
    for (const perm of ur.role?.defaultPermissions || []) {
      permissionSet.add(perm);
    }
    for (const deniedPerm of ur.deniedPermissions || []) {
      denied.add(deniedPerm);
    }
  }

  // Add allowlisted feature grants (IGDERP-141) — BEFORE denies so deny always wins
  for (const ur of userRoles || []) {
    for (const granted of ur.grantedPermissions || []) {
      if (GRANTABLE_PERMISSIONS.includes(granted)) {
        permissionSet.add(granted);
      }
    }
  }

  // Wildcard-before-deny: if a denied key falls under a wildcard grant, expand
  // that wildcard into concrete catalog keys and drop the raw wildcard so only
  // the denied leaves are removed (siblings survive).
  if (denied.size > 0) {
    const wildcards = [...permissionSet].filter((perm) => perm.includes('*'));
    for (const pattern of wildcards) {
      const deniedHitsWildcard = [...denied].some(
        (deniedPerm) =>
          deniedPerm === pattern || patternMatchesKey(pattern, deniedPerm),
      );
      if (!deniedHitsWildcard) continue;
      permissionSet.delete(pattern);
      for (const key of PERMISSION_CATALOG) {
        if (!key.includes('*') && patternMatchesKey(pattern, key)) {
          permissionSet.add(key);
        }
      }
    }
  }

  // Subtract deniedPermissions (deny wins over defaults AND grants)
  for (const perm of [...permissionSet]) {
    if (
      [...denied].some(
        (deniedPerm) =>
          deniedPerm === perm || patternMatchesKey(deniedPerm, perm),
      )
    ) {
      permissionSet.delete(perm);
    }
  }

  return [...permissionSet].sort();
}

/**
 * Static permission-key catalog (vocabulary of everything gating code may check).
 * Mirrors frontend/src/config/permission-catalog.ts — keep in sync.
 * Sourced from the union of role.default_permissions in prod (2026-08-06, ~100 keys)
 * plus the legacy module-wildcard keys served by the old junction.
 */
export const PERMISSION_CATALOG: string[] = [
  // Dashboard
  'dashboard.view',
  'dashboard.sales.view',
  'dashboard.inventory.view',
  'dashboard.service.view',
  'dashboard.*.view',
  // Master Data
  'master_data.customer.view',
  'master_data.customer.create',
  'master_data.customer.edit',
  'master_data.customer.delete',
  'master_data.customer_type.view',
  'master_data.customer_tier.view',
  'master_data.payment_term.view',
  'master_data.payment_method.view',
  'master_data.product.view',
  'master_data.product.create',
  'master_data.product.edit',
  'master_data.product.delete',
  'master_data.category.view',
  'master_data.category.create',
  'master_data.category.edit',
  'master_data.category.delete',
  'master_data.brand.view',
  'master_data.brand.create',
  'master_data.brand.edit',
  'master_data.brand.delete',
  'master_data.color.view',
  'master_data.unit.view',
  'master_data.size.view',
  'master_data.product_grade.view',
  'master_data.rack.view',
  'master_data.supplier.view',
  'master_data.supplier.create',
  'master_data.supplier.edit',
  'master_data.supplier.delete',
  'master_data.expedition.view',
  'master_data.branch.view',
  'master_data.warehouse.view',
  'master_data.stock_correction.view',
  'master_data.service_type.view',
  'master_data.service_type.create',
  'master_data.service_type.edit',
  'master_data.service_type.delete',
  'master_data.service_checkpoint.view',
  'service.checkpoint.view',
  'service.checkpoint.create',
  'service.checkpoint.edit',
  'service.checkpoint.delete',
  'master_data.device_type.view',
  'master_data.*.view',
  // Purchase
  'purchasing.po.view',
  'purchasing.po.create',
  'purchasing.po.approve',
  'purchasing.po.receive',
  'purchasing.edit_after_approval',
  'purchasing.goods_receipt.view',
  'purchasing.return.view',
  'purchasing.approval.view',
  'purchasing.supplier.view',
  'purchasing.supplier.create',
  'purchasing.supplier.edit',
  'purchasing.*.view',
  // Sales
  'action.pos.create',
  'action.pos.edit',
  'sales.history.view',
  'sales.retur.view',
  'sales.retur.create',
  'sales.*.view',
  // Service
  'action.service.smart_repair.create',
  'action.service.smart_repair.work',
  'action.service.smart_repair.queue_all',
  'service.price.edit',
  'service.order.view',
  'service.order.my',
  'action.service.create',
  'action.service.edit',
  'action.service.delete',
  'action.service.assign',
  'service.return.view',
  'service.return.create',
  'service.return.edit',
  'service.return.approve',
  'service.*.view',
  // Inventory
  'inventory.stock.view',
  'inventory.stock.adjust',
  'inventory.request.view',
  'inventory.request.approve',
  'inventory.stock_in.view',
  'inventory.stock_in.create',
  'inventory.stock_out.view',
  'inventory.stock_out.create',
  'inventory.transfer.view',
  'inventory.transfer.create',
  'inventory.transfer.approve',
  'inventory.mutasi.view',
  'inventory.mutasi.create',
  'inventory.opname.view',
  'inventory.opname.create',
  'inventory.opname.approve',
  'inventory.history.view',
  'inventory.alert.view',
  'inventory.rack.capacity.edit',
  'inventory.rack.correction.request',
  'inventory.rack.correction.review',
  'inventory.*.view',
  // Accounting
  'finance.coa.view',
  'finance.coa.create',
  'finance.coa.edit',
  'finance.journal.view',
  'finance.journal.create',
  'finance.cash_transfer.view',
  'finance.cash_transfer.create',
  'finance.ap.view',
  'finance.expense.view',
  'finance.expense.create',
  'finance.expense.approve',
  'finance.expense.pay',
  'finance.expense.delete',
  'finance.ar.view',
  'finance.ar.create',
  'finance.asset.view',
  'finance.prive.view',
  'finance.petty_cash.view',
  'finance.petty_cash.create',
  'finance.report.view',
  'finance.*.view',
  // Staff (HR)
  'hr.employee.view',
  'hr.employee.create',
  'hr.employee.edit',
  'hr.employee.deactivate',
  'hr.attendance.view',
  'hr.contract.view',
  'hr.kpi.view',
  'hr.kpi.create',
  'hr.kpi.score',
  'hr.kpi.lock',
  'hr.payroll.view',
  'hr.libur.view',
  'hr.shift.view',
  'hr.leave.view',
  'hr.leave.approve',
  'hr.libur.approve',
  'hr.attendance.approve',
  'hr.shift_swap.approve',
  'hr.overtime.view',
  'hr.overtime.approve',
  'hr.leave_type.view',
  'hr.penalty_type.view',
  'hr.payroll_component.view',
  'hr.department.view',
  'hr.division.view',
  'hr.grade.view',
  'hr.position.view',
  'hr.shift_master.view',
  'hr.kpi_aspect.view',
  'hr.*.view',
  'action.employee.access',
  // Report
  'report.purchase.view',
  'report.sales.view',
  'report.service.view',
  'report.inventory.view',
  'report.staff.view',
  'report.outlet.view',
  'report.outlet.manage',
  'report.*.view',
  // Administrator
  'users.user.view',
  'users.user.create',
  'users.user.edit',
  'users.user.deactivate',
  'roles.role.view',
  'roles.role.create',
  'roles.role.edit',
  'roles.role.delete',
  'roles.mandatory.view',
  'admin.audit_log.view',
  'admin.approval.view',
  'admin.general.barcode.view',
  'admin.general.notifications.view',
  'admin.general.view',
  'admin.sync.whatsapp.view',
  'admin.sync.marketplace.view',
  'admin.sync.website.view',
  'admin.sync.platform.view',
  'users.password.approve',
  'users.*.view',
  'roles.*.view',
  'admin.*.view',
];

/** Retired keys kept only for migration/back-compat reads (never active grants). */
export const LEGACY_PERMISSION_KEYS: string[] = [
  'menu.dashboard',
  'menu.pos',
  'menu.service',
  'menu.sales',
  'menu.master-data',
  'menu.inventory',
  'menu.finance',
  'menu.purchasing',
  'menu.hr',
  'menu.users',
  'menu.branches',
  'action.view',
  'master_data.attribute.view',
  'master_data.attribute.create',
  'master_data.attribute.edit',
  'master_data.attribute.delete',
  'sales.pos.view',
  'sales.pos.create',
  'sales.pos.edit',
  'sales.pos.delete',
  'sales.returns.create',
  'branch.view',
];

/** SUPERADMIN always bypasses permission checks (hardcoded everywhere). */
export const SUPERADMIN_ROLE = 'SUPERADMIN';

/** True if the user holds SUPERADMIN or any of their permissions matches the required key. */
export function hasUserPermission(
  user: { roles?: string[]; role?: { code?: string }; permissions?: string[] } | undefined,
  requiredPermission: string,
): boolean {
  if (
    user?.roles?.includes(SUPERADMIN_ROLE) ||
    user?.role?.code === SUPERADMIN_ROLE
  ) {
    return true;
  }
  return (
    Array.isArray(user?.permissions) &&
    user.permissions.some(
      (userPerm) =>
        userPerm === requiredPermission ||
        patternMatchesKey(userPerm, requiredPermission) ||
        (requiredPermission.includes('*') &&
          patternMatchesKey(requiredPermission, userPerm)),
    )
  );
}

/** True if the user has ANY of the required permissions (OR semantics). */
export function hasAnyUserPermission(
  user: any,
  requiredPermissions: string[],
): boolean {
  if (!Array.isArray(requiredPermissions) || requiredPermissions.length === 0) {
    return true;
  }
  return requiredPermissions.some((requiredPermission) =>
    hasUserPermission(user, requiredPermission),
  );
}
