import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronRight, Loader2, Search, X } from "lucide-react";
import { toast } from "sonner";
import {
  warehousesService,
  type RackDetail,
  type Warehouse,
} from "../../services/warehouses.service";
import { usePermissions } from "../../hooks/usePermissions";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";

/**
 * Rak Penyimpanan tab (IGDERP-325, mock rak-mandatory-mock.html ?s=rak&view=rak).
 * Central warehouses only — the parent hides this tab for outlets.
 * No Tambah/Status/legenda by design; racks come from GR approval only.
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

  const [search, setSearch] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [capacityInput, setCapacityInput] = useState<string | null>(null);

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

  const saveCapacity = useMutation({
    mutationFn: (value: number) => warehousesService.setRackDefaultCapacity(value),
    onSuccess: (row) => {
      queryClient.invalidateQueries({ queryKey: ["rack-default-capacity"] });
      setCapacityInput(String(row.defaultCapacity));
      toast.success(`Kapasitas default ${row.defaultCapacity} pcs tersimpan`);
    },
    onError: (error: any) => {
      toast.error(error.response?.data?.message || "Gagal menyimpan kapasitas");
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
  const capacityValue =
    capacityInput ?? (capacityQuery.data ? String(capacityQuery.data.defaultCapacity) : "");

  const handleSaveCapacity = () => {
    const value = Math.floor(Number(capacityValue));
    if (!Number.isInteger(value) || value < 1 || value > 500) {
      toast.error("Kapasitas harus bilangan 1–500");
      return;
    }
    saveCapacity.mutate(value);
  };

  return (
    <div className="space-y-4">
      {/* Capacity control */}
      <Card>
        <CardContent className="flex flex-wrap items-end gap-3 p-4">
          <div className="max-w-[240px]">
            <label className="block text-xs font-semibold text-gray-500 dark:text-gray-400 mb-1.5">
              Kapasitas default per avalon (pcs)
            </label>
            <input
              type="number"
              min={1}
              max={500}
              value={capacityValue}
              disabled={capacityQuery.isLoading}
              onChange={(e) => setCapacityInput(e.target.value)}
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
            Dipakai setiap rak baru dibuat otomatis.
          </span>
        </CardContent>
      </Card>

      {/* Search + count */}
      <div className="flex items-center gap-3">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
          <input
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
                    <td className="px-4 py-3 font-mono text-sm font-semibold">{r.code}</td>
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
                    <td className="px-2 py-3 text-right text-gray-300 dark:text-gray-600">
                      <ChevronRight className="w-4 h-4 inline" />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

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
