import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { api } from '@/services/api';
import { formatCurrency } from '@/utils/format';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';

export interface PosDraft {
  id: string;
  transactionNumber?: string;
  draftNumber?: string;
  createdAt?: string;
  updatedAt?: string;
  invoiceDate?: string | null;
  transactionDate?: string | null;
  customerId?: string | null;
  customerName?: string | null;
  customer?: any;
  branchId?: string | null;
  warehouseId?: string | null;
  warehouse?: any;
  paymentTermId?: string | null;
  paymentTerm?: any;
  salesPersonId?: string | null;
  customerTypeId?: string | null;
  customerType?: any;
  total?: number | string | null;
  grandTotal?: number | string | null;
  subtotal?: number | string | null;
  itemCount?: number;
  items?: any[];
  isTransferOutlet?: boolean;
  targetWarehouseId?: string | null;
  targetWarehouseName?: string | null;
  targetWarehouse?: any;
  downPaymentAmount?: number | string | null;
  isShipped?: boolean;
  expeditionId?: string | null;
  shippingBearer?: string | null;
  shippingCost?: number | string | null;
  trackingNumber?: string | null;
  shippingAddress?: string | null;
  internalNotes?: string | null;
  receiptNotes?: string | null;
  isManualNote?: boolean;
  status?: string;
  [key: string]: any;
}

export interface PosDraftsDrawerProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  selectedOutletId: string;
  onResume: (draft: PosDraft) => void;
  onDeleted?: (draftId: string) => void;
}

function numVal(value: any, fallback = 0): number {
  if (value === null || value === undefined || value === '') return fallback;
  if (typeof value === 'number') return Number.isFinite(value) ? value : fallback;
  if (typeof value?.toNumber === 'function') {
    const n = Number(value.toNumber());
    return Number.isFinite(n) ? n : fallback;
  }
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

export function normalizePosDrafts(raw: any): PosDraft[] {
  let root = raw;
  if (root && typeof root === 'object' && !Array.isArray(root)) {
    if (Array.isArray(root.data)) root = root.data;
    else if (Array.isArray(root.drafts)) root = root.drafts;
    else if (Array.isArray(root.items)) root = root.items;
    else if (Array.isArray(root.rows)) root = root.rows;
    else if (root.data !== undefined) root = normalizePosDrafts(root.data);
    else root = [];
  }
  if (!Array.isArray(root)) return [];
  return root
    .filter((d: any) => d && typeof d === 'object' && (d.id || d.draftId || d.transactionId))
    .filter((d: any) => {
      if (!d.status) return true;
      const status = String(d.status).toLowerCase();
      return status === 'draft' || status === 'held' || status === 'open';
    })
    .map((d: any) => ({
      ...d,
      id: String(d.id ?? d.draftId ?? d.transactionId),
    }));
}

function draftNumber(draft: PosDraft): string {
  return String(
    draft.transactionNumber ||
      draft.draftNumber ||
      draft.number ||
      draft.id ||
      '-',
  );
}

function draftCustomerName(draft: PosDraft): string {
  return String(
    draft.customer?.name ||
      draft.customer?.fullName ||
      draft.customerName ||
      'Walk-in',
  );
}

function draftItemCount(draft: PosDraft): number {
  if (Array.isArray(draft.items)) return draft.items.length;
  return Math.max(0, Math.round(numVal(draft.itemCount ?? draft.itemsCount, 0)));
}

function draftTotal(draft: PosDraft): number {
  const raw = draft.total ?? draft.grandTotal ?? draft.totalAmount;
  if (raw !== undefined && raw !== null && raw !== '') return numVal(raw, 0);
  const items = Array.isArray(draft.items) ? draft.items : [];
  return items.reduce((sum: number, item: any) => {
    const qty = numVal(item?.quantity, 0);
    const price = numVal(item?.unitPrice ?? item?.price, 0);
    const discount = numVal(item?.discountAmount ?? item?.discount, 0);
    return sum + qty * price - discount;
  }, 0);
}

function draftTargetWarehouseName(draft: PosDraft): string {
  return String(
    draft.targetWarehouse?.name ||
      draft.targetWarehouseName ||
      draft.targetWarehouse?.code ||
      '',
  );
}

function formatDraftDate(value: any): string {
  if (!value) return '-';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '-';
  return date.toLocaleString('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export default function PosDraftsDrawer({
  open,
  onOpenChange,
  selectedOutletId,
  onResume,
  onDeleted,
}: PosDraftsDrawerProps) {
  const queryClient = useQueryClient();
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const {
    data: drafts = [],
    isLoading,
    isError,
  } = useQuery<PosDraft[]>({
    queryKey: ['pos-drafts', selectedOutletId || 'all'],
    enabled: open && !!selectedOutletId,
    queryFn: async () => {
      const res = await api.get('/pos/drafts', {
        params: { branchId: selectedOutletId },
      });
      return normalizePosDrafts(res?.data);
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => api.delete(`/pos/drafts/${id}`),
    onSuccess: (_res, id) => {
      queryClient.invalidateQueries({ queryKey: ['pos-drafts'] });
      onDeleted?.(id);
      toast.success('Draf dihapus');
    },
    onError: (error: any) => {
      const msg = error?.response?.data?.message;
      toast.error(
        Array.isArray(msg) ? msg.join(', ') : msg || 'Gagal menghapus draf',
      );
    },
    onSettled: () => setDeletingId(null),
  });

  const handleDelete = (draft: PosDraft) => {
    if (
      !window.confirm(
        `Hapus draf ${draftNumber(draft)}? Draf yang dihapus tidak dapat dikembalikan.`,
      )
    ) {
      return;
    }
    setDeletingId(draft.id);
    deleteMutation.mutate(draft.id);
  };

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="right"
        className="w-[460px] max-w-[94vw] overflow-y-auto p-4"
      >
        <SheetHeader className="space-y-1">
          <SheetTitle className="text-base">
            Draf Penjualan{drafts.length > 0 ? ` (${drafts.length})` : ''}
          </SheetTitle>
        </SheetHeader>

        <div className="mt-3 space-y-2">
          {!selectedOutletId ? (
            <p className="text-xs text-gray-500 dark:text-gray-400">
              Pilih outlet penjual terlebih dahulu.
            </p>
          ) : isLoading ? (
            <p className="text-xs text-gray-500 dark:text-gray-400">
              Memuat draf...
            </p>
          ) : isError ? (
            <p className="text-xs text-red-600 dark:text-red-400">
              Gagal memuat draf penjualan.
            </p>
          ) : drafts.length === 0 ? (
            <p className="text-xs text-gray-500 dark:text-gray-400">
              Belum ada draf penjualan di outlet ini.
            </p>
          ) : (
            drafts.map((draft) => {
              const targetWarehouseName = draftTargetWarehouseName(draft);
              return (
                <div
                  key={draft.id}
                  className="space-y-1.5 rounded-md border border-gray-200 p-2.5 dark:border-gray-700"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-mono text-xs font-semibold text-gray-900 dark:text-gray-100">
                          {draftNumber(draft)}
                        </span>
                        {draft.isTransferOutlet && (
                          <Badge
                            variant="outline"
                            className="h-4 border-amber-300 bg-amber-50 px-1.5 py-0 text-[10px] font-medium text-amber-800 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-200"
                            title={
                              targetWarehouseName
                                ? `Gudang tujuan: ${targetWarehouseName}`
                                : 'Transfer Outlet'
                            }
                          >
                            Transfer Outlet
                            {targetWarehouseName ? ` · ${targetWarehouseName}` : ''}
                          </Badge>
                        )}
                      </div>
                      <p className="mt-0.5 text-[11px] text-gray-500 dark:text-gray-400">
                        {formatDraftDate(
                          draft.createdAt ||
                            draft.updatedAt ||
                            draft.invoiceDate ||
                            draft.transactionDate,
                        )}
                      </p>
                    </div>
                    <span className="shrink-0 text-xs font-semibold tabular-nums text-gray-800 dark:text-gray-200">
                      {formatCurrency(draftTotal(draft))}
                    </span>
                  </div>

                  <div className="flex items-center justify-between gap-2 text-xs text-gray-600 dark:text-gray-400">
                    <span className="truncate">{draftCustomerName(draft)}</span>
                    <span className="shrink-0">{draftItemCount(draft)} item</span>
                  </div>

                  <div className="flex items-center justify-end gap-1.5">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="h-7 px-2 text-xs"
                      onClick={() => {
                        onResume(draft);
                        onOpenChange(false);
                      }}
                    >
                      Lanjutkan
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="h-7 border-red-200 px-2 text-xs text-red-700 hover:bg-red-50 dark:border-red-800 dark:text-red-300 dark:hover:bg-red-950"
                      disabled={deletingId === draft.id}
                      onClick={() => handleDelete(draft)}
                    >
                      {deletingId === draft.id ? 'Menghapus…' : 'Hapus'}
                    </Button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}
