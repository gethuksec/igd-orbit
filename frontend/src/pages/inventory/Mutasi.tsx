import { useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  Save,
  X,
  Loader2,
  ArrowRight,
  Search,
  Trash2,
  Package,
  Warehouse,
  ChevronsUpDown,
  Check,
} from 'lucide-react';
import { BreadcrumbHeader } from '@/components/shared';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { NumberInput } from '@/components/ui/number-input';
import { toNullableNumber } from '@/utils/numberInput';
import { Popover, PopoverTrigger, PopoverContent } from '@/components/ui/popover';
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from '@/components/ui/command';
import { toast } from 'sonner';
import { useDebouncedValue, SEARCH_DEBOUNCE_MS } from '@/hooks/useDebouncedValue';
import { inventoryService } from '../../services/inventory.service';
import type {
  StockTransfer,
  StockTransferWarehouse,
  TransferStockProduct,
} from '../../services/inventory.service';

interface LineItem {
  productId: string;
  name: string;
  sku: string;
  barcode?: string;
  quantity: number | null;
  unitName: string;
  availableQuantity: number;
}

const warehouseLabel = (w: StockTransferWarehouse) => {
  const context =
    w.scope === 'SYSTEM'
      ? 'Pusat'
      : w.outlet
        ? `${w.outlet.name}`
        : 'Outlet';
  return `${w.name} (${w.code}) — ${context}`;
};

/**
 * Mutasi (IGDERP-140) — central (central-good / central-bad) ↔ outlet
 * warehouse, plus outlet ↔ outlet. Executed by SODO; permission
 * inventory.mutasi. Quantity-only, atomic OUT/IN.
 */
export default function Mutasi() {
  const navigate = useNavigate();
  const location = useLocation();
  const queryClient = useQueryClient();

  const [fromWarehouseId, setFromWarehouseId] = useState('');
  const [toWarehouseId, setToWarehouseId] = useState('');
  const [notes, setNotes] = useState('');

  const [items, setItems] = useState<LineItem[]>([]);
  const [productSearch, setProductSearch] = useState('');
  const [debouncedProductSearch] = useDebouncedValue(
    productSearch,
    SEARCH_DEBOUNCE_MS,
    (v) => v.trim().length < 2,
  );
  // IGDERP-173 (§2): searchable destination picker + destination availability
  const [destOpen, setDestOpen] = useState(false);
  const [srcOpen, setSrcOpen] = useState(false);
  const [destStock, setDestStock] = useState<Record<string, number>>({});
  // IGDERP-172: set when the handoff prefill lands, so the warehouse-change
  // reset below doesn't wipe the carried lines on mount.
  const handoffApplied = useRef(false);

  // All move-endpoint warehouses: system central (good/bad) + outlet GOOD
  const { data: warehouses = [] } = useQuery({
    queryKey: ['mutasi-warehouses'],
    queryFn: () => inventoryService.getMutasiWarehouses(),
  });

  const { data: productResults = [] } = useQuery({
    queryKey: ['mutasi-products', debouncedProductSearch, fromWarehouseId],
    queryFn: () =>
      inventoryService.searchTransferProducts(
        debouncedProductSearch.trim(),
        15,
        fromWarehouseId || undefined,
      ),
    enabled: debouncedProductSearch.trim().length >= 2,
  });

  // Recent-docs section removed per review (dedup with Mutasi list page).

  useEffect(() => {
    if (handoffApplied.current) {
      handoffApplied.current = false;
      return;
    }
    setItems([]);
  }, [fromWarehouseId]);

  // IGDERP-172: cross-outlet handoff from the Transfer form — same source
  // warehouse, so carried availability figures stay valid.
  const handoff = (location.state as any)?.fromTransfer;
  useEffect(() => {
    if (!handoff) return;
    if (handoff.fromWarehouseId) setFromWarehouseId(handoff.fromWarehouseId);
    if (handoff.notes) setNotes(handoff.notes);
    if (Array.isArray(handoff.items) && handoff.items.length > 0) {
      handoffApplied.current = true;
      setItems(
        handoff.items.map((l: any) => ({
          productId: l.productId,
          name: l.name,
          sku: l.sku,
          barcode: l.barcode,
          quantity: toNullableNumber(l.quantity),
          unitName: l.unitName || '',
          availableQuantity: l.availableQuantity ?? 0,
        })),
      );
      toast.info(`${handoff.items.length} baris dibawa dari Transfer — pilih gudang tujuan`);
    }
    // consume once so back-navigation doesn't re-apply
    window.history.replaceState({}, '');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // IGDERP-173 (§2): "form mutasi menampilkan stok asal + stok tujuan" —
  // refresh destination availability whenever the destination or lines change.
  const lineIds = items.map((l) => l.productId).join(',');
  useEffect(() => {
    if (!toWarehouseId || items.length === 0) {
      setDestStock({});
      return;
    }
    let cancelled = false;
    inventoryService
      .getMutasiDestinationStock(
        toWarehouseId,
        items.map((l) => l.productId),
      )
      .then((rows) => {
        if (!cancelled) {
          setDestStock(
            Object.fromEntries(rows.map((r) => [r.productId, r.availableQuantity])),
          );
        }
      })
      .catch(() => {
        if (!cancelled) setDestStock({});
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [toWarehouseId, lineIds]);

  const addProductToLines = (product: TransferStockProduct, quantity = 1) => {
    setItems((prev) => {
      const existing = prev.find((l) => l.productId === product.id);
      if (existing) {
        return prev.map((l) =>
          l.productId === product.id
            ? { ...l, quantity: (l.quantity ?? 0) + quantity }
            : l,
        );
      }
      return [
        ...prev,
        {
          productId: product.id,
          name: product.name,
          sku: product.sku,
          barcode: product.barcode || undefined,
          quantity,
          unitName: product.unit?.name || '',
          availableQuantity: product.availableQuantity ?? 0,
        },
      ];
    });
  };

  const handleSelectProduct = (product: TransferStockProduct) => {
    if (product.availableQuantity <= 0) {
      toast.error(`Stok "${product.name}" tidak tersedia di gudang asal`);
      return;
    }
    addProductToLines(product);
    setProductSearch('');
  };

  const updateLine = (productId: string, patch: Partial<LineItem>) => {
    setItems((prev) =>
      prev.map((l) => (l.productId === productId ? { ...l, ...patch } : l)),
    );
  };

  const removeLine = (productId: string) => {
    setItems((prev) => prev.filter((l) => l.productId !== productId));
  };

  const totalQty = useMemo(
    () => items.reduce((sum, l) => sum + (l.quantity ?? 0), 0),
    [items],
  );

  const mutation = useMutation({
    mutationFn: (data: any) => inventoryService.createMutasi(data),
    onSuccess: (transfer: StockTransfer) => {
      queryClient.invalidateQueries({ queryKey: ['mutasi-docs'] });
      queryClient.invalidateQueries({ queryKey: ['inventory-stock'] });
      toast.success('Mutasi stok berhasil disimpan');
      navigate(`/inventory/mutasi/${transfer.id}`);
    },
    onError: (error: any) => {
      toast.error(error.response?.data?.message || 'Terjadi kesalahan saat menyimpan');
    },
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();

    if (!fromWarehouseId) {
      toast.error('Pilih gudang asal');
      return;
    }
    if (!toWarehouseId) {
      toast.error('Pilih gudang tujuan');
      return;
    }
    if (toWarehouseId === fromWarehouseId) {
      toast.error('Gudang tujuan harus berbeda dari gudang asal');
      return;
    }
    if (items.length === 0) {
      toast.error('Tambahkan minimal satu produk');
      return;
    }
    for (const l of items) {
      const quantity = l.quantity;
      if (quantity === null || quantity <= 0) {
        toast.error(`Jumlah untuk "${l.name}" harus lebih dari nol`);
        return;
      }
      if (quantity > l.availableQuantity) {
        toast.error(
          `Jumlah untuk "${l.name}" melebihi stok tersedia (${l.availableQuantity})`,
        );
        return;
      }
    }

    mutation.mutate({
      fromWarehouseId,
      toWarehouseId,
      notes: notes.trim() || undefined,
      items: items.map((l) => ({
        productId: l.productId,
        quantity: l.quantity ?? 0,
      })),
    });
  };

  const selectedFrom = warehouses.find((w: StockTransferWarehouse) => w.id === fromWarehouseId);
  const selectedTo = warehouses.find((w: StockTransferWarehouse) => w.id === toWarehouseId);

  return (
    <div className="w-full space-y-4">
      <BreadcrumbHeader
        title="Mutasi Stok"
        subtitle="Pindahkan barang antara gudang pusat (central-good / central-bad) dan gudang outlet, atau antar outlet (kuantitas saja)"
      />

      <form onSubmit={handleSubmit} className="space-y-4">
        {/* ── Header: Informasi Mutasi ── */}
        <div className="bg-white dark:bg-gray-900 rounded-xl shadow-md border border-gray-100 dark:border-gray-800 p-6">
          <h2 className="text-lg font-bold text-gray-900 dark:text-gray-100 mb-4 flex items-center gap-2">
            <Warehouse className="w-5 h-5 text-primary-600 dark:text-primary-400" />
            Informasi Mutasi
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <Label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                Gudang Asal <span className="text-red-500 dark:text-red-400">*</span>
              </Label>
              <Popover open={srcOpen} onOpenChange={setSrcOpen}>
                <PopoverTrigger asChild>
                  <button
                    type="button"
                    role="combobox"
                    aria-expanded={srcOpen}
                    className="flex h-10 w-full items-center justify-between rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-900 px-3 py-2 text-sm text-left focus:outline-none focus:ring-2 focus:ring-primary-500"
                  >
                    <span className={selectedFrom ? 'truncate text-gray-900 dark:text-gray-100' : 'text-gray-400 dark:text-gray-500'}>
                      {selectedFrom ? warehouseLabel(selectedFrom) : 'Pilih Gudang Asal'}
                    </span>
                    <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 text-gray-400 dark:text-gray-500" />
                  </button>
                </PopoverTrigger>
                <PopoverContent className="w-[400px] p-0" align="start">
                  <Command>
                    <CommandInput placeholder="Cari gudang asal (gudang / cabang)…" />
                    <CommandList>
                      <CommandEmpty>Gudang tidak ditemukan.</CommandEmpty>
                      <CommandGroup>
                        {warehouses.map((w: StockTransferWarehouse) => (
                          <CommandItem
                            key={w.id}
                            value={warehouseLabel(w)}
                            onSelect={() => {
                              setFromWarehouseId(w.id);
                              setSrcOpen(false);
                            }}
                          >
                            <Check
                              className={`mr-2 h-4 w-4 ${
                                fromWarehouseId === w.id ? 'opacity-100' : 'opacity-0'
                              }`}
                            />
                            {warehouseLabel(w)}
                          </CommandItem>
                        ))}
                      </CommandGroup>
                    </CommandList>
                  </Command>
                </PopoverContent>
              </Popover>
            </div>
            <div>
              <Label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                Gudang Tujuan <span className="text-red-500 dark:text-red-400">*</span>
              </Label>
              <Popover open={destOpen} onOpenChange={setDestOpen}>
                <PopoverTrigger asChild>
                  <button
                    type="button"
                    role="combobox"
                    aria-expanded={destOpen}
                    className="flex h-10 w-full items-center justify-between rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-900 px-3 py-2 text-sm text-left focus:outline-none focus:ring-2 focus:ring-primary-500"
                  >
                    <span className={selectedTo ? 'truncate text-gray-900 dark:text-gray-100' : 'text-gray-400 dark:text-gray-500'}>
                      {selectedTo ? warehouseLabel(selectedTo) : 'Pilih Gudang Tujuan'}
                    </span>
                    <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 text-gray-400 dark:text-gray-500" />
                  </button>
                </PopoverTrigger>
                <PopoverContent className="w-[400px] p-0" align="start">
                  <Command>
                    <CommandInput placeholder="Cari gudang tujuan (gudang / cabang)…" />
                    <CommandList>
                      <CommandEmpty>Gudang tidak ditemukan.</CommandEmpty>
                      <CommandGroup>
                        {warehouses
                          .filter((w: StockTransferWarehouse) => w.id !== fromWarehouseId)
                          .map((w: StockTransferWarehouse) => (
                            <CommandItem
                              key={w.id}
                              value={warehouseLabel(w)}
                              onSelect={() => {
                                setToWarehouseId(w.id);
                                setDestOpen(false);
                              }}
                            >
                              <Check
                                className={`mr-2 h-4 w-4 ${
                                  toWarehouseId === w.id ? 'opacity-100' : 'opacity-0'
                                }`}
                              />
                              {warehouseLabel(w)}
                            </CommandItem>
                          ))}
                      </CommandGroup>
                    </CommandList>
                  </Command>
                </PopoverContent>
              </Popover>
            </div>
          </div>

          <div className="mt-4">
            <Label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">Catatan</Label>
            <Input
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Catatan mutasi (opsional)"
            />
          </div>
        </div>

        {/* ── Product picker ── */}
        <div className="bg-white dark:bg-gray-900 rounded-xl shadow-md border border-gray-100 dark:border-gray-800 p-6">
          <h2 className="text-lg font-bold text-gray-900 dark:text-gray-100 mb-4 flex items-center gap-2">
            <Package className="w-5 h-5 text-primary-600 dark:text-primary-400" />
            Tambah Produk
          </h2>
          <div className="relative">
            <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
              <Search className="h-5 w-5 text-gray-400 dark:text-gray-500" />
            </div>
            <Input
              data-caps="off"
              value={productSearch}
              onChange={(e) => setProductSearch(e.target.value)}
              disabled={!fromWarehouseId}
              placeholder={
                fromWarehouseId
                  ? 'Cari produk (nama, SKU, atau barcode)...'
                  : 'Pilih gudang asal terlebih dahulu'
              }
              className="pl-10"
            />
            {productSearch.trim().length >= 2 && productResults.length > 0 && (
              <div className="absolute z-20 mt-2 w-full border border-gray-200 dark:border-gray-700 rounded-lg bg-white dark:bg-gray-900 shadow-lg max-h-60 overflow-y-auto">
                {productResults.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => handleSelectProduct(p)}
                    className="w-full px-4 py-3 text-left hover:bg-primary-50 dark:hover:bg-primary-950 border-b border-gray-100 dark:border-gray-800 last:border-b-0 transition-colors"
                  >
                    <div className="font-medium text-gray-900 dark:text-gray-100">{p.name}</div>
                    <div className="text-sm text-gray-500 dark:text-gray-400">
                      SKU: {p.sku}
                      {p.barcode ? ` • Barcode: ${p.barcode}` : ''}
                    </div>
                    <div className="text-xs mt-1">
                      <span
                        className={
                          p.availableQuantity > 0
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-red-500 dark:text-red-400'
                        }
                      >
                        Stok tersedia: {p.availableQuantity}
                      </span>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* ── Lines table ── */}
        {items.length > 0 && (
          <div className="bg-white dark:bg-gray-900 rounded-xl shadow-md border border-gray-100 dark:border-gray-800 p-6">
            <h2 className="text-lg font-bold text-gray-900 dark:text-gray-100 mb-4">Daftar Produk</h2>
            <div className="overflow-x-auto">
              <table className="w-full">
                <thead className="border-b border-gray-200 dark:border-gray-700">
                  <tr>
                    <th className="px-4 py-3 text-left text-xs font-medium text-gray-700 dark:text-gray-300">Produk</th>
                    <th className="px-4 py-3 text-left text-xs font-medium text-gray-700 dark:text-gray-300 w-24">Stok asal</th>
                    <th className="px-4 py-3 text-left text-xs font-medium text-gray-700 dark:text-gray-300 w-24">Stok tujuan</th>
                    <th className="px-4 py-3 text-left text-xs font-medium text-gray-700 dark:text-gray-300 w-24">Qty</th>
                    <th className="px-4 py-3 text-left text-xs font-medium text-gray-700 dark:text-gray-300 w-32">Satuan</th>
                    <th className="px-4 py-3 text-left text-xs font-medium text-gray-700 dark:text-gray-300 w-14"></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-200 dark:divide-gray-700">
                  {items.map((line) => (
                    <tr key={line.productId} className="hover:bg-gray-50 dark:hover:bg-gray-800">
                      <td className="px-4 py-3">
                        <div className="text-sm font-medium text-gray-900 dark:text-gray-100">{line.name}</div>
                        <div className="text-xs text-gray-500 dark:text-gray-400">
                          SKU: {line.sku}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-sm text-gray-600 dark:text-gray-400">
                        {line.availableQuantity}
                      </td>
                      <td className="px-4 py-3 text-sm text-gray-600 dark:text-gray-400">
                        {toWarehouseId ? (destStock[line.productId] ?? '—') : '—'}
                      </td>
                      <td className="px-4 py-3">
                        <NumberInput
                          integer={false}
                          value={line.quantity}
                          onValueChange={(value) =>
                            updateLine(line.productId, { quantity: value })
                          }
                          className="w-24"
                        />
                      </td>
                      <td className="px-4 py-3 text-sm text-gray-600 dark:text-gray-400">{line.unitName || '-'}</td>
                      <td className="px-4 py-3 text-right">
                        <button
                          type="button"
                          title="Hapus baris"
                          onClick={() => removeLine(line.productId)}
                          className="inline-flex h-8 w-8 items-center justify-center rounded-lg border text-muted-foreground transition-colors hover:bg-red-50 dark:hover:bg-red-950 hover:text-red-600 dark:hover:text-red-400"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* ── Summary + submit ── */}
            <div className="mt-6 pt-4 border-t border-gray-100 dark:border-gray-800 flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
              <div className="text-sm text-gray-600 dark:text-gray-400">
                <div className="flex items-center gap-2">
                  <span className="font-semibold text-gray-800 dark:text-gray-200">
                    {selectedFrom ? warehouseLabel(selectedFrom) : '-'}
                  </span>
                  <ArrowRight className="w-4 h-4 text-gray-400 dark:text-gray-500" />
                  <span className="font-semibold text-gray-800 dark:text-gray-200">
                    {selectedTo ? warehouseLabel(selectedTo) : '-'}
                  </span>
                </div>
                <span className="text-xs text-gray-400 dark:text-gray-500">
                  Total {totalQty} unit • {items.length} produk
                </span>
              </div>
              <div className="flex gap-2">
                <Button type="button" variant="outline" onClick={() => navigate('/inventory/mutasi')}>
                  <X className="w-4 h-4 mr-2" />
                  Batal
                </Button>
                <Button
                  type="submit"
                  disabled={mutation.isPending || items.length === 0}
                >
                  {mutation.isPending ? (
                    <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                  ) : (
                    <Save className="w-4 h-4 mr-2" />
                  )}
                  Simpan Mutasi
                </Button>
              </div>
            </div>
          </div>
        )}

      </form>
    </div>
  );
}
