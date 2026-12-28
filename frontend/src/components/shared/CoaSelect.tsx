import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import SearchableSelect, { type SearchOption } from './SearchableSelect';
import { financeService, type ChartOfAccount } from '@/services/finance.service';

export interface CoaSelectProps {
  /** Pre-fetched accounts. When omitted, the component fetches /chart-of-accounts. */
  accounts?: ChartOfAccount[];
  /** Restrict options to these account types (ASSET, LIABILITY, …). */
  allowedAccountTypes?: string[];
  /** Restrict options to one or more account sub types (case-insensitive). */
  accountSubType?: string | string[];
  value?: string | null;
  onChange: (value: string) => void;
  placeholder?: string;
  disabled?: boolean;
  className?: string;
  selectSize?: 'sm' | 'md';
  id?: string;
}

const SUBTYPE_LABELS: Record<string, string> = {
  kas: 'Kas',
  cash: 'Kas',
  bank: 'Bank',
  kas_bank: 'Kas / Bank',
  kas_spp: 'Kas SPP',
  kas_srv: 'Kas Service',
  bank_spp: 'Bank SPP',
  bank_srv: 'Bank Service',
  petty_cash: 'Petty Cash',
};

function formatHint(account: ChartOfAccount): string {
  const raw = account.accountSubType?.trim();
  if (raw) {
    const key = raw.toLowerCase().replace(/[\s-]+/g, '_');
    return SUBTYPE_LABELS[key] ?? raw.replace(/[_-]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
  }
  return account.accountType.charAt(0) + account.accountType.slice(1).toLowerCase();
}

function normalize(value: string): string {
  return value.toLowerCase().replace(/[\s-]+/g, '_');
}

function matchesSubType(account: ChartOfAccount, requested: string): boolean {
  const wanted = normalize(requested);
  const actual = account.accountSubType ? normalize(account.accountSubType) : '';
  if (actual) {
    if (actual === wanted || actual.includes(wanted)) return true;
    if (wanted === 'kas' && actual === 'cash') return true;
  }
  // Fallback for charts that have not been backfilled with accountSubType yet.
  if (!actual) {
    if (wanted === 'kas' && account.code.startsWith('1101')) return true;
    if (wanted === 'bank' && account.code.startsWith('1102')) return true;
  }
  return false;
}

/**
 * Searchable Chart of Accounts picker (active leaf accounts only).
 * Shows `code — name` with a subtle account type / sub type hint.
 */
export default function CoaSelect({
  accounts,
  allowedAccountTypes,
  accountSubType,
  value,
  onChange,
  placeholder = 'Pilih akun…',
  disabled,
  className,
  selectSize = 'md',
  id,
}: CoaSelectProps) {
  const shouldFetch = accounts === undefined;
  const { data: fetchedAccounts, isLoading } = useQuery({
    queryKey: ['chart-of-accounts'],
    queryFn: () => financeService.getChartOfAccounts(),
    enabled: shouldFetch,
  });

  const options = useMemo<SearchOption[]>(() => {
    const source = accounts ?? fetchedAccounts ?? [];
    const subTypes =
      accountSubType === undefined
        ? null
        : Array.isArray(accountSubType)
          ? accountSubType
          : [accountSubType];

    return source
      .filter((acc) => !acc.isHeader && acc.isActive !== false)
      .filter(
        (acc) =>
          !allowedAccountTypes?.length || allowedAccountTypes.includes(acc.accountType),
      )
      .filter(
        (acc) => !subTypes?.length || subTypes.some((sub) => matchesSubType(acc, sub)),
      )
      .map((acc) => ({
        value: acc.id,
        label: `${acc.code} — ${acc.name}`,
        sub: formatHint(acc),
      }));
  }, [accounts, fetchedAccounts, allowedAccountTypes, accountSubType]);

  return (
    <SearchableSelect
      id={id}
      options={options}
      value={value ?? ''}
      onChange={onChange}
      placeholder={isLoading && shouldFetch ? 'Memuat akun…' : placeholder}
      searchPlaceholder="Cari kode atau nama akun…"
      emptyText="Akun tidak ditemukan"
      disabled={disabled || (isLoading && shouldFetch)}
      className={className}
      selectSize={selectSize}
      showLabelTooltip
      wrapOptionLabel
      popoverClassName="min-w-[360px] max-w-[90vw]"
    />
  );
}
