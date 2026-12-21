import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowRightLeft, Eye, Loader2, Plus, RotateCcw } from 'lucide-react';
import { toast } from 'sonner';
import {
  financeService,
  type CashTransfer,
  type CreateCashTransferDto,
} from '@/services/finance.service';
import CoaSelect from '@/components/shared/CoaSelect';
import {
  BreadcrumbHeader,
  DataTable,
  FilterToolbar,
  RowsPerPageSelect,
  type Column,
} from '@/components/shared';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { cn } from '@/lib/utils';

interface CreateFormState {
  transfer_date: string;
  from_account_id: string;
  to_account_id: string;
  amount: string;
  description: string;
  notes: string;
}

interface ReverseFormState {
  reverse_date: string;
  reason: string;
}

type CashTransferListMeta = {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
};

function todayIso(): string {
  return new Date().toISOString().split('T')[0];
}

function emptyCreateForm(): CreateFormState {
  return {
    transfer_date: todayIso(),
    from_account_id: '',
    to_account_id: '',
    amount: '',
    description: '',
    notes: '',
  };
}

function getErrorMessage(error: unknown, fallback: string): string {
  if (error && typeof error === 'object') {
    const err = error as {
      response?: { data?: { message?: unknown; error?: unknown } };
      message?: unknown;
    };
    const raw = err.response?.data?.message ?? err.response?.data?.error ?? err.message;
    if (Array.isArray(raw)) {
      const joined = raw
        .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
        .join(', ');
      if (joined) return joined;
    } else if (typeof raw === 'string' && raw.trim()) {
      return raw;
    }
  }
  return fallback;
}

function formatRupiah(amount?: number | string | null): string {
  const value = Number(amount ?? 0);
  return `Rp ${new Intl.NumberFormat('id-ID', { maximumFractionDigits: 0 }).format(
    Number.isFinite(value) ? value : 0,
  )}`;
}

function formatDateDDMMYYYY(value?: string | null): string {
  if (!value) return '-';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '-';
  const day = String(date.getDate()).padStart(2, '0');
  const month = String(date.getMonth() + 1).padStart(2, '0');
  return `${day}-${month}-${date.getFullYear()}`;
}

function formatAccount(account: CashTransfer['fromAccount']): string {
  if (!account) return '-';
  return `${account.code} — ${account.name}`;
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

function StatusBadge({ status }: { status: string }) {
  const normalized = status?.toLowerCase();
  const isPosted = normalized === 'posted';
  const isReversed = normalized === 'reversed';
  return (
    <Badge
      variant="outline"
      className={cn(
        'font-medium capitalize',
        isPosted &&
          'border-green-200 bg-green-50 text-green-700 dark:border-green-800 dark:bg-green-950/50 dark:text-green-300',
        isReversed &&
          'border-red-200 bg-red-50 text-red-700 dark:border-red-800 dark:bg-red-950/50 dark:text-red-300',
      )}
    >
      {normalized || status}
    </Badge>
  );
}

export default function CashTransferList() {
  const queryClient = useQueryClient();
  const [searchInput, setSearchInput] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState<10 | 20 | 50 | 100>(20);

  const [createOpen, setCreateOpen] = useState(false);
  const [createForm, setCreateForm] = useState<CreateFormState>(emptyCreateForm);

  const [reversingTransfer, setReversingTransfer] = useState<CashTransfer | null>(null);
  const [reverseForm, setReverseForm] = useState<ReverseFormState>({
    reverse_date: todayIso(),
    reason: '',
  });

  const { data, isLoading, error } = useQuery({
    queryKey: ['cash-transfers', searchInput, startDate, endDate, page, limit],
    queryFn: () =>
      financeService.getCashTransfers({
        search: searchInput.trim() || undefined,
        startDate: startDate || undefined,
        endDate: endDate || undefined,
        page,
        limit,
      }),
  });

  const { data: accounts } = useQuery({
    queryKey: ['chart-of-accounts'],
    queryFn: () => financeService.getChartOfAccounts(),
  });

  const kasBankAccounts = useMemo(
    () =>
      (accounts ?? []).filter(
        (account) =>
          account.accountType === 'ASSET' &&
          !account.isHeader &&
          account.isActive &&
          (account.accountSubType === 'Kas/Bank' ||
            account.code.startsWith('1101') ||
            account.code.startsWith('1102')),
      ),
    [accounts],
  );

  const createMutation = useMutation({
    mutationFn: (payload: CreateCashTransferDto) => financeService.createCashTransfer(payload),
    onSuccess: () => {
      toast.success('Transfer Kas/Bank berhasil dibuat');
      queryClient.invalidateQueries({ queryKey: ['cash-transfers'] });
      queryClient.invalidateQueries({ queryKey: ['journal-entries'] });
      setCreateOpen(false);
      setCreateForm(emptyCreateForm());
    },
    onError: (err) => {
      toast.error(getErrorMessage(err, 'Gagal membuat transfer Kas/Bank'));
    },
  });

  const reverseMutation = useMutation({
    mutationFn: (payload: { id: string; data: { reverse_date: string; reason: string } }) =>
      financeService.reverseCashTransfer(payload.id, payload.data),
    onSuccess: () => {
      toast.success('Transfer Kas/Bank berhasil di-reverse');
      queryClient.invalidateQueries({ queryKey: ['cash-transfers'] });
      queryClient.invalidateQueries({ queryKey: ['journal-entries'] });
      setReversingTransfer(null);
    },
    onError: (err) => {
      toast.error(getErrorMessage(err, 'Gagal me-reverse transfer Kas/Bank'));
    },
  });

  const transfers: CashTransfer[] = data?.data ?? [];
  const meta = data?.meta as Partial<CashTransferListMeta> | undefined;
  const pagination: CashTransferListMeta = {
    page: Number(meta?.page ?? page),
    limit: Number(meta?.limit ?? limit),
    total: Number(meta?.total ?? 0),
    totalPages: Math.max(1, Number(meta?.totalPages ?? 1)),
  };

  const canSubmitCreate =
    Boolean(createForm.transfer_date) &&
    Boolean(createForm.from_account_id) &&
    Boolean(createForm.to_account_id) &&
    createForm.from_account_id !== createForm.to_account_id &&
    Number(createForm.amount) > 0 &&
    createForm.description.trim().length > 0;

  const submitCreate = () => {
    if (!canSubmitCreate || createMutation.isPending) return;
    createMutation.mutate({
      transfer_date: createForm.transfer_date,
      from_account_id: createForm.from_account_id,
      to_account_id: createForm.to_account_id,
      amount: Number(createForm.amount),
      description: createForm.description.trim(),
      notes: createForm.notes.trim() || undefined,
    });
  };

  const openReverseDialog = (transfer: CashTransfer) => {
    setReversingTransfer(transfer);
    setReverseForm({ reverse_date: todayIso(), reason: '' });
  };

  const submitReverse = () => {
    if (!reversingTransfer || reverseMutation.isPending) return;
    const reason = reverseForm.reason.trim();
    if (!reverseForm.reverse_date || !reason) return;
    reverseMutation.mutate({
      id: reversingTransfer.id,
      data: { reverse_date: reverseForm.reverse_date, reason },
    });
  };

  const columns: Column<CashTransfer>[] = [
    {
      key: 'entryNumber',
      header: 'No. Transfer',
      stickyLeft: true,
      frozenWidth: 190,
      cell: (transfer) => (
        <Link
          to={`/finance/journal/${transfer.journalEntryId}`}
          className="font-mono text-sm font-medium tabular-nums text-primary hover:underline"
        >
          {transfer.entryNumber}
        </Link>
      ),
    },
    {
      key: 'transferDate',
      header: 'Tanggal',
      cell: (transfer) => (
        <span className="whitespace-nowrap font-mono text-sm tabular-nums text-muted-foreground">
          {formatDateDDMMYYYY(transfer.transferDate)}
        </span>
      ),
    },
    {
      key: 'fromAccount',
      header: 'Dari Akun',
      cell: (transfer) => (
        <span className="whitespace-nowrap text-sm">{formatAccount(transfer.fromAccount)}</span>
      ),
    },
    {
      key: 'toAccount',
      header: 'Ke Akun',
      cell: (transfer) => (
        <span className="whitespace-nowrap text-sm">{formatAccount(transfer.toAccount)}</span>
      ),
    },
    {
      key: 'amount',
      header: 'Nominal',
      className: 'text-right',
      headerClassName: 'text-right',
      cell: (transfer) => (
        <span className="whitespace-nowrap font-mono text-sm font-medium tabular-nums">
          {formatRupiah(transfer.amount)}
        </span>
      ),
    },
    {
      key: 'description',
      header: 'Keterangan',
      cell: (transfer) => (
        <span
          className="block max-w-[220px] truncate text-sm text-muted-foreground"
          title={transfer.description}
        >
          {transfer.description || '-'}
        </span>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      cell: (transfer) => (
        <span className="whitespace-nowrap">
          <StatusBadge status={transfer.status} />
        </span>
      ),
    },
  ];

  const renderActions = (transfer: CashTransfer) => (
    <>
      <Link
        to={`/finance/journal/${transfer.journalEntryId}`}
        title="Lihat Jurnal"
        aria-label={`Lihat Jurnal ${transfer.entryNumber}`}
        className="inline-flex h-8 w-8 items-center justify-center rounded-lg border text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
      >
        <Eye className="h-4 w-4" />
      </Link>
      {transfer.status?.toLowerCase() === 'posted' && (
        <Button
          type="button"
          variant="outline"
          size="icon"
          title="Reverse Transfer"
          aria-label={`Reverse Transfer ${transfer.entryNumber}`}
          className="h-8 w-8 rounded-lg border text-muted-foreground hover:bg-muted hover:text-foreground"
          onClick={() => openReverseDialog(transfer)}
        >
          <RotateCcw className="h-4 w-4" />
        </Button>
      )}
    </>
  );

  return (
    <div className="w-full space-y-3">
      <BreadcrumbHeader
        title="Transfer Kas/Bank"
        subtitle="Transfer dana antar akun Kas dan Bank"
      >
        <Button
          type="button"
          onClick={() => {
            setCreateForm(emptyCreateForm());
            setCreateOpen(true);
          }}
          className="gap-2"
        >
          <Plus className="h-4 w-4" />
          Buat Transfer
        </Button>
      </BreadcrumbHeader>

      <FilterToolbar
        searchValue={searchInput}
        onSearchChange={(value) => {
          setSearchInput(value);
          setPage(1);
        }}
        searchPlaceholder="Cari no. transfer, akun, keterangan..."
        fields={[{ key: 'transferDate', label: 'Tanggal Transfer', type: 'date-range' }]}
        values={{ transferDateFrom: startDate, transferDateTo: endDate }}
        onFieldChange={(key, value) => {
          if (key === 'transferDateFrom') setStartDate(value);
          if (key === 'transferDateTo') setEndDate(value);
          setPage(1);
        }}
        onReset={() => {
          setStartDate('');
          setEndDate('');
          setPage(1);
        }}
      />

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-800 dark:border-red-900 dark:bg-red-950/50 dark:text-red-200">
          {getErrorMessage(error, 'Gagal memuat daftar transfer Kas/Bank')}
        </div>
      )}

      {/* Desktop table (>=md). Mobile uses compact cards below. */}
      <div className="hidden md:block">
        <DataTable
          actionsPosition="left"
          actionsWidth={96}
          scrollHeightClass="max-h-[68vh]"
          columns={columns}
          data={transfers}
          keyExtractor={(row) => row.id}
          isLoading={isLoading}
          emptyMessage="Belum ada transfer kas/bank"
          emptyIcon={<ArrowRightLeft className="h-16 w-16 text-muted-foreground" />}
          actions={renderActions}
        />
      </div>

      {/* Mobile cards (<md) */}
      <div className="md:hidden">
        {isLoading ? (
          <div className="space-y-3" aria-label="Memuat daftar transfer kas/bank">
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
        ) : transfers.length === 0 ? (
          <div className="flex flex-col items-center gap-2 rounded-xl border border-border bg-card px-4 py-10 text-center">
            <ArrowRightLeft className="h-10 w-10 text-muted-foreground" />
            <p className="text-sm font-medium text-muted-foreground">
              Belum ada transfer kas/bank
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {transfers.map((transfer) => (
              <article
                key={transfer.id}
                className="flex min-w-0 flex-col gap-2.5 rounded-xl border border-border bg-card p-4 shadow-sm"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2.5">
                    <Link
                      to={`/finance/journal/${transfer.journalEntryId}`}
                      title="Lihat Jurnal"
                      aria-label={`Lihat Jurnal ${transfer.entryNumber}`}
                      className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                    >
                      <Eye className="h-4 w-4" />
                    </Link>
                    {transfer.status?.toLowerCase() === 'posted' && (
                      <Button
                        type="button"
                        variant="outline"
                        size="icon"
                        title="Reverse Transfer"
                        aria-label={`Reverse Transfer ${transfer.entryNumber}`}
                        className="h-8 w-8 shrink-0 rounded-lg border text-muted-foreground hover:bg-muted hover:text-foreground"
                        onClick={() => openReverseDialog(transfer)}
                      >
                        <RotateCcw className="h-4 w-4" />
                      </Button>
                    )}
                    <Link
                      to={`/finance/journal/${transfer.journalEntryId}`}
                      className="truncate font-mono text-sm font-medium tabular-nums text-primary hover:underline"
                    >
                      {transfer.entryNumber}
                    </Link>
                  </div>
                  <StatusBadge status={transfer.status} />
                </div>
                <div className="flex items-baseline justify-between gap-2">
                  <span className="font-mono text-lg font-semibold tabular-nums text-foreground">
                    {formatRupiah(transfer.amount)}
                  </span>
                  <span className="shrink-0 font-mono text-xs tabular-nums text-muted-foreground">
                    {formatDateDDMMYYYY(transfer.transferDate)}
                  </span>
                </div>
                <p
                  className="truncate text-sm text-muted-foreground"
                  title={transfer.description}
                >
                  {transfer.description || '-'}
                </p>
                <p className="truncate border-t border-border pt-2 text-xs text-muted-foreground">
                  {formatAccount(transfer.fromAccount)} → {formatAccount(transfer.toAccount)}
                </p>
              </article>
            ))}
          </div>
        )}
      </div>

      {!isLoading && transfers.length > 0 && (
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
            Menampilkan {transfers.length} dari{' '}
            <span className="font-medium tabular-nums text-foreground">
              {pagination.total}
            </span>{' '}
            transfer
            <span className="ml-2">
              (Halaman {pagination.page} dari {pagination.totalPages})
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
              {getPageNumbers(pagination.page, pagination.totalPages).map((n, i) =>
                n === '...' ? (
                  <span key={`ellipsis-${i}`} className="px-1 text-muted-foreground">
                    …
                  </span>
                ) : (
                  <Button
                    key={n}
                    type="button"
                    variant={n === pagination.page ? 'default' : 'outline'}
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
              disabled={page >= pagination.totalPages}
            >
              Selanjutnya
            </Button>
          </div>
        </div>
      )}

      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Buat Transfer Kas/Bank</DialogTitle>
            <DialogDescription>
              Transfer dana antar akun Kas dan Bank. Jurnal akan dibuat otomatis.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label htmlFor="transfer-date" className="mb-1.5 block text-xs font-medium">
                  Tanggal Transfer
                </Label>
                <Input
                  id="transfer-date"
                  type="date"
                  value={createForm.transfer_date}
                  onChange={(e) =>
                    setCreateForm((prev) => ({ ...prev, transfer_date: e.target.value }))
                  }
                  className="h-9"
                />
              </div>
              <div>
                <Label htmlFor="transfer-amount" className="mb-1.5 block text-xs font-medium">
                  Nominal
                </Label>
                <Input
                  id="transfer-amount"
                  type="number"
                  min={1}
                  step="1"
                  value={createForm.amount}
                  onChange={(e) =>
                    setCreateForm((prev) => ({ ...prev, amount: e.target.value }))
                  }
                  placeholder="0"
                  className="h-9 text-right font-mono tabular-nums"
                />
              </div>
            </div>
            <div>
              <Label className="mb-1.5 block text-xs font-medium">Dari Akun Kas/Bank</Label>
              <CoaSelect
                accounts={kasBankAccounts}
                value={createForm.from_account_id}
                onChange={(value) =>
                  setCreateForm((prev) => ({
                    ...prev,
                    from_account_id: value,
                    to_account_id: prev.to_account_id === value ? '' : prev.to_account_id,
                  }))
                }
                placeholder="Pilih akun kas/bank asal"
              />
            </div>
            <div>
              <Label className="mb-1.5 block text-xs font-medium">Ke Akun Kas/Bank</Label>
              <CoaSelect
                accounts={kasBankAccounts.filter((a) => a.id !== createForm.from_account_id)}
                value={createForm.to_account_id}
                onChange={(value) =>
                  setCreateForm((prev) => ({ ...prev, to_account_id: value }))
                }
                placeholder="Pilih akun kas/bank tujuan"
              />
            </div>
            <div>
              <Label htmlFor="transfer-description" className="mb-1.5 block text-xs font-medium">
                Keterangan
              </Label>
              <Input
                id="transfer-description"
                value={createForm.description}
                onChange={(e) =>
                  setCreateForm((prev) => ({ ...prev, description: e.target.value }))
                }
                placeholder="Keterangan transfer"
                className="h-9"
              />
            </div>
            <div>
              <Label htmlFor="transfer-notes" className="mb-1.5 block text-xs font-medium">
                Catatan
              </Label>
              <Textarea
                id="transfer-notes"
                value={createForm.notes}
                onChange={(e) => setCreateForm((prev) => ({ ...prev, notes: e.target.value }))}
                placeholder="Catatan tambahan (opsional)"
                rows={2}
              />
            </div>
          </div>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setCreateOpen(false)}
              disabled={createMutation.isPending}
            >
              Batal
            </Button>
            <Button
              type="button"
              onClick={submitCreate}
              disabled={!canSubmitCreate || createMutation.isPending}
            >
              {createMutation.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
              Simpan
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={Boolean(reversingTransfer)}
        onOpenChange={(open) => {
          if (!open) setReversingTransfer(null);
        }}
      >
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Reverse Transfer</DialogTitle>
            <DialogDescription>
              Reverse transfer {reversingTransfer?.entryNumber}. Jurnal koreksi akan dibuat otomatis.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div>
              <Label htmlFor="reverse-date" className="mb-1.5 block text-xs font-medium">
                Tanggal Reverse
              </Label>
              <Input
                id="reverse-date"
                type="date"
                value={reverseForm.reverse_date}
                onChange={(e) =>
                  setReverseForm((prev) => ({ ...prev, reverse_date: e.target.value }))
                }
                className="h-9"
              />
            </div>
            <div>
              <Label htmlFor="reverse-reason" className="mb-1.5 block text-xs font-medium">
                Alasan
              </Label>
              <Textarea
                id="reverse-reason"
                value={reverseForm.reason}
                onChange={(e) => setReverseForm((prev) => ({ ...prev, reason: e.target.value }))}
                placeholder="Alasan reverse"
                rows={2}
              />
            </div>
          </div>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setReversingTransfer(null)}
              disabled={reverseMutation.isPending}
            >
              Batal
            </Button>
            <Button
              type="button"
              variant="destructive"
              onClick={submitReverse}
              disabled={
                !reverseForm.reverse_date ||
                !reverseForm.reason.trim() ||
                reverseMutation.isPending
              }
            >
              {reverseMutation.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
              Reverse
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
