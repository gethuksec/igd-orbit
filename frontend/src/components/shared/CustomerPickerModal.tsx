import { useEffect, useMemo, useRef, useState } from 'react';
import { Search } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { api } from '@/services/api';
import { formatCurrency } from '@/utils/format';
import { formatWilayahLabel } from '@/utils/uppercase-input';
import {
  customerKontak,
  customerTierName,
  getCachedCatalog,
  splitQueryWords,
  type CachedCustomer,
} from '@/services/pos-catalog.service';

export interface CustomerPickerModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSelect: (customer: CachedCustomer) => void;
  isOnline?: boolean;
  offlineCustomers?: CachedCustomer[];
}

const PICKER_LIMIT = 50;
const DEBOUNCE_MS = 250;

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

function normalize(value: any): string {
  return (value ?? '').toString().toLowerCase();
}

function filterOfflineCustomers(
  customers: CachedCustomer[],
  query: string,
): CachedCustomer[] {
  const words = splitQueryWords(query);
  if (words.length === 0) return customers.slice(0, PICKER_LIMIT);
  const getTexts = (c: CachedCustomer) => [
    c.name,
    c.fullName,
    c.customerCode,
    c.phone,
    c.alternatePhone,
    c.kontak,
    c.email,
    c.address,
    c.subdistrict,
    c.city,
    c.province,
    c.tierName,
    c.tier?.name,
  ];
  const matched = customers.filter((c) => {
    const haystacks = getTexts(c).map(normalize);
    return words.every((w) => haystacks.some((h) => h.includes(w)));
  });
  const phrase = words.join(' ');
  return matched
    .map((customer, index) => {
      const texts = getTexts(customer).map(normalize).filter(Boolean);
      const tier = texts.some((t) => t === phrase)
        ? 0
        : texts.some((t) => t.startsWith(phrase))
          ? 1
          : texts.some((t) => t.includes(phrase))
            ? 2
            : 3;
      return { customer, index, tier };
    })
    .sort((a, b) => a.tier - b.tier || a.index - b.index)
    .slice(0, PICKER_LIMIT)
    .map((entry) => entry.customer);
}

/**
 * Shared compact customer list popup for PoS & Smart Repair Receive.
 * Online: debounced search against /pos/customers (empty query returns first page).
 * Offline: filters offlineCustomers or the cached PoS catalog locally.
 */
export function CustomerPickerModal({
  open,
  onOpenChange,
  onSelect,
  isOnline = true,
  offlineCustomers,
}: CustomerPickerModalProps) {
  const [query, setQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [results, setResults] = useState<CachedCustomer[]>([]);
  const [onlineLoading, setOnlineLoading] = useState(false);
  const [cachedCustomers, setCachedCustomers] = useState<CachedCustomer[]>([]);
  const [offlineLoading, setOfflineLoading] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const offlineMode = isOnline === false;

  useEffect(() => {
    if (!open) {
      setQuery('');
      setDebouncedQuery('');
      setResults([]);
      setOnlineLoading(false);
      return;
    }
    const timer = setTimeout(() => inputRef.current?.focus(), 50);
    return () => clearTimeout(timer);
  }, [open]);

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedQuery(query), DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [query]);

  useEffect(() => {
    if (!open || offlineMode) return;
    let cancelled = false;
    setOnlineLoading(true);
    api
      .get('/pos/customers', {
        params: { q: debouncedQuery.trim(), limit: PICKER_LIMIT },
      })
      .then((res) => {
        if (cancelled) return;
        const payload = res.data as any;
        const rows = Array.isArray(payload)
          ? payload
          : Array.isArray(payload?.data)
            ? payload.data
            : [];
        setResults(rows);
      })
      .catch(() => {
        if (!cancelled) setResults([]);
      })
      .finally(() => {
        if (!cancelled) setOnlineLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, offlineMode, debouncedQuery]);

  useEffect(() => {
    if (!open || !offlineMode || offlineCustomers !== undefined) return;
    let cancelled = false;
    setOfflineLoading(true);
    getCachedCatalog()
      .then((catalog) => {
        if (!cancelled) setCachedCustomers(catalog?.customers ?? []);
      })
      .catch(() => {
        if (!cancelled) setCachedCustomers([]);
      })
      .finally(() => {
        if (!cancelled) setOfflineLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, offlineMode, offlineCustomers]);

  const rows = useMemo(() => {
    if (offlineMode) {
      const source = offlineCustomers ?? cachedCustomers;
      return filterOfflineCustomers(Array.isArray(source) ? source : [], debouncedQuery);
    }
    return results;
  }, [offlineMode, offlineCustomers, cachedCustomers, debouncedQuery, results]);

  const loading = offlineMode ? offlineLoading : onlineLoading;

  const selectCustomer = (customer: CachedCustomer) => {
    onSelect(customer);
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg gap-3 p-4 sm:max-w-lg">
        <DialogHeader className="space-y-1 pr-6">
          <DialogTitle className="text-base">Daftar Pelanggan</DialogTitle>
          <DialogDescription className="text-xs">
            Cari lalu pilih pelanggan untuk transaksi ini.
          </DialogDescription>
        </DialogHeader>
        <div className="relative">
          <Input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Cari nama, kode, no. HP, alamat..."
            data-caps="off"
            className="h-9 pr-8 text-sm"
          />
          <Search className="pointer-events-none absolute right-2 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400 dark:text-gray-500" />
        </div>
        <div className="max-h-[60vh] overflow-y-auto rounded-lg border border-gray-200 bg-white dark:border-gray-700 dark:bg-gray-900">
          {loading && rows.length === 0 ? (
            <div className="px-3.5 py-3 text-xs text-gray-500 dark:text-gray-400">
              Memuat pelanggan…
            </div>
          ) : rows.length === 0 ? (
            <div className="px-3.5 py-3 text-xs text-gray-500 dark:text-gray-400">
              Pelanggan tidak ditemukan
            </div>
          ) : (
            rows.map((c: any) => {
              const kontak = customerKontak(c) || c.email || '';
              const tier = customerTierName(c);
              const dep = c.deposit ?? c.depositBalance;
              const depNum =
                typeof dep === 'object' && dep?.toNumber
                  ? Number(dep.toNumber())
                  : Number(dep ?? 0);
              const linkedBranchId = linkedBranchIdOf(c);
              const linkedBranchName = linkedBranchNameOf(c);
              const wilayah = formatWilayahLabel(c.subdistrict, c.city, c.province);
              return (
                <button
                  key={c.id}
                  type="button"
                  className="flex w-full flex-col gap-1 border-b border-gray-200 px-3.5 py-2.5 text-left transition-colors last:border-b-0 hover:bg-gray-100 dark:border-gray-700 dark:hover:bg-gray-800"
                  onClick={() => selectCustomer(c)}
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
                    {c.customerCode && (
                      <span className="ml-auto font-mono text-[11px] tabular-nums text-gray-500 dark:text-gray-400">
                        {c.customerCode}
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
      </DialogContent>
    </Dialog>
  );
}

export default CustomerPickerModal;
