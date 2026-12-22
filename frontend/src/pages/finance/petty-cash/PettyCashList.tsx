import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Plus, Eye, CreditCard } from 'lucide-react';
import { financeService, type PettyCashFund } from '../../../services/finance.service';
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
import { cn } from '@/lib/utils';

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

function PettyCashStatusBadge({ isActive }: { isActive: boolean }) {
  return (
    <Badge
      variant="outline"
      className={cn(
        'font-medium',
        isActive
          ? 'border-green-200 bg-green-50 text-green-700 dark:border-green-800 dark:bg-green-950/50 dark:text-green-300'
          : 'border-border bg-muted text-muted-foreground dark:border-gray-700',
      )}
    >
      {isActive ? 'Aktif' : 'Tidak Aktif'}
    </Badge>
  );
}

export default function PettyCashList() {
  const navigate = useNavigate();
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedStatus, setSelectedStatus] = useState<string>('all');
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState<10 | 20 | 50 | 100>(20);
  const { branchId, setBranchId } = useBranchFilter();

  const { data: funds, isLoading } = useQuery({
    queryKey: ['petty-cash-funds', branchId, selectedStatus],
    queryFn: () =>
      financeService.getPettyCashFunds({
        branchId: branchId || undefined,
        isActive: selectedStatus === 'all' ? undefined : selectedStatus === 'active',
      }),
  });

  const filteredFunds = (funds || []).filter((fund: PettyCashFund) => {
    if (!searchTerm) return true;
    const search = searchTerm.toLowerCase();
    return (
      fund.fundNumber.toLowerCase().includes(search) ||
      fund.branch?.name.toLowerCase().includes(search)
    );
  });

  const totalPages = Math.max(1, Math.ceil(filteredFunds.length / limit));
  const currentPage = Math.min(page, totalPages);
  const paginatedFunds = filteredFunds.slice((currentPage - 1) * limit, currentPage * limit);

  const formatCurrency = (amount: number) => {
    return new Intl.NumberFormat('id-ID', {
      style: 'currency',
      currency: 'IDR',
      minimumFractionDigits: 0,
    }).format(amount);
  };

  const formatPeriod = (fund: PettyCashFund) => {
    const start = new Date(fund.periodStart).toLocaleDateString('id-ID', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    });
    if (!fund.periodEnd) return start;
    const end = new Date(fund.periodEnd).toLocaleDateString('id-ID', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    });
    return `${start} - ${end}`;
  };

  const getBalanceClass = (fund: PettyCashFund) =>
    fund.currentBalance < fund.openingBalance * 0.2
      ? 'text-red-600 dark:text-red-400'
      : fund.currentBalance < fund.openingBalance * 0.5
        ? 'text-yellow-600 dark:text-yellow-400'
        : 'text-green-600 dark:text-green-400';

  const columns: Column<PettyCashFund>[] = [
    {
      key: 'fundNumber',
      header: 'Nomor Fund',
      stickyLeft: true,
      frozenWidth: 190,
      cell: (fund) => (
        <Link
          to={`/finance/petty-cash/${fund.id}`}
          className="font-mono text-sm font-medium tabular-nums text-primary hover:underline"
        >
          {fund.fundNumber}
        </Link>
      ),
    },
    {
      key: 'branch',
      header: 'Cabang',
      cell: (fund) => (
        <span className="whitespace-nowrap text-sm text-foreground">
          {fund.branch?.name || '-'}
        </span>
      ),
    },
    {
      key: 'custodian',
      header: 'Custodian',
      cell: (fund) => (
        <span className="whitespace-nowrap text-sm text-foreground">
          {fund.custodian?.name || '-'}
        </span>
      ),
    },
    {
      key: 'openingBalance',
      header: 'Opening Balance',
      className: 'text-right',
      headerClassName: 'text-right',
      cell: (fund) => (
        <span className="whitespace-nowrap font-mono text-sm font-medium tabular-nums text-foreground">
          {formatCurrency(fund.openingBalance)}
        </span>
      ),
    },
    {
      key: 'currentBalance',
      header: 'Current Balance',
      className: 'text-right',
      headerClassName: 'text-right',
      cell: (fund) => (
        <span
          className={cn(
            'whitespace-nowrap font-mono text-sm font-semibold tabular-nums',
            getBalanceClass(fund),
          )}
        >
          {formatCurrency(fund.currentBalance)}
        </span>
      ),
    },
    {
      key: 'period',
      header: 'Periode',
      cell: (fund) => (
        <span className="whitespace-nowrap font-mono text-sm tabular-nums text-muted-foreground">
          {formatPeriod(fund)}
        </span>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      cell: (fund) => (
        <span className="whitespace-nowrap">
          <PettyCashStatusBadge isActive={fund.isActive} />
        </span>
      ),
    },
  ];

  const renderActions = (fund: PettyCashFund) => (
    <Link
      to={`/finance/petty-cash/${fund.id}`}
      title="Lihat Detail"
      aria-label={`Lihat ${fund.fundNumber}`}
      className="inline-flex h-8 w-8 items-center justify-center rounded-lg border text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
    >
      <Eye className="h-4 w-4" />
    </Link>
  );

  return (
    <div className="w-full space-y-3">
      {/* Page Header */}
      <BreadcrumbHeader title="Petty Cash" subtitle="Kelola kas kecil per cabang">
        <Button
          type="button"
          variant="outline"
          onClick={() => navigate('/finance/petty-cash/new')}
          className="gap-2 border-primary/30 text-primary hover:bg-primary/10"
        >
          <Plus className="h-4 w-4" />
          Buat Fund
        </Button>
      </BreadcrumbHeader>

      {/* Filters */}
      <FilterToolbar
        searchValue={searchTerm}
        onSearchChange={(value) => {
          setSearchTerm(value);
          setPage(1);
        }}
        searchPlaceholder="Cari nomor fund atau cabang..."
        branchFilter={{
          value: branchId,
          onChange: (value) => {
            setBranchId(value);
            setPage(1);
          },
          allowAll: true,
        }}
        fields={[
          {
            key: 'status',
            label: 'Status',
            type: 'select',
            options: [
              { value: 'active', label: 'Aktif' },
              { value: 'inactive', label: 'Tidak Aktif' },
            ],
          },
        ]}
        values={{ status: selectedStatus === 'all' ? '' : selectedStatus }}
        onFieldChange={(key, v) => {
          if (key === 'status') {
            setSelectedStatus((v || 'all') as any);
            setPage(1);
          }
        }}
        onReset={() => {
          setSelectedStatus('all');
          setPage(1);
        }}
      />

      {/* Desktop table (>=md). Mobile uses compact cards below. */}
      <div className="hidden md:block">
        <DataTable
          actionsPosition="left"
          actionsWidth={64}
          scrollHeightClass="max-h-[68vh]"
          columns={columns}
          data={paginatedFunds}
          keyExtractor={(fund) => fund.id}
          isLoading={isLoading}
          emptyMessage="Tidak ada petty cash fund ditemukan"
          emptyIcon={<CreditCard className="h-16 w-16 text-muted-foreground" />}
          actions={renderActions}
        />
      </div>

      {/* Mobile cards (<md) */}
      <div className="md:hidden">
        {isLoading ? (
          <div className="space-y-3" aria-label="Memuat petty cash fund">
            {[0, 1, 2].map((i) => (
              <div key={i} className="animate-pulse rounded-xl border border-border bg-card p-4">
                <div className="mb-2 h-4 w-2/3 rounded bg-muted" />
                <div className="h-3 w-1/3 rounded bg-muted" />
                <div className="mt-3 h-4 w-1/4 rounded bg-muted" />
              </div>
            ))}
          </div>
        ) : filteredFunds.length === 0 ? (
          <div className="flex flex-col items-center gap-2 rounded-xl border border-border bg-card px-4 py-10 text-center">
            <CreditCard className="h-10 w-10 text-muted-foreground" />
            <p className="text-sm font-medium text-muted-foreground">
              Tidak ada petty cash fund ditemukan
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {paginatedFunds.map((fund) => (
              <article
                key={fund.id}
                className="flex min-w-0 flex-col gap-2.5 rounded-xl border border-border bg-card p-4 shadow-sm"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2.5">
                    <Link
                      to={`/finance/petty-cash/${fund.id}`}
                      title="Lihat Detail"
                      aria-label={`Lihat ${fund.fundNumber}`}
                      className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                    >
                      <Eye className="h-4 w-4" />
                    </Link>
                    <Link
                      to={`/finance/petty-cash/${fund.id}`}
                      className="truncate font-mono text-sm font-medium tabular-nums text-primary hover:underline"
                    >
                      {fund.fundNumber}
                    </Link>
                  </div>
                  <PettyCashStatusBadge isActive={fund.isActive} />
                </div>
                <div className="flex items-baseline justify-between gap-2">
                  <div className="flex min-w-0 flex-col">
                    <span className="text-xs text-muted-foreground">Current Balance</span>
                    <span
                      className={cn(
                        'font-mono text-sm font-semibold tabular-nums',
                        getBalanceClass(fund),
                      )}
                    >
                      {formatCurrency(fund.currentBalance)}
                    </span>
                  </div>
                  <div className="flex shrink-0 flex-col text-right">
                    <span className="text-xs text-muted-foreground">Opening Balance</span>
                    <span className="font-mono text-sm font-semibold tabular-nums text-foreground">
                      {formatCurrency(fund.openingBalance)}
                    </span>
                  </div>
                </div>
                <p className="border-t border-border pt-2 text-xs text-muted-foreground">
                  {[fund.branch?.name || '-', fund.custodian?.name || '-', formatPeriod(fund)].join(
                    ' · ',
                  )}
                </p>
              </article>
            ))}
          </div>
        )}
      </div>

      {!isLoading && filteredFunds.length > 0 && (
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
            Menampilkan {paginatedFunds.length} dari{' '}
            <span className="font-medium tabular-nums text-foreground">
              {filteredFunds.length}
            </span>{' '}
            petty cash fund
            <span className="ml-2">
              (Halaman {currentPage} dari {totalPages})
            </span>
          </div>
          <div className="flex items-center justify-between gap-1 sm:justify-end">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setPage(currentPage - 1)}
              disabled={currentPage <= 1}
            >
              Sebelumnya
            </Button>
            <span className="hidden items-center gap-1 sm:flex">
              {getPageNumbers(currentPage, totalPages).map((n, i) =>
                n === '...' ? (
                  <span key={`ellipsis-${i}`} className="px-1 text-muted-foreground">
                    …
                  </span>
                ) : (
                  <Button
                    key={n}
                    type="button"
                    variant={n === currentPage ? 'default' : 'outline'}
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
              onClick={() => setPage(currentPage + 1)}
              disabled={currentPage >= totalPages}
            >
              Selanjutnya
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
