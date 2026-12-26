import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { CheckCircle2, Clock, Loader2, Wallet } from 'lucide-react';
import {
  BreadcrumbHeader,
  DataTable,
  FilterToolbar,
  RowsPerPageSelect,
  StatCard,
  StatusDot,
  type Column,
  type StatusTone,
} from '@/components/shared';
import CoaSelect from '@/components/shared/CoaSelect';
import { Badge } from '@/components/ui/badge';
import { useBranchFilter } from '@/components/branch/BranchFilter';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { CurrencyInput } from '@/components/ui/currency-input';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { toNullableNumber } from '@/utils/numberInput';
import { api } from '@/services/api';

interface APRow {
  id: string;
  poNumber: string;
  invoiceNumber?: string | null;
  orderDate?: string;
  dueDate?: string | null;
  supplier?: { id: string; name: string; supplierCode?: string } | null;
  branch?: { id: string; code?: string; name?: string } | null;
  isTransferOutlet?: boolean;
  returnedAmount?: number;
  total: number;
  paid: number;
  remaining: number;
  status: 'unpaid' | 'partial' | 'paid';
}

const PAY_ROLES = ['SUPERADMIN', 'OWNER', 'SPV-FO', 'AO'];

const STATUS_LABELS: Record<APRow['status'], string> = {
  unpaid: 'Belum Lunas',
  partial: 'Sebagian',
  paid: 'Lunas',
};

const STATUS_TONES: Record<APRow['status'], StatusTone> = {
  unpaid: 'bad',
  partial: 'warn',
  paid: 'ok',
};

function getCurrentUserRoles(): string[] {
  try {
    const raw = localStorage.getItem('user');
    if (!raw) return [];
    const user = JSON.parse(raw);
    if (Array.isArray(user?.roles) && user.roles.length > 0) {
      return user.roles
        .map((role: unknown) => {
          if (typeof role === 'string') return role;
          const r = role as { code?: string; role?: { code?: string } };
          return r?.role?.code || r?.code || '';
        })
        .filter(Boolean);
    }
    if (user?.role?.code) return [user.role.code];
  } catch {
    // Ignore malformed local storage
  }
  return [];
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

const formatCurrency = (amount: number) =>
  new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    minimumFractionDigits: 0,
  }).format(amount);

const formatDate = (value?: string | null) =>
  value ? new Date(value).toLocaleDateString('id-ID') : '-';

export default function APList() {
  const queryClient = useQueryClient();
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState<APRow['status'] | ''>('');
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState<10 | 20 | 50 | 100>(20);
  const [selected, setSelected] = useState<APRow | null>(null);
  const [amount, setAmount] = useState<number | null>(null);
  const [coaId, setCoaId] = useState('');
  const [paymentDate, setPaymentDate] = useState(new Date().toISOString().split('T')[0]);
  const [notes, setNotes] = useState('');
  const { branchId, setBranchId } = useBranchFilter();

  const canPay = useMemo(
    () => getCurrentUserRoles().some((role) => PAY_ROLES.includes(role.toUpperCase())),
    [],
  );

  const { data, isLoading } = useQuery({
    queryKey: ['purchasing-ap', branchId],
    queryFn: async () => {
      const res = await api.get('/purchasing/ap', {
        params: { branchId: branchId || undefined },
      });
      return res.data as { data: APRow[]; summary?: { total: number; paid: number; remaining: number } };
    },
  });

  const rows = useMemo(() => {
    const list = data?.data ?? [];
    const q = search.trim().toLowerCase();
    return list.filter((row) => {
      if (status && row.status !== status) return false;
      if (!q) return true;
      return [row.poNumber, row.invoiceNumber, row.supplier?.name]
        .filter(Boolean)
        .some((value) => (value as string).toLowerCase().includes(q));
    });
  }, [data, search, status]);

  const summary = data?.summary ?? {
    total: rows.reduce((s, r) => s + r.total, 0),
    paid: rows.reduce((s, r) => s + r.paid, 0),
    remaining: rows.reduce((s, r) => s + r.remaining, 0),
  };

  const totalPages = Math.max(1, Math.ceil(rows.length / limit));
  const paginatedRows = rows.slice((page - 1) * limit, page * limit);

  const payMutation = useMutation({
    mutationFn: async () => {
      if (!selected) throw new Error('PO belum dipilih');
      if (amount === null || amount <= 0) throw new Error('Jumlah pembayaran harus lebih dari 0');
      if (amount > selected.remaining) throw new Error('Jumlah pembayaran melebihi sisa hutang');
      if (!coaId) throw new Error('Akun Kas/Bank wajib dipilih');
      const res = await api.post(`/purchasing/ap/${selected.id}/payment`, {
        amount,
        coaId,
        paymentDate,
        notes: notes.trim() || undefined,
      });
      return res.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['purchasing-ap'] });
      toast.success('Pembayaran hutang berhasil dicatat');
      setSelected(null);
      setAmount(null);
      setCoaId('');
      setNotes('');
    },
    onError: (error: any) => {
      toast.error(error?.response?.data?.message || error?.message || 'Gagal mencatat pembayaran');
    },
  });

  const openPayment = (row: APRow) => {
    setSelected(row);
    setAmount(toNullableNumber(row.remaining));
    setCoaId('');
    setPaymentDate(new Date().toISOString().split('T')[0]);
    setNotes('');
  };

  const columns: Column<APRow>[] = [
    {
      key: 'poNumber',
      header: 'PO / Invoice',
      stickyLeft: true,
      frozenWidth: 200,
      cell: (row) => (
        <div>
          <div className="flex items-center gap-1.5">
            <span className="font-mono text-sm font-medium">{row.poNumber}</span>
            {row.isTransferOutlet === true && (
              <Badge variant="secondary" className="px-2 py-0 text-[10px] leading-5 font-medium">
                Transfer Outlet
              </Badge>
            )}
          </div>
          <div className="text-xs text-muted-foreground">{row.invoiceNumber || '-'}</div>
          {Number(row.returnedAmount || 0) > 0 && (
            <div className="text-xs text-amber-600 dark:text-amber-400">
              Retur: {formatCurrency(Number(row.returnedAmount))}
            </div>
          )}
        </div>
      ),
    },
    {
      key: 'supplier',
      header: 'Supplier',
      cell: (row) => <span className="text-sm">{row.supplier?.name || '-'}</span>,
    },
    {
      key: 'branch',
      header: 'Outlet',
      cell: (row) => <span className="text-sm">{row.branch?.name || '-'}</span>,
    },
    {
      key: 'dueDate',
      header: 'Jatuh Tempo',
      cell: (row) => (
        <span className="whitespace-nowrap font-mono text-sm tabular-nums text-muted-foreground">
          {formatDate(row.dueDate)}
        </span>
      ),
    },
    {
      key: 'total',
      header: 'Total',
      headerClassName: 'text-right',
      className: 'text-right',
      cell: (row) => (
        <span className="whitespace-nowrap font-mono text-sm tabular-nums text-foreground">
          {formatCurrency(row.total)}
        </span>
      ),
    },
    {
      key: 'paid',
      header: 'Dibayar',
      headerClassName: 'text-right',
      className: 'text-right',
      cell: (row) => (
        <span className="whitespace-nowrap font-mono text-sm tabular-nums text-foreground">
          {formatCurrency(row.paid)}
        </span>
      ),
    },
    {
      key: 'remaining',
      header: 'Sisa',
      headerClassName: 'text-right',
      className: 'text-right',
      cell: (row) => (
        <span className="whitespace-nowrap font-mono text-sm font-semibold tabular-nums text-foreground">
          {formatCurrency(row.remaining)}
        </span>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      cell: (row) => (
        <StatusDot tone={STATUS_TONES[row.status]}>{STATUS_LABELS[row.status]}</StatusDot>
      ),
    },
  ];

  const renderActions = (row: APRow) => (
    <button
      type="button"
      title={canPay ? 'Bayar Hutang' : 'Tidak memiliki akses pembayaran'}
      aria-label={`Bayar ${row.poNumber}`}
      disabled={!canPay || row.remaining <= 0}
      onClick={() => openPayment(row)}
      className="inline-flex h-8 w-8 items-center justify-center rounded-lg border text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:opacity-40"
    >
      <Wallet className="h-4 w-4" />
    </button>
  );

  return (
    <div className="w-full space-y-3">
      <BreadcrumbHeader title="Hutang" subtitle="Daftar hutang supplier dan pembayaran" />

      {/* Summary Cards */}
      <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
        <StatCard
          icon={<Wallet className="h-5 w-5" />}
          label="Total Hutang"
          value={isLoading ? '-' : formatCurrency(summary.total)}
        />
        <StatCard
          icon={<CheckCircle2 className="h-5 w-5" />}
          label="Sudah Dibayar"
          value={isLoading ? '-' : formatCurrency(summary.paid)}
        />
        <StatCard
          icon={<Clock className="h-5 w-5" />}
          label="Sisa Hutang"
          value={isLoading ? '-' : formatCurrency(summary.remaining)}
        />
      </div>

      <FilterToolbar
        searchValue={search}
        onSearchChange={(value) => {
          setSearch(value);
          setPage(1);
        }}
        searchPlaceholder="Cari PO / invoice / supplier..."
        branchFilter={{
          value: branchId,
          onChange: (value) => {
            setBranchId(value);
            setPage(1);
          },
          allowAll: true,
        }}
        fields={[
          {
            key: 'status',
            label: 'Status',
            type: 'select',
            options: [
              { value: 'unpaid', label: 'Belum Lunas' },
              { value: 'partial', label: 'Sebagian' },
              { value: 'paid', label: 'Lunas' },
            ],
          },
        ]}
        values={{ status }}
        onFieldChange={(key, value) => {
          if (key === 'status') {
            setStatus(value as APRow['status'] | '');
            setPage(1);
          }
        }}
        onReset={() => {
          setStatus('');
          setBranchId('');
          setPage(1);
        }}
      />

      {/* Desktop table (>=md). Mobile uses compact cards below. */}
      <div className="hidden md:block">
        <DataTable
          actionsPosition="left"
          actionsWidth={64}
          scrollHeightClass="max-h-[68vh]"
          columns={columns}
          data={paginatedRows}
          keyExtractor={(row) => row.id}
          isLoading={isLoading}
          emptyMessage="Tidak ada hutang pembelian"
          emptyIcon={<Wallet className="h-16 w-16 text-muted-foreground" />}
          actions={renderActions}
        />
      </div>

      {/* Mobile cards (<md) */}
      <div className="md:hidden">
        {isLoading ? (
          <div className="space-y-3" aria-label="Memuat daftar hutang">
            {[0, 1, 2].map((i) => (
              <div
                key={i}
                className="animate-pulse rounded-xl border border-border bg-card p-4"
              >
                <div className="mb-2 h-4 w-2/3 rounded bg-muted" />
                <div className="h-3 w-1/3 rounded bg-muted" />
                <div className="mt-3 h-4 w-1/4 rounded bg-muted" />
              </div>
            ))}
          </div>
        ) : paginatedRows.length === 0 ? (
          <div className="flex flex-col items-center gap-2 rounded-xl border border-border bg-card px-4 py-10 text-center">
            <Wallet className="h-10 w-10 text-muted-foreground" />
            <p className="text-sm font-medium text-muted-foreground">
              Tidak ada hutang pembelian
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {paginatedRows.map((row) => (
              <article
                key={row.id}
                className="flex min-w-0 flex-col gap-2.5 rounded-xl border border-border bg-card p-4 shadow-sm"
              >
                <div className="flex min-w-0 items-center justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2.5">
                    <button
                      type="button"
                      title={canPay ? 'Bayar Hutang' : 'Tidak memiliki akses pembayaran'}
                      aria-label={`Bayar ${row.poNumber}`}
                      disabled={!canPay || row.remaining <= 0}
                      onClick={() => openPayment(row)}
                      className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:opacity-40"
                    >
                      <Wallet className="h-4 w-4" />
                    </button>
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <p className="truncate font-mono text-sm font-medium text-foreground">
                          {row.poNumber}
                        </p>
                        {row.isTransferOutlet === true && (
                          <Badge
                            variant="secondary"
                            className="shrink-0 px-2 py-0 text-[10px] leading-5 font-medium"
                          >
                            Transfer Outlet
                          </Badge>
                        )}
                      </div>
                      <p className="truncate text-xs text-muted-foreground">
                        {row.invoiceNumber || '-'}
                      </p>
                      {Number(row.returnedAmount || 0) > 0 && (
                        <p className="truncate text-xs text-amber-600 dark:text-amber-400">
                          Retur: {formatCurrency(Number(row.returnedAmount))}
                        </p>
                      )}
                    </div>
                  </div>
                  <StatusDot tone={STATUS_TONES[row.status]}>
                    {STATUS_LABELS[row.status]}
                  </StatusDot>
                </div>
                <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
                  <span className="truncate">
                    {[row.supplier?.name, row.branch?.name].filter(Boolean).join(' · ') || '-'}
                  </span>
                  <span className="shrink-0 font-mono tabular-nums">
                    {formatDate(row.dueDate)}
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-2 border-t border-border pt-2">
                  <div>
                    <p className="text-xs text-muted-foreground">Total</p>
                    <p className="font-mono text-xs tabular-nums text-foreground">
                      {formatCurrency(row.total)}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-muted-foreground">Dibayar</p>
                    <p className="font-mono text-xs tabular-nums text-foreground">
                      {formatCurrency(row.paid)}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-muted-foreground">Sisa</p>
                    <p className="font-mono text-xs font-semibold tabular-nums text-foreground">
                      {formatCurrency(row.remaining)}
                    </p>
                  </div>
                </div>
              </article>
            ))}
          </div>
        )}
      </div>

      {!isLoading && rows.length > 0 && (
        <div className="flex flex-col gap-3 rounded-xl border border-border bg-card px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <RowsPerPageSelect
            value={limit}
            options={[10, 20, 50, 100]}
            onChange={(value) => {
              setLimit(value as 10 | 20 | 50 | 100);
              setPage(1);
            }}
          />
          <div className="text-center text-sm text-muted-foreground sm:text-left">
            Menampilkan {paginatedRows.length} dari{' '}
            <span className="font-medium tabular-nums text-foreground">{rows.length}</span>{' '}
            hutang
            <span className="ml-2">
              (Halaman {page} dari {totalPages})
            </span>
          </div>
          <div className="flex items-center justify-between gap-1 sm:justify-end">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setPage(page - 1)}
              disabled={page <= 1}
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
                    onClick={() => setPage(n)}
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
              onClick={() => setPage(page + 1)}
              disabled={page >= totalPages}
            >
              Selanjutnya
            </Button>
          </div>
        </div>
      )}

      <Dialog open={!!selected} onOpenChange={(open) => !open && setSelected(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Pembayaran Hutang</DialogTitle>
            <DialogDescription>
              {selected?.poNumber} — sisa {formatCurrency(selected?.remaining ?? 0)}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1">
              <Label htmlFor="ap-amount">Jumlah</Label>
              <CurrencyInput
                id="ap-amount"
                value={amount}
                onValueChange={setAmount}
                placeholder="0"
              />
            </div>
            <div className="space-y-1">
              <Label>Akun Kas/Bank</Label>
              <CoaSelect
                allowedAccountTypes={['ASSET']}
                accountSubType="Kas/Bank"
                value={coaId}
                onChange={setCoaId}
                placeholder="Pilih akun Kas/Bank…"
                selectSize="sm"
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="ap-date">Tanggal Bayar</Label>
              <Input
                id="ap-date"
                type="date"
                value={paymentDate}
                onChange={(e) => setPaymentDate(e.target.value)}
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="ap-notes">Catatan</Label>
              <Input
                id="ap-notes"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Opsional"
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setSelected(null)}>
              Batal
            </Button>
            <Button onClick={() => payMutation.mutate()} disabled={payMutation.isPending}>
              {payMutation.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
              Simpan Pembayaran
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
