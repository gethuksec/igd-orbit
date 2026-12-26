import { isBranchVisible } from '@/components/shared/PermissionAccordion';
import { PERMISSION_CATALOG } from '@/config/permission-catalog';
import type { PermissionNode } from '@/types/permission';

/**
 * Wildcard-aware permission matching (mirrors backend patternMatchesKey in
 * backend/src/shared/utils/permissions.util.ts).
 * '*' consumes zero or more segments: 'master_data.*.view' matches
 * 'master_data.customer.view' and 'master_data.customer_type.view'.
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

export function collectLeafKeys(nodes: PermissionNode[]): string[] {
  const keys: string[] = [];
  const walk = (node: PermissionNode) => {
    if (node.key) keys.push(node.key);
    for (const c of node.children || []) walk(c);
  };
  for (const n of nodes) walk(n);
  return keys;
}

/** Every concrete leaf key in the canonical permission catalog. */
export const CATALOG_KEYS: string[] = collectLeafKeys(PERMISSION_CATALOG);

/**
 * Expand a user's raw permission patterns (e.g. 'purchasing.*.view') into the
 * concrete catalog keys they cover, so sidebar visibility (exact-match
 * isBranchVisible) honors wildcard role defaults — the D-PERM model.
 */
export function expandPermissions(patterns: string[]): Set<string> {
  const out = new Set<string>();
  for (const p of patterns || []) {
    out.add(p);
    if (!p.includes('*')) continue;
    for (const k of CATALOG_KEYS) {
      if (patternMatchesKey(p, k)) out.add(k);
    }
  }
  return out;
}

/**
 * Check whether any required permission is granted by the user's raw
 * permission patterns. The *user* permission is the pattern side only:
 * a user holding `master_data.customer.create` must NOT satisfy a requirement
 * written as `master_data.*.view`, while `dashboard.*.view` DOES satisfy
 * `dashboard.view`.
 */
export function matchesAnyPermission(userPermissions: string[], required: string[]): boolean {
  if (!required || required.length === 0) return true;
  const perms = Array.isArray(userPermissions) ? userPermissions : [];
  if (perms.length === 0) return false;
  return required.some((req) =>
    perms.some((userPerm) => patternMatchesKey(userPerm, req)),
  );
}

function findNodeByLabel(nodes: PermissionNode[], label: string): PermissionNode | null {
  for (const node of nodes) {
    if (node.label === label) return node;
    if (node.children) {
      const found = findNodeByLabel(node.children, label);
      if (found) return found;
    }
  }
  return null;
}

export function hasCatalogAccessForUser(
  user: { roles?: string[]; role?: { code?: string }; permissions?: string[] } | null | undefined,
  catalogLabel: string,
): boolean {
  const userRoles = user?.roles || (user?.role?.code ? [user.role.code] : []);
  if (userRoles.includes('SUPERADMIN')) return true;

  const node = findNodeByLabel(PERMISSION_CATALOG, catalogLabel);
  if (!node) return false;

  return isBranchVisible(node, expandPermissions(user?.permissions || []));
}
