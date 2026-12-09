import { useMemo, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft,
  ArrowRightLeft,
  Boxes,
  ClipboardList,
  Flag,
  FlagOff,
  Loader2,
  Settings2,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import {
  warehousesService,
  CORRECTION_REASONS,
  type PhysicalAvalonDetail,
  type RackRow,
  type StockCorrection,
} from "../../services/warehouses.service";
import { usePermissions } from "../../hooks/usePermissions";
import {
  BreadcrumbHeader,
  FilterToolbar,
  DataTable,
  type Column,
} from "@/components/shared";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";

/**
 * Avalon list page (IGDERP-345 rev): opened from a Rak row (/racks/:warehouseId/:id).
 * Same datatable structure as the Rak list; hovering an avalon code shows a
 * tooltip with its contents (name + qty only).
 * IGDERP-353: full avalon actions ported from the old Warehouse > Rak Penyimpanan
 * tab — Transfer, Tandai-penuh toggle, Koreksi, Ubah kapasitas (maks 30).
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

function AvalonCodeCell({ avalon }: { avalon: PhysicalAvalonDetail }) {
  const label = (
    <span className="text-sm font-mono font-medium tabular-nums text-foreground">
      {avalon.code}
      {avalon.isMarkedFull && (
        <span className="ml-2 inline-block text-[10px] font-sans font-semibold px-1.5 py-0.5 rounded bg-orange-100 text-orange-700 dark:bg-orange-900 dark:text-orange-200 align-middle">
          PENUH
        </span>
      )}
    </span>
  );
  if (avalon.items.length === 0) return label;
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span className="inline-block cursor-default px-1 -mx-1 py-0.5">{label}</span>
      </TooltipTrigger>
      <TooltipContent side="right" className="p-0 max-w-[280px]">
        <div className="px-3 py-2 border-b border-gray-100 dark:border-gray-800 text-xs font-semibold">
          {avalon.code} — isi ({avalon.filled}/{avalon.capacity} pcs)
        </div>
        <ul className="max-h-[240px] overflow-auto py-1">
          {avalon.items.map((it) => (
            <li key={it.productId} className="flex justify-between gap-4 px-3 py-1 text-xs">
              <span className="truncate">{it.productName}</span>
              <span className="font-mono font-semibold shrink-0">{it.quantity}</span>
            </li>
          ))}
        </ul>
      </TooltipContent>
    </Tooltip>
  );
}

export default function RakAvalonPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { warehouseId = "", id = "" } = useParams();
  const { hasPermission } = usePermissions();
  const canEditCapacity = hasPermission("inventory.rack.capacity.edit");
  const canRequestCorrection = hasPermission("inventory.rack.correction.request");

  const [search, setSearch] = useState("");
  const [armedDeleteId, setArmedDeleteId] = useState<string | null>(null);

  // IGDERP-353 dialog state (ported from RackTab).
  const [transferAvalon, setTransferAvalon] = useState<PhysicalAvalonDetail | null>(null);
  const [transferProduct, setTransferProduct] = useState("");
  const [transferQty, setTransferQty] = useState("1");
  const [transferDest, setTransferDest] = useState("");
  const [capacityAvalon, setCapacityAvalon] = useState<PhysicalAvalonDetail | null>(null);
  const [capacityValue, setCapacityValue] = useState("");
  const [correctAvalon, setCorrectAvalon] = useState<PhysicalAvalonDetail | null>(null);
  const [correctProduct, setCorrectProduct] = useState("");
  const [correctKind, setCorrectKind] = useState<"MISCOUNT" | "DAMAGE_FOUND">("MISCOUNT");
  const [correctQty, setCorrectQty] = useState("");
  const [correctReason, setCorrectReason] = useState<string>(CORRECTION_REASONS[0]);
  const [correctNotes, setCorrectNotes] = useState("");

  const detailQuery = useQuery({
    queryKey: ["physical-rack", warehouseId, id],
    queryFn: () => warehousesService.getPhysicalRack(warehouseId, id),
    enabled: !!warehouseId && !!id,
  });
  const detail = detailQuery.data;

  // All avalons warehouse-wide for lintas-rak transfer targets (same source as old tab).
  const allRacksQuery = useQuery({
    queryKey: ["racks", warehouseId],
    queryFn: () => warehousesService.listRacks(warehouseId),
    enabled: !!warehouseId,
  });

  const capacityQuery = useQuery({
    queryKey: ["rack-default-capacity"],
    queryFn: () => warehousesService.getRackDefaultCapacity(),
  });
  const thresholdValue_ = capacityQuery.data ? String(capacityQuery.data.correctionThreshold ?? 5) : "";

  const avalons = useMemo(() => {
    const q = search.toLowerCase();
    const list = detail?.avalons || [];
    if (!q) return list;
    return list.filter((a) =>
      `${a.code} ${a.category || ""} ${a.grade || ""}`.toLowerCase().includes(q),
    );
  }, [detail, search]);

  const invalidateAll = () => {
    queryClient.invalidateQueries({ queryKey: ["physical-rack", warehouseId] });
    queryClient.invalidateQueries({ queryKey: ["physical-racks", warehouseId] });
    queryClient.invalidateQueries({ queryKey: ["racks", warehouseId] });
    queryClient.invalidateQueries({ queryKey: ["rack", warehouseId] });
  };

  const deleteAvalon = useMutation({
    mutationFn: (rackId: string) => warehousesService.deleteAvalon(warehouseId, rackId),
    onSuccess: (row) => {
      invalidateAll();
      setArmedDeleteId(null);
      toast.success(`Avalon ${row.code} dihapus`);
    },
    onError: (error: any) => {
      setArmedDeleteId(null);
      toast.error(error.response?.data?.message || "Gagal menghapus avalon");
    },
  });

  const markFull = useMutation({
    mutationFn: ({ rackId, value }: { rackId: string; value: boolean }) =>
      warehousesService.markRackFull(warehouseId, rackId, value),
    onSuccess: (row) => {
      invalidateAll();
      toast.success(row.isMarkedFull ? `${row.code} ditandai penuh` : `${row.code} dibuka kembali`);
    },
    onError: (error: any) => {
      toast.error(error.response?.data?.message || "Gagal mengubah status penuh");
    },
  });

  const transfer = useMutation({
    mutationFn: (payload: { productId: string; quantity: number; destRackId?: string; createNew?: boolean }) =>
      warehousesService.transferAvalon(warehouseId, transferAvalon!.id, payload),
    onSuccess: (row) => {
      invalidateAll();
      setTransferAvalon(null);
      toast.success(`Dipindahkan ${row.quantity} pcs ke ${row.dest.code}`);
    },
    onError: (error: any) => {
      toast.error(error.response?.data?.message || "Gagal transfer stok");
    },
  });

  const saveAvalonCapacity = useMutation({
    mutationFn: ({ rackId, value }: { rackId: string; value: number }) =>
      warehousesService.setAvalonCapacity(warehouseId, rackId, value),
    onSuccess: (row) => {
      invalidateAll();
      setCapacityAvalon(null);
      toast.success(`Kapasitas ${row.code} menjadi ${row.capacity} pcs`);
    },
    onError: (error: any) => {
      toast.error(error.response?.data?.message || "Gagal menyimpan kapasitas avalon");
    },
  });

  const correctHistoryQuery = useQuery({
    queryKey: ["rack-corrections", warehouseId, correctAvalon?.id],
    queryFn: () => warehousesService.listRackCorrections(warehouseId, correctAvalon!.id),
    enabled: !!correctAvalon,
  });
  const requestCorrection = useMutation({
    mutationFn: (payload: { productId: string; newQuantity: number; kind: string; reason: string; notes?: string }) =>
      warehousesService.requestCorrection(warehouseId, correctAvalon!.id, payload),
    onSuccess: (row) => {
      invalidateAll();
      queryClient.invalidateQueries({ queryKey: ["rack-corrections", warehouseId, correctAvalon?.id] });
      setCorrectAvalon(null);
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

  const transferItems = transferAvalon?.items || [];
  const destOptions = useMemo(() => {
    if (!transferAvalon) return [] as RackRow[];
    const qty = Number(transferQty) || 0;
    return (allRacksQuery.data || []).filter(
      (r) =>
        r.id !== transferAvalon.id &&
        (r.category || "") === (transferAvalon.category || "") &&
        (r.grade || "") === (transferAvalon.grade || "") &&
        !r.isMarkedFull &&
        r.filled + qty <= r.capacity,
    );
  }, [allRacksQuery.data, transferAvalon, transferQty]);

  const openTransfer = (a: PhysicalAvalonDetail) => {
    setTransferAvalon(a);
    setTransferProduct("");
    setTransferQty("1");
    setTransferDest("");
  };

  const submitTransfer = () => {
    const qty = Math.floor(Number(transferQty));
    if (!transferProduct) {
      toast.error("Pilih produk dulu");
      return;
    }
    if (!Number.isInteger(qty) || qty < 1) {
      toast.error("Qty harus bilangan ≥ 1");
      return;
    }
    if (!transferDest) {
      toast.error("Pilih avalon tujuan");
      return;
    }
    transfer.mutate({
      productId: transferProduct,
      quantity: qty,
      ...(transferDest === "__new__" ? { createNew: true } : { destRackId: transferDest }),
    });
  };

  const openCapacity = (a: PhysicalAvalonDetail) => {
    setCapacityAvalon(a);
    setCapacityValue(String(a.capacity));
  };

  const submitCapacity = () => {
    if (!capacityAvalon) return;
    const value = Math.floor(Number(capacityValue));
    if (!Number.isInteger(value) || value < 1 || value > 30) {
      toast.error("Kapasitas avalon 1–30 pcs (paten maks 30)");
      return;
    }
    if (value < capacityAvalon.filled) {
      toast.error(`Tidak boleh di bawah isi (${capacityAvalon.filled} pcs)`);
      return;
    }
    saveAvalonCapacity.mutate({ rackId: capacityAvalon.id, value });
  };

  const correctItems = correctAvalon?.items || [];
  const openCorrection = (a: PhysicalAvalonDetail) => {
    setCorrectAvalon(a);
    setCorrectProduct("");
    setCorrectKind("MISCOUNT");
    setCorrectQty("");
    setCorrectReason(CORRECTION_REASONS[0]);
    setCorrectNotes("");
  };

  const submitCorrection = () => {
    if (!correctProduct) {
      toast.error("Pilih produk dulu");
      return;
    }
    const qty = Number(correctQty);
    if (!Number.isFinite(qty) || qty < 0) {
      toast.error("Qty hasil harus bilangan ≥ 0");
      return;
    }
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

  const columns: Column<PhysicalAvalonDetail>[] = useMemo(
    () => [
      {
        key: "code",
        header: "Kode Avalon",
        stickyLeft: true,
        cell: (a) => <AvalonCodeCell avalon={a} />,
      },
      {
        key: "category",
        header: "Kategori",
        cell: (a) => <div className="text-sm">{a.category || "-"}</div>,
      },
      {
        key: "grade",
        header: "Grade",
        cell: (a) => <div className="text-sm">{a.grade || "-"}</div>,
      },
      {
        key: "capacity",
        header: "Isi / Kapasitas",
        cell: (a) => (
          <div>
            <div className="text-sm">
              {a.filled} / {a.capacity}
            </div>
            <div className="h-1.5 rounded bg-gray-100 dark:bg-gray-800 mt-1.5 overflow-hidden min-w-[120px]">
              <div
                className={`h-full rounded ${barClass(a.filled, a.capacity)}`}
                style={{ width: `${pct(a.filled, a.capacity)}%` }}
              />
            </div>
          </div>
        ),
      },
    ],
    [],
  );

  return (
    <TooltipProvider delayDuration={200}>
      <div className="w-full space-y-3">
        <button
          type="button"
          onClick={() => navigate("/racks")}
          className="flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="w-4 h-4" />
          Kembali ke daftar Rak
        </button>
        <BreadcrumbHeader
          title={<span className="font-mono">{detail?.code || "..."}</span>}
          subtitle={
            detail
              ? `${detail.slotUsed}/${detail.slotCapacity} avalon · arahkan kursor ke kode avalon untuk melihat isi.`
              : "Memuat detail rak..."
          }
          trail={[
            { label: "Master Data" },
            { label: "Rak", href: "/racks" },
            { label: detail?.code || "..." },
          ]}
        />

        <FilterToolbar
          searchValue={search}
          onSearchChange={setSearch}
          searchPlaceholder="Cari kode, kategori, grade..."
          fields={[]}
          values={{}}
          onFieldChange={() => undefined}
          onReset={() => setSearch("")}
        />

        <DataTable
          actionsPosition="left"
          scrollHeightClass="max-h-[68vh]"
          columns={columns}
          data={avalons}
          keyExtractor={(a) => a.id}
          isLoading={detailQuery.isLoading}
          emptyMessage="Tidak ada avalon ditemukan"
          emptyIcon={<Boxes className="w-16 h-16" />}
          actions={(a) => (
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                title="Transfer stok antar avalon"
                onClick={() => openTransfer(a)}
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
              >
                <ArrowRightLeft className="h-4 w-4" />
              </button>
              <button
                type="button"
                title={a.isMarkedFull ? "Buka kembali (lepas tanda penuh)" : "Tandai penuh"}
                onClick={() => markFull.mutate({ rackId: a.id, value: !a.isMarkedFull })}
                disabled={markFull.isPending}
                className={`inline-flex h-8 w-8 items-center justify-center rounded-lg transition-colors hover:bg-muted ${
                  a.isMarkedFull ? "text-orange-600 dark:text-orange-400" : "text-muted-foreground hover:text-foreground"
                }`}
              >
                {a.isMarkedFull ? <Flag className="h-4 w-4" /> : <FlagOff className="h-4 w-4" />}
              </button>
              {canRequestCorrection && (
                <button
                  type="button"
                  title="Koreksi stok avalon"
                  onClick={() => openCorrection(a)}
                  className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                >
                  <ClipboardList className="h-4 w-4" />
                </button>
              )}
              {canEditCapacity && (
                <button
                  type="button"
                  title="Ubah kapasitas avalon (maks 30)"
                  onClick={() => openCapacity(a)}
                  className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                >
                  <Settings2 className="h-4 w-4" />
                </button>
              )}
              {canEditCapacity && a.filled === 0 && (
                <button
                  type="button"
                  title={
                    armedDeleteId === a.id
                      ? "Klik lagi untuk hapus avalon kosong ini"
                      : "Hapus avalon kosong"
                  }
                  onClick={() => {
                    if (armedDeleteId === a.id) {
                      deleteAvalon.mutate(a.id);
                    } else {
                      setArmedDeleteId(a.id);
                      setTimeout(
                        () => setArmedDeleteId((cur) => (cur === a.id ? null : cur)),
                        3000,
                      );
                    }
                  }}
                  className={`inline-flex h-8 w-8 items-center justify-center rounded-lg border transition-colors ${
                    armedDeleteId === a.id
                      ? "text-red-600 border-red-200 bg-red-50 dark:bg-red-950"
                      : "text-muted-foreground hover:bg-red-50 dark:hover:bg-red-950 hover:text-red-600 dark:hover:text-red-400"
                  }`}
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              )}
            </div>
          )}
        />

        {!detailQuery.isLoading && avalons.length > 0 && (
          <div className="border bg-muted px-4 py-3 rounded-xl">
            <div className="text-sm text-muted-foreground">
              Menampilkan <span className="font-medium tabular-nums text-foreground">{avalons.length}</span>{" "}
              dari <span className="font-medium tabular-nums text-foreground">{avalons.length}</span> avalon
            </div>
          </div>
        )}
      </div>

      {/* Transfer dialog */}
      <Dialog
        open={!!transferAvalon}
        onOpenChange={(open) => {
          if (!open) setTransferAvalon(null);
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Transfer stok — {transferAvalon?.code}</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <div>
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                Produk
              </label>
              <select
                value={transferProduct}
                onChange={(e) => setTransferProduct(e.target.value)}
                className="w-full px-3 py-2 border border-gray-200 dark:border-gray-700 rounded-lg bg-white dark:bg-gray-900 text-sm"
              >
                <option value="">— Pilih produk —</option>
                {transferItems.map((it: { productId: string; productName: string; quantity: number }) => (
                  <option key={it.productId} value={it.productId}>
                    {it.productName} ({it.quantity} pcs)
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                Qty
              </label>
              <input
                type="number"
                min={1}
                value={transferQty}
                onChange={(e) => setTransferQty(e.target.value)}
                className="w-full px-3 py-2 border border-gray-200 dark:border-gray-700 rounded-lg bg-white dark:bg-gray-900 text-sm"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                Avalon tujuan (kategori+grade sama)
              </label>
              <select
                value={transferDest}
                onChange={(e) => setTransferDest(e.target.value)}
                className="w-full px-3 py-2 border border-gray-200 dark:border-gray-700 rounded-lg bg-white dark:bg-gray-900 text-sm"
              >
                <option value="">— Pilih avalon —</option>
                {destOptions.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.code} ({d.filled}/{d.capacity})
                  </option>
                ))}
                <option value="__new__">＋ Buat avalon baru</option>
              </select>
            </div>
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => setTransferAvalon(null)}>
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
        open={!!capacityAvalon}
        onOpenChange={(open) => {
          if (!open) setCapacityAvalon(null);
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Ubah kapasitas — {capacityAvalon?.code}</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <p className="text-xs text-gray-500 dark:text-gray-400">
              Paten maks 30 pcs (boleh kurang, tidak boleh lebih) dan tidak boleh
              di bawah isi saat ini ({capacityAvalon?.filled} pcs).
            </p>
            <input
              type="number"
              min={1}
              max={30}
              value={capacityValue}
              onChange={(e) => setCapacityValue(e.target.value)}
              className="w-full px-3 py-2 border border-gray-200 dark:border-gray-700 rounded-lg bg-white dark:bg-gray-900 text-sm"
            />
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => setCapacityAvalon(null)}>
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

      {/* Correction dialog */}
      <Dialog
        open={!!correctAvalon}
        onOpenChange={(open) => {
          if (!open) setCorrectAvalon(null);
        }}
      >
        <DialogContent className="sm:max-w-lg max-h-[min(720px,90vh)] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Koreksi stok — {correctAvalon?.code}</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <p className="text-xs text-gray-500 dark:text-gray-400">
              Selisih di atas {thresholdValue_ || 5} pcs butuh persetujuan. Rusak
              ditemukan memindahkan barang ke central-bad.
            </p>
            <div>
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                Produk
              </label>
              <select
                value={correctProduct}
                onChange={(e) => setCorrectProduct(e.target.value)}
                className="w-full px-3 py-2 border border-gray-200 dark:border-gray-700 rounded-lg bg-white dark:bg-gray-900 text-sm"
              >
                <option value="">— Pilih produk —</option>
                {correctItems.map((it: { productId: string; productName: string; quantity: number }) => (
                  <option key={it.productId} value={it.productId}>
                    {it.productName} ({it.quantity} pcs)
                  </option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                  Jenis
                </label>
                <select
                  value={correctKind}
                  onChange={(e) => setCorrectKind(e.target.value as "MISCOUNT" | "DAMAGE_FOUND")}
                  className="w-full px-3 py-2 border border-gray-200 dark:border-gray-700 rounded-lg bg-white dark:bg-gray-900 text-sm"
                >
                  <option value="MISCOUNT">Salah hitung (betulkan)</option>
                  <option value="DAMAGE_FOUND">Rusak ditemukan (ke bad stock)</option>
                </select>
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                  Qty hasil (pcs)
                </label>
                <input
                  type="number"
                  min={0}
                  value={correctQty}
                  onChange={(e) => setCorrectQty(e.target.value)}
                  className="w-full px-3 py-2 border border-gray-200 dark:border-gray-700 rounded-lg bg-white dark:bg-gray-900 text-sm"
                />
              </div>
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                Alasan <span className="text-red-500">*</span>
              </label>
              <select
                value={correctReason}
                onChange={(e) => setCorrectReason(e.target.value)}
                className="w-full px-3 py-2 border border-gray-200 dark:border-gray-700 rounded-lg bg-white dark:bg-gray-900 text-sm"
              >
                {CORRECTION_REASONS.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                Catatan {correctReason === "Lainnya" && <span className="text-red-500">*</span>}
              </label>
              <textarea
                value={correctNotes}
                onChange={(e) => setCorrectNotes(e.target.value)}
                rows={2}
                className="w-full px-3 py-2 border border-gray-200 dark:border-gray-700 rounded-lg bg-white dark:bg-gray-900 text-sm"
              />
            </div>
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => setCorrectAvalon(null)}>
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
    </TooltipProvider>
  );
}
