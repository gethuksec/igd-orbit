import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  Eye,
  Plus,
  SlidersHorizontal,
  SquarePen,
  Wallet,
  X,
} from 'lucide-react';
import {
  financeService,
  type Expense,
  type ExpenseStatus,
} from '../../../services/finance.service';
import { useBranchFilter } from '@/components/branch/BranchFilter';
import {
  BreadcrumbHeader,
  DataTable,
  FilterToolbar,
  RowsPerPageSelect,
  type Column,
} from '@/components/shared';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { ExpenseFilterDialog, type ExpenseFilterValues } from './ExpenseFilterDialog';
import { usePermissions } from '@/hooks/usePermissions';
import { cn } from '@/lib/utils';

type ExpenseRow = Expense & {
  branch?: { id: string; name: string; code?: string } | null;
};

type ExpenseListMeta = {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
};

const DEFAULT_FILTERS: ExpenseFilterValues = {
  dateBasis: 'journal',
  startDate: '',
  endDate: '',
  paymentMethod: '',
  status: '',
  branchId: '',
};

const EXPENSE_TRAIL = [
  { label: 'Beranda', href: '/admin' },
  { label: 'Accounting' },
  { label: 'Expense' },
];

const STATUS_LABELS: Record<ExpenseStatus, string> = {
  draft: 'Draft',
  pending: 'Menunggu',
  approved: 'Disetujui',
  rejected: 'Ditolak',
  paid: 'Dibayar',
};

const STATUS_BADGE_CLASSES: Record<ExpenseStatus, string> = {
  draft: 'border-border bg-muted text-muted-foreground dark:border-gray-700',
  pending:
    'border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-300',
  approved:
    'border-green-200 bg-green-50 text-green-700 dark:border-green-800 dark:bg-green-950/50 dark:text-green-300',
  rejected:
    'border-red-200 bg-red-50 text-red-700 dark:border-red-800 dark:bg-red-950/50 dark:text-red-300',
  paid: 'border-blue-200 bg-blue-50 text-blue-700 dark:border-blue-800 dark:bg-blue-950/50 dark:text-blue-300',
};

const PAYMENT_LABELS: Record<'cash' | 'transfer' | 'qris', string> = {
  cash: 'Bayar Tunai',
  transfer: 'Bank Transfer',
  qris: 'QRIS',
};

function getErrorMessage(error: unknown, fallback: string): string {
  if (error && typeof error === 'object') {
    const err = error as {
      response?: { data?: { message?: unknown; error?: unknown } };
      message?: unknown;
    };
    const raw = err.response?.data?.message ?? err.response?.data?.error ?? err.message;
    if (Array.isArray(raw)) {
      const joined = raw
        .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
        .join(', ');
      if (joined) return joined;
    } else if (typeof raw === 'string' && raw.trim()) {
      return raw;
    }
  }
  return fallback;
}

function formatRupiah(amount?: number | string | null): string {
  const value = Number(amount ?? 0);
  return `Rp ${new Intl.NumberFormat('id-ID', { maximumFractionDigits: 0 }).format(
    Number.isFinite(value) ? value : 0,
  )}`;
}

function formatDateDDMMYYYY(value?: string | null): string {
  if (!value) return '-';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '-';
  const day = String(date.getDate()).padStart(2, '0');
  const month = String(date.getMonth() + 1).padStart(2, '0');
  return `${day}-${month}-${date.getFullYear()}`;
}

function getExpenseDisplayDate(expense: Expense, dateBasis: 'journal' | 'transaction'): string {
  if (dateBasis === 'journal' && expense.journalDate) return expense.journalDate;
  return expense.expenseDate;
}

function getPaymentLabel(method?: string | null): string {
  if (method === 'cash' || method === 'transfer' || method === 'qris') {
    return PAYMENT_LABELS[method];
  }
  return '-';
}

function formatPayment(expense: Expense): string {
  const label = getPaymentLabel(expense.paymentMethod);
  return expense.paymentRef ? `${label} | ${expense.paymentRef}` : label;
}

function getDescription(expense: Expense): string {
  const description = expense.description?.trim();
  if (description) {
    const firstLine = description.split(/\r?\n/)[0]?.trim();
    if (firstLine) return firstLine;
  }
  return expense.expenseCategory?.trim() || '-';
}

function getPageNumbers(current: number, totalPages: number): (number | '...')[] {
  if (totalPages <= 5) return Array.from({ length: totalPages }, (_, i) => i + 1);
  const pages = new Set<number>([1, current - 1, current, current + 1, totalPages]);
  const sorted = [...pages].filter((p) => p >= 1 && p <= totalPages).sort((a, b) => a - b);
  const result: (number | '...')[] = [];
  let prev = 0;
  for (const p of sorted) {
    if (p - prev > 1) result.push('...');
    result.push(p);
    prev = p;
  }
  return result;
}

function ExpenseStatusBadge({ status }: { status: ExpenseStatus }) {
  return (
    <Badge variant="outline" className={cn('font-medium', STATUS_BADGE_CLASSES[status])}>
      {STATUS_LABELS[status]}
    </Badge>
  );
}

function FilterChip({
  label,
  value,
  onRemove,
}: {
  label: string;
  value: string;
  onRemove: () => void;
}) {
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full border border-primary/20 bg-primary/5 px-2.5 py-0.5 text-xs font-medium text-primary-700 dark:text-primary-300">
      {label}: {value}
      <button
        type="button"
        aria-label={`Hapus filter ${label}`}
        onClick={onRemove}
        className="text-primary-600 hover:text-primary-800 dark:text-primary-400 dark:hover:text-primary-200"
      >
        <X className="h-3 w-3" />
      </button>
    </span>
  );
}

export default function ExpensesList() {
  const navigate = useNavigate();
  const { hasPermission, hasRole } = usePermissions();
  const { branches } = useBranchFilter();

  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState<10 | 20 | 50 | 100>(20);
  const [filters, setFilters] = useState<ExpenseFilterValues>(DEFAULT_FILTERS);
  const [filterDialogOpen, setFilterDialogOpen] = useState(false);

  const canCreate = hasPermission('finance.expense.create') || hasRole('OWNER');
  const canEdit = canCreate;

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchInput);
      setPage(1);
    }, 400);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const { data, isLoading, error } = useQuery({
    queryKey: ['expenses', page, limit, debouncedSearch, filters],
    queryFn: () =>
      financeService.getExpenses({
        page,
        limit,
        search: debouncedSearch.trim() || undefined,
        dateBasis: filters.dateBasis,
        startDate: filters.startDate || undefined,
        endDate: filters.endDate || undefined,
        paymentMethod: filters.paymentMethod || undefined,
        status: filters.status || undefined,
        branchId: filters.branchId || undefined,
      }),
  });

  const expenses: ExpenseRow[] = data?.data ?? [];
  const meta = data?.meta as Partial<ExpenseListMeta> | undefined;
  const pagination: ExpenseListMeta = {
    page: Number(meta?.page ?? page),
    limit: Number(meta?.limit ?? limit),
    total: Number(meta?.total ?? 0),
    totalPages: Math.max(1, Number(meta?.totalPages ?? 1)),
  };

  const activeFilterCount = useMemo(() => {
    let count = 0;
    if (filters.dateBasis !== 'journal') count += 1;
    if (filters.startDate) count += 1;
    if (filters.endDate) count += 1;
    if (filters.paymentMethod) count += 1;
    if (filters.status) count += 1;
    if (filters.branchId) count += 1;
    return count;
  }, [filters]);

  const branchName = (id: string) => branches.find((branch) => branch.id === id)?.name ?? id;

  const updateFilters = (patch: Partial<ExpenseFilterValues>) => {
    setFilters((prev) => ({ ...prev, ...patch }));
    setPage(1);
  };

  const resetFilters = () => {
    setFilters({ ...DEFAULT_FILTERS });
    setPage(1);
  };

  const columns: Column<ExpenseRow>[] = [
    {
      key: 'expenseNumber',
      header: 'No Voucher',
      cell: (expense) => (
        <Link
          to={`/finance/expenses/${expense.id}`}
          className="font-mono text-sm font-medium tabular-nums text-primary hover:underline"
        >
          {expense.expenseNumber}
        </Link>
      ),
    },
    {
      key: 'date',
      header: 'Tanggal',
      cell: (expense) => (
        <span className="whitespace-nowrap font-mono text-sm tabular-nums text-muted-foreground">
          {formatDateDDMMYYYY(getExpenseDisplayDate(expense, filters.dateBasis))}
        </span>
      ),
    },
    {
      key: 'payment',
      header: 'Pembayaran',
      cell: (expense) => (
        <span className="whitespace-nowrap text-sm text-foreground">{formatPayment(expense)}</span>
      ),
    },
    {
      key: 'bankAccount',
      header: 'Kas/Bank',
      cell: (expense) => (
        <span className="whitespace-nowrap text-sm text-foreground">
          {expense.bankAccount?.name || '-'}
        </span>
      ),
    },
    {
      key: 'total',
      header: 'Total',
      cell: (expense) => (
        <span className="whitespace-nowrap font-mono text-sm font-medium tabular-nums text-foreground">
          {formatRupiah(expense.totalAmount)}
        </span>
      ),
    },
    {
      key: 'description',
      header: 'Keterangan',
      cell: (expense) => (
        <span
          className="block max-w-[200px] truncate text-sm text-muted-foreground"
          title={getDescription(expense)}
        >
          {getDescription(expense)}
        </span>
      ),
    },
    {
      key: 'outlet',
      header: 'Outlet',
      cell: (expense) => (
        <span className="whitespace-nowrap text-sm text-muted-foreground">
          {expense.branch?.name || '-'}
        </span>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      cell: (expense) => (
        <span className="whitespace-nowrap">
          <ExpenseStatusBadge status={expense.status} />
        </span>
      ),
    },
  ];

  const renderActions = (expense: ExpenseRow) => {
    const isEditable = expense.status === 'draft' || expense.status === 'pending';
    if (isEditable && canEdit) {
      return (
        <Link
          to={`/finance/expenses/${expense.id}/edit`}
          title="Edit"
          aria-label={`Edit ${expense.expenseNumber}`}
          className="inline-flex h-8 w-8 items-center justify-center rounded-lg border text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
        >
          <SquarePen className="h-4 w-4" />
        </Link>
      );
    }
    return (
      <Link
        to={`/finance/expenses/${expense.id}`}
        title="Lihat Detail"
        aria-label={`Lihat ${expense.expenseNumber}`}
        className="inline-flex h-8 w-8 items-center justify-center rounded-lg border text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
      >
        <Eye className="h-4 w-4" />
      </Link>
    );
  };

  return (
    <div className="w-full space-y-3">
      <BreadcrumbHeader title="Daftar Beban" trail={EXPENSE_TRAIL}>
        {canCreate && (
          <Button
            type="button"
            variant="outline"
            onClick={() => navigate('/finance/expenses/new')}
            className="gap-2 border-primary/30 text-primary hover:bg-primary/10"
          >
            <Plus className="h-4 w-4" />
            Tambah Beban
          </Button>
        )}
      </BreadcrumbHeader>

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-800 dark:border-red-900 dark:bg-red-950/50 dark:text-red-200">
          {getErrorMessage(error, 'Gagal memuat daftar beban')}
        </div>
      )}

      <FilterToolbar
        searchValue={searchInput}
        onSearchChange={setSearchInput}
        searchPlaceholder="Cari no. voucher, kas/bank, keterangan, outlet..."
        fields={[]}
        values={{}}
        onFieldChange={() => undefined}
        onReset={resetFilters}
      >
        <Button
          type="button"
          variant="outline"
          onClick={() => setFilterDialogOpen(true)}
          className="gap-2"
        >
          <SlidersHorizontal className="h-4 w-4" />
          Filter
          {activeFilterCount > 0 && (
            <Badge className="h-5 min-w-5 px-1.5 text-[11px]">{activeFilterCount}</Badge>
          )}
        </Button>
      </FilterToolbar>

      {activeFilterCount > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          {filters.dateBasis !== 'journal' && (
            <FilterChip
              label="Dasar"
              value="Tanggal Transaksi"
              onRemove={() => updateFilters({ dateBasis: 'journal' })}
            />
          )}
          {filters.startDate && (
            <FilterChip
              label="Dari"
              value={formatDateDDMMYYYY(filters.startDate)}
              onRemove={() => updateFilters({ startDate: '' })}
            />
          )}
          {filters.endDate && (
            <FilterChip
              label="Sampai"
              value={formatDateDDMMYYYY(filters.endDate)}
              onRemove={() => updateFilters({ endDate: '' })}
            />
          )}
          {filters.paymentMethod && (
            <FilterChip
              label="Pembayaran"
              value={getPaymentLabel(filters.paymentMethod)}
              onRemove={() => updateFilters({ paymentMethod: '' })}
            />
          )}
          {filters.status && (
            <FilterChip
              label="Status"
              value={STATUS_LABELS[filters.status]}
              onRemove={() => updateFilters({ status: '' })}
            />
          )}
          {filters.branchId && (
            <FilterChip
              label="Outlet"
              value={branchName(filters.branchId)}
              onRemove={() => updateFilters({ branchId: '' })}
            />
          )}
          <button
            type="button"
            onClick={resetFilters}
            className="text-xs text-muted-foreground underline-offset-2 hover:underline"
          >
            Hapus semua
          </button>
        </div>
      )}

      {/* Desktop table (>=md). Mobile uses compact cards below. */}
      <div className="hidden md:block">
        <DataTable
          actionsPosition="left"
          actionsWidth={64}
          scrollHeightClass="max-h-[68vh]"
          columns={columns}
          data={expenses}
          keyExtractor={(expense) => expense.id}
          isLoading={isLoading}
          emptyMessage="Tidak ada beban ditemukan"
          emptyIcon={<Wallet className="h-16 w-16 text-muted-foreground" />}
          actions={renderActions}
        />
      </div>

      {/* Mobile cards (<md) */}
      <div className="md:hidden">
        {isLoading ? (
          <div className="space-y-3" aria-label="Memuat daftar beban">
            {[0, 1, 2].map((i) => (
              <div
                key={i}
                className="animate-pulse rounded-xl border border-border bg-card p-4"
              >
                <div className="mb-2 h-4 w-2/3 rounded bg-muted" />
                <div className="h-3 w-1/3 rounded bg-muted" />
                <div className="mt-3 h-4 w-1/4 rounded bg-muted" />
              </div>
            ))}
          </div>
        ) : expenses.length === 0 ? (
          <div className="flex flex-col items-center gap-2 rounded-xl border border-border bg-card px-4 py-10 text-center">
            <Wallet className="h-10 w-10 text-muted-foreground" />
            <p className="text-sm font-medium text-muted-foreground">Tidak ada beban ditemukan</p>
          </div>
        ) : (
          <div className="space-y-3">
            {expenses.map((expense) => {
              const isEditable = expense.status === 'draft' || expense.status === 'pending';
              return (
                <article
                  key={expense.id}
                  className="flex min-w-0 flex-col gap-2.5 rounded-xl border border-border bg-card p-4 shadow-sm"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-2.5">
                      {isEditable && canEdit ? (
                        <Link
                          to={`/finance/expenses/${expense.id}/edit`}
                          title="Edit"
                          aria-label={`Edit ${expense.expenseNumber}`}
                          className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                        >
                          <SquarePen className="h-4 w-4" />
                        </Link>
                      ) : (
                        <Link
                          to={`/finance/expenses/${expense.id}`}
                          title="Lihat Detail"
                          aria-label={`Lihat ${expense.expenseNumber}`}
                          className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                        >
                          <Eye className="h-4 w-4" />
                        </Link>
                      )}
                      <Link
                        to={`/finance/expenses/${expense.id}`}
                        className="truncate font-mono text-sm font-medium tabular-nums text-primary hover:underline"
                      >
                        {expense.expenseNumber}
                      </Link>
                    </div>
                    <ExpenseStatusBadge status={expense.status} />
                  </div>
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="font-mono text-lg font-semibold tabular-nums text-foreground">
                      {formatRupiah(expense.totalAmount)}
                    </span>
                    <span className="shrink-0 font-mono text-xs tabular-nums text-muted-foreground">
                      {formatDateDDMMYYYY(getExpenseDisplayDate(expense, filters.dateBasis))}
                    </span>
                  </div>
                  <p className="truncate text-sm text-muted-foreground" title={getDescription(expense)}>
                    {getDescription(expense)}
                  </p>
                  <p className="border-t border-border pt-2 text-xs text-muted-foreground">
                    {[
                      formatPayment(expense),
                      expense.bankAccount?.name || '-',
                      expense.branch?.name || '-',
                    ].join(' · ')}
                  </p>
                </article>
              );
            })}
          </div>
        )}
      </div>

      {!isLoading && expenses.length > 0 && (
        <div className="flex flex-col gap-3 rounded-xl border border-border bg-card px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <RowsPerPageSelect
            value={limit}
            options={[10, 20, 50, 100]}
            onChange={(value) => {
              setLimit(value as 10 | 20 | 50 | 100);
              setPage(1);
            }}
          />
          <div className="text-center text-sm text-muted-foreground sm:text-left">
            Menampilkan {expenses.length} dari{' '}
            <span className="font-medium tabular-nums text-foreground">{pagination.total}</span>{' '}
            beban
            <span className="ml-2">
              (Halaman {pagination.page} dari {pagination.totalPages})
            </span>
          </div>
          <div className="flex items-center justify-between gap-1 sm:justify-end">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setPage(page - 1)}
              disabled={page <= 1}
            >
              Sebelumnya
            </Button>
            <span className="hidden items-center gap-1 sm:flex">
              {getPageNumbers(pagination.page, pagination.totalPages).map((n, i) =>
                n === '...' ? (
                  <span key={`ellipsis-${i}`} className="px-1 text-muted-foreground">
                    …
                  </span>
                ) : (
                  <Button
                    key={n}
                    type="button"
                    variant={n === pagination.page ? 'default' : 'outline'}
                    size="sm"
                    onClick={() => setPage(n)}
                  >
                    {n}
                  </Button>
                ),
              )}
            </span>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setPage(page + 1)}
              disabled={page >= pagination.totalPages}
            >
              Selanjutnya
            </Button>
          </div>
        </div>
      )}

      <ExpenseFilterDialog
        open={filterDialogOpen}
        onOpenChange={setFilterDialogOpen}
        value={filters}
        branches={branches}
        onApply={(next) => {
          setFilters(next);
          setPage(1);
        }}
        onReset={resetFilters}
      />
    </div>
  );
}
