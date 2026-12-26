import { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import { PERMISSION_CATALOG } from '@/config/permission-catalog';

import type { PermissionNode } from '@/types/permission';

interface PermissionAccordionProps {
  value: string[];
  onChange: (keys: string[]) => void;
  search?: string;
  disabled?: boolean;
}

export function countChecked(node: PermissionNode, checkedSet: Set<string>): number {
  let n = 0;
  if (node.key && checkedSet.has(node.key)) n++;
  for (const c of node.children || []) n += countChecked(c, checkedSet);
  return n;
}

function countTotal(node: PermissionNode): number {
  let n = 0;
  if (node.key) n++;
  for (const c of node.children || []) n += countTotal(c);
  return n;
}

/** Collect every leaf key under a node (used by group select-all / clear-all). */
function collectNodeLeafKeys(node: PermissionNode): string[] {
  const keys: string[] = [];
  if (node.key) keys.push(node.key);
  for (const c of node.children || []) keys.push(...collectNodeLeafKeys(c));
  return keys;
}

/**
 * Bottom-up visibility check: a branch is visible if any descendant leaf's key exists in checkedSet.
 */
export function isBranchVisible(node: PermissionNode, checkedSet: Set<string>): boolean {
  if (node.key && checkedSet.has(node.key)) return true;
  if (node.children) return node.children.some((c) => isBranchVisible(c, checkedSet));
  return false;
}

/** Filter the catalog tree by search query (matches node label or key). */
function filterCatalog(nodes: PermissionNode[], query: string): PermissionNode[] {
  const q = query.trim().toLowerCase();
  if (!q) return nodes;

  const matches = (node: PermissionNode) =>
    node.label.toLowerCase().includes(q) ||
    (node.key ? node.key.toLowerCase().includes(q) : false);

  const walk = (node: PermissionNode): PermissionNode | null => {
    if (node.children && node.children.length > 0) {
      // A matching branch shows its full subtree.
      if (matches(node)) return node;
      const children = node.children
        .map(walk)
        .filter((c): c is PermissionNode => c !== null);
      return children.length > 0 ? { ...node, children } : null;
    }
    return matches(node) ? node : null;
  };

  return nodes.map(walk).filter((n): n is PermissionNode => n !== null);
}

function IndeterminateCheckbox({
  checked,
  indeterminate,
  disabled,
  onCheckedChange,
  label,
  className,
}: {
  checked: boolean;
  indeterminate?: boolean;
  disabled?: boolean;
  onCheckedChange: (checked: boolean) => void;
  label: string;
  className?: string;
}) {
  const ref = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (ref.current) ref.current.indeterminate = Boolean(indeterminate) && !checked;
  }, [indeterminate, checked]);

  return (
    <Checkbox
      ref={ref}
      checked={checked}
      disabled={disabled}
      aria-label={label}
      title={label}
      onCheckedChange={onCheckedChange}
      className={className}
    />
  );
}

export default function PermissionAccordion({
  value,
  onChange,
  search = '',
  disabled = false,
}: PermissionAccordionProps) {
  const checkedSet = useMemo(() => new Set(value), [value]);
  const filteredCatalog = useMemo(
    () => filterCatalog(PERMISSION_CATALOG, search),
    [search],
  );
  const hasSearch = search.trim().length > 0;

  return (
    <div className="space-y-3">
      {filteredCatalog.length === 0 && (
        <div className="text-center py-8 text-sm text-gray-400 dark:text-gray-500">
          Tidak ada hak yang cocok dengan pencarian "{search}"
        </div>
      )}
      {filteredCatalog.map((menu: PermissionNode, i: number) => (
        <Section
          key={menu.label + i}
          node={menu}
          checkedSet={checkedSet}
          value={value}
          onChange={onChange}
          depth={0}
          disabled={disabled}
          forceExpanded={hasSearch}
        />
      ))}
    </div>
  );
}

function Section({
  node,
  checkedSet,
  value,
  onChange,
  depth,
  disabled,
  forceExpanded,
}: {
  node: PermissionNode;
  checkedSet: Set<string>;
  value: string[];
  onChange: (keys: string[]) => void;
  depth: number;
  disabled: boolean;
  forceExpanded: boolean;
}) {
  const [expanded, setExpanded] = useState(depth < 2);
  const isExpanded = forceExpanded || expanded;

  // Leaf with a key → render checkbox
  if (node.key && (!node.children || node.children.length === 0)) {
    const checked = checkedSet.has(node.key);
    return (
      <div className="flex items-center gap-2 py-1.5 px-2 rounded-md hover:bg-gray-50 dark:hover:bg-gray-800 group">
        <Checkbox
          id={`perm-${node.key}`}
          checked={checked}
          disabled={disabled}
          onCheckedChange={() => {
            if (disabled) return;
            const next = new Set(value);
            if (next.has(node.key!)) next.delete(node.key!);
            else next.add(node.key!);
            onChange([...next].sort());
          }}
          className="data-[state=checked]:bg-primary-600"
        />
        <Label
          htmlFor={`perm-${node.key}`}
          className={`text-sm flex-1 group-hover:text-primary-700 dark:group-hover:text-primary-300 transition-colors ${
            disabled ? 'cursor-default' : 'cursor-pointer'
          }`}
        >
          {node.label}
        </Label>
      </div>
    );
  }

  // Branch → collapsible section
  if (node.children && node.children.length > 0) {
    const checked = countChecked(node, checkedSet);
    const total = countTotal(node);
    const hasAny = checked > 0;
    const visibleKeys = collectNodeLeafKeys(node);
    const allSelected = visibleKeys.length > 0 && checked === total;
    const someSelected = checked > 0 && !allSelected;

    const toggleBranch = () => {
      if (disabled) return;
      const next = new Set(value);
      if (allSelected) {
        for (const k of visibleKeys) next.delete(k);
      } else {
        for (const k of visibleKeys) next.add(k);
      }
      onChange([...next].sort());
    };

    return (
      <div className={depth === 0 ? 'border border-gray-200 dark:border-gray-700 rounded-lg overflow-hidden' : ''}>
        {/* Header row */}
        <div
          className={`w-full flex items-center gap-2 pr-3 transition-colors ${
            depth === 0
              ? 'bg-gray-50 dark:bg-gray-950 hover:bg-gray-100 dark:hover:bg-gray-800 font-semibold text-gray-800 dark:text-gray-200'
              : 'hover:bg-gray-50 dark:hover:bg-gray-800 font-medium text-gray-700 dark:text-gray-300'
          } ${hasAny ? 'text-primary-800 dark:text-primary-200' : ''}`}
        >
          <button
            type="button"
            onClick={() => setExpanded(!expanded)}
            className="flex items-center gap-2 flex-1 min-w-0 text-left pl-3 py-2.5"
          >
            {isExpanded ? (
              <ChevronDown className="w-4 h-4 shrink-0 text-gray-400 dark:text-gray-500" />
            ) : (
              <ChevronRight className="w-4 h-4 shrink-0 text-gray-400 dark:text-gray-500" />
            )}
            <span className="flex-1 text-sm">{node.label}</span>
            <span className={`text-xs px-2 py-0.5 rounded-full ${
              hasAny
                ? 'bg-primary-100 dark:bg-primary-950 text-primary-700 dark:text-primary-300'
                : 'bg-gray-100 dark:bg-gray-800 text-gray-500 dark:text-gray-400'
            }`}>
              {checked}/{total}
            </span>
          </button>
          <IndeterminateCheckbox
            checked={allSelected}
            indeterminate={someSelected}
            disabled={disabled || visibleKeys.length === 0}
            onCheckedChange={toggleBranch}
            label={`Pilih semua ${node.label}`}
            className="data-[state=checked]:bg-primary-600 shrink-0"
          />
        </div>

        {/* Children */}
        {isExpanded && (
          <div className={depth === 0 ? 'p-3 space-y-1' : 'ml-4 space-y-0.5 mt-0.5'}>
            {node.children.map((child, i) => (
              <Section
                key={child.label + (child.key || '') + i}
                node={child}
                checkedSet={checkedSet}
                value={value}
                onChange={onChange}
                depth={depth + 1}
                disabled={disabled}
                forceExpanded={forceExpanded}
              />
            ))}
          </div>
        )}
      </div>
    );
  }

  return null;
}
