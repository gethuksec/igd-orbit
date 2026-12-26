import { useState, useEffect } from 'react';
import { BreadcrumbHeader } from '@/components/shared';
import { useNavigate, useParams } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  Save,
  Loader2,
  ReceiptText,
  Plus,
  Trash2,
  AlertCircle,
  CheckCircle,
  DollarSign,
} from 'lucide-react';
import { financeService, type JournalLine } from '../../../services/finance.service';
import { toast } from 'sonner';
import { CurrencyInput } from '@/components/ui/currency-input';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { FormSelect } from '@/components/ui/form-select';
import CoaSelect from '@/components/shared/CoaSelect';
import { toNullableNumber } from '@/utils/numberInput';

type JournalLineForm = Omit<JournalLine, 'debit_amount' | 'credit_amount'> & {
  debit_amount: number | null;
  credit_amount: number | null;
};

export default function JournalEntryForm() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const isEdit = !!id;

  const [formData, setFormData] = useState({
    entry_date: new Date().toISOString().split('T')[0],
    entry_type: 'manual' as 'manual' | 'auto',
    description: '',
    notes: '',
  });

  const [lines, setLines] = useState<JournalLineForm[]>([
    { account_id: '', debit_amount: null, credit_amount: null, line_description: '' },
    { account_id: '', debit_amount: null, credit_amount: null, line_description: '' },
  ]);

  // Fetch existing entry if editing
  const { data: existingEntry, isLoading: loadingEntry } = useQuery({
    queryKey: ['journal-entry', id],
    queryFn: () => financeService.getJournalEntryById(id!),
    enabled: isEdit && !!id,
  });

  useEffect(() => {
    if (existingEntry) {
      setFormData({
        entry_date: existingEntry.entryDate.split('T')[0],
        entry_type: existingEntry.entryType,
        description: existingEntry.description,
        notes: existingEntry.notes || '',
      });
      setLines(
        existingEntry.lines.map((line) => {
          const debit = toNullableNumber(line.debit_amount) ?? 0;
          const credit = toNullableNumber(line.credit_amount) ?? 0;
          return {
            id: line.id,
            account_id: line.accountId || line.account_id || '',
            debit_amount: debit > 0 ? debit : null,
            credit_amount: credit > 0 && debit <= 0 ? credit : null,
            line_description: line.line_description || '',
            branch_id: line.branch_id,
            department_id: line.department_id,
          };
        }),
      );
    }
  }, [existingEntry]);

  const mutation = useMutation({
    mutationFn: (data: any) => {
      if (isEdit) {
        return financeService.updateJournalEntry(id!, data);
      }
      return financeService.createJournalEntry(data);
    },
    onSuccess: () => {
      toast.success(isEdit ? 'Jurnal berhasil diperbarui' : 'Jurnal berhasil dibuat');
      queryClient.invalidateQueries({ queryKey: ['journal-entries'] });
      navigate('/finance/journal');
    },
    onError: (error: any) => {
      toast.error(error.response?.data?.message || 'Gagal menyimpan jurnal');
    },
  });

  const addLine = () => {
    setLines([
      ...lines,
      { account_id: '', debit_amount: null, credit_amount: null, line_description: '' },
    ]);
  };

  const removeLine = (index: number) => {
    if (lines.length > 2) {
      setLines(lines.filter((_, i) => i !== index));
    } else {
      toast.error('Jurnal harus memiliki minimal 2 baris');
    }
  };

  const updateLine = (index: number, field: keyof JournalLineForm, value: any) => {
    const newLines = [...lines];
    newLines[index] = { ...newLines[index], [field]: value };

    // If updating debit, clear credit and vice versa
    if (field === 'debit_amount' && value > 0) {
      newLines[index].credit_amount = null;
    } else if (field === 'credit_amount' && value > 0) {
      newLines[index].debit_amount = null;
    }

    setLines(newLines);
  };

  const calculateTotalDebit = () => {
    return lines.reduce((sum, line) => sum + (line.debit_amount ?? 0), 0);
  };

  const calculateTotalCredit = () => {
    return lines.reduce((sum, line) => sum + (line.credit_amount ?? 0), 0);
  };

  const formatCurrency = (amount: number) => {
    return new Intl.NumberFormat('id-ID', {
      style: 'currency',
      currency: 'IDR',
      minimumFractionDigits: 0,
    }).format(amount);
  };

  const isBalanced = () => {
    const debit = calculateTotalDebit();
    const credit = calculateTotalCredit();
    return Math.abs(debit - credit) < 0.01;
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();

    // Validation
    if (lines.length < 2) {
      toast.error('Jurnal harus memiliki minimal 2 baris');
      return;
    }

    const hasEmptyAccount = lines.some((line) => !line.account_id);
    if (hasEmptyAccount) {
      toast.error('Semua baris harus memiliki akun');
      return;
    }

    const hasEmptyAmounts = lines.some(
      (line) => (line.debit_amount ?? 0) === 0 && (line.credit_amount ?? 0) === 0,
    );
    if (hasEmptyAmounts) {
      toast.error('Setiap baris harus memiliki debit atau credit');
      return;
    }

    const hasBothAmounts = lines.some(
      (line) => (line.debit_amount ?? 0) > 0 && (line.credit_amount ?? 0) > 0,
    );
    if (hasBothAmounts) {
      toast.error('Setiap baris hanya boleh memiliki debit ATAU credit, tidak keduanya');
      return;
    }

    if (!isBalanced()) {
      toast.error('Total debit harus sama dengan total credit');
      return;
    }

    mutation.mutate({
      entry_date: formData.entry_date,
      entry_type: formData.entry_type,
      description: formData.description,
      notes: formData.notes || undefined,
      lines: lines.map((line) => ({
        account_id: line.account_id,
        debit_amount: line.debit_amount ?? 0,
        credit_amount: line.credit_amount ?? 0,
        line_description: line.line_description || undefined,
        branch_id: line.branch_id || undefined,
        department_id: line.department_id || undefined,
      })),
    });
  };

  if (loadingEntry) {
    return (
      <div className="w-full flex items-center justify-center min-h-[400px]">
        <Loader2 className="w-16 h-16 text-primary-600 dark:text-primary-400 animate-spin" />
      </div>
    );
  }

  const totalDebit = calculateTotalDebit();
  const totalCredit = calculateTotalCredit();
  const balance = totalDebit - totalCredit;

  return (
    <div className="w-full space-y-3">
      {/* Page Header */}
      <BreadcrumbHeader title={isEdit ? 'Edit Jurnal' : 'Buat Jurnal Baru'} subtitle="Buat atau edit jurnal akuntansi" />

      <form onSubmit={handleSubmit} className="space-y-3">
        {/* Entry Information */}
        <div className="bg-white dark:bg-gray-900 rounded-xl shadow-md border border-gray-100 dark:border-gray-800 p-6">
          <h2 className="text-xl font-bold text-gray-900 dark:text-gray-100 mb-4 flex items-center gap-2">
            <ReceiptText className="w-5 h-5 text-primary-600 dark:text-primary-400" />
            Informasi Jurnal
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                Tanggal <span className="text-red-500 dark:text-red-400">*</span>
              </label>
              <input
                type="date"
                value={formData.entry_date}
                onChange={(e) => setFormData({ ...formData, entry_date: e.target.value })}
                required
                className="w-full px-4 py-2.5 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-primary-500 focus:border-transparent"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                Tipe <span className="text-red-500 dark:text-red-400">*</span>
              </label>
              <FormSelect
                value={formData.entry_type}
                onChange={(e) =>
                  setFormData({ ...formData, entry_type: e.target.value as 'manual' | 'auto' })
                }
                required
                disabled={isEdit}
              >
                <option value="manual">Manual</option>
                <option value="auto">Auto</option>
              </FormSelect>
            </div>
            <div className="md:col-span-2">
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                Deskripsi <span className="text-red-500 dark:text-red-400">*</span>
              </label>
              <Input
                type="text"
                value={formData.description}
                onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                required
                placeholder="Masukkan deskripsi jurnal..."
                className="w-full px-4 py-2.5 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-primary-500 focus:border-transparent"
              />
            </div>
            <div className="md:col-span-2">
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">Catatan</label>
              <Textarea
                value={formData.notes}
                onChange={(e) => setFormData({ ...formData, notes: e.target.value })}
                rows={3}
                placeholder="Tambahkan catatan (opsional)..."
                className="w-full px-4 py-2.5 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-primary-500 focus:border-transparent"
              />
            </div>
          </div>
        </div>

        {/* Journal Lines */}
        <div className="bg-white dark:bg-gray-900 rounded-xl shadow-md border border-gray-100 dark:border-gray-800 p-6">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-xl font-bold text-gray-900 dark:text-gray-100 flex items-center gap-2">
              <DollarSign className="w-5 h-5 text-primary-600 dark:text-primary-400" />
              Journal Lines ({lines.length})
            </h2>
            <button
              type="button"
              onClick={addLine}
              className="flex items-center gap-2 px-4 py-2 bg-primary-600 text-white rounded-lg hover:bg-primary-700 transition-colors"
            >
              <Plus className="w-4 h-4" />
              <span>Tambah Baris</span>
            </button>
          </div>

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
                  <th className="px-4 py-3 text-center text-xs font-bold text-gray-700 dark:text-gray-300 uppercase">
                    Actions
                  </th>
                </tr>
              </thead>
              <tbody className="bg-white dark:bg-gray-900 divide-y divide-gray-100 dark:divide-gray-800">
                {lines.map((line, index) => {
                  return (
                    <tr key={index} className="hover:bg-gray-50 dark:hover:bg-gray-800">
                      <td className="px-4 py-3">
                        <CoaSelect
                          value={line.account_id}
                          onChange={(value) => updateLine(index, 'account_id', value)}
                          placeholder="Pilih akun…"
                        />
                      </td>
                      <td className="px-4 py-3">
                        <Input
                          type="text"
                          value={line.line_description || ''}
                          onChange={(e) =>
                            updateLine(index, 'line_description', e.target.value)
                          }
                          placeholder="Deskripsi baris..."
                          className="w-full px-4 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-primary-500 focus:border-transparent"
                        />
                      </td>
                      <td className="px-4 py-3">
                        <CurrencyInput
                          value={line.debit_amount}
                          onValueChange={(value) => updateLine(index, 'debit_amount', value)}
                          placeholder="0"
                          className="w-full px-4 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-primary-500 focus:border-transparent text-right"
                        />
                      </td>
                      <td className="px-4 py-3">
                        <CurrencyInput
                          value={line.credit_amount}
                          onValueChange={(value) => updateLine(index, 'credit_amount', value)}
                          placeholder="0"
                          className="w-full px-4 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-primary-500 focus:border-transparent text-right"
                        />
                      </td>
                      <td className="px-4 py-3 text-center">
                        {lines.length > 2 && (
                          <button
                            type="button"
                            onClick={() => removeLine(index)}
                            className="p-2 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950 rounded-lg transition-colors"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
                <tr className="bg-gradient-to-r from-gray-50 dark:from-gray-900 to-gray-100 dark:to-gray-800 font-bold">
                  <td colSpan={2} className="px-4 py-3 text-right">
                    <span className="text-gray-900 dark:text-gray-100">Total:</span>
                  </td>
                  <td className="px-4 py-3 text-right">
                    <span className={`text-gray-900 ${!isBalanced() ? 'text-red-600 dark:text-red-400' : ''}`}>
                      {formatCurrency(totalDebit)}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-right">
                    <span className={`text-gray-900 ${!isBalanced() ? 'text-red-600 dark:text-red-400' : ''}`}>
                      {formatCurrency(totalCredit)}
                    </span>
                  </td>
                  <td className="px-4 py-3"></td>
                </tr>
              </tbody>
            </table>
          </div>

          {/* Balance Status */}
          <div className="mt-4 p-4 rounded-lg border-2">
            {isBalanced() ? (
              <div className="flex items-center gap-2 text-green-700 dark:text-green-300 bg-green-50 dark:bg-green-950 border-green-200 dark:border-green-800">
                <CheckCircle className="w-5 h-5" />
                <span className="font-semibold">Jurnal seimbang</span>
                <span className="ml-auto">
                  Debit: {formatCurrency(totalDebit)} = Credit: {formatCurrency(totalCredit)}
                </span>
              </div>
            ) : (
              <div className="flex items-center gap-2 text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950 border-red-200 dark:border-red-800">
                <AlertCircle className="w-5 h-5" />
                <span className="font-semibold">Jurnal tidak seimbang!</span>
                <span className="ml-auto">
                  Selisih: {formatCurrency(Math.abs(balance))} (
                  {balance > 0 ? 'Debit lebih besar' : 'Credit lebih besar'})
                </span>
              </div>
            )}
          </div>
        </div>

        {/* Actions */}
        <div className="bg-white dark:bg-gray-900 rounded-xl shadow-md border border-gray-100 dark:border-gray-800 p-6">
          <div className="flex items-center justify-end gap-3">
            <button
              type="button"
              onClick={() => navigate('/finance/journal')}
              className="px-6 py-2.5 border-2 border-gray-300 dark:border-gray-600 text-gray-700 dark:text-gray-300 rounded-lg hover:bg-gray-50 dark:hover:bg-gray-800 transition-colors font-semibold"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={mutation.isPending || !isBalanced()}
              className="flex items-center gap-2 px-6 py-2.5 bg-primary-600 text-white rounded-lg hover:bg-primary-700 transition-colors disabled:opacity-50 disabled:cursor-not-allowed font-semibold"
            >
              {mutation.isPending ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Menyimpan...</span>
                </>
              ) : (
                <>
                  <Save className="w-4 h-4" />
                  <span>Simpan</span>
                </>
              )}
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}

