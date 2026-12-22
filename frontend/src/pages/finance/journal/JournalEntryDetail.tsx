import { useState } from 'react';
import { useParams, useNavigate, Link } from 'react-router-dom';
import { BreadcrumbHeader, DataTable, type Column } from '@/components/shared';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  Loader2,
  ReceiptText,
  CheckCircle,
  XCircle,
  Clock,
  Edit,
  RotateCcw,
  FileText,
  DollarSign,
  AlertCircle,
  Trash2,
} from 'lucide-react';
import { financeService, type JournalEntry, type JournalLine } from '../../../services/finance.service';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';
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

const STATUS_LABELS: Record<JournalEntry['status'], string> = {
  draft: 'Draft',
  posted: 'Posted',
  locked: 'Terkunci',
  reversed: 'Dibalik',
};

const STATUS_BADGE_CLASSES: Record<JournalEntry['status'], string> = {
  draft: 'border-border bg-muted text-muted-foreground dark:border-gray-700',
  posted:
    'border-green-200 bg-green-50 text-green-700 dark:border-green-800 dark:bg-green-950/50 dark:text-green-300',
  locked:
    'border-blue-200 bg-blue-50 text-blue-700 dark:border-blue-800 dark:bg-blue-950/50 dark:text-blue-300',
  reversed:
    'border-red-200 bg-red-50 text-red-700 dark:border-red-800 dark:bg-red-950/50 dark:text-red-300',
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
  if (isBalanced) {
    return (
      <Badge
        variant="outline"
        className="gap-1.5 border-green-200 bg-green-50 text-green-700 dark:border-green-800 dark:bg-green-950/50 dark:text-green-300"
      >
        <CheckCircle className="h-3.5 w-3.5" />
        Seimbang
      </Badge>
    );
  }
  return (
    <Badge
      variant="outline"
      className="gap-1.5 border-red-200 bg-red-50 text-red-700 dark:border-red-800 dark:bg-red-950/50 dark:text-red-300"
    >
      <AlertCircle className="h-3.5 w-3.5" />
      Tidak seimbang
    </Badge>
  );
}

export default function JournalEntryDetail() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [deleteOpen, setDeleteOpen] = useState(false);
  const roles = getCurrentUserRoles().map((role) => role.toUpperCase());
  const canManage = roles.some((role) => JOURNAL_MANAGE_ROLES.includes(role));
  const canPost = roles.some((role) => JOURNAL_POST_ROLES.includes(role));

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

  const formatCurrency = (amount: number) => {
    return new Intl.NumberFormat('id-ID', {
      style: 'currency',
      currency: 'IDR',
      minimumFractionDigits: 0,
    }).format(amount);
  };

  const calculateTotalDebit = (entry: JournalEntry) => {
    return entry.lines.reduce((sum, line) => sum + (line.debit_amount || 0), 0);
  };

  const calculateTotalCredit = (entry: JournalEntry) => {
    return entry.lines.reduce((sum, line) => sum + (line.credit_amount || 0), 0);
  };

  const getStatusColor = (status: JournalEntry['status']) => {
    return STATUS_BADGE_CLASSES[status] ?? 'border-border bg-muted text-muted-foreground';
  };

  const getStatusIcon = (status: string) => {
    switch (status) {
      case 'draft':
        return <Clock className="w-4 h-4" />;
      case 'posted':
        return <CheckCircle className="w-4 h-4" />;
      case 'reversed':
        return <XCircle className="w-4 h-4" />;
      default:
        return <FileText className="w-4 h-4" />;
    }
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
              <Badge
                variant="outline"
                className={cn('gap-1.5 font-medium', getStatusColor(entry.status))}
              >
                {getStatusIcon(entry.status)}
                {STATUS_LABELS[entry.status] ?? entry.status}
              </Badge>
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
    </div>
  );
}

