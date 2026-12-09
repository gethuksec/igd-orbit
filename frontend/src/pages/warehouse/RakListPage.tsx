import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Boxes, Eye, LayoutGrid, Loader2, PackagePlus, Package } from "lucide-react";
import { toast } from "sonner";
import {
  warehousesService,
  type PhysicalRackRow,
  type Warehouse,
} from "../../services/warehouses.service";
import {
  BreadcrumbHeader,
  StatCard,
  FilterToolbar,
  DataTable,
  type Column,
} from "@/components/shared";
import { Button } from "@/components/ui/button";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";

/**
 * Rak list (IGDERP-345 rev): dedicated Master Data > Product datatable.
 * Same chrome as other master-data lists: header + stats + filter + DataTable.
 * Row click (or eye) opens the avalon list as a new page (/racks/:warehouseId/:id).
 * IGDERP-353: hover a Kode Rak to see FULL isi list (product name + qty per avalon).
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

function rackCapacity(r: PhysicalRackRow): number {
  return r.avalons.reduce((n, a) => n + a.capacity, 0);
}

function RackCodeCell({ row }: { row: PhysicalRackRow }) {
  const label = (
    <span className="text-sm font-mono font-medium tabular-nums text-foreground">
      {row.code}
      {row.openSlots === 0 && row.slotUsed > 0 && (
        <span className="ml-2 inline-block text-[10px] font-sans font-semibold px-1.5 py-0.5 rounded bg-orange-100 text-orange-700 dark:bg-orange-900 dark:text-orange-200 align-middle">
          PENUH
        </span>
      )}
    </span>
  );
  if (row.avalons.length === 0) return label;
  const cap = rackCapacity(row);
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span className="inline-block cursor-default px-1 -mx-1 py-0.5">{label}</span>
      </TooltipTrigger>
      <TooltipContent side="right" className="p-0 max-w-[320px]">
        <div className="px-3 py-2 border-b border-gray-100 dark:border-gray-800 text-xs font-semibold">
          {row.code} — isi ({row.filled}/{cap} pcs)
        </div>
        <ul className="max-h-[280px] overflow-auto py-1">
          {row.avalons.map((a) => (
            <li key={a.id} className="px-3 py-1.5">
              <div className="flex justify-between gap-4 text-xs">
                <span className="font-mono font-semibold">{a.code}</span>
                <span className="font-mono tabular-nums text-muted-foreground shrink-0">
                  {a.filled}/{a.capacity}
                </span>
              </div>
              {(a.items || []).length > 0 ? (
                <ul className="mt-0.5 space-y-0.5">
                  {(a.items || []).map((it) => (
                    <li key={it.productId} className="flex justify-between gap-4 text-xs">
                      <span className="truncate text-muted-foreground">{it.productName}</span>
                      <span className="font-mono font-semibold shrink-0">{it.quantity}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <div className="text-[11px] text-muted-foreground">Kosong</div>
              )}
            </li>
          ))}
        </ul>
      </TooltipContent>
    </Tooltip>
  );
}

export default function RakListPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const [warehouseId, setWarehouseId] = useState<string>("");
  const [search, setSearch] = useState<string>("");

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
  const racks = racksQuery.data || [];

  const totalSlots = racks.reduce((n, r) => n + r.slotUsed, 0);
  const totalSlotCap = racks.reduce((n, r) => n + r.slotCapacity, 0);
  const totalFilled = racks.reduce((n, r) => n + r.filled, 0);
  const totalCap = racks.reduce((n, r) => n + rackCapacity(r), 0);

  const createRack = useMutation({
    mutationFn: () => warehousesService.createPhysicalRack(activeWarehouseId),
    onSuccess: (row) => {
      queryClient.invalidateQueries({ queryKey: ["physical-racks", activeWarehouseId] });
      queryClient.invalidateQueries({ queryKey: ["racks", activeWarehouseId] });
      toast.success(`Rak ${row.code} dibuat`);
    },
    onError: (error: any) => {
      toast.error(error.response?.data?.message || "Gagal membuat rak");
    },
  });

  const openAvalons = (row: PhysicalRackRow) =>
    navigate(`/racks/${activeWarehouseId}/${row.id}`);

  const columns: Column<PhysicalRackRow>[] = [
    {
      key: "code",
      header: "Kode Rak",
      stickyLeft: true,
      cell: (r) => <RackCodeCell row={r} />,
    },
    {
      key: "slot",
      header: "Slot",
      cell: (r) => (
        <div className="text-sm text-muted-foreground">
          {r.slotUsed}/{r.slotCapacity} avalon
        </div>
      ),
    },
    {
      key: "capacity",
      header: "Isi / Kapasitas",
      cell: (r) => {
        const cap = rackCapacity(r);
        return (
          <div>
            <div className="text-sm">
              {r.filled} / {cap}
            </div>
            <div className="h-1.5 rounded bg-gray-100 dark:bg-gray-800 mt-1.5 overflow-hidden min-w-[120px]">
              <div
                className={`h-full rounded ${barClass(r.filled, cap)}`}
                style={{ width: `${pct(r.filled, cap)}%` }}
              />
            </div>
          </div>
        );
      },
    },
  ];

  return (
    <TooltipProvider delayDuration={200}>
      <div className="w-full space-y-3">
        <BreadcrumbHeader title="Rak" subtitle="Kelola rak fisik gudang pusat — klik baris untuk membuka daftar avalon.">
          <Button
            onClick={() => createRack.mutate()}
            disabled={createRack.isPending || !activeWarehouseId}
            className="flex items-center gap-2 bg-white dark:bg-gray-900 text-primary-600 dark:text-primary-400 border border-gray-200 dark:border-gray-700 hover:bg-primary-50 dark:hover:bg-primary-950"
          >
            {createRack.isPending ? (
              <Loader2 className="w-5 h-5 animate-spin" />
            ) : (
              <>
                <PackagePlus className="w-5 h-5" />
                <span>Rak Baru</span>
              </>
            )}
          </Button>
        </BreadcrumbHeader>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <StatCard
            icon={<Boxes className="h-5 w-5" />}
            label="Total Rak"
            value={racksQuery.isLoading ? "-" : racks.length}
            subtitle={centrals.find((w) => w.id === activeWarehouseId)?.name || ""}
          />
          <StatCard
            icon={<LayoutGrid className="h-5 w-5" />}
            label="Slot Terisi"
            value={racksQuery.isLoading ? "-" : `${totalSlots}/${totalSlotCap}`}
            subtitle="Avalon terpasang"
          />
          <StatCard
            icon={<Package className="h-5 w-5" />}
            label="Isi"
            value={racksQuery.isLoading ? "-" : `${totalFilled}/${totalCap}`}
            subtitle="Pcs seluruh avalon"
          />
        </div>

        <FilterToolbar
          searchValue={search}
          onSearchChange={setSearch}
          searchPlaceholder="Cari kode rak..."
          fields={[]}
          values={{}}
          onFieldChange={() => undefined}
          onReset={() => setSearch("")}
        >
          <select
            value={activeWarehouseId}
            onChange={(e) => setWarehouseId(e.target.value)}
            className="flex h-10 rounded-md border border-input bg-background px-3 py-1 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {centrals.map((w) => (
              <option key={w.id} value={w.id}>
                {w.name}
              </option>
            ))}
          </select>
        </FilterToolbar>

        <DataTable
          actionsPosition="left"
          scrollHeightClass="max-h-[68vh]"
          columns={columns}
          data={racks}
          keyExtractor={(r) => r.id}
          isLoading={racksQuery.isLoading || warehousesQuery.isLoading}
          emptyMessage="Tidak ada rak ditemukan"
          emptyIcon={<Boxes className="w-16 h-16" />}
          onRowClick={openAvalons}
          actions={(row) => (
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                title="Lihat avalon"
                onClick={(e) => {
                  e.stopPropagation();
                  openAvalons(row);
                }}
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg border text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
              >
                <Eye className="h-4 w-4" />
              </button>
            </div>
          )}
        />

        {!racksQuery.isLoading && racks.length > 0 && (
          <div className="border bg-muted px-4 py-3 rounded-xl">
            <div className="flex items-center justify-between">
              <div className="text-sm text-muted-foreground">
                Menampilkan <span className="font-medium tabular-nums text-foreground">{racks.length}</span>{" "}
                dari <span className="font-medium tabular-nums text-foreground">{racks.length}</span> rak
              </div>
              <div className="flex gap-2">
                <Button variant="outline" size="sm" disabled>
                  Sebelumnya
                </Button>
                <Button variant="outline" size="sm" disabled>
                  Selanjutnya
                </Button>
              </div>
            </div>
          </div>
        )}
      </div>
    </TooltipProvider>
  );
}
