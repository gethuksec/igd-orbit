import { useMemo, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Boxes, Trash2 } from "lucide-react";
import { toast } from "sonner";
import {
  warehousesService,
  type PhysicalAvalonDetail,
} from "../../services/warehouses.service";
import { usePermissions } from "../../hooks/usePermissions";
import {
  BreadcrumbHeader,
  FilterToolbar,
  DataTable,
  type Column,
} from "@/components/shared";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";

/**
 * Avalon list page (IGDERP-345 rev): opened from a Rak row (/racks/:warehouseId/:id).
 * Same datatable structure as the Rak list; hovering an avalon code shows a
 * tooltip with its contents (name + qty only). Empty avalons can be deleted.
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
        <span className="cursor-default">{label}</span>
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

  const [search, setSearch] = useState("");
  const [armedDeleteId, setArmedDeleteId] = useState<string | null>(null);

  const detailQuery = useQuery({
    queryKey: ["physical-rack", warehouseId, id],
    queryFn: () => warehousesService.getPhysicalRack(warehouseId, id),
    enabled: !!warehouseId && !!id,
  });
  const detail = detailQuery.data;

  const avalons = useMemo(() => {
    const q = search.toLowerCase();
    const list = detail?.avalons || [];
    if (!q) return list;
    return list.filter((a) =>
      `${a.code} ${a.category || ""} ${a.grade || ""}`.toLowerCase().includes(q),
    );
  }, [detail, search]);

  const deleteAvalon = useMutation({
    mutationFn: (rackId: string) => warehousesService.deleteAvalon(warehouseId, rackId),
    onSuccess: (row) => {
      queryClient.invalidateQueries({ queryKey: ["physical-rack", warehouseId] });
      queryClient.invalidateQueries({ queryKey: ["physical-racks", warehouseId] });
      queryClient.invalidateQueries({ queryKey: ["racks", warehouseId] });
      setArmedDeleteId(null);
      toast.success(`Avalon ${row.code} dihapus`);
    },
    onError: (error: any) => {
      setArmedDeleteId(null);
      toast.error(error.response?.data?.message || "Gagal menghapus avalon");
    },
  });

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
          columns={columns}
          data={avalons}
          keyExtractor={(a) => a.id}
          isLoading={detailQuery.isLoading}
          emptyMessage="Tidak ada avalon ditemukan"
          emptyIcon={<Boxes className="w-16 h-16" />}
          actions={(a) =>
            canEditCapacity && a.filled === 0 ? (
              <div className="flex items-center justify-end gap-1">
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
              </div>
            ) : undefined
          }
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
    </TooltipProvider>
  );
}
