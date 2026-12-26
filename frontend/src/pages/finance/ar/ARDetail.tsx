import { useState } from 'react';
import {
  BreadcrumbHeader,
  DataTable,
  RowsPerPageSelect,
  StatusDot,
  type Column,
  type StatusTone,
} from '@/components/shared';
import { useParams, Link } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  Loader2,
  Receipt,
  Plus,
  XCircle,
  FileText,
  DollarSign,
} from 'lucide-react';
import {
  financeService,
  type AccountsReceivable,
} from '../../../services/finance.service';
import { toast } from 'sonner';
import { FormSelect } from '@/components/ui/form-select';
import CoaSelect from '@/components/shared/CoaSelect';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { CurrencyInput } from '@/components/ui/currency-input';
import { toNullableNumber } from '@/utils/numberInput';

const PAYMENT_ROLES = ['SUPERADMIN', 'OWNER', 'SPV-FO', 'AO'];
const WRITE_OFF_ROLES = ['SUPERADMIN', 'OWNER', 'SPV-FO'];

const STATUS_LABELS: Record<AccountsReceivable['status'], string> = {
  open: 'Open',
  partial: 'Partial',
  paid: 'Paid',
  written_off: 'Written Off',
};

const STATUS_TONES: Record<AccountsReceivable['status'], StatusTone> = {
  open: 'warn',
  partial: 'info',
  paid: 'ok',
  written_off: 'bad',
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

export default function ARDetail() {
  const { customerId } = useParams<{ customerId: string }>();
  const queryClient = useQueryClient();
  const [showPaymentForm, setShowPaymentForm] = useState(false);
  const [selectedARId, setSelectedARId] = useState<string>('');
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState<10 | 20 | 50 | 100>(20);
  const roles = getCurrentUserRoles().map((role) => role.toUpperCase());
  const canRecordPayment = roles.some((role) => PAYMENT_ROLES.includes(role));
  const canWriteOff = roles.some((role) => WRITE_OFF_ROLES.includes(role));

  const [paymentForm, setPaymentForm] = useState<{
    payment_date: string;
    amount: number | null;
    payment_method: 'cash' | 'transfer' | 'check';
    bank_account_id: string;
    reference_number: string;
    notes: string;
  }>({
    payment_date: new Date().toISOString().split('T')[0],
    amount: null,
    payment_method: 'cash',
    bank_account_id: '',
    reference_number: '',
    notes: '',
  });

  const { data: arList, isLoading, error } = useQuery({
    queryKey: ['customer-ar', customerId],
    queryFn: () => financeService.getCustomerAR(customerId!),
    enabled: !!customerId,
  });

  const paymentMutation = useMutation({
    mutationFn: (data: any) => financeService.recordARPayment(selectedARId, data),
    onSuccess: () => {
      toast.success('Pembayaran berhasil dicatat');
      queryClient.invalidateQueries({ queryKey: ['customer-ar', customerId] });
      queryClient.invalidateQueries({ queryKey: ['ar-aging-report'] });
      setShowPaymentForm(false);
      setPaymentForm({
        payment_date: new Date().toISOString().split('T')[0],
        amount: null,
        payment_method: 'cash',
        bank_account_id: '',
        reference_number: '',
        notes: '',
      });
    },
    onError: (error: any) => {
      toast.error(error.response?.data?.message || 'Gagal mencatat pembayaran');
    },
  });

  const writeOffMutation = useMutation({
    mutationFn: ({
      arId,
      data,
    }: {
      arId: string;
      data: { write_off_date: string; reason: string; notes?: string };
    }) => {
      const ar = arList?.find((ar) => ar.id === arId);
      if (!ar) throw new Error('AR not found');
      return financeService.writeOffAR(arId, data);
    },
    onSuccess: () => {
      toast.success('Write-off berhasil');
      queryClient.invalidateQueries({ queryKey: ['customer-ar', customerId] });
      queryClient.invalidateQueries({ queryKey: ['ar-aging-report'] });
      setSelectedARId('');
    },
    onError: (error: any) => {
      toast.error(error.response?.data?.message || 'Gagal write-off');
    },
  });

  const formatCurrency = (amount: number) => {
    return new Intl.NumberFormat('id-ID', {
      style: 'currency',
      currency: 'IDR',
      minimumFractionDigits: 0,
    }).format(amount);
  };

  const formatInvoiceDate = (value: string) =>
    new Date(value).toLocaleDateString('id-ID', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    });

  const formatDueDate = (value: string) => new Date(value).toLocaleDateString('id-ID');

  const getAgingColor = (days: number) => {
    if (days <= 30) return 'text-green-600 dark:text-green-400';
    if (days <= 60) return 'text-yellow-600 dark:text-yellow-400';
    if (days <= 90) return 'text-orange-600 dark:text-orange-400';
    return 'text-red-600 dark:text-red-400';
  };

  if (isLoading) {
    return (
      <div className="w-full space-y-3">
        <div className="bg-white dark:bg-gray-900 rounded-xl shadow-md border border-gray-100 dark:border-gray-800 p-16 text-center">
          <Loader2 className="w-16 h-16 text-primary-600 dark:text-primary-400 animate-spin mx-auto mb-4" />
          <p className="text-gray-600 dark:text-gray-400 font-semibold text-lg">Memuat detail piutang...</p>
        </div>
      </div>
    );
  }

  if (error || !arList || arList.length === 0) {
    return (
      <div className="w-full space-y-3">
        <div className="bg-white dark:bg-gray-900 rounded-xl shadow-md border border-gray-100 dark:border-gray-800 p-16 text-center">
          <Receipt className="w-16 h-16 text-gray-400 dark:text-gray-500 mx-auto mb-4" />
          <p className="text-gray-600 dark:text-gray-400 font-semibold text-lg">
            {(error as Error)?.message || 'Tidak ada piutang ditemukan'}
          </p>
          <Link
            to="/finance/ar"
            className="mt-4 inline-flex items-center gap-2 text-primary-600 dark:text-primary-400 hover:text-primary-700 dark:hover:text-primary-300"
          >
            <ArrowLeft className="w-4 h-4" />
            Kembali ke AR Aging Report
          </Link>
        </div>
      </div>
    );
  }

  const customer = arList[0]?.customer;
  const totalOutstanding = arList.reduce((sum, ar) => sum + ar.outstandingAmount, 0);
  const totalPages = Math.max(1, Math.ceil(arList.length / limit));
  const paginatedAR = arList.slice((page - 1) * limit, page * limit);

  const renderStatusBadge = (status: AccountsReceivable['status']) => (
    <StatusDot tone={STATUS_TONES[status] ?? 'off'}>
      {STATUS_LABELS[status] ?? status}
    </StatusDot>
  );

  const columns: Column<AccountsReceivable>[] = [
    {
      key: 'transactionNumber',
      header: 'Invoice',
      stickyLeft: true,
      frozenWidth: 190,
      cell: (ar) => (
        <div>
          <div className="flex items-center gap-1.5">
            <Link
              to={
                ar.transactionType === 'SALES'
                  ? `/sales/transactions/${ar.transactionId}`
                  : `/service-orders/${ar.transactionId}`
              }
              className="font-mono text-sm font-medium tabular-nums text-primary hover:underline"
            >
              {ar.transactionNumber}
            </Link>
            {ar.isTransferOutlet === true && (
              <Badge variant="secondary" className="px-2 py-0 text-[10px] leading-5 font-medium">
                Transfer Outlet
              </Badge>
            )}
          </div>
          {ar.branch?.name && (
            <div className="text-xs text-muted-foreground mt-0.5">{ar.branch.name}</div>
          )}
        </div>
      ),
    },
    {
      key: 'invoiceDate',
      header: 'Tanggal',
      cell: (ar) => (
        <div>
          <div className="whitespace-nowrap font-mono text-sm tabular-nums text-foreground">
            {formatInvoiceDate(ar.invoiceDate)}
          </div>
          <div className="font-mono text-xs tabular-nums text-muted-foreground">
            Due: {formatDueDate(ar.dueDate)}
          </div>
        </div>
      ),
    },
    {
      key: 'originalAmount',
      header: 'Original Amount',
      headerClassName: 'text-right',
      className: 'text-right',
      cell: (ar) => (
        <span className="whitespace-nowrap font-mono text-sm font-semibold tabular-nums text-foreground">
          {formatCurrency(ar.originalAmount)}
        </span>
      ),
    },
    {
      key: 'paidAmount',
      header: 'Paid Amount',
      headerClassName: 'text-right',
      className: 'text-right',
      cell: (ar) => (
        <span className="whitespace-nowrap font-mono text-sm font-semibold tabular-nums text-green-600 dark:text-green-400">
          {formatCurrency(ar.paidAmount)}
        </span>
      ),
    },
    {
      key: 'outstandingAmount',
      header: 'Outstanding',
      headerClassName: 'text-right',
      className: 'text-right',
      cell: (ar) => (
        <span className="whitespace-nowrap font-mono text-sm font-bold tabular-nums text-foreground">
          {formatCurrency(ar.outstandingAmount)}
        </span>
      ),
    },
    {
      key: 'agingDays',
      header: 'Aging Days',
      cell: (ar) => (
        <div>
          <div className={`whitespace-nowrap text-sm font-semibold ${getAgingColor(ar.agingDays)}`}>
            {ar.agingDays} days
          </div>
          <div className="text-xs text-muted-foreground">{ar.agingBucket}</div>
        </div>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      cell: (ar) => <span className="whitespace-nowrap">{renderStatusBadge(ar.status)}</span>,
    },
  ];

  const renderActions = (ar: AccountsReceivable) => {
    const canAct = ar.status !== 'paid' && ar.status !== 'written_off';
    return (
      <>
        {canAct && canRecordPayment && (
          <Button
            type="button"
            variant="outline"
            size="icon"
            title="Record Payment"
            aria-label={`Catat Pembayaran ${ar.transactionNumber}`}
            className="h-8 w-8 rounded-lg border text-muted-foreground hover:bg-muted hover:text-foreground"
            onClick={() => {
              setSelectedARId(ar.id);
              setPaymentForm({
                ...paymentForm,
                amount: toNullableNumber(ar.outstandingAmount),
              });
              setShowPaymentForm(true);
            }}
          >
            <DollarSign className="h-4 w-4" />
          </Button>
        )}
        {canAct && canWriteOff && (
          <Button
            type="button"
            variant="outline"
            size="icon"
            title="Write Off"
            aria-label={`Write Off ${ar.transactionNumber}`}
            className="h-8 w-8 rounded-lg border text-muted-foreground hover:bg-muted hover:text-foreground"
            onClick={() => {
              const reason = prompt('Masukkan alasan write-off:');
              if (reason) {
                writeOffMutation.mutate({
                  arId: ar.id,
                  data: {
                    write_off_date: new Date().toISOString().split('T')[0],
                    reason,
                  },
                });
              }
            }}
          >
            <XCircle className="h-4 w-4" />
          </Button>
        )}
      </>
    );
  };

  return (
    <div className="w-full space-y-3">
      {/* Page Header */}
      <BreadcrumbHeader title="Detail Piutang" subtitle={<>{customer?.name || 'Customer'} - Total Outstanding: {formatCurrency(totalOutstanding)}</>} />

      {/* Customer Info */}
      {customer && (
        <div className="rounded-xl border border-border bg-card p-4">
          <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
            <div>
              <p className="text-xs font-medium text-muted-foreground">Nama</p>
              <p className="text-sm font-medium text-foreground">{customer.name}</p>
            </div>
            <div>
              <p className="text-xs font-medium text-muted-foreground">Telepon</p>
              <p className="text-sm text-foreground">{customer.phone || '-'}</p>
            </div>
            <div>
              <p className="text-xs font-medium text-muted-foreground">Total Outstanding</p>
              <p className="font-mono text-base font-semibold tabular-nums text-foreground">
                {formatCurrency(totalOutstanding)}
              </p>
            </div>
          </div>
        </div>
      )}

      {/* AR Items */}
      <div className="flex items-center gap-2">
        <FileText className="h-4 w-4 text-primary" />
        <h2 className="text-sm font-semibold text-foreground">
          Invoice Items ({arList.length})
        </h2>
      </div>

      {/* Desktop table (>=md). Mobile uses compact cards below. */}
      <div className="hidden md:block">
        <DataTable
          actionsPosition="left"
          actionsWidth={96}
          scrollHeightClass="max-h-[68vh]"
          columns={columns}
          data={paginatedAR}
          keyExtractor={(ar) => ar.id}
          isLoading={isLoading}
          emptyMessage="Tidak ada invoice ditemukan"
          emptyIcon={<Receipt className="h-16 w-16 text-muted-foreground" />}
          actions={renderActions}
        />
      </div>

      {/* Mobile cards (<md) */}
      <div className="md:hidden">
        {paginatedAR.length === 0 ? (
          <div className="flex flex-col items-center gap-2 rounded-xl border border-border bg-card px-4 py-10 text-center">
            <Receipt className="h-10 w-10 text-muted-foreground" />
            <p className="text-sm font-medium text-muted-foreground">Tidak ada invoice ditemukan</p>
          </div>
        ) : (
          <div className="space-y-3">
            {paginatedAR.map((ar) => (
              <article
                key={ar.id}
                className="flex min-w-0 flex-col gap-2.5 rounded-xl border border-border bg-card p-4 shadow-sm"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <Link
                        to={
                          ar.transactionType === 'SALES'
                            ? `/sales/transactions/${ar.transactionId}`
                            : `/service-orders/${ar.transactionId}`
                        }
                        className="block truncate font-mono text-sm font-medium tabular-nums text-primary hover:underline"
                      >
                        {ar.transactionNumber}
                      </Link>
                      {ar.isTransferOutlet === true && (
                        <Badge
                          variant="secondary"
                          className="shrink-0 px-2 py-0 text-[10px] leading-5 font-medium"
                        >
                          Transfer Outlet
                        </Badge>
                      )}
                    </div>
                    {ar.branch?.name && (
                      <p className="mt-0.5 truncate text-xs text-muted-foreground">
                        {ar.branch.name}
                      </p>
                    )}
                    <p className="mt-0.5 font-mono text-xs tabular-nums text-muted-foreground">
                      {formatInvoiceDate(ar.invoiceDate)} · Due: {formatDueDate(ar.dueDate)}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    {renderActions(ar)}
                  </div>
                </div>
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-xs text-muted-foreground">Outstanding</span>
                  <span className="font-mono text-base font-semibold tabular-nums text-foreground">
                    {formatCurrency(ar.outstandingAmount)}
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <p className="text-xs text-muted-foreground">Original Amount</p>
                    <p className="font-mono text-xs tabular-nums text-foreground">
                      {formatCurrency(ar.originalAmount)}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-muted-foreground">Paid Amount</p>
                    <p className="font-mono text-xs tabular-nums text-green-600 dark:text-green-400">
                      {formatCurrency(ar.paidAmount)}
                    </p>
                  </div>
                </div>
                <div className="flex items-center justify-between gap-2 border-t border-border pt-2">
                  <span className={`text-xs font-semibold ${getAgingColor(ar.agingDays)}`}>
                    {ar.agingDays} days · {ar.agingBucket}
                  </span>
                  {renderStatusBadge(ar.status)}
                </div>
              </article>
            ))}
          </div>
        )}
      </div>

      {!isLoading && arList.length > 0 && (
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
            Menampilkan {paginatedAR.length} dari{' '}
            <span className="font-medium tabular-nums text-foreground">{arList.length}</span>{' '}
            invoice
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

      {/* Payment Form Modal */}
      {showPaymentForm && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
          <div className="bg-white dark:bg-gray-900 rounded-xl shadow-lg max-w-lg w-full p-6">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-2xl font-bold text-gray-900 dark:text-gray-100">Record Payment</h2>
              <button
                onClick={() => setShowPaymentForm(false)}
                className="p-2 text-gray-400 dark:text-gray-500 hover:text-gray-600 dark:hover:text-gray-400 rounded-lg"
              >
                <XCircle className="w-5 h-5" />
              </button>
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (paymentForm.amount === null || paymentForm.amount <= 0) {
                  toast.error('Jumlah pembayaran harus lebih dari 0');
                  return;
                }
                const paymentAmount = paymentForm.amount;
                paymentMutation.mutate({
                  payment_date: paymentForm.payment_date,
                  amount: paymentAmount,
                  payment_method: paymentForm.payment_method,
                  ...(paymentForm.bank_account_id
                    ? { bank_account_id: paymentForm.bank_account_id }
                    : {}),
                  reference_number: paymentForm.reference_number || undefined,
                  notes: paymentForm.notes || undefined,
                });
              }}
              className="space-y-4"
            >
              <div>
                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                  Tanggal Pembayaran <span className="text-red-500 dark:text-red-400">*</span>
                </label>
                <input
                  type="date"
                  value={paymentForm.payment_date}
                  onChange={(e) =>
                    setPaymentForm({ ...paymentForm, payment_date: e.target.value })
                  }
                  required
                  className="w-full px-4 py-2.5 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-primary-500 focus:border-transparent"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                  Jumlah Pembayaran <span className="text-red-500 dark:text-red-400">*</span>
                </label>
                <CurrencyInput
                  value={paymentForm.amount}
                  onValueChange={(value) =>
                    setPaymentForm({
                      ...paymentForm,
                      amount: value,
                    })
                  }
                  required
                  placeholder="0"
                  className="w-full px-4 py-2.5 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-primary-500 focus:border-transparent"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                  Metode Pembayaran <span className="text-red-500 dark:text-red-400">*</span>
                </label>
                <FormSelect
                  value={paymentForm.payment_method}
                  onChange={(e) =>
                    setPaymentForm({
                      ...paymentForm,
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
              <div>
                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                  Akun Kas / Bank
                </label>
                <CoaSelect
                  value={paymentForm.bank_account_id}
                  onChange={(value) =>
                    setPaymentForm({ ...paymentForm, bank_account_id: value })
                  }
                  allowedAccountTypes={['ASSET']}
                  accountSubType={['Kas', 'Bank']}
                  placeholder="Pilih akun kas/bank…"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                  Reference Number
                </label>
                <input
                  type="text"
                  value={paymentForm.reference_number}
                  onChange={(e) =>
                    setPaymentForm({ ...paymentForm, reference_number: e.target.value })
                  }
                  placeholder="Nomor referensi (opsional)"
                  className="w-full px-4 py-2.5 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-primary-500 focus:border-transparent"
                  data-caps="off"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">Catatan</label>
                <Textarea
                  value={paymentForm.notes}
                  onChange={(e) => setPaymentForm({ ...paymentForm, notes: e.target.value })}
                  rows={3}
                  placeholder="Tambahkan catatan (opsional)..."
                  className="w-full px-4 py-2.5 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-primary-500 focus:border-transparent"
                />
              </div>
              <div className="flex items-center justify-end gap-3 pt-4">
                <button
                  type="button"
                  onClick={() => setShowPaymentForm(false)}
                  className="px-6 py-2.5 border-2 border-gray-300 dark:border-gray-600 text-gray-700 dark:text-gray-300 rounded-lg hover:bg-gray-50 dark:hover:bg-gray-800 transition-colors font-semibold"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={paymentMutation.isPending}
                  className="flex items-center gap-2 px-6 py-2.5 bg-primary-600 text-white rounded-lg hover:bg-primary-700 transition-colors disabled:opacity-50 disabled:cursor-not-allowed font-semibold"
                >
                  {paymentMutation.isPending ? (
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
    </div>
  );
}

