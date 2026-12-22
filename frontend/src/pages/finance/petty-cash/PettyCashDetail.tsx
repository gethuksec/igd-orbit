import { useState } from 'react';
import { useParams, Link } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  Loader2,
  CreditCard,
  Plus,
  CheckCircle,
  XCircle,
  FileText,
  TrendingUp,
  TrendingDown,
  AlertCircle,
} from 'lucide-react';
import {
  financeService,
  type PettyCashTransaction,
} from '../../../services/finance.service';
import { toast } from 'sonner';
import { FormSelect } from '@/components/ui/form-select';
import {
  BreadcrumbHeader,
  DataTable,
  RowsPerPageSelect,
  type Column,
} from '@/components/shared';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';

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

export default function PettyCashDetail() {
  const { id } = useParams<{ id: string }>();
  const queryClient = useQueryClient();
  const [showTransactionForm, setShowTransactionForm] = useState(false);
  const [showReconcileForm, setShowReconcileForm] = useState(false);
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState<10 | 20 | 50 | 100>(20);

  const [transactionForm, setTransactionForm] = useState({
    transaction_date: new Date().toISOString().split('T')[0],
    transaction_type: 'disbursement' as 'disbursement' | 'replenishment',
    amount: 0,
    description: '',
    category: '',
    receipt_url: '',
  });

  const [reconcileForm, setReconcileForm] = useState({
    physical_count: 0,
    variance_explanation: '',
  });

  const { data: fund, isLoading, error } = useQuery({
    queryKey: ['petty-cash-fund', id],
    queryFn: () => financeService.getPettyCashFundById(id!),
    enabled: !!id,
  });

  const transactionMutation = useMutation({
    mutationFn: (data: any) => {
      const { receipt_url, ...rest } = data;
      const trimmedReceipt = typeof receipt_url === 'string' ? receipt_url.trim() : '';
      return financeService.recordPettyCashTransaction(id!, {
        ...rest,
        ...(trimmedReceipt ? { receipt_url: trimmedReceipt } : {}),
      });
    },
    onSuccess: () => {
      toast.success('Transaksi berhasil dicatat');
      queryClient.invalidateQueries({ queryKey: ['petty-cash-fund', id] });
      setShowTransactionForm(false);
      setTransactionForm({
        transaction_date: new Date().toISOString().split('T')[0],
        transaction_type: 'disbursement',
        amount: 0,
        description: '',
        category: '',
        receipt_url: '',
      });
    },
    onError: (error: any) => {
      toast.error(error.response?.data?.message || 'Gagal mencatat transaksi');
    },
  });

  const reconcileMutation = useMutation({
    mutationFn: (data: any) => financeService.reconcilePettyCash(id!, data),
    onSuccess: () => {
      toast.success('Reconcile berhasil');
      queryClient.invalidateQueries({ queryKey: ['petty-cash-fund', id] });
      setShowReconcileForm(false);
      setReconcileForm({
        physical_count: 0,
        variance_explanation: '',
      });
    },
    onError: (error: any) => {
      toast.error(error.response?.data?.message || 'Gagal reconcile');
    },
  });

  const formatCurrency = (amount: number) => {
    return new Intl.NumberFormat('id-ID', {
      style: 'currency',
      currency: 'IDR',
      minimumFractionDigits: 0,
    }).format(amount);
  };

  if (isLoading) {
    return (
      <div className="w-full space-y-3">
        <div className="bg-white dark:bg-gray-900 rounded-xl shadow-md border border-gray-100 dark:border-gray-800 p-16 text-center">
          <Loader2 className="w-16 h-16 text-primary-600 dark:text-primary-400 animate-spin mx-auto mb-4" />
          <p className="text-gray-600 dark:text-gray-400 font-semibold text-lg">Memuat detail petty cash fund...</p>
        </div>
      </div>
    );
  }

  if (error || !fund) {
    return (
      <div className="w-full space-y-3">
        <div className="bg-white dark:bg-gray-900 rounded-xl shadow-md border border-gray-100 dark:border-gray-800 p-16 text-center">
          <CreditCard className="w-16 h-16 text-gray-400 dark:text-gray-500 mx-auto mb-4" />
          <p className="text-gray-600 dark:text-gray-400 font-semibold text-lg">
            {(error as Error)?.message || 'Petty cash fund tidak ditemukan'}
          </p>
          <Link
            to="/finance/petty-cash"
            className="mt-4 inline-flex items-center gap-2 text-primary-600 dark:text-primary-400 hover:text-primary-700 dark:hover:text-primary-300"
          >
            <ArrowLeft className="w-4 h-4" />
            Kembali ke Petty Cash
          </Link>
        </div>
      </div>
    );
  }

  const totalExpenses =
    fund.transactions?.filter((t) => t.transactionType === 'disbursement').reduce((sum, t) => sum + t.amount, 0) || 0;
  const totalReplenishments =
    fund.transactions?.filter((t) => t.transactionType === 'replenishment').reduce((sum, t) => sum + t.amount, 0) || 0;

  const transactions = fund.transactions ?? [];
  const totalPages = Math.max(1, Math.ceil(transactions.length / limit));
  const paginatedTransactions = transactions.slice((page - 1) * limit, page * limit);

  const columns: Column<PettyCashTransaction>[] = [
    {
      key: 'date',
      header: 'Tanggal',
      cell: (transaction) => (
        <span className="whitespace-nowrap font-mono text-sm tabular-nums text-muted-foreground">
          {new Date(transaction.createdAt || transaction.transactionDate).toLocaleDateString('id-ID', {
            day: '2-digit',
            month: 'short',
            year: 'numeric',
          })}
        </span>
      ),
    },
    {
      key: 'type',
      header: 'Tipe',
      cell: (transaction) =>
        transaction.transactionType === 'disbursement' ? (
          <Badge
            variant="outline"
            className="gap-1.5 border-red-200 bg-red-50 font-medium text-red-700 dark:border-red-800 dark:bg-red-950/50 dark:text-red-300"
          >
            <TrendingDown className="h-3 w-3" />
            Disbursement
          </Badge>
        ) : (
          <Badge
            variant="outline"
            className="gap-1.5 border-green-200 bg-green-50 font-medium text-green-700 dark:border-green-800 dark:bg-green-950/50 dark:text-green-300"
          >
            <TrendingUp className="h-3 w-3" />
            Replenishment
          </Badge>
        ),
    },
    {
      key: 'description',
      header: 'Deskripsi',
      cell: (transaction) => (
        <span className="block max-w-[280px] truncate text-sm text-foreground" title={transaction.description}>
          {transaction.description}
        </span>
      ),
    },
    {
      key: 'category',
      header: 'Kategori',
      cell: (transaction) => (
        <span className="whitespace-nowrap text-sm text-muted-foreground">
          {transaction.category || '-'}
        </span>
      ),
    },
    {
      key: 'amount',
      header: 'Jumlah',
      headerClassName: 'text-right',
      className: 'text-right',
      cell: (transaction) => (
        <span
          className={cn(
            'whitespace-nowrap font-mono text-sm font-semibold tabular-nums',
            transaction.transactionType === 'disbursement'
              ? 'text-red-600 dark:text-red-400'
              : 'text-green-600 dark:text-green-400',
          )}
        >
          {transaction.transactionType === 'disbursement' ? '-' : '+'}
          {formatCurrency(transaction.amount)}
        </span>
      ),
    },
  ];

  return (
    <div className="w-full space-y-3">
      {/* Page Header */}
      <BreadcrumbHeader title="Detail Petty Cash Fund" subtitle="Informasi lengkap kas kecil">
        {fund.isActive && (
            <div className="flex items-center gap-2">
              <button
                onClick={() => setShowTransactionForm(true)}
                className="flex items-center gap-2 px-4 py-2 bg-primary text-primary-foreground hover:bg-primary/90 rounded-lg transition-colors"
              >
                <Plus className="w-4 h-4" />
                <span>Record Transaction</span>
              </button>
              <button
                onClick={() => {
                  setReconcileForm({
                    physical_count: fund.currentBalance,
                    variance_explanation: '',
                  });
                  setShowReconcileForm(true);
                }}
                className="flex items-center gap-2 px-4 py-2 bg-primary text-primary-foreground hover:bg-primary/90 rounded-lg transition-colors"
              >
                <CheckCircle className="w-4 h-4" />
                <span>Reconcile</span>
              </button>
            </div>
          )}
      </BreadcrumbHeader>

      {/* Fund Information */}
      <div className="rounded-xl border border-border bg-card p-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <label className="mb-1 block text-xs font-medium text-muted-foreground">Nomor Fund</label>
            <div className="rounded-lg border border-border bg-muted/50 px-3 py-2 font-mono text-sm font-semibold text-foreground">
              {fund.fundNumber}
            </div>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-muted-foreground">Cabang</label>
            <div className="rounded-lg border border-border bg-muted/50 px-3 py-2 text-sm text-foreground">
              {fund.branch?.name || '-'}
            </div>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-muted-foreground">Custodian</label>
            <div className="rounded-lg border border-border bg-muted/50 px-3 py-2 text-sm text-foreground">
              {fund.custodian?.name || '-'}
            </div>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-muted-foreground">Status</label>
            {fund.isActive ? (
              <Badge
                variant="outline"
                className="gap-1.5 border-green-200 bg-green-50 font-medium text-green-700 dark:border-green-800 dark:bg-green-950/50 dark:text-green-300"
              >
                <CheckCircle className="h-3.5 w-3.5" />
                Aktif
              </Badge>
            ) : (
              <Badge variant="outline" className="gap-1.5 font-medium text-muted-foreground">
                <XCircle className="h-3.5 w-3.5" />
                Tidak Aktif
              </Badge>
            )}
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-muted-foreground">Opening Balance</label>
            <div className="rounded-lg border border-border bg-muted/50 px-3 py-2 font-mono text-base font-bold tabular-nums text-foreground">
              {formatCurrency(fund.openingBalance)}
            </div>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-muted-foreground">Current Balance</label>
            <div
              className={`rounded-lg border px-3 py-2 font-mono text-base font-bold tabular-nums ${
                fund.currentBalance < fund.openingBalance * 0.2
                  ? 'border-red-200 bg-red-50 text-red-600 dark:border-red-800 dark:bg-red-950 dark:text-red-400'
                  : fund.currentBalance < fund.openingBalance * 0.5
                    ? 'border-yellow-200 bg-yellow-50 text-yellow-600 dark:border-yellow-800 dark:bg-yellow-950 dark:text-yellow-400'
                    : 'border-green-200 bg-green-50 text-green-600 dark:border-green-800 dark:bg-green-950 dark:text-green-400'
              }`}
            >
              {formatCurrency(fund.currentBalance)}
            </div>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-muted-foreground">Periode Mulai</label>
            <div className="rounded-lg border border-border bg-muted/50 px-3 py-2 text-sm text-foreground">
              {new Date(fund.periodStart).toLocaleDateString('id-ID', {
                day: '2-digit',
                month: 'long',
                year: 'numeric',
              })}
            </div>
          </div>
          {fund.periodEnd && (
            <div>
              <label className="mb-1 block text-xs font-medium text-muted-foreground">Periode Akhir</label>
              <div className="rounded-lg border border-border bg-muted/50 px-3 py-2 text-sm text-foreground">
                {new Date(fund.periodEnd).toLocaleString('id-ID', {
                  day: '2-digit',
                  month: 'long',
                  year: 'numeric',
                })}
              </div>
            </div>
          )}
        </div>

        {/* Balance Alert */}
        {fund.currentBalance < fund.openingBalance * 0.2 && (
          <div className="mt-3 rounded-lg border-l-4 border-red-500 bg-red-50 p-3 dark:bg-red-950/50">
            <div className="flex items-center gap-2">
              <AlertCircle className="h-4 w-4 text-red-600 dark:text-red-400" />
              <p className="text-sm font-semibold text-red-800 dark:text-red-200">
                Saldo rendah! Perlu replenishment. Saldo saat ini:{' '}
                {formatCurrency(fund.currentBalance)}
              </p>
            </div>
          </div>
        )}
      </div>

      {/* Statistics */}
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        <div className="flex items-center gap-3 rounded-xl border border-border bg-card p-4">
          <div className="rounded-lg bg-red-100 p-2 dark:bg-red-950">
            <TrendingDown className="h-4 w-4 text-red-600 dark:text-red-400" />
          </div>
          <div>
            <p className="text-xs font-medium text-muted-foreground">Total Expenses</p>
            <h3 className="font-mono text-lg font-semibold tabular-nums text-foreground">
              {formatCurrency(totalExpenses)}
            </h3>
          </div>
        </div>
        <div className="flex items-center gap-3 rounded-xl border border-border bg-card p-4">
          <div className="rounded-lg bg-green-100 p-2 dark:bg-green-950">
            <TrendingUp className="h-4 w-4 text-green-600 dark:text-green-400" />
          </div>
          <div>
            <p className="text-xs font-medium text-muted-foreground">Total Replenishments</p>
            <h3 className="font-mono text-lg font-semibold tabular-nums text-foreground">
              {formatCurrency(totalReplenishments)}
            </h3>
          </div>
        </div>
      </div>

      {/* Transactions */}
      <div className="space-y-3">
        <h3 className="flex items-center gap-2 text-base font-semibold text-foreground">
          <FileText className="h-4 w-4 text-primary" />
          Transactions ({transactions.length})
        </h3>

        {/* Desktop table (>=md). Mobile uses compact cards below. */}
        <div className="hidden md:block">
          <DataTable
            scrollHeightClass="max-h-[68vh]"
            columns={columns}
            data={paginatedTransactions}
            keyExtractor={(transaction) => transaction.id}
            isLoading={isLoading}
            emptyMessage="Belum ada transaksi"
            emptyIcon={<FileText className="h-16 w-16 text-muted-foreground" />}
          />
        </div>

        {/* Mobile cards (<md) */}
        <div className="md:hidden">
          {paginatedTransactions.length === 0 ? (
            <div className="flex flex-col items-center gap-2 rounded-xl border border-border bg-card px-4 py-10 text-center">
              <FileText className="h-10 w-10 text-muted-foreground" />
              <p className="text-sm font-medium text-muted-foreground">Belum ada transaksi</p>
            </div>
          ) : (
            <div className="space-y-3">
              {paginatedTransactions.map((transaction) => (
                <article
                  key={transaction.id}
                  className="flex min-w-0 flex-col gap-2.5 rounded-xl border border-border bg-card p-4 shadow-sm"
                >
                  <div className="flex items-center justify-between gap-2">
                    {transaction.transactionType === 'disbursement' ? (
                      <Badge
                        variant="outline"
                        className="gap-1.5 border-red-200 bg-red-50 font-medium text-red-700 dark:border-red-800 dark:bg-red-950/50 dark:text-red-300"
                      >
                        <TrendingDown className="h-3 w-3" />
                        Disbursement
                      </Badge>
                    ) : (
                      <Badge
                        variant="outline"
                        className="gap-1.5 border-green-200 bg-green-50 font-medium text-green-700 dark:border-green-800 dark:bg-green-950/50 dark:text-green-300"
                      >
                        <TrendingUp className="h-3 w-3" />
                        Replenishment
                      </Badge>
                    )}
                    <span className="shrink-0 font-mono text-xs tabular-nums text-muted-foreground">
                      {new Date(transaction.createdAt || transaction.transactionDate).toLocaleDateString('id-ID', {
                        day: '2-digit',
                        month: 'short',
                        year: 'numeric',
                      })}
                    </span>
                  </div>
                  <p className="text-sm text-foreground">{transaction.description}</p>
                  <div className="flex items-baseline justify-between gap-2 border-t border-border pt-2">
                    <span className="text-xs text-muted-foreground">{transaction.category || '-'}</span>
                    <span
                      className={cn(
                        'font-mono text-base font-semibold tabular-nums',
                        transaction.transactionType === 'disbursement'
                          ? 'text-red-600 dark:text-red-400'
                          : 'text-green-600 dark:text-green-400',
                      )}
                    >
                      {transaction.transactionType === 'disbursement' ? '-' : '+'}
                      {formatCurrency(transaction.amount)}
                    </span>
                  </div>
                </article>
              ))}
            </div>
          )}
        </div>

        {transactions.length > 0 && (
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
              Menampilkan {paginatedTransactions.length} dari{' '}
              <span className="font-medium tabular-nums text-foreground">{transactions.length}</span>{' '}
              transaksi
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
      </div>

      {/* Transaction Form Modal */}
      {showTransactionForm && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
          <div className="bg-white dark:bg-gray-900 rounded-xl shadow-lg max-w-2xl w-full p-6 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-2xl font-bold text-gray-900 dark:text-gray-100">Record Transaction</h2>
              <button
                onClick={() => setShowTransactionForm(false)}
                className="p-2 text-gray-400 dark:text-gray-500 hover:text-gray-600 dark:hover:text-gray-400 rounded-lg"
              >
                <XCircle className="w-5 h-5" />
              </button>
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                transactionMutation.mutate(transactionForm);
              }}
              className="space-y-4"
            >
              <div>
                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                  Tanggal <span className="text-red-500 dark:text-red-400">*</span>
                </label>
                <input
                  type="date"
                  value={transactionForm.transaction_date}
                  onChange={(e) =>
                    setTransactionForm({ ...transactionForm, transaction_date: e.target.value })
                  }
                  required
                  className="w-full px-4 py-2.5 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-primary-500 focus:border-transparent"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                  Tipe <span className="text-red-500 dark:text-red-400">*</span>
                </label>
                <FormSelect
                  value={transactionForm.transaction_type}
                  onChange={(e) =>
                    setTransactionForm({
                      ...transactionForm,
                      transaction_type: e.target.value as 'disbursement' | 'replenishment',
                    })
                  }
                  required
                >
                  <option value="disbursement">Disbursement</option>
                  <option value="replenishment">Replenishment</option>
                </FormSelect>
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                  Jumlah <span className="text-red-500 dark:text-red-400">*</span>
                </label>
                <input
                  type="number"
                  value={transactionForm.amount || ''}
                  onChange={(e) =>
                    setTransactionForm({
                      ...transactionForm,
                      amount: parseFloat(e.target.value) || 0,
                    })
                  }
                  required
                  min="0"
                  step="0.01"
                  className="w-full px-4 py-2.5 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-primary-500 focus:border-transparent"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                  Deskripsi <span className="text-red-500 dark:text-red-400">*</span>
                </label>
                <textarea
                  value={transactionForm.description}
                  onChange={(e) =>
                    setTransactionForm({ ...transactionForm, description: e.target.value })
                  }
                  required
                  rows={3}
                  className="w-full px-4 py-2.5 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-primary-500 focus:border-transparent"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">Kategori</label>
                <input
                  type="text"
                  value={transactionForm.category}
                  onChange={(e) =>
                    setTransactionForm({ ...transactionForm, category: e.target.value })
                  }
                  placeholder="Opsional"
                  className="w-full px-4 py-2.5 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-primary-500 focus:border-transparent"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">Receipt URL</label>
                <input
                  type="url"
                  value={transactionForm.receipt_url}
                  onChange={(e) =>
                    setTransactionForm({ ...transactionForm, receipt_url: e.target.value })
                  }
                  placeholder="https://..."
                  className="w-full px-4 py-2.5 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-primary-500 focus:border-transparent"
                />
              </div>
              <div className="flex items-center justify-end gap-3 pt-4">
                <button
                  type="button"
                  onClick={() => setShowTransactionForm(false)}
                  className="px-6 py-2.5 border-2 border-gray-300 dark:border-gray-600 text-gray-700 dark:text-gray-300 rounded-lg hover:bg-gray-50 dark:hover:bg-gray-800 transition-colors font-semibold"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={transactionMutation.isPending}
                  className="flex items-center gap-2 px-6 py-2.5 bg-primary-600 text-white rounded-lg hover:bg-primary-700 transition-colors disabled:opacity-50 disabled:cursor-not-allowed font-semibold"
                >
                  {transactionMutation.isPending ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>Menyimpan...</span>
                    </>
                  ) : (
                    <>
                      <Plus className="w-4 h-4" />
                      <span>Simpan</span>
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Reconcile Form Modal */}
      {showReconcileForm && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
          <div className="bg-white dark:bg-gray-900 rounded-xl shadow-lg max-w-lg w-full p-6">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-2xl font-bold text-gray-900 dark:text-gray-100">Reconcile Fund</h2>
              <button
                onClick={() => setShowReconcileForm(false)}
                className="p-2 text-gray-400 dark:text-gray-500 hover:text-gray-600 dark:hover:text-gray-400 rounded-lg"
              >
                <XCircle className="w-5 h-5" />
              </button>
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                reconcileMutation.mutate({
                  physical_count: reconcileForm.physical_count,
                  variance_explanation: reconcileForm.variance_explanation.trim(),
                });
              }}
              className="space-y-4"
            >
              <div>
                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                  Physical Count <span className="text-red-500 dark:text-red-400">*</span>
                </label>
                <input
                  type="number"
                  value={reconcileForm.physical_count || ''}
                  onChange={(e) =>
                    setReconcileForm({
                      ...reconcileForm,
                      physical_count: parseFloat(e.target.value) || 0,
                    })
                  }
                  required
                  min="0"
                  step="0.01"
                  className="w-full px-4 py-2.5 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-primary-500 focus:border-transparent"
                />
                <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">
                  Current Balance: {formatCurrency(fund.currentBalance)}
                </p>
                {reconcileForm.physical_count !== fund.currentBalance && (
                  <p className="text-xs text-red-600 dark:text-red-400 mt-1">
                    Selisih: {formatCurrency(Math.abs(reconcileForm.physical_count - fund.currentBalance))}
                  </p>
                )}
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">Variance Explanation</label>
                <textarea
                  value={reconcileForm.variance_explanation}
                  onChange={(e) => setReconcileForm({ ...reconcileForm, variance_explanation: e.target.value })}
                  rows={3}
                  placeholder="Jelaskan selisih jika ada (opsional)..."
                  className="w-full px-4 py-2.5 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-primary-500 focus:border-transparent"
                />
              </div>
              <div className="flex items-center justify-end gap-3 pt-4">
                <button
                  type="button"
                  onClick={() => setShowReconcileForm(false)}
                  className="px-6 py-2.5 border-2 border-gray-300 dark:border-gray-600 text-gray-700 dark:text-gray-300 rounded-lg hover:bg-gray-50 dark:hover:bg-gray-800 transition-colors font-semibold"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={reconcileMutation.isPending}
                  className="flex items-center gap-2 px-6 py-2.5 bg-primary-600 text-white rounded-lg hover:bg-primary-700 transition-colors disabled:opacity-50 disabled:cursor-not-allowed font-semibold"
                >
                  {reconcileMutation.isPending ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>Menyimpan...</span>
                    </>
                  ) : (
                    <>
                      <CheckCircle className="w-4 h-4" />
                      <span>Reconcile</span>
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

