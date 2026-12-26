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
  RowsPerPageSelect,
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
import { FormSelect } from '@/components/ui/form-select';
import { Textarea } from '@/components/ui/textarea';
import { NumberInput } from '@/components/ui/number-input';
import { toNullableNumber } from '@/utils/numberInput';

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
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState<10 | 20 | 50 | 100>(20);
  const [armedDeleteId, setArmedDeleteId] = useState<string | null>(null);

  // IGDERP-353 dialog state (ported from RackTab).
  const [transferAvalon, setTransferAvalon] = useState<PhysicalAvalonDetail | null>(null);
  const [transferProduct, setTransferProduct] = useState("");
  const [transferQty, setTransferQty] = useState<number | null>(1);
  const [transferDest, setTransferDest] = useState("");
  const [capacityAvalon, setCapacityAvalon] = useState<PhysicalAvalonDetail | null>(null);
  const [capacityValue, setCapacityValue] = useState<number | null>(null);
  const [correctAvalon, setCorrectAvalon] = useState<PhysicalAvalonDetail | null>(null);
  const [correctProduct, setCorrectProduct] = useState("");
  const [correctKind, setCorrectKind] = useState<"MISCOUNT" | "DAMAGE_FOUND">("MISCOUNT");
  const [correctQty, setCorrectQty] = useState<number | null>(null);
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

  const totalPages = Math.max(1, Math.ceil(avalons.length / limit));
  const currentPage = Math.min(page, totalPages);
  const paginatedAvalons = avalons.slice((currentPage - 1) * limit, currentPage * limit);

  const getPageNumbers = (current: number, pages: number): (number | "...")[] => {
    if (pages <= 5) return Array.from({ length: pages }, (_, i) => i + 1);
    const set = new Set<number>([1, current - 1, current, current + 1, pages]);
    const sorted = [...set].filter((p) => p >= 1 && p <= pages).sort((a, b) => a - b);
    const result: (number | "...")[] = [];
    let prev = 0;
    for (const p of sorted) {
      if (p - prev > 1) result.push("...");
      result.push(p);
      prev = p;
    }
    return result;
  };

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
    const qty = transferQty ?? 0;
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

  const openCapacity = (a: PhysicalAvalonDetail) => {
    setCapacityAvalon(a);
    setCapacityValue(toNullableNumber(a.capacity));
  };

  const submitCapacity = () => {
    if (!capacityAvalon) return;
    if (
      capacityValue === null ||
      !Number.isInteger(capacityValue) ||
      capacityValue < 1 ||
      capacityValue > 30
    ) {
      toast.error("Kapasitas avalon 1–30 pcs (paten maks 30)");
      return;
    }
    if (capacityValue < capacityAvalon.filled) {
      toast.error(`Tidak boleh di bawah isi (${capacityAvalon.filled} pcs)`);
      return;
    }
    saveAvalonCapacity.mutate({ rackId: capacityAvalon.id, value: capacityValue });
  };

  const correctItems = correctAvalon?.items || [];
  const openCorrection = (a: PhysicalAvalonDetail) => {
    setCorrectAvalon(a);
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
          onSearchChange={(v) => {
            setSearch(v);
            setPage(1);
          }}
          searchPlaceholder="Cari kode, kategori, grade..."
          fields={[]}
          values={{}}
          onFieldChange={() => undefined}
          onReset={() => {
            setSearch("");
            setPage(1);
          }}
        />

        <DataTable
          actionsPosition="left"
          actionsWidth={canEditCapacity ? (canRequestCorrection ? 208 : 168) : 128}
          scrollHeightClass="max-h-[68vh]"
          columns={columns}
          data={paginatedAvalons}
          keyExtractor={(a) => a.id}
          isLoading={detailQuery.isLoading}
          emptyMessage="Tidak ada avalon ditemukan"
          emptyIcon={<Boxes className="w-16 h-16" />}
          actions={(a) => (
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                title="Transfer stok antar avalon"
                aria-label="Transfer stok antar avalon"
                onClick={() => openTransfer(a)}
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg border text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
              >
                <ArrowRightLeft className="h-4 w-4" />
              </button>
              <button
                type="button"
                title={a.isMarkedFull ? "Buka kembali (lepas tanda penuh)" : "Tandai penuh"}
                aria-label={a.isMarkedFull ? "Buka kembali (lepas tanda penuh)" : "Tandai penuh"}
                onClick={() => markFull.mutate({ rackId: a.id, value: !a.isMarkedFull })}
                disabled={markFull.isPending}
                className={`inline-flex h-8 w-8 items-center justify-center rounded-lg border transition-colors hover:bg-muted disabled:opacity-50 ${
                  a.isMarkedFull ? "text-orange-600 dark:text-orange-400" : "text-muted-foreground hover:text-foreground"
                }`}
              >
                {a.isMarkedFull ? <Flag className="h-4 w-4" /> : <FlagOff className="h-4 w-4" />}
              </button>
              {canRequestCorrection && (
                <button
                  type="button"
                  title="Koreksi stok avalon"
                  aria-label="Koreksi stok avalon"
                  onClick={() => openCorrection(a)}
                  className="inline-flex h-8 w-8 items-center justify-center rounded-lg border text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                >
                  <ClipboardList className="h-4 w-4" />
                </button>
              )}
              {canEditCapacity && (
                <button
                  type="button"
                  title="Ubah kapasitas avalon (maks 30)"
                  aria-label="Ubah kapasitas avalon (maks 30)"
                  onClick={() => openCapacity(a)}
                  className="inline-flex h-8 w-8 items-center justify-center rounded-lg border text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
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
                  aria-label={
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
          <div className="bg-white dark:bg-gray-900 px-4 sm:px-6 py-4 rounded-xl border border-gray-200 dark:border-gray-700 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <RowsPerPageSelect
              value={limit}
              options={[10, 20, 50, 100]}
              onChange={(v) => {
                setLimit(v as 10 | 20 | 50 | 100);
                setPage(1);
              }}
            />
            <div className="text-center text-sm text-gray-700 dark:text-gray-300 sm:text-left">
              Menampilkan {paginatedAvalons.length} dari{" "}
              <span className="font-medium tabular-nums">{avalons.length}</span> avalon
              <span className="ml-2 text-gray-500 dark:text-gray-400">
                (Halaman {currentPage} dari {totalPages})
              </span>
            </div>
            <div className="flex items-center justify-between gap-1 sm:justify-end">
              <Button
                variant="outline"
                size="sm"
                disabled={currentPage <= 1}
                onClick={() => setPage(currentPage - 1)}
              >
                Sebelumnya
              </Button>
              <span className="hidden items-center gap-1 sm:flex">
                {getPageNumbers(currentPage, totalPages).map((n, i) =>
                  n === "..." ? (
                    <span key={`e${i}`} className="px-1 text-gray-400 dark:text-gray-500">
                      …
                    </span>
                  ) : (
                    <Button
                      key={n}
                      variant={n === currentPage ? "default" : "outline"}
                      size="sm"
                      className={n === currentPage ? "bg-primary text-white" : ""}
                      onClick={() => setPage(n)}
                    >
                      {n}
                    </Button>
                  ),
                )}
              </span>
              <Button
                variant="outline"
                size="sm"
                disabled={currentPage >= totalPages}
                onClick={() => setPage(currentPage + 1)}
              >
                Selanjutnya
              </Button>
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
            <NumberInput
              integer={true}
              min={1}
              max={30}
              value={capacityValue}
              onValueChange={setCapacityValue}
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
