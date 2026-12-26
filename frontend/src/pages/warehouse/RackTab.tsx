import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowRightLeft, ChevronRight, ClipboardList, Flag, FlagOff, Loader2, Search, Settings2, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import {
  warehousesService,
  CORRECTION_REASONS,
  type RackDetail,
  type RackRow,
  type StockCorrection,
  type Warehouse,
} from "../../services/warehouses.service";
import { usePermissions } from "../../hooks/usePermissions";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { FormSelect } from '@/components/ui/form-select';
import { Textarea } from '@/components/ui/textarea';
import { NumberInput } from '@/components/ui/number-input';
import { toNullableNumber } from '@/utils/numberInput';

/**
 * Rak Penyimpanan tab (IGDERP-325, mock rak-mandatory-mock.html ?s=rak&view=rak).
 * Central warehouses only — the parent hides this tab for outlets.
 * Avalon actions (IGDERP-342/344): transfer antar avalon, tandai-penuh toggle,
 * per-avalon capacity edit (obscure, max 30, confirm).
 */

function barClass(filled: number, capacity: number): string {
  if (capacity <= 0 || filled <= 0) return "";
  const ratio = filled / capacity;
  if (ratio >= 1) return "bg-red-700 dark:bg-red-500";
  if (ratio >= 0.8) return "bg-orange-500";
  if (ratio >= 0.5) return "bg-yellow-500";
  return "bg-green-600 dark:bg-green-500";
}

function pct(filled: number, capacity: number): number {
  if (capacity <= 0) return 0;
  return Math.min(100, Math.round((filled / capacity) * 100));
}

export default function RackTab({ warehouse }: { warehouse: Warehouse }) {
  const queryClient = useQueryClient();
  const { hasPermission } = usePermissions();
  const canEditCapacity = hasPermission("inventory.rack.capacity.edit");
  const canRequestCorrection = hasPermission("inventory.rack.correction.request");

  const [search, setSearch] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [capacityInput, setCapacityInput] = useState<number | null>(null);
  const [thresholdInput, setThresholdInput] = useState<number | null>(null);
  const [capacityEdited, setCapacityEdited] = useState(false);
  const [thresholdEdited, setThresholdEdited] = useState(false);

  // IGDERP-344 dialog state.
  const [transferRack, setTransferRack] = useState<RackRow | null>(null);
  const [transferProduct, setTransferProduct] = useState("");
  const [transferQty, setTransferQty] = useState<number | null>(1);
  const [transferDest, setTransferDest] = useState("");
  const [capacityRack, setCapacityRack] = useState<RackRow | null>(null);
  const [capacityValue, setCapacityValue] = useState<number | null>(null);
  // IGDERP-339 dialog state.
  const [correctRack, setCorrectRack] = useState<RackRow | null>(null);
  const [correctProduct, setCorrectProduct] = useState("");
  const [correctKind, setCorrectKind] = useState<"MISCOUNT" | "DAMAGE_FOUND">("MISCOUNT");
  const [correctQty, setCorrectQty] = useState<number | null>(null);
  const [correctReason, setCorrectReason] = useState<string>(CORRECTION_REASONS[0]);
  const [correctNotes, setCorrectNotes] = useState("");
  const [armedDeleteId, setArmedDeleteId] = useState<string | null>(null);

  const racksQuery = useQuery({
    queryKey: ["racks", warehouse.id],
    queryFn: () => warehousesService.listRacks(warehouse.id),
  });

  const capacityQuery = useQuery({
    queryKey: ["rack-default-capacity"],
    queryFn: () => warehousesService.getRackDefaultCapacity(),
  });

  const detailQuery = useQuery({
    queryKey: ["rack", warehouse.id, selectedId],
    queryFn: () => warehousesService.getRack(warehouse.id, selectedId!),
    enabled: !!selectedId,
  });

  const transferItemsQuery = useQuery({
    queryKey: ["rack", warehouse.id, transferRack?.id],
    queryFn: () => warehousesService.getRack(warehouse.id, transferRack!.id),
    enabled: !!transferRack,
  });

  const invalidateRacks = () => {
    queryClient.invalidateQueries({ queryKey: ["racks", warehouse.id] });
    queryClient.invalidateQueries({ queryKey: ["rack", warehouse.id] });
  };

  const saveCapacity = useMutation({
    mutationFn: (payload: { value: number; threshold?: number }) =>
      warehousesService.setRackDefaultCapacity(payload.value, payload.threshold),
    onSuccess: (row) => {
      queryClient.invalidateQueries({ queryKey: ["rack-default-capacity"] });
      setCapacityInput(toNullableNumber(row.defaultCapacity));
      setCapacityEdited(true);
      setThresholdInput(toNullableNumber(row.correctionThreshold ?? 5));
      setThresholdEdited(true);
      toast.success(`Kapasitas default ${row.defaultCapacity} pcs tersimpan`);
    },
    onError: (error: any) => {
      toast.error(error.response?.data?.message || "Gagal menyimpan kapasitas");
    },
  });

  // IGDERP-339 corrections.
  const correctItemsQuery = useQuery({
    queryKey: ["rack", warehouse.id, correctRack?.id],
    queryFn: () => warehousesService.getRack(warehouse.id, correctRack!.id),
    enabled: !!correctRack,
  });
  const correctHistoryQuery = useQuery({
    queryKey: ["rack-corrections", warehouse.id, correctRack?.id],
    queryFn: () => warehousesService.listRackCorrections(warehouse.id, correctRack!.id),
    enabled: !!correctRack,
  });
  const requestCorrection = useMutation({
    mutationFn: (payload: { productId: string; newQuantity: number; kind: string; reason: string; notes?: string }) =>
      warehousesService.requestCorrection(warehouse.id, correctRack!.id, payload),
    onSuccess: (row) => {
      queryClient.invalidateQueries({ queryKey: ["racks", warehouse.id] });
      queryClient.invalidateQueries({ queryKey: ["rack", warehouse.id] });
      queryClient.invalidateQueries({ queryKey: ["rack-corrections", warehouse.id, correctRack?.id] });
      setCorrectRack(null);
      toast.success(
        row.status === "PENDING"
          ? `Koreksi ${row.rackCode} diajukan — menunggu persetujuan`
          : `Koreksi ${row.rackCode} diterapkan (${row.oldQuantity} → ${row.newQuantity})`,
      );
    },
    onError: (error: any) => {
      toast.error(error.response?.data?.message || "Gagal mengajukan koreksi");
    },
  });

  const markFull = useMutation({
    mutationFn: ({ rackId, value }: { rackId: string; value: boolean }) =>
      warehousesService.markRackFull(warehouse.id, rackId, value),
    onSuccess: (row) => {
      invalidateRacks();
      toast.success(row.isMarkedFull ? `${row.code} ditandai penuh` : `${row.code} dibuka kembali`);
    },
    onError: (error: any) => {
      toast.error(error.response?.data?.message || "Gagal mengubah status penuh");
    },
  });

  const transfer = useMutation({
    mutationFn: (payload: { productId: string; quantity: number; destRackId?: string; createNew?: boolean }) =>
      warehousesService.transferAvalon(warehouse.id, transferRack!.id, payload),
    onSuccess: (row) => {
      invalidateRacks();
      setTransferRack(null);
      toast.success(`Dipindahkan ${row.quantity} pcs ke ${row.dest.code}`);
    },
    onError: (error: any) => {
      toast.error(error.response?.data?.message || "Gagal transfer stok");
    },
  });

  const saveAvalonCapacity = useMutation({
    mutationFn: ({ rackId, value }: { rackId: string; value: number }) =>
      warehousesService.setAvalonCapacity(warehouse.id, rackId, value),
    onSuccess: (row) => {
      invalidateRacks();
      setCapacityRack(null);
      toast.success(`Kapasitas ${row.code} menjadi ${row.capacity} pcs`);
    },
    onError: (error: any) => {
      toast.error(error.response?.data?.message || "Gagal menyimpan kapasitas avalon");
    },
  });

  const deleteAvalon = useMutation({
    mutationFn: (rackId: string) => warehousesService.deleteAvalon(warehouse.id, rackId),
    onSuccess: (row) => {
      invalidateRacks();
      setArmedDeleteId(null);
      toast.success(`Avalon ${row.code} dihapus`);
    },
    onError: (error: any) => {
      setArmedDeleteId(null);
      toast.error(error.response?.data?.message || "Gagal menghapus avalon");
    },
  });

  const racks = useMemo(() => {
    const q = search.trim().toLowerCase();
    const all = racksQuery.data || [];
    if (!q) return all;
    return all.filter(
      (r) =>
        r.code.toLowerCase().includes(q) ||
        (r.category || "").toLowerCase().includes(q) ||
        (r.grade || "").toLowerCase().includes(q),
    );
  }, [racksQuery.data, search]);

  const detail: RackDetail | undefined = detailQuery.data;
  const capacityValue_ = capacityEdited
    ? capacityInput
    : capacityQuery.data
      ? toNullableNumber(capacityQuery.data.defaultCapacity)
      : null;
  const thresholdValue_ = thresholdEdited
    ? thresholdInput
    : capacityQuery.data
      ? toNullableNumber(capacityQuery.data.correctionThreshold ?? 5)
      : null;

  const handleSaveCapacity = () => {
    if (
      capacityValue_ === null ||
      !Number.isInteger(capacityValue_) ||
      capacityValue_ < 1 ||
      capacityValue_ > 500
    ) {
      toast.error("Kapasitas harus bilangan 1–500");
      return;
    }
    if (
      thresholdValue_ === null ||
      !Number.isInteger(thresholdValue_) ||
      thresholdValue_ < 0 ||
      thresholdValue_ > 1000
    ) {
      toast.error("Ambang persetujuan harus bilangan 0–1000");
      return;
    }
    saveCapacity.mutate({ value: capacityValue_, threshold: thresholdValue_ });
  };

  const correctItems = correctItemsQuery.data?.items || [];
  const openCorrection = (rack: RackRow) => {
    setCorrectRack(rack);
    setCorrectProduct("");
    setCorrectKind("MISCOUNT");
    setCorrectQty(null);
    setCorrectReason(CORRECTION_REASONS[0]);
    setCorrectNotes("");
  };

  const submitCorrection = () => {
    if (!correctProduct) {
      toast.error("Pilih produk dulu");
      return;
    }
    if (correctQty === null || !Number.isInteger(correctQty) || correctQty < 0) {
      toast.error("Qty hasil harus bilangan ≥ 0");
      return;
    }
    const qty = correctQty;
    if (!correctReason) {
      toast.error("Pilih alasan koreksi");
      return;
    }
    if (correctReason === "Lainnya" && !correctNotes.trim()) {
      toast.error("Catatan wajib diisi untuk alasan Lainnya");
      return;
    }
    const current = correctItems.find((it: { productId: string; quantity: number }) => it.productId === correctProduct);
    const oldQty = Number(current?.quantity ?? 0);
    if (qty === oldQty) {
      toast.error("Tidak ada perubahan");
      return;
    }
    if (correctKind === "DAMAGE_FOUND" && qty > oldQty) {
      toast.error("Rusak ditemukan hanya bisa mengurangi stok");
      return;
    }
    requestCorrection.mutate({
      productId: correctProduct,
      newQuantity: qty,
      kind: correctKind,
      reason: correctReason,
      ...(correctNotes.trim() ? { notes: correctNotes.trim() } : {}),
    });
  };

  const transferItems = transferItemsQuery.data?.items || [];
  const destOptions = useMemo(() => {
    if (!transferRack) return [];
    const qty = transferQty ?? 0;
    return (racksQuery.data || []).filter(
      (r) =>
        r.id !== transferRack.id &&
        (r.category || "") === (transferRack.category || "") &&
        (r.grade || "") === (transferRack.grade || "") &&
        !r.isMarkedFull &&
        r.filled + qty <= r.capacity,
    );
  }, [racksQuery.data, transferRack, transferQty]);

  const openTransfer = (rack: RackRow) => {
    setTransferRack(rack);
    setTransferProduct("");
    setTransferQty(1);
    setTransferDest("");
  };

  const submitTransfer = () => {
    if (!transferProduct) {
      toast.error("Pilih produk dulu");
      return;
    }
    if (transferQty === null || !Number.isInteger(transferQty) || transferQty < 1) {
      toast.error("Qty harus bilangan ≥ 1");
      return;
    }
    if (!transferDest) {
      toast.error("Pilih avalon tujuan");
      return;
    }
    transfer.mutate({
      productId: transferProduct,
      quantity: transferQty,
      ...(transferDest === "__new__" ? { createNew: true } : { destRackId: transferDest }),
    });
  };

  const openCapacity = (rack: RackRow) => {
    setCapacityRack(rack);
    setCapacityValue(toNullableNumber(rack.capacity));
  };

  const submitCapacity = () => {
    if (!capacityRack) return;
    if (
      capacityValue === null ||
      !Number.isInteger(capacityValue) ||
      capacityValue < 1 ||
      capacityValue > 30
    ) {
      toast.error("Kapasitas avalon 1–30 pcs (paten maks 30)");
      return;
    }
    if (capacityValue < capacityRack.filled) {
      toast.error(`Tidak boleh di bawah isi (${capacityRack.filled} pcs)`);
      return;
    }
    saveAvalonCapacity.mutate({ rackId: capacityRack.id, value: capacityValue });
  };

  return (
    <div className="space-y-4">
      {/* Capacity + correction-threshold control */}
      <Card>
        <CardContent className="flex flex-wrap items-end gap-3 p-4">
          <div className="max-w-[240px]">
            <label className="block text-xs font-semibold text-gray-500 dark:text-gray-400 mb-1.5">
              Kapasitas default per avalon (pcs)
            </label>
            <NumberInput
              integer={true}
              min={1}
              max={500}
              value={capacityValue_}
              disabled={capacityQuery.isLoading}
              onValueChange={(v) => {
                setCapacityEdited(true);
                setCapacityInput(v);
              }}
              className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-primary-500 focus:border-transparent bg-white dark:bg-gray-900 text-sm"
            />
          </div>
          <div className="max-w-[240px]">
            <label className="block text-xs font-semibold text-gray-500 dark:text-gray-400 mb-1.5">
              Ambang persetujuan koreksi (pcs)
            </label>
            <NumberInput
              integer={true}
              min={0}
              max={1000}
              value={thresholdValue_}
              disabled={capacityQuery.isLoading}
              onValueChange={(v) => {
                setThresholdEdited(true);
                setThresholdInput(v);
              }}
              className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-primary-500 focus:border-transparent bg-white dark:bg-gray-900 text-sm"
            />
          </div>
          {canEditCapacity && (
            <Button onClick={handleSaveCapacity} disabled={saveCapacity.isPending}>
              {saveCapacity.isPending ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                "Simpan"
              )}
            </Button>
          )}
          <span className="text-xs text-gray-500 dark:text-gray-400">
            Dipakai setiap rak baru dibuat otomatis. Selisih koreksi di atas ambang butuh persetujuan.
          </span>
        </CardContent>
      </Card>

      {/* Search + count */}
      <div className="flex items-center gap-3">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
          <input
            data-caps="off"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari kode, kategori, grade…"
            className="w-full pl-9 pr-3 py-2 border border-gray-200 dark:border-gray-700 rounded-lg focus:ring-2 focus:ring-primary-500 focus:border-transparent bg-white dark:bg-gray-900 text-sm"
          />
        </div>
        <span className="text-sm text-gray-500 dark:text-gray-400 whitespace-nowrap">
          {racks.length} rak
        </span>
      </div>

      {/* List */}
      <Card>
        {racksQuery.isLoading ? (
          <div className="flex items-center justify-center py-16">
            <Loader2 className="w-6 h-6 animate-spin text-primary-600 dark:text-primary-400" />
          </div>
        ) : racksQuery.error ? (
          <div className="p-4 text-sm text-red-600 dark:text-red-400">
            {(racksQuery.error as Error)?.message || "Gagal memuat rak"}
          </div>
        ) : racks.length === 0 ? (
          <div className="p-8 text-center text-sm text-gray-500 dark:text-gray-400">
            {search
              ? "Tidak ada rak yang cocok dengan pencarian."
              : "Belum ada rak di gudang ini. Rak dibuat otomatis saat good receipt disetujui."}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead>
                <tr className="bg-gray-50 dark:bg-gray-950 text-left">
                  <th className="text-xs font-medium text-gray-500 dark:text-gray-400 px-4 py-3">
                    Kode Rak
                  </th>
                  <th className="text-xs font-medium text-gray-500 dark:text-gray-400 px-4 py-3">
                    Kategori
                  </th>
                  <th className="text-xs font-medium text-gray-500 dark:text-gray-400 px-4 py-3">
                    Grade
                  </th>
                  <th className="text-xs font-medium text-gray-500 dark:text-gray-400 px-4 py-3">
                    Isi / Kapasitas
                  </th>
                  <th className="w-8" />
                </tr>
              </thead>
              <tbody>
                {racks.map((r) => (
                  <tr
                    key={r.id}
                    onClick={() => setSelectedId(r.id)}
                    className="border-t border-gray-100 dark:border-gray-800 cursor-pointer hover:bg-gray-50 dark:hover:bg-gray-900"
                  >
                    <td className="px-4 py-3 font-mono text-sm font-semibold">
                      {r.code}
                      {r.isMarkedFull && (
                        <span className="ml-2 inline-block text-[10px] font-sans font-semibold px-1.5 py-0.5 rounded bg-orange-100 text-orange-700 dark:bg-orange-900 dark:text-orange-200 align-middle">
                          PENUH
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-sm">{r.category || "-"}</td>
                    <td className="px-4 py-3 text-sm">{r.grade || "-"}</td>
                    <td className="px-4 py-3">
                      <div className="text-sm">
                        {r.filled} / {r.capacity}
                      </div>
                      <div className="h-1.5 rounded bg-gray-100 dark:bg-gray-800 mt-1.5 overflow-hidden min-w-[120px]">
                        <div
                          className={`h-full rounded ${barClass(r.filled, r.capacity)}`}
                          style={{ width: `${pct(r.filled, r.capacity)}%` }}
                        />
                      </div>
                    </td>
                    <td className="px-2 py-3 text-right whitespace-nowrap">
                      <button
                        title="Transfer stok antar avalon"
                        onClick={(e) => {
                          e.stopPropagation();
                          openTransfer(r);
                        }}
                        className="p-1.5 rounded-lg text-gray-400 hover:text-primary-600 hover:bg-primary-50 dark:hover:bg-gray-800"
                      >
                        <ArrowRightLeft className="w-4 h-4" />
                      </button>
                      <button
                        title={r.isMarkedFull ? "Buka kembali (lepas tanda penuh)" : "Tandai penuh"}
                        onClick={(e) => {
                          e.stopPropagation();
                          markFull.mutate({ rackId: r.id, value: !r.isMarkedFull });
                        }}
                        disabled={markFull.isPending}
                        className={`p-1.5 rounded-lg hover:bg-primary-50 dark:hover:bg-gray-800 ${
                          r.isMarkedFull
                            ? "text-orange-600 dark:text-orange-400"
                            : "text-gray-400 hover:text-primary-600"
                        }`}
                      >
                        {r.isMarkedFull ? <Flag className="w-4 h-4" /> : <FlagOff className="w-4 h-4" />}
                      </button>
                      {canRequestCorrection && (
                        <button
                          title="Koreksi stok avalon"
                          onClick={(e) => {
                            e.stopPropagation();
                            openCorrection(r);
                          }}
                          className="p-1.5 rounded-lg text-gray-400 hover:text-primary-600 hover:bg-primary-50 dark:hover:bg-gray-800"
                        >
                          <ClipboardList className="w-4 h-4" />
                        </button>
                      )}
                      {canEditCapacity && (
                        <button
                          title="Ubah kapasitas avalon (maks 30)"
                          onClick={(e) => {
                            e.stopPropagation();
                            openCapacity(r);
                          }}
                          className="p-1.5 rounded-lg text-gray-300 hover:text-gray-600 hover:bg-gray-100 dark:text-gray-600 dark:hover:text-gray-300 dark:hover:bg-gray-800"
                        >
                          <Settings2 className="w-4 h-4" />
                        </button>
                      )}
                      {canEditCapacity && r.filled === 0 && (
                        <button
                          title={armedDeleteId === r.id ? "Klik lagi untuk hapus avalon kosong ini" : "Hapus avalon kosong"}
                          onClick={(e) => {
                            e.stopPropagation();
                            if (armedDeleteId === r.id) {
                              deleteAvalon.mutate(r.id);
                            } else {
                              setArmedDeleteId(r.id);
                              setTimeout(() => setArmedDeleteId((cur) => (cur === r.id ? null : cur)), 3000);
                            }
                          }}
                          className={`p-1.5 rounded-lg ${
                            armedDeleteId === r.id
                              ? "text-red-600 bg-red-50 dark:bg-red-950"
                              : "text-gray-300 hover:text-red-600 hover:bg-red-50 dark:text-gray-600 dark:hover:bg-gray-800"
                          }`}
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                      <ChevronRight className="w-4 h-4 inline text-gray-300 dark:text-gray-600" />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {/* Transfer dialog */}
      <Dialog
        open={!!transferRack}
        onOpenChange={(open) => {
          if (!open) setTransferRack(null);
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Transfer stok — {transferRack?.code}</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <div>
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                Produk
              </label>
              <FormSelect
                value={transferProduct}
                onChange={(e) => setTransferProduct(e.target.value)}
              >
                <option value="">— Pilih produk —</option>
                {transferItems.map((it: { productId: string; productName: string; quantity: number }) => (
                  <option key={it.productId} value={it.productId}>
                    {it.productName} ({it.quantity} pcs)
                  </option>
                ))}
              </FormSelect>
              {transferItemsQuery.isLoading && (
                <p className="text-xs text-gray-400 mt-1">Memuat isi avalon…</p>
              )}
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                Qty
              </label>
              <NumberInput
                integer={true}
                min={1}
                value={transferQty}
                onValueChange={setTransferQty}
                className="w-full px-3 py-2 border border-gray-200 dark:border-gray-700 rounded-lg bg-white dark:bg-gray-900 text-sm"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                Avalon tujuan (kategori+grade sama)
              </label>
              <FormSelect
                value={transferDest}
                onChange={(e) => setTransferDest(e.target.value)}
              >
                <option value="">— Pilih avalon —</option>
                {destOptions.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.code} ({d.filled}/{d.capacity})
                  </option>
                ))}
                <option value="__new__">＋ Buat avalon baru</option>
              </FormSelect>
            </div>
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => setTransferRack(null)}>
                Batal
              </Button>
              <Button onClick={submitTransfer} disabled={transfer.isPending}>
                {transfer.isPending ? <Loader2 className="w-4 h-4 animate-spin" /> : "Pindahkan"}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Capacity dialog (obscure + confirm, paten maks 30) */}
      <Dialog
        open={!!capacityRack}
        onOpenChange={(open) => {
          if (!open) setCapacityRack(null);
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Ubah kapasitas — {capacityRack?.code}</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <p className="text-xs text-gray-500 dark:text-gray-400">
              Paten maks 30 pcs (boleh kurang, tidak boleh lebih) dan tidak boleh
              di bawah isi saat ini ({capacityRack?.filled} pcs).
            </p>
            <NumberInput
              integer={true}
              min={1}
              max={30}
              value={capacityValue}
              onValueChange={setCapacityValue}
              className="w-full px-3 py-2 border border-gray-200 dark:border-gray-700 rounded-lg bg-white dark:bg-gray-900 text-sm"
            />
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => setCapacityRack(null)}>
                Batal
              </Button>
              <Button onClick={submitCapacity} disabled={saveAvalonCapacity.isPending}>
                {saveAvalonCapacity.isPending ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  "Simpan kapasitas"
                )}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Correction dialog (IGDERP-339) */}
      <Dialog
        open={!!correctRack}
        onOpenChange={(open) => {
          if (!open) setCorrectRack(null);
        }}
      >
        <DialogContent className="sm:max-w-lg max-h-[min(720px,90vh)] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Koreksi stok — {correctRack?.code}</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <p className="text-xs text-gray-500 dark:text-gray-400">
              Selisih di atas {thresholdValue_ ?? 5} pcs butuh persetujuan. Rusak
              ditemukan memindahkan barang ke central-bad.
            </p>
            <div>
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                Produk
              </label>
              <FormSelect
                value={correctProduct}
                onChange={(e) => setCorrectProduct(e.target.value)}
              >
                <option value="">— Pilih produk —</option>
                {correctItems.map((it: { productId: string; productName: string; quantity: number }) => (
                  <option key={it.productId} value={it.productId}>
                    {it.productName} ({it.quantity} pcs)
                  </option>
                ))}
              </FormSelect>
              {correctItemsQuery.isLoading && (
                <p className="text-xs text-gray-400 mt-1">Memuat isi avalon…</p>
              )}
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                  Jenis
                </label>
                <FormSelect
                  value={correctKind}
                  onChange={(e) => setCorrectKind(e.target.value as "MISCOUNT" | "DAMAGE_FOUND")}
                >
                  <option value="MISCOUNT">Salah hitung (betulkan)</option>
                  <option value="DAMAGE_FOUND">Rusak ditemukan (ke bad stock)</option>
                </FormSelect>
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                  Qty hasil (pcs)
                </label>
                <NumberInput
                  integer={true}
                  min={0}
                  value={correctQty}
                  onValueChange={setCorrectQty}
                  className="w-full px-3 py-2 border border-gray-200 dark:border-gray-700 rounded-lg bg-white dark:bg-gray-900 text-sm"
                />
              </div>
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                Alasan <span className="text-red-500">*</span>
              </label>
              <FormSelect
                value={correctReason}
                onChange={(e) => setCorrectReason(e.target.value)}
              >
                {CORRECTION_REASONS.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </FormSelect>
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                Catatan {correctReason === "Lainnya" && <span className="text-red-500">*</span>}
              </label>
              <Textarea
                value={correctNotes}
                onChange={(e) => setCorrectNotes(e.target.value)}
                rows={2}
                className="w-full px-3 py-2 border border-gray-200 dark:border-gray-700 rounded-lg bg-white dark:bg-gray-900 text-sm"
              />
            </div>
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => setCorrectRack(null)}>
                Batal
              </Button>
              <Button onClick={submitCorrection} disabled={requestCorrection.isPending}>
                {requestCorrection.isPending ? <Loader2 className="w-4 h-4 animate-spin" /> : "Ajukan koreksi"}
              </Button>
            </div>
            <div>
              <p className="text-xs font-semibold text-gray-500 dark:text-gray-400 mb-1.5">
                Riwayat koreksi avalon ini
              </p>
              {correctHistoryQuery.isLoading ? (
                <p className="text-xs text-gray-400">Memuat riwayat…</p>
              ) : (correctHistoryQuery.data || []).length === 0 ? (
                <p className="text-xs text-gray-400">Belum ada koreksi.</p>
              ) : (
                <div className="space-y-1.5 max-h-[180px] overflow-y-auto">
                  {(correctHistoryQuery.data || []).map((c: StockCorrection) => (
                    <div
                      key={c.id}
                      className="flex items-center justify-between gap-2 text-xs border border-gray-100 dark:border-gray-800 rounded-lg px-2.5 py-1.5"
                    >
                      <span>
                        {c.productName || c.productId} · {c.oldQuantity} → {c.newQuantity} · {c.reason}
                      </span>
                      <span
                        className={
                          c.status === "APPROVED"
                            ? "text-green-700 dark:text-green-300 font-semibold"
                            : c.status === "REJECTED"
                              ? "text-red-600 dark:text-red-400 font-semibold"
                              : "text-amber-600 dark:text-amber-400 font-semibold"
                        }
                      >
                        {c.status === "APPROVED" ? "Disetujui" : c.status === "REJECTED" ? "Ditolak" : "Menunggu"}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Contents modal */}
      {selectedId && (
        <div
          className="fixed inset-0 z-50 flex items-start justify-center px-4 py-16 bg-slate-900/50"
          onClick={(e) => {
            if (e.target === e.currentTarget) setSelectedId(null);
          }}
        >
          <div className="w-full max-w-[640px] bg-white dark:bg-gray-900 rounded-xl shadow-xl border border-gray-100 dark:border-gray-800 overflow-hidden">
            <div className="flex items-start justify-between gap-3 px-5 py-4 border-b border-gray-100 dark:border-gray-800">
              <div>
                <h3 className="font-mono font-semibold">
                  {detail?.code || racks.find((r) => r.id === selectedId)?.code || "…"}
                </h3>
                <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
                  {detail
                    ? `${detail.category || "-"} · Grade ${detail.grade || "-"} · ${
                        detail.filled
                      } / ${detail.capacity} pcs`
                    : "Memuat…"}
                </p>
              </div>
              <button
                onClick={() => setSelectedId(null)}
                className="w-8 h-8 rounded-lg border border-gray-200 dark:border-gray-700 text-gray-500 hover:text-gray-700 dark:hover:text-gray-300 text-sm shrink-0"
                aria-label="Tutup"
              >
                <X className="w-4 h-4 mx-auto" />
              </button>
            </div>
            {detailQuery.isLoading ? (
              <div className="flex items-center justify-center py-12">
                <Loader2 className="w-6 h-6 animate-spin text-primary-600 dark:text-primary-400" />
              </div>
            ) : !detail || detail.items.length === 0 ? (
              <p className="px-5 py-8 text-sm text-gray-500 dark:text-gray-400">
                Belum ada barang di rak ini.
              </p>
            ) : (
              <table className="w-full">
                <thead>
                  <tr className="bg-gray-50 dark:bg-gray-950 text-left">
                    <th className="text-xs font-medium text-gray-500 dark:text-gray-400 px-5 py-3">
                      Produk
                    </th>
                    <th className="text-xs font-medium text-gray-500 dark:text-gray-400 px-4 py-3">
                      Qty
                    </th>
                    <th className="text-xs font-medium text-gray-500 dark:text-gray-400 px-4 py-3">
                      Terakhir diisi
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {detail.items.map((it) => (
                    <tr
                      key={it.productId}
                      className="border-t border-gray-100 dark:border-gray-800"
                    >
                      <td className="px-5 py-3 text-sm">{it.productName}</td>
                      <td className="px-4 py-3 text-sm">{it.quantity}</td>
                      <td className="px-4 py-3 text-sm whitespace-nowrap">
                        {new Date(it.lastFilled).toLocaleString("id-ID", {
                          day: "numeric",
                          month: "short",
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
