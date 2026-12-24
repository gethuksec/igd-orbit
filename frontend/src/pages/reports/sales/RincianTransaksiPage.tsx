import { Link, useLocation, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, Printer, X } from 'lucide-react';
import {
  BreadcrumbHeader,
  DataTable,
  MobileRecordCard,
  MobileRecordCards,
  type Column,
} from '@/components/shared';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import {
  salesReportsService,
  type SalesInvoiceTransactions,
  type SalesTransactionLedgerRow,
} from '@/services/sales-reports.service';
import {
  formatDateId,
  formatRupiahDec,
  formatTimeId,
} from './sales-report-utils';

const EMPTY_MESSAGE = 'Belum ada jurnal transaksi untuk faktur ini';

function getErrorMessage(error: unknown, fallback: string): string {
  if (typeof error === 'string' && error.trim()) return error;
  if (error && typeof error === 'object') {
    const err = error as {
      response?: { data?: { message?: unknown; error?: unknown } };
      message?: unknown;
    };
    const raw = err.response?.data?.message ?? err.response?.data?.error ?? err.message;
    if (typeof raw === 'string' && raw.trim()) return raw;
  }
  return fallback;
}

function SummaryTotalsCard({
  data,
  isLoading,
}: {
  data?: SalesInvoiceTransactions;
  isLoading?: boolean;
}) {
  return (
    <Card className="p-4">
      <div className="grid grid-cols-2 divide-x divide-border">
        <div className="flex flex-col gap-1 pr-4">
          <span className="text-xs text-muted-foreground">Total Faktur</span>
          {isLoading ? (
            <Skeleton className="h-5 w-32" />
          ) : (
            <span className="font-mono text-base font-semibold tabular-nums text-foreground">
              {formatRupiahDec(data?.totalFaktur ?? 0)}
            </span>
          )}
        </div>
        <div className="flex flex-col gap-1 pl-4">
          <span className="text-xs text-muted-foreground">Total Terbayar</span>
          {isLoading ? (
            <Skeleton className="h-5 w-32" />
          ) : (
            <span className="font-mono text-base font-semibold tabular-nums text-foreground">
              {formatRupiahDec(data?.totalTerbayar ?? 0)}
            </span>
          )}
        </div>
      </div>
    </Card>
  );
}

export function RincianTransaksiPage() {
  const { id } = useParams<{ id: string }>();
  const location = useLocation();

  const { data, isLoading, isError, error } = useQuery({
    queryKey: ['sales-invoice-transactions', id],
    queryFn: () => salesReportsService.getInvoiceTransactions(id!),
    enabled: !!id,
  });

  const rows = data?.rows ?? [];

  const columns: Column<SalesTransactionLedgerRow>[] = [
    {
      key: 'no',
      header: 'No',
      headerClassName: 'text-center',
      className: 'font-mono text-center',
      cell: (row) => row.no,
    },
    {
      key: 'voucherNumber',
      header: 'No Voucher',
      headerClassName: 'text-center',
      className: 'text-center',
      cell: (row) => (
        <Link
          to={`/reports/sales/journals/${row.journalEntryId}${location.search}`}
          className="font-mono font-medium text-primary hover:underline"
        >
          {row.voucherNumber}
        </Link>
      ),
    },
    {
      key: 'invoiceNumber',
      header: 'Nota',
      headerClassName: 'text-center',
      className: 'text-center',
      cell: (row) => (
        <Link
          to={`/reports/sales/invoices/${row.invoiceId}${location.search}`}
          className="font-mono font-medium text-primary hover:underline"
        >
          {row.invoiceNumber}
        </Link>
      ),
    },
    {
      key: 'date',
      header: 'Tanggal',
      headerClassName: 'text-center',
      className: 'whitespace-nowrap font-mono text-center',
      cell: (row) => formatDateId(row.date),
    },
    {
      key: 'time',
      header: 'Waktu',
      headerClassName: 'text-center',
      className: 'whitespace-nowrap font-mono text-center',
      cell: (row) => formatTimeId(row.date),
    },
    {
      key: 'account',
      header: 'Akun',
      cell: (row) => (row.accountCode ? `${row.accountCode} - ${row.accountName}` : row.accountName),
    },
    {
      key: 'description',
      header: 'Transaksi',
      cell: (row) => row.description,
    },
    {
      key: 'debit',
      header: 'Debit',
      headerClassName: 'text-center',
      className: 'whitespace-nowrap text-center font-mono tabular-nums',
      cell: (row) => (row.debit > 0 ? formatRupiahDec(row.debit) : '-'),
    },
    {
      key: 'credit',
      header: 'Kredit',
      headerClassName: 'text-center',
      className: 'whitespace-nowrap text-center font-mono tabular-nums',
      cell: (row) => (row.credit > 0 ? formatRupiahDec(row.credit) : '-'),
    },
    {
      key: 'paymentMethod',
      header: 'Jenis Pembayaran',
      headerClassName: 'text-center',
      className: 'text-center',
      cell: (row) => row.paymentMethodLabel || '-',
    },
  ];

  return (
    <div className="w-full space-y-3">
      <BreadcrumbHeader
        title="Rincian Transaksi"
        subtitle={data?.invoiceNumber ? `No. Faktur: ${data.invoiceNumber}` : undefined}
        trail={[
          { label: 'Beranda', href: '/' },
          { label: 'Report' },
          { label: 'Sales', href: `/reports/sales${location.search}` },
          { label: data?.invoiceNumber || 'Rincian Transaksi' },
        ]}
      >
        <div className="flex items-center gap-2 print:hidden">
          <Button type="button" variant="outline" size="sm" onClick={() => window.print()}>
            <Printer className="h-4 w-4" />
            Print
          </Button>
          <Button asChild variant="outline" size="sm">
            <Link to={`/reports/sales${location.search}`}>
              <X className="h-4 w-4" />
              Tutup
            </Link>
          </Button>
        </div>
      </BreadcrumbHeader>

      {isError || (!isLoading && !data) ? (
        <Card className="flex flex-col items-start gap-3 p-5">
          <p className="text-sm text-muted-foreground">
            {getErrorMessage(error, 'Gagal memuat rincian transaksi.')}
          </p>
          <Button asChild variant="outline" size="sm">
            <Link to={`/reports/sales${location.search}`}>
              <ArrowLeft className="h-4 w-4" />
              Kembali
            </Link>
          </Button>
        </Card>
      ) : (
        <>
          <div className="lg:hidden">
            <SummaryTotalsCard data={data} isLoading={isLoading} />
          </div>

          <div className="hidden lg:block">
            <DataTable
              columns={columns}
              data={rows}
              keyExtractor={(row) => `${row.no}-${row.journalEntryId}`}
              isLoading={isLoading}
              emptyMessage={EMPTY_MESSAGE}
            />
          </div>

          <MobileRecordCards
            data={rows}
            keyExtractor={(row) => `${row.no}-${row.journalEntryId}`}
            isLoading={isLoading}
            emptyMessage={EMPTY_MESSAGE}
            renderCard={(row) => (
              <MobileRecordCard
                title={
                  <Link
                    to={`/reports/sales/journals/${row.journalEntryId}${location.search}`}
                    className="font-mono font-medium text-primary hover:underline"
                  >
                    {row.voucherNumber}
                  </Link>
                }
                meta={[
                  {
                    label: 'Nota',
                    value: (
                      <Link
                        to={`/reports/sales/invoices/${row.invoiceId}${location.search}`}
                        className="font-mono font-medium text-primary hover:underline"
                      >
                        {row.invoiceNumber}
                      </Link>
                    ),
                  },
                  {
                    label: 'Transaksi',
                    value: row.description,
                  },
                  {
                    label: 'Akun',
                    value: row.accountCode
                      ? `${row.accountCode} - ${row.accountName}`
                      : row.accountName,
                  },
                  {
                    label: 'Tanggal',
                    value: <span className="font-mono">{formatDateId(row.date)}</span>,
                  },
                  {
                    label: 'Waktu',
                    value: <span className="font-mono">{formatTimeId(row.date)}</span>,
                  },
                  {
                    label: 'Jenis Pembayaran',
                    value: row.paymentMethodLabel || '-',
                  },
                  {
                    label: 'Debit',
                    value: (
                      <span className="font-mono">
                        {row.debit > 0 ? formatRupiahDec(row.debit) : '-'}
                      </span>
                    ),
                  },
                  {
                    label: 'Kredit',
                    value: (
                      <span className="font-mono">
                        {row.credit > 0 ? formatRupiahDec(row.credit) : '-'}
                      </span>
                    ),
                  },
                ]}
              />
            )}
          />

          <div className="hidden lg:block">
            <SummaryTotalsCard data={data} isLoading={isLoading} />
          </div>
        </>
      )}
    </div>
  );
}

export default RincianTransaksiPage;
