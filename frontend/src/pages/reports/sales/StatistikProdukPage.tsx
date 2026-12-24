import { useMemo } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, Info, Package } from 'lucide-react';
import {
  BreadcrumbHeader,
  DataTable,
  ExportButton,
  MobileRecordCard,
  MobileRecordCards,
  RowsPerPageSelect,
  datedFilename,
  type Column,
} from '@/components/shared';
import { Button } from '@/components/ui/button';
import { branchesService } from '@/services/branches.service';
import {
  salesReportsService,
  type SalesProductStatRow,
  type SalesReportFilters,
} from '@/services/sales-reports.service';
import { SalesReportFilterBar } from './SalesReportFilterBar';
import {
  buildPeriodSubtitle,
  formatQty,
  formatRupiahDec,
  parseSalesReportFilters,
  serializeSalesReportFilters,
} from './sales-report-utils';

const PAGE_LIMIT_OPTIONS = [10, 20, 50, 100];

type ProductStatRow = SalesProductStatRow & { rowNo: number };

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

export function StatistikProdukPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const filters = useMemo(() => parseSalesReportFilters(searchParams), [searchParams]);
  const page = filters.page ?? 1;
  const limit = filters.limit ?? 20;

  const updateFilters = (patch: Partial<SalesReportFilters>) => {
    setSearchParams(
      (prev) => {
        const current = parseSalesReportFilters(prev);
        const next: SalesReportFilters = { ...current, ...patch };
        if (!('page' in patch)) next.page = 1;
        return serializeSalesReportFilters(next);
      },
      { replace: true },
    );
  };

  const resetFilters = () => {
    const defaults = parseSalesReportFilters(new URLSearchParams());
    setSearchParams(
      serializeSalesReportFilters({ ...defaults, limit }),
      { replace: true },
    );
  };

  const { data: branches = [] } = useQuery({
    queryKey: ['sales-report-active-branches'],
    queryFn: () => branchesService.getActive({ salesOnly: true }),
    staleTime: 5 * 60 * 1000,
  });

  const { data, isLoading } = useQuery({
    queryKey: ['sales-report-product-stats', filters],
    queryFn: () => salesReportsService.getProductStats(filters),
  });

  const rows = useMemo<ProductStatRow[]>(
    () =>
      (data?.data ?? []).map((row, index) => ({
        ...row,
        rowNo: (page - 1) * limit + index + 1,
      })),
    [data, page, limit],
  );

  const meta = data?.meta ?? { page, limit, total: 0, totalPages: 1 };
  const totalPages = Math.max(1, meta.totalPages || 1);

  const branchLabel = filters.branchId
    ? branches.find((branch) => branch.id === filters.branchId)?.name || 'Semua Cabang'
    : 'Semua Cabang';

  const backParams = serializeSalesReportFilters({
    ...filters,
    page: undefined,
    limit: undefined,
  });
  const backQuery = backParams.toString();
  const backHref = `/reports/sales${backQuery ? `?${backQuery}` : ''}`;

  const columns: Column<ProductStatRow>[] = [
    {
      key: 'no',
      header: 'No',
      headerClassName: 'w-14 min-w-[56px] text-center',
      className: 'w-14 min-w-[56px] text-center',
      cell: (row) => (
        <span className="font-mono text-sm tabular-nums text-muted-foreground">
          {row.rowNo}
        </span>
      ),
    },
    {
      key: 'barcode',
      header: 'Barcode',
      headerClassName: 'text-center',
      className: 'text-center',
      cell: (row) => (
        <span className="whitespace-nowrap font-mono text-sm text-foreground">
          {row.barcode || row.sku}
        </span>
      ),
    },
    {
      key: 'productName',
      header: 'Nama Produk',
      cell: (row) => (
        <span className="text-sm font-medium text-foreground">{row.productName}</span>
      ),
    },
    {
      key: 'totalQuantity',
      header: 'Total Produk',
      headerClassName: 'text-center',
      className: 'text-center',
      cell: (row) => (
        <span className="whitespace-nowrap font-mono text-sm tabular-nums text-foreground">
          {formatQty(row.totalQuantity, row.unitName || undefined)}
        </span>
      ),
    },
    {
      key: 'totalPenjualan',
      header: 'Total Penjualan',
      headerClassName: 'text-center',
      className: 'text-center',
      cell: (row) => (
        <span className="whitespace-nowrap font-mono text-sm font-medium tabular-nums text-emerald-600 dark:text-emerald-400">
          {formatRupiahDec(row.totalPenjualan)}
        </span>
      ),
    },
  ];

  return (
    <div className="flex w-full flex-col gap-3">
      <BreadcrumbHeader
        title="Statistik Produk Penjualan"
        subtitle={buildPeriodSubtitle(
          'Informasi Statistik',
          branchLabel,
          filters.dateFrom,
          filters.dateTo,
        )}
      >
        <Button asChild variant="outline" size="sm">
          <Link to={backHref}>
            <ArrowLeft className="h-4 w-4" />
            Kembali ke Rekap
          </Link>
        </Button>
        <ExportButton
          label="Unduh Laporan"
          filename={() => datedFilename('statistik-produk-penjualan')}
          onExport={() => salesReportsService.exportProductStats(filters)}
        />
      </BreadcrumbHeader>

      <SalesReportFilterBar
        filters={filters}
        searchPlaceholder="Cari barcode atau nama produk..."
        showDetailToggle={false}
        onChange={updateFilters}
        onReset={resetFilters}
      />

      <div
        role="status"
        className="flex items-start gap-2.5 rounded-lg border border-border bg-muted/50 px-4 py-3 text-sm text-muted-foreground"
      >
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
        <p>
          Statistik ini berdasarkan data Penjualan yang Sukses, tidak Dibatalkan dan bukan
          penjualan Konsinyasi.
        </p>
      </div>

      <div className="hidden lg:block">
        <DataTable
          actionsPosition="left"
          columns={columns}
          data={rows}
          keyExtractor={(row) => row.productId}
          isLoading={isLoading}
          emptyMessage="Tidak ada data statistik produk ditemukan"
          emptyIcon={<Package className="h-16 w-16 text-muted-foreground" />}
          scrollHeightClass="max-h-[68vh]"
        />
      </div>

      <div className="lg:hidden">
        <MobileRecordCards
          data={rows}
          keyExtractor={(row) => row.productId}
          isLoading={isLoading}
          emptyMessage="Tidak ada data statistik produk ditemukan"
          emptyIcon={<Package className="h-10 w-10 text-muted-foreground" />}
          renderCard={(row) => (
            <MobileRecordCard
              title={row.productName}
              subtitle={row.barcode || row.sku}
              meta={[
                {
                  label: 'Total Produk',
                  value: (
                    <span className="font-mono tabular-nums">
                      {formatQty(row.totalQuantity, row.unitName || undefined)}
                    </span>
                  ),
                },
                {
                  label: 'Total Penjualan',
                  value: (
                    <span className="font-mono font-medium tabular-nums text-emerald-600 dark:text-emerald-400">
                      {formatRupiahDec(row.totalPenjualan)}
                    </span>
                  ),
                },
              ]}
            />
          )}
        />
      </div>

      {!isLoading && rows.length > 0 && (
        <div className="flex flex-col gap-3 rounded-xl border border-border bg-card px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <RowsPerPageSelect
            value={limit}
            onChange={(value) => updateFilters({ limit: value })}
            options={PAGE_LIMIT_OPTIONS}
          />
          <div className="text-center text-sm text-muted-foreground sm:text-left">
            Menampilkan {rows.length} dari{' '}
            <span className="font-medium tabular-nums text-foreground">{meta.total}</span> produk
            <span className="ml-2">
              (Halaman {page} dari {totalPages})
            </span>
          </div>
          <div className="flex items-center justify-between gap-1 sm:justify-end">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => updateFilters({ page: page - 1 })}
              disabled={page <= 1 || isLoading}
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
                    onClick={() => updateFilters({ page: n })}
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
              onClick={() => updateFilters({ page: page + 1 })}
              disabled={page >= totalPages || isLoading}
            >
              Selanjutnya
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

export default StatistikProdukPage;
