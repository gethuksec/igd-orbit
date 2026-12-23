import type { ReactNode } from 'react';
import { Link, useLocation, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { AlertCircle, ArrowLeft, Receipt, RefreshCw } from 'lucide-react';
import {
  BreadcrumbHeader,
  DataTable,
  MobileRecordCard,
  MobileRecordCards,
  type Column,
} from '@/components/shared';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import {
  salesReportsService,
  type SalesProfitItem,
} from '@/services/sales-reports.service';
import { cn } from '@/lib/utils';
import {
  formatDateId,
  formatMarkupPct,
  formatQty,
  formatRupiah,
} from './sales-report-utils';

type ProfitRow = SalesProfitItem & { rowNo: number };

const profitToneClass = (value: number) =>
  value >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-destructive';

function getErrorMessage(error: unknown): string {
  if (error && typeof error === 'object') {
    const maybe = error as {
      response?: { data?: { message?: unknown; error?: unknown } };
      message?: unknown;
    };
    const raw = maybe.response?.data?.message ?? maybe.response?.data?.error ?? maybe.message;
    if (typeof raw === 'string' && raw.trim()) return raw;
  }
  return 'Gagal memuat rincian laba penjualan.';
}

function MetadataRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-3 py-1.5 text-sm">
      <span className="shrink-0 text-muted-foreground">{label}</span>
      <div className="min-w-0 text-right font-medium text-foreground">{children}</div>
    </div>
  );
}

function RincianLabaSkeleton() {
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-3 lg:hidden">
        <Card className="p-4">
          <Skeleton className="h-3 w-32" />
          <Skeleton className="mt-2 h-7 w-48" />
        </Card>
        <Card className="space-y-3 p-4">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="flex items-center justify-between gap-3">
              <Skeleton className="h-3.5 w-20" />
              <Skeleton className="h-3.5 w-32" />
            </div>
          ))}
        </Card>
        <div className="flex flex-col gap-3">
          {Array.from({ length: 3 }).map((_, i) => (
            <Card key={i} className="space-y-2 p-4">
              <Skeleton className="h-4 w-2/3" />
              <Skeleton className="h-3 w-1/3" />
              <Skeleton className="h-3.5 w-full" />
              <Skeleton className="h-3.5 w-full" />
            </Card>
          ))}
        </div>
      </div>

      <div className="hidden flex-col gap-4 lg:flex">
        <Card className="p-6">
          <div className="grid grid-cols-[1fr_260px] gap-8">
            <div className="space-y-3">
              <Skeleton className="h-5 w-48" />
              <Skeleton className="h-4 w-64" />
              <Skeleton className="h-4 w-72" />
              <Skeleton className="mt-6 h-3 w-24" />
              <Skeleton className="h-4 w-40" />
            </div>
            <div className="space-y-3 border-l border-border pl-8">
              <Skeleton className="h-5 w-44" />
              <Skeleton className="h-4 w-32" />
              <Skeleton className="mt-4 h-3.5 w-full" />
              <Skeleton className="h-3.5 w-full" />
              <Skeleton className="h-3.5 w-full" />
              <Skeleton className="h-3.5 w-full" />
            </div>
          </div>
        </Card>
        <Card className="space-y-3 p-4">
          <Skeleton className="h-10 w-full" />
          {Array.from({ length: 5 }).map((_, i) => (
            <Skeleton key={i} className="h-9 w-full" />
          ))}
        </Card>
        <Card className="p-4">
          <div className="flex justify-end gap-8">
            <Skeleton className="h-4 w-40" />
            <Skeleton className="h-4 w-40" />
            <Skeleton className="h-4 w-28" />
          </div>
        </Card>
      </div>
    </div>
  );
}

export function RincianLabaPage() {
  const { id } = useParams<{ id: string }>();
  const location = useLocation();
  const backHref = `/reports/sales${location.search}`;

  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['sales-invoice-profit', id],
    queryFn: () => salesReportsService.getInvoiceProfit(id!),
    enabled: !!id,
  });

  const header = (
    <BreadcrumbHeader
      title={`Rincian Laba Penjualan ${data?.invoiceNumber ?? ''}`.trim()}
      trail={[
        { label: 'Beranda', href: '/' },
        { label: 'Report' },
        { label: 'Sales', href: `/reports/sales${location.search}` },
        { label: data?.invoiceNumber || 'Rincian Laba' },
      ]}
    >
      <Button asChild variant="outline" size="sm">
        <Link to={backHref}>
          <ArrowLeft className="h-4 w-4" />
          Kembali ke Rekap
        </Link>
      </Button>
    </BreadcrumbHeader>
  );

  if (isLoading) {
    return (
      <div className="flex w-full flex-col gap-4">
        {header}
        <RincianLabaSkeleton />
      </div>
    );
  }

  if (isError) {
    return (
      <div className="flex w-full flex-col gap-4">
        {header}
        <Card className="flex flex-col items-start gap-3 p-5">
          <div className="flex items-start gap-2 text-sm text-destructive">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <p>{getErrorMessage(error)}</p>
          </div>
          <Button type="button" variant="outline" size="sm" onClick={() => refetch()}>
            <RefreshCw className="h-3.5 w-3.5" />
            Coba Lagi
          </Button>
        </Card>
      </div>
    );
  }

  if (!data) {
    return (
      <div className="flex w-full flex-col gap-4">
        {header}
        <Card className="flex flex-col items-center gap-2 p-8 text-center">
          <Receipt className="h-10 w-10 text-muted-foreground" />
          <p className="text-sm font-medium text-foreground">
            Rincian laba penjualan tidak ditemukan
          </p>
          <p className="text-xs text-muted-foreground">
            Kembali ke rekap penjualan untuk memilih faktur lain.
          </p>
        </Card>
      </div>
    );
  }

  const rows: ProfitRow[] = (data.items ?? []).map((item, index) => ({
    ...item,
    rowNo: index + 1,
  }));

  const columns: Column<ProfitRow>[] = [
    {
      key: 'no',
      header: 'No',
      headerClassName: 'text-center',
      className: 'w-12 text-center',
      cell: (item) => (
        <span className="font-mono text-xs tabular-nums text-muted-foreground">
          {item.rowNo}
        </span>
      ),
    },
    {
      key: 'barcode',
      header: 'Barcode',
      headerClassName: 'text-center',
      className: 'text-center',
      cell: (item) => (
        <span className="whitespace-nowrap font-mono text-xs text-muted-foreground">
          {item.barcode || item.sku || '-'}
        </span>
      ),
    },
    {
      key: 'productName',
      header: 'Nama Barang',
      cell: (item) => <span className="text-foreground">{item.productName}</span>,
    },
    {
      key: 'qty',
      header: 'Qty',
      headerClassName: 'text-center',
      className: 'text-center',
      cell: (item) => (
        <span className="whitespace-nowrap font-mono tabular-nums text-foreground">
          {formatQty(item.quantity, item.unitName || undefined)}
        </span>
      ),
    },
    {
      key: 'unitPrice',
      header: 'Harga',
      headerClassName: 'text-center',
      className: 'text-center',
      cell: (item) => (
        <span className="whitespace-nowrap font-mono tabular-nums text-foreground">
          {formatRupiah(item.unitPrice)}
        </span>
      ),
    },
    {
      key: 'discountAmount',
      header: 'Diskon',
      headerClassName: 'text-center',
      className: 'text-center',
      cell: (item) => (
        <span className="whitespace-nowrap font-mono tabular-nums text-foreground">
          {formatRupiah(item.discountAmount)}
        </span>
      ),
    },
    {
      key: 'subtotal',
      header: 'Sub Total',
      headerClassName: 'text-center',
      className: 'text-center',
      cell: (item) => (
        <span className="whitespace-nowrap font-mono tabular-nums text-foreground">
          {formatRupiah(item.subtotal)}
        </span>
      ),
    },
    {
      key: 'subLaba',
      header: 'Sub Total Laba',
      headerClassName: 'text-center',
      className: 'text-center',
      cell: (item) => (
        <div className="flex flex-col items-center gap-0.5">
          <span
            className={cn(
              'whitespace-nowrap font-mono font-medium tabular-nums',
              profitToneClass(item.subLaba),
            )}
          >
            {formatRupiah(item.subLaba)}
          </span>
          <span className="font-mono text-xs tabular-nums text-muted-foreground">
            {formatMarkupPct(item.markupPct)}
          </span>
        </div>
      ),
    },
  ];

  return (
    <div className="flex w-full flex-col gap-4">
      {header}

      {/* Mobile summary strip & metadata */}
      <section className="flex flex-col gap-3 lg:hidden">
        <Card className="p-4">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-xs font-medium text-muted-foreground">
                Total Laba Penjualan
              </p>
              <p
                className={cn(
                  'mt-1 font-mono text-2xl font-semibold tabular-nums',
                  profitToneClass(data.totalLaba),
                )}
              >
                {formatRupiah(data.totalLaba)}
              </p>
            </div>
            <Badge
              variant="outline"
              className="shrink-0 font-mono text-xs font-medium tabular-nums"
            >
              {formatMarkupPct(data.totalMarkupPct)}
            </Badge>
          </div>
        </Card>

        <Card className="px-4 py-3">
          <MetadataRow label="Outlet">{data.branch.name}</MetadataRow>
          <MetadataRow label="Pelanggan">
            <span className="block">{data.customer.name}</span>
            <span className="block font-mono text-xs font-normal tabular-nums text-muted-foreground">
              {data.customer.phone || '-'}
            </span>
          </MetadataRow>
          <MetadataRow label="Tanggal">
            <span className="font-mono tabular-nums">{formatDateId(data.date)}</span>
          </MetadataRow>
          <MetadataRow label="Sales">{data.salesPersonName || '-'}</MetadataRow>
          <MetadataRow label="Termin">{data.paymentTermName || '-'}</MetadataRow>
          <MetadataRow label="Jatuh Tempo">
            <span className="font-mono tabular-nums">{formatDateId(data.dueDate)}</span>
          </MetadataRow>
        </Card>
      </section>

      {/* Desktop invoice-style header card */}
      <Card className="hidden lg:block">
        <div className="grid grid-cols-[1fr_280px] gap-8 p-6">
          <div className="min-w-0">
            <div>
              <p className="text-base font-semibold text-foreground">{data.branch.name}</p>
              <p className="mt-0.5 font-mono text-xs tabular-nums text-muted-foreground">
                Telp.: {data.branch.phone || '-'}
              </p>
              <p className="mt-1 max-w-md text-sm text-muted-foreground">
                {data.branch.address || '-'}
              </p>
            </div>
            <div className="mt-5 border-t border-border pt-4">
              <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                Kepada Yth:
              </p>
              <p className="mt-1 text-sm font-semibold text-foreground">
                {data.customer.name}
              </p>
              <p className="mt-0.5 font-mono text-xs tabular-nums text-muted-foreground">
                Telp.: {data.customer.phone || '-'}
              </p>
            </div>
          </div>

          <div className="min-w-0 border-l border-border pl-8">
            <p className="text-base font-semibold tracking-tight text-foreground">
              Rincian Laba Penjualan
            </p>
            <Link
              to={`/reports/sales/invoices/${data.id}${location.search}`}
              className="mt-1 inline-block font-mono text-sm font-medium tabular-nums text-primary hover:underline"
            >
              {data.invoiceNumber}
            </Link>

            <div className="mt-4 space-y-1.5 text-sm">
              <div className="flex items-center justify-between gap-4">
                <span className="text-muted-foreground">Tanggal</span>
                <span className="font-mono tabular-nums text-foreground">
                  {formatDateId(data.date)}
                </span>
              </div>
              <div className="flex items-center justify-between gap-4">
                <span className="text-muted-foreground">Sales</span>
                <span className="text-right font-medium text-foreground">
                  {data.salesPersonName || '-'}
                </span>
              </div>
              <div className="flex items-center justify-between gap-4">
                <span className="text-muted-foreground">Termin</span>
                <span className="text-right font-medium text-foreground">
                  {data.paymentTermName || '-'}
                </span>
              </div>
              <div className="flex items-center justify-between gap-4">
                <span className="text-muted-foreground">Jatuh Tempo</span>
                <span className="font-mono tabular-nums text-foreground">
                  {formatDateId(data.dueDate)}
                </span>
              </div>
            </div>
          </div>
        </div>
      </Card>

      {/* Desktop table & summary footer */}
      <div className="hidden lg:block">
        <DataTable
          columns={columns}
          data={rows}
          keyExtractor={(item) => item.id}
          isLoading={false}
          emptyMessage="Belum ada item penjualan"
          emptyIcon={<Receipt className="h-12 w-12 text-muted-foreground" />}
        />

        <Card className="mt-3 p-4">
          <div className="flex flex-wrap items-center justify-end gap-x-8 gap-y-2">
            <div className="flex items-baseline gap-2">
              <span className="text-sm text-muted-foreground">Total HPP</span>
              <span className="font-mono text-sm tabular-nums text-foreground">
                {formatRupiah(data.totalHpp)}
              </span>
            </div>
            <div className="flex items-baseline gap-2">
              <span className="text-sm text-muted-foreground">Laba</span>
              <span
                className={cn(
                  'font-mono text-base font-bold tabular-nums',
                  profitToneClass(data.totalLaba),
                )}
              >
                {formatRupiah(data.totalLaba)}
              </span>
            </div>
            <div className="flex items-baseline gap-2">
              <span className="text-sm text-muted-foreground">Markup</span>
              <span className="font-mono text-sm tabular-nums text-foreground">
                {formatMarkupPct(data.totalMarkupPct)}
              </span>
            </div>
          </div>
        </Card>
      </div>

      {/* Mobile items list */}
      <section className="lg:hidden">
        <MobileRecordCards
          data={rows}
          keyExtractor={(item) => item.id}
          isLoading={false}
          emptyMessage="Belum ada item penjualan"
          emptyIcon={<Receipt className="h-10 w-10 text-muted-foreground" />}
          renderCard={(item) => (
            <MobileRecordCard
              title={item.productName}
              subtitle={`#${item.rowNo} · ${item.barcode || item.sku || '-'}`}
              status={
                <Badge
                  variant="outline"
                  className="shrink-0 font-mono text-xs tabular-nums"
                >
                  {formatQty(item.quantity, item.unitName || undefined)}
                </Badge>
              }
              meta={[
                {
                  label: 'Sub Total',
                  value: (
                    <span className="font-mono tabular-nums">
                      {formatRupiah(item.subtotal)}
                    </span>
                  ),
                },
                {
                  label: 'HPP',
                  value: (
                    <span className="font-mono tabular-nums">
                      {formatRupiah(item.hpp)}
                    </span>
                  ),
                },
                {
                  label: 'Laba',
                  value: (
                    <span className="inline-flex flex-col items-end leading-tight">
                      <span
                        className={cn(
                          'font-mono font-semibold tabular-nums',
                          profitToneClass(item.subLaba),
                        )}
                      >
                        {formatRupiah(item.subLaba)}
                      </span>
                      <span className="font-mono text-[11px] font-normal tabular-nums text-muted-foreground">
                        {formatMarkupPct(item.markupPct)}
                      </span>
                    </span>
                  ),
                },
              ]}
            />
          )}
        />
      </section>
    </div>
  );
}

export default RincianLabaPage;
