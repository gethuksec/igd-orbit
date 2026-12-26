import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { AlarmClock, Check } from "lucide-react";
import { hrService, type OvertimeRequest } from "@/services/hr.service";
import { formatDate } from "@/utils/format";
import { BreadcrumbHeader, FilterToolbar, DataTable, StatusDot, RowsPerPageSelect, MobileRecordCard, MobileRecordCards } from "@/components/shared";
import type { Column } from "@/components/shared";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";

function statusPill(status: string) {
  if (status === "approved") return <StatusDot tone="ok">Disetujui</StatusDot>;
  if (status === "rejected") return <StatusDot tone="bad">Ditolak</StatusDot>;
  return <StatusDot tone="warn">Menunggu</StatusDot>;
}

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

export default function ApprovalPresensiPage() {
  const queryClient = useQueryClient();
  const [searchTerm, setSearchTerm] = useState("");
  const [statusFilter, setStatusFilter] = useState("pending");
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState<10 | 20 | 50 | 100>(20);

  const { data, isLoading, error } = useQuery({
    queryKey: ["approval-overtime", statusFilter],
    queryFn: () => hrService.getOvertimeRequests(statusFilter === "all" ? undefined : statusFilter),
  });

  const rows = (data ?? []).filter((r: OvertimeRequest) => {
    if (!searchTerm) return true;
    const s = searchTerm.toLowerCase();
    return (
      r.employee?.user?.fullName?.toLowerCase().includes(s) ||
      r.employee?.nip?.toLowerCase().includes(s)
    );
  });

  const total = rows.length;
  const totalPages = Math.max(1, Math.ceil(total / limit));
  const currentPage = Math.min(page, totalPages);
  const pagedRows = rows.slice((currentPage - 1) * limit, currentPage * limit);

  const approveMutation = useMutation({
    mutationFn: (id: string) => hrService.approveOvertime(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["approval-overtime"] });
      toast.success("Lembur disetujui");
    },
    onError: (e: any) => toast.error(e.response?.data?.message || "Gagal menyetujui lembur"),
  });

  const columns: Column<OvertimeRequest>[] = [
    {
      key: "employee",
      stickyLeft: true,
      header: "Karyawan",
      cell: (r) => (
        <span>
          <span className="block font-medium">{r.employee?.user?.fullName || r.employee?.nip}</span>
          <span className="block text-xs text-muted-foreground font-mono">{r.employee?.nip}</span>
        </span>
      ),
    },
    {
      key: "date",
      header: "Tanggal",
      cell: (r) => <span className="text-sm font-mono">{formatDate(r.date)}</span>,
    },
    {
      key: "hours",
      header: "Jam",
      cell: (r) => <span className="font-mono text-xs text-muted-foreground">{r.hours} jam</span>,
    },
    {
      key: "reason",
      header: "Alasan",
      cell: (r) => <span className="text-sm">{r.reason}</span>,
    },
    { key: "status", header: "Status", cell: (r) => statusPill(r.status) },
  ];

  const renderActions = (r: OvertimeRequest) =>
    r.status === "pending" ? (
      <div className="flex items-center justify-end gap-2">
        <button
          type="button"
          title="Setujui"
          aria-label="Setujui"
          onClick={() => approveMutation.mutate(r.id)}
          disabled={approveMutation.isPending}
          className="inline-flex h-8 w-8 items-center justify-center rounded-lg border text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:pointer-events-none disabled:opacity-50"
        >
          <Check className="h-4 w-4" />
        </button>
      </div>
    ) : undefined;

  return (
    <div className="space-y-4">
      <BreadcrumbHeader title="Approval presensi" subtitle="Antrian persetujuan lembur karyawan" />

      <FilterToolbar
        searchValue={searchTerm}
        onSearchChange={(v) => {
          setSearchTerm(v);
          setPage(1);
        }}
        searchPlaceholder="Cari nama / kode karyawan..."
        fields={[
          {
            key: "status",
            label: "Status",
            type: "select",
            options: [
              { value: "pending", label: "Menunggu" },
              { value: "approved", label: "Disetujui" },
              { value: "rejected", label: "Ditolak" },
              { value: "all", label: "Semua" },
            ],
          },
        ]}
        values={{ status: statusFilter }}
        onFieldChange={(key, v) => {
          if (key === "status") {
            setStatusFilter(v || "pending");
            setPage(1);
          }
        }}
        onReset={() => {
          setStatusFilter("pending");
          setSearchTerm("");
          setPage(1);
        }}
      />

      {error && (
        <div className="bg-red-50 dark:bg-red-950 border border-red-200 dark:border-red-800 text-red-700 dark:text-red-300 text-sm rounded-lg px-4 py-2.5">
          Gagal memuat antrian lembur.
        </div>
      )}

      {/* Desktop table (>=lg). Mobile uses MobileRecordCards below. */}
      <div className="hidden lg:block">
      <DataTable
        actionsPosition="left"
        scrollHeightClass="max-h-[68vh]"
        columns={columns}
        data={pagedRows}
        keyExtractor={(r: OvertimeRequest) => r.id}
        isLoading={isLoading}
        emptyMessage="Tidak ada pengajuan lembur pada filter ini"
        emptyIcon={<AlarmClock className="w-16 h-16" />}
        actions={renderActions}
      />
      </div>

      {/* Mobile cards (<lg) — same data and actions as the desktop table. */}
      <MobileRecordCards
        data={pagedRows}
        keyExtractor={(r: OvertimeRequest) => r.id}
        isLoading={isLoading}
        emptyMessage="Tidak ada pengajuan lembur pada filter ini"
        emptyIcon={<AlarmClock className="w-16 h-16 text-gray-300 dark:text-gray-600" />}
        renderCard={(r: OvertimeRequest) => (
          <MobileRecordCard
            icon={<AlarmClock className="h-5 w-5" />}
            title={r.employee?.user?.fullName || r.employee?.nip}
            subtitle={r.employee?.nip || undefined}
            status={statusPill(r.status)}
            meta={[
              { label: "Tanggal", value: formatDate(r.date) },
              { label: "Jam", value: `${r.hours} jam` },
              { label: "Alasan", value: r.reason },
            ]}
            actions={renderActions(r)}
          />
        )}
      />

      {/* Pagination */}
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
            Menampilkan {pagedRows.length} dari{" "}
            <span className="font-medium tabular-nums">{total}</span> pengajuan
            <span className="ml-2 text-gray-500 dark:text-gray-400">
              (Halaman {currentPage} dari {totalPages})
            </span>
          </div>
          <div className="flex items-center justify-between gap-1 sm:justify-end">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setPage(currentPage - 1)}
              disabled={currentPage === 1}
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
              onClick={() => setPage(currentPage + 1)}
              disabled={currentPage >= totalPages}
            >
              Selanjutnya
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
