import { useEffect, useRef, useState } from 'react';
import { Search } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import { formatCurrency } from '@/utils/format';
import { formatWilayahLabel } from '@/utils/uppercase-input';
import {
  customerKontak,
  customerTierName,
  type CachedCustomer,
} from '@/services/pos-catalog.service';

export interface CustomerSearchComboboxProps {
  value: string;
  onChange?: (value: string) => void;
  onValueChange?: (value: string) => void;
  customers?: CachedCustomer[];
  results?: CachedCustomer[];
  onSelect: (customer: CachedCustomer) => void;
  placeholder?: string;
  disabled?: boolean;
  className?: string;
  inputClassName?: string;
  emptyText?: string;
  loading?: boolean;
}

function tierPillClass(tier?: string | null): string {
  const key = String(tier || '').toUpperCase();
  if (key === 'PLATINUM')
    return 'border-blue-300 bg-blue-50 text-blue-700 dark:border-blue-700 dark:bg-blue-950 dark:text-blue-300';
  if (key === 'GOLD')
    return 'border-amber-300 bg-amber-50 text-amber-700 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-300';
  if (key === 'SILVER')
    return 'border-gray-300 bg-gray-100 text-gray-700 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-300';
  return 'border-gray-200 text-gray-500 dark:border-gray-700 dark:text-gray-400';
}

function linkedBranchIdOf(c: any): string | null {
  const id = c?.linkedBranchId ?? c?.linkedBranch?.id ?? null;
  return id ? String(id) : null;
}

function linkedBranchNameOf(c: any): string | null {
  const name = c?.linkedBranchName ?? c?.linkedBranch?.name ?? null;
  return name ? String(name) : null;
}

/**
 * Stitch 2-line PoS/Smart Repair customer search dropdown.
 * Line 1: name + Outlet badge + tier pill.
 * Line 2: phone/kontak · wilayah label + right-aligned deposit.
 */
export function CustomerSearchCombobox({
  value,
  onChange,
  onValueChange,
  customers,
  results,
  onSelect,
  placeholder = 'Cari pelanggan...',
  disabled,
  className,
  inputClassName,
  emptyText = 'Pelanggan tidak ditemukan',
  loading = false,
}: CustomerSearchComboboxProps) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const rows = customers ?? results ?? [];
  const setQuery = onChange ?? onValueChange ?? (() => undefined);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const showDropdown = open && value.trim() !== '';

  return (
    <div ref={containerRef} className={cn('relative', className)}>
      <Input
        value={value}
        onChange={(e) => {
          setQuery(e.target.value);
          setOpen(true);
        }}
        disabled={disabled}
        onFocus={() => setOpen(true)}
        placeholder={placeholder}
        data-caps="off"
        className={cn('h-9 pr-8 text-sm', inputClassName)}
      />
      <Search className="pointer-events-none absolute right-2 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400 dark:text-gray-500" />
      {showDropdown && (
        <div className="absolute z-50 mt-1 w-full overflow-hidden rounded-lg border border-gray-200 bg-white shadow-xl dark:border-gray-700 dark:bg-gray-900">
          <div className="max-h-64 overflow-y-auto">
            {rows.length === 0 ? (
              <div className="px-3.5 py-3 text-xs text-gray-500 dark:text-gray-400">
                {loading ? 'Mencari pelanggan...' : emptyText}
              </div>
            ) : (
              rows.map((c: any) => {
                const kontak = customerKontak(c) || c.email || '';
                const tier = customerTierName(c);
                const dep = c.deposit ?? c.depositBalance;
                const depNum =
                  typeof dep === 'object' && dep?.toNumber ? Number(dep.toNumber()) : Number(dep ?? 0);
                const linkedBranchId = linkedBranchIdOf(c);
                const linkedBranchName = linkedBranchNameOf(c);
                const wilayah = formatWilayahLabel(c.subdistrict, c.city, c.province);
                return (
                  <button
                    key={c.id}
                    type="button"
                    className="flex w-full flex-col gap-1 border-b border-gray-200 px-3.5 py-2.5 text-left transition-colors last:border-b-0 hover:bg-gray-100 dark:border-gray-700 dark:hover:bg-gray-800"
                    onClick={() => {
                      setOpen(false);
                      onSelect(c);
                    }}
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-medium text-gray-900 dark:text-gray-100">
                        {c.name || c.fullName}
                      </span>
                      {linkedBranchId && (
                        <Badge
                          variant="outline"
                          className="h-4 border-amber-300 bg-amber-50 px-1.5 py-0 text-[10px] font-medium text-amber-800 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-200"
                          title={
                            linkedBranchName
                              ? `Terhubung ke outlet ${linkedBranchName}`
                              : 'Pelanggan terhubung ke outlet'
                          }
                        >
                          Outlet
                        </Badge>
                      )}
                      {tier && (
                        <span
                          className={`rounded-full border px-2 py-0.5 text-xs font-medium ${tierPillClass(c.tier?.code || tier)}`}
                        >
                          {tier}
                        </span>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      {kontak && (
                        <span className="font-mono tabular-nums text-gray-700 dark:text-gray-300">
                          {kontak}
                        </span>
                      )}
                      {kontak && wilayah && (
                        <span className="text-gray-500 dark:text-gray-400">·</span>
                      )}
                      {wilayah && (
                        <span className="text-gray-500 dark:text-gray-400">{wilayah}</span>
                      )}
                      <span
                        className={`ml-auto font-mono tabular-nums ${
                          Number(depNum) > 0
                            ? 'text-green-700 dark:text-green-300'
                            : 'text-gray-500 dark:text-gray-400'
                        }`}
                      >
                        Deposit: {formatCurrency(Number.isFinite(depNum) ? depNum : 0)}
                      </span>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export default CustomerSearchCombobox;
