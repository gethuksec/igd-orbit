import { useMemo } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Banknote, Calendar, Store, TrendingUp, Users, Wrench } from 'lucide-react';
import {
  BreadcrumbHeader,
  DataTable,
  ExportButton,
  StatCard,
  datedFilename,
} from '@/components/shared';
import type { Column } from '@/components/shared';
import { Card } from '@/components/ui/card';
import { FormSelect } from '@/components/ui/form-select';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { branchesService } from '@/services/branches.service';
import {
  serviceReportsService,
  type TechnicianMonitoringRow,
} from '@/services/service-reports.service';
import {
  STATUS_BUCKETS,
  buildStatusNotesLink,
  buildTechnicianNotesLink,
  countStatus,
  formatNumber,
  formatRupiah,
  getDefaultDateRange,
  resolveDateParam,
} from './service-report-utils';

type TableRow = TechnicianMonitoringRow & { rowNumber: number };

const EMPTY_MESSAGE = 'Tidak ada data pencapaian teknisi pada periode ini';

export function MonitoringTeknisiPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const defaultRange = useMemo(() => getDefaultDateRange(), []);

  const branchId = searchParams.get('branchId') ?? '';
  const from = resolveDateParam(searchParams.get('from'), defaultRange.from);
  const to = resolveDateParam(searchParams.get('to'), defaultRange.to);

  const updateFilter = (key: 'branchId' | 'from' | 'to', value: string) => {
    const next = new URLSearchParams(searchParams);
    const clean = value.trim();
    if (clean) {
      next.set(key, clean);
    } else {
      next.delete(key);
    }
    setSearchParams(next, { replace: true });
  };

  const { data: branches = [] } = useQuery({
    queryKey: ['branches-active', { salesOnly: true }],
    queryFn: () => branchesService.getActive({ salesOnly: true }),
  });

  const { data, isLoading, error } = useQuery({
    queryKey: ['service-reports', 'technicians', branchId, from, to],
    queryFn: () =>
      serviceReportsService.getTechnicianMonitoring({
        branchId: branchId || undefined,
        from,
        to,
      }),
  });

  const summary = data?.summary;
  const rows = useMemo(() => data?.rows ?? [], [data]);
  const tableRows = useMemo<TableRow[]>(
    () => rows.map((row, index) => ({ ...row, rowNumber: index + 1 })),
    [rows],
  );

  const filterLinkParams = { branchId, from, to };

  const statusColumns: Column<TableRow>[] = STATUS_BUCKETS.map<Column<TableRow>>(({ bucket, label }) => ({
    key: bucket,
    header: label,
    headerClassName: 'text-center',
    className: 'text-center',
    cell: (row) => (
      <Link
        to={buildTechnicianNotesLink({
          ...filterLinkParams,
          technicianId: row.technicianId,
          bucket,
        })}
        className="inline-flex min-w-[28px] items-center justify-center rounded px-1.5 py-0.5 font-mono text-sm font-medium tabular-nums text-primary transition-colors hover:bg-primary/10 hover:underline"
      >
        {countStatus(row.counts, bucket)}
      </Link>
    ),
  }));

  const columns: Column<TableRow>[] = [
    {
      key: 'no',
      header: 'No',
      stickyLeft: true,
      frozenWidth: 56,
      headerClassName: 'w-14 min-w-[56px] text-center',
      className: 'w-14 min-w-[56px] text-center',
      cell: (row) => (
        <span className="font-mono text-sm tabular-nums text-muted-foreground">
          {row.rowNumber}
        </span>
      ),
    },
    {
      key: 'technicianName',
      header: 'Nama Teknisi',
      stickyLeft: true,
      frozenWidth: 180,
      headerClassName: 'w-[180px] min-w-[180px]',
      className: 'w-[180px] min-w-[180px]',
      cell: (row) => (
        <span
          className="block truncate text-sm font-medium text-foreground"
          title={row.technicianName}
        >
          {row.technicianName}
        </span>
      ),
    },
    ...statusColumns,
    {
      key: 'omset',
      header: 'Omset',
      headerClassName: 'text-center',
      className: 'text-center',
      cell: (row) => (
        <span className="whitespace-nowrap font-mono text-sm tabular-nums text-foreground">
          {formatNumber(row.omset)}
        </span>
      ),
    },
    {
      key: 'spp',
      header: 'SPP',
      headerClassName: 'text-center',
      className: 'text-center',
      cell: (row) => (
        <span className="whitespace-nowrap font-mono text-sm tabular-nums text-muted-foreground">
          {formatNumber(row.spp)}
        </span>
      ),
    },
    {
      key: 'laba',
      header: 'Laba',
      headerClassName: 'text-center',
      className: 'text-center',
      cell: (row) => (
        <span className="whitespace-nowrap font-mono text-sm font-medium tabular-nums text-green-600 dark:text-green-500">
          {formatNumber(row.laba)}
        </span>
      ),
    },
  ];

  return (
    <div className="w-full space-y-3">
      <BreadcrumbHeader
        title="Monitoring Teknisi"
        trail={[
          { label: 'Beranda', href: '/admin' },
          { label: 'Report' },
          { label: 'Service' },
        ]}
      >
        <ExportButton
          label="Unduh Laporan"
          filename={() => datedFilename('monitoring-teknisi')}
          onExport={() =>
            serviceReportsService.exportTechnicianMonitoring({
              branchId: branchId || undefined,
              from,
              to,
            })
          }
        />
      </BreadcrumbHeader>

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-900 dark:bg-red-950 dark:text-red-300">
          Gagal memuat data monitoring teknisi. Silakan coba lagi.
        </div>
      )}

      {/* 3 KPI StatCards */}
      <section className="grid grid-cols-1 gap-3 md:grid-cols-3">
        <StatCard
          icon={<Banknote className="h-5 w-5" />}
          label="Total Omset"
          value={isLoading ? '...' : formatRupiah(summary?.totalOmset)}
          subtitle="Akumulasi pendapatan service"
        />
        <StatCard
          icon={<Wrench className="h-5 w-5" />}
          label="Total SPP"
          value={isLoading ? '...' : formatRupiah(summary?.totalSpp)}
          subtitle="Total biaya sparepart"
        />
        <div className="[&_h3]:text-green-600 dark:[&_h3]:text-green-500">
          <StatCard
            icon={<TrendingUp className="h-5 w-5" />}
            label="Total Laba"
            value={isLoading ? '...' : formatRupiah(summary?.totalLaba)}
            subtitle="Selisih omset dikurangi SPP"
          />
        </div>
      </section>

      {/* Full-Width Status Totals Bar */}
      <Card className="overflow-hidden">
        <div className="grid grid-cols-2 divide-y divide-border py-1.5 sm:grid-cols-4 sm:divide-y-0 lg:grid-cols-7 lg:divide-x">
          {STATUS_BUCKETS.map(({ bucket, label }) => (
            <Link
              key={bucket}
              to={buildStatusNotesLink({ ...filterLinkParams, bucket })}
              className="flex items-center justify-between gap-2 px-3 py-2 transition-colors hover:bg-muted/60 sm:justify-center"
            >
              <span className="whitespace-nowrap text-xs text-muted-foreground">{label}</span>
              <span className="font-mono text-sm font-semibold tabular-nums text-primary">
                {countStatus(summary?.statusCounts, bucket)}
              </span>
            </Link>
          ))}
        </div>
      </Card>

      {/* Filter Bar */}
      <section className="flex flex-col gap-2.5 md:flex-row md:flex-wrap md:items-center md:gap-3">
        <div className="relative min-w-0 flex-1 md:min-w-[240px]">
          <Store
            aria-hidden="true"
            className="pointer-events-none absolute left-3 top-1/2 z-10 h-4 w-4 -translate-y-1/2 text-muted-foreground"
          />
          <FormSelect
            aria-label="Pilih Outlet"
            placeholder="Semua Outlet"
            value={branchId}
            onValueChange={(value) => updateFilter('branchId', value)}
            className="pl-9"
          >
            {branches.map((branch) => (
              <option key={branch.id} value={branch.id}>
                {branch.name}
              </option>
            ))}
          </FormSelect>
        </div>

        <div className="relative flex min-w-0 items-center gap-2 md:min-w-[300px]">
          <Calendar
            aria-hidden="true"
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
          />
          <Input
            type="date"
            aria-label="Tanggal Mulai"
            value={from}
            onChange={(e) => updateFilter('from', e.target.value)}
            className="min-w-0 flex-1 pl-9 font-mono"
          />
          <span className="shrink-0 text-sm text-muted-foreground">s/d</span>
          <Input
            type="date"
            aria-label="Tanggal Selesai"
            value={to}
            onChange={(e) => updateFilter('to', e.target.value)}
            className="min-w-0 flex-1 font-mono"
          />
        </div>
      </section>

      {/* Desktop DataTable */}
      <div className="hidden md:block">
        <DataTable
          columns={columns}
          data={tableRows}
          keyExtractor={(row) => row.technicianId}
          isLoading={isLoading}
          emptyMessage={EMPTY_MESSAGE}
          emptyIcon={<Users className="h-12 w-12" />}
          scrollHeightClass="max-h-[68vh]"
        />
      </div>

      {/* Mobile Cards */}
      <div className="space-y-3 md:hidden">
        {isLoading ? (
          Array.from({ length: 3 }).map((_, index) => (
            <Card key={index} className="flex flex-col gap-3 p-4">
              <div className="flex items-center justify-between gap-2 border-b border-border pb-2.5">
                <Skeleton className="h-5 w-28" />
                <Skeleton className="h-4 w-32" />
              </div>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                {Array.from({ length: 6 }).map((__, chipIndex) => (
                  <Skeleton key={chipIndex} className="h-14 rounded-lg" />
                ))}
              </div>
              <div className="flex items-center justify-between gap-2 border-t border-border pt-2">
                <Skeleton className="h-3 w-28" />
                <Skeleton className="h-3 w-24" />
              </div>
            </Card>
          ))
        ) : rows.length === 0 ? (
          <div className="flex flex-col items-center justify-center rounded-xl border border-border bg-card py-12 text-center">
            <Users className="mb-3 h-10 w-10 text-muted-foreground" />
            <p className="text-sm font-medium text-muted-foreground">{EMPTY_MESSAGE}</p>
          </div>
        ) : (
          rows.map((row) => (
            <Card key={row.technicianId} className="flex flex-col gap-3 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-2.5">
                <h2 className="text-base font-semibold leading-tight text-foreground">
                  {row.technicianName}
                </h2>
                <span className="font-mono text-sm font-semibold tabular-nums text-green-600 dark:text-green-500">
                  Laba {formatRupiah(row.laba)}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                {STATUS_BUCKETS.map(({ bucket, label }) => (
                  <Link
                    key={bucket}
                    to={buildTechnicianNotesLink({
                      ...filterLinkParams,
                      technicianId: row.technicianId,
                      bucket,
                    })}
                    className="flex flex-col gap-0.5 rounded-lg border border-border bg-background px-2.5 py-2 transition-colors hover:border-primary/50 hover:bg-primary/5"
                  >
                    <span className="text-xs leading-tight text-muted-foreground">{label}</span>
                    <span className="font-mono text-sm font-semibold tabular-nums text-primary">
                      {countStatus(row.counts, bucket)}
                    </span>
                  </Link>
                ))}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-2 font-mono text-xs tabular-nums text-muted-foreground">
                <span>
                  Omset:{' '}
                  <strong className="font-semibold text-foreground">
                    {formatRupiah(row.omset)}
                  </strong>
                </span>
                <span>
                  SPP:{' '}
                  <strong className="font-semibold text-muted-foreground">
                    {formatRupiah(row.spp)}
                  </strong>
                </span>
              </div>
            </Card>
          ))
        )}
      </div>
    </div>
  );
}

export default MonitoringTeknisiPage;
