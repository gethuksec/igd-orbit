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
import { Card } from '@/components/ui/card';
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
    queryFn: () => branchesService.getActive(),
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
      headerClassName: 'w-14 min-w-[56px]',
      className: 'w-14 min-w-[56px]',
      cell: (row) => (
        <span className="font-mono text-sm tabular-nums text-muted-foreground">
          {row.rowNo}
        </span>
      ),
    },
    {
      key: 'barcode',
      header: 'Barcode',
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
      headerClassName: 'text-right',
      className: 'text-right',
      cell: (row) => (
        <span className="whitespace-nowrap font-mono text-sm tabular-nums text-foreground">
          {formatQty(row.totalQuantity, row.unitName || undefined)}
        </span>
      ),
    },
    {
      key: 'totalPenjualan',
      header: 'Total Penjualan',
      headerClassName: 'text-right',
      className: 'text-right',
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
          columns={columns}
          data={rows}
          keyExtractor={(row) => row.productId}
          isLoading={isLoading}
          emptyMessage="Tidak ada data statistik produk ditemukan"
          emptyIcon={<Package className="h-12 w-12 text-muted-foreground" />}
          scrollHeightClass="max-h-[65vh]"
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

      <Card className="flex flex-col gap-3 px-4 py-4 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-3">
          <RowsPerPageSelect
            value={limit}
            onChange={(value) => updateFilters({ limit: value })}
            options={PAGE_LIMIT_OPTIONS}
          />
          <p className="text-sm tabular-nums text-muted-foreground">
            Menampilkan {rows.length} dari {meta.total} produk (Halaman {page} dari {totalPages})
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => updateFilters({ page: page - 1 })}
            disabled={page <= 1 || isLoading}
          >
            Sebelumnya
          </Button>
          <span className="text-xs tabular-nums text-muted-foreground">
            Hal {page} / {totalPages}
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
      </Card>
    </div>
  );
}

export default StatistikProdukPage;
