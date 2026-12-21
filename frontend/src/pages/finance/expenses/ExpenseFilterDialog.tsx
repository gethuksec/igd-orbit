import { useEffect, useState } from 'react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { FormSelect } from '@/components/ui/form-select';

export type ExpenseFilterValues = {
  dateBasis: 'journal' | 'transaction';
  startDate: string;
  endDate: string;
  paymentMethod: '' | 'cash' | 'transfer' | 'qris';
  status: '' | 'draft' | 'pending' | 'approved' | 'rejected' | 'paid';
  branchId: string;
};

const EMPTY_FILTER_VALUES: ExpenseFilterValues = {
  dateBasis: 'journal',
  startDate: '',
  endDate: '',
  paymentMethod: '',
  status: '',
  branchId: '',
};

interface ExpenseFilterDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  value: ExpenseFilterValues;
  branches: Array<{ id: string; name: string; code?: string }>;
  onApply: (next: ExpenseFilterValues) => void;
  onReset: () => void;
}

export function ExpenseFilterDialog({
  open,
  onOpenChange,
  value,
  branches,
  onApply,
  onReset,
}: ExpenseFilterDialogProps) {
  const [draft, setDraft] = useState<ExpenseFilterValues>(value);

  // Keep the local draft in sync whenever the dialog opens or the applied value changes.
  useEffect(() => {
    if (!open) return;
    setDraft({
      dateBasis: value.dateBasis,
      startDate: value.startDate,
      endDate: value.endDate,
      paymentMethod: value.paymentMethod,
      status: value.status,
      branchId: value.branchId,
    });
  }, [
    open,
    value.dateBasis,
    value.startDate,
    value.endDate,
    value.paymentMethod,
    value.status,
    value.branchId,
  ]);

  const handleApply = () => {
    onApply({ ...draft });
    onOpenChange(false);
  };

  const handleReset = () => {
    setDraft(EMPTY_FILTER_VALUES);
    onReset();
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Filter Pencarian</DialogTitle>
          <DialogDescription className="sr-only">
            Filter daftar pengeluaran berdasarkan periode, pembayaran, status, dan outlet.
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-4">
          <div className="flex flex-col gap-1.5">
            <span className="text-sm font-medium leading-none">Dasar Filter Periode</span>
            <div
              role="radiogroup"
              aria-label="Dasar Filter Periode"
              className="flex flex-wrap items-center gap-4 pt-1"
            >
              <label className="inline-flex cursor-pointer items-center gap-2">
                <input
                  type="radio"
                  name="expense-date-basis"
                  value="journal"
                  checked={draft.dateBasis === 'journal'}
                  onChange={() => setDraft((prev) => ({ ...prev, dateBasis: 'journal' }))}
                  className="h-4 w-4 accent-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                />
                <span className="text-sm">Tanggal Jurnal</span>
              </label>
              <label className="inline-flex cursor-pointer items-center gap-2">
                <input
                  type="radio"
                  name="expense-date-basis"
                  value="transaction"
                  checked={draft.dateBasis === 'transaction'}
                  onChange={() => setDraft((prev) => ({ ...prev, dateBasis: 'transaction' }))}
                  className="h-4 w-4 accent-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                />
                <span className="text-sm">Tanggal Transaksi</span>
              </label>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="grid gap-1.5">
              <Label htmlFor="expense-filter-start-date">Dari Tanggal</Label>
              <Input
                id="expense-filter-start-date"
                type="date"
                value={draft.startDate}
                onChange={(e) => setDraft((prev) => ({ ...prev, startDate: e.target.value }))}
                className="font-mono tabular-nums"
              />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="expense-filter-end-date">Sampai Tanggal</Label>
              <Input
                id="expense-filter-end-date"
                type="date"
                value={draft.endDate}
                onChange={(e) => setDraft((prev) => ({ ...prev, endDate: e.target.value }))}
                className="font-mono tabular-nums"
              />
            </div>
          </div>

          <div className="grid gap-1.5">
            <Label htmlFor="expense-filter-payment-method">Jenis Pembayaran</Label>
            <FormSelect
              id="expense-filter-payment-method"
              value={draft.paymentMethod}
              onValueChange={(v) =>
                setDraft((prev) => ({
                  ...prev,
                  paymentMethod: v as ExpenseFilterValues['paymentMethod'],
                }))
              }
              placeholder="Semua Jenis Pembayaran"
            >
              <option value="cash">Bayar Tunai</option>
              <option value="transfer">Bank Transfer</option>
              <option value="qris">QRIS</option>
            </FormSelect>
          </div>

          <div className="grid gap-1.5">
            <Label htmlFor="expense-filter-status">Status</Label>
            <FormSelect
              id="expense-filter-status"
              value={draft.status}
              onValueChange={(v) =>
                setDraft((prev) => ({ ...prev, status: v as ExpenseFilterValues['status'] }))
              }
              placeholder="Semua Status"
            >
              <option value="draft">Draft</option>
              <option value="pending">Menunggu</option>
              <option value="approved">Disetujui</option>
              <option value="rejected">Ditolak</option>
              <option value="paid">Dibayar</option>
            </FormSelect>
          </div>

          <div className="grid gap-1.5">
            <Label htmlFor="expense-filter-branch">Outlet</Label>
            <FormSelect
              id="expense-filter-branch"
              value={draft.branchId}
              onValueChange={(v) => setDraft((prev) => ({ ...prev, branchId: v }))}
              placeholder="Semua Outlet"
            >
              {branches.map((branch) => (
                <option key={branch.id} value={branch.id}>
                  {branch.code ? `${branch.code} - ${branch.name}` : branch.name}
                </option>
              ))}
            </FormSelect>
          </div>
        </div>

        <DialogFooter className="grid grid-cols-2 gap-3 sm:space-x-0">
          <Button type="button" variant="ghost" onClick={handleReset}>
            Reset
          </Button>
          <Button type="button" onClick={handleApply}>
            Terapkan
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
