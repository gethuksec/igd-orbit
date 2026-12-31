/**
 * Outlet scope helpers.
 *
 * Branches are split by Branch.type: SALES outlets sell goods/services, while
 * NON_SALES branches (e.g. gudang/logistics sites) must never leak into
 * selling-outlet pickers (POS, public, intake links, fallbacks). HQ-like
 * sites still live in the separate WorkingLocation table. Route outlet
 * queries through outletOnlyWhere() so this split has exactly one place to
 * tighten. No DB view involved.
 */
export const BRANCH_TYPES = ['SALES', 'NON_SALES'] as const;
export type BranchType = (typeof BRANCH_TYPES)[number];

export function outletOnlyWhere<T extends object = Record<string, never>>(
  extra?: T,
): { isActive: true; deletedAt: null; type: 'SALES' } & T {
  return { isActive: true, deletedAt: null, type: 'SALES', ...(extra ?? ({} as T)) };
}

export function activeBranchesWhere<T extends object = Record<string, never>>(
  extra?: T,
): { isActive: true; deletedAt: null } & T {
  return { isActive: true, deletedAt: null, ...(extra ?? ({} as T)) };
}
