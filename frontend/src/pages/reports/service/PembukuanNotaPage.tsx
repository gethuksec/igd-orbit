import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, FileText, Search, SlidersHorizontal } from 'lucide-react';
import {
  serviceReportNotesService,
  type ServiceReportNoteRow,
  type ServiceReportStatusBucket,
} from '@/services/service-report-notes.service';
import { branchesService } from '@/services/branches.service';
import { RowsPerPageSelect } from '@/components/shared';
import { DataTable, type Column } from '@/components/shared/DataTable';
import { StatusDot, type StatusTone } from '@/components/shared/StatusDot';
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from '@/components/ui/breadcrumb';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { FormSelect } from '@/components/ui/form-select';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Skeleton } from '@/components/ui/skeleton';

const STATUS_BUCKETS: ServiceReportStatusBucket[] = [
  'ON PROSES',
  'CANCEL',
  'READY',
  'KOMPLAIN',
  'SELESAI DIAMBIL',
  'KOMPLAIN DIAMBIL',
  'CANCEL DIAMBIL',
];

const STATUS_TONE: Record<ServiceReportStatusBucket, StatusTone> = {
  'ON PROSES': 'warn',
  READY: 'info',
  'SELESAI DIAMBIL': 'ok',
  KOMPLAIN: 'bad',
  CANCEL: 'bad',
  'CANCEL DIAMBIL': 'bad',
  'KOMPLAIN DIAMBIL': 'off',
};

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

type NoteRow = ServiceReportNoteRow & { rowNo: number };

const WIB_OFFSET_MS = 7 * 60 * 60 * 1000;

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

function formatDateOnly(value?: string | null): string {
  if (!value) return '—';
  const dateOnly = /^(\d{4})-(\d{2})-(\d{2})/.exec(value);
  if (dateOnly) return `${dateOnly[3]}-${dateOnly[2]}-${dateOnly[1]}`;
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return value;
  const wib = new Date(parsed.getTime() + WIB_OFFSET_MS);
  return `${pad2(wib.getUTCDate())}-${pad2(wib.getUTCMonth() + 1)}-${wib.getUTCFullYear()}`;
}

function formatWibDateTime(value?: string | null): string {
  if (!value) return '—';
  const trimmed = value.trim();
  const hasTimezone = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(trimmed);
  if (!hasTimezone) {
    const local = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})/.exec(trimmed);
    if (local) return `${local[3]}-${local[2]}-${local[1]} ${local[4]}:${local[5]}`;
  }
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return value;
  const wib = new Date(parsed.getTime() + WIB_OFFSET_MS);
  return `${pad2(wib.getUTCDate())}-${pad2(wib.getUTCMonth() + 1)}-${wib.getUTCFullYear()} ${pad2(
    wib.getUTCHours(),
  )}:${pad2(wib.getUTCMinutes())}`;
}

function getStatusBucket(row: ServiceReportNoteRow): ServiceReportStatusBucket {
  return row.statusBucket in STATUS_TONE ? row.statusBucket : 'KOMPLAIN DIAMBIL';
}

function MobileCardSkeleton() {
  return (
    <div className="flex flex-col gap-2.5 rounded-xl border border-border bg-card p-4 shadow-sm">
      <div className="flex items-center justify-between gap-2">
        <Skeleton className="h-4 w-32" />
        <Skeleton className="h-5 w-24 rounded-full" />
      </div>
      <div className="space-y-1.5">
        <Skeleton className="h-4 w-1/2" />
        <Skeleton className="h-3 w-3/4" />
      </div>
      <div className="flex items-center justify-between gap-2 border-t border-border pt-2">
        <Skeleton className="h-3 w-40" />
        <Skeleton className="h-3 w-28" />
      </div>
    </div>
  );
}

export default function PembukuanNotaPage() {
  const [searchParams, setSearchParams] = useSearchParams();

  const branchId = searchParams.get('branchId') || '';
  const from = searchParams.get('from') || '';
  const to = searchParams.get('to') || '';
  const technicianId = searchParams.get('technicianId') || '';
  const statusBucket = searchParams.get('statusBucket') || '';
  const search = searchParams.get('search') || '';
  const rawPage = Number(searchParams.get('page'));
  const page = Number.isFinite(rawPage) && rawPage > 0 ? Math.floor(rawPage) : 1;
  const rawLimit = Number(searchParams.get('limit'));
  const limit = PAGE_LIMIT_OPTIONS.includes(rawLimit) ? rawLimit : 20;

  const [searchInput, setSearchInput] = useState(search);
  const [filterOpen, setFilterOpen] = useState(false);

  useEffect(() => {
    setSearchInput(search);
  }, [search]);

  const updateParams = (
    patch: Record<string, string | number | undefined | null>,
    options?: { resetPage?: boolean },
  ) => {
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        Object.entries(patch).forEach(([key, value]) => {
          if (value === undefined || value === null || value === '') {
            next.delete(key);
          } else {
            next.set(key, String(value));
          }
        });
        if (options?.resetPage !== false && !('page' in patch)) {
          next.set('page', '1');
        }
        return next;
      },
      { replace: true },
    );
  };

  useEffect(() => {
    const timer = setTimeout(() => {
      if (searchInput !== search) {
        updateParams({ search: searchInput });
      }
    }, 300);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchInput, search]);

  const { data, isLoading } = useQuery({
    queryKey: [
      'service-report-notes',
      branchId,
      from,
      to,
      technicianId,
      statusBucket,
      search,
      page,
      limit,
    ],
    queryFn: () =>
      serviceReportNotesService.getNotes({
        branchId: branchId || undefined,
        from: from || undefined,
        to: to || undefined,
        technicianId: technicianId || undefined,
        statusBucket: statusBucket || undefined,
        search: search || undefined,
        page,
        limit,
      }),
  });

  const { data: branches = [] } = useQuery({
    queryKey: ['active-branches'],
    queryFn: () => branchesService.getActive({ salesOnly: true }),
    staleTime: 5 * 60 * 1000,
  });

  const rows = useMemo<NoteRow[]>(
    () =>
      (data?.data ?? []).map((row, index) => ({
        ...row,
        rowNo: (page - 1) * limit + index + 1,
      })),
    [data, page, limit],
  );

  const meta = data?.meta ?? { page, limit, total: 0, totalPages: 1 };
  const totalPages = Math.max(1, meta.totalPages || 1);
  const periodFrom = data?.period?.from || from;
  const periodTo = data?.period?.to || to;
  const technicianLabel =
    data?.filterMeta?.technicianName ||
    (technicianId === 'unassigned' ? 'Belum Ditugaskan' : 'Semua Teknisi');

  const backParams = new URLSearchParams();
  if (branchId) backParams.set('branchId', branchId);
  if (from) backParams.set('from', from);
  if (to) backParams.set('to', to);
  const backQuery = backParams.toString();
  const backHref = `/reports/service${backQuery ? `?${backQuery}` : ''}`;

  const currentQuery = searchParams.toString();
  const detailHref = (id: string) =>
    `/reports/service/notes/${id}${currentQuery ? `?${currentQuery}` : ''}`;

  const activeFilterCount =
    (statusBucket ? 1 : 0) + (branchId ? 1 : 0) + (from || to ? 1 : 0);

  const resetFilters = () => {
    updateParams({
      statusBucket: undefined,
      branchId: undefined,
      from: undefined,
      to: undefined,
    });
    setFilterOpen(false);
  };

  const columns: Column<NoteRow>[] = [
    {
      key: 'no',
      header: 'No',
      stickyLeft: true,
      frozenWidth: 56,
      headerClassName: 'text-center',
      className: 'text-center',
      cell: (row) => (
        <span className="font-mono text-sm tabular-nums text-muted-foreground">
          {row.rowNo}
        </span>
      ),
    },
    {
      key: 'serviceNumber',
      header: 'Nomor Nota',
      stickyLeft: true,
      frozenWidth: 165,
      headerClassName: 'text-center',
      className: 'text-center',
      cell: (row) => (
        <Link
          to={detailHref(row.id)}
          className="font-mono text-sm font-medium tabular-nums text-primary hover:underline whitespace-nowrap"
        >
          {row.serviceNumber}
        </Link>
      ),
    },
    {
      key: 'status',
      header: 'Status Nota',
      headerClassName: 'text-center',
      className: 'text-center',
      cell: (row) => {
        const bucket = getStatusBucket(row);
        return (
          <span className="whitespace-nowrap">
            <StatusDot tone={STATUS_TONE[bucket]}>{row.status || row.statusBucket}</StatusDot>
          </span>
        );
      },
    },
    {
      key: 'customerName',
      header: 'Nama Customer',
      cell: (row) => (
        <span className="whitespace-nowrap text-sm font-medium text-foreground">
          {row.customerName}
        </span>
      ),
    },
    {
      key: 'receivedDate',
      header: 'Tanggal In',
      headerClassName: 'text-center',
      className: 'text-center',
      cell: (row) => (
        <span className="whitespace-nowrap font-mono text-xs tabular-nums text-muted-foreground">
          {formatWibDateTime(row.receivedDate)}
        </span>
      ),
    },
    {
      key: 'outDate',
      header: 'Tanggal Out',
      headerClassName: 'text-center',
      className: 'text-center',
      cell: (row) => (
        <span className="whitespace-nowrap font-mono text-xs tabular-nums text-muted-foreground">
          {row.outDate ? formatWibDateTime(row.outDate) : '—'}
        </span>
      ),
    },
    {
      key: 'csName',
      header: 'CS',
      cell: (row) => (
        <span className="whitespace-nowrap text-sm text-muted-foreground">{row.csName}</span>
      ),
    },
    {
      key: 'lastUserUpdate',
      header: 'Last User Update',
      cell: (row) => (
        <span className="whitespace-nowrap text-sm text-muted-foreground">
          {row.lastUserUpdate}
        </span>
      ),
    },
    {
      key: 'deviceUnit',
      header: 'Merk Type HP',
      headerClassName: 'text-center',
      className: 'text-center',
      cell: (row) => (
        <span className="whitespace-nowrap text-sm text-foreground">{row.deviceUnit}</span>
      ),
    },
    {
      key: 'imeiSerial',
      header: 'IMEI SN',
      headerClassName: 'text-center',
      className: 'text-center',
      cell: (row) => (
        <span className="whitespace-nowrap font-mono text-xs text-muted-foreground">
          {row.imeiSerial}
        </span>
      ),
    },
    {
      key: 'customerPhone',
      header: 'No HP Customer',
      headerClassName: 'text-center',
      className: 'text-center',
      cell: (row) => (
        <span className="whitespace-nowrap font-mono text-sm tabular-nums text-foreground">
          {row.customerPhone}
        </span>
      ),
    },
    {
      key: 'complaint',
      header: 'Vonis',
      cell: (row) => (
        <span className="whitespace-nowrap text-sm text-foreground">{row.complaint}</span>
      ),
    },
  ];

  return (
    <div className="flex w-full flex-col gap-3">
      {/* Desktop contextual header */}
      <section className="hidden flex-col gap-2 py-2 md:flex">
        <Breadcrumb>
          <BreadcrumbList>
            <BreadcrumbItem>
              <BreadcrumbLink asChild>
                <Link to={backHref}>Monitoring Teknisi</Link>
              </BreadcrumbLink>
            </BreadcrumbItem>
            <BreadcrumbSeparator />
            <BreadcrumbItem>
              <BreadcrumbPage className="font-medium">Pembukuan Nota Service</BreadcrumbPage>
            </BreadcrumbItem>
          </BreadcrumbList>
        </Breadcrumb>
        <div className="flex items-center gap-3">
          <Button
            asChild
            variant="outline"
            size="icon"
            className="h-9 w-9 shrink-0"
            aria-label="Kembali ke Monitoring Teknisi"
          >
            <Link to={backHref}>
              <ArrowLeft className="h-4 w-4" />
            </Link>
          </Button>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-2xl font-medium tracking-tight text-foreground">
                Pembukuan Nota Service ({technicianLabel})
              </h1>
              {statusBucket && (
                <Badge
                  variant="outline"
                  className="border-primary/30 bg-primary/5 text-primary"
                >
                  {statusBucket}
                </Badge>
              )}
            </div>
            <p className="mt-0.5 font-mono text-xs tabular-nums text-muted-foreground">
              Periode: {formatDateOnly(periodFrom)} s/d {formatDateOnly(periodTo)}
            </p>
          </div>
        </div>
      </section>

      {/* Mobile contextual header card */}
      <Card className="flex items-center gap-3 p-4 md:hidden">
        <Button
          asChild
          variant="ghost"
          size="icon"
          className="h-8 w-8 shrink-0"
          aria-label="Kembali ke Monitoring Teknisi"
        >
          <Link to={backHref}>
            <ArrowLeft className="h-4 w-4" />
          </Link>
        </Button>
        <div className="min-w-0">
          <h1 className="truncate text-lg font-semibold text-foreground">Pembukuan Nota Service</h1>
          <p className="truncate text-xs text-primary">
            {technicianLabel} · {statusBucket || 'Semua Status'}
          </p>
        </div>
      </Card>

      {/* FilterToolbar */}
      <section className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-[200px] flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            type="search"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="Cari nomor nota, customer, unit..."
            className="pl-9"
            data-caps="off"
            aria-label="Cari nomor nota, customer, unit"
          />
        </div>
        <Popover open={filterOpen} onOpenChange={setFilterOpen}>
          <PopoverTrigger asChild>
            <Button type="button" variant="outline" className="gap-2">
              <SlidersHorizontal className="h-4 w-4 text-muted-foreground" />
              Filter
              {activeFilterCount > 0 && (
                <Badge className="h-5 min-w-5 px-1.5 text-[11px]">{activeFilterCount}</Badge>
              )}
            </Button>
          </PopoverTrigger>
          <PopoverContent align="end" className="w-[320px] space-y-3">
            <div>
              <Label htmlFor="notes-status-bucket" className="mb-1.5 block text-xs font-medium">
                Status Bucket
              </Label>
              <FormSelect
                id="notes-status-bucket"
                selectSize="sm"
                value={statusBucket}
                placeholder="Semua"
                onChange={(e) => updateParams({ statusBucket: e.target.value })}
              >
                {STATUS_BUCKETS.map((bucket) => (
                  <option key={bucket} value={bucket}>
                    {bucket}
                  </option>
                ))}
              </FormSelect>
            </div>
            <div>
              <Label htmlFor="notes-outlet" className="mb-1.5 block text-xs font-medium">
                Outlet
              </Label>
              <FormSelect
                id="notes-outlet"
                selectSize="sm"
                value={branchId}
                placeholder="Semua Outlet"
                onChange={(e) => updateParams({ branchId: e.target.value })}
              >
                {branches.map((branch) => (
                  <option key={branch.id} value={branch.id}>
                    {branch.name}
                  </option>
                ))}
              </FormSelect>
            </div>
            <div>
              <Label className="mb-1.5 block text-xs font-medium">Rentang Tanggal</Label>
              <div className="flex items-center gap-2">
                <Input
                  type="date"
                  value={from}
                  onChange={(e) => updateParams({ from: e.target.value })}
                  className="h-8 text-xs"
                  aria-label="From"
                />
                <span className="text-muted-foreground">–</span>
                <Input
                  type="date"
                  value={to}
                  onChange={(e) => updateParams({ to: e.target.value })}
                  className="h-8 text-xs"
                  aria-label="To"
                />
              </div>
            </div>
            <Button type="button" variant="outline" onClick={resetFilters} className="w-full">
              Reset
            </Button>
          </PopoverContent>
        </Popover>
      </section>

      {/* Desktop DataTable */}
      <div className="hidden md:block">
        <DataTable
          actionsPosition="left"
          columns={columns}
          data={rows}
          keyExtractor={(row) => row.id}
          isLoading={isLoading}
          emptyMessage="Tidak ada nota service ditemukan"
          emptyIcon={<FileText className="h-16 w-16 text-muted-foreground" />}
          scrollHeightClass="max-h-[68vh]"
        />
      </div>

      {/* Mobile cards */}
      <section className="flex flex-col gap-3 md:hidden">
        {isLoading ? (
          <div className="flex flex-col gap-3" aria-label="Memuat nota service">
            {[0, 1, 2].map((i) => (
              <MobileCardSkeleton key={i} />
            ))}
          </div>
        ) : rows.length === 0 ? (
          <div className="flex flex-col items-center gap-2 rounded-xl border border-border bg-card px-4 py-10 text-center">
            <FileText className="h-10 w-10 text-muted-foreground" />
            <p className="text-sm font-medium text-muted-foreground">
              Tidak ada nota service ditemukan
            </p>
          </div>
        ) : (
          rows.map((row) => {
            const bucket = getStatusBucket(row);
            return (
              <article
                key={row.id}
                className="flex min-w-0 flex-col gap-2.5 rounded-xl border border-border bg-card p-4 shadow-sm"
              >
                <div className="flex items-center justify-between gap-2">
                  <Link
                    to={detailHref(row.id)}
                    className="truncate font-mono text-sm font-semibold tabular-nums text-primary hover:underline"
                  >
                    {row.serviceNumber}
                  </Link>
                  <span className="shrink-0">
                    <StatusDot tone={STATUS_TONE[bucket]}>{row.status || row.statusBucket}</StatusDot>
                  </span>
                </div>
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-foreground">
                    {row.customerName}
                  </p>
                  <p className="truncate text-xs text-muted-foreground">
                    {row.deviceUnit} · {row.imeiSerial} · {row.complaint}
                  </p>
                </div>
                <div className="flex items-center justify-between gap-2 border-t border-border pt-2 font-mono text-xs tabular-nums text-muted-foreground">
                  <span className="truncate">
                    CS: {row.csName} · {row.customerPhone}
                  </span>
                  <span className="shrink-0">{formatWibDateTime(row.receivedDate)}</span>
                </div>
              </article>
            );
          })
        )}
      </section>

      {!isLoading && rows.length > 0 && (
        <div className="flex flex-col gap-3 rounded-xl border border-border bg-card px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <RowsPerPageSelect
            value={limit}
            options={PAGE_LIMIT_OPTIONS}
            onChange={(value) => updateParams({ limit: value })}
          />
          <div className="text-center text-sm text-muted-foreground sm:text-left">
            Menampilkan {rows.length} dari{' '}
            <span className="font-medium tabular-nums text-foreground">{meta.total}</span> nota
            <span className="ml-2">
              (Halaman {page} dari {totalPages})
            </span>
          </div>
          <div className="flex items-center justify-between gap-1 sm:justify-end">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => updateParams({ page: page - 1 })}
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
                    onClick={() => updateParams({ page: n })}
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
              onClick={() => updateParams({ page: page + 1 })}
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
