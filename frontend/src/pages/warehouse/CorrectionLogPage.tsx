import { useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Check, Download, Loader2, ScrollText, X } from "lucide-react";
import { toast } from "sonner";
import { warehousesService, type StockCorrection } from "../../services/warehouses.service";
import { usePermissions } from "../../hooks/usePermissions";
import { BreadcrumbHeader, DataTable, FilterToolbar, StatusDot, RowsPerPageSelect, MobileRecordCard, MobileRecordCards } from "@/components/shared";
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
  const [limit, setLimit] = useState<10 | 20 | 50 | 100>(20);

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
    queryKey: ["corrections", page, limit, status, kind, warehouseId, from, to],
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

  const getPageNumbers = (current: number, totalPages: number): (number | "...")[] => {
    if (totalPages <= 5) return Array.from({ length: totalPages }, (_, i) => i + 1);
    const pages = new Set<number>([1, current - 1, current, current + 1, totalPages]);
    const sorted = [...pages].filter((p) => p >= 1 && p <= totalPages).sort((a, b) => a - b);
    const result: (number | "...")[] = [];
    let prev = 0;
    for (const p of sorted) {
      if (p - prev > 1) result.push("...");
      result.push(p);
      prev = p;
    }
    return result;
  };

  const renderCorrectionActions = (c: StockCorrection) =>
    canReview && c.status === "PENDING" ? (
      <div className="flex items-center justify-end gap-2">
        <button
          type="button"
          title="Setujui dan terapkan"
          aria-label="Setujui dan terapkan"
          disabled={review.isPending}
          onClick={() => review.mutate({ id: c.id, action: "approve" })}
          className="inline-flex h-8 w-8 items-center justify-center rounded-lg border text-green-600 transition-colors hover:bg-green-50 dark:hover:bg-green-950 disabled:opacity-50"
        >
          <Check className="h-4 w-4" />
        </button>
        <button
          type="button"
          title="Tolak"
          aria-label="Tolak"
          disabled={review.isPending}
          onClick={() => {
            const notes = window.prompt("Alasan penolakan (opsional):") ?? undefined;
            review.mutate({ id: c.id, action: "reject", notes: notes || undefined });
          }}
          className="inline-flex h-8 w-8 items-center justify-center rounded-lg border text-red-600 transition-colors hover:bg-red-50 dark:hover:bg-red-950 disabled:opacity-50"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
    ) : undefined;

  const columns: Column<StockCorrection>[] = [
    {
      key: "createdAt",
      stickyLeft: true,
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

      <FilterToolbar
        searchValue=""
        onSearchChange={() => undefined}
        fields={[
          { key: 'status', label: 'Status', type: 'select', options: STATUS_OPTIONS.filter((o) => o.value) },
          { key: 'kind', label: 'Jenis', type: 'select', options: KIND_OPTIONS.filter((o) => o.value) },
          {
            key: 'warehouseId',
            label: 'Gudang',
            type: 'select',
            options: warehouses.map((w: any) => ({ value: w.id, label: w.name })),
          },
          { key: 'createdAt', label: 'Tanggal', type: 'date-range' },
        ]}
        values={{ status, kind, warehouseId, createdAtFrom: from, createdAtTo: to }}
        onFieldChange={(key, v) => {
          if (key === 'status') setStatus(v);
          if (key === 'kind') setKind(v);
          if (key === 'warehouseId') setWarehouseId(v);
          if (key === 'createdAtFrom') setFrom(v);
          if (key === 'createdAtTo') setTo(v);
          setPage(1);
        }}
        onReset={resetFilters}
      />

      {/* Desktop table (>=lg). Mobile uses MobileRecordCards below. */}
      <div className="hidden lg:block">
      <DataTable
        columns={columns}
        data={rows}
        keyExtractor={(c) => c.id}
        isLoading={isLoading}
        emptyMessage={status === "PENDING" ? "Tidak ada koreksi menunggu persetujuan" : "Belum ada koreksi"}
        emptyIcon={<ScrollText className="w-16 h-16" />}
        actionsPosition="left"
        scrollHeightClass="max-h-[68vh]"
        actions={renderCorrectionActions}
      />
      </div>

      {/* Mobile cards (<lg) — same data and actions as the desktop table. */}
      <MobileRecordCards
        data={rows}
        keyExtractor={(c) => c.id}
        isLoading={isLoading}
        emptyMessage={status === "PENDING" ? "Tidak ada koreksi menunggu persetujuan" : "Belum ada koreksi"}
        emptyIcon={<ScrollText className="w-16 h-16 text-gray-300 dark:text-gray-600" />}
        renderCard={(c) => (
          <MobileRecordCard
            icon={<ScrollText className="h-5 w-5" />}
            title={c.productName || c.productId}
            subtitle={c.rackCode || undefined}
            status={<StatusDot tone={statusTone(c.status)}>{statusLabel(c.status)}</StatusDot>}
            meta={[
              { label: "Gudang", value: c.warehouseName || "-" },
              { label: "Jenis", value: c.kind === "DAMAGE_FOUND" ? "Rusak ditemukan" : "Salah hitung" },
              { label: "Alasan", value: c.notes ? `${c.reason} — ${c.notes}` : c.reason },
              { label: "Lama → Baru", value: `${c.oldQuantity} → ${c.newQuantity}` },
            ]}
            actions={renderCorrectionActions(c)}
            footer={formatDateTimeId(c.createdAt)}
          />
        )}
      />

      {!isLoading && rows.length > 0 && (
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
            Menampilkan {rows.length} dari{" "}
            <span className="font-medium tabular-nums">{meta.total}</span> data
            <span className="ml-2 text-gray-500 dark:text-gray-400">
              (Halaman {meta.page} dari {meta.totalPages})
            </span>
          </div>
          <div className="flex items-center justify-between gap-1 sm:justify-end">
            <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
              Sebelumnya
            </Button>
            <span className="hidden items-center gap-1 sm:flex">
              {getPageNumbers(meta.page, meta.totalPages).map((n, i) =>
                n === "..." ? (
                  <span key={`e${i}`} className="px-1 text-gray-400 dark:text-gray-500">
                    …
                  </span>
                ) : (
                  <Button
                    key={n}
                    variant={n === meta.page ? "default" : "outline"}
                    size="sm"
                    className={n === meta.page ? "bg-primary text-white" : ""}
                    onClick={() => setPage(n)}
                  >
                    {n}
                  </Button>
                ),
              )}
            </span>
            <Button variant="outline" size="sm" disabled={page >= meta.totalPages} onClick={() => setPage((p) => p + 1)}>
              Selanjutnya
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
