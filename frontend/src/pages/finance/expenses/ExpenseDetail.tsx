import { useState } from 'react';
import { useParams, Link } from 'react-router-dom';
import { BreadcrumbHeader } from '@/components/shared';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  Loader2,
  Wallet,
  CheckCircle,
  XCircle,
  Clock,
  Edit,
  DollarSign,
} from 'lucide-react';
import { financeService } from '../../../services/finance.service';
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
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { FormSelect } from '@/components/ui/form-select';
import CoaSelect from '@/components/shared/CoaSelect';

const DECISION_ROLES = ['SUPERADMIN', 'OWNER', 'MU', 'MS', 'SPV-FO', 'HS'];
const PAY_ROLES = ['SUPERADMIN', 'OWNER', 'SPV-FO', 'AO'];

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

export default function ExpenseDetail() {
  const { id } = useParams<{ id: string }>();
  const queryClient = useQueryClient();
  const [payOpen, setPayOpen] = useState(false);
  const [payForm, setPayForm] = useState({
    payment_date: new Date().toISOString().split('T')[0],
    payment_method: 'cash' as 'cash' | 'transfer' | 'check',
    bank_account_id: '',
    notes: '',
  });
  const roles = getCurrentUserRoles().map((role) => role.toUpperCase());
  const canApprove = roles.some((role) => DECISION_ROLES.includes(role));
  const canPay = roles.some((role) => PAY_ROLES.includes(role));

  const { data: expense, isLoading, error } = useQuery({
    queryKey: ['expense', id],
    queryFn: () => financeService.getExpenseById(id!),
    enabled: !!id,
  });

  const approveMutation = useMutation({
    mutationFn: (data: { notes?: string }) => financeService.approveExpense(id!, data),
    onSuccess: () => {
      toast.success('Pengeluaran berhasil disetujui');
      queryClient.invalidateQueries({ queryKey: ['expense', id] });
      queryClient.invalidateQueries({ queryKey: ['expenses'] });
    },
    onError: (error: any) => {
      toast.error(error.response?.data?.message || 'Gagal menyetujui pengeluaran');
    },
  });

  const rejectMutation = useMutation({
    mutationFn: (data: { rejection_reason: string }) => financeService.rejectExpense(id!, data),
    onSuccess: () => {
      toast.success('Pengeluaran berhasil ditolak');
      queryClient.invalidateQueries({ queryKey: ['expense', id] });
      queryClient.invalidateQueries({ queryKey: ['expenses'] });
    },
    onError: (error: any) => {
      toast.error(error.response?.data?.message || 'Gagal menolak pengeluaran');
    },
  });

  const payMutation = useMutation({
    mutationFn: (data: {
      payment_date: string;
      payment_method: 'cash' | 'transfer' | 'check';
      bank_account_id?: string;
      notes?: string;
    }) => financeService.payExpense(id!, data),
    onSuccess: () => {
      toast.success('Pengeluaran berhasil dibayar');
      queryClient.invalidateQueries({ queryKey: ['expense', id] });
      queryClient.invalidateQueries({ queryKey: ['expenses'] });
      setPayOpen(false);
      setPayForm({
        payment_date: new Date().toISOString().split('T')[0],
        payment_method: 'cash',
        bank_account_id: '',
        notes: '',
      });
    },
    onError: (error: any) => {
      toast.error(error.response?.data?.message || 'Gagal membayar pengeluaran');
    },
  });

  const handlePaySubmit = (e: React.FormEvent) => {
    e.preventDefault();
    payMutation.mutate({
      payment_date: payForm.payment_date,
      payment_method: payForm.payment_method,
      ...(payForm.bank_account_id ? { bank_account_id: payForm.bank_account_id } : {}),
      notes: payForm.notes.trim() || undefined,
    });
  };

  const formatCurrency = (amount: number) => {
    return new Intl.NumberFormat('id-ID', {
      style: 'currency',
      currency: 'IDR',
      minimumFractionDigits: 0,
    }).format(amount);
  };

  const getStatusColor = (status: string) => {
    switch (status) {
      case 'pending':
        return 'bg-yellow-100 dark:bg-yellow-950 text-yellow-800 dark:text-yellow-200 border-yellow-200 dark:border-yellow-800';
      case 'approved':
        return 'bg-green-100 dark:bg-green-950 text-green-800 dark:text-green-200 border-green-200 dark:border-green-800';
      case 'rejected':
        return 'bg-red-100 dark:bg-red-950 text-red-800 dark:text-red-200 border-red-200 dark:border-red-800';
      case 'paid':
        return 'bg-blue-100 dark:bg-blue-950 text-blue-800 dark:text-blue-200 border-blue-200 dark:border-blue-800';
      default:
        return 'bg-gray-100 dark:bg-gray-800 text-gray-800 dark:text-gray-200 border-gray-200 dark:border-gray-700';
    }
  };

  const getStatusIcon = (status: string) => {
    switch (status) {
      case 'pending':
        return <Clock className="w-4 h-4" />;
      case 'approved':
        return <CheckCircle className="w-4 h-4" />;
      case 'rejected':
        return <XCircle className="w-4 h-4" />;
      case 'paid':
        return <DollarSign className="w-4 h-4" />;
      default:
        return <Wallet className="w-4 h-4" />;
    }
  };

  if (isLoading) {
    return (
      <div className="w-full space-y-3">
        <div className="bg-white dark:bg-gray-900 rounded-xl shadow-md border border-gray-100 dark:border-gray-800 p-16 text-center">
          <Loader2 className="w-16 h-16 text-primary-600 dark:text-primary-400 animate-spin mx-auto mb-4" />
          <p className="text-gray-600 dark:text-gray-400 font-semibold text-lg">Memuat detail pengeluaran...</p>
        </div>
      </div>
    );
  }

  if (error || !expense) {
    return (
      <div className="w-full space-y-3">
        <div className="bg-white dark:bg-gray-900 rounded-xl shadow-md border border-gray-100 dark:border-gray-800 p-16 text-center">
          <Wallet className="w-16 h-16 text-gray-400 dark:text-gray-500 mx-auto mb-4" />
          <p className="text-gray-600 dark:text-gray-400 font-semibold text-lg">
            {(error as Error)?.message || 'Pengeluaran tidak ditemukan'}
          </p>
          <Link
            to="/finance/expenses"
            className="mt-4 inline-flex items-center gap-2 text-primary-600 dark:text-primary-400 hover:text-primary-700 dark:hover:text-primary-300"
          >
            <ArrowLeft className="w-4 h-4" />
            Kembali ke Pengeluaran
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="w-full space-y-3">
      {/* Page Header */}
      <BreadcrumbHeader title="Detail Pengeluaran" subtitle="Informasi lengkap pengeluaran">
        <div className="flex items-center gap-2">
            {expense.status === 'pending' && (
              <>
                <Link
                  to={`/finance/expenses/${expense.id}/edit`}
                  className="flex items-center gap-2 px-4 py-2 bg-primary text-primary-foreground hover:bg-primary/90 rounded-lg transition-colors"
                >
                  <Edit className="w-4 h-4" />
                  <span>Edit</span>
                </Link>
                {canApprove && (
                  <>
                    <button
                      onClick={() => {
                        const notes = prompt('Tambahkan catatan persetujuan (opsional):');
                        if (notes !== null) {
                          approveMutation.mutate({ notes: notes || undefined });
                        }
                      }}
                      disabled={approveMutation.isPending}
                      className="flex items-center gap-2 px-4 py-2 bg-primary text-primary-foreground hover:bg-primary/90 rounded-lg transition-colors disabled:opacity-50"
                    >
                      {approveMutation.isPending ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <CheckCircle className="w-4 h-4" />
                      )}
                      <span>Approve</span>
                    </button>
                    <button
                      onClick={() => {
                        const reason = prompt('Masukkan alasan penolakan:');
                        if (reason) {
                          rejectMutation.mutate({ rejection_reason: reason });
                        }
                      }}
                      disabled={rejectMutation.isPending}
                      className="flex items-center gap-2 px-4 py-2 bg-primary text-primary-foreground hover:bg-primary/90 rounded-lg transition-colors disabled:opacity-50"
                    >
                      {rejectMutation.isPending ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <XCircle className="w-4 h-4" />
                      )}
                      <span>Reject</span>
                    </button>
                  </>
                )}
              </>
            )}
            {expense.status === 'approved' && canPay && (
              <button
                onClick={() => setPayOpen(true)}
                disabled={payMutation.isPending}
                className="flex items-center gap-2 px-4 py-2 bg-primary text-primary-foreground hover:bg-primary/90 rounded-lg transition-colors disabled:opacity-50"
              >
                {payMutation.isPending ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <DollarSign className="w-4 h-4" />
                )}
                <span>Pay</span>
              </button>
            )}
          </div>
      </BreadcrumbHeader>

      {/* Expense Information */}
      <div className="bg-white dark:bg-gray-900 rounded-xl shadow-md border border-gray-100 dark:border-gray-800 p-6">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6 mb-6">
          <div>
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">Nomor Pengeluaran</label>
            <div className="text-base font-mono font-semibold text-gray-900 dark:text-gray-100 bg-gray-50 dark:bg-gray-950 px-4 py-2 rounded-lg border border-gray-200 dark:border-gray-700">
              {expense.expenseNumber}
            </div>
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">Tanggal</label>
            <div className="text-base text-gray-900 dark:text-gray-100 bg-gray-50 dark:bg-gray-950 px-4 py-2 rounded-lg border border-gray-200 dark:border-gray-700">
              {new Date(expense.expenseDate).toLocaleDateString('id-ID', {
                day: '2-digit',
                month: 'long',
                year: 'numeric',
              })}
            </div>
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">Kategori</label>
            <div className="text-base text-gray-900 dark:text-gray-100 bg-gray-50 dark:bg-gray-950 px-4 py-2 rounded-lg border border-gray-200 dark:border-gray-700">
              {expense.expenseCategory}
            </div>
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">Status</label>
            <span
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-sm font-semibold border ${getStatusColor(
                expense.status,
              )}`}
            >
              {getStatusIcon(expense.status)}
              {expense.status === 'pending'
                ? 'Pending'
                : expense.status === 'approved'
                  ? 'Approved'
                  : expense.status === 'rejected'
                    ? 'Rejected'
                    : 'Paid'}
            </span>
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">Jumlah</label>
            <div className="text-base font-semibold text-gray-900 dark:text-gray-100 bg-gray-50 dark:bg-gray-950 px-4 py-2 rounded-lg border border-gray-200 dark:border-gray-700">
              {formatCurrency(expense.amount)}
            </div>
          </div>
          {expense.taxAmount && expense.taxAmount > 0 && (
            <div>
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">Pajak</label>
              <div className="text-base text-gray-900 dark:text-gray-100 bg-gray-50 dark:bg-gray-950 px-4 py-2 rounded-lg border border-gray-200 dark:border-gray-700">
                {formatCurrency(expense.taxAmount)}
              </div>
            </div>
          )}
          <div>
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">Total</label>
            <div className="text-lg font-bold text-primary-600 dark:text-primary-400 bg-primary-50 dark:bg-primary-950 px-4 py-2 rounded-lg border border-primary-200 dark:border-primary-800">
              {formatCurrency(expense.totalAmount)}
            </div>
          </div>
          {expense.paymentMethod && (
            <div>
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">Metode Pembayaran</label>
              <div className="text-base text-gray-900 dark:text-gray-100 bg-gray-50 dark:bg-gray-950 px-4 py-2 rounded-lg border border-gray-200 dark:border-gray-700">
                {expense.paymentMethod === 'cash'
                  ? 'Cash'
                  : expense.paymentMethod === 'transfer'
                    ? 'Transfer'
                    : expense.paymentMethod === 'check'
                      ? 'Check'
                      : 'Petty Cash'}
              </div>
            </div>
          )}
          <div className="md:col-span-2">
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">Deskripsi</label>
            <div className="text-base text-gray-900 dark:text-gray-100 bg-gray-50 dark:bg-gray-950 px-4 py-2 rounded-lg border border-gray-200 dark:border-gray-700">
              {expense.description}
            </div>
          </div>
          {expense.notes && (
            <div className="md:col-span-2">
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">Catatan</label>
              <div className="text-base text-gray-900 dark:text-gray-100 bg-gray-50 dark:bg-gray-950 px-4 py-2 rounded-lg border border-gray-200 dark:border-gray-700">
                {expense.notes}
              </div>
            </div>
          )}
          {expense.rejectionReason && (
            <div className="md:col-span-2">
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">Alasan Penolakan</label>
              <div className="text-base text-red-900 dark:text-red-100 bg-red-50 dark:bg-red-950 px-4 py-2 rounded-lg border border-red-200 dark:border-red-800">
                {expense.rejectionReason}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Metadata */}
      <div className="bg-white dark:bg-gray-900 rounded-xl shadow-md border border-gray-100 dark:border-gray-800 p-6">
        <h3 className="text-xl font-bold text-gray-900 dark:text-gray-100 mb-4">Metadata</h3>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-sm">
          <div>
            <span className="text-gray-600 dark:text-gray-400">Dibuat:</span>
            <span className="ml-2 text-gray-900 dark:text-gray-100">
              {new Date(expense.createdAt).toLocaleString('id-ID')}
            </span>
          </div>
          {expense.approvedAt && (
            <div>
              <span className="text-gray-600 dark:text-gray-400">Disetujui:</span>
              <span className="ml-2 text-gray-900 dark:text-gray-100">
                {new Date(expense.approvedAt).toLocaleString('id-ID')}
              </span>
            </div>
          )}
          {expense.rejectedAt && (
            <div>
              <span className="text-gray-600 dark:text-gray-400">Ditolak:</span>
              <span className="ml-2 text-gray-900 dark:text-gray-100">
                {new Date(expense.rejectedAt).toLocaleString('id-ID')}
              </span>
            </div>
          )}
          {expense.paidAt && (
            <div>
              <span className="text-gray-600 dark:text-gray-400">Dibayar:</span>
              <span className="ml-2 text-gray-900 dark:text-gray-100">
                {new Date(expense.paidAt).toLocaleString('id-ID')}
              </span>
            </div>
          )}
          <div>
            <span className="text-gray-600 dark:text-gray-400">Diperbarui:</span>
            <span className="ml-2 text-gray-900 dark:text-gray-100">
              {new Date(expense.updatedAt).toLocaleString('id-ID')}
            </span>
          </div>
        </div>
      </div>

      <Dialog open={payOpen} onOpenChange={setPayOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Bayar Pengeluaran</DialogTitle>
            <DialogDescription>
              {expense.expenseNumber} — {formatCurrency(expense.totalAmount)}
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handlePaySubmit} className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="pay-method">Metode Pembayaran</Label>
              <FormSelect
                id="pay-method"
                value={payForm.payment_method}
                onChange={(e) =>
                  setPayForm({
                    ...payForm,
                    payment_method: e.target.value as 'cash' | 'transfer' | 'check',
                  })
                }
                required
              >
                <option value="cash">Cash</option>
                <option value="transfer">Transfer</option>
                <option value="check">Check</option>
              </FormSelect>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="pay-bank">Akun Kas / Bank</Label>
              <CoaSelect
                id="pay-bank"
                value={payForm.bank_account_id}
                onChange={(value) => setPayForm({ ...payForm, bank_account_id: value })}
                allowedAccountTypes={['ASSET']}
                accountSubType={['Kas', 'Bank']}
                placeholder="Pilih akun kas/bank…"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="pay-notes">Catatan</Label>
              <Textarea
                id="pay-notes"
                value={payForm.notes}
                onChange={(e) => setPayForm({ ...payForm, notes: e.target.value })}
                rows={2}
                placeholder="Catatan pembayaran (opsional)…"
              />
            </div>
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setPayOpen(false)}
                disabled={payMutation.isPending}
              >
                Batal
              </Button>
              <Button type="submit" size="sm" disabled={payMutation.isPending}>
                {payMutation.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
                Pay
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}

