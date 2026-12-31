import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useBranchStore } from '@/stores/branchStore';
import { FormSelect } from '@/components/ui/form-select';
import { publicService } from '@/services/public.service';
import type { Branch } from '@/services/public.service';

interface UseBranchFilterOptions {
  /**
   * When true (lists, default): multi-branch users default to "Semua Cabang" ('').
   * When false (forms): default to the first-in-list branch so creates always
   * carry an explicit branchId. Client decision (meeting 22 Agu 2026 §1):
   * - 1 branch → auto-select it (both modes).
   * - >1 branch → "Semua Cabang" is the default on lists; forms stay explicit.
   */
  defaultAll?: boolean;
  scope?: 'all' | 'sales';
}

const getStoredUser = (): any => {
  try {
    const raw = localStorage.getItem('user');
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
};

export function isGlobalBranchUser(): boolean {
  const user = getStoredUser();
  const roles: string[] =
    Array.isArray(user?.roles) && user.roles.length > 0
      ? user.roles
      : user?.role?.code
        ? [user.role.code]
        : [];
  return roles.includes('SUPERADMIN') || roles.includes('OWNER');
}

/**
 * Shared fail-closed branch hydration for every authenticated shell.
 *
 * - Global users (SUPERADMIN / OWNER) get all active branches.
 * - Non-global users only get the branches listed in `user.branchIds`; a
 *   missing/empty branchIds array yields an EMPTY list (never all branches).
 * - Re-runs whenever `auth:user-updated` fires (e.g. after a token refresh).
 */
export function useHydrateBranchStore() {
  const setBranches = useBranchStore((s) => s.setBranches);

  useEffect(() => {
    let requestId = 0;

    const loadBranches = async () => {
      const id = ++requestId;
      const user = getStoredUser();
      const isGlobal = isGlobalBranchUser();

      try {
        const data = await publicService.getBranches();
        if (id !== requestId) return;
        const all: Branch[] = Array.isArray(data) ? data : [];

        if (isGlobal) {
          setBranches(all);
          return;
        }

        const branchIds = user?.branchIds;
        if (!Array.isArray(branchIds) || branchIds.length === 0) {
          setBranches([]);
          return;
        }

        setBranches(all.filter((b) => branchIds.includes(b.id)));
      } catch (error) {
        if (id !== requestId) return;
        console.error('Failed to load branches:', error);
        setBranches([]);
      }
    };

    loadBranches();

    const handleUserUpdated = () => {
      loadBranches();
    };
    window.addEventListener('auth:user-updated', handleUserUpdated);
    return () => {
      requestId++;
      window.removeEventListener('auth:user-updated', handleUserUpdated);
    };
  }, [setBranches]);
}

/**
 * D7 (#62): page-local branch selection — no global context.
 * IGDERP-107 (22-Agu-2026): "Semua Cabang" is the default for multi-branch
 * users on list pages; a single-branch user auto-selects that branch.
 *
 * Switching branch on one page never affects another page. The auto-default
 * only applies until the user makes their own choice — picking a specific
 * branch (or "Semua Cabang") is respected, never overwritten, except for a
 * non-global user locked to a single contract branch.
 */
export function useBranchFilter(options?: UseBranchFilterOptions) {
  const defaultAll = options?.defaultAll ?? true;
  const scope = options?.scope ?? 'all';
  const { availableBranches } = useBranchStore();
  const [branchId, setBranchId] = useState<string>('');
  const userTouched = useRef(false);

  const branches = useMemo(
    () =>
      scope === 'sales'
        ? availableBranches.filter((b) => b.type !== 'NON_SALES')
        : availableBranches,
    [availableBranches, scope],
  );

  const isLocked = !isGlobalBranchUser() && branches.length === 1;
  const lockedBranchId = isLocked ? branches[0].id : null;
  const defaultBranchId =
    isLocked && lockedBranchId
      ? lockedBranchId
      : branches.length === 1
        ? branches[0].id
        : !defaultAll && branches.length > 0
          ? branches[0].id
          : '';

  const handleSetBranchId = useCallback(
    (id: string) => {
      if (isLocked && lockedBranchId) {
        // Staff on a single contract branch cannot switch or clear it.
        setBranchId(lockedBranchId);
        return;
      }
      userTouched.current = true;
      setBranchId(id);
    },
    [isLocked, lockedBranchId],
  );

  useEffect(() => {
    if (isLocked && lockedBranchId) {
      if (branchId !== lockedBranchId) setBranchId(lockedBranchId);
      return;
    }
    if (userTouched.current) return;
    if (branchId !== '') return;

    if (branches.length === 1) {
      // Single branch → auto-select it (client decision §1)
      setBranchId(branches[0].id);
    } else if (!defaultAll && branches.length > 0) {
      // Forms: fall back to the first-in-list branch (decision #32)
      setBranchId(branches[0].id);
    }
    // Multi-branch lists: stay on '' = "Semua Cabang"
  }, [branches, branchId, defaultAll, isLocked, lockedBranchId]);

  return { branchId, setBranchId: handleSetBranchId, branches, isLocked, defaultBranchId };
}

interface BranchFilterSelectProps {
  value: string;
  onChange: (branchId: string) => void;
  allowAll?: boolean;
  label?: string;
  className?: string;
  scope?: 'all' | 'sales';
}

/**
 * Compact per-page branch filter dropdown. `allowAll` adds a "Semua Cabang"
 * option (used on list pages per IGDERP-107; forms pass allowAll=false so an
 * explicit branch is always chosen). For a non-global user with a single
 * contract branch the select is locked to that branch.
 */
export function BranchFilterSelect({
  value,
  onChange,
  allowAll = false,
  label = 'Cabang',
  className = '',
  scope = 'all',
}: BranchFilterSelectProps) {
  const { availableBranches } = useBranchStore();
  const branches = useMemo(
    () =>
      scope === 'sales'
        ? availableBranches.filter((b) => b.type !== 'NON_SALES')
        : availableBranches,
    [availableBranches, scope],
  );

  const isLocked = !isGlobalBranchUser() && branches.length === 1;
  const effectiveValue = isLocked ? branches[0].id : value || '';

  return (
    <div className="flex items-center gap-2 text-sm">
      {label && <span className="text-muted-foreground whitespace-nowrap">{label}:</span>}
      <FormSelect
        selectSize="sm"
        wrapperClassName={className || 'w-auto min-w-[9rem]'}
        value={effectiveValue}
        disabled={isLocked}
        title={isLocked ? 'Cabang terkunci sesuai kontrak kerja' : undefined}
        onChange={(e) => {
          if (isLocked) return;
          onChange(e.target.value);
        }}
      >
        {allowAll && !isLocked && <option value="">Semua Cabang</option>}
        {branches.map((branch) => (
          <option key={branch.id} value={branch.id}>
            {branch.name}
          </option>
        ))}
      </FormSelect>
    </div>
  );
}
