import { useState } from 'react';
import { useParams, useNavigate, Link } from 'react-router-dom';
import { BreadcrumbHeader } from '@/components/shared';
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
import { financeService, type JournalEntry } from '../../../services/finance.service';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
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

  const getStatusColor = (status: string) => {
    switch (status) {
      case 'draft':
        return 'bg-yellow-100 dark:bg-yellow-950 text-yellow-800 dark:text-yellow-200 border-yellow-200 dark:border-yellow-800';
      case 'posted':
        return 'bg-green-100 dark:bg-green-950 text-green-800 dark:text-green-200 border-green-200 dark:border-green-800';
      case 'reversed':
        return 'bg-red-100 dark:bg-red-950 text-red-800 dark:text-red-200 border-red-200 dark:border-red-800';
      default:
        return 'bg-gray-100 dark:bg-gray-800 text-gray-800 dark:text-gray-200 border-gray-200 dark:border-gray-700';
    }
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
        <div className="bg-white dark:bg-gray-900 rounded-xl shadow-md border border-gray-100 dark:border-gray-800 p-16 text-center">
          <Loader2 className="w-16 h-16 text-primary-600 dark:text-primary-400 animate-spin mx-auto mb-4" />
          <p className="text-gray-600 dark:text-gray-400 font-semibold text-lg">Memuat detail jurnal...</p>
        </div>
      </div>
    );
  }

  if (error || !entry) {
    return (
      <div className="w-full space-y-3">
        <div className="bg-white dark:bg-gray-900 rounded-xl shadow-md border border-gray-100 dark:border-gray-800 p-16 text-center">
          <ReceiptText className="w-16 h-16 text-gray-400 dark:text-gray-500 mx-auto mb-4" />
          <p className="text-gray-600 dark:text-gray-400 font-semibold text-lg">
            {(error as Error)?.message || 'Jurnal tidak ditemukan'}
          </p>
          <Link
            to="/finance/journal"
            className="mt-4 inline-flex items-center gap-2 text-primary-600 dark:text-primary-400 hover:text-primary-700 dark:hover:text-primary-300"
          >
            <ArrowLeft className="w-4 h-4" />
            Kembali ke Jurnal Umum
          </Link>
        </div>
      </div>
    );
  }

  const totalDebit = calculateTotalDebit(entry);
  const totalCredit = calculateTotalCredit(entry);
  const isBalanced = Math.abs(totalDebit - totalCredit) < 0.01;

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
      <div className="bg-white dark:bg-gray-900 rounded-xl shadow-md border border-gray-100 dark:border-gray-800 p-6">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6 mb-6">
          <div>
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">Nomor Jurnal</label>
            <div className="text-base font-mono font-semibold text-gray-900 dark:text-gray-100 bg-gray-50 dark:bg-gray-950 px-4 py-2 rounded-lg border border-gray-200 dark:border-gray-700">
              {entry.entryNumber}
            </div>
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">Tanggal</label>
            <div className="text-base text-gray-900 dark:text-gray-100 bg-gray-50 dark:bg-gray-950 px-4 py-2 rounded-lg border border-gray-200 dark:border-gray-700">
              {new Date(entry.entryDate).toLocaleDateString('id-ID', {
                day: '2-digit',
                month: 'long',
                year: 'numeric',
              })}
            </div>
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">Tipe</label>
            <div className="text-base text-gray-900 dark:text-gray-100 bg-gray-50 dark:bg-gray-950 px-4 py-2 rounded-lg border border-gray-200 dark:border-gray-700">
              {entry.entryType === 'manual' ? 'Manual' : 'Auto'}
            </div>
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">Status</label>
            <span
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-sm font-semibold border ${getStatusColor(
                entry.status,
              )}`}
            >
              {getStatusIcon(entry.status)}
              {entry.status === 'draft'
                ? 'Draft'
                : entry.status === 'posted'
                  ? 'Posted'
                  : entry.status === 'reversed'
                    ? 'Dibalik'
                    : entry.status}
            </span>
          </div>
          <div className="md:col-span-2">
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">Deskripsi</label>
            <div className="text-base text-gray-900 dark:text-gray-100 bg-gray-50 dark:bg-gray-950 px-4 py-2 rounded-lg border border-gray-200 dark:border-gray-700">
              {entry.description}
            </div>
          </div>
          {entry.notes && (
            <div className="md:col-span-2">
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">Catatan</label>
              <div className="text-base text-gray-900 dark:text-gray-100 bg-gray-50 dark:bg-gray-950 px-4 py-2 rounded-lg border border-gray-200 dark:border-gray-700">
                {entry.notes}
              </div>
            </div>
          )}
        </div>

        {/* Balance Check */}
        {!isBalanced && (
          <div className="mb-6 p-4 bg-red-50 dark:bg-red-950 border-l-4 border-red-500 rounded-lg">
            <div className="flex items-center gap-2">
              <AlertCircle className="w-5 h-5 text-red-600 dark:text-red-400" />
              <p className="text-red-800 dark:text-red-200 font-semibold">
                Jurnal tidak seimbang! Debit: {formatCurrency(totalDebit)}, Credit:{' '}
                {formatCurrency(totalCredit)}
              </p>
            </div>
          </div>
        )}
      </div>

      {/* Journal Lines */}
      <div className="bg-white dark:bg-gray-900 rounded-xl shadow-md border border-gray-100 dark:border-gray-800 p-6">
        <h3 className="text-xl font-bold text-gray-900 dark:text-gray-100 mb-4 flex items-center gap-2">
          <DollarSign className="w-5 h-5 text-primary-600 dark:text-primary-400" />
          Journal Lines ({entry.lines.length})
        </h3>
        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-gray-200 dark:divide-gray-700">
            <thead className="bg-gradient-to-r from-gray-50 dark:from-gray-900 via-gray-50 dark:via-gray-900 to-gray-100 dark:to-gray-800">
              <tr>
                <th className="px-4 py-3 text-left text-xs font-bold text-gray-700 dark:text-gray-300 uppercase">
                  Account
                </th>
                <th className="px-4 py-3 text-left text-xs font-bold text-gray-700 dark:text-gray-300 uppercase">
                  Deskripsi
                </th>
                <th className="px-4 py-3 text-right text-xs font-bold text-gray-700 dark:text-gray-300 uppercase">
                  Debit
                </th>
                <th className="px-4 py-3 text-right text-xs font-bold text-gray-700 dark:text-gray-300 uppercase">
                  Credit
                </th>
              </tr>
            </thead>
            <tbody className="bg-white dark:bg-gray-900 divide-y divide-gray-100 dark:divide-gray-800">
              {entry.lines.map((line, index) => (
                <tr
                  key={line.id || index}
                  className="hover:bg-gradient-to-r hover:from-gray-50 dark:hover:from-gray-900 hover:to-white dark:hover:to-gray-900 transition-all duration-200"
                >
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-sm text-gray-600 dark:text-gray-400">
                        {line.account?.code || '-'}
                      </span>
                      <span className="text-sm font-medium text-gray-900 dark:text-gray-100">
                        {line.account?.name || '-'}
                      </span>
                    </div>
                  </td>
                  <td className="px-4 py-3">
                    <div className="text-sm text-gray-900 dark:text-gray-100">{line.line_description || '-'}</div>
                  </td>
                  <td className="px-4 py-3 text-right">
                    <div className="text-sm font-semibold text-gray-900 dark:text-gray-100">
                      {line.debit_amount > 0 ? formatCurrency(line.debit_amount) : '-'}
                    </div>
                  </td>
                  <td className="px-4 py-3 text-right">
                    <div className="text-sm font-semibold text-gray-900 dark:text-gray-100">
                      {line.credit_amount > 0 ? formatCurrency(line.credit_amount) : '-'}
                    </div>
                  </td>
                </tr>
              ))}
              <tr className="bg-gradient-to-r from-gray-50 dark:from-gray-900 to-gray-100 dark:to-gray-800 font-bold">
                <td colSpan={2} className="px-4 py-3 text-right">
                  <span className="text-gray-900 dark:text-gray-100">Total:</span>
                </td>
                <td className="px-4 py-3 text-right">
                  <span className={`text-gray-900 ${!isBalanced ? 'text-red-600 dark:text-red-400' : ''}`}>
                    {formatCurrency(totalDebit)}
                  </span>
                </td>
                <td className="px-4 py-3 text-right">
                  <span className={`text-gray-900 ${!isBalanced ? 'text-red-600 dark:text-red-400' : ''}`}>
                    {formatCurrency(totalCredit)}
                  </span>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      {/* Metadata */}
      <div className="bg-white dark:bg-gray-900 rounded-xl shadow-md border border-gray-100 dark:border-gray-800 p-6">
        <h3 className="text-xl font-bold text-gray-900 dark:text-gray-100 mb-4">Metadata</h3>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-sm">
          <div>
            <span className="text-gray-600 dark:text-gray-400">Dibuat:</span>
            <span className="ml-2 text-gray-900 dark:text-gray-100">
              {new Date(entry.createdAt).toLocaleString('id-ID')}
            </span>
          </div>
          {entry.postedAt && (
            <div>
              <span className="text-gray-600 dark:text-gray-400">Posted:</span>
              <span className="ml-2 text-gray-900 dark:text-gray-100">
                {new Date(entry.postedAt).toLocaleString('id-ID')}
              </span>
            </div>
          )}
          <div>
            <span className="text-gray-600 dark:text-gray-400">Diperbarui:</span>
            <span className="ml-2 text-gray-900 dark:text-gray-100">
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

