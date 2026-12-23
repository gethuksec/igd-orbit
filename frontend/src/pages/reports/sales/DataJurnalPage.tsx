import type { ReactNode } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, FileText } from 'lucide-react';
import {
  BreadcrumbHeader,
  DataTable,
  MobileRecordCard,
  MobileRecordCards,
  StatusDot,
  type Column,
  type StatusTone,
} from '@/components/shared';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import type { Crumb } from '@/lib/breadcrumbs';
import {
  salesReportsService,
  type SalesJournalDetail,
  type SalesJournalLine,
} from '@/services/sales-reports.service';
import { formatDateId, formatDateTimeId, formatRupiahDec } from './sales-report-utils';

const STATUS_TONES: Record<string, StatusTone> = {
  posted: 'ok',
  draft: 'warn',
  reversed: 'bad',
};

const STATUS_LABELS: Record<string, string> = {
  posted: 'Posted',
  draft: 'Draft',
  reversed: 'Reversed',
};

function getStatusTone(status: string): StatusTone {
  return STATUS_TONES[status.toLowerCase()] ?? 'off';
}

function getStatusLabel(status: string): string {
  const key = status.toLowerCase();
  const label = STATUS_LABELS[key];
  if (label) return label;
  if (!status) return '-';
  return status.charAt(0).toUpperCase() + status.slice(1);
}

function formatAccountLabel(line: SalesJournalLine): string {
  if (line.accountCode && line.accountName) {
    return `${line.accountCode} - ${line.accountName}`;
  }
  return line.accountName || line.accountCode || '-';
}

const JOURNAL_LINE_COLUMNS: Column<SalesJournalLine>[] = [
  {
    key: 'no',
    header: 'No',
    className: 'text-center',
    headerClassName: 'text-center',
    cell: (line) => (
      <span className="font-mono text-sm tabular-nums text-muted-foreground">{line.no}</span>
    ),
  },
  {
    key: 'account',
    header: 'Akun',
    cell: (line) => <span className="text-sm text-foreground">{formatAccountLabel(line)}</span>,
  },
  {
    key: 'debit',
    header: 'Debit',
    className: 'text-center',
    headerClassName: 'text-center',
    cell: (line) => (
      <span className="whitespace-nowrap font-mono text-sm tabular-nums text-foreground">
        {line.debit > 0 ? formatRupiahDec(line.debit) : '-'}
      </span>
    ),
  },
  {
    key: 'credit',
    header: 'Kredit',
    className: 'text-center',
    headerClassName: 'text-center',
    cell: (line) => (
      <span className="whitespace-nowrap font-mono text-sm tabular-nums text-foreground">
        {line.credit > 0 ? formatRupiahDec(line.credit) : '-'}
      </span>
    ),
  },
  {
    key: 'description',
    header: 'Keterangan',
    cell: (line) => <span className="text-sm text-foreground">{line.description || '-'}</span>,
  },
];

function MetaField({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <div className="text-xs font-medium text-muted-foreground">{label}</div>
      <div className="mt-1 break-words text-sm text-foreground">{children}</div>
    </div>
  );
}

function MetadataCard({
  data,
  search,
}: {
  data: SalesJournalDetail;
  search: string;
}) {
  return (
    <Card className="p-4 md:p-5">
      <div className="grid grid-cols-1 gap-4 md:grid-cols-3 md:gap-6">
        <div className="min-w-0 space-y-4">
          <MetaField label="Outlet">{data.branchName || '-'}</MetaField>
          <MetaField label="Tanggal Jurnal">{formatDateId(data.entryDate)}</MetaField>
          <MetaField label="Status">
            <StatusDot tone={getStatusTone(data.status)}>
              {getStatusLabel(data.status)}
            </StatusDot>
          </MetaField>
        </div>

        <div className="min-w-0 space-y-4">
          <MetaField label="Operator">{data.operatorName || '-'}</MetaField>
          <MetaField label="Keterangan">{data.description || '-'}</MetaField>
          <MetaField label="Tanggal Transaksi">{formatDateTimeId(data.createdAt)}</MetaField>
        </div>

        <div className="min-w-0 space-y-4">
          <MetaField label="Tanggal Diperbaharui">{formatDateTimeId(data.updatedAt)}</MetaField>
          <MetaField label="No Faktur Penjualan">
            {data.linkedInvoice ? (
              <Link
                to={`/reports/sales/invoices/${data.linkedInvoice.id}${search}`}
                className="font-medium text-primary underline-offset-4 hover:underline"
              >
                {`${data.linkedInvoice.invoiceNumber} = ${formatRupiahDec(
                  data.linkedInvoice.totalFaktur,
                )}`}
              </Link>
            ) : (
              '-'
            )}
          </MetaField>
        </div>
      </div>
    </Card>
  );
}

function TotalSummary({ data }: { data: SalesJournalDetail }) {
  return (
    <div className="mt-3 flex flex-wrap items-center justify-between gap-4 rounded-xl border border-border bg-card px-4 py-3">
      <div className="flex items-baseline gap-2">
        <span className="text-xs text-muted-foreground">Total Debit</span>
        <span className="font-mono text-sm font-semibold tabular-nums text-foreground">
          {formatRupiahDec(data.totalDebit)}
        </span>
      </div>
      <div className="flex items-baseline gap-2">
        <span className="text-xs text-muted-foreground">Total Kredit</span>
        <span className="font-mono text-sm font-semibold tabular-nums text-foreground">
          {formatRupiahDec(data.totalCredit)}
        </span>
      </div>
    </div>
  );
}

function MobileTotalSummary({ data }: { data: SalesJournalDetail }) {
  return (
    <Card className="mt-3 flex flex-col gap-2 p-4">
      <div className="flex items-center justify-between gap-2 text-sm">
        <span className="text-muted-foreground">Total Debit</span>
        <span className="font-mono font-semibold tabular-nums text-foreground">
          {formatRupiahDec(data.totalDebit)}
        </span>
      </div>
      <div className="flex items-center justify-between gap-2 text-sm">
        <span className="text-muted-foreground">Total Kredit</span>
        <span className="font-mono font-semibold tabular-nums text-foreground">
          {formatRupiahDec(data.totalCredit)}
        </span>
      </div>
    </Card>
  );
}

function JournalSkeleton() {
  return (
    <div className="space-y-4">
      <Card className="p-4 md:p-5">
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3 md:gap-6">
          {[0, 1, 2].map((column) => (
            <div key={column} className="space-y-4">
              {[0, 1, 2].map((field) => (
                <div key={field} className="space-y-2">
                  <Skeleton className="h-3 w-24" />
                  <Skeleton className="h-4 w-40 max-w-full" />
                </div>
              ))}
            </div>
          ))}
        </div>
      </Card>

      <div className="space-y-3">
        <Skeleton className="h-5 w-20" />

        <div className="hidden space-y-3 lg:block">
          <div className="space-y-3 rounded-xl border border-border bg-card p-4">
            {[0, 1, 2, 3].map((row) => (
              <Skeleton key={row} className="h-8 w-full" />
            ))}
          </div>
          <Skeleton className="h-12 w-full rounded-xl" />
        </div>

        <div className="space-y-3 lg:hidden">
          {[0, 1, 2].map((card) => (
            <Skeleton key={card} className="h-28 w-full rounded-xl" />
          ))}
          <Skeleton className="h-20 w-full rounded-xl" />
        </div>
      </div>
    </div>
  );
}

function JournalNotFound({ isError }: { isError: boolean }) {
  return (
    <Card className="flex flex-col items-center justify-center gap-2 p-10 text-center md:p-16">
      <FileText className="h-10 w-10 text-muted-foreground" />
      <p className="text-base font-semibold text-foreground">Data jurnal tidak ditemukan</p>
      <p className="max-w-md text-sm text-muted-foreground">
        {isError
          ? 'Terjadi kesalahan saat memuat data jurnal. Silakan kembali dan coba lagi.'
          : 'Data jurnal yang Anda cari tidak tersedia atau telah dihapus.'}
      </p>
    </Card>
  );
}

function JournalContent({
  data,
  search,
}: {
  data: SalesJournalDetail;
  search: string;
}) {
  return (
    <div className="space-y-4">
      <MetadataCard data={data} search={search} />

      <section className="space-y-3">
        <h2 className="text-base font-semibold text-foreground">Saldo</h2>

        <div className="hidden lg:block">
          <DataTable
            columns={JOURNAL_LINE_COLUMNS}
            data={data.lines}
            keyExtractor={(line) => line.no}
            emptyMessage="Belum ada baris jurnal"
            emptyIcon={<FileText className="h-10 w-10 text-muted-foreground" />}
          />
          <TotalSummary data={data} />
        </div>

        <div className="lg:hidden">
          <MobileRecordCards
            data={data.lines}
            keyExtractor={(line) => line.no}
            emptyMessage="Belum ada baris jurnal"
            emptyIcon={<FileText className="h-10 w-10 text-muted-foreground" />}
            renderCard={(line) => (
              <MobileRecordCard
                icon={<span className="font-mono text-xs tabular-nums">{line.no}</span>}
                title={formatAccountLabel(line)}
                meta={[
                  {
                    label: 'Debit',
                    value: (
                      <span className="font-mono tabular-nums">
                        {line.debit > 0 ? formatRupiahDec(line.debit) : '-'}
                      </span>
                    ),
                  },
                  {
                    label: 'Kredit',
                    value: (
                      <span className="font-mono tabular-nums">
                        {line.credit > 0 ? formatRupiahDec(line.credit) : '-'}
                      </span>
                    ),
                  },
                  { label: 'Keterangan', value: line.description || '-' },
                ]}
              />
            )}
          />
          <MobileTotalSummary data={data} />
        </div>
      </section>
    </div>
  );
}

export function DataJurnalPage() {
  const { id } = useParams<{ id: string }>();
  const location = useLocation();
  const navigate = useNavigate();

  const { data, isLoading, isError } = useQuery({
    queryKey: ['sales-report-journal', id],
    queryFn: () => salesReportsService.getJournal(id!),
    enabled: !!id,
  });

  const trail: Crumb[] = data?.linkedInvoice
    ? [
        { label: 'Beranda', href: '/' },
        { label: 'Report' },
        { label: 'Sales', href: `/reports/sales${location.search}` },
        {
          label: 'Rincian Transaksi',
          href: `/reports/sales/invoices/${data.linkedInvoice.id}/transactions${location.search}`,
        },
        { label: data.entryNumber },
      ]
    : [
        { label: 'Beranda', href: '/' },
        { label: 'Report' },
        { label: 'Sales', href: `/reports/sales${location.search}` },
        { label: data?.entryNumber || 'Data Jurnal' },
      ];

  const handleBack = () => {
    if (data?.linkedInvoice) {
      navigate(
        `/reports/sales/invoices/${data.linkedInvoice.id}/transactions${location.search}`,
      );
      return;
    }
    navigate(-1);
  };

  return (
    <div className="w-full space-y-4">
      <BreadcrumbHeader
        title={`Data Jurnal - ${data?.entryNumber ?? ''}`.trim()}
        trail={trail}
      >
        <Button type="button" variant="outline" size="sm" onClick={handleBack}>
          <ArrowLeft className="h-4 w-4" />
          Kembali
        </Button>
      </BreadcrumbHeader>

      {isLoading ? (
        <JournalSkeleton />
      ) : isError || !data ? (
        <JournalNotFound isError={isError} />
      ) : (
        <JournalContent data={data} search={location.search} />
      )}
    </div>
  );
}

export default DataJurnalPage;
