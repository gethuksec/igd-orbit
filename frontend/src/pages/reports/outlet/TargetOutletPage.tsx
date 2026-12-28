import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertCircle,
  ChevronDown,
  FileSpreadsheet,
  Pencil,
  RefreshCw,
  SlidersHorizontal,
} from 'lucide-react';
import { BreadcrumbHeader, ExportButton } from '@/components/shared';
import {
  BranchFilterSelect,
  useBranchFilter,
} from '@/components/branch/BranchFilter';
import { usePermissions } from '@/hooks/usePermissions';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { FormSelect } from '@/components/ui/form-select';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  outletTargetsService,
  type MetricDataset,
  type OutletTargetReportResponse,
} from '@/services/outlet-targets.service';
import { INDONESIAN_MONTHS } from '@/utils/format';
import { MonthlySummaryCards } from './MonthlySummaryCards';
import { MonthlyMetricTable } from './MonthlyMetricTable';
import { ShiftTeknisiTab } from './ShiftTeknisiTab';
import { ExpectedTab } from './ExpectedTab';
import OutletTargetEditDialog from './OutletTargetEditDialog';
import OutletTargetImportDialog from './OutletTargetImportDialog';

const TAB_VALUES = ['omzet', 'transaksi', 'customer', 'shift', 'expected'] as const;
type TabKey = (typeof TAB_VALUES)[number];
type StreamKey = 'service' | 'sparepart';
type MetricKey = 'omzet' | 'transaksi' | 'customer';

const TAB_ITEMS: Array<{ value: TabKey; label: string }> = [
  { value: 'omzet', label: 'Omzet' },
  { value: 'transaksi', label: 'Transaksi' },
  { value: 'customer', label: 'Customer' },
  { value: 'shift', label: 'Shift & Teknisi' },
  { value: 'expected', label: 'Expected' },
];

const STREAM_ITEMS: Array<{ value: StreamKey; label: string }> = [
  { value: 'service', label: 'Service (SRV)' },
  { value: 'sparepart', label: 'Sparepart (SLS)' },
];

function parseTab(value: string | null): TabKey {
  return TAB_VALUES.includes(value as TabKey) ? (value as TabKey) : 'omzet';
}

function parseStream(value: string | null): StreamKey {
  return value === 'sparepart' ? 'sparepart' : 'service';
}

function parseYear(value: string | null, fallback: number): number {
  if (!value) return fallback;
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed >= 2000 && parsed <= 2100 ? parsed : fallback;
}

function parseShiftMonth(value: string | null, fallback: number): number {
  if (!value) return fallback;
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed >= 1 && parsed <= 12 ? parsed : fallback;
}

function toSlug(value: string): string {
  const slug = value
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return slug || 'semua-cabang';
}

function streamLabelFor(stream: StreamKey): string {
  return stream === 'sparepart' ? 'Sparepart (SLS)' : 'Service (SRV)';
}

function getDataset(
  report: OutletTargetReportResponse | undefined,
  stream: StreamKey,
  metric: MetricKey,
): MetricDataset | undefined {
  if (!report) return undefined;
  const bucket = stream === 'service' ? report.service : report.sparepart;
  return bucket[metric];
}

function LoadingSkeleton() {
  return (
    <div className="flex flex-col gap-3">
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
        {[0, 1, 2].map((index) => (
          <Card key={index} className="p-4">
            <div className="flex items-center justify-between gap-2 border-b border-border pb-2.5">
              <Skeleton className="h-4 w-28" />
              <Skeleton className="h-5 w-24 rounded-full" />
            </div>
            <div className="mt-3 grid grid-cols-2 gap-3">
              {[0, 1, 2, 3].map((cell) => (
                <div key={cell} className="space-y-1.5">
                  <Skeleton className="h-3 w-20" />
                  <Skeleton className="h-4 w-24" />
                </div>
              ))}
            </div>
          </Card>
        ))}
      </div>
      <Card className="overflow-hidden">
        <div className="border-b border-border px-4 py-3">
          <Skeleton className="h-4 w-48" />
        </div>
        <div className="space-y-2.5 p-4">
          {[0, 1, 2, 3, 4, 5].map((row) => (
            <Skeleton key={row} className="h-8 w-full" />
          ))}
        </div>
      </Card>
    </div>
  );
}

function DatasetEmpty({ label }: { label: string }) {
  return (
    <Card className="border-dashed">
      <CardContent className="flex flex-col items-center justify-center gap-1 py-10 text-center">
        <p className="text-sm font-medium text-foreground">Data {label} belum tersedia</p>
        <p className="text-xs text-muted-foreground">
          Pastikan target dan realisasi untuk periode ini sudah terisi.
        </p>
      </CardContent>
    </Card>
  );
}

function StreamTabs({
  value,
  onChange,
}: {
  value: StreamKey;
  onChange: (value: StreamKey) => void;
}) {
  return (
    <Tabs value={value} onValueChange={(next) => onChange(next as StreamKey)}>
      <TabsList className="h-9 w-fit">
        {STREAM_ITEMS.map((item) => (
          <TabsTrigger key={item.value} value={item.value} className="text-xs sm:text-sm">
            {item.label}
          </TabsTrigger>
        ))}
      </TabsList>
    </Tabs>
  );
}

export function TargetOutletPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const queryClient = useQueryClient();
  const { hasPermission, hasRole } = usePermissions();

  const [editOpen, setEditOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);

  const currentYear = new Date().getFullYear();
  const currentMonth = new Date().getMonth() + 1;

  const tab = parseTab(searchParams.get('tab'));
  const stream = parseStream(searchParams.get('stream'));
  const urlBranchId = searchParams.get('branchId') ?? '';
  const year = parseYear(searchParams.get('year'), currentYear);
  const defaultShiftMonth = year === currentYear ? currentMonth : 12;
  const shiftMonth = parseShiftMonth(searchParams.get('shiftMonth'), defaultShiftMonth);

  const {
    branchId: filterBranchId,
    setBranchId: setFilterBranchId,
    branches,
    isLocked,
  } = useBranchFilter({ scope: 'sales', defaultAll: true });

  const effectiveBranchId = isLocked
    ? branches[0]?.id ?? filterBranchId
    : urlBranchId || filterBranchId;

  const isGlobalUser = hasRole('SUPERADMIN') || hasRole('OWNER');
  const canManage = hasPermission('report.outlet.manage');

  const updateQuery = useCallback(
    (updates: Record<string, string | number | null | undefined>) => {
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          Object.entries(updates).forEach(([key, value]) => {
            if (value === null || value === undefined || value === '') {
              next.delete(key);
            } else {
              next.set(key, String(value));
            }
          });
          return next;
        },
        { replace: true },
      );
    },
    [setSearchParams],
  );

  // URL -> page-local branch filter state.
  useEffect(() => {
    if (isLocked) return;
    if (!urlBranchId) {
      if (branches.length > 1 && filterBranchId) {
        setFilterBranchId('');
      }
      return;
    }
    if (urlBranchId === filterBranchId) return;
    if (branches.length > 0 && !branches.some((branch) => branch.id === urlBranchId)) {
      return;
    }
    setFilterBranchId(urlBranchId);
  }, [urlBranchId, filterBranchId, branches, isLocked, setFilterBranchId]);

  // Auto-selected single branch / locked branch -> URL.
  useEffect(() => {
    if (!filterBranchId) return;
    if (urlBranchId === filterBranchId) return;
    if (!isLocked && branches.length !== 1) return;
    updateQuery({ branchId: filterBranchId });
  }, [filterBranchId, branches.length, isLocked, urlBranchId, updateQuery]);

  const {
    data: report,
    isLoading,
    isError,
    refetch,
  } = useQuery({
    queryKey: ['outlet-targets-report', effectiveBranchId, year, shiftMonth],
    queryFn: () =>
      outletTargetsService.getReport({
        year,
        branchId: effectiveBranchId || undefined,
        shiftMonth,
      }),
  });

  const isGroup = report?.isGroup ?? report?.meta?.isGroup ?? !effectiveBranchId;

  const availableYears = useMemo(() => {
    const metaYears = report?.availableYears ?? report?.meta?.availableYears;
    const base =
      Array.isArray(metaYears) && metaYears.length > 0
        ? [...metaYears]
        : [currentYear + 1, currentYear, currentYear - 1, currentYear - 2];
    if (!base.includes(year)) base.push(year);
    return [...new Set(base)].sort((a, b) => b - a);
  }, [report?.availableYears, report?.meta?.availableYears, year, currentYear]);

  const selectedBranch = branches.find((branch) => branch.id === effectiveBranchId);
  const displayBranchName =
    report?.branchName ||
    selectedBranch?.name ||
    (effectiveBranchId ? 'Outlet' : 'Semua Cabang (Group)');
  const filename = `target-outlet-${toSlug(displayBranchName)}-${year}.xlsx`;

  const handleBranchChange = (nextBranchId: string) => {
    if (isLocked) return;
    setFilterBranchId(nextBranchId);
    updateQuery({ branchId: nextBranchId || null });
  };

  const invalidateReport = () => {
    queryClient.invalidateQueries({ queryKey: ['outlet-targets-report'] });
  };

  const renderMetricContent = (
    metric: MetricKey,
    activeStream: StreamKey,
    streamLabel: string,
  ) => {
    const dataset = getDataset(report, activeStream, metric);
    const label = `${metric === 'omzet' ? 'Omzet' : metric === 'transaksi' ? 'Transaksi' : 'Customer'} ${streamLabel}`;
    if (!dataset) return <DatasetEmpty label={label} />;

    return (
      <>
        <MonthlySummaryCards
          metric={metric}
          dataset={dataset}
          year={year}
          prevYear={year - 1}
        />
        <MonthlyMetricTable
          metric={metric}
          dataset={dataset}
          year={year}
          prevYear={year - 1}
          streamLabel={streamLabel}
        />
      </>
    );
  };

  return (
    <div className="flex w-full flex-col gap-3">
      <BreadcrumbHeader
        title="Target Outlet"
        subtitle={`${displayBranchName} · Januari – Desember ${year}`}
      >
        {canManage && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button type="button" variant="outline" size="sm">
                <SlidersHorizontal className="h-4 w-4" />
                Atur Target
                <ChevronDown className="h-3.5 w-3.5 opacity-70" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-60">
              {isGroup && (
                <>
                  <DropdownMenuLabel className="whitespace-normal px-2 py-1.5 text-xs font-normal text-muted-foreground">
                    Pilih cabang spesifik untuk mengatur target
                  </DropdownMenuLabel>
                  <DropdownMenuSeparator />
                </>
              )}
              <DropdownMenuItem
                disabled={isGroup}
                onSelect={() => {
                  if (isGroup) return;
                  setEditOpen(true);
                }}
              >
                <Pencil className="h-4 w-4" />
                Edit Target &amp; Rumus
              </DropdownMenuItem>
              <DropdownMenuItem
                disabled={isGroup}
                onSelect={() => {
                  if (isGroup) return;
                  setImportOpen(true);
                }}
              >
                <FileSpreadsheet className="h-4 w-4" />
                Import Excel / Sheet
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        )}
        <ExportButton
          label="Unduh Laporan"
          filename={filename}
          onExport={() =>
            outletTargetsService.exportReport({
              year,
              branchId: effectiveBranchId || undefined,
              shiftMonth,
            })
          }
        />
      </BreadcrumbHeader>

      <Tabs
        value={tab}
        onValueChange={(value) => updateQuery({ tab: value })}
        className="flex flex-col gap-3"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <TabsList className="h-10 max-w-full justify-start overflow-x-auto">
            {TAB_ITEMS.map((item) => (
              <TabsTrigger key={item.value} value={item.value} className="whitespace-nowrap">
                {item.label}
              </TabsTrigger>
            ))}
          </TabsList>

          <div className="flex flex-wrap items-center gap-2">
            <BranchFilterSelect
              value={effectiveBranchId}
              onChange={handleBranchChange}
              allowAll={isGlobalUser}
              scope="sales"
            />

            {tab === 'shift' && (
              <div className="flex items-center gap-2 text-sm">
                <span className="whitespace-nowrap text-muted-foreground">Bulan:</span>
                <FormSelect
                  selectSize="sm"
                  wrapperClassName="w-auto min-w-[8.5rem]"
                  aria-label="Pilih Bulan"
                  value={String(shiftMonth)}
                  onChange={(event) =>
                    updateQuery({ shiftMonth: Number(event.target.value) })
                  }
                >
                  {INDONESIAN_MONTHS.map((monthName, index) => (
                    <option key={monthName} value={index + 1}>
                      {monthName}
                    </option>
                  ))}
                </FormSelect>
              </div>
            )}

            <div className="flex items-center gap-2 text-sm">
              <span className="whitespace-nowrap text-muted-foreground">Tahun:</span>
              <FormSelect
                selectSize="sm"
                wrapperClassName="w-auto min-w-[6rem]"
                aria-label="Pilih Tahun"
                value={String(year)}
                onChange={(event) => updateQuery({ year: Number(event.target.value) })}
              >
                {availableYears.map((availableYear) => (
                  <option key={availableYear} value={availableYear}>
                    {availableYear}
                  </option>
                ))}
              </FormSelect>
            </div>
          </div>
        </div>

        {isError && (
          <div
            role="alert"
            className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive"
          >
            <span className="flex min-w-0 items-center gap-2">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>Gagal memuat laporan target outlet. Silakan coba lagi.</span>
            </span>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => refetch()}
              className="h-8 border-destructive/40 bg-background text-destructive hover:bg-destructive/10 hover:text-destructive"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Coba Lagi
            </Button>
          </div>
        )}

        {isLoading && !report ? (
          <LoadingSkeleton />
        ) : report ? (
          <>
            <TabsContent value="omzet" className="mt-0 flex flex-col gap-3">
              <StreamTabs
                value={stream}
                onChange={(nextStream) =>
                  updateQuery({
                    stream: nextStream === 'service' ? 'service' : 'sparepart',
                  })
                }
              />
              {renderMetricContent('omzet', stream, streamLabelFor(stream))}
            </TabsContent>

            <TabsContent value="transaksi" className="mt-0 flex flex-col gap-3">
              <StreamTabs
                value={stream}
                onChange={(nextStream) =>
                  updateQuery({
                    stream: nextStream === 'service' ? 'service' : 'sparepart',
                  })
                }
              />
              {renderMetricContent('transaksi', stream, streamLabelFor(stream))}
            </TabsContent>

            <TabsContent value="customer" className="mt-0 flex flex-col gap-3">
              <div className="flex items-center">
                <Badge variant="outline" className="font-medium">
                  Service (SRV)
                </Badge>
              </div>
              {renderMetricContent('customer', 'service', 'Service (SRV)')}
            </TabsContent>

            <TabsContent value="shift" className="mt-0">
              <ShiftTeknisiTab shift={report.shift} year={year} />
            </TabsContent>

            <TabsContent value="expected" className="mt-0">
              <ExpectedTab
                expected={report.expected}
                groupShares={report.groupShares}
                isGroup={isGroup}
                branchName={displayBranchName}
                year={year}
              />
            </TabsContent>
          </>
        ) : null}
      </Tabs>

      {!isGroup && effectiveBranchId && report && (
        <>
          <OutletTargetEditDialog
            open={editOpen}
            onClose={() => setEditOpen(false)}
            branchId={effectiveBranchId}
            branchName={displayBranchName}
            year={year}
            report={report}
            onSaved={invalidateReport}
          />
          <OutletTargetImportDialog
            open={importOpen}
            onClose={() => setImportOpen(false)}
            branchId={effectiveBranchId}
            branchName={displayBranchName}
            year={year}
            onImported={invalidateReport}
          />
        </>
      )}
    </div>
  );
}

export default TargetOutletPage;
