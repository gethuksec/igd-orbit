import { useState } from 'react';
import { Eye, Clock, Package, CheckCircle } from 'lucide-react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent } from '@/components/ui/card';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import { Textarea } from '@/components/ui/textarea';
import { BreadcrumbHeader, FilterToolbar, StatusDot, StatCard, DataTable, RowsPerPageSelect, MobileRecordCard, MobileRecordCards } from '@/components/shared';
import type { Column } from '@/components/shared';
import { formatDateTimeId } from '@/lib/utils';
import { usePermissions } from '@/hooks/usePermissions';
import { api } from '@/services/api';
import { branchesService } from '@/services/branches.service';
import {
  stockRequestsService,
  SR_NEXT,
  SR_STATUS_LABEL,
  type IntakeLink,
  type StockRequest,
} from '@/services/stock-requests.service';


const STATUS_TONE: Record<string, 'ok' | 'warn' | 'off' | 'bad'> = {
  SUBMITTED: 'off',
  APPROVED: 'ok',
  WAITING_FOR_PO: 'warn',
  CHECKOUT: 'warn',
  KEEP_RESERVED: 'warn',
  IN_TRANSIT: 'warn',
  RECEIVED: 'ok',
  REJECTED: 'bad',
  CANCELLED: 'bad',
};

export const statusBadge = (status: string) => (
  <StatusDot tone={STATUS_TONE[status] || 'off'}>{SR_STATUS_LABEL[status] || status}</StatusDot>
);

const TERMINAL = new Set(['RECEIVED', 'REJECTED', 'CANCELLED']);
const ADVANCE_FROM = new Set([
  'APPROVED',
  'WAITING_FOR_PO',
  'CHECKOUT',
  'KEEP_RESERVED',
  'IN_TRANSIT',
]);

const fmtDate = (iso: string) =>
  new Date(iso).toLocaleString('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });

function IntakeLinksCard() {
  const queryClient = useQueryClient();
  const links = useQuery({
    queryKey: ['stock-request-intake-links'],
    queryFn: () => stockRequestsService.intakeLinks(),
  });

  const ensureMutation = useMutation({
    mutationFn: (branchId: string) => branchesService.ensureIntakeToken(branchId),
    onSuccess: (res, branchId) => {
      queryClient.invalidateQueries({ queryKey: ['stock-request-intake-links'] });
      queryClient.invalidateQueries({ queryKey: ['branch', branchId] });
      toast.success(res.created ? `Token ${res.branchName} berhasil dibuat.` : `Token ${res.branchName} sudah tersedia.`);
    },
    onError: (e: any) => toast.error(e?.response?.data?.message || 'Gagal membuat token outlet.'),
  });

  const backfillMutation = useMutation({
    mutationFn: () => branchesService.backfillIntakeTokens(),
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ['stock-request-intake-links'] });
      toast.success(res.backfilled > 0 ? `${res.backfilled} token outlet berhasil dibuat.` : 'Semua outlet sudah memiliki token.');
    },
    onError: (e: any) => toast.error(e?.response?.data?.message || 'Gagal membuat token outlet.'),
  });

  const copy = async (url: string, name: string) => {
    try {
      await navigator.clipboard.writeText(url);
      toast.success(`Link ${name} disalin.`);
    } catch {
      toast.error('Gagal menyalin otomatis — salin manual dari kolom.');
    }
  };

  if (links.isLoading) {
    return (
      <Card>
        <CardContent className="p-4">
          <p className="text-sm text-gray-500 dark:text-gray-400">Memuat link outlet…</p>
        </CardContent>
      </Card>
    );
  }
  if (links.isError || !links.data || links.data.length === 0) return null;
  const missingCount = (links.data as IntakeLink[]).filter((l) => !l.intakeToken || !l.intakeSlug).length;

  return (
    <Card className="border-red-100">
      <CardContent className="p-4 space-y-2.5">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
          <div>
            <div className="text-sm font-bold">Link Form Permintaan per Outlet</div>
            <p className="text-xs text-gray-500 dark:text-gray-400">
              Bagikan ke ASA/CS masing-masing outlet — form terbuka tanpa login.
            </p>
          </div>
          {missingCount > 0 && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => backfillMutation.mutate()}
              disabled={backfillMutation.isPending}
            >
              {backfillMutation.isPending ? 'Membuat…' : `Buat Token Kosong (${missingCount})`}
            </Button>
          )}
        </div>
        {(links.data as IntakeLink[]).map((l) => {
          const url = l.intakePath
            ? `${window.location.origin}${l.intakePath}`
            : l.intakeToken
              ? `${window.location.origin}/r/${l.intakeToken}`
              : '';
          const isMissing = !l.intakeToken || !l.intakeSlug;
          const isRowPending = ensureMutation.isPending && ensureMutation.variables === l.branchId;
          return (
            <div key={l.branchId} className="flex flex-col sm:flex-row sm:items-center gap-2 rounded-lg border border-gray-100 dark:border-gray-800 p-2.5">
              <div className="sm:w-44 shrink-0">
                <div className="text-[15px] font-medium">{l.branchName}</div>
                <div className="text-xs text-gray-500 dark:text-gray-400">{l.branchCode}</div>
              </div>
              {url ? (
                <>
                  <Input data-caps="off" readOnly value={url} className="flex-1 min-h-[38px] text-xs" onFocus={(e) => e.target.select()} />
                  <div className="flex gap-2 shrink-0">
                    <Button variant="outline" size="sm" onClick={() => copy(url, l.branchName)}>
                      Salin
                    </Button>
                    <Button variant="outline" size="sm" onClick={() => window.open(url, '_blank', 'noopener')}>
                      Buka
                    </Button>
                    {isMissing && (
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => ensureMutation.mutate(l.branchId)}
                        disabled={isRowPending || backfillMutation.isPending}
                      >
                        Lengkapi
                      </Button>
                    )}
                  </div>
                </>
              ) : (
                <div className="flex items-center justify-between gap-2 flex-1">
                  <p className="text-xs text-amber-700 dark:text-amber-300">Belum ada token.</p>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => ensureMutation.mutate(l.branchId)}
                    disabled={isRowPending || backfillMutation.isPending}
                  >
                    {isRowPending ? 'Membuat…' : 'Buat Token'}
                  </Button>
                </div>
              )}
            </div>
          );
        })}
      </CardContent>
    </Card>
  );
}

function DetailDrawer({ id, onClose }: { id: string | null; onClose: () => void }) {
  const queryClient = useQueryClient();
  const { hasPermission } = usePermissions();
  const canApprove = hasPermission('inventory.request.approve');
  const [reasonMode, setReasonMode] = useState(false);
  const [reason, setReason] = useState('');
  const [poNumber, setPoNumber] = useState('');

  const detail = useQuery({
    queryKey: ['stock-request', id],
    queryFn: () => stockRequestsService.getById(id!),
    enabled: !!id,
  });

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ['stock-requests'] });
    queryClient.invalidateQueries({ queryKey: ['stock-request-stats'] });
    queryClient.invalidateQueries({ queryKey: ['stock-request', id] });
  };

  const mutate = useMutation({
    mutationFn: (payload: { status: string; reason?: string; poNumber?: string }) =>
      stockRequestsService.updateStatus(id!, payload),
    onSuccess: (res: any) => {
      invalidate();
      setReasonMode(false);
      setReason('');
      toast.success(`Request → ${SR_STATUS_LABEL[res.status] || res.status}`);
    },
    onError: (e: any) => {
      const msg = e?.response?.data?.message;
      toast.error(Array.isArray(msg) ? msg.join(', ') : msg || 'Gagal memproses.');
    },
  });

  const approveMut = useMutation({
    mutationFn: () => stockRequestsService.approve(id!),
    onSuccess: () => {
      invalidate();
      toast.success('Request disetujui.');
    },
    onError: (e: any) => toast.error(e?.response?.data?.message || 'Gagal menyetujui.'),
  });

  const savePo = async () => {
    if (!poNumber.trim()) {
      toast.error('Isi nomor PO dulu.');
      return;
    }
    mutate.mutate({ status: detail.data!.status, poNumber: poNumber.trim() });
  };

  const doc = detail.data;
  const showPo = !!doc && ['APPROVED', 'WAITING_FOR_PO', 'CHECKOUT', 'KEEP_RESERVED', 'IN_TRANSIT'].includes(doc.status);

  return (
    <Sheet open={!!id} onOpenChange={(open) => !open && onClose()}>
      <SheetContent className="w-[560px] max-w-[94vw] overflow-y-auto">
        <SheetHeader>
          <SheetTitle>{doc?.requestNumber || '…'}</SheetTitle>
          {doc && (
            <p className="text-sm text-gray-500 dark:text-gray-400">
              {fmtDate(doc.createdAt)} • {doc.outlet ? `${doc.outlet.name} (${doc.outlet.code})` : '-'}
            </p>
          )}
        </SheetHeader>

        {detail.isLoading && <p className="text-sm text-gray-500 dark:text-gray-400 mt-6">Memuat detail…</p>}
        {detail.isError && <p className="text-sm text-red-600 dark:text-red-400 mt-6">Gagal memuat detail.</p>}

        {doc && (
          <div className="mt-4 space-y-5 pb-6">
            <div>{statusBadge(doc.status)}</div>

            <div>
              <h4 className="text-xs font-medium text-gray-500 dark:text-gray-400 mb-2">Pengaju</h4>
              <div className="text-sm space-y-1">
                <div className="flex justify-between"><span className="text-gray-500 dark:text-gray-400">Nama</span><b>{doc.staffName}</b></div>
                <div className="flex justify-between">
                  <span className="text-gray-500 dark:text-gray-400">Tipe request</span>
                  <b>{doc.requestType === 'EXIT' ? 'Exit' : doc.requestType === 'LIMIT' ? 'Limit' : doc.requestType || '-'}</b>
                </div>
                <div className="flex justify-between">
                  <span className="text-gray-500 dark:text-gray-400">Customer</span>
                  <b>{doc.customerName || (doc.customerType === 'MEMBER' ? `Member${doc.memberRef ? ` (${doc.memberRef})` : ''}` : doc.memberRef) || '-'}</b>
                </div>
                <div className="flex justify-between">
                  <span className="text-gray-500 dark:text-gray-400">Tipe customer</span>
                  <b>{doc.customerType === 'MEMBER' ? 'Member' : 'User'}</b>
                </div>
                {doc.poNumber && (
                  <div className="flex justify-between"><span className="text-gray-500 dark:text-gray-400">No. PO</span><b>{doc.poNumber}</b></div>
                )}
                {doc.cancelReason && (
                  <div className="flex justify-between gap-4"><span className="text-gray-500 dark:text-gray-400 shrink-0">Alasan</span><b className="text-right">{doc.cancelReason}</b></div>
                )}
              </div>
            </div>

            <div>
              <h4 className="text-xs font-medium text-gray-500 dark:text-gray-400 mb-2">
                Barang ({doc.items?.length || 0} jenis)
              </h4>
              <div className="border border-gray-200 dark:border-gray-700 rounded-lg overflow-hidden">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Barcode</TableHead>
                      <TableHead>Produk</TableHead>
                      <TableHead>Kategori</TableHead>
                      <TableHead>Catatan</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {(doc.items || []).map((it) => (
                      <TableRow key={it.id}>
                        <TableCell className="text-[13px]">{it.barcode || '-'}</TableCell>
                        <TableCell>
                          {it.productName}
                          {it.listing === 'NEW' && (
                            <Badge className="ml-2 bg-green-100 dark:bg-green-950 text-green-800 dark:text-green-200 hover:bg-green-100 dark:hover:bg-green-950 text-[11px]">NEW</Badge>
                          )}
                        </TableCell>
                        <TableCell className="text-[13px]">{it.categoryName}</TableCell>
                        <TableCell className="text-[13px]">{it.note || '-'}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            </div>

            {showPo && canApprove && (
              <div>
                <Label className="text-sm font-semibold">
                  Nomor PO <span className="font-normal text-gray-500 dark:text-gray-400">(dibuat manual di Purchasing)</span>
                </Label>
                <div className="flex gap-2 mt-1.5">
                  <Input
                    data-caps="off"
                    placeholder="cth: PO-2026-09-0118"
                    value={poNumber || doc.poNumber || ''}
                    onChange={(e) => setPoNumber(e.target.value)}
                  />
                  <Button variant="outline" onClick={savePo} disabled={mutate.isPending}>
                    Simpan
                  </Button>
                </div>
              </div>
            )}

            {canApprove && doc.status === 'SUBMITTED' && !reasonMode && (
              <div className="flex gap-2">
                <Button
                  variant="outline"
                  className="flex-1 border-red-200 dark:border-red-800 text-red-700 dark:text-red-300 hover:bg-red-50 dark:hover:bg-red-950"
                  onClick={() => setReasonMode(true)}
                >
                  Tolak
                </Button>
                <Button
                  className="flex-1 bg-red-600 hover:bg-red-700"
                  onClick={() => approveMut.mutate()}
                  disabled={approveMut.isPending}
                >
                  {approveMut.isPending ? '…' : 'Setujui'}
                </Button>
              </div>
            )}

            {canApprove && ADVANCE_FROM.has(doc.status) && !reasonMode && (
              <div className="flex gap-2">
                <Button
                  variant="outline"
                  className="flex-1 border-red-200 dark:border-red-800 text-red-700 dark:text-red-300 hover:bg-red-50 dark:hover:bg-red-950"
                  onClick={() => setReasonMode(true)}
                >
                  Batalkan
                </Button>
                <Button
                  className="flex-1 bg-red-600 hover:bg-red-700"
                  onClick={() => {
                    const next = SR_NEXT[doc.status];
                    if ((doc.status === 'WAITING_FOR_PO' || doc.status === 'APPROVED') && !(poNumber.trim() || doc.poNumber)) {
                      toast.error('Isi nomor PO dulu sebelum lanjut.');
                      return;
                    }
                    mutate.mutate({
                      status: next,
                      ...(poNumber.trim() ? { poNumber: poNumber.trim() } : {}),
                    });
                  }}
                  disabled={mutate.isPending}
                >
                  → {SR_STATUS_LABEL[SR_NEXT[doc.status]]}
                </Button>
              </div>
            )}

            {canApprove && reasonMode && !TERMINAL.has(doc.status) && (
              <div className="space-y-2">
                <Label className="text-sm font-semibold">
                  Alasan {doc.status === 'SUBMITTED' ? 'penolakan' : 'pembatalan'} <span className="text-red-600 dark:text-red-400">*</span>
                </Label>
                <Textarea
                  placeholder="Wajib diisi…"
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                />
                <div className="flex gap-2">
                  <Button variant="outline" className="flex-1" onClick={() => { setReasonMode(false); setReason(''); }}>
                    Batal
                  </Button>
                  <Button
                    className="flex-1 bg-red-600 hover:bg-red-700"
                    disabled={mutate.isPending}
                    onClick={() => {
                      if (!reason.trim()) {
                        toast.error('Alasan wajib diisi.');
                        return;
                      }
                      mutate.mutate({
                        status: doc.status === 'SUBMITTED' ? 'REJECTED' : 'CANCELLED',
                        reason: reason.trim(),
                      });
                    }}
                  >
                    {mutate.isPending ? '…' : doc.status === 'SUBMITTED' ? 'Kirim penolakan' : 'Batalkan request'}
                  </Button>
                </div>
              </div>
            )}

            {TERMINAL.has(doc.status) && (
              <p className="text-[13px] text-gray-500 dark:text-gray-400 text-center">
                Request {SR_STATUS_LABEL[doc.status]?.toLowerCase()} — tidak ada aksi tersisa.
              </p>
            )}
          </div>
        )}
      </SheetContent>
    </Sheet>
  );
}

export default function StockRequestList() {
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState<10 | 20 | 50 | 100>(20);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [branchId, setBranchId] = useState('');
  const [requestType, setRequestType] = useState('');
  const [openId, setOpenId] = useState<string | null>(null);
  const { hasPermission } = usePermissions();
  const canApprove = hasPermission('inventory.request.approve');

  const stats = useQuery({
    queryKey: ['stock-request-stats'],
    queryFn: () => stockRequestsService.stats(),
  });

  const { data: branches = [] } = useQuery({
    queryKey: ['branches'],
    queryFn: async () => {
      const res = await api.get('/branches', { params: { salesOnly: true } });
      return res.data.data || res.data;
    },
  });

  const list = useQuery({
    queryKey: ['stock-requests', page, limit, search, status, branchId, requestType],
    queryFn: () =>
      stockRequestsService.list({
        page,
        limit,
        search: search || undefined,
        status: status || undefined,
        branchId: branchId || undefined,
        requestType: requestType || undefined,
      }),
  });

  const docs: StockRequest[] = list.data?.data || [];
  const meta = list.data?.meta || { page: 1, limit, total: docs.length, totalPages: 1 };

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

  const columns: Column<StockRequest>[] = [
    {
      key: 'requestNumber',
      header: 'No. Request',
      stickyLeft: true,
      cell: (d) => (
        <>
          <span className="text-[15px] font-medium whitespace-nowrap">{d.requestNumber}</span>
          <div className="text-xs text-gray-500 dark:text-gray-400">{fmtDate(d.createdAt)}</div>
        </>
      ),
    },
    {
      key: 'outlet',
      header: 'Outlet / Pengaju',
      cell: (d) => (
        <>
          {d.outlet ? `${d.outlet.name} (${d.outlet.code})` : '-'}
          <div className="text-xs text-gray-500 dark:text-gray-400">
            {d.staffName} • {d.requestType === 'EXIT' ? 'Exit' : d.requestType === 'LIMIT' ? 'Limit' : d.requestType || '-'} • {d.customerName || d.memberRef || (d.customerType === 'MEMBER' ? 'Member' : 'User')}
          </div>
        </>
      ),
    },
    {
      key: 'itemCount',
      header: 'Jumlah Produk',
      cell: (d) => d.itemCount ?? d.items?.length ?? '-',
    },
    {
      key: 'status',
      header: 'Status',
      cell: (d) => (
        <>
          {statusBadge(d.status)}
          {d.poNumber && <div className="text-xs text-gray-500 dark:text-gray-400 mt-1">{d.poNumber}</div>}
        </>
      ),
    },
  ];

  return (
    <div className="w-full space-y-4">
      <BreadcrumbHeader
        title="Request Stok"
        subtitle="Periksa & setujui permintaan stok dari outlet — PO dibuat manual di Purchasing"
      />

      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        <StatCard icon={<Clock className="h-5 w-5" />} label="Menunggu diperiksa" value={stats.data?.waiting ?? '…'} />
        <StatCard icon={<Package className="h-5 w-5" />} label="Dalam proses" value={stats.data?.inProgress ?? '…'} />
        <StatCard icon={<CheckCircle className="h-5 w-5" />} label="Diterima bulan ini" value={stats.data?.receivedThisMonth ?? '…'} />
      </div>

      {canApprove && <IntakeLinksCard />}

      <FilterToolbar
        searchValue={search}
        onSearchChange={(v) => {
          setSearch(v);
          setPage(1);
        }}
        searchPlaceholder="Cari no. request, pengaju, atau PO…"
        fields={[
          {
            key: 'status',
            label: 'Status',
            type: 'select',
            options: Object.entries(SR_STATUS_LABEL).map(([value, label]) => ({
              value,
              label: String(label),
            })),
          },
          {
            key: 'requestType',
            label: 'Tipe',
            type: 'select',
            options: [
              { value: 'EXIT', label: 'Exit' },
              { value: 'LIMIT', label: 'Limit' },
            ],
          },
          {
            key: 'branchId',
            label: 'Outlet',
            type: 'select',
            options: (branches as any[]).map((b: any) => ({
              value: b.id,
              label: `${b.name} (${b.code})`,
            })),
          },
        ]}
        values={{ status, requestType, branchId }}
        onFieldChange={(key, v) => {
          if (key === 'status') setStatus(v);
          if (key === 'requestType') setRequestType(v);
          if (key === 'branchId') setBranchId(v);
          setPage(1);
        }}
        onReset={() => {
          setStatus('');
          setRequestType('');
          setBranchId('');
          setPage(1);
        }}
      />

      <div className="hidden lg:block">
        <DataTable
          actionsPosition="left"
          columns={columns}
          data={docs}
          keyExtractor={(d) => d.id}
          isLoading={list.isLoading}
          emptyMessage="Belum ada request stok."
          scrollHeightClass="max-h-[68vh]"
          onRowClick={(d) => setOpenId(d.id)}
          actions={(d) => (
            <button
              type="button"
              title="Lihat Detail"
              onClick={(e) => { e.stopPropagation(); setOpenId(d.id); }}
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            >
              <Eye className="h-4 w-4" />
            </button>
          )}
        />
      </div>

      <MobileRecordCards
        data={docs}
        keyExtractor={(d) => d.id}
        isLoading={list.isLoading}
        emptyMessage="Belum ada request stok."
        emptyIcon={<Package className="w-16 h-16 text-gray-300 dark:text-gray-600" />}
        renderCard={(d) => {
          const typeLabel =
            d.requestType === 'EXIT'
              ? 'Exit'
              : d.requestType === 'LIMIT'
                ? 'Limit'
                : d.requestType || '-';
          return (
            <MobileRecordCard
              icon={<Package className="h-5 w-5" />}
              title={d.requestNumber}
              subtitle={d.outlet ? `${d.outlet.name} (${d.outlet.code})` : '-'}
              status={statusBadge(d.status)}
              meta={[
                { label: 'Pengaju', value: d.staffName },
                { label: 'Tipe', value: typeLabel },
                {
                  label: 'Customer',
                  value:
                    d.customerName ||
                    d.memberRef ||
                    (d.customerType === 'MEMBER' ? 'Member' : 'User'),
                },
                { label: 'Jumlah Produk', value: d.itemCount ?? d.items?.length ?? '-' },
                { label: 'No. PO', value: d.poNumber || '-' },
              ]}
              actions={
                <button
                  type="button"
                  onClick={() => setOpenId(d.id)}
                  title="Lihat Detail"
                  aria-label={`Lihat ${d.requestNumber}`}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg border px-3 text-sm font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                >
                  <Eye className="h-4 w-4" />
                  Lihat Detail
                </button>
              }
              footer={formatDateTimeId(d.createdAt)}
            />
          );
        }}
      />

      {/* Pagination */}
      {!list.isLoading && docs.length > 0 && (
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
            Menampilkan {docs.length} dari{' '}
            <span className="font-medium tabular-nums">{meta.total}</span> request
            <span className="ml-2 text-gray-500 dark:text-gray-400">
              (Halaman {meta.page} dari {meta.totalPages})
            </span>
          </div>
          <div className="flex items-center justify-between gap-1 sm:justify-end">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setPage(page - 1)}
              disabled={page === 1}
            >
              Sebelumnya
            </Button>
            <span className="hidden items-center gap-1 sm:flex">
              {getPageNumbers(meta.page, meta.totalPages).map((n, i) =>
                n === '...' ? (
                  <span key={`e${i}`} className="px-1 text-gray-400 dark:text-gray-500">
                    …
                  </span>
                ) : (
                  <Button
                    key={n}
                    variant={n === meta.page ? 'default' : 'outline'}
                    size="sm"
                    className={n === meta.page ? 'bg-primary text-white' : ''}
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
              disabled={page >= meta.totalPages}
            >
              Selanjutnya
            </Button>
          </div>
        </div>
      )}

      <DetailDrawer id={openId} onClose={() => setOpenId(null)} />
    </div>
  );
}
