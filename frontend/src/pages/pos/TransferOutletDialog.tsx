import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/services/api';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

export interface TargetWarehouseOption {
  id: string;
  name: string;
  code: string;
  hasActiveOpname: boolean;
  activeOpnameNumber?: string | null;
}

export interface TransferOutletDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  targetBranchId: string;
  targetBranchName: string;
  selectedWarehouseId: string;
  onConfirm: (warehouse: { id: string; name: string; code: string }) => void;
}

const EMPTY_WAREHOUSES: TargetWarehouseOption[] = [];

export default function TransferOutletDialog({
  open,
  onOpenChange,
  targetBranchId,
  targetBranchName,
  selectedWarehouseId,
  onConfirm,
}: TransferOutletDialogProps) {
  const [selectedId, setSelectedId] = useState('');

  const {
    data: warehouses = EMPTY_WAREHOUSES,
    isLoading,
    isError,
  } = useQuery<TargetWarehouseOption[]>({
    queryKey: ['pos-target-warehouses', targetBranchId],
    enabled: open && !!targetBranchId,
    queryFn: async () => {
      const res = await api.get('/pos/warehouses', {
        params: { outletId: targetBranchId, usage: 'pos' },
      });
      const body = res?.data;
      const rows = Array.isArray(body)
        ? body
        : Array.isArray(body?.data)
          ? body.data
          : [];
      return rows
        .filter((w: any) => {
          if (!w || typeof w !== 'object') return false;
          if (w.isActive === false || w.isActive === 0) return false;
          if (w.type && String(w.type).toUpperCase() !== 'GOOD') return false;
          if (w.outletId && targetBranchId && w.outletId !== targetBranchId) return false;
          return true;
        })
        .map((w: any) => ({
          ...w,
          id: String(w.id ?? ''),
          name: String(w.name ?? ''),
          code: String(w.code ?? ''),
          hasActiveOpname: w.hasActiveOpname === true,
          activeOpnameNumber: w.activeOpnameNumber ?? null,
        }));
    },
  });

  const hasEligible = warehouses.some((w) => !w.hasActiveOpname);

  useEffect(() => {
    if (!open) return;
    setSelectedId(selectedWarehouseId || '');
  }, [open, selectedWarehouseId, targetBranchId]);

  useEffect(() => {
    if (!open) return;
    if (!warehouses.length) {
      setSelectedId('');
      return;
    }
    const current = warehouses.find((w) => w.id === selectedId);
    if (current && !current.hasActiveOpname) return;
    const preferred = warehouses.find(
      (w) => w.id === selectedWarehouseId && !w.hasActiveOpname,
    );
    const fallback = preferred ?? warehouses.find((w) => !w.hasActiveOpname);
    setSelectedId(fallback?.id ?? '');
  }, [open, warehouses, selectedWarehouseId, selectedId]);

  const chosenWarehouse = warehouses.find(
    (w) => w.id === selectedId && !w.hasActiveOpname,
  );

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md p-4 gap-3">
        <DialogHeader>
          <DialogTitle className="text-base">Gudang Tujuan</DialogTitle>
          {targetBranchName && (
            <p className="text-xs text-muted-foreground">
              Outlet tujuan:{' '}
              <span className="font-medium text-gray-700 dark:text-gray-300">
                {targetBranchName}
              </span>
            </p>
          )}
        </DialogHeader>

        {isLoading ? (
          <p className="py-3 text-xs text-gray-500 dark:text-gray-400">
            Memuat gudang tujuan...
          </p>
        ) : isError ? (
          <p className="py-3 text-xs text-red-600 dark:text-red-400">
            Gagal memuat gudang tujuan.
          </p>
        ) : warehouses.length === 0 ? (
          <div className="rounded-md border border-dashed border-gray-300 px-3 py-4 text-center text-xs text-gray-600 dark:border-gray-700 dark:text-gray-400">
            Tidak ada gudang aktif (GOOD) di outlet tujuan
            {targetBranchName ? ` ${targetBranchName}` : ''}.
          </div>
        ) : (
          <div className="space-y-2">
            {!hasEligible && (
              <div className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-200">
                Semua gudang di outlet tujuan sedang opname — tidak ada gudang yang dapat dipilih.
              </div>
            )}
            <div className="max-h-64 space-y-1 overflow-y-auto">
              {warehouses.map((w) => (
                <label
                  key={w.id}
                  className={`flex items-start gap-2 rounded-md border px-2.5 py-2 text-xs ${
                    w.hasActiveOpname
                      ? 'cursor-not-allowed border-gray-200 bg-gray-50 text-gray-400 dark:border-gray-800 dark:bg-gray-900 dark:text-gray-500'
                      : 'cursor-pointer border-gray-200 hover:bg-gray-50 dark:border-gray-700 dark:hover:bg-gray-800'
                  }`}
                  title={w.hasActiveOpname ? 'Gudang sedang opname' : undefined}
                >
                  <input
                    type="radio"
                    name="transfer-outlet-target-warehouse"
                    value={w.id}
                    checked={selectedId === w.id}
                    disabled={w.hasActiveOpname}
                    onChange={() => setSelectedId(w.id)}
                    className="mt-0.5 h-3.5 w-3.5 accent-primary"
                  />
                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-center gap-1.5">
                      <span className="font-medium">{w.name}</span>
                      {w.code && (
                        <span className="font-mono text-[11px] text-gray-500 dark:text-gray-400">
                          {w.code}
                        </span>
                      )}
                    </span>
                    {w.hasActiveOpname && (
                      <span className="mt-0.5 block text-[11px] text-amber-700 dark:text-amber-300">
                        Opname berjalan
                        {w.activeOpnameNumber ? ` (${w.activeOpnameNumber})` : ''} — tidak dapat
                        dipilih
                      </span>
                    )}
                  </span>
                </label>
              ))}
            </div>
          </div>
        )}

        <DialogFooter className="gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => onOpenChange(false)}
          >
            Batal
          </Button>
          <Button
            type="button"
            size="sm"
            disabled={!chosenWarehouse}
            onClick={() => {
              if (!chosenWarehouse) return;
              onConfirm({
                id: chosenWarehouse.id,
                name: chosenWarehouse.name,
                code: chosenWarehouse.code,
              });
              onOpenChange(false);
            }}
          >
            OK
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
