import { useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  ArrowRightLeft,
  Eye,
  Loader2,
  Paperclip,
  Plus,
  RotateCcw,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  financeService,
  type CashTransfer,
  type CreateCashTransferDto,
} from '@/services/finance.service';
import { useBranchFilter } from '@/components/branch/BranchFilter';
import CoaSelect from '@/components/shared/CoaSelect';
import {
  BreadcrumbHeader,
  DataTable,
  FilterToolbar,
  RowsPerPageSelect,
  StatusDot,
  type Column,
} from '@/components/shared';
import { Button } from '@/components/ui/button';
import { CurrencyInput } from '@/components/ui/currency-input';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { FormSelect } from '@/components/ui/form-select';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';

const ALLOWED_ATTACHMENT_TYPES: string[] = [
  'image/jpeg',
  'image/png',
  'application/pdf',
];
const MAX_ATTACHMENT_SIZE = 5 * 1024 * 1024;

interface CreateFormState {
  transfer_date: string;
  branch_id: string;
  from_account_id: string;
  to_account_id: string;
  amount: number | null;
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

function emptyCreateForm(branchId = ''): CreateFormState {
  return {
    transfer_date: todayIso(),
    branch_id: branchId,
    from_account_id: '',
    to_account_id: '',
    amount: null,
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

function formatBalanceRange(
  before?: number | null,
  after?: number | null,
): string {
  if ((before === null || before === undefined) && (after === null || after === undefined)) {
    return '—';
  }
  return `${before === null || before === undefined ? '—' : formatRupiah(before)} → ${
    after === null || after === undefined ? '—' : formatRupiah(after)
  }`;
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
  const tone = normalized === 'posted' ? 'ok' : normalized === 'reversed' ? 'bad' : 'off';
  return (
    <StatusDot tone={tone} className="capitalize">
      {normalized || status}
    </StatusDot>
  );
}

export default function CashTransferList() {
  const queryClient = useQueryClient();
  const [searchInput, setSearchInput] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState<10 | 20 | 50 | 100>(20);

  const {
    branchId: activeBranchId,
    setBranchId,
    branches,
    isLocked: branchLocked,
  } = useBranchFilter({
    defaultAll: false,
  });

  const [createOpen, setCreateOpen] = useState(false);
  const [createForm, setCreateForm] = useState<CreateFormState>(() => emptyCreateForm());
  const [attachmentFile, setAttachmentFile] = useState<File | null>(null);
  const [attachmentError, setAttachmentError] = useState<string | null>(null);
  const attachmentInputRef = useRef<HTMLInputElement>(null);

  const [reversingTransfer, setReversingTransfer] = useState<CashTransfer | null>(null);
  const [reverseForm, setReverseForm] = useState<ReverseFormState>({
    reverse_date: todayIso(),
    reason: '',
  });

  const { data, isLoading, error } = useQuery({
    queryKey: [
      'cash-transfers',
      activeBranchId,
      searchInput,
      startDate,
      endDate,
      page,
      limit,
    ],
    queryFn: () =>
      financeService.getCashTransfers({
        search: searchInput.trim() || undefined,
        startDate: startDate || undefined,
        endDate: endDate || undefined,
        branchId: activeBranchId || undefined,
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

  useEffect(() => {
    if (!createOpen || createForm.branch_id) return;
    if (branches.length === 0) return;
    const fallbackBranchId =
      branches.length === 1 ? branches[0].id : activeBranchId || branches[0].id;
    setCreateForm((prev) =>
      prev.branch_id ? prev : { ...prev, branch_id: fallbackBranchId },
    );
  }, [createOpen, createForm.branch_id, branches, activeBranchId]);

  const previewBranchId = createForm.branch_id || activeBranchId || undefined;
  const canPreviewBalance = createOpen && Boolean(createForm.transfer_date);

  const fromBalanceQuery = useQuery({
    queryKey: [
      'cash-transfer-balance-preview',
      createForm.from_account_id,
      createForm.transfer_date,
      previewBranchId,
    ],
    queryFn: () =>
      financeService.getCashTransferBalancePreview({
        accountId: createForm.from_account_id,
        asOfDate: createForm.transfer_date,
        branchId: previewBranchId,
      }),
    enabled: canPreviewBalance && Boolean(createForm.from_account_id),
  });

  const toBalanceQuery = useQuery({
    queryKey: [
      'cash-transfer-balance-preview',
      createForm.to_account_id,
      createForm.transfer_date,
      previewBranchId,
    ],
    queryFn: () =>
      financeService.getCashTransferBalancePreview({
        accountId: createForm.to_account_id,
        asOfDate: createForm.transfer_date,
        branchId: previewBranchId,
      }),
    enabled: canPreviewBalance && Boolean(createForm.to_account_id),
  });

  const previewAmount = createForm.amount ?? 0;
  const fromBalanceBefore = fromBalanceQuery.data?.balance ?? null;
  const fromBalanceAfter =
    fromBalanceBefore === null ? null : fromBalanceBefore - previewAmount;
  const toBalanceBefore = toBalanceQuery.data?.balance ?? null;
  const toBalanceAfter =
    toBalanceBefore === null ? null : toBalanceBefore + previewAmount;
  const isSourceBalanceNegative =
    fromBalanceAfter !== null && fromBalanceAfter < 0 && previewAmount > 0;

  const resetAttachmentInput = () => {
    setAttachmentFile(null);
    setAttachmentError(null);
    if (attachmentInputRef.current) {
      attachmentInputRef.current.value = '';
    }
  };

  const handleAttachmentChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) {
      setAttachmentFile(null);
      setAttachmentError(null);
      return;
    }

    if (!ALLOWED_ATTACHMENT_TYPES.includes(file.type)) {
      const message = 'Format dokumen harus JPG, PNG, atau PDF';
      setAttachmentFile(null);
      setAttachmentError(message);
      toast.error(message);
      event.target.value = '';
      return;
    }

    if (file.size > MAX_ATTACHMENT_SIZE) {
      const message = 'Ukuran dokumen maksimal 5MB';
      setAttachmentFile(null);
      setAttachmentError(message);
      toast.error(message);
      event.target.value = '';
      return;
    }

    setAttachmentError(null);
    setAttachmentFile(file);
  };

  const createMutation = useMutation({
    mutationFn: async ({
      dto,
      attachment,
    }: {
      dto: CreateCashTransferDto;
      attachment: File | null;
    }) => {
      const transfer = await financeService.createCashTransfer(dto);
      let attachmentUploadFailed = false;
      if (attachment) {
        try {
          await financeService.uploadCashTransferAttachment(transfer.id, attachment);
        } catch {
          attachmentUploadFailed = true;
        }
      }
      return { transfer, attachmentUploadFailed };
    },
    onSuccess: ({ attachmentUploadFailed }) => {
      if (attachmentUploadFailed) {
        toast.warning(
          'Transfer Kas/Bank berhasil dibuat, tetapi dokumen gagal diunggah. Silakan unggah ulang di detail transfer.',
        );
      } else {
        toast.success('Transfer Kas/Bank berhasil dibuat');
      }
      queryClient.invalidateQueries({ queryKey: ['cash-transfers'] });
      queryClient.invalidateQueries({ queryKey: ['journal-entries'] });
      queryClient.invalidateQueries({ queryKey: ['cash-transfer-balance-preview'] });
      setCreateOpen(false);
      setCreateForm(emptyCreateForm());
      resetAttachmentInput();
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
    createForm.amount !== null &&
    createForm.amount > 0 &&
    createForm.description.trim().length > 0 &&
    (branches.length === 0 ||
      Boolean(createForm.branch_id || activeBranchId || branches[0]?.id));

  const openCreateDialog = () => {
    const initialBranchId = activeBranchId || branches[0]?.id || '';
    setCreateForm(emptyCreateForm(initialBranchId));
    resetAttachmentInput();
    setCreateOpen(true);
  };

  const submitCreate = () => {
    if (!canSubmitCreate || createMutation.isPending || createForm.amount === null) return;
    if (attachmentFile && attachmentFile.size > MAX_ATTACHMENT_SIZE) {
      const message = 'Ukuran dokumen maksimal 5MB';
      setAttachmentError(message);
      toast.error(message);
      return;
    }
    const branchId = createForm.branch_id || activeBranchId || branches[0]?.id || undefined;
    const dto: CreateCashTransferDto = {
      transfer_date: createForm.transfer_date,
      from_account_id: createForm.from_account_id,
      to_account_id: createForm.to_account_id,
      amount: createForm.amount,
      description: createForm.description.trim(),
      branch_id: branchId,
      notes: createForm.notes.trim() || undefined,
    };
    createMutation.mutate({ dto, attachment: attachmentFile });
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
      key: 'balances',
      header: 'Saldo Sebelum → Sesudah',
      cell: (transfer) => (
        <div className="space-y-0.5 whitespace-nowrap font-mono text-xs tabular-nums">
          <div>
            <span className="text-muted-foreground">Asal: </span>
            {formatBalanceRange(transfer.fromBalanceBefore, transfer.fromBalanceAfter)}
          </div>
          <div>
            <span className="text-muted-foreground">Tujuan: </span>
            {formatBalanceRange(transfer.toBalanceBefore, transfer.toBalanceAfter)}
          </div>
        </div>
      ),
    },
    {
      key: 'attachment',
      header: 'Dokumen',
      cell: (transfer) =>
        transfer.attachmentContentUrl ? (
          <a
            href={transfer.attachmentContentUrl}
            target="_blank"
            rel="noopener noreferrer"
            title={transfer.attachmentFileName || 'Dokumen transfer'}
            aria-label={`Buka dokumen transfer ${transfer.entryNumber}`}
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
          >
            <Paperclip className="h-4 w-4" />
          </a>
        ) : (
          <span className="text-sm text-muted-foreground">—</span>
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
        <Button type="button" onClick={openCreateDialog} className="gap-2">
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
        branchFilter={{
          value: activeBranchId,
          onChange: (value) => {
            setBranchId(value);
            setPage(1);
          },
          allowAll: true,
        }}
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
          setBranchId('');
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
                  <div className="flex shrink-0 items-center gap-1.5">
                    {transfer.attachmentContentUrl ? (
                      <a
                        href={transfer.attachmentContentUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        title={transfer.attachmentFileName || 'Dokumen transfer'}
                        aria-label={`Buka dokumen transfer ${transfer.entryNumber}`}
                        className="inline-flex h-8 w-8 items-center justify-center rounded-lg border text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                      >
                        <Paperclip className="h-4 w-4" />
                      </a>
                    ) : (
                      <span
                        className="text-xs text-muted-foreground"
                        title="Tidak ada dokumen"
                      >
                        —
                      </span>
                    )}
                    <StatusBadge status={transfer.status} />
                  </div>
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
                <div className="space-y-1 border-t border-border pt-2 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-muted-foreground">Saldo Asal</span>
                    <span className="font-mono tabular-nums text-foreground">
                      {formatBalanceRange(
                        transfer.fromBalanceBefore,
                        transfer.fromBalanceAfter,
                      )}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-muted-foreground">Saldo Tujuan</span>
                    <span className="font-mono tabular-nums text-foreground">
                      {formatBalanceRange(transfer.toBalanceBefore, transfer.toBalanceAfter)}
                    </span>
                  </div>
                </div>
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
        <DialogContent className="max-h-[90vh] max-w-md overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Buat Transfer Kas/Bank</DialogTitle>
            <DialogDescription>
              Transfer dana antar akun Kas dan Bank. Jurnal akan dibuat otomatis.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div>
              <Label htmlFor="transfer-branch" className="mb-1.5 block text-xs font-medium">
                Cabang
              </Label>
              <FormSelect
                id="transfer-branch"
                value={createForm.branch_id}
                disabled={branchLocked}
                title={branchLocked ? 'Cabang terkunci sesuai kontrak kerja' : undefined}
                onChange={(e) =>
                  setCreateForm((prev) => ({ ...prev, branch_id: e.target.value }))
                }
                placeholder="Pilih cabang"
                className="h-9"
              >
                {branches.map((branch) => (
                  <option key={branch.id} value={branch.id}>
                    {branch.name}
                  </option>
                ))}
              </FormSelect>
            </div>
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
                <CurrencyInput
                  id="transfer-amount"
                  value={createForm.amount}
                  onValueChange={(value) =>
                    setCreateForm((prev) => ({ ...prev, amount: value }))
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
            {(createForm.from_account_id || createForm.to_account_id) && (
              <div className="space-y-2 rounded-lg border border-border bg-muted/30 p-3 text-xs">
                {createForm.from_account_id && (
                  <div>
                    <div className="font-medium text-muted-foreground">Saldo Asal</div>
                    <div className="font-mono tabular-nums text-foreground">
                      {fromBalanceQuery.isLoading ? (
                        <Loader2 className="inline h-3.5 w-3.5 animate-spin text-muted-foreground" />
                      ) : fromBalanceBefore === null ? (
                        '—'
                      ) : (
                        <>
                          Saldo Sebelum {formatRupiah(fromBalanceBefore)} → Saldo Sesudah{' '}
                          {formatRupiah(fromBalanceAfter)}
                        </>
                      )}
                    </div>
                  </div>
                )}
                {createForm.to_account_id && (
                  <div>
                    <div className="font-medium text-muted-foreground">Saldo Tujuan</div>
                    <div className="font-mono tabular-nums text-foreground">
                      {toBalanceQuery.isLoading ? (
                        <Loader2 className="inline h-3.5 w-3.5 animate-spin text-muted-foreground" />
                      ) : toBalanceBefore === null ? (
                        '—'
                      ) : (
                        <>
                          Saldo Sebelum {formatRupiah(toBalanceBefore)} → Saldo Sesudah{' '}
                          {formatRupiah(toBalanceAfter)}
                        </>
                      )}
                    </div>
                  </div>
                )}
                {isSourceBalanceNegative && (
                  <div
                    role="alert"
                    className="flex items-start gap-2 rounded-md border border-amber-200 bg-amber-50 p-2 text-xs text-amber-800 dark:border-amber-900 dark:bg-amber-950/50 dark:text-amber-200"
                  >
                    <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                    <span>
                      Saldo akun asal akan minus sebesar{' '}
                      {formatRupiah(Math.abs(fromBalanceAfter ?? 0))}. Transfer tetap dapat
                      dilanjutkan.
                    </span>
                  </div>
                )}
              </div>
            )}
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
            <div>
              <Label htmlFor="transfer-attachment" className="mb-1.5 block text-xs font-medium">
                Dokumen Transfer (opsional)
              </Label>
              <Input
                id="transfer-attachment"
                ref={attachmentInputRef}
                type="file"
                accept="image/jpeg,image/png,application/pdf"
                onChange={handleAttachmentChange}
                className="cursor-pointer text-xs file:mr-3 file:rounded file:border-0 file:bg-muted file:px-2.5 file:py-1 file:text-xs file:font-medium file:text-foreground"
              />
              <p className="mt-1 text-[11px] text-muted-foreground">
                Format JPG, PNG, atau PDF. Maksimal 5MB.
              </p>
              {attachmentError && (
                <p role="alert" className="mt-1 text-xs text-destructive">
                  {attachmentError}
                </p>
              )}
              {attachmentFile && (
                <div className="mt-1.5 flex items-center justify-between gap-2 rounded-md border border-border bg-muted/30 px-2 py-1.5 text-xs">
                  <span className="truncate font-medium text-foreground">
                    {attachmentFile.name}
                  </span>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="h-6 w-6 shrink-0"
                    onClick={resetAttachmentInput}
                    aria-label="Hapus file dipilih"
                    title="Hapus file"
                  >
                    <X className="h-3.5 w-3.5" />
                  </Button>
                </div>
              )}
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
