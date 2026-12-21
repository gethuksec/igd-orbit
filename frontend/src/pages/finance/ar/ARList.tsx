import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  Eye,
  Receipt,
  DollarSign,
  AlertTriangle,
  TrendingUp,
} from 'lucide-react';
import { financeService, type ARAgingReport } from '../../../services/finance.service';
import {
  BreadcrumbHeader,
  DataTable,
  FilterToolbar,
  RowsPerPageSelect,
  type Column,
} from '@/components/shared';
import { Button } from '@/components/ui/button';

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

export default function ARList() {
  const [asOfDate, setAsOfDate] = useState(new Date().toISOString().split('T')[0]);
  const [searchTerm, setSearchTerm] = useState('');
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState<10 | 20 | 50 | 100>(20);

  const { data: agingReport, isLoading } = useQuery({
    queryKey: ['ar-aging-report', asOfDate],
    queryFn: () => financeService.getARAgingReport(asOfDate),
  });

  const agingReportArray = Array.isArray(agingReport) ? agingReport : [];

  const filteredReport = agingReportArray.filter((item: ARAgingReport) => {
    if (!searchTerm) return true;
    const search = searchTerm.toLowerCase();
    return item.customerName.toLowerCase().includes(search);
  });

  useEffect(() => {
    setPage(1);
  }, [searchTerm, asOfDate]);

  const totalPages = Math.max(1, Math.ceil(filteredReport.length / limit));
  const paginatedReport = filteredReport.slice((page - 1) * limit, page * limit);

  const formatCurrency = (amount: number) => {
    return new Intl.NumberFormat('id-ID', {
      style: 'currency',
      currency: 'IDR',
      minimumFractionDigits: 0,
    }).format(amount);
  };

  const totalOutstanding = filteredReport.reduce((sum, item) => sum + item.totalOutstanding, 0);
  const totalCurrent = filteredReport.reduce((sum, item) => sum + item.current, 0);
  const totalDays30 = filteredReport.reduce((sum, item) => sum + item.days30, 0);
  const totalDays60 = filteredReport.reduce((sum, item) => sum + item.days60, 0);
  const totalDays90Plus = filteredReport.reduce((sum, item) => sum + item.days90Plus, 0);

  const columns: Column<ARAgingReport>[] = [
    {
      key: 'customerName',
      header: 'Customer',
      stickyLeft: true,
      frozenWidth: 220,
      cell: (item) => (
        <div>
          <Link
            to={`/finance/ar/${item.customerId}`}
            className="font-medium text-primary hover:underline"
          >
            {item.customerName}
          </Link>
          <div className="text-xs text-muted-foreground">{item.items.length} invoice</div>
        </div>
      ),
    },
    {
      key: 'totalOutstanding',
      header: 'Total Outstanding',
      headerClassName: 'text-right',
      className: 'text-right',
      cell: (item) => (
        <span className="whitespace-nowrap font-mono text-sm font-medium tabular-nums text-foreground">
          {formatCurrency(item.totalOutstanding)}
        </span>
      ),
    },
    {
      key: 'current',
      header: 'Current',
      headerClassName: 'text-right',
      className: 'text-right',
      cell: (item) => (
        <span className="whitespace-nowrap font-mono text-sm tabular-nums text-green-600 dark:text-green-400">
          {formatCurrency(item.current)}
        </span>
      ),
    },
    {
      key: 'days30',
      header: '30 Days',
      headerClassName: 'text-right',
      className: 'text-right',
      cell: (item) => (
        <span className="whitespace-nowrap font-mono text-sm tabular-nums text-yellow-600 dark:text-yellow-400">
          {formatCurrency(item.days30)}
        </span>
      ),
    },
    {
      key: 'days60',
      header: '60 Days',
      headerClassName: 'text-right',
      className: 'text-right',
      cell: (item) => (
        <span className="whitespace-nowrap font-mono text-sm tabular-nums text-orange-600 dark:text-orange-400">
          {formatCurrency(item.days60)}
        </span>
      ),
    },
    {
      key: 'days90Plus',
      header: '90+ Days',
      headerClassName: 'text-right',
      className: 'text-right',
      cell: (item) => (
        <span className="whitespace-nowrap font-mono text-sm tabular-nums text-red-600 dark:text-red-400">
          {formatCurrency(item.days90Plus)}
        </span>
      ),
    },
  ];

  const renderActions = (item: ARAgingReport) => (
    <Link
      to={`/finance/ar/${item.customerId}`}
      title="Lihat Detail"
      aria-label={`Lihat ${item.customerName}`}
      className="inline-flex h-8 w-8 items-center justify-center rounded-lg border text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
    >
      <Eye className="h-4 w-4" />
    </Link>
  );

  return (
    <div className="w-full space-y-3">
      <BreadcrumbHeader title="Piutang" subtitle="Laporan aging piutang usaha" />

      {/* Summary Cards */}
      <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
        <div className="rounded-xl border border-border bg-card p-3.5">
          <div className="flex items-center gap-1.5 mb-1">
            <DollarSign className="h-3.5 w-3.5 text-primary" />
            <span className="text-xs font-medium text-muted-foreground">Total Outstanding</span>
          </div>
          <p className="font-mono text-base font-semibold tabular-nums text-foreground">
            {isLoading ? '-' : formatCurrency(totalOutstanding)}
          </p>
        </div>
        <div className="rounded-xl border border-border bg-card p-3.5">
          <div className="flex items-center gap-1.5 mb-1">
            <TrendingUp className="h-3.5 w-3.5 text-green-600 dark:text-green-400" />
            <span className="text-xs font-medium text-muted-foreground">Current</span>
          </div>
          <p className="font-mono text-base font-semibold tabular-nums text-green-600 dark:text-green-400">
            {isLoading ? '-' : formatCurrency(totalCurrent)}
          </p>
        </div>
        <div className="rounded-xl border border-border bg-card p-3.5">
          <div className="flex items-center gap-1.5 mb-1">
            <AlertTriangle className="h-3.5 w-3.5 text-yellow-600 dark:text-yellow-400" />
            <span className="text-xs font-medium text-muted-foreground">30 Days</span>
          </div>
          <p className="font-mono text-base font-semibold tabular-nums text-yellow-600 dark:text-yellow-400">
            {isLoading ? '-' : formatCurrency(totalDays30)}
          </p>
        </div>
        <div className="rounded-xl border border-border bg-card p-3.5">
          <div className="flex items-center gap-1.5 mb-1">
            <AlertTriangle className="h-3.5 w-3.5 text-orange-600 dark:text-orange-400" />
            <span className="text-xs font-medium text-muted-foreground">60 Days</span>
          </div>
          <p className="font-mono text-base font-semibold tabular-nums text-orange-600 dark:text-orange-400">
            {isLoading ? '-' : formatCurrency(totalDays60)}
          </p>
        </div>
        <div className="rounded-xl border border-border bg-card p-3.5">
          <div className="flex items-center gap-1.5 mb-1">
            <AlertTriangle className="h-3.5 w-3.5 text-red-600 dark:text-red-400" />
            <span className="text-xs font-medium text-muted-foreground">90+ Days</span>
          </div>
          <p className="font-mono text-base font-semibold tabular-nums text-red-600 dark:text-red-400">
            {isLoading ? '-' : formatCurrency(totalDays90Plus)}
          </p>
        </div>
      </div>

      {/* Toolbar: search inline + filter popup (IGDERP-110) */}
      <FilterToolbar
        searchValue={searchTerm}
        onSearchChange={setSearchTerm}
        searchPlaceholder="Cari customer..."
        fields={[
          {
            key: 'date',
            label: 'Tanggal',
            type: 'date-range',
          },
        ]}
        values={{
          dateFrom: asOfDate,
          dateTo: '',
        }}
        onFieldChange={(key, v) => {
          if (key === 'dateFrom') {
            setAsOfDate(v || new Date().toISOString().split('T')[0]);
          }
        }}
        onReset={() => {
          setAsOfDate(new Date().toISOString().split('T')[0]);
        }}
      />

      {/* Desktop table (>=md). Mobile uses compact cards below. */}
      <div className="hidden md:block">
        <DataTable
          actionsPosition="left"
          actionsWidth={64}
          scrollHeightClass="max-h-[68vh]"
          columns={columns}
          data={paginatedReport}
          keyExtractor={(item) => item.customerId}
          isLoading={isLoading}
          emptyMessage="Tidak ada piutang ditemukan"
          emptyIcon={<Receipt className="h-16 w-16 text-muted-foreground" />}
          actions={renderActions}
        />
      </div>

      {/* Mobile cards (<md) */}
      <div className="md:hidden">
        {isLoading ? (
          <div className="space-y-3" aria-label="Memuat laporan piutang">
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
        ) : paginatedReport.length === 0 ? (
          <div className="flex flex-col items-center gap-2 rounded-xl border border-border bg-card px-4 py-10 text-center">
            <Receipt className="h-10 w-10 text-muted-foreground" />
            <p className="text-sm font-medium text-muted-foreground">Tidak ada piutang ditemukan</p>
          </div>
        ) : (
          <div className="space-y-3">
            {paginatedReport.map((item) => (
              <article
                key={item.customerId}
                className="flex min-w-0 flex-col gap-2.5 rounded-xl border border-border bg-card p-4 shadow-sm"
              >
                <div className="flex min-w-0 items-center gap-2.5">
                  <Link
                    to={`/finance/ar/${item.customerId}`}
                    title="Lihat Detail"
                    aria-label={`Lihat ${item.customerName}`}
                    className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                  >
                    <Eye className="h-4 w-4" />
                  </Link>
                  <div className="min-w-0">
                    <Link
                      to={`/finance/ar/${item.customerId}`}
                      className="block truncate font-medium text-primary hover:underline"
                    >
                      {item.customerName}
                    </Link>
                    <p className="text-xs text-muted-foreground">{item.items.length} invoice</p>
                  </div>
                </div>
                <div className="flex items-baseline justify-between gap-2 border-t border-border pt-2">
                  <span className="text-xs text-muted-foreground">Total Outstanding</span>
                  <span className="font-mono text-base font-semibold tabular-nums text-foreground">
                    {formatCurrency(item.totalOutstanding)}
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <p className="text-xs text-muted-foreground">Current</p>
                    <p className="font-mono text-xs tabular-nums text-green-600 dark:text-green-400">
                      {formatCurrency(item.current)}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-muted-foreground">30 Days</p>
                    <p className="font-mono text-xs tabular-nums text-yellow-600 dark:text-yellow-400">
                      {formatCurrency(item.days30)}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-muted-foreground">60 Days</p>
                    <p className="font-mono text-xs tabular-nums text-orange-600 dark:text-orange-400">
                      {formatCurrency(item.days60)}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-muted-foreground">90+ Days</p>
                    <p className="font-mono text-xs tabular-nums text-red-600 dark:text-red-400">
                      {formatCurrency(item.days90Plus)}
                    </p>
                  </div>
                </div>
              </article>
            ))}
          </div>
        )}
      </div>

      {!isLoading && filteredReport.length > 0 && (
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
            Menampilkan {paginatedReport.length} dari{' '}
            <span className="font-medium tabular-nums text-foreground">{filteredReport.length}</span>{' '}
            customer
            <span className="ml-2">
              (Halaman {page} dari {totalPages})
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
              {getPageNumbers(page, totalPages).map((n, i) =>
                n === '...' ? (
                  <span key={`ellipsis-${i}`} className="px-1 text-muted-foreground">
                    …
                  </span>
                ) : (
                  <Button
                    key={n}
                    type="button"
                    variant={n === page ? 'default' : 'outline'}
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
              disabled={page >= totalPages}
            >
              Selanjutnya
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
