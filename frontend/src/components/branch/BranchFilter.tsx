import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useBranchStore } from '@/stores/branchStore';
import { FormSelect } from '@/components/ui/form-select';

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

/**
 * D7 (#62): page-local branch selection — no global context.
 * IGDERP-107 (22-Agu-2026): "Semua Cabang" is the default for multi-branch
 * users on list pages; a single-branch user auto-selects that branch.
 *
 * Switching branch on one page never affects another page. The auto-default
 * only applies until the user makes their own choice — picking a specific
 * branch (or "Semua Cabang") is respected, never overwritten.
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

  const handleSetBranchId = useCallback((id: string) => {
    userTouched.current = true;
    setBranchId(id);
  }, []);

  useEffect(() => {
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
  }, [branches, branchId, defaultAll]);

  return { branchId, setBranchId: handleSetBranchId, branches };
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
 * explicit branch is always chosen).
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

  return (
    <div className="flex items-center gap-2 text-sm">
      {label && <span className="text-muted-foreground whitespace-nowrap">{label}:</span>}
      <FormSelect
        selectSize="sm"
        wrapperClassName={className || 'w-auto min-w-[9rem]'}
        value={value || ''}
        onChange={(e) => onChange(e.target.value)}
      >
        {allowAll && <option value="">Semua Cabang</option>}
        {branches.map((branch) => (
          <option key={branch.id} value={branch.id}>
            {branch.name}
          </option>
        ))}
      </FormSelect>
    </div>
  );
}
