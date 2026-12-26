import { useMemo, useState, type ReactNode } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle,
  DollarSign,
  ExternalLink,
  FileText,
  Image as ImageIcon,
  Loader2,
  Send,
  SquarePen,
  Trash2,
  XCircle,
} from 'lucide-react';
import {
  financeService,
  type Expense,
  type ExpenseItem,
  type ExpensePaymentMethod,
  type ExpenseStatus,
} from '../../../services/finance.service';
import { BreadcrumbHeader } from '@/components/shared';
import SearchableSelect from '@/components/shared/SearchableSelect';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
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
import { FormSelect } from '@/components/ui/form-select';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { usePermissions } from '@/hooks/usePermissions';
import { cn } from '@/lib/utils';
import { toast } from 'sonner';

type ExpenseDetailData = Expense & {
  branch?: { id: string; name: string; code?: string } | null;
  journalEntryId?: string | null;
  journalEntry?: { id: string; entryNumber?: string } | null;
};

type ActiveDialog = 'submit' | 'delete' | 'approve' | 'reject' | 'pay' | null;

const STATUS_LABELS: Record<ExpenseStatus, string> = {
  draft: 'Draft',
  pending: 'Menunggu',
  approved: 'Disetujui',
  rejected: 'Ditolak',
  paid: 'Dibayar',
};

const STATUS_BADGE_CLASSES: Record<ExpenseStatus, string> = {
  draft: 'border-border bg-muted text-muted-foreground dark:border-gray-700',
  pending:
    'border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-300',
  approved:
    'border-green-200 bg-green-50 text-green-700 dark:border-green-800 dark:bg-green-950/50 dark:text-green-300',
  rejected:
    'border-red-200 bg-red-50 text-red-700 dark:border-red-800 dark:bg-red-950/50 dark:text-red-300',
  paid: 'border-blue-200 bg-blue-50 text-blue-700 dark:border-blue-800 dark:bg-blue-950/50 dark:text-blue-300',
};

function getErrorMessage(error: unknown, fallback: string): string {
  if (typeof error === 'string' && error.trim()) return error;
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

function formatDateLong(value?: string | null): string {
  if (!value) return '-';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '-';
  return date.toLocaleDateString('id-ID', {
    day: '2-digit',
    month: 'long',
    year: 'numeric',
  });
}

function formatDateTime(value?: string | null): string {
  if (!value) return '-';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '-';
  return date.toLocaleString('id-ID', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function getTodayDateInputValue(): string {
  const now = new Date();
  const local = new Date(now.getTime() - now.getTimezoneOffset() * 60 * 1000);
  return local.toISOString().split('T')[0];
}

function getPaymentLabel(method?: string | null): string {
  if (method === 'cash') return 'Bayar Tunai';
  if (method === 'transfer') return 'Bank Transfer';
  if (method === 'qris') return 'QRIS';
  return '-';
}

function getReceiptFileName(expense: Expense): string {
  if (expense.receiptFileName?.trim()) return expense.receiptFileName;
  const source = expense.receiptUrl || expense.receiptContentUrl || '';
  if (!source) return 'Bukti Pembayaran';
  const raw = source.split('/').pop()?.split('?')[0] ?? '';
  if (!raw) return 'Bukti Pembayaran';
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

function isImageReceipt(mimeType: string | undefined, fileName: string): boolean {
  if (mimeType?.toLowerCase().startsWith('image/')) return true;
  return /\.(png|jpe?g|gif|webp|bmp|svg)$/i.test(fileName);
}

function isPdfReceipt(mimeType: string | undefined, fileName: string): boolean {
  if (mimeType?.toLowerCase() === 'application/pdf') return true;
  return /\.pdf$/i.test(fileName);
}

function ExpenseStatusBadge({ status }: { status: ExpenseStatus }) {
  return (
    <Badge variant="outline" className={cn('font-medium', STATUS_BADGE_CLASSES[status])}>
      {STATUS_LABELS[status]}
    </Badge>
  );
}

function SummaryField({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
        {label}
      </dt>
      <dd className="mt-1 break-words text-sm font-medium text-foreground">{value}</dd>
    </div>
  );
}

export default function ExpenseDetail() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { hasPermission, hasRole } = usePermissions();

  const [activeDialog, setActiveDialog] = useState<ActiveDialog>(null);
  const [approveNotes, setApproveNotes] = useState('');
  const [rejectReason, setRejectReason] = useState('');
  const [rejectError, setRejectError] = useState<string | null>(null);
  const [payForm, setPayForm] = useState({
    bankAccountId: '',
    paymentMethod: 'cash' as ExpensePaymentMethod,
    paymentRef: '',
    paymentDate: getTodayDateInputValue(),
    notes: '',
  });

  const {
    data: expense,
    isLoading,
    error,
  } = useQuery<ExpenseDetailData>({
    queryKey: ['expense', id],
    queryFn: async () => (await financeService.getExpenseById(id!)) as ExpenseDetailData,
    enabled: !!id,
  });

  const { data: chartOfAccounts } = useQuery({
    queryKey: ['chart-of-accounts'],
    queryFn: () => financeService.getChartOfAccounts(),
  });

  const paymentAccountOptions = useMemo(() => {
    const accounts = chartOfAccounts ?? [];
    const seen = new Set<string>();
    return accounts
      .filter((account) => {
        if (account.isHeader) return false;
        if (account.isActive === false) return false;
        if (account.children && account.children.length > 0) return false;
        return account.code.startsWith('1101') || account.code.startsWith('1102');
      })
      .filter((account) => {
        if (seen.has(account.id)) return false;
        seen.add(account.id);
        return true;
      })
      .sort((a, b) => a.code.localeCompare(b.code))
      .map((account) => ({
        value: account.id,
        label: `${account.code} - ${account.name}`,
      }));
  }, [chartOfAccounts]);

  const canCreate = hasPermission('finance.expense.create') || hasRole('OWNER');
  const canApprove = hasPermission('finance.expense.approve');
  const canPay = hasPermission('finance.expense.pay');
  const canDelete = hasPermission('finance.expense.delete') || canCreate;

  const invalidateExpense = () => {
    queryClient.invalidateQueries({ queryKey: ['expense', id] });
    queryClient.invalidateQueries({ queryKey: ['expenses'] });
  };

  const submitMutation = useMutation({
    mutationFn: () => financeService.submitExpense(id!),
    onSuccess: () => {
      toast.success(
        expense?.status === 'rejected'
          ? 'Pengeluaran berhasil diajukan ulang'
          : 'Pengeluaran berhasil diajukan',
      );
      setActiveDialog(null);
      invalidateExpense();
    },
    onError: (err) => {
      toast.error(getErrorMessage(err, 'Gagal mengajukan pengeluaran'));
    },
  });

  const deleteMutation = useMutation({
    mutationFn: () => financeService.deleteExpense(id!),
    onSuccess: () => {
      toast.success('Pengeluaran berhasil dihapus');
      setActiveDialog(null);
      queryClient.invalidateQueries({ queryKey: ['expenses'] });
      navigate('/finance/expenses');
    },
    onError: (err) => {
      toast.error(getErrorMessage(err, 'Gagal menghapus pengeluaran'));
    },
  });

  const approveMutation = useMutation({
    mutationFn: (notes?: string) => financeService.approveExpense(id!, { notes }),
    onSuccess: () => {
      toast.success('Pengeluaran berhasil disetujui');
      setActiveDialog(null);
      setApproveNotes('');
      invalidateExpense();
    },
    onError: (err) => {
      toast.error(getErrorMessage(err, 'Gagal menyetujui pengeluaran'));
    },
  });

  const rejectMutation = useMutation({
    mutationFn: (reason: string) => financeService.rejectExpense(id!, { reason }),
    onSuccess: () => {
      toast.success('Pengeluaran berhasil ditolak');
      setActiveDialog(null);
      setRejectReason('');
      setRejectError(null);
      invalidateExpense();
    },
    onError: (err) => {
      toast.error(getErrorMessage(err, 'Gagal menolak pengeluaran'));
    },
  });

  const payMutation = useMutation({
    mutationFn: (payload: {
      payment_method: ExpensePaymentMethod;
      bank_account_id?: string;
      payment_ref?: string;
      payment_date?: string;
      notes?: string;
    }) => financeService.payExpense(id!, payload),
    onSuccess: () => {
      toast.success('Pengeluaran berhasil dibayar');
      setActiveDialog(null);
      invalidateExpense();
      queryClient.invalidateQueries({ queryKey: ['journal-entries'] });
    },
    onError: (err) => {
      toast.error(getErrorMessage(err, 'Gagal membayar pengeluaran'));
    },
  });

  const openApproveDialog = () => {
    setApproveNotes('');
    setActiveDialog('approve');
  };

  const openRejectDialog = () => {
    setRejectReason('');
    setRejectError(null);
    setActiveDialog('reject');
  };

  const openPayDialog = () => {
    if (!expense) return;
    const method =
      expense.paymentMethod === 'transfer' || expense.paymentMethod === 'qris'
        ? expense.paymentMethod
        : 'cash';
    setPayForm({
      bankAccountId: expense.bankAccountId ?? expense.bankAccount?.id ?? '',
      paymentMethod: method,
      paymentRef: expense.paymentRef ?? '',
      paymentDate: getTodayDateInputValue(),
      notes: '',
    });
    setActiveDialog('pay');
  };

  const handleRejectSubmit = () => {
    const reason = rejectReason.trim();
    if (!reason) {
      setRejectError('Alasan penolakan wajib diisi.');
      return;
    }
    setRejectError(null);
    rejectMutation.mutate(reason);
  };

  const handlePaySubmit = () => {
    payMutation.mutate({
      payment_method: payForm.paymentMethod,
      bank_account_id: payForm.bankAccountId || undefined,
      payment_ref: payForm.paymentRef.trim() || undefined,
      payment_date: payForm.paymentDate || undefined,
      notes: payForm.notes.trim() || undefined,
    });
  };

  if (isLoading) {
    return (
      <div className="w-full space-y-3">
        <div className="flex min-h-[320px] flex-col items-center justify-center gap-3 rounded-xl border border-border bg-card p-12 text-center">
          <Loader2 className="h-10 w-10 animate-spin text-primary" />
          <p className="text-sm text-muted-foreground">Memuat detail pengeluaran...</p>
        </div>
      </div>
    );
  }

  if (error || !expense) {
    return (
      <div className="w-full space-y-3">
        <div className="flex min-h-[320px] flex-col items-center justify-center gap-3 rounded-xl border border-border bg-card p-12 text-center">
          <AlertCircle className="h-10 w-10 text-muted-foreground" />
          <p className="text-sm font-medium text-foreground">
            {getErrorMessage(error, 'Pengeluaran tidak ditemukan')}
          </p>
          <Button asChild variant="outline" size="sm">
            <Link to="/finance/expenses">
              <ArrowLeft className="h-4 w-4" />
              Kembali ke Daftar Beban
            </Link>
          </Button>
        </div>
      </div>
    );
  }

  const isDraft = expense.status === 'draft';
  const isPending = expense.status === 'pending';
  const isRejected = expense.status === 'rejected';
  const isApproved = expense.status === 'approved';

  const receiptHref = expense.receiptContentUrl || expense.receiptUrl || '';
  const receiptFileName = getReceiptFileName(expense);
  const receiptIsImage = isImageReceipt(expense.receiptMimeType, receiptFileName);
  const receiptIsPdf = isPdfReceipt(expense.receiptMimeType, receiptFileName);

  const rawItems: ExpenseItem[] = expense.items ?? [];
  const itemRows =
    rawItems.length > 0
      ? [...rawItems]
          .sort((a, b) => a.lineOrder - b.lineOrder)
          .map((item) => ({
            key: item.id,
            account: item.glAccount ? `${item.glAccount.code} - ${item.glAccount.name}` : '-',
            description: item.description?.trim() || '-',
            amount: Number(item.amount ?? 0),
          }))
      : [
          {
            key: 'legacy',
            account: expense.glAccount
              ? `${expense.glAccount.code} - ${expense.glAccount.name}`
              : '-',
            description: expense.description?.trim() || '-',
            amount: Number(expense.amount ?? 0),
          },
        ];

  return (
    <div className="w-full space-y-3">
      <BreadcrumbHeader
        title={
          <span className="flex flex-wrap items-center gap-2">
            <span className="font-mono tabular-nums">{expense.expenseNumber}</span>
            <ExpenseStatusBadge status={expense.status} />
          </span>
        }
        trail={[
          { label: 'Beranda', href: '/admin' },
          { label: 'Finance' },
          { label: 'Expense', href: '/finance/expenses' },
          { label: expense.expenseNumber },
        ]}
      >
        <div className="flex flex-wrap items-center gap-2">
          {(isDraft || isPending || isRejected) && canCreate && (
            <Button asChild variant="outline" size="sm">
              <Link to={`/finance/expenses/${expense.id}/edit`}>
                <SquarePen className="h-4 w-4" />
                Edit
              </Link>
            </Button>
          )}
          {(isDraft || isRejected) && canCreate && (
            <Button type="button" size="sm" onClick={() => setActiveDialog('submit')}>
              <Send className="h-4 w-4" />
              {isRejected ? 'Ajukan Ulang' : 'Ajukan Approval'}
            </Button>
          )}
          {isPending && canApprove && (
            <>
              <Button type="button" size="sm" onClick={openApproveDialog}>
                <CheckCircle className="h-4 w-4" />
                Setujui
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={openRejectDialog}
                className="text-red-600 hover:text-red-700 dark:text-red-400"
              >
                <XCircle className="h-4 w-4" />
                Tolak
              </Button>
            </>
          )}
          {isApproved && canPay && (
            <Button type="button" size="sm" onClick={openPayDialog}>
              <DollarSign className="h-4 w-4" />
              Bayar & Post Jurnal
            </Button>
          )}
          {(isDraft || isPending) && canDelete && (
            <Button
              type="button"
              size="sm"
              variant="destructive"
              onClick={() => setActiveDialog('delete')}
            >
              <Trash2 className="h-4 w-4" />
              Hapus
            </Button>
          )}
        </div>
      </BreadcrumbHeader>

      {(isRejected || expense.rejectionReason) && (
        <div
          role="alert"
          className="flex items-start gap-3 rounded-xl border border-red-200 bg-red-50 p-4 text-red-800 dark:border-red-900 dark:bg-red-950/50 dark:text-red-200"
        >
          <AlertCircle className="mt-0.5 h-5 w-5 shrink-0" />
          <div className="min-w-0">
            <p className="text-sm font-semibold">
              {isRejected ? 'Pengeluaran Ditolak' : 'Alasan Penolakan'}
            </p>
            <p className="mt-0.5 text-sm">
              {expense.rejectionReason || 'Tidak ada alasan penolakan yang dicatat.'}
            </p>
            {expense.rejectedAt && (
              <p className="mt-1 text-xs opacity-80">
                Ditolak pada {formatDateTime(expense.rejectedAt)}
              </p>
            )}
          </div>
        </div>
      )}

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Informasi Transaksi</CardTitle>
        </CardHeader>
        <CardContent>
          <dl className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <SummaryField
              label="No Voucher"
              value={<span className="font-mono tabular-nums">{expense.expenseNumber}</span>}
            />
            <SummaryField label="Tanggal Transaksi" value={formatDateLong(expense.expenseDate)} />
            {expense.journalDate && (
              <SummaryField label="Tanggal Jurnal" value={formatDateLong(expense.journalDate)} />
            )}
            <SummaryField label="Outlet" value={expense.branch?.name || '-'} />
            <SummaryField
              label="Kas/Bank"
              value={
                expense.bankAccount
                  ? `${expense.bankAccount.code} - ${expense.bankAccount.name}`
                  : '-'
              }
            />
            <SummaryField
              label="Jenis Pembayaran"
              value={`${getPaymentLabel(expense.paymentMethod)}${
                expense.paymentRef ? ` | ${expense.paymentRef}` : ''
              }`}
            />
            <div className="sm:col-span-2 lg:col-span-3">
              <dt className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                Keterangan
              </dt>
              <dd className="mt-1 whitespace-pre-line text-sm font-medium text-foreground">
                {expense.description || '-'}
              </dd>
            </div>
            <div className="sm:col-span-2 lg:col-span-3">
              <dt className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                Catatan
              </dt>
              <dd className="mt-1 whitespace-pre-line text-sm text-muted-foreground">
                {expense.notes || '-'}
              </dd>
            </div>
          </dl>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Daftar Beban</CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-12 text-right">No</TableHead>
                  <TableHead>Akun</TableHead>
                  <TableHead>Keterangan</TableHead>
                  <TableHead className="text-right">Jumlah</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {itemRows.map((row, index) => (
                  <TableRow key={row.key}>
                    <TableCell className="text-right tabular-nums text-muted-foreground">
                      {index + 1}
                    </TableCell>
                    <TableCell className="font-mono text-xs text-foreground">
                      {row.account}
                    </TableCell>
                    <TableCell className="text-sm text-muted-foreground">
                      {row.description}
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-right font-mono text-sm font-medium tabular-nums text-foreground">
                      {formatRupiah(row.amount)}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Ringkasan Pajak & Total</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="ml-auto flex max-w-md flex-col gap-2 text-sm">
            <div className="flex items-center justify-between gap-4">
              <span className="text-muted-foreground">DPP</span>
              <span className="font-mono tabular-nums text-foreground">
                {formatRupiah(expense.dppAmount ?? 0)}
              </span>
            </div>
            {Number(expense.ppnAmount ?? 0) > 0 && (
              <div className="flex items-center justify-between gap-4">
                <span className="text-muted-foreground">PPN (11%)</span>
                <span className="font-mono tabular-nums text-foreground">
                  {formatRupiah(expense.ppnAmount)}
                </span>
              </div>
            )}
            {Number(expense.pph23Amount ?? 0) > 0 && (
              <div className="flex items-center justify-between gap-4">
                <span className="text-muted-foreground">PPh 23 (-2%)</span>
                <span className="font-mono tabular-nums text-foreground">
                  - {formatRupiah(expense.pph23Amount)}
                </span>
              </div>
            )}
            <div className="mt-1 flex items-center justify-between gap-4 border-t pt-3 text-base font-semibold">
              <span>Total Pembayaran</span>
              <span className="font-mono tabular-nums text-primary">
                {formatRupiah(expense.totalAmount)}
              </span>
            </div>
          </div>
        </CardContent>
      </Card>

      {receiptHref && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Bukti Pembayaran</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="flex flex-wrap items-center gap-2 text-sm">
              {receiptIsImage ? (
                <ImageIcon className="h-4 w-4 text-muted-foreground" />
              ) : (
                <FileText className="h-4 w-4 text-muted-foreground" />
              )}
              <span className="break-all font-medium text-foreground">{receiptFileName}</span>
              <a
                href={receiptHref}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-sm font-medium text-primary hover:underline"
              >
                {receiptIsPdf ? 'Buka PDF' : 'Buka Bukti'}
                <ExternalLink className="h-3.5 w-3.5" />
              </a>
            </div>

            {receiptIsImage && (
              <a
                href={receiptHref}
                target="_blank"
                rel="noopener noreferrer"
                className="block w-fit"
              >
                <img
                  src={receiptHref}
                  alt={receiptFileName}
                  className="max-h-64 max-w-full rounded-lg border object-contain"
                />
              </a>
            )}

            {receiptIsPdf && (
              <div className="overflow-hidden rounded-lg border bg-muted/30">
                <div className="flex items-center justify-between gap-3 p-3 text-sm">
                  <span className="truncate text-muted-foreground">{receiptFileName}</span>
                  <a
                    href={receiptHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="shrink-0 font-medium text-primary hover:underline"
                  >
                    Buka di tab baru
                  </a>
                </div>
              </div>
            )}
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Audit & Jurnal</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <dl className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <SummaryField label="Dibuat" value={formatDateTime(expense.createdAt)} />
            {expense.approvedAt && (
              <SummaryField label="Disetujui" value={formatDateTime(expense.approvedAt)} />
            )}
            {expense.rejectedAt && (
              <SummaryField label="Ditolak" value={formatDateTime(expense.rejectedAt)} />
            )}
            {expense.paidAt && (
              <SummaryField label="Dibayar" value={formatDateTime(expense.paidAt)} />
            )}
          </dl>
          {expense.journalEntryId && (
            <div className="flex flex-wrap items-center gap-2 border-t pt-3 text-sm">
              <span className="text-muted-foreground">Jurnal Terkait:</span>
              <Link
                to={`/finance/journal/${expense.journalEntryId}`}
                className="inline-flex items-center gap-1 font-mono text-primary hover:underline"
              >
                {expense.journalEntry?.entryNumber || expense.journalEntryId}
                <ExternalLink className="h-3.5 w-3.5" />
              </Link>
            </div>
          )}
        </CardContent>
      </Card>

      <Dialog
        open={activeDialog !== null}
        onOpenChange={(open) => {
          if (!open) setActiveDialog(null);
        }}
      >
        <DialogContent className="sm:max-w-md">
          {activeDialog === 'submit' && (
            <>
              <DialogHeader>
                <DialogTitle>
                  {isRejected ? 'Ajukan Ulang Pengeluaran' : 'Ajukan Approval'}
                </DialogTitle>
                <DialogDescription>
                  Pengeluaran <span className="font-mono">{expense.expenseNumber}</span> akan
                  diajukan untuk persetujuan.
                </DialogDescription>
              </DialogHeader>
              <DialogFooter>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setActiveDialog(null)}
                  disabled={submitMutation.isPending}
                >
                  Batal
                </Button>
                <Button
                  type="button"
                  onClick={() => submitMutation.mutate()}
                  disabled={submitMutation.isPending}
                >
                  {submitMutation.isPending ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Send className="h-4 w-4" />
                  )}
                  {isRejected ? 'Ajukan Ulang' : 'Ajukan'}
                </Button>
              </DialogFooter>
            </>
          )}

          {activeDialog === 'delete' && (
            <>
              <DialogHeader>
                <DialogTitle>Konfirmasi Hapus</DialogTitle>
                <DialogDescription>
                  Apakah Anda yakin ingin menghapus pengeluaran{' '}
                  <span className="font-mono">{expense.expenseNumber}</span>? Tindakan ini tidak
                  dapat dibatalkan.
                </DialogDescription>
              </DialogHeader>
              <DialogFooter>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setActiveDialog(null)}
                  disabled={deleteMutation.isPending}
                >
                  Batal
                </Button>
                <Button
                  type="button"
                  variant="destructive"
                  onClick={() => deleteMutation.mutate()}
                  disabled={deleteMutation.isPending}
                >
                  {deleteMutation.isPending ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Trash2 className="h-4 w-4" />
                  )}
                  Hapus
                </Button>
              </DialogFooter>
            </>
          )}

          {activeDialog === 'approve' && (
            <>
              <DialogHeader>
                <DialogTitle>Setujui Pengeluaran</DialogTitle>
                <DialogDescription>
                  Setujui pengeluaran <span className="font-mono">{expense.expenseNumber}</span>.
                  Catatan opsional dapat ditambahkan.
                </DialogDescription>
              </DialogHeader>
              <div className="grid gap-1.5">
                <Label htmlFor="approve-notes">Catatan (opsional)</Label>
                <Textarea
                  id="approve-notes"
                  value={approveNotes}
                  onChange={(e) => setApproveNotes(e.target.value)}
                  placeholder="Tambahkan catatan persetujuan..."
                  rows={3}
                />
              </div>
              <DialogFooter>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setActiveDialog(null)}
                  disabled={approveMutation.isPending}
                >
                  Batal
                </Button>
                <Button
                  type="button"
                  onClick={() => approveMutation.mutate(approveNotes.trim() || undefined)}
                  disabled={approveMutation.isPending}
                >
                  {approveMutation.isPending ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <CheckCircle className="h-4 w-4" />
                  )}
                  Setujui
                </Button>
              </DialogFooter>
            </>
          )}

          {activeDialog === 'reject' && (
            <>
              <DialogHeader>
                <DialogTitle>Tolak Pengeluaran</DialogTitle>
                <DialogDescription>
                  Tolak pengeluaran <span className="font-mono">{expense.expenseNumber}</span>.
                  Alasan penolakan wajib diisi.
                </DialogDescription>
              </DialogHeader>
              <div className="grid gap-1.5">
                <Label htmlFor="reject-reason">
                  Alasan Penolakan <span className="text-destructive">*</span>
                </Label>
                <Textarea
                  id="reject-reason"
                  value={rejectReason}
                  onChange={(e) => {
                    setRejectReason(e.target.value);
                    if (rejectError) setRejectError(null);
                  }}
                  placeholder="Masukkan alasan penolakan..."
                  rows={3}
                  aria-invalid={rejectError ? true : undefined}
                />
                {rejectError && (
                  <p role="alert" className="text-sm text-destructive">
                    {rejectError}
                  </p>
                )}
              </div>
              <DialogFooter>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setActiveDialog(null)}
                  disabled={rejectMutation.isPending}
                >
                  Batal
                </Button>
                <Button
                  type="button"
                  variant="destructive"
                  onClick={handleRejectSubmit}
                  disabled={rejectMutation.isPending}
                >
                  {rejectMutation.isPending ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <XCircle className="h-4 w-4" />
                  )}
                  Tolak
                </Button>
              </DialogFooter>
            </>
          )}

          {activeDialog === 'pay' && (
            <>
              <DialogHeader>
                <DialogTitle>Bayar & Post Jurnal</DialogTitle>
                <DialogDescription>
                  Catat pembayaran untuk pengeluaran{' '}
                  <span className="font-mono">{expense.expenseNumber}</span> dan posting jurnal
                  terkait.
                </DialogDescription>
              </DialogHeader>
              <div className="grid gap-4">
                <div className="grid gap-1.5">
                  <Label htmlFor="pay-bank-account">Kas/Bank</Label>
                  <SearchableSelect
                    id="pay-bank-account"
                    options={paymentAccountOptions}
                    value={payForm.bankAccountId}
                    onChange={(value) =>
                      setPayForm((prev) => ({ ...prev, bankAccountId: value }))
                    }
                    placeholder="Pilih Kas/Bank"
                    searchPlaceholder="Cari kode atau nama akun..."
                    emptyText="Akun kas/bank tidak ditemukan"
                  />
                </div>
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div className="grid gap-1.5">
                    <Label htmlFor="pay-payment-method">Jenis Pembayaran</Label>
                    <FormSelect
                      id="pay-payment-method"
                      value={payForm.paymentMethod}
                      onValueChange={(value) =>
                        setPayForm((prev) => ({
                          ...prev,
                          paymentMethod: value as ExpensePaymentMethod,
                        }))
                      }
                    >
                      <option value="cash">Bayar Tunai</option>
                      <option value="transfer">Bank Transfer</option>
                      <option value="qris">QRIS</option>
                    </FormSelect>
                  </div>
                  <div className="grid gap-1.5">
                    <Label htmlFor="pay-payment-date">Tanggal Bayar</Label>
                    <Input
                      id="pay-payment-date"
                      type="date"
                      value={payForm.paymentDate}
                      onChange={(e) =>
                        setPayForm((prev) => ({ ...prev, paymentDate: e.target.value }))
                      }
                      className="font-mono tabular-nums"
                    />
                  </div>
                </div>
                <div className="grid gap-1.5">
                  <Label htmlFor="pay-payment-ref">No. Referensi (opsional)</Label>
                  <Input
                    id="pay-payment-ref"
                    value={payForm.paymentRef}
                    onChange={(e) =>
                      setPayForm((prev) => ({ ...prev, paymentRef: e.target.value }))
                    }
                    placeholder="Contoh: TRX-123456"
                    data-caps="off"
                  />
                </div>
                <div className="grid gap-1.5">
                  <Label htmlFor="pay-notes">Catatan (opsional)</Label>
                  <Textarea
                    id="pay-notes"
                    value={payForm.notes}
                    onChange={(e) => setPayForm((prev) => ({ ...prev, notes: e.target.value }))}
                    placeholder="Tambahkan catatan pembayaran..."
                    rows={2}
                  />
                </div>
              </div>
              <DialogFooter>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setActiveDialog(null)}
                  disabled={payMutation.isPending}
                >
                  Batal
                </Button>
                <Button
                  type="button"
                  onClick={handlePaySubmit}
                  disabled={payMutation.isPending}
                >
                  {payMutation.isPending ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <DollarSign className="h-4 w-4" />
                  )}
                  Bayar & Post Jurnal
                </Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
