import { Fragment, useMemo } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Banknote, BarChart3, Receipt, TrendingUp } from 'lucide-react';
import {
  salesReportsService,
  type SalesRecapItem,
  type SalesRecapRow,
  type SalesReportFilters,
} from '@/services/sales-reports.service';
import { branchesService } from '@/services/branches.service';
import {
  BreadcrumbHeader,
  DataTable,
  ExportButton,
  MobileRecordCard,
  MobileRecordCards,
  RowsPerPageSelect,
  StatCard,
  datedFilename,
  type Column,
} from '@/components/shared';
import { SalesReportFilterBar } from './SalesReportFilterBar';
import {
  buildPeriodSubtitle,
  formatDateId,
  formatMarkupPct,
  formatQty,
  formatRupiah,
  formatRupiahDec,
  parseSalesReportFilters,
  serializeSalesReportFilters,
} from './sales-report-utils';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { cn } from '@/lib/utils';

const PAGE_LIMIT_OPTIONS = [10, 20, 50, 100];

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

type RecapRow = SalesRecapRow & { rowNo: number };

const EMPTY_SUMMARY = {
  totalPenjualan: 0,
  totalLaba: 0,
  totalTransaksi: 0,
};

function itemBarcodeSku(item: SalesRecapItem): string {
  return [item.barcode, item.sku].filter(Boolean).join(' / ') || '-';
}

export function RekapPenjualanPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const queryString = searchParams.toString();
  const filters = useMemo(
    () => parseSalesReportFilters(new URLSearchParams(queryString)),
    [queryString],
  );

  const page = filters.page ?? 1;
  const limit = filters.limit ?? 20;
  const showDetail = filters.detailProduk === 'true';

  const { data, isLoading } = useQuery({
    queryKey: ['sales-report-recap', filters],
    queryFn: () => salesReportsService.getRecap(filters),
  });

  const { data: branches = [] } = useQuery({
    queryKey: ['active-branches'],
    queryFn: () => branchesService.getActive({ salesOnly: true }),
    staleTime: 5 * 60 * 1000,
  });

  const activeBranch = filters.branchId
    ? branches.find((branch) => branch.id === filters.branchId)
    : undefined;
  const branchLabel = filters.branchId ? activeBranch?.name ?? 'Outlet' : 'Semua Outlet';

  const rows = useMemo<RecapRow[]>(
    () =>
      (data?.data ?? []).map((row, index) => ({
        ...row,
        rowNo: (page - 1) * limit + index + 1,
      })),
    [data, page, limit],
  );

  const summary = data?.summary ?? EMPTY_SUMMARY;
  const meta = data?.meta ?? {
    page,
    limit,
    total: 0,
    totalPages: 1,
  };
  const totalPages = Math.max(1, meta.totalPages || 1);

  const currentSearch = queryString ? `?${queryString}` : '';
  const invoiceHref = (row: SalesRecapRow) =>
    `/reports/sales/invoices/${row.id}${currentSearch}`;
  const transactionsHref = (row: SalesRecapRow) =>
    `/reports/sales/invoices/${row.id}/transactions${currentSearch}`;
  const profitHref = (row: SalesRecapRow) =>
    `/reports/sales/invoices/${row.id}/profit${currentSearch}`;

  const productStatsParams = new URLSearchParams(queryString);
  productStatsParams.delete('page');
  productStatsParams.delete('limit');
  productStatsParams.delete('detailProduk');
  const productStatsQuery = productStatsParams.toString();
  const productStatsHref = `/reports/sales/product-stats${
    productStatsQuery ? `?${productStatsQuery}` : ''
  }`;

  const updateFilters = (
    patch: Partial<SalesReportFilters>,
    options?: { resetPage?: boolean },
  ) => {
    setSearchParams(
      (prev) => {
        const prevFilters = parseSalesReportFilters(prev);
        const next: SalesReportFilters = {
          ...prevFilters,
          ...patch,
        };
        if (options?.resetPage !== false && !('page' in patch)) {
          next.page = 1;
        }
        return serializeSalesReportFilters(next);
      },
      { replace: true },
    );
  };

  const handleFilterChange = (patch: Partial<SalesReportFilters>) => {
    updateFilters(patch);
  };

  const handleReset = () => {
    setSearchParams(
      (prev) => {
        const defaults = parseSalesReportFilters(new URLSearchParams());
        const prevFilters = parseSalesReportFilters(prev);
        return serializeSalesReportFilters({
          page: 1,
          limit: prevFilters.limit ?? 20,
          dateFrom: defaults.dateFrom,
          dateTo: defaults.dateTo,
        });
      },
      { replace: true },
    );
  };

  const handleLimitChange = (nextLimit: number) => {
    updateFilters({ limit: nextLimit });
  };

  const goToPage = (nextPage: number) => {
    updateFilters({ page: nextPage }, { resetPage: false });
  };

  const renderInvoiceLink = (row: SalesRecapRow) => (
    <Link
      to={invoiceHref(row)}
      className="whitespace-nowrap font-mono text-sm font-medium text-primary hover:underline"
    >
      {row.invoiceNumber}
    </Link>
  );

  const renderTotalFakturLink = (row: SalesRecapRow) => (
    <Link
      to={transactionsHref(row)}
      className="inline-block whitespace-nowrap font-mono text-sm font-medium tabular-nums text-primary hover:underline"
    >
      {formatRupiahDec(row.totalFaktur)}
    </Link>
  );

  const renderLaba = (row: SalesRecapRow) => (
    <div className="flex flex-col items-center leading-tight">
      <Link
        to={profitHref(row)}
        className={cn(
          'whitespace-nowrap font-mono text-sm font-medium tabular-nums hover:underline',
          row.laba >= 0
            ? 'text-emerald-600 dark:text-emerald-400'
            : 'text-destructive',
        )}
      >
        {formatRupiahDec(row.laba)}
      </Link>
      <span className="text-[11px] tabular-nums text-muted-foreground">
        {formatMarkupPct(row.markupPct)}
      </span>
    </div>
  );

  const columns: Column<RecapRow>[] = [
    {
      key: 'no',
      header: 'No',
      headerClassName: 'text-center',
      className: 'text-center',
      cell: (row) => (
        <span className="font-mono text-sm tabular-nums text-muted-foreground">
          {row.rowNo}
        </span>
      ),
    },
    {
      key: 'outletName',
      header: 'Outlet',
      cell: (row) => (
        <span className="whitespace-nowrap text-sm text-foreground">
          {row.outletName || '-'}
        </span>
      ),
    },
    {
      key: 'invoiceNumber',
      header: 'No Faktur',
      headerClassName: 'text-center',
      className: 'text-center',
      cell: (row) => renderInvoiceLink(row),
    },
    {
      key: 'date',
      header: 'Tanggal',
      headerClassName: 'text-center',
      className: 'text-center',
      cell: (row) => (
        <span className="whitespace-nowrap font-mono text-sm tabular-nums text-muted-foreground">
          {formatDateId(row.date)}
        </span>
      ),
    },
    {
      key: 'paymentTermName',
      header: 'Termin',
      headerClassName: 'text-center',
      className: 'text-center',
      cell: (row) => (
        <span className="whitespace-nowrap text-sm text-foreground">
          {row.paymentTermName || '-'}
        </span>
      ),
    },
    {
      key: 'customerName',
      header: 'Pelanggan',
      cell: (row) => (
        <span className="whitespace-nowrap text-sm text-foreground">
          {row.customerName || 'Umum'}
        </span>
      ),
    },
    {
      key: 'totalFaktur',
      header: 'Total Faktur',
      headerClassName: 'text-center',
      className: 'text-center',
      cell: (row) => renderTotalFakturLink(row),
    },
    {
      key: 'laba',
      header: 'Laba',
      headerClassName: 'text-center',
      className: 'text-center',
      cell: (row) => renderLaba(row),
    },
  ];

  return (
    <div className="flex w-full flex-col gap-3">
      <BreadcrumbHeader
        title="Laporan Rekap Penjualan"
        subtitle={buildPeriodSubtitle(
          'Informasi Rekap',
          branchLabel,
          filters.dateFrom,
          filters.dateTo,
        )}
      >
        <Button asChild variant="outline" size="sm" className="gap-2">
          <Link to={productStatsHref}>
            <BarChart3 className="h-4 w-4" />
            Statistik Produk
          </Link>
        </Button>
        <ExportButton
          label="Unduh Laporan"
          filename={() => datedFilename('laporan-rekap-penjualan')}
          onExport={() => salesReportsService.exportRecap(filters)}
        />
      </BreadcrumbHeader>

      <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
        {isLoading ? (
          [0, 1, 2].map((i) => (
            <Card key={i}>
              <CardContent className="p-6">
                <Skeleton className="mb-4 h-10 w-10 rounded-lg" />
                <Skeleton className="mb-2 h-4 w-28" />
                <Skeleton className="h-7 w-40" />
              </CardContent>
            </Card>
          ))
        ) : (
          <>
            <StatCard
              icon={<Banknote className="h-5 w-5" />}
              label="Total Penjualan"
              value={formatRupiah(summary.totalPenjualan)}
            />
            <StatCard
              icon={<TrendingUp className="h-5 w-5" />}
              label="Total Laba"
              value={formatRupiah(summary.totalLaba)}
            />
            <StatCard
              icon={<Receipt className="h-5 w-5" />}
              label="Total Transaksi"
              value={`${summary.totalTransaksi.toLocaleString('id-ID')} Faktur`}
            />
          </>
        )}
      </div>

      <SalesReportFilterBar
        filters={filters}
        showDetailToggle={true}
        searchPlaceholder="Cari no. faktur, pelanggan, atau outlet..."
        onChange={handleFilterChange}
        onReset={handleReset}
      />

      {!showDetail ? (
        <div className="hidden lg:block">
          <DataTable
            actionsPosition="left"
            columns={columns}
            data={rows}
            keyExtractor={(row) => row.id}
            isLoading={isLoading}
            emptyMessage="Tidak ada data rekap penjualan ditemukan"
            emptyIcon={<Receipt className="h-16 w-16 text-muted-foreground" />}
            scrollHeightClass="max-h-[68vh]"
          />
        </div>
      ) : (
        <div className="hidden lg:block">
          <Card className="overflow-hidden">
            <Table wrapperClassName="max-h-[68vh]">
              <TableHeader>
                <TableRow>
                  <TableHead className="text-center">No</TableHead>
                  <TableHead>Outlet</TableHead>
                  <TableHead className="text-center">No Faktur</TableHead>
                  <TableHead className="text-center">Tanggal</TableHead>
                  <TableHead className="text-center">Termin</TableHead>
                  <TableHead>Pelanggan</TableHead>
                  <TableHead className="text-center">Total Faktur</TableHead>
                  <TableHead className="text-center">Laba</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {isLoading ? (
                  Array.from({ length: 5 }).map((_, rowIndex) => (
                    <TableRow key={rowIndex}>
                      {Array.from({ length: 8 }).map((__, cellIndex) => (
                        <TableCell key={cellIndex}>
                          <Skeleton className="h-4 w-full" />
                        </TableCell>
                      ))}
                    </TableRow>
                  ))
                ) : rows.length === 0 ? (
                  <TableRow>
                    <TableCell
                      colSpan={8}
                      className="py-12 text-center text-sm text-muted-foreground"
                    >
                      Tidak ada data rekap penjualan ditemukan
                    </TableCell>
                  </TableRow>
                ) : (
                  rows.map((row) => (
                    <Fragment key={row.id}>
                      <TableRow>
                        <TableCell className="text-center">
                          <span className="font-mono text-sm tabular-nums text-muted-foreground">
                            {row.rowNo}
                          </span>
                        </TableCell>
                        <TableCell>
                          <span className="whitespace-nowrap text-sm text-foreground">
                            {row.outletName || '-'}
                          </span>
                        </TableCell>
                        <TableCell className="text-center">{renderInvoiceLink(row)}</TableCell>
                        <TableCell className="text-center">
                          <span className="whitespace-nowrap font-mono text-sm tabular-nums text-muted-foreground">
                            {formatDateId(row.date)}
                          </span>
                        </TableCell>
                        <TableCell className="text-center">
                          <span className="whitespace-nowrap text-sm text-foreground">
                            {row.paymentTermName || '-'}
                          </span>
                        </TableCell>
                        <TableCell>
                          <span className="whitespace-nowrap text-sm text-foreground">
                            {row.customerName || 'Umum'}
                          </span>
                        </TableCell>
                        <TableCell className="text-center">
                          {renderTotalFakturLink(row)}
                        </TableCell>
                        <TableCell className="text-center">{renderLaba(row)}</TableCell>
                      </TableRow>
                      <TableRow className="bg-muted/20 hover:bg-muted/20">
                        <TableCell colSpan={8} className="px-4 py-3">
                          {row.items && row.items.length > 0 ? (
                            <div className="ml-4 border-l-2 border-border pl-4">
                              <div className="overflow-x-auto">
                                <table className="w-full text-xs">
                                  <thead>
                                    <tr className="border-b border-border text-left text-muted-foreground">
                                      <th className="py-1 pr-3 text-center font-medium">Barcode / SKU</th>
                                      <th className="py-1 pr-3 font-medium">Nama Produk</th>
                                      <th className="py-1 pr-3 text-center font-medium">Qty</th>
                                      <th className="py-1 pr-3 text-center font-medium">Harga</th>
                                      <th className="py-1 pr-3 text-center font-medium">Diskon</th>
                                      <th className="py-1 pr-3 text-center font-medium">Sub Total</th>
                                      <th className="py-1 text-center font-medium">Laba</th>
                                    </tr>
                                  </thead>
                                  <tbody>
                                    {row.items.map((item) => (
                                      <tr
                                        key={item.id}
                                        className="border-b border-border/50 last:border-0"
                                      >
                                        <td className="whitespace-nowrap py-1 pr-3 text-center font-mono text-muted-foreground">
                                          {itemBarcodeSku(item)}
                                        </td>
                                        <td className="py-1 pr-3 text-foreground">
                                          {item.productName}
                                        </td>
                                        <td className="whitespace-nowrap py-1 pr-3 text-center font-mono tabular-nums text-foreground">
                                          {formatQty(item.quantity, item.unitName ?? undefined)}
                                        </td>
                                        <td className="whitespace-nowrap py-1 pr-3 text-center font-mono tabular-nums text-foreground">
                                          {formatRupiahDec(item.unitPrice)}
                                        </td>
                                        <td className="whitespace-nowrap py-1 pr-3 text-center font-mono tabular-nums text-muted-foreground">
                                          {formatRupiahDec(item.discountAmount ?? 0)}
                                        </td>
                                        <td className="whitespace-nowrap py-1 pr-3 text-center font-mono tabular-nums text-foreground">
                                          {formatRupiahDec(item.subtotal)}
                                        </td>
                                        <td
                                          className={cn(
                                            'whitespace-nowrap py-1 text-center font-mono tabular-nums',
                                            (item.laba ?? 0) >= 0
                                              ? 'text-emerald-600 dark:text-emerald-400'
                                              : 'text-destructive',
                                          )}
                                        >
                                          {formatRupiahDec(item.laba ?? 0)}
                                        </td>
                                      </tr>
                                    ))}
                                  </tbody>
                                </table>
                              </div>
                            </div>
                          ) : (
                            <span className="pl-4 text-xs text-muted-foreground">
                              Tidak ada rincian produk
                            </span>
                          )}
                        </TableCell>
                      </TableRow>
                    </Fragment>
                  ))
                )}
              </TableBody>
            </Table>
          </Card>
        </div>
      )}

      <MobileRecordCards
        data={rows}
        keyExtractor={(row) => row.id}
        isLoading={isLoading}
        emptyMessage="Tidak ada data rekap penjualan ditemukan"
        emptyIcon={<Receipt className="h-10 w-10 text-muted-foreground" />}
        renderCard={(row) => (
          <>
            <MobileRecordCard
              icon={<Receipt className="h-5 w-5" />}
              title={
                <Link
                  to={invoiceHref(row)}
                  className="font-mono text-sm font-semibold text-primary hover:underline"
                >
                  {row.invoiceNumber}
                </Link>
              }
              subtitle={row.outletName || '-'}
              meta={[
                {
                  label: 'Tanggal · Termin',
                  value: `${formatDateId(row.date)} · ${row.paymentTermName || '-'}`,
                },
                {
                  label: 'Pelanggan',
                  value: row.customerName || 'Umum',
                },
                {
                  label: 'Total Faktur',
                  value: (
                    <Link
                      to={transactionsHref(row)}
                      className="inline-flex items-center rounded-md border border-border bg-muted/30 px-2 py-1 font-mono text-sm font-medium tabular-nums text-primary hover:bg-muted"
                    >
                      {formatRupiahDec(row.totalFaktur)}
                    </Link>
                  ),
                },
                {
                  label: 'Laba',
                  value: (
                    <Link
                      to={profitHref(row)}
                      className="inline-flex items-center gap-1.5 rounded-md border border-border bg-muted/30 px-2 py-1 hover:bg-muted"
                    >
                      <span
                        className={cn(
                          'font-mono text-sm font-medium tabular-nums',
                          row.laba >= 0
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-destructive',
                        )}
                      >
                        {formatRupiahDec(row.laba)}
                      </span>
                      <span className="text-[11px] font-normal text-muted-foreground">
                        {formatMarkupPct(row.markupPct)}
                      </span>
                    </Link>
                  ),
                },
              ]}
            />
            {showDetail && row.items && row.items.length > 0 && (
              <div className="mt-1.5 flex flex-col gap-1.5 rounded-lg border border-border bg-card px-3 py-2">
                {row.items.map((item) => (
                  <div
                    key={item.id}
                    className="flex flex-col gap-0.5 border-b border-border/50 pb-1.5 last:border-0 last:pb-0"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span className="min-w-0 truncate text-xs font-medium text-foreground">
                        {item.productName}
                      </span>
                      <span className="shrink-0 font-mono text-xs tabular-nums text-foreground">
                        {formatRupiahDec(item.subtotal)}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 text-[11px] text-muted-foreground">
                      <span className="min-w-0 truncate font-mono">
                        {itemBarcodeSku(item)} ·{' '}
                        {formatQty(item.quantity, item.unitName ?? undefined)}
                      </span>
                      <span className="shrink-0 font-mono tabular-nums">
                        Laba {formatRupiahDec(item.laba ?? 0)}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </>
        )}
      />

      {!isLoading && rows.length > 0 && (
        <div className="flex flex-col gap-3 rounded-xl border border-border bg-card px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <RowsPerPageSelect
            value={limit}
            options={PAGE_LIMIT_OPTIONS}
            onChange={handleLimitChange}
          />
          <div className="text-center text-sm text-muted-foreground sm:text-left">
            Menampilkan {rows.length} dari{' '}
            <span className="font-medium tabular-nums text-foreground">{meta.total}</span> faktur
            <span className="ml-2">
              (Halaman {page} dari {totalPages})
            </span>
          </div>
          <div className="flex items-center justify-between gap-1 sm:justify-end">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => goToPage(page - 1)}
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
                    onClick={() => goToPage(n)}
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
              onClick={() => goToPage(page + 1)}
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

export default RekapPenjualanPage;
