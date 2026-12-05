import { useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Check, Download, Loader2, ScrollText, X } from "lucide-react";
import { toast } from "sonner";
import { warehousesService, type StockCorrection } from "../../services/warehouses.service";
import { usePermissions } from "../../hooks/usePermissions";
import { BreadcrumbHeader, DataTable, StatusDot } from "@/components/shared";
import type { Column } from "@/components/shared";
import { Button } from "@/components/ui/button";
import { formatDateTimeId } from "@/lib/utils";

/**
 * Global stock-correction log (IGDERP-339): filterable history per avalon/SKU,
 * approval queue for pending items, XLSX export.
 */
const STATUS_OPTIONS = [
  { value: "", label: "Semua status" },
  { value: "PENDING", label: "Menunggu persetujuan" },
  { value: "APPROVED", label: "Disetujui" },
  { value: "REJECTED", label: "Ditolak" },
];

const KIND_OPTIONS = [
  { value: "", label: "Semua jenis" },
  { value: "MISCOUNT", label: "Salah hitung" },
  { value: "DAMAGE_FOUND", label: "Rusak ditemukan" },
];

function statusTone(s: string): "ok" | "warn" | "off" {
  if (s === "APPROVED") return "ok";
  if (s === "PENDING") return "warn";
  return "off";
}

function statusLabel(s: string): string {
  if (s === "APPROVED") return "Disetujui";
  if (s === "REJECTED") return "Ditolak";
  return "Menunggu";
}

export default function CorrectionLogPage() {
  const queryClient = useQueryClient();
  const { hasPermission } = usePermissions();
  const canReview = hasPermission("inventory.rack.correction.review");

  const [page, setPage] = useState(1);
  const [status, setStatus] = useState("");
  const [kind, setKind] = useState("");
  const [warehouseId, setWarehouseId] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const limit = 20;

  const params: Record<string, string | number | undefined> = {
    page,
    limit,
    ...(status ? { status } : {}),
    ...(kind ? { kind } : {}),
    ...(warehouseId ? { warehouseId } : {}),
    ...(from ? { from } : {}),
    ...(to ? { to } : {}),
  };

  const { data, isLoading, error } = useQuery({
    queryKey: ["corrections", page, status, kind, warehouseId, from, to],
    queryFn: () => warehousesService.listCorrections(params),
  });

  const { data: warehousesData } = useQuery({
    queryKey: ["warehouses-all"],
    queryFn: () => warehousesService.getAll({ page: 1, limit: 100 }),
  });

  const review = useMutation({
    mutationFn: ({ id, action, notes }: { id: string; action: "approve" | "reject"; notes?: string }) =>
      action === "approve"
        ? warehousesService.approveCorrection(id)
        : warehousesService.rejectCorrection(id, notes),
    onSuccess: (row) => {
      queryClient.invalidateQueries({ queryKey: ["corrections"] });
      queryClient.invalidateQueries({ queryKey: ["racks"] });
      toast.success(row.status === "APPROVED" ? "Koreksi disetujui dan diterapkan" : "Koreksi ditolak");
    },
    onError: (err: any) => {
      toast.error(err.response?.data?.message || "Gagal memproses koreksi");
    },
  });

  const exportXlsx = useMutation({
    mutationFn: () => warehousesService.exportCorrections(params),
    onSuccess: (blob) => {
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "koreksi-stok.xlsx";
      a.click();
      URL.revokeObjectURL(url);
    },
    onError: (err: any) => {
      toast.error(err.response?.data?.message || "Gagal mengekspor");
    },
  });

  const rows = data?.data || [];
  const meta = data?.meta || { total: 0, page: 1, limit, totalPages: 1 };
  const warehouses = warehousesData?.data || [];

  const resetFilters = () => {
    setPage(1);
    setStatus("");
    setKind("");
    setWarehouseId("");
    setFrom("");
    setTo("");
  };

  const columns: Column<StockCorrection>[] = [
    {
      key: "createdAt",
      header: "Tanggal",
      cell: (c) => <div className="text-sm tabular-nums whitespace-nowrap">{formatDateTimeId(c.createdAt)}</div>,
    },
    {
      key: "warehouse",
      header: "Gudang / Avalon",
      cell: (c) => (
        <div className="text-sm">
          <div>{c.warehouseName || "-"}</div>
          <div className="text-xs text-muted-foreground font-mono">{c.rackCode || "-"}</div>
        </div>
      ),
    },
    {
      key: "product",
      header: "Produk",
      cell: (c) => <div className="text-sm">{c.productName || c.productId}</div>,
    },
    {
      key: "kind",
      header: "Jenis",
      cell: (c) => (
        <div className="text-sm">{c.kind === "DAMAGE_FOUND" ? "Rusak ditemukan" : "Salah hitung"}</div>
      ),
    },
    {
      key: "reason",
      header: "Alasan",
      cell: (c) => (
        <div className="text-sm">
          <div>{c.reason}</div>
          {c.notes && <div className="text-xs text-muted-foreground">{c.notes}</div>}
        </div>
      ),
    },
    {
      key: "delta",
      header: "Lama → Baru",
      cell: (c) => (
        <div className="text-sm tabular-nums whitespace-nowrap">
          {c.oldQuantity} → {c.newQuantity}
        </div>
      ),
    },
    {
      key: "by",
      header: "Diminta / Direview",
      cell: (c) => (
        <div className="text-sm">
          <div>{c.requestedByName || "-"}</div>
          {c.reviewedByName && <div className="text-xs text-muted-foreground">oleh {c.reviewedByName}</div>}
        </div>
      ),
    },
    {
      key: "status",
      header: "Status",
      cell: (c) => <StatusDot tone={statusTone(c.status)}>{statusLabel(c.status)}</StatusDot>,
    },
  ];

  return (
    <div className="w-full space-y-3">
      <Link
        to="/warehouses"
        className="flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="w-4 h-4" />
        Kembali ke daftar Gudang
      </Link>
      <BreadcrumbHeader
        title="Koreksi Stok"
        subtitle="Riwayat koreksi per avalon/SKU + antrean persetujuan"
        trail={[{ label: "Gudang", href: "/warehouses" }, { label: "Koreksi Stok" }]}
      >
        <Button
          onClick={() => exportXlsx.mutate()}
          disabled={exportXlsx.isPending}
          className="flex items-center gap-2"
        >
          {exportXlsx.isPending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />}
          <span>Export XLSX</span>
        </Button>
      </BreadcrumbHeader>

      {error && (
        <div className="bg-red-50 dark:bg-red-950 border-l-4 border-red-500 rounded-lg p-4 shadow-sm">
          <p className="text-red-800 dark:text-red-200 font-medium">
            {(error as Error).message || "Terjadi kesalahan"}
          </p>
        </div>
      )}

      <div className="flex flex-wrap items-end gap-3 rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 p-3">
        <div>
          <label className="block text-xs font-medium text-gray-500 dark:text-gray-400 mb-1">Status</label>
          <select
            value={status}
            onChange={(e) => { setStatus(e.target.value); setPage(1); }}
            className="px-3 py-2 border border-gray-200 dark:border-gray-700 rounded-lg bg-white dark:bg-gray-900 text-sm"
          >
            {STATUS_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>{o.label}</option>
            ))}
          </select>
        </div>
        <div>
          <label className="block text-xs font-medium text-gray-500 dark:text-gray-400 mb-1">Jenis</label>
          <select
            value={kind}
            onChange={(e) => { setKind(e.target.value); setPage(1); }}
            className="px-3 py-2 border border-gray-200 dark:border-gray-700 rounded-lg bg-white dark:bg-gray-900 text-sm"
          >
            {KIND_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>{o.label}</option>
            ))}
          </select>
        </div>
        <div>
          <label className="block text-xs font-medium text-gray-500 dark:text-gray-400 mb-1">Gudang</label>
          <select
            value={warehouseId}
            onChange={(e) => { setWarehouseId(e.target.value); setPage(1); }}
            className="px-3 py-2 border border-gray-200 dark:border-gray-700 rounded-lg bg-white dark:bg-gray-900 text-sm max-w-[220px]"
          >
            <option value="">Semua gudang</option>
            {warehouses.map((w: any) => (
              <option key={w.id} value={w.id}>{w.name}</option>
            ))}
          </select>
        </div>
        <div>
          <label className="block text-xs font-medium text-gray-500 dark:text-gray-400 mb-1">Dari</label>
          <input
            type="date"
            value={from}
            onChange={(e) => { setFrom(e.target.value); setPage(1); }}
            className="px-3 py-2 border border-gray-200 dark:border-gray-700 rounded-lg bg-white dark:bg-gray-900 text-sm"
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-gray-500 dark:text-gray-400 mb-1">Sampai</label>
          <input
            type="date"
            value={to}
            onChange={(e) => { setTo(e.target.value); setPage(1); }}
            className="px-3 py-2 border border-gray-200 dark:border-gray-700 rounded-lg bg-white dark:bg-gray-900 text-sm"
          />
        </div>
        <Button variant="outline" onClick={resetFilters}>
          Reset
        </Button>
      </div>

      <DataTable
        columns={columns}
        data={rows}
        keyExtractor={(c) => c.id}
        isLoading={isLoading}
        emptyMessage={status === "PENDING" ? "Tidak ada koreksi menunggu persetujuan" : "Belum ada koreksi"}
        emptyIcon={<ScrollText className="w-16 h-16" />}
        actionsPosition="left"
        actions={(c) =>
          canReview && c.status === "PENDING" ? (
            <div className="flex items-center justify-end gap-1">
              <button
                type="button"
                title="Setujui dan terapkan"
                disabled={review.isPending}
                onClick={() => review.mutate({ id: c.id, action: "approve" })}
                className="p-1.5 rounded-lg text-green-600 hover:bg-green-50 dark:hover:bg-green-950"
              >
                <Check className="w-4 h-4" />
              </button>
              <button
                type="button"
                title="Tolak"
                disabled={review.isPending}
                onClick={() => {
                  const notes = window.prompt("Alasan penolakan (opsional):") ?? undefined;
                  review.mutate({ id: c.id, action: "reject", notes: notes || undefined });
                }}
                className="p-1.5 rounded-lg text-red-600 hover:bg-red-50 dark:hover:bg-red-950"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          ) : undefined
        }
      />

      {meta.totalPages > 1 && (
        <div className="flex items-center justify-between text-sm text-muted-foreground">
          <span>Halaman {meta.page} dari {meta.totalPages} ({meta.total} data)</span>
          <div className="flex gap-2">
            <Button variant="outline" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
              Sebelumnya
            </Button>
            <Button variant="outline" disabled={page >= meta.totalPages} onClick={() => setPage((p) => p + 1)}>
              Berikutnya
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
