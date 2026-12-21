import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Eye, Loader2, Plus, RotateCcw } from 'lucide-react';
import { toast } from 'sonner';
import {
  financeService,
  type CashTransfer,
  type CreateCashTransferDto,
} from '@/services/finance.service';
import CoaSelect from '@/components/shared/CoaSelect';
import { BreadcrumbHeader, FilterToolbar } from '@/components/shared';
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
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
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

const PAGE_SIZE = 20;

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

  const [createOpen, setCreateOpen] = useState(false);
  const [createForm, setCreateForm] = useState<CreateFormState>(emptyCreateForm);

  const [reversingTransfer, setReversingTransfer] = useState<CashTransfer | null>(null);
  const [reverseForm, setReverseForm] = useState<ReverseFormState>({
    reverse_date: todayIso(),
    reason: '',
  });

  const { data, isLoading, error } = useQuery({
    queryKey: ['cash-transfers', searchInput, startDate, endDate, page],
    queryFn: () =>
      financeService.getCashTransfers({
        search: searchInput.trim() || undefined,
        startDate: startDate || undefined,
        endDate: endDate || undefined,
        page,
        limit: PAGE_SIZE,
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

  const transfers = data?.data ?? [];
  const totalPages = Math.max(1, Number(data?.meta?.totalPages ?? 1));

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

      <div className="rounded-md border border-border bg-card">
        <Table wrapperClassName="max-h-[68vh]">
          <TableHeader>
            <TableRow>
              <TableHead className="sticky top-0 z-10 bg-card">No. Transfer</TableHead>
              <TableHead className="sticky top-0 z-10 bg-card">Tanggal</TableHead>
              <TableHead className="sticky top-0 z-10 bg-card">Dari Akun</TableHead>
              <TableHead className="sticky top-0 z-10 bg-card">Ke Akun</TableHead>
              <TableHead className="sticky top-0 z-10 bg-card text-right">Nominal</TableHead>
              <TableHead className="sticky top-0 z-10 bg-card">Keterangan</TableHead>
              <TableHead className="sticky top-0 z-10 bg-card">Status</TableHead>
              <TableHead className="sticky top-0 z-10 bg-card text-right">Aksi</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {isLoading ? (
              <TableRow>
                <TableCell colSpan={8} className="py-10 text-center">
                  <Loader2 className="mx-auto mb-2 h-6 w-6 animate-spin text-muted-foreground" />
                  <span className="text-sm text-muted-foreground">Memuat transfer...</span>
                </TableCell>
              </TableRow>
            ) : transfers.length === 0 ? (
              <TableRow>
                <TableCell colSpan={8} className="py-10 text-center text-sm text-muted-foreground">
                  Tidak ada transfer Kas/Bank ditemukan
                </TableCell>
              </TableRow>
            ) : (
              transfers.map((transfer) => (
                <TableRow key={transfer.id}>
                  <TableCell className="whitespace-nowrap font-mono text-sm font-medium tabular-nums text-primary">
                    {transfer.entryNumber}
                  </TableCell>
                  <TableCell className="whitespace-nowrap font-mono text-sm tabular-nums text-muted-foreground">
                    {formatDateDDMMYYYY(transfer.transferDate)}
                  </TableCell>
                  <TableCell className="whitespace-nowrap text-sm">
                    {formatAccount(transfer.fromAccount)}
                  </TableCell>
                  <TableCell className="whitespace-nowrap text-sm">
                    {formatAccount(transfer.toAccount)}
                  </TableCell>
                  <TableCell className="whitespace-nowrap text-right font-mono text-sm font-medium tabular-nums">
                    {formatRupiah(transfer.amount)}
                  </TableCell>
                  <TableCell>
                    <span
                      className="block max-w-[220px] truncate text-sm text-muted-foreground"
                      title={transfer.description}
                    >
                      {transfer.description || '-'}
                    </span>
                  </TableCell>
                  <TableCell className="whitespace-nowrap">
                    <StatusBadge status={transfer.status} />
                  </TableCell>
                  <TableCell className="whitespace-nowrap">
                    <div className="flex items-center justify-end gap-1.5">
                      <Button
                        asChild
                        variant="outline"
                        size="sm"
                        className="h-7 gap-1 px-2 text-xs"
                      >
                        <Link
                          to={`/finance/journal/${transfer.journalEntryId}`}
                          title="Lihat Jurnal"
                        >
                          <Eye className="h-3.5 w-3.5" />
                          Jurnal
                        </Link>
                      </Button>
                      {transfer.status?.toLowerCase() === 'posted' && (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className="h-7 gap-1 px-2 text-xs text-destructive hover:text-destructive"
                          onClick={() => openReverseDialog(transfer)}
                        >
                          <RotateCcw className="h-3.5 w-3.5" />
                          Reverse
                        </Button>
                      )}
                    </div>
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>

      {!isLoading && (page > 1 || totalPages > 1) && (
        <div className="flex items-center justify-end gap-2 text-xs text-muted-foreground">
          <span>
            Halaman {page} dari {totalPages}
          </span>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-7 px-2 text-xs"
            onClick={() => setPage((p) => Math.max(1, p - 1))}
            disabled={page <= 1}
          >
            Sebelumnya
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-7 px-2 text-xs"
            onClick={() => setPage((p) => p + 1)}
            disabled={page >= totalPages}
          >
            Selanjutnya
          </Button>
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
