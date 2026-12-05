import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronRight, Loader2, Plus, Search, Trash2, Warehouse as WarehouseIcon } from "lucide-react";
import { toast } from "sonner";
import {
  warehousesService,
  type PhysicalAvalonDetail,
  type PhysicalRackDetail,
  type PhysicalRackRow,
  type Warehouse,
} from "../../services/warehouses.service";
import { usePermissions } from "../../hooks/usePermissions";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";

/**
 * Rak list (IGDERP-345 + follow-up): dedicated menu under Master Data > Product.
 * Click a Rak → modal with its avalon list → hover a product for its tooltip.
 * Empty avalons can be deleted (two-tap confirm).
 */

function formatLastFilled(iso: string): string {
  try {
    return new Date(iso).toLocaleString("id-ID", {
      day: "numeric",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return iso;
  }
}

function ProductLine({ item }: { item: PhysicalAvalonDetail["items"][number] }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <div className="flex items-center justify-between gap-4 px-3 py-1.5 cursor-default hover:bg-gray-50 dark:hover:bg-gray-800 rounded">
          <span className="truncate text-sm">{item.productName}</span>
          <span className="font-mono text-sm font-semibold shrink-0">{item.quantity}</span>
        </div>
      </TooltipTrigger>
      <TooltipContent side="right" className="text-xs">
        Terakhir diisi: {formatLastFilled(item.lastFilled)}
      </TooltipContent>
    </Tooltip>
  );
}

function AvalonBlock({
  avalon,
  onDelete,
  canDelete,
}: {
  avalon: PhysicalAvalonDetail;
  onDelete: (rackId: string, code: string) => void;
  canDelete: boolean;
}) {
  const [armed, setArmed] = useState(false);
  return (
    <div className="border-b border-gray-100 dark:border-gray-800 last:border-b-0">
      <div className="flex items-center gap-3 px-4 py-2">
        <span className="font-mono text-sm font-semibold min-w-[110px]">{avalon.code}</span>
        <span className="text-sm text-gray-500 dark:text-gray-400">
          {avalon.category || "-"} · {avalon.grade || "-"}
        </span>
        <span className="text-sm ml-auto">
          {avalon.filled} / {avalon.capacity}
        </span>
        {avalon.isMarkedFull && (
          <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-orange-100 text-orange-700 dark:bg-orange-900 dark:text-orange-200">
            PENUH
          </span>
        )}
        {canDelete && avalon.filled === 0 && (
          <button
            title={armed ? "Klik lagi untuk hapus avalon kosong ini" : "Hapus avalon kosong"}
            onClick={() => {
              if (armed) {
                setArmed(false);
                onDelete(avalon.id, avalon.code);
              } else {
                setArmed(true);
                setTimeout(() => setArmed(false), 3000);
              }
            }}
            className={`p-1.5 rounded-lg ${
              armed
                ? "text-red-600 bg-red-50 dark:bg-red-950"
                : "text-gray-300 hover:text-red-600 hover:bg-red-50 dark:text-gray-600 dark:hover:bg-gray-800"
            }`}
          >
            <Trash2 className="w-4 h-4" />
          </button>
        )}
      </div>
      {avalon.items.length === 0 ? (
        <p className="px-4 pb-2 text-xs text-gray-400">Kosong — bisa dihapus.</p>
      ) : (
        <div className="px-4 pb-2">
          {avalon.items.map((it) => (
            <ProductLine key={it.productId} item={it} />
          ))}
        </div>
      )}
    </div>
  );
}

export default function RakListPage() {
  const queryClient = useQueryClient();
  const { hasPermission } = usePermissions();
  const canEditCapacity = hasPermission("inventory.rack.capacity.edit");

  const [warehouseId, setWarehouseId] = useState<string>("");
  const [search, setSearch] = useState("");
  const [modalRack, setModalRack] = useState<PhysicalRackRow | null>(null);

  const warehousesQuery = useQuery({
    queryKey: ["warehouses", "active-central"],
    queryFn: () => warehousesService.getActive({ includeSystem: true }),
  });
  const centrals: Pick<Warehouse, "id" | "code" | "name" | "outletId" | "type" | "scope">[] = useMemo(
    () => (warehousesQuery.data || []).filter((w) => w.scope === "SYSTEM"),
    [warehousesQuery.data],
  );
  const activeWarehouseId =
    warehouseId || centrals.find((w) => w.type === "GOOD")?.id || centrals[0]?.id || "";

  const racksQuery = useQuery({
    queryKey: ["physical-racks", activeWarehouseId, search],
    queryFn: () => warehousesService.listPhysicalRacks(activeWarehouseId, search || undefined),
    enabled: !!activeWarehouseId,
  });

  const detailQuery = useQuery({
    queryKey: ["physical-rack", activeWarehouseId, modalRack?.id],
    queryFn: () => warehousesService.getPhysicalRack(activeWarehouseId, modalRack!.id),
    enabled: !!activeWarehouseId && !!modalRack,
  });
  const detail: PhysicalRackDetail | undefined = detailQuery.data;

  const invalidateAll = () => {
    queryClient.invalidateQueries({ queryKey: ["physical-racks", activeWarehouseId] });
    queryClient.invalidateQueries({ queryKey: ["physical-rack", activeWarehouseId] });
    queryClient.invalidateQueries({ queryKey: ["racks", activeWarehouseId] });
    queryClient.invalidateQueries({ queryKey: ["rack", activeWarehouseId] });
  };

  const createRack = useMutation({
    mutationFn: () => warehousesService.createPhysicalRack(activeWarehouseId),
    onSuccess: (row) => {
      invalidateAll();
      toast.success(`Rak ${row.code} dibuat`);
    },
    onError: (error: any) => {
      toast.error(error.response?.data?.message || "Gagal membuat rak");
    },
  });

  const deleteAvalon = useMutation({
    mutationFn: (rackId: string) => warehousesService.deleteAvalon(activeWarehouseId, rackId),
    onSuccess: (row) => {
      invalidateAll();
      toast.success(`Avalon ${row.code} dihapus`);
    },
    onError: (error: any) => {
      toast.error(error.response?.data?.message || "Gagal menghapus avalon");
    },
  });

  const racks = racksQuery.data || [];

  return (
    <TooltipProvider delayDuration={200}>
      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2 min-w-[220px]">
            <WarehouseIcon className="w-4 h-4 text-gray-400 shrink-0" />
            <select
              value={activeWarehouseId}
              onChange={(e) => {
                setWarehouseId(e.target.value);
                setModalRack(null);
              }}
              className="px-3 py-2 border border-gray-200 dark:border-gray-700 rounded-lg bg-white dark:bg-gray-900 text-sm"
            >
              {centrals.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.name}
                </option>
              ))}
            </select>
          </div>
          <div className="relative flex-1 min-w-[200px]">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari kode rak…"
              className="w-full pl-9 pr-3 py-2 border border-gray-200 dark:border-gray-700 rounded-lg focus:ring-2 focus:ring-primary-500 focus:border-transparent bg-white dark:bg-gray-900 text-sm"
            />
          </div>
          <span className="text-sm text-gray-500 dark:text-gray-400 whitespace-nowrap">
            {racks.length} rak
          </span>
          <Button onClick={() => createRack.mutate()} disabled={createRack.isPending || !activeWarehouseId}>
            {createRack.isPending ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <>
                <Plus className="w-4 h-4 mr-1" /> Rak baru
              </>
            )}
          </Button>
        </div>

        <Card>
          {warehousesQuery.isLoading || racksQuery.isLoading ? (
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
                ? "Tidak ada rak yang cocok."
                : "Belum ada rak — buat manual atau tunggu good receipt masuk."}
            </div>
          ) : (
            <div>
              {racks.map((r) => (
                <button
                  key={r.id}
                  onClick={() => setModalRack(r)}
                  className="w-full flex items-center gap-3 px-4 py-3 text-left border-t border-gray-100 dark:border-gray-800 first:border-t-0 hover:bg-gray-50 dark:hover:bg-gray-900"
                >
                  <span className="font-mono text-sm font-semibold">{r.code}</span>
                  <span className="text-sm text-gray-500 dark:text-gray-400">
                    {r.slotUsed}/{r.slotCapacity} avalon
                  </span>
                  <span className="text-sm text-gray-500 dark:text-gray-400 ml-auto">
                    {r.filled} pcs
                  </span>
                  {r.isFull && (
                    <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-orange-100 text-orange-700 dark:bg-orange-900 dark:text-orange-200">
                      PENUH
                    </span>
                  )}
                  <ChevronRight className="w-4 h-4 text-gray-300 dark:text-gray-600 shrink-0" />
                </button>
              ))}
            </div>
          )}
        </Card>
      </div>

      {/* Avalon modal */}
      <Dialog
        open={!!modalRack}
        onOpenChange={(open) => {
          if (!open) setModalRack(null);
        }}
      >
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="font-mono">
              {modalRack?.code}
              <span className="ml-2 font-sans text-xs font-normal text-gray-500">
                {detail ? `${detail.slotUsed}/${detail.slotCapacity} avalon` : ""}
              </span>
            </DialogTitle>
          </DialogHeader>
          {detailQuery.isLoading || detail?.id !== modalRack?.id ? (
            <div className="flex items-center justify-center py-10">
              <Loader2 className="w-5 h-5 animate-spin text-primary-600 dark:text-primary-400" />
            </div>
          ) : !detail || detail.avalons.length === 0 ? (
            <p className="py-6 text-sm text-gray-500 dark:text-gray-400 text-center">
              Rak kosong — avalon baru akan mengisi slot ini otomatis.
            </p>
          ) : (
            <div className="max-h-[60vh] overflow-auto divide-y divide-gray-100 dark:divide-gray-800">
              {detail.avalons.map((a) => (
                <AvalonBlock
                  key={a.id}
                  avalon={a}
                  canDelete={canEditCapacity}
                  onDelete={(rackId, code) => {
                    void code;
                    deleteAvalon.mutate(rackId);
                  }}
                />
              ))}
            </div>
          )}
        </DialogContent>
      </Dialog>
    </TooltipProvider>
  );
}
