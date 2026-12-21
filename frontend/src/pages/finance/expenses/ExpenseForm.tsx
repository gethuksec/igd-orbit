import { useEffect, useRef, useState } from 'react';
import type { ChangeEvent } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  Loader2,
  Lock,
  MinusCircle,
  Plus,
  PlusCircle,
  Receipt,
  Save,
  Send,
} from 'lucide-react';
import { toast } from 'sonner';
import { useBranchFilter } from '@/components/branch/BranchFilter';
import SearchableSelect from '@/components/shared/SearchableSelect';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { FormSelect } from '@/components/ui/form-select';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import {
  financeService,
  type CreateExpenseDto,
  type ExpensePaymentMethod,
} from '../../../services/finance.service';
import { TambahAkunDialog } from './TambahAkunDialog';

interface ExpenseLineRow {
  key: string;
  gl_account_id: string;
  amount: number;
  description: string;
}

interface ExpenseHeaderState {
  expense_date: string;
  branch_id: string;
  bank_account_id: string;
  payment_method: ExpensePaymentMethod;
  payment_ref: string;
  ppn_rate: number;
  pph23_rate: number;
  description: string;
}

const ALLOWED_RECEIPT_TYPES = ['image/jpeg', 'image/png', 'application/pdf'];
const MAX_RECEIPT_SIZE = 5 * 1024 * 1024;
const EDITABLE_STATUSES = ['draft', 'pending', 'rejected'];

/** Local (WIB-safe) today as YYYY-MM-DD — toISOString() would shift before 07:00. */
const todayLocal = () => {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

let lineKeyCounter = 0;
const createBlankLine = (): ExpenseLineRow => {
  lineKeyCounter += 1;
  return {
    key: `line-${Date.now()}-${lineKeyCounter}`,
    gl_account_id: '',
    amount: 0,
    description: '',
  };
};

function formatInteger(value: number): string {
  const safe = Number.isFinite(value) ? Math.round(Math.abs(value)) : 0;
  return String(safe).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}

function formatRupiah(value: number): string {
  return `Rp ${formatInteger(value)}`;
}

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

export default function ExpenseForm() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const isEdit = !!id;

  const { branchId: defaultBranchId, branches } = useBranchFilter({ defaultAll: false });
  const branchInitialized = useRef(false);

  const [formData, setFormData] = useState<ExpenseHeaderState>({
    expense_date: todayLocal(),
    branch_id: '',
    bank_account_id: '',
    payment_method: 'cash',
    payment_ref: '',
    ppn_rate: 0,
    pph23_rate: 0,
    description: '',
  });
  const [lines, setLines] = useState<ExpenseLineRow[]>(() =>
    isEdit ? [createBlankLine()] : [createBlankLine(), createBlankLine(), createBlankLine()],
  );
  const [receiptFile, setReceiptFile] = useState<File | null>(null);
  const [receiptError, setReceiptError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [tambahAkunOpen, setTambahAkunOpen] = useState(false);

  const { data: existingExpense, isLoading: loadingExpense, error: expenseError } = useQuery({
    queryKey: ['expense', id],
    queryFn: () => financeService.getExpenseById(id!),
    enabled: isEdit && !!id,
  });

  const { data: accounts } = useQuery({
    queryKey: ['chart-of-accounts'],
    queryFn: () => financeService.getChartOfAccounts(),
  });

  // Sync Outlet once accessible branches arrive from the async branch store.
  // Single-branch users auto-select their branch; edits keep their saved branch.
  useEffect(() => {
    if (branchInitialized.current) return;
    if (branches.length === 0) return;

    branchInitialized.current = true;
    setFormData((prev) => {
      if (prev.branch_id) return prev;
      const fallbackBranchId =
        branches.length === 1 ? branches[0].id : defaultBranchId || branches[0].id;
      return { ...prev, branch_id: fallbackBranchId };
    });
  }, [branches, defaultBranchId]);

  useEffect(() => {
    if (!existingExpense) return;

    const savedPaymentMethod: ExpensePaymentMethod =
      existingExpense.paymentMethod === 'transfer' ||
      existingExpense.paymentMethod === 'qris' ||
      existingExpense.paymentMethod === 'cash'
        ? existingExpense.paymentMethod
        : 'cash';

    setFormData({
      expense_date: existingExpense.expenseDate?.split('T')[0] || todayLocal(),
      branch_id: existingExpense.branchId || '',
      bank_account_id: existingExpense.bankAccountId || '',
      payment_method: savedPaymentMethod,
      payment_ref: existingExpense.paymentRef || '',
      ppn_rate: Number(existingExpense.ppnRate) > 0 ? 0.11 : 0,
      pph23_rate: Number(existingExpense.pph23Rate) > 0 ? 0.02 : 0,
      description: existingExpense.description || '',
    });

    const existingItems = [...(existingExpense.items ?? [])].sort(
      (a, b) => (a.lineOrder ?? 0) - (b.lineOrder ?? 0),
    );

    if (existingItems.length > 0) {
      setLines(
        existingItems.map((item) => ({
          key: item.id || createBlankLine().key,
          gl_account_id: item.glAccountId || '',
          amount: Number(item.amount) || 0,
          description: item.description || '',
        })),
      );
    } else if (existingExpense.glAccountId) {
      setLines([
        {
          key: createBlankLine().key,
          gl_account_id: existingExpense.glAccountId,
          amount: Number(existingExpense.amount) || 0,
          description: existingExpense.description || '',
        },
      ]);
    } else {
      setLines([createBlankLine()]);
    }
  }, [existingExpense]);

  const activeExpenseAccounts = (accounts || []).filter(
    (acc) => acc.accountType === 'EXPENSE' && acc.isActive !== false,
  );
  const expenseHeaderAccounts = activeExpenseAccounts.filter((acc) => acc.isHeader);
  const expenseLeafAccounts = activeExpenseAccounts.filter((acc) => !acc.isHeader);
  const expenseAccountOptions = expenseLeafAccounts.map((acc) => ({
    value: acc.id,
    label: `${acc.code} - ${acc.name}`,
  }));
  const bankAccounts = (accounts || []).filter(
    (acc) =>
      acc.isActive !== false &&
      !acc.isHeader &&
      (acc.code.startsWith('1101') || acc.code.startsWith('1102')),
  );
  const bankAccountOptions = bankAccounts.map((acc) => ({
    value: acc.id,
    label: `${acc.code} - ${acc.name}`,
  }));

  const saveMutation = useMutation({
    mutationFn: async ({
      dto,
      receipt,
    }: {
      dto: CreateExpenseDto;
      receipt: File | null;
    }) => {
      const saved = isEdit
        ? await financeService.updateExpense(id!, dto)
        : await financeService.createExpense(dto);

      let receiptUploadFailed = false;
      if (receipt) {
        try {
          await financeService.uploadExpenseReceipt(saved.id, receipt);
        } catch {
          receiptUploadFailed = true;
        }
      }

      return { saved, receiptUploadFailed };
    },
    onSuccess: ({ saved, receiptUploadFailed }) => {
      queryClient.invalidateQueries({ queryKey: ['expenses'] });
      queryClient.invalidateQueries({ queryKey: ['expense', saved.id] });
      if (id && id !== saved.id) {
        queryClient.invalidateQueries({ queryKey: ['expense', id] });
      }

      if (receiptUploadFailed) {
        toast.warning(
          'Beban berhasil disimpan, tetapi upload bukti pembayaran gagal. Silakan unggah ulang di halaman detail.',
        );
      } else {
        toast.success(isEdit ? 'Beban berhasil diperbarui' : 'Beban berhasil disimpan');
      }

      navigate(`/finance/expenses/${saved.id}`);
    },
    onError: (error: unknown) => {
      const message = getErrorMessage(error, 'Gagal menyimpan beban');
      setFormError(message);
      toast.error(message);
    },
  });

  const addLine = () => {
    setLines((prev) => [...prev, createBlankLine()]);
  };

  const removeLine = (key: string) => {
    setLines((prev) => (prev.length <= 1 ? prev : prev.filter((line) => line.key !== key)));
  };

  const updateLine = (
    key: string,
    patch: Partial<Omit<ExpenseLineRow, 'key'>>,
  ) => {
    setLines((prev) =>
      prev.map((line) => (line.key === key ? { ...line, ...patch } : line)),
    );
  };

  const handleAmountChange = (key: string, raw: string) => {
    const digits = raw.replace(/\D/g, '');
    const amount = digits ? Number.parseInt(digits, 10) : 0;
    updateLine(key, { amount: Number.isFinite(amount) ? amount : 0 });
  };

  const handleReceiptChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) {
      setReceiptFile(null);
      setReceiptError(null);
      return;
    }

    if (!ALLOWED_RECEIPT_TYPES.includes(file.type)) {
      const message = 'Format bukti pembayaran harus JPG, PNG, atau PDF';
      setReceiptFile(null);
      setReceiptError(message);
      toast.error(message);
      event.target.value = '';
      return;
    }

    if (file.size > MAX_RECEIPT_SIZE) {
      const message = 'Ukuran bukti pembayaran maksimal 5MB';
      setReceiptFile(null);
      setReceiptError(message);
      toast.error(message);
      event.target.value = '';
      return;
    }

    setReceiptError(null);
    setReceiptFile(file);
  };

  const handleAccountCreated = (account: { id: string; code: string; name: string }) => {
    queryClient.invalidateQueries({ queryKey: ['chart-of-accounts'] });
    setLines((prev) => {
      const firstEmptyIndex = prev.findIndex((row) => !row.gl_account_id);
      if (firstEmptyIndex === -1) {
        return [...prev, { ...createBlankLine(), gl_account_id: account.id }];
      }
      return prev.map((row, index) =>
        index === firstEmptyIndex ? { ...row, gl_account_id: account.id } : row,
      );
    });
  };

  const handleSave = (status: 'draft' | 'pending') => {
    if (saveMutation.isPending) return;
    setFormError(null);

    if (!formData.expense_date) {
      const message = 'Tanggal wajib diisi';
      setFormError(message);
      toast.error(message);
      return;
    }

    if (!formData.branch_id) {
      const message = 'Outlet wajib dipilih';
      setFormError(message);
      toast.error(message);
      return;
    }

    if (!formData.bank_account_id) {
      const message = 'Kas/Bank wajib dipilih';
      setFormError(message);
      toast.error(message);
      return;
    }

    for (let index = 0; index < lines.length; index += 1) {
      const line = lines[index];
      const hasAccount = !!line.gl_account_id;
      const hasAmount = line.amount > 0;

      if (!hasAccount && !hasAmount) continue;

      if (!hasAccount) {
        const message = `Akun pada baris #${index + 1} wajib dipilih`;
        setFormError(message);
        toast.error(message);
        return;
      }

      if (!hasAmount) {
        const message = `Jumlah pada baris #${index + 1} harus lebih dari 0`;
        setFormError(message);
        toast.error(message);
        return;
      }
    }

    const populatedLines = lines.filter((line) => line.gl_account_id && line.amount > 0);
    if (populatedLines.length === 0) {
      const message = 'Minimal 1 baris beban harus diisi';
      setFormError(message);
      toast.error(message);
      return;
    }

    if (receiptFile && receiptFile.size > MAX_RECEIPT_SIZE) {
      const message = 'Ukuran bukti pembayaran maksimal 5MB';
      setReceiptError(message);
      setFormError(message);
      toast.error(message);
      return;
    }

    const itemDescription = (description: string) => description.trim();
    const paymentRefVisible =
      formData.payment_method === 'transfer' || formData.payment_method === 'qris';

    const dto: CreateExpenseDto = {
      expense_date: formData.expense_date,
      branch_id: formData.branch_id,
      bank_account_id: formData.bank_account_id,
      payment_method: formData.payment_method,
      payment_ref:
        paymentRefVisible && formData.payment_ref.trim()
          ? formData.payment_ref.trim()
          : undefined,
      ppn_rate: formData.ppn_rate,
      pph23_rate: formData.pph23_rate,
      description: formData.description.trim() || undefined,
      status,
      items: populatedLines.map((line) => ({
        gl_account_id: line.gl_account_id,
        amount: line.amount,
        ...(itemDescription(line.description)
          ? { description: itemDescription(line.description) }
          : {}),
      })),
    };

    saveMutation.mutate({ dto, receipt: receiptFile });
  };

  const backTarget = isEdit && id ? `/finance/expenses/${id}` : '/finance/expenses';
  const isLocked =
    isEdit && !!existingExpense && !EDITABLE_STATUSES.includes(existingExpense.status);

  const headerCard = (
    <Card className="flex items-center gap-3 px-4 py-3 shadow-sm sm:gap-4 sm:px-5 sm:py-4">
      <Button
        type="button"
        variant="ghost"
        size="icon"
        aria-label="Kembali ke daftar beban"
        onClick={() => navigate(backTarget)}
        className="h-9 w-9 shrink-0 text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="h-4 w-4" />
      </Button>
      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-primary text-primary-foreground sm:h-10 sm:w-10">
        <Receipt className="h-4 w-4 sm:h-5 sm:w-5" />
      </div>
      <div className="min-w-0">
        <h1 className="text-lg font-semibold tracking-tight text-foreground">
          {isEdit ? 'Edit Beban' : 'Beban'}
        </h1>
        {isEdit && existingExpense?.expenseNumber && (
          <p className="truncate font-mono text-xs text-muted-foreground">
            {existingExpense.expenseNumber}
          </p>
        )}
      </div>
    </Card>
  );

  if (loadingExpense) {
    return (
      <div className="flex min-h-[400px] w-full items-center justify-center">
        <Loader2 className="h-12 w-12 animate-spin text-primary" />
      </div>
    );
  }

  if (isEdit && !existingExpense && expenseError) {
    return (
      <div className="w-full space-y-3">
        {headerCard}
        <Card className="p-6">
          <div className="flex flex-col items-start gap-3">
            <h2 className="text-lg font-semibold text-foreground">Gagal memuat beban</h2>
            <p className="text-sm text-muted-foreground">
              {getErrorMessage(expenseError, 'Data beban tidak ditemukan')}
            </p>
            <Button type="button" variant="outline" onClick={() => navigate('/finance/expenses')}>
              Kembali ke Daftar Beban
            </Button>
          </div>
        </Card>
      </div>
    );
  }

  if (isLocked) {
    return (
      <div className="w-full space-y-3">
        {headerCard}
        <Card className="p-6">
          <div className="flex flex-col items-start gap-3">
            <div className="flex items-center gap-2 text-muted-foreground">
              <Lock className="h-5 w-5" />
              <h2 className="text-lg font-semibold text-foreground">Beban tidak dapat diedit</h2>
            </div>
            <p className="text-sm text-muted-foreground">
              Beban dengan status{' '}
              <span className="font-medium text-foreground">{existingExpense?.status}</span>{' '}
              sudah tidak dapat diubah. Buka halaman detail untuk melihat informasi lengkap.
            </p>
            <Button
              type="button"
              variant="outline"
              onClick={() => navigate(`/finance/expenses/${id}`)}
            >
              Kembali ke Detail
            </Button>
          </div>
        </Card>
      </div>
    );
  }

  const dpp = lines.reduce(
    (sum, line) => sum + (Number.isFinite(line.amount) && line.amount > 0 ? line.amount : 0),
    0,
  );
  const ppnAmount = formData.ppn_rate > 0 ? Math.round(dpp * 0.11) : 0;
  const pph23Amount = formData.pph23_rate > 0 ? Math.round(dpp * 0.02) : 0;
  const totalPayment = Math.round(dpp + ppnAmount - pph23Amount);
  const showPaymentRef =
    formData.payment_method === 'transfer' || formData.payment_method === 'qris';

  return (
    <div className="w-full space-y-3">
      {headerCard}

      <Card className="p-4 shadow-sm sm:p-6">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            handleSave('pending');
          }}
          className="flex flex-col gap-6 sm:gap-8"
        >
          {/* Group 1: Informasi Transaksi */}
          <section className="flex flex-col gap-4">
            <header className="border-b border-border pb-3">
              <h2 className="text-lg font-semibold tracking-tight text-foreground">
                Informasi Transaksi
              </h2>
            </header>

            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4">
              <div className="order-1 flex flex-col gap-1.5 sm:order-1 sm:col-span-1">
                <Label htmlFor="expense-date">
                  Tanggal <span className="text-destructive">*</span>
                </Label>
                <Input
                  id="expense-date"
                  type="date"
                  value={formData.expense_date}
                  onChange={(e) =>
                    setFormData((prev) => ({ ...prev, expense_date: e.target.value }))
                  }
                  required
                  className="font-mono tabular-nums"
                />
              </div>

              <div className="order-2 flex flex-col gap-1.5 sm:order-6 sm:col-span-1">
                <Label htmlFor="expense-number">No Transaksi</Label>
                <Input
                  id="expense-number"
                  type="text"
                  value={isEdit ? existingExpense?.expenseNumber || '' : ''}
                  readOnly
                  placeholder={isEdit ? '' : 'Otomatis saat disimpan'}
                  className="bg-muted font-mono text-muted-foreground tabular-nums"
                />
              </div>

              <div className="order-3 col-span-2 flex flex-col gap-1.5 sm:order-2 sm:col-span-1">
                <Label htmlFor="expense-bank-account">
                  Kas/Bank <span className="text-destructive">*</span>
                </Label>
                <SearchableSelect
                  id="expense-bank-account"
                  value={formData.bank_account_id}
                  onChange={(value) =>
                    setFormData((prev) => ({ ...prev, bank_account_id: value }))
                  }
                  options={bankAccountOptions}
                  placeholder="Pilih Kas/Bank"
                  searchPlaceholder="Cari kas/bank..."
                  emptyText="Akun kas/bank tidak ditemukan"
                />
              </div>

              <div className="order-4 col-span-2 flex flex-col gap-1.5 sm:order-3 sm:col-span-1">
                <Label htmlFor="expense-payment-method">Jenis Pembayaran</Label>
                <FormSelect
                  id="expense-payment-method"
                  value={formData.payment_method}
                  onChange={(e) =>
                    setFormData((prev) => ({
                      ...prev,
                      payment_method: e.target.value as ExpensePaymentMethod,
                    }))
                  }
                >
                  <option value="cash">Bayar Tunai</option>
                  <option value="transfer">Bank Transfer</option>
                  <option value="qris">QRIS</option>
                </FormSelect>
              </div>

              <div className="order-5 col-span-2 flex flex-col gap-1.5 sm:order-4 sm:col-span-1">
                <Label htmlFor="expense-branch">
                  Outlet <span className="text-destructive">*</span>
                </Label>
                <FormSelect
                  id="expense-branch"
                  value={formData.branch_id}
                  onChange={(e) =>
                    setFormData((prev) => ({ ...prev, branch_id: e.target.value }))
                  }
                  placeholder="Pilih Outlet"
                >
                  {branches.map((branch) => (
                    <option key={branch.id} value={branch.id}>
                      {branch.name}
                    </option>
                  ))}
                </FormSelect>
              </div>

              {showPaymentRef && (
                <div className="order-6 col-span-2 flex flex-col gap-1.5 sm:order-9 sm:col-span-1">
                  <Label htmlFor="expense-payment-ref">No. Referensi</Label>
                  <Input
                    id="expense-payment-ref"
                    type="text"
                    value={formData.payment_ref}
                    onChange={(e) =>
                      setFormData((prev) => ({ ...prev, payment_ref: e.target.value }))
                    }
                    placeholder={
                      formData.payment_method === 'qris'
                        ? 'Referensi QRIS'
                        : 'Referensi transfer'
                    }
                  />
                </div>
              )}

              <div className="order-7 flex flex-col gap-1.5 sm:order-5 sm:col-span-1">
                <Label htmlFor="expense-ppn">PPN</Label>
                <FormSelect
                  id="expense-ppn"
                  value={String(formData.ppn_rate)}
                  onChange={(e) =>
                    setFormData((prev) => ({ ...prev, ppn_rate: Number(e.target.value) }))
                  }
                >
                  <option value="0">Tanpa PPN</option>
                  <option value="0.11">PPN 11%</option>
                </FormSelect>
              </div>

              <div className="order-8 flex flex-col gap-1.5 sm:order-8 sm:col-span-1">
                <Label htmlFor="expense-pph23">PPh 23</Label>
                <FormSelect
                  id="expense-pph23"
                  value={String(formData.pph23_rate)}
                  onChange={(e) =>
                    setFormData((prev) => ({ ...prev, pph23_rate: Number(e.target.value) }))
                  }
                >
                  <option value="0">Tanpa PPh 23</option>
                  <option value="0.02">PPh 23 (2%)</option>
                </FormSelect>
              </div>

              <div className="order-9 col-span-2 flex flex-col gap-1.5 sm:order-7 sm:col-span-1">
                <Label htmlFor="expense-description">Keterangan</Label>
                <Textarea
                  id="expense-description"
                  value={formData.description}
                  onChange={(e) =>
                    setFormData((prev) => ({ ...prev, description: e.target.value }))
                  }
                  rows={3}
                  placeholder="Catatan umum transaksi beban..."
                  className="min-h-[88px] resize-y"
                />
              </div>

              <div className="order-10 col-span-2 flex flex-col gap-1.5 sm:order-10 sm:col-span-1">
                <Label htmlFor="expense-receipt">Bukti Pembayaran</Label>
                <Input
                  id="expense-receipt"
                  type="file"
                  accept="image/jpeg,image/png,application/pdf"
                  onChange={handleReceiptChange}
                  className="cursor-pointer text-xs file:mr-3 file:rounded file:border-0 file:bg-muted file:px-2.5 file:py-1 file:text-xs file:font-medium file:text-foreground"
                />
                {receiptError && (
                  <p role="alert" className="text-xs text-destructive">
                    {receiptError}
                  </p>
                )}
                {isEdit && existingExpense?.receiptFileName && (
                  <p className="text-xs text-muted-foreground">
                    Bukti saat ini:{' '}
                    {existingExpense.receiptContentUrl ? (
                      <a
                        href={existingExpense.receiptContentUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="font-medium text-primary underline underline-offset-4"
                      >
                        {existingExpense.receiptFileName}
                      </a>
                    ) : (
                      <span className="font-medium text-foreground">
                        {existingExpense.receiptFileName}
                      </span>
                    )}
                  </p>
                )}
                {receiptFile && (
                  <p className="text-xs text-muted-foreground">
                    File dipilih:{' '}
                    <span className="font-medium text-foreground">{receiptFile.name}</span>
                  </p>
                )}
              </div>
            </div>
          </section>

          {/* Group 2: Daftar Beban */}
          <section className="flex flex-col gap-4">
            <header className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
              <h2 className="text-lg font-semibold tracking-tight text-foreground">
                Daftar Beban
              </h2>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setTambahAkunOpen(true)}
                className="gap-1.5"
              >
                <PlusCircle className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                Tambah Akun
              </Button>
            </header>

            {/* Desktop table */}
            <div className="hidden overflow-x-auto rounded-lg border border-border md:block">
              <table className="w-full min-w-[760px] border-separate border-spacing-0 text-left">
                <thead>
                  <tr>
                    <th className="h-12 w-14 border-b border-border px-4 text-sm font-medium text-muted-foreground">
                      No
                    </th>
                    <th className="h-12 min-w-[240px] border-b border-border px-4 text-sm font-medium text-muted-foreground">
                      Akun <span className="text-destructive">*</span>
                    </th>
                    <th className="h-12 min-w-[180px] border-b border-border px-4 text-sm font-medium text-muted-foreground">
                      Jumlah (Rp)
                    </th>
                    <th className="h-12 min-w-[220px] border-b border-border px-4 text-sm font-medium text-muted-foreground">
                      Keterangan
                    </th>
                    <th className="h-12 w-16 border-b border-border px-4 text-center text-sm font-medium text-muted-foreground">
                      Aksi
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {lines.map((line, index) => (
                    <tr key={line.key} className="transition-colors hover:bg-muted/50">
                      <td className="border-b border-border px-4 py-3 font-mono text-sm text-muted-foreground tabular-nums">
                        {index + 1}
                      </td>
                      <td className="border-b border-border px-4 py-3">
                        <SearchableSelect
                          value={line.gl_account_id}
                          onChange={(value) => updateLine(line.key, { gl_account_id: value })}
                          options={expenseAccountOptions}
                          placeholder="Pilih akun beban..."
                          searchPlaceholder="Cari akun beban..."
                          emptyText="Akun beban tidak ditemukan"
                        />
                      </td>
                      <td className="border-b border-border px-4 py-3">
                        <Input
                          type="text"
                          inputMode="numeric"
                          value={line.amount > 0 ? formatInteger(line.amount) : ''}
                          onChange={(e) => handleAmountChange(line.key, e.target.value)}
                          placeholder="0"
                          aria-label={`Jumlah baris ${index + 1}`}
                          className="text-right font-mono tabular-nums"
                        />
                      </td>
                      <td className="border-b border-border px-4 py-3">
                        <Input
                          type="text"
                          value={line.description}
                          onChange={(e) => updateLine(line.key, { description: e.target.value })}
                          placeholder="Catatan baris beban..."
                          aria-label={`Keterangan baris ${index + 1}`}
                        />
                      </td>
                      <td className="border-b border-border px-4 py-3 text-center">
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          onClick={() => removeLine(line.key)}
                          disabled={lines.length <= 1}
                          aria-label={`Hapus baris ${index + 1}`}
                          className="h-8 w-8 text-destructive hover:bg-destructive/10 hover:text-destructive"
                        >
                          <MinusCircle className="h-4 w-4" />
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Mobile cards */}
            <div className="flex flex-col gap-3 md:hidden">
              {lines.map((line, index) => (
                <div
                  key={line.key}
                  className="flex flex-col gap-2.5 rounded-lg border border-border bg-background p-3"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-xs font-semibold text-muted-foreground">
                      #{index + 1}
                    </span>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      onClick={() => removeLine(line.key)}
                      disabled={lines.length <= 1}
                      aria-label={`Hapus baris ${index + 1}`}
                      className="h-7 w-7 text-destructive hover:bg-destructive/10 hover:text-destructive"
                    >
                      <MinusCircle className="h-4 w-4" />
                    </Button>
                  </div>
                  <SearchableSelect
                    value={line.gl_account_id}
                    onChange={(value) => updateLine(line.key, { gl_account_id: value })}
                    options={expenseAccountOptions}
                    placeholder="Pilih akun beban..."
                    searchPlaceholder="Cari akun beban..."
                    emptyText="Akun beban tidak ditemukan"
                    className="h-9"
                  />
                  <div className="grid grid-cols-2 gap-2">
                    <Input
                      type="text"
                      inputMode="numeric"
                      value={line.amount > 0 ? formatInteger(line.amount) : ''}
                      onChange={(e) => handleAmountChange(line.key, e.target.value)}
                      placeholder="0"
                      aria-label={`Jumlah baris ${index + 1}`}
                      className="h-9 text-right font-mono tabular-nums"
                    />
                    <Input
                      type="text"
                      value={line.description}
                      onChange={(e) => updateLine(line.key, { description: e.target.value })}
                      placeholder="Keterangan..."
                      aria-label={`Keterangan baris ${index + 1}`}
                      className="h-9"
                    />
                  </div>
                </div>
              ))}
            </div>

            <div className="flex">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={addLine}
                className="gap-1.5"
              >
                <Plus className="h-4 w-4" />
                Tambah Baris
              </Button>
            </div>

            {/* Summary Box */}
            <div className="flex justify-end">
              <div className="flex w-full flex-col gap-2 rounded-lg border border-border bg-background p-4 sm:w-80">
                <div className="flex items-center justify-between gap-4">
                  <span className="text-xs text-muted-foreground">
                    Dasar Pengenaan Pajak (DPP)
                  </span>
                  <span className="font-mono text-sm text-foreground tabular-nums">
                    {formatRupiah(dpp)}
                  </span>
                </div>
                {formData.ppn_rate > 0 && (
                  <div className="flex items-center justify-between gap-4">
                    <span className="text-xs text-muted-foreground">PPN (11%)</span>
                    <span className="font-mono text-sm text-foreground tabular-nums">
                      + {formatRupiah(ppnAmount)}
                    </span>
                  </div>
                )}
                {formData.pph23_rate > 0 && (
                  <div className="flex items-center justify-between gap-4">
                    <span className="text-xs text-muted-foreground">PPh 23 (2%)</span>
                    <span className="font-mono text-sm text-foreground tabular-nums">
                      - {formatRupiah(pph23Amount)}
                    </span>
                  </div>
                )}
                <div className="flex items-center justify-between gap-4 border-t border-border pt-2">
                  <span className="text-sm font-medium text-foreground">Total Pembayaran</span>
                  <span className="font-mono text-lg font-semibold text-foreground tabular-nums">
                    {formatRupiah(totalPayment)}
                  </span>
                </div>
              </div>
            </div>
          </section>

          {formError && (
            <p
              role="alert"
              className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive"
            >
              {formError}
            </p>
          )}

          {/* Unified Save Bar */}
          <footer className="grid grid-cols-2 gap-2 border-t border-border pt-4 sm:flex sm:items-center sm:justify-end sm:gap-3">
            <Button
              type="button"
              variant="outline"
              onClick={() => navigate(backTarget)}
              disabled={saveMutation.isPending}
              className="w-full sm:w-auto"
            >
              Batal
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={() => handleSave('draft')}
              disabled={saveMutation.isPending}
              className="w-full gap-2 sm:w-auto"
            >
              {saveMutation.isPending && saveMutation.variables?.dto.status === 'draft' ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Save className="h-4 w-4" />
              )}
              Simpan Draft
            </Button>
            <Button
              type="submit"
              disabled={saveMutation.isPending}
              className="col-span-2 w-full gap-2 sm:w-auto"
            >
              {saveMutation.isPending && saveMutation.variables?.dto.status === 'pending' ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Send className="h-4 w-4" />
              )}
              Simpan &amp; Ajukan
            </Button>
          </footer>
        </form>
      </Card>

      <TambahAkunDialog
        open={tambahAkunOpen}
        onOpenChange={setTambahAkunOpen}
        expenseHeaders={expenseHeaderAccounts.map((account) => ({
          id: account.id,
          code: account.code,
          name: account.name,
        }))}
        fetchNextCode={(parentId) => financeService.getNextCoaCode(parentId)}
        createAccount={(payload) => financeService.createChartOfAccount(payload)}
        onCreated={handleAccountCreated}
      />
    </div>
  );
}
