import { useRef, useState, type ChangeEvent } from 'react';
import { useParams, useNavigate, Link } from 'react-router-dom';
import {
  BreadcrumbHeader,
  DataTable,
  StatusDot,
  type Column,
  type StatusTone,
} from '@/components/shared';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  Loader2,
  ReceiptText,
  CheckCircle,
  Edit,
  RotateCcw,
  DollarSign,
  Trash2,
  ExternalLink,
  FileText,
  Image as ImageIcon,
  Upload,
} from 'lucide-react';
import { financeService, type JournalEntry, type JournalLine } from '../../../services/finance.service';
import { usePermissions } from '@/hooks/usePermissions';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

const JOURNAL_MANAGE_ROLES = ['SUPERADMIN', 'OWNER', 'SPV-FO', 'AO'];
const JOURNAL_POST_ROLES = ['SUPERADMIN', 'OWNER', 'SPV-FO'];
const ALLOWED_TRANSFER_DOC_TYPES = ['image/jpeg', 'image/png', 'application/pdf'];
const MAX_TRANSFER_DOC_SIZE = 5 * 1024 * 1024;

const STATUS_LABELS: Record<JournalEntry['status'], string> = {
  draft: 'Draft',
  posted: 'Posted',
  locked: 'Terkunci',
  reversed: 'Dibalik',
};

const STATUS_TONES: Record<JournalEntry['status'], StatusTone> = {
  draft: 'off',
  posted: 'ok',
  locked: 'info',
  reversed: 'bad',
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

function BalanceStatusBadge({ isBalanced }: { isBalanced: boolean }) {
  return (
    <StatusDot tone={isBalanced ? 'ok' : 'bad'}>
      {isBalanced ? 'Seimbang' : 'Tidak seimbang'}
    </StatusDot>
  );
}

export default function JournalEntryDetail() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { hasPermission } = usePermissions();
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleteAttachmentOpen, setDeleteAttachmentOpen] = useState(false);
  const attachmentInputRef = useRef<HTMLInputElement>(null);
  const roles = getCurrentUserRoles().map((role) => role.toUpperCase());
  const canManage = roles.some((role) => JOURNAL_MANAGE_ROLES.includes(role));
  const canPost = roles.some((role) => JOURNAL_POST_ROLES.includes(role));
  const canManageTransferDocument =
    hasPermission('finance.cash_transfer.create') ||
    hasPermission('finance.journal.create');

  const { data: entry, isLoading, error } = useQuery({
    queryKey: ['journal-entry', id],
    queryFn: () => financeService.getJournalEntryById(id!),
    enabled: !!id,
  });

  const postMutation = useMutation({
    mutationFn: () => financeService.postJournalEntry(id!),
    onSuccess: () => {
      toast.success('Jurnal berhasil di-post');
      queryClient.invalidateQueries({ queryKey: ['journal-entry', id] });
      queryClient.invalidateQueries({ queryKey: ['journal-entries'] });
    },
    onError: (error: any) => {
      toast.error(error.response?.data?.message || 'Gagal mem-post jurnal');
    },
  });

  const reverseMutation = useMutation({
    mutationFn: (data: { reverse_date: string; reason: string }) =>
      financeService.reverseJournalEntry(id!, data),
    onSuccess: () => {
      toast.success('Jurnal berhasil di-reverse');
      queryClient.invalidateQueries({ queryKey: ['journal-entry', id] });
      queryClient.invalidateQueries({ queryKey: ['journal-entries'] });
    },
    onError: (error: any) => {
      toast.error(error.response?.data?.message || 'Gagal me-reverse jurnal');
    },
  });

  const deleteMutation = useMutation({
    mutationFn: () => financeService.deleteJournalEntry(id!),
    onSuccess: () => {
      toast.success('Jurnal berhasil dihapus');
      queryClient.invalidateQueries({ queryKey: ['journal-entries'] });
      navigate('/finance/journal');
    },
    onError: (error: any) => {
      toast.error(error.response?.data?.message || 'Gagal menghapus jurnal');
    },
  });

  const uploadAttachmentMutation = useMutation({
    mutationFn: (file: File) => financeService.uploadCashTransferAttachment(id!, file),
    onSuccess: () => {
      toast.success('Dokumen transfer berhasil diunggah');
      queryClient.invalidateQueries({ queryKey: ['journal-entry', id] });
      queryClient.invalidateQueries({ queryKey: ['cash-transfers'] });
    },
    onError: (error: any) => {
      toast.error(error?.response?.data?.message || 'Gagal mengunggah dokumen transfer');
    },
  });

  const deleteAttachmentMutation = useMutation({
    mutationFn: () => financeService.deleteCashTransferAttachment(id!),
    onSuccess: () => {
      toast.success('Dokumen transfer berhasil dihapus');
      setDeleteAttachmentOpen(false);
      queryClient.invalidateQueries({ queryKey: ['journal-entry', id] });
      queryClient.invalidateQueries({ queryKey: ['cash-transfers'] });
    },
    onError: (error: any) => {
      toast.error(error?.response?.data?.message || 'Gagal menghapus dokumen transfer');
    },
  });

  const handleAttachmentChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    if (!ALLOWED_TRANSFER_DOC_TYPES.includes(file.type)) {
      toast.error('Format dokumen harus JPG, PNG, atau PDF');
      event.target.value = '';
      return;
    }
    if (file.size > MAX_TRANSFER_DOC_SIZE) {
      toast.error('Ukuran dokumen maksimal 5MB');
      event.target.value = '';
      return;
    }
    uploadAttachmentMutation.mutate(file);
    event.target.value = '';
  };

  const formatCurrency = (amount: number) => {
    return new Intl.NumberFormat('id-ID', {
      style: 'currency',
      currency: 'IDR',
      minimumFractionDigits: 0,
    }).format(amount);
  };

  const formatNullableCurrency = (amount?: number | null) => {
    return amount === null || amount === undefined ? '—' : formatCurrency(amount);
  };

  const calculateTotalDebit = (entry: JournalEntry) => {
    return entry.lines.reduce((sum, line) => sum + (line.debit_amount || 0), 0);
  };

  const calculateTotalCredit = (entry: JournalEntry) => {
    return entry.lines.reduce((sum, line) => sum + (line.credit_amount || 0), 0);
  };

  if (isLoading) {
    return (
      <div className="w-full space-y-3">
        <div className="rounded-xl border border-border bg-card p-16 text-center">
          <Loader2 className="w-16 h-16 text-primary-600 dark:text-primary-400 animate-spin mx-auto mb-4" />
          <p className="text-muted-foreground font-semibold text-lg">Memuat detail jurnal...</p>
        </div>
      </div>
    );
  }

  if (error || !entry) {
    return (
      <div className="w-full space-y-3">
        <div className="rounded-xl border border-border bg-card p-16 text-center">
          <ReceiptText className="w-16 h-16 text-muted-foreground mx-auto mb-4" />
          <p className="text-muted-foreground font-semibold text-lg">
            {(error as Error)?.message || 'Jurnal tidak ditemukan'}
          </p>
          <Link
            to="/finance/journal"
            className="mt-4 inline-flex items-center gap-2 text-primary hover:text-primary/80"
          >
            <ArrowLeft className="w-4 h-4" />
            Kembali ke Jurnal
          </Link>
        </div>
      </div>
    );
  }

  const totalDebit = calculateTotalDebit(entry);
  const totalCredit = calculateTotalCredit(entry);
  const isBalanced = Math.abs(totalDebit - totalCredit) < 0.01;
  const isCashTransfer = entry.referenceType === 'cash_transfer';
  const attachmentContentUrl = entry.attachmentContentUrl || '';
  const attachmentFileName = entry.attachmentFileName?.trim() || 'Dokumen Transfer';
  const attachmentIsImage =
    entry.attachmentMimeType?.toLowerCase().startsWith('image/') ||
    /\.(png|jpe?g)$/i.test(attachmentFileName);
  const attachmentIsPdf =
    entry.attachmentMimeType?.toLowerCase() === 'application/pdf' ||
    /\.pdf$/i.test(attachmentFileName);
  const canModifyTransferDocument =
    canManageTransferDocument && entry.status !== 'reversed';

  const lineColumns: Column<JournalLine>[] = [
    {
      key: 'account',
      header: 'Account',
      cell: (line) => (
        <div className="flex items-center gap-2">
          <span className="font-mono text-sm tabular-nums text-muted-foreground">
            {line.account?.code || '-'}
          </span>
          <span className="text-sm font-medium text-foreground">{line.account?.name || '-'}</span>
        </div>
      ),
    },
    {
      key: 'description',
      header: 'Deskripsi',
      cell: (line) => <span className="text-sm text-foreground">{line.line_description || '-'}</span>,
    },
    {
      key: 'debit',
      header: 'Debit',
      className: 'text-right',
      headerClassName: 'text-right',
      cell: (line) => (
        <span className="whitespace-nowrap font-mono text-sm font-medium tabular-nums text-foreground">
          {line.debit_amount > 0 ? formatCurrency(line.debit_amount) : '-'}
        </span>
      ),
    },
    {
      key: 'credit',
      header: 'Credit',
      className: 'text-right',
      headerClassName: 'text-right',
      cell: (line) => (
        <span className="whitespace-nowrap font-mono text-sm font-medium tabular-nums text-foreground">
          {line.credit_amount > 0 ? formatCurrency(line.credit_amount) : '-'}
        </span>
      ),
    },
    ...(isCashTransfer
      ? ([
          {
            key: 'balanceBefore',
            header: 'Saldo Sebelum',
            className: 'text-right',
            headerClassName: 'text-right',
            cell: (line) => (
              <span className="whitespace-nowrap font-mono text-xs tabular-nums text-muted-foreground">
                {formatNullableCurrency(line.balanceBefore)}
              </span>
            ),
          },
          {
            key: 'balanceAfter',
            header: 'Saldo Sesudah',
            className: 'text-right',
            headerClassName: 'text-right',
            cell: (line) => (
              <span className="whitespace-nowrap font-mono text-xs tabular-nums text-muted-foreground">
                {formatNullableCurrency(line.balanceAfter)}
              </span>
            ),
          },
        ] as Column<JournalLine>[])
      : []),
  ];

  return (
    <div className="w-full space-y-3">
      {/* Page Header */}
      <BreadcrumbHeader title="Detail Jurnal" subtitle="Informasi lengkap jurnal akuntansi">
        <div className="flex items-center gap-2">
            {entry.status === 'draft' && canManage && (
              <Link
                to={`/finance/journal/${entry.id}/edit`}
                className="flex items-center gap-2 px-4 py-2 bg-primary text-primary-foreground hover:bg-primary/90 rounded-lg transition-colors"
              >
                <Edit className="w-4 h-4" />
                <span>Edit</span>
              </Link>
            )}
            {entry.status === 'draft' && canManage && (
              <button
                onClick={() => setDeleteOpen(true)}
                className="flex items-center gap-2 px-4 py-2 bg-red-600 text-white hover:bg-red-700 rounded-lg transition-colors"
              >
                <Trash2 className="w-4 h-4" />
                <span>Hapus</span>
              </button>
            )}
            {entry.status === 'draft' && canPost && (
              <button
                onClick={() => postMutation.mutate()}
                disabled={postMutation.isPending || !isBalanced}
                className="flex items-center gap-2 px-4 py-2 bg-primary text-primary-foreground hover:bg-primary/90 rounded-lg transition-colors disabled:opacity-50"
              >
                {postMutation.isPending ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <CheckCircle className="w-4 h-4" />
                )}
                <span>Post</span>
              </button>
            )}
            {entry.status === 'posted' && canPost && (
              <button
                onClick={() => {
                  const reason = prompt('Masukkan alasan reverse:');
                  if (reason) {
                    reverseMutation.mutate({
                      reverse_date: new Date().toISOString().split('T')[0],
                      reason,
                    });
                  }
                }}
                disabled={reverseMutation.isPending}
                className="flex items-center gap-2 px-4 py-2 bg-primary text-primary-foreground hover:bg-primary/90 rounded-lg transition-colors disabled:opacity-50"
              >
                {reverseMutation.isPending ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <RotateCcw className="w-4 h-4" />
                )}
                <span>Reverse</span>
              </button>
            )}
          </div>
      </BreadcrumbHeader>

      {/* Entry Information */}
      <div className="rounded-xl border border-border bg-card p-4">
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs font-medium text-muted-foreground">Nomor Jurnal</label>
            <div className="rounded-lg border border-border bg-muted/50 px-3 py-2 font-mono text-sm font-semibold text-foreground">
              {entry.entryNumber}
            </div>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-muted-foreground">Tanggal</label>
            <div className="rounded-lg border border-border bg-muted/50 px-3 py-2 text-sm text-foreground">
              {new Date(entry.entryDate).toLocaleDateString('id-ID', {
                day: '2-digit',
                month: 'long',
                year: 'numeric',
              })}
            </div>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-muted-foreground">Tipe</label>
            <Badge variant="secondary" className="font-medium">
              {entry.entryType === 'manual' ? 'Manual' : 'Auto'}
            </Badge>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-muted-foreground">Status</label>
            <div>
              <StatusDot tone={STATUS_TONES[entry.status] ?? 'off'}>
                {STATUS_LABELS[entry.status] ?? entry.status}
              </StatusDot>
            </div>
          </div>
          <div className="md:col-span-2">
            <label className="mb-1 block text-xs font-medium text-muted-foreground">Deskripsi</label>
            <div className="rounded-lg border border-border bg-muted/50 px-3 py-2 text-sm text-foreground">
              {entry.description}
            </div>
          </div>
          {entry.notes && (
            <div className="md:col-span-2">
              <label className="mb-1 block text-xs font-medium text-muted-foreground">Catatan</label>
              <div className="rounded-lg border border-border bg-muted/50 px-3 py-2 text-sm text-foreground">
                {entry.notes}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Journal Lines */}
      <div>
        <h3 className="mb-2 flex items-center gap-2 text-base font-semibold text-foreground">
          <DollarSign className="h-4 w-4 text-primary" />
          Journal Lines ({entry.lines.length})
        </h3>
        <div className="hidden md:block">
          <DataTable
            scrollHeightClass="max-h-[68vh]"
            columns={lineColumns}
            data={entry.lines}
            keyExtractor={(line) => line.id ?? entry.lines.indexOf(line)}
            emptyMessage="Tidak ada baris jurnal"
            emptyIcon={<ReceiptText className="h-16 w-16 text-muted-foreground" />}
          />
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-card px-4 py-3">
            <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
              <div className="flex items-baseline gap-2">
                <span className="text-xs text-muted-foreground">Total Debit</span>
                <span className="font-mono text-sm font-semibold tabular-nums text-foreground">
                  {formatCurrency(totalDebit)}
                </span>
              </div>
              <div className="flex items-baseline gap-2">
                <span className="text-xs text-muted-foreground">Total Credit</span>
                <span className="font-mono text-sm font-semibold tabular-nums text-foreground">
                  {formatCurrency(totalCredit)}
                </span>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <BalanceStatusBadge isBalanced={isBalanced} />
              {!isBalanced && (
                <span className="text-xs text-red-700 dark:text-red-300">
                  Selisih {formatCurrency(Math.abs(totalDebit - totalCredit))}
                </span>
              )}
            </div>
          </div>
        </div>

        <div className="md:hidden">
          {entry.lines.length === 0 ? (
            <div className="flex flex-col items-center gap-2 rounded-xl border border-border bg-card px-4 py-10 text-center">
              <ReceiptText className="h-10 w-10 text-muted-foreground" />
              <p className="text-sm font-medium text-muted-foreground">Tidak ada baris jurnal</p>
            </div>
          ) : (
            <div className="space-y-3">
              {entry.lines.map((line, index) => (
                <article
                  key={line.id ?? index}
                  className="flex min-w-0 flex-col gap-2.5 rounded-xl border border-border bg-card p-4"
                >
                  <div className="flex min-w-0 flex-col">
                    <span className="font-mono text-xs tabular-nums text-muted-foreground">
                      {line.account?.code || '-'}
                    </span>
                    <span className="truncate text-sm font-medium text-foreground">
                      {line.account?.name || '-'}
                    </span>
                  </div>
                  <p className="truncate text-sm text-muted-foreground">
                    {line.line_description || '-'}
                  </p>
                  <div className="flex items-baseline justify-between gap-2 border-t border-border pt-2">
                    <div className="flex flex-col">
                      <span className="text-[11px] text-muted-foreground">Debit</span>
                      <span className="font-mono text-sm font-semibold tabular-nums text-foreground">
                        {line.debit_amount > 0 ? formatCurrency(line.debit_amount) : '-'}
                      </span>
                    </div>
                    <div className="flex flex-col text-right">
                      <span className="text-[11px] text-muted-foreground">Credit</span>
                      <span className="font-mono text-sm font-semibold tabular-nums text-foreground">
                        {line.credit_amount > 0 ? formatCurrency(line.credit_amount) : '-'}
                      </span>
                    </div>
                  </div>
                  {isCashTransfer && (
                    <div className="grid grid-cols-2 gap-2 border-t border-border pt-2 text-xs">
                      <div>
                        <div className="text-muted-foreground">Saldo Sebelum</div>
                        <div className="font-mono tabular-nums text-foreground">
                          {formatNullableCurrency(line.balanceBefore)}
                        </div>
                      </div>
                      <div className="text-right">
                        <div className="text-muted-foreground">Saldo Sesudah</div>
                        <div className="font-mono tabular-nums text-foreground">
                          {formatNullableCurrency(line.balanceAfter)}
                        </div>
                      </div>
                    </div>
                  )}
                </article>
              ))}
            </div>
          )}
          <div className="mt-3 flex flex-col gap-2 rounded-xl border border-border bg-card px-4 py-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs text-muted-foreground">Total Debit</span>
              <span className="font-mono text-sm font-semibold tabular-nums text-foreground">
                {formatCurrency(totalDebit)}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs text-muted-foreground">Total Credit</span>
              <span className="font-mono text-sm font-semibold tabular-nums text-foreground">
                {formatCurrency(totalCredit)}
              </span>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-2">
              <BalanceStatusBadge isBalanced={isBalanced} />
              {!isBalanced && (
                <span className="text-xs text-red-700 dark:text-red-300">
                  Selisih {formatCurrency(Math.abs(totalDebit - totalCredit))}
                </span>
              )}
            </div>
          </div>
        </div>
      </div>

      {isCashTransfer && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Dokumen Transfer</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <input
              ref={attachmentInputRef}
              type="file"
              accept="image/jpeg,image/png,application/pdf"
              onChange={handleAttachmentChange}
              className="hidden"
            />
            {attachmentContentUrl ? (
              <>
                <div className="flex flex-wrap items-center gap-2 text-sm">
                  {attachmentIsImage ? (
                    <ImageIcon className="h-4 w-4 text-muted-foreground" />
                  ) : (
                    <FileText className="h-4 w-4 text-muted-foreground" />
                  )}
                  <span className="break-all font-medium text-foreground">
                    {attachmentFileName}
                  </span>
                  <a
                    href={attachmentContentUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-sm font-medium text-primary hover:underline"
                  >
                    {attachmentIsPdf ? 'Buka PDF' : 'Buka Dokumen'}
                    <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                </div>

                {attachmentIsImage && (
                  <a
                    href={attachmentContentUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="block w-fit"
                  >
                    <img
                      src={attachmentContentUrl}
                      alt={attachmentFileName}
                      className="max-h-64 max-w-full rounded-lg border object-contain"
                    />
                  </a>
                )}

                {attachmentIsPdf && (
                  <div className="overflow-hidden rounded-lg border bg-muted/30">
                    <div className="flex items-center justify-between gap-3 p-3 text-sm">
                      <span className="truncate text-muted-foreground">
                        {attachmentFileName}
                      </span>
                      <a
                        href={attachmentContentUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="shrink-0 font-medium text-primary hover:underline"
                      >
                        Buka di tab baru
                      </a>
                    </div>
                  </div>
                )}

                {canModifyTransferDocument && (
                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => attachmentInputRef.current?.click()}
                      disabled={
                        uploadAttachmentMutation.isPending ||
                        deleteAttachmentMutation.isPending
                      }
                    >
                      {uploadAttachmentMutation.isPending ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <Upload className="h-4 w-4" />
                      )}
                      Ganti Dokumen
                    </Button>
                    <Button
                      type="button"
                      variant="destructive"
                      size="sm"
                      onClick={() => setDeleteAttachmentOpen(true)}
                      disabled={
                        uploadAttachmentMutation.isPending ||
                        deleteAttachmentMutation.isPending
                      }
                    >
                      {deleteAttachmentMutation.isPending ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <Trash2 className="h-4 w-4" />
                      )}
                      Hapus Dokumen
                    </Button>
                  </div>
                )}
              </>
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-dashed border-border p-3 text-sm text-muted-foreground">
                <span>Belum ada dokumen transfer.</span>
                {canModifyTransferDocument && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => attachmentInputRef.current?.click()}
                    disabled={uploadAttachmentMutation.isPending}
                  >
                    {uploadAttachmentMutation.isPending ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Upload className="h-4 w-4" />
                    )}
                    Unggah Dokumen
                  </Button>
                )}
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {/* Metadata */}
      <div className="rounded-xl border border-border bg-card p-4">
        <h3 className="mb-3 text-base font-semibold text-foreground">Metadata</h3>
        <div className="grid grid-cols-1 gap-3 text-sm md:grid-cols-2">
          <div>
            <span className="text-muted-foreground">Dibuat:</span>
            <span className="ml-2 text-foreground">
              {new Date(entry.createdAt).toLocaleString('id-ID')}
            </span>
          </div>
          {entry.postedAt && (
            <div>
              <span className="text-muted-foreground">Posted:</span>
              <span className="ml-2 text-foreground">
                {new Date(entry.postedAt).toLocaleString('id-ID')}
              </span>
            </div>
          )}
          <div>
            <span className="text-muted-foreground">Diperbarui:</span>
            <span className="ml-2 text-foreground">
              {new Date(entry.updatedAt).toLocaleString('id-ID')}
            </span>
          </div>
        </div>
      </div>

      <Dialog open={deleteOpen} onOpenChange={setDeleteOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Hapus Jurnal?</DialogTitle>
            <DialogDescription>
              Jurnal {entry.entryNumber} akan dihapus permanen. Tindakan ini tidak dapat dibatalkan.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setDeleteOpen(false)}
              disabled={deleteMutation.isPending}
            >
              Batal
            </Button>
            <Button
              variant="destructive"
              size="sm"
              onClick={() => deleteMutation.mutate()}
              disabled={deleteMutation.isPending}
            >
              {deleteMutation.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
              Hapus
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={deleteAttachmentOpen} onOpenChange={setDeleteAttachmentOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Hapus Dokumen Transfer?</DialogTitle>
            <DialogDescription>
              Dokumen transfer untuk jurnal {entry.entryNumber} akan dihapus permanen. Tindakan ini
              tidak dapat dibatalkan.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setDeleteAttachmentOpen(false)}
              disabled={deleteAttachmentMutation.isPending}
            >
              Batal
            </Button>
            <Button
              variant="destructive"
              size="sm"
              onClick={() => deleteAttachmentMutation.mutate()}
              disabled={deleteAttachmentMutation.isPending}
            >
              {deleteAttachmentMutation.isPending && (
                <Loader2 className="h-4 w-4 animate-spin" />
              )}
              Hapus Dokumen
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

