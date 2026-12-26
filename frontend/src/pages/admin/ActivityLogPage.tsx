import { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  ChevronDown,
  Download,
  Eye,
  History,
  Loader2,
  RefreshCw,
} from 'lucide-react';
import { toast } from 'sonner';
import { auditLogsService, type AuditLogEntry, type AuditLogListParams } from '@/services/audit-logs.service';
import { BreadcrumbHeader, FilterToolbar, DataTable, RowsPerPageSelect, MobileRecordCard, MobileRecordCards } from '@/components/shared';
import type { Column, FilterField } from '@/components/shared';
import { saveBlob } from '@/components/shared/file';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { formatDateTimeId } from '@/lib/utils';
import ActivityLogDetailDialog from './ActivityLogDetailDialog';

const METHOD_OPTIONS = ['POST', 'PUT', 'PATCH', 'DELETE', 'GET'].map((m) => ({
  value: m,
  label: m,
}));

const STATUS_OPTIONS = [
  { value: 'success', label: 'Berhasil' },
  { value: 'failed', label: 'Gagal (4xx/5xx)' },
  { value: 'denied', label: 'Ditolak (401/403)' },
];

const GREEN_BADGE = 'border-green-500/40 bg-green-500/10 text-green-700 dark:text-green-300';
const BLUE_BADGE = 'border-blue-500/40 bg-blue-500/10 text-blue-700 dark:text-blue-300';
const RED_BADGE = 'border-red-500/40 bg-red-500/10 text-red-700 dark:text-red-300';
const AMBER_BADGE = 'border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300';
const INDIGO_BADGE = 'border-indigo-500/40 bg-indigo-500/10 text-indigo-700 dark:text-indigo-300';

function actionBadgeClass(action: string): string {
  const a = (action || '').toUpperCase();
  if (a === 'CREATE') return GREEN_BADGE;
  if (a === 'UPDATE') return BLUE_BADGE;
  if (a === 'DELETE' || a === 'ACCESS_DENIED' || a === 'FAILED' || a === 'LOGIN_FAILED') {
    return RED_BADGE;
  }
  if (a === 'LOGIN' || a === 'LOGOUT') return AMBER_BADGE;
  if (a.startsWith('PASSWORD_')) return INDIGO_BADGE;
  return '';
}

function statusCodeBadgeClass(code: number): string {
  if (code >= 200 && code < 300) return GREEN_BADGE;
  if (code >= 400 && code < 500) return AMBER_BADGE;
  if (code >= 500) return RED_BADGE;
  return '';
}

export default function ActivityLogPage() {
  const [searchTerm, setSearchTerm] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [filters, setFilters] = useState<Record<string, string>>({});
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState<10 | 20 | 50 | 100>(20);
  const [exporting, setExporting] = useState(false);
  const [selectedLog, setSelectedLog] = useState<AuditLogEntry | null>(null);
  const [detailOpen, setDetailOpen] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchTerm);
      setPage(1);
    }, 400);
    return () => clearTimeout(timer);
  }, [searchTerm]);

  const { data: meta } = useQuery({
    queryKey: ['audit-logs-meta'],
    queryFn: () => auditLogsService.getMeta(),
  });

  const activeParams: AuditLogListParams = {
    search: debouncedSearch || undefined,
    module: filters.module || undefined,
    action: filters.action || undefined,
    method: filters.method || undefined,
    status: (filters.status as AuditLogListParams['status']) || undefined,
    actorId: filters.actorId || undefined,
    dateFrom: filters.dateFrom || undefined,
    dateTo: filters.dateTo || undefined,
    page,
    limit,
  };

  const { data, isLoading, error, refetch, isFetching } = useQuery({
    queryKey: ['audit-logs', activeParams],
    queryFn: () => auditLogsService.getAll(activeParams),
  });

  useEffect(() => {
    const status = (error as unknown as { response?: { status?: number } } | null)?.response?.status;
    if (status === 403) {
      toast.error('Akses ditolak. Anda tidak memiliki izin untuk melihat Activity Log.');
    }
  }, [error]);

  const logs = data?.data || [];
  const pagination = data?.meta || { page: 1, limit, total: 0, totalPages: 1 };

  const getPageNumbers = (current: number, totalPages: number): (number | '...')[] => {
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
  };

  const filterFields: FilterField[] = useMemo(
    () => [
      {
        key: 'module',
        label: 'Modul',
        type: 'select',
        options: (meta?.modules || []).map((m) => ({ value: m, label: m })),
      },
      {
        key: 'action',
        label: 'Aksi',
        type: 'select',
        options: (meta?.actions || []).map((a) => ({ value: a, label: a })),
      },
      {
        key: 'method',
        label: 'Method',
        type: 'select',
        options: METHOD_OPTIONS,
      },
      {
        key: 'status',
        label: 'Status',
        type: 'select',
        options: STATUS_OPTIONS,
      },
      {
        key: 'actorId',
        label: 'User',
        type: 'select',
        options: (meta?.actors || []).map((actor) => ({
          value: actor.id,
          label: actor.email ? `${actor.name} (${actor.email})` : actor.name,
        })),
      },
      { key: 'date', label: 'Tanggal', type: 'date-range' },
    ],
    [meta],
  );

  const handleFieldChange = (key: string, value: string) => {
    setFilters((prev) => ({ ...prev, [key]: value }));
    setPage(1);
  };

  const handleReset = () => {
    setFilters({});
    setPage(1);
  };

  const openDetail = (log: AuditLogEntry) => {
    setSelectedLog(log);
    setDetailOpen(true);
  };

  const handleExport = async (format: 'xlsx' | 'csv') => {
    setExporting(true);
    try {
      const blob = await auditLogsService.exportLogs(activeParams, format);
      const date = new Date().toISOString().split('T')[0];
      saveBlob(blob, `activity-logs-${date}.${format}`);
    } catch {
      toast.error('Gagal mengekspor activity log');
    } finally {
      setExporting(false);
    }
  };

  const columns: Column<AuditLogEntry>[] = [
    {
      key: 'createdAt',
      stickyLeft: true,
      header: 'Waktu',
      cell: (log) => (
        <div className="whitespace-nowrap text-xs tabular-nums text-muted-foreground">
          {formatDateTimeId(log.createdAt)}
        </div>
      ),
    },
    {
      key: 'actor',
      header: 'User',
      cell: (log) => {
        const roles = Array.from(new Set((log.actorRoles || []).filter(Boolean)));
        return (
          <div className="min-w-0">
            <div className="text-sm font-medium text-foreground">
              {log.actorName || log.actorEmail || 'Anonim'}
            </div>
            {roles.length > 0 && (
              <div className="mt-1 flex flex-wrap gap-1">
                {roles.map((role) => (
                  <Badge key={role} variant="secondary" className="px-1.5 py-0 text-[10px]">
                    {role}
                  </Badge>
                ))}
              </div>
            )}
          </div>
        );
      },
    },
    {
      key: 'module',
      header: 'Modul',
      cell: (log) => (
        <Badge variant="outline" className="font-mono text-[11px]">
          {log.module || '-'}
        </Badge>
      ),
    },
    {
      key: 'action',
      header: 'Aksi',
      cell: (log) => (
        <Badge variant="outline" className={actionBadgeClass(log.action)}>
          {log.action || '-'}
        </Badge>
      ),
    },
    {
      key: 'endpoint',
      header: 'Endpoint',
      cell: (log) => (
        <div className="flex min-w-0 items-center gap-1.5">
          <Badge variant="outline" className="shrink-0 font-mono text-[10px]">
            {log.method}
          </Badge>
          <span
            className="inline-block max-w-[260px] truncate font-mono text-xs text-muted-foreground"
            title={log.path}
          >
            {log.path}
          </span>
        </div>
      ),
    },
    {
      key: 'statusCode',
      header: 'Status',
      cell: (log) => (
        <Badge variant="outline" className={statusCodeBadgeClass(log.statusCode)}>
          {log.statusCode}
        </Badge>
      ),
    },
    {
      key: 'ipAddress',
      header: 'IP',
      cell: (log) => (
        <span className="font-mono text-xs">{log.ipAddress || '-'}</span>
      ),
    },
    {
      key: 'durationMs',
      header: 'Durasi',
      cell: (log) => (
        <span className="whitespace-nowrap text-xs tabular-nums text-muted-foreground">
          {log.durationMs != null ? `${log.durationMs} ms` : '-'}
        </span>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <BreadcrumbHeader
        title="Activity Log"
        subtitle="Rekaman seluruh aktivitas sistem dan percobaan akses"
      >
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="outline" size="sm" disabled={exporting}>
              {exporting ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Download className="h-4 w-4" />
              )}
              Export
              <ChevronDown className="h-4 w-4" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onClick={() => handleExport('xlsx')}>
              Export Excel (.xlsx)
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => handleExport('csv')}>
              Export CSV (.csv)
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
        <Button
          type="button"
          variant="outline"
          size="icon"
          className="h-9 w-9"
          title="Muat ulang"
          aria-label="Muat ulang"
          onClick={() => {
            refetch();
          }}
          disabled={isFetching}
        >
          <RefreshCw className={isFetching ? 'h-4 w-4 animate-spin' : 'h-4 w-4'} />
        </Button>
      </BreadcrumbHeader>

      <FilterToolbar
        searchValue={searchTerm}
        onSearchChange={setSearchTerm}
        searchPlaceholder="Cari user, endpoint, entity ID, atau error..."
        fields={filterFields}
        values={filters}
        onFieldChange={handleFieldChange}
        onReset={handleReset}
      />

      {/* Desktop table (>=lg). Mobile uses MobileRecordCards below. */}
      <div className="hidden lg:block">
      <DataTable
        actionsPosition="left"
        columns={columns}
        data={logs}
        keyExtractor={(log) => log.id}
        isLoading={isLoading}
        emptyMessage="Tidak ada activity log ditemukan"
        emptyIcon={<History className="w-16 h-16" />}
        scrollHeightClass="max-h-[68vh]"
        onRowClick={openDetail}
        actions={(log) => (
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              title="Lihat detail"
              aria-label="Lihat detail"
              onClick={(e) => {
                e.stopPropagation();
                openDetail(log);
              }}
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            >
              <Eye className="h-4 w-4" />
            </button>
          </div>
        )}
      />
      </div>

      {/* Mobile cards (<lg) — same data and actions as the desktop table. */}
      <MobileRecordCards
        data={logs}
        keyExtractor={(log) => log.id}
        isLoading={isLoading}
        emptyMessage="Tidak ada activity log ditemukan"
        emptyIcon={<History className="w-16 h-16 text-gray-300 dark:text-gray-600" />}
        renderCard={(log) => {
          const roles = Array.from(new Set((log.actorRoles || []).filter(Boolean)));
          return (
            <MobileRecordCard
              icon={<History className="h-5 w-5" />}
              title={log.actorName || log.actorEmail || 'Anonim'}
              subtitle={log.actorEmail || undefined}
              status={
                <Badge variant="outline" className={statusCodeBadgeClass(log.statusCode)}>
                  {log.statusCode}
                </Badge>
              }
              meta={[
                { label: 'Modul', value: log.module || '-' },
                {
                  label: 'Aksi',
                  value: (
                    <Badge variant="outline" className={actionBadgeClass(log.action)}>
                      {log.action || '-'}
                    </Badge>
                  ),
                },
                {
                  label: 'Endpoint',
                  value: `${log.method} ${log.path}`,
                },
                { label: 'IP', value: log.ipAddress || '-' },
                {
                  label: 'Durasi',
                  value: log.durationMs != null ? `${log.durationMs} ms` : '-',
                },
                ...(roles.length > 0
                  ? [{ label: 'Roles', value: roles.join(', ') }]
                  : []),
              ]}
              actions={
                <div className="flex items-center justify-end gap-2">
                  <button
                    type="button"
                    title="Lihat detail"
                    aria-label="Lihat detail"
                    onClick={() => openDetail(log)}
                    className="inline-flex h-8 w-8 items-center justify-center rounded-lg border text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                  >
                    <Eye className="h-4 w-4" />
                  </button>
                </div>
              }
              footer={formatDateTimeId(log.createdAt)}
            />
          );
        }}
      />

      {!isLoading && logs.length > 0 && (
        <div className="bg-white dark:bg-gray-900 px-4 sm:px-6 py-4 rounded-xl border border-gray-200 dark:border-gray-700 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <RowsPerPageSelect
            value={limit}
            options={[10, 20, 50, 100]}
            onChange={(v) => {
              setLimit(v as 10 | 20 | 50 | 100);
              setPage(1);
            }}
          />
          <div className="text-center text-sm text-gray-700 dark:text-gray-300 sm:text-left">
            Menampilkan{' '}
            <span className="font-medium tabular-nums">{logs.length}</span> dari{' '}
            <span className="font-medium tabular-nums">{pagination.total}</span> log
            <span className="ml-2 text-gray-500 dark:text-gray-400">
              (Halaman {pagination.page} dari {pagination.totalPages})
            </span>
          </div>
          <div className="flex items-center justify-between gap-1 sm:justify-end">
            <Button variant="outline" size="sm" onClick={() => setPage(page - 1)} disabled={page === 1}>
              Sebelumnya
            </Button>
            <span className="hidden items-center gap-1 sm:flex">
              {getPageNumbers(pagination.page, pagination.totalPages).map((n, i) =>
                n === '...' ? (
                  <span key={`e${i}`} className="px-1 text-gray-400 dark:text-gray-500">
                    …
                  </span>
                ) : (
                  <Button
                    key={n}
                    variant={n === pagination.page ? 'default' : 'outline'}
                    size="sm"
                    className={n === pagination.page ? 'bg-primary text-white' : ''}
                    onClick={() => setPage(n)}
                  >
                    {n}
                  </Button>
                ),
              )}
            </span>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setPage(page + 1)}
              disabled={page >= pagination.totalPages}
            >
              Selanjutnya
            </Button>
          </div>
        </div>
      )}

      <ActivityLogDetailDialog
        log={selectedLog}
        open={detailOpen}
        onOpenChange={setDetailOpen}
      />
    </div>
  );
}
