import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Loader2, Search, Wrench } from 'lucide-react';
import { serviceOrdersService } from '@/services/service-orders.service';
import { useBranchFilter, BranchFilterSelect } from '@/components/branch/BranchFilter';
import { ExportButton, RowsPerPageSelect, StatusDot, datedFilename } from '@/components/shared';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { usePermissions } from '@/hooks/usePermissions';
import { formatCurrency, formatDateTime } from '@/utils/format';
import { cn } from '@/lib/utils';

type QueueScope = 'mine' | 'all';
type QueueStatus = 'active' | 'pending' | 'diagnosed' | 'in-progress' | 'qc' | 'ready' | 'done' | 'all';

const STATUS_FILTERS: Array<{ key: QueueStatus; label: string }> = [
  { key: 'active', label: 'Aktif' },
  { key: 'pending', label: 'Pending' },
  { key: 'diagnosed', label: 'Diagnosed' },
  { key: 'in-progress', label: 'In Progress' },
  { key: 'qc', label: 'QC' },
  { key: 'ready', label: 'Ready' },
  { key: 'done', label: 'Selesai' },
  { key: 'all', label: 'Semua' },
];

const TERMINAL_STATUSES = new Set(['done', 'completed', 'delivered', 'cancelled']);

const STATUS_SEARCH_LABELS: Record<string, string> = {
  pending: 'pending receive menunggu',
  diagnosed: 'diagnosed diagnose diagnosa',
  'in-progress': 'in-progress in progress dikerjakan',
  qc: 'qc quality control',
  ready: 'ready siap diambil',
  'ready-cancel': 'ready-cancel ready cancel batal',
  done: 'done completed delivered selesai',
  cancelled: 'cancelled canceled cancel batal dibatalkan',
};

function getApiErrorMessage(err: any, fallback: string) {
  const msg = err?.response?.data?.message;
  if (Array.isArray(msg)) return msg.join(', ');
  return msg || err?.message || fallback;
}

function getStoredUser(): any {
  try {
    const raw = localStorage.getItem('user');
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function getStatusTone(status: string): 'ok' | 'warn' | 'off' | 'bad' {
  const s = String(status || '').toLowerCase();
  if (s === 'completed' || s === 'delivered' || s === 'done' || s === 'ready') return 'ok';
  if (s === 'cancelled') return 'bad';
  if (['pending', 'diagnosed', 'quoted', 'approved', 'in-progress', 'qc'].includes(s)) return 'warn';
  return 'off';
}

const STATUS_LABELS: Record<string, string> = {
  pending: 'Receive',
  diagnosed: 'Diagnose',
  'in-progress': 'In Progress',
  qc: 'QC',
  ready: 'Ready',
  done: 'Done',
  cancelled: 'Cancel',
  'ready-cancel': 'Ready Cancel',
};

function getSourceReturn(order: any): any {
  const source = order?.reServiceOrders;
  if (Array.isArray(source)) return source[0] || null;
  return source || null;
}

function isFollowUpOrder(order: any): boolean {
  return Boolean(
    order?.parentServiceOrderId ||
      order?.parentServiceOrder ||
      getSourceReturn(order),
  );
}

function getPreviousLastStatus(order: any): string {
  const parent = order?.parentServiceOrder;
  const history = Array.isArray(parent?.statusHistory) ? parent.statusHistory : [];
  if (history.length > 0) {
    const sorted = [...history].sort(
      (a: any, b: any) =>
        new Date(a?.createdAt || 0).getTime() - new Date(b?.createdAt || 0).getTime(),
    );
    const latest = sorted[sorted.length - 1];
    if (latest?.status) return String(latest.status);
  }
  return parent?.status ? String(parent.status) : '';
}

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

export default function SmartRepairQueuePage() {
  const navigate = useNavigate();
  const { hasPermission, hasAnyPermission } = usePermissions();
  const user = getStoredUser();

  const canWork = hasPermission('action.service.smart_repair.work');
  const canQueueAll = hasAnyPermission([
    'action.service.smart_repair.queue_all',
    'service.order.view',
  ]);

  const [scope, setScope] = useState<QueueScope>('all');
  const effectiveScope: QueueScope = canQueueAll ? scope : 'mine';
  const technicianId = effectiveScope === 'mine' ? user?.id : undefined;

  const [searchInput, setSearchInput] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [status, setStatus] = useState<QueueStatus>('active');
  const [receivedFrom, setReceivedFrom] = useState('');
  const [receivedTo, setReceivedTo] = useState('');
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState<10 | 20 | 50 | 100>(20);
  const { branchId, setBranchId } = useBranchFilter({ scope: 'sales' });

  useEffect(() => {
    const t = setTimeout(() => {
      setSearchQuery(searchInput.trim().toLowerCase());
      setPage(1);
    }, 350);
    return () => clearTimeout(t);
  }, [searchInput]);

  // Backend GET /service-orders accepts a single exact `status` string only.
  // 'Aktif' sends no status param and filters terminal rows client-side.
  const backendStatus = status === 'active' || status === 'all' ? undefined : status;

  const { data, isLoading, error } = useQuery({
    queryKey: ['smart-repair-queue', branchId, backendStatus, technicianId, effectiveScope, receivedFrom, receivedTo],
    queryFn: () =>
      serviceOrdersService.getAll({
        status: backendStatus,
        branchId: branchId || undefined,
        technicianId: technicianId || undefined,
        receivedFrom: receivedFrom || undefined,
        receivedTo: receivedTo || undefined,
      }),
    enabled: effectiveScope !== 'mine' || Boolean(technicianId),
  });

  const orders = data?.data || [];

  const filteredOrders = useMemo(() => {
    let rows = orders;
    if (status === 'active') {
      rows = rows.filter((o: any) => !TERMINAL_STATUSES.has(String(o.status || '').toLowerCase()));
    } else if (status !== 'all') {
      rows = rows.filter((o: any) => String(o.status || '').toLowerCase() === status);
    }
    if (searchQuery) {
      rows = rows.filter((o: any) => {
        const statusKey = String(o.status || '').toLowerCase();
        const sourceReturn = getSourceReturn(o);
        const haystack = [
          o.serviceNumber,
          o.invoiceNumber,
          o.internalNumber,
          o.parentServiceOrder?.serviceNumber,
          o.parentServiceOrder?.invoiceNumber,
          getPreviousLastStatus(o),
          STATUS_LABELS[getPreviousLastStatus(o)] || getPreviousLastStatus(o),
          sourceReturn?.returnNumber,
          sourceReturn?.customerComplaint,
          o.customerName,
          o.customer?.name,
          o.customerPhone,
          o.customer?.phone,
          o.deviceUnit,
          o.deviceSerial,
          o.deviceType,
          o.complaint,
          o.serviceType?.name,
          o.status,
          STATUS_SEARCH_LABELS[statusKey],
          o.assignedTechnician?.fullName,
          o.assignedTechnician?.email,
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        return haystack.includes(searchQuery);
      });
    }
    return rows;
  }, [orders, status, searchQuery]);

  const total = filteredOrders.length;
  const totalPages = Math.max(1, Math.ceil(total / limit));
  const safePage = Math.min(page, totalPages);
  const pagedOrders = filteredOrders.slice((safePage - 1) * limit, safePage * limit);

  useEffect(() => {
    if (page > totalPages) setPage(totalPages);
  }, [page, totalPages]);

  const resetPage = () => setPage(1);

  const isOverdue = (order: any) => {
    const due = order.promisedDate || order.slaDueDate;
    if (!due) return false;
    const s = String(order.status || '').toLowerCase();
    if (['done', 'completed', 'delivered', 'cancelled'].includes(s)) return false;
    return new Date(due).getTime() < Date.now();
  };

  const costOf = (order: any) => Number(order.finalPrice ?? order.estimatedCost ?? 0) || 0;
  const openOrder = (order: any) => navigate(`/services/smart-repair/${order.id}`);

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden bg-gray-50 dark:bg-gray-950">
      <div className="sticky top-0 z-30 shrink-0 border-b bg-gray-50/95 px-4 py-3 backdrop-blur dark:bg-gray-950/95">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <h1 className="text-xl font-medium text-gray-900 dark:text-gray-100">Antrian Smart Repair</h1>
            <p className="mt-1 text-xs text-gray-600 dark:text-gray-400">Daftar tugas servis untuk dikerjakan</p>
          </div>
          <div className="flex items-center gap-2">
            <ExportButton
              label="Download"
              filename={() => datedFilename('antrian-service')}
              onExport={() =>
                serviceOrdersService.exportOrders({
                  scope: effectiveScope,
                  status,
                  branchId: branchId || undefined,
                  search: searchInput.trim() || undefined,
                  receivedFrom: receivedFrom || undefined,
                  receivedTo: receivedTo || undefined,
                } as any)
              }
            />
            {canQueueAll ? (
              <div className="inline-flex items-center gap-0.5 rounded-lg border border-border bg-muted/40 p-0.5">
                {(['mine', 'all'] as const).map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => {
                      setScope(s);
                      resetPage();
                    }}
                    className={cn(
                      'rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap',
                      effectiveScope === s
                        ? 'bg-primary-50 text-primary-700 dark:bg-primary-950 dark:text-primary-300 shadow-sm'
                        : 'text-muted-foreground hover:bg-muted hover:text-foreground',
                    )}
                  >
                    {s === 'mine' ? 'Tugas Saya' : 'Semua Outlet'}
                  </button>
                ))}
              </div>
            ) : (
              <span className="inline-flex items-center rounded-full border border-border bg-muted/40 px-2.5 py-1 text-[11px] font-medium text-muted-foreground">
                Menampilkan antrian yang ditugaskan ke Anda
              </span>
            )}
          </div>
        </div>
      </div>

      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-4 py-4">
        <div className="space-y-3 rounded-xl border border-border bg-white p-3 shadow-sm dark:bg-gray-900">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <div className="relative flex-1">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder="Cari no. service, pelanggan, perangkat, serial..."
                className="h-9 pl-9"
                data-caps="off"
              />
            </div>
            <BranchFilterSelect
              value={branchId}
              onChange={(id) => {
                setBranchId(id);
                resetPage();
              }}
              scope="sales"
              allowAll
              label="Outlet"
            />
            <div className="flex items-center gap-1.5">
              <span className="whitespace-nowrap text-[11px] font-medium text-muted-foreground">
                Tgl terima
              </span>
              <Input
                type="date"
                aria-label="Tanggal terima dari"
                title="Tanggal terima dari"
                value={receivedFrom}
                onChange={(e) => {
                  setReceivedFrom(e.target.value);
                  resetPage();
                }}
                className="h-9 w-[136px] text-xs"
              />
              <span className="text-xs text-muted-foreground">–</span>
              <Input
                type="date"
                aria-label="Tanggal terima sampai"
                title="Tanggal terima sampai"
                value={receivedTo}
                onChange={(e) => {
                  setReceivedTo(e.target.value);
                  resetPage();
                }}
                className="h-9 w-[136px] text-xs"
              />
              {(receivedFrom || receivedTo) && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-9 px-2 text-xs"
                  onClick={() => {
                    setReceivedFrom('');
                    setReceivedTo('');
                    resetPage();
                  }}
                >
                  Reset
                </Button>
              )}
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {STATUS_FILTERS.map((f) => (
              <button
                key={f.key}
                type="button"
                onClick={() => {
                  setStatus(f.key);
                  resetPage();
                }}
                className={cn(
                  'rounded-full border px-2.5 py-1 text-[11px] font-medium transition-colors',
                  status === f.key
                    ? 'border-primary bg-primary-50 text-primary-700 dark:bg-primary-950 dark:text-primary-300'
                    : 'border-border text-muted-foreground hover:bg-muted hover:text-foreground',
                )}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>

        {error && (
          <div
            role="alert"
            className="rounded-lg border-l-4 border-red-500 bg-red-50 p-4 shadow-sm dark:bg-red-950"
          >
            <p className="font-medium text-red-800 dark:text-red-200">
              {getApiErrorMessage(error, 'Terjadi kesalahan saat memuat antrian.')}
            </p>
          </div>
        )}

        {isLoading ? (
          <div className="flex items-center justify-center gap-2 rounded-xl border border-border bg-white p-10 text-sm text-muted-foreground dark:bg-gray-900">
            <Loader2 className="h-4 w-4 animate-spin" /> Memuat antrian...
          </div>
        ) : (
          <>
            {/* Desktop queue table */}
            <div className="hidden overflow-hidden rounded-md border border-border bg-white dark:bg-gray-900 md:block">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="h-9 px-3 text-[11px]">No. Service</TableHead>
                    <TableHead className="h-9 px-3 text-[11px]">Pelanggan</TableHead>
                    <TableHead className="h-9 px-3 text-[11px]">Perangkat</TableHead>
                    <TableHead className="h-9 px-3 text-[11px]">Status</TableHead>
                    <TableHead className="h-9 px-3 text-[11px]">Teknisi</TableHead>
                    <TableHead className="h-9 px-3 text-[11px]">Estimasi Selesai</TableHead>
                    <TableHead className="h-9 px-3 text-right text-[11px]">Biaya</TableHead>
                    <TableHead className="h-9 px-3 text-right text-[11px]">Aksi</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {pagedOrders.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={8} className="py-10 text-center text-sm text-muted-foreground">
                        Tidak ada antrian service
                      </TableCell>
                    </TableRow>
                  ) : (
                    pagedOrders.map((order: any) => (
                      <TableRow
                        key={order.id}
                        className="cursor-pointer"
                        onClick={() => openOrder(order)}
                      >
                        <TableCell className="px-3 py-2">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <Link
                              to={`/services/smart-repair/${order.id}`}
                              onClick={(e) => e.stopPropagation()}
                              className="font-mono text-xs font-medium tabular-nums text-primary-700 transition-colors hover:underline dark:text-primary-300"
                            >
                              {order.serviceNumber}
                            </Link>
                            {isFollowUpOrder(order) && (
                              <Badge
                                variant="outline"
                                className="border-amber-300 bg-amber-50 px-1.5 py-0 text-[10px] font-semibold text-amber-800 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-200"
                              >
                                Lanjutan Komplain
                              </Badge>
                            )}
                          </div>
                          {isFollowUpOrder(order) && order.invoiceNumber && (
                            <div className="mt-0.5 font-mono text-[10px] text-muted-foreground">
                              Faktur: {order.invoiceNumber}
                            </div>
                          )}
                          {isFollowUpOrder(order) && order.parentServiceOrder && (
                            <div className="mt-0.5 text-[10px] text-muted-foreground">
                              Dari {order.parentServiceOrder.serviceNumber}
                              {order.parentServiceOrder.invoiceNumber
                                ? ` / ${order.parentServiceOrder.invoiceNumber}`
                                : ''}
                              {getPreviousLastStatus(order)
                                ? ` · ${STATUS_LABELS[getPreviousLastStatus(order)] || getPreviousLastStatus(order)}`
                                : ''}
                            </div>
                          )}
                        </TableCell>
                        <TableCell className="px-3 py-2">
                          <div className="text-xs font-medium text-foreground">
                            {order.customerName || order.customer?.name || 'Walk-in Customer'}
                          </div>
                          {(order.customerPhone || order.customer?.phone) && (
                            <div className="text-[11px] text-muted-foreground">
                              {order.customerPhone || order.customer?.phone}
                            </div>
                          )}
                        </TableCell>
                        <TableCell className="max-w-[16rem] px-3 py-2">
                          <div className="truncate text-xs text-foreground">
                            {order.deviceUnit || order.deviceType || '-'}
                          </div>
                          <div className="truncate text-[11px] text-muted-foreground">
                            {order.complaint || order.serviceType?.name || '-'}
                          </div>
                        </TableCell>
                        <TableCell className="px-3 py-2">
                          <StatusDot tone={getStatusTone(order.status)}>{order.status}</StatusDot>
                        </TableCell>
                        <TableCell className="px-3 py-2">
                          <div className="max-w-[11rem] truncate text-xs text-foreground">
                            {order.assignedTechnician?.fullName || 'Belum di-assign'}
                          </div>
                        </TableCell>
                        <TableCell
                          className={cn(
                            'px-3 py-2 font-mono text-xs tabular-nums',
                            isOverdue(order)
                              ? 'font-medium text-red-600 dark:text-red-400'
                              : 'text-muted-foreground',
                          )}
                        >
                          {order.promisedDate || order.slaDueDate
                            ? formatDateTime(order.promisedDate || order.slaDueDate)
                            : '-'}
                        </TableCell>
                        <TableCell className="px-3 py-2 text-right font-mono text-xs tabular-nums text-foreground">
                          {formatCurrency(costOf(order))}
                        </TableCell>
                        <TableCell className="px-3 py-2 text-right">
                          {canWork && (
                            <Button
                              variant="outline"
                              size="sm"
                              className="h-7 gap-1.5 border-primary px-2 text-xs text-primary hover:bg-primary-50 dark:hover:bg-primary-950"
                              onClick={(e) => {
                                e.stopPropagation();
                                openOrder(order);
                              }}
                            >
                              <Wrench className="h-3.5 w-3.5" /> Kerjakan
                            </Button>
                          )}
                        </TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            </div>

            {/* Mobile queue cards */}
            <div className="space-y-2.5 md:hidden">
              {pagedOrders.length === 0 ? (
                <div className="rounded-xl border border-border bg-white p-8 text-center text-sm text-muted-foreground shadow-sm dark:bg-gray-900">
                  Tidak ada antrian service
                </div>
              ) : (
                pagedOrders.map((order: any) => {
                  const overdue = isOverdue(order);
                  const phone = order.customerPhone || order.customer?.phone;
                  return (
                    <div
                      key={order.id}
                      onClick={() => openOrder(order)}
                      className="cursor-pointer rounded-xl border border-border bg-white p-3.5 shadow-sm dark:bg-gray-900"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <Link
                              to={`/services/smart-repair/${order.id}`}
                              onClick={(e) => e.stopPropagation()}
                              className="font-mono text-xs font-medium tabular-nums text-primary-700 dark:text-primary-300"
                            >
                              {order.serviceNumber}
                            </Link>
                            {isFollowUpOrder(order) && (
                              <Badge
                                variant="outline"
                                className="border-amber-300 bg-amber-50 px-1.5 py-0 text-[10px] font-semibold text-amber-800 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-200"
                              >
                                Lanjutan Komplain
                              </Badge>
                            )}
                          </div>
                          {isFollowUpOrder(order) && order.invoiceNumber && (
                            <div className="mt-0.5 font-mono text-[10px] text-muted-foreground">
                              Faktur: {order.invoiceNumber}
                            </div>
                          )}
                          {isFollowUpOrder(order) && order.parentServiceOrder && (
                            <div className="mt-0.5 text-[10px] text-muted-foreground">
                              Dari {order.parentServiceOrder.serviceNumber}
                              {order.parentServiceOrder.invoiceNumber
                                ? ` / ${order.parentServiceOrder.invoiceNumber}`
                                : ''}
                              {getPreviousLastStatus(order)
                                ? ` · ${STATUS_LABELS[getPreviousLastStatus(order)] || getPreviousLastStatus(order)}`
                                : ''}
                            </div>
                          )}
                        </div>
                        <StatusDot tone={getStatusTone(order.status)}>{order.status}</StatusDot>
                      </div>
                      <div className="mt-1.5 text-sm font-medium text-foreground">
                        {order.deviceUnit || order.deviceType || '-'}
                      </div>
                      <div className="mt-0.5 line-clamp-2 text-xs text-muted-foreground">
                        {order.complaint || order.serviceType?.name || '-'}
                      </div>
                      <div className="mt-2 text-xs font-medium text-foreground">
                        {order.customerName || order.customer?.name || 'Walk-in Customer'}
                      </div>
                      {phone && <div className="text-xs text-muted-foreground">{phone}</div>}
                      <div className="mt-2 flex items-center gap-1.5 text-xs">
                        <span className="text-[10px] uppercase tracking-wide text-muted-foreground">
                          Teknisi
                        </span>
                        <span className="font-medium text-foreground">
                          {order.assignedTechnician?.fullName || 'Belum di-assign'}
                        </span>
                      </div>
                      <div className="mt-2.5 grid grid-cols-2 gap-2 rounded-lg bg-muted/40 px-2.5 py-2 text-xs">
                        <div>
                          <div className="text-[10px] uppercase tracking-wide text-muted-foreground">
                            Estimasi Selesai
                          </div>
                          <div
                            className={cn(
                              'mt-0.5 font-mono tabular-nums',
                              overdue
                                ? 'font-medium text-red-600 dark:text-red-400'
                                : 'text-foreground',
                            )}
                          >
                            {order.promisedDate || order.slaDueDate
                              ? formatDateTime(order.promisedDate || order.slaDueDate)
                              : '-'}
                          </div>
                        </div>
                        <div className="text-right">
                          <div className="text-[10px] uppercase tracking-wide text-muted-foreground">
                            Biaya
                          </div>
                          <div className="mt-0.5 font-mono font-medium tabular-nums text-foreground">
                            {formatCurrency(costOf(order))}
                          </div>
                        </div>
                      </div>
                      {canWork && (
                        <Button
                          size="sm"
                          className="mt-3 h-8 w-full gap-1.5 rounded-lg bg-primary text-xs text-primary-foreground hover:bg-primary/90"
                          onClick={(e) => {
                            e.stopPropagation();
                            openOrder(order);
                          }}
                        >
                          <Wrench className="h-3.5 w-3.5" /> Kerjakan
                        </Button>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </>
        )}

        {!isLoading && total > 0 && (
          <div className="flex flex-col gap-3 rounded-xl border border-gray-200 bg-white px-4 py-4 dark:border-gray-700 dark:bg-gray-900 sm:flex-row sm:items-center sm:justify-between sm:px-6">
            <RowsPerPageSelect
              value={limit}
              options={[10, 20, 50, 100]}
              onChange={(v) => {
                setLimit(v as 10 | 20 | 50 | 100);
                resetPage();
              }}
            />
            <div className="text-center text-sm text-gray-700 dark:text-gray-300 sm:text-left">
              Menampilkan {pagedOrders.length} dari{' '}
              <span className="font-medium tabular-nums">{total}</span> service
              <span className="ml-2 text-gray-500 dark:text-gray-400">
                (Halaman {safePage} dari {totalPages})
              </span>
            </div>
            <div className="flex items-center justify-between gap-1 sm:justify-end">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                disabled={safePage === 1}
              >
                Sebelumnya
              </Button>
              <span className="hidden items-center gap-1 sm:flex">
                {getPageNumbers(safePage, totalPages).map((n, i) =>
                  n === '...' ? (
                    <span key={`e${i}`} className="px-1 text-gray-400 dark:text-gray-500">
                      …
                    </span>
                  ) : (
                    <Button
                      key={n}
                      variant={n === safePage ? 'default' : 'outline'}
                      size="sm"
                      className={n === safePage ? 'bg-primary text-white' : ''}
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
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                disabled={safePage >= totalPages}
              >
                Selanjutnya
              </Button>
            </div>
          </div>
        )}
      </div>

      <div className="sticky bottom-0 z-20 shrink-0 bg-primary px-4 py-2 text-xs text-primary-foreground">
        <div className="flex items-center gap-6">
          <div className="ml-auto opacity-80">ORBIT - Smart Repair</div>
        </div>
      </div>
    </div>
  );
}
