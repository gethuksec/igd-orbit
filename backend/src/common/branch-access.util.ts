import { ForbiddenException } from '@nestjs/common';

/**
 * Roles that can see every branch (no branch scoping).
 */
export const GLOBAL_ROLES = ['SUPERADMIN', 'OWNER'] as const;

const JAKARTA_OFFSET_MS = 7 * 60 * 60 * 1000;

/** UTC-midnight Date representing the Asia/Jakarta calendar day of `date`. */
function jakartaDateOnly(date: Date = new Date()): Date {
  const w = new Date(date.getTime() + JAKARTA_OFFSET_MS);
  return new Date(Date.UTC(w.getUTCFullYear(), w.getUTCMonth(), w.getUTCDate()));
}

export interface BranchFilter {
  /** A specific branch the caller may read (enforced against user access). */
  branchId?: string;
  /** All branches the caller may read — used when no specific branch was requested. */
  branchIds?: string[];
  /** True for global roles (SUPERADMIN/OWNER): no branch restriction at all. */
  all: boolean;
}

/** True when the user holds a global role (SUPERADMIN or OWNER). */
export function isGlobalBranchUser(
  user?: { roles?: string[]; role?: { code?: string } } | null,
): boolean {
  const roles: any[] = Array.isArray(user?.roles) ? user!.roles! : [];
  const roleCode = user?.role?.code;
  const isGlobal = (code: any) => (GLOBAL_ROLES as readonly string[]).includes(code);
  return roles.some(isGlobal) || (typeof roleCode === 'string' && isGlobal(roleCode));
}

/**
 * Resolve the branch ids granted by the user's active employment contract.
 * Date boundary follows Asia/Jakarta calendar days (stored as UTC midnight in
 * the `@db.Date` contract columns), matching the active-contract login gate.
 * Fail-closed: no employee / no active contract / no active branch → [].
 */
export async function resolveActiveContractBranchIds(
  prisma: any,
  userId: string,
  now: Date = new Date(),
): Promise<string[]> {
  const findMany = prisma?.contract?.findMany?.bind(prisma.contract);
  if (!findMany) return [];

  const today = jakartaDateOnly(now);
  const contracts = await findMany({
    where: {
      status: 'active',
      startDate: { lte: today },
      OR: [{ endDate: null }, { endDate: { gte: today } }],
      employee: { userId, isActive: true, deletedAt: null },
    },
    select: {
      contractBranches: {
        where: { branch: { isActive: true } },
        select: { branchId: true },
      },
    },
  });

  const branchIds = new Set<string>();
  for (const contract of contracts ?? []) {
    for (const cb of contract?.contractBranches ?? []) {
      if (typeof cb?.branchId === 'string' && cb.branchId.length > 0) {
        branchIds.add(cb.branchId);
      }
    }
  }
  return [...branchIds];
}

/**
 * Resolve the branch scope for list/read endpoints.
 *
 * Client decision (meeting 22 Agu 2026, §1 Filter Cabang/Outlet):
 * - User with 1 branch → auto-select that branch (FE handles the default).
 * - User with >1 branch → "Semua Cabang" is the default → list endpoints must
 *   return data across ALL branches the user can access (IN userBranchIds),
 *   never fall back to the first branch.
 * - Branches the user has no access to are never returned.
 *
 * Fail-closed: non-global users with no active contract branch get a 403.
 *
 * Returns:
 * - { branchId, all: true }            → global role, optional explicit branch
 * - { branchId, all: false }           → non-global, explicit allowed branch
 * - { branchIds, all: false }          → non-global, no branch → all accessible branches
 */
export function resolveBranchFilter(
  req: { user?: any },
  branchId?: string,
): BranchFilter {
  // Global roles can access any / all branches
  if (isGlobalBranchUser(req?.user)) {
    return { branchId, all: true };
  }

  const userBranchIds = req?.user?.branchIds;

  // Fail-closed: missing/empty contract branches never mean "all branches"
  if (!Array.isArray(userBranchIds) || userBranchIds.length === 0) {
    throw new ForbiddenException('Anda tidak memiliki cabang kontrak aktif.');
  }

  // If a specific branch is requested, ensure it is allowed
  if (branchId) {
    if (!userBranchIds.includes(branchId)) {
      throw new ForbiddenException('Anda tidak memiliki akses ke cabang ini.');
    }
    return { branchId, all: false };
  }

  // No branch specified → all accessible branches (client decision 22-Agu-2026)
  return { branchIds: userBranchIds, all: false };
}

/** Assert that a specific target branch is within the caller's allowed scope. */
export function assertBranchAllowed(
  req: { user?: any },
  targetBranchId?: string | null,
): void {
  if (isGlobalBranchUser(req?.user)) return;
  const userBranchIds = req?.user?.branchIds;
  if (
    !targetBranchId ||
    !Array.isArray(userBranchIds) ||
    !userBranchIds.includes(targetBranchId)
  ) {
    throw new ForbiddenException('Anda tidak memiliki akses ke cabang ini.');
  }
}

/** Convert a resolved BranchFilter into a Prisma branchId where-clause value. */
export function toPrismaBranchWhere(
  filter: BranchFilter,
): string | { in: string[] } | undefined {
  if (filter.branchId) return filter.branchId;
  if (!filter.all && filter.branchIds) return { in: filter.branchIds };
  return undefined;
}
