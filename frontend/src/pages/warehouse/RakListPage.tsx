import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronDown, ChevronRight, Loader2, Plus, Search, Warehouse as WarehouseIcon } from "lucide-react";
import { toast } from "sonner";
import {
  warehousesService,
  type PhysicalAvalonDetail,
  type PhysicalRackDetail,
  type Warehouse,
} from "../../services/warehouses.service";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";

/**
 * Rak list (IGDERP-345): dedicated menu under Master Data > Product.
 * Physical racks (RAK-G0001…) → click reveals avalon list → hover an avalon
 * shows a tooltip with its full contents (product name + qty, scrollable).
 */

function AvalonTooltip({ avalon }: { avalon: PhysicalAvalonDetail }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <div className="flex items-center gap-3 px-4 py-2 cursor-default hover:bg-gray-50 dark:hover:bg-gray-900">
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
        </div>
      </TooltipTrigger>
      <TooltipContent side="right" className="max-w-[320px] p-0">
        <div className="px-3 py-2 border-b border-gray-100 dark:border-gray-800 text-xs font-semibold">
          {avalon.code} — isi ({avalon.filled}/{avalon.capacity} pcs)
        </div>
        {avalon.items.length === 0 ? (
          <p className="px-3 py-2 text-xs text-gray-500">Kosong.</p>
        ) : (
          <ul className="max-h-[240px] overflow-auto py-1">
            {avalon.items.map((it) => (
              <li
                key={it.productId}
                className="flex items-center justify-between gap-4 px-3 py-1 text-xs"
              >
                <span className="truncate">{it.productName}</span>
                <span className="font-mono font-semibold shrink-0">{it.quantity}</span>
              </li>
            ))}
          </ul>
        )}
      </TooltipContent>
    </Tooltip>
  );
}

export default function RakListPage() {
  const queryClient = useQueryClient();
  const [warehouseId, setWarehouseId] = useState<string>("");
  const [search, setSearch] = useState("");
  const [expandedId, setExpandedId] = useState<string | null>(null);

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
    queryKey: ["physical-rack", activeWarehouseId, expandedId],
    queryFn: () => warehousesService.getPhysicalRack(activeWarehouseId, expandedId!),
    enabled: !!activeWarehouseId && !!expandedId,
  });
  const detail: PhysicalRackDetail | undefined = detailQuery.data;

  const createRack = useMutation({
    mutationFn: () => warehousesService.createPhysicalRack(activeWarehouseId),
    onSuccess: (row) => {
      queryClient.invalidateQueries({ queryKey: ["physical-racks", activeWarehouseId] });
      toast.success(`Rak ${row.code} dibuat`);
    },
    onError: (error: any) => {
      toast.error(error.response?.data?.message || "Gagal membuat rak");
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
                setExpandedId(null);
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
              {racks.map((r) => {
                const expanded = expandedId === r.id;
                return (
                  <div key={r.id} className="border-t border-gray-100 dark:border-gray-800 first:border-t-0">
                    <button
                      onClick={() => setExpandedId(expanded ? null : r.id)}
                      className="w-full flex items-center gap-3 px-4 py-3 text-left hover:bg-gray-50 dark:hover:bg-gray-900"
                    >
                      {expanded ? (
                        <ChevronDown className="w-4 h-4 text-gray-400 shrink-0" />
                      ) : (
                        <ChevronRight className="w-4 h-4 text-gray-400 shrink-0" />
                      )}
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
                    </button>
                    {expanded && (
                      <div className="border-t border-gray-100 dark:border-gray-800 bg-gray-50/50 dark:bg-gray-950/50">
                        {detailQuery.isLoading || detail?.id !== r.id ? (
                          <div className="flex items-center justify-center py-8">
                            <Loader2 className="w-5 h-5 animate-spin text-primary-600 dark:text-primary-400" />
                          </div>
                        ) : !detail || detail.avalons.length === 0 ? (
                          <p className="px-4 py-4 text-sm text-gray-500 dark:text-gray-400">
                            Rak kosong — avalon baru akan mengisi slot ini otomatis.
                          </p>
                        ) : (
                          <div className="divide-y divide-gray-100 dark:divide-gray-800">
                            {detail.avalons.map((a) => (
                              <AvalonTooltip key={a.id} avalon={a} />
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </Card>
      </div>
    </TooltipProvider>
  );
}
