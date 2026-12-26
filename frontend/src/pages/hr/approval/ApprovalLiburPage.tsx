import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { CalendarDays, Check, X } from "lucide-react";
import { liburService, type LiburRequest } from "@/services/libur.service";
import { api } from "@/services/api";
import { formatDate } from "@/utils/format";
import { BreadcrumbHeader, FilterToolbar, DataTable, StatusDot, RowsPerPageSelect, MobileRecordCard, MobileRecordCards } from "@/components/shared";
import type { Column } from "@/components/shared";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { toast } from "sonner";
import { FormSelect } from '@/components/ui/form-select';
import { Textarea } from '@/components/ui/textarea';

function currentPeriod(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

function monthOptions(back: number, forward: number): { value: string; label: string }[] {
  const out: { value: string; label: string }[] = [];
  const now = new Date();
  for (let i = -back; i <= forward; i++) {
    const d = new Date(now.getFullYear(), now.getMonth() + i, 1);
    const v = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
    out.push({ value: v, label: v });
  }
  return out.reverse();
}

function statusPill(status: string) {
  if (status === "approved") return <StatusDot tone="ok">Disetujui</StatusDot>;
  if (status === "rejected") return <StatusDot tone="bad">Ditolak</StatusDot>;
  if (status === "cancelled") return <StatusDot tone="off">Dibatalkan</StatusDot>;
  return <StatusDot tone="warn">Menunggu</StatusDot>;
}

interface EmployeeOption {
  id: string;
  nip: string;
  user?: { fullName?: string };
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

export default function ApprovalLiburPage() {
  const queryClient = useQueryClient();
  const [period, setPeriod] = useState(currentPeriod());
  const [searchTerm, setSearchTerm] = useState("");
  const [statusFilter, setStatusFilter] = useState("pending");
  const [kindFilter, setKindFilter] = useState("all");
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState<10 | 20 | 50 | 100>(20);
  const [createOpen, setCreateOpen] = useState(false);
  const [formEmployee, setFormEmployee] = useState("");
  const [formDate, setFormDate] = useState("");
  const [rejectTarget, setRejectTarget] = useState<LiburRequest | null>(null);
  const [rejectReason, setRejectReason] = useState("");

  const { data: employees } = useQuery({
    queryKey: ["employees-options"],
    queryFn: async () => {
      const res = await api.get("/employees", { params: { limit: 200 } });
      return (res.data?.data ?? []) as EmployeeOption[];
    },
  });

  const { data, isLoading, error } = useQuery({
    queryKey: ["approval-libur", period, searchTerm, statusFilter, kindFilter],
    queryFn: () =>
      liburService.getRequests({
        period,
        limit: 100,
        search: searchTerm || undefined,
        status: statusFilter === "all" ? undefined : statusFilter,
        kind: kindFilter === "all" ? undefined : kindFilter,
      }),
  });

  const rows = data?.data ?? [];
  const total = rows.length;
  const totalPages = Math.max(1, Math.ceil(total / limit));
  const currentPage = Math.min(page, totalPages);
  const pagedRows = rows.slice((currentPage - 1) * limit, currentPage * limit);
  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["approval-libur"] });

  const createMutation = useMutation({
    mutationFn: () => liburService.createRequest({ employeeId: formEmployee, date: formDate }),
    onSuccess: () => {
      invalidate();
      setCreateOpen(false);
      setFormEmployee("");
      setFormDate("");
      toast.success("Pengajuan libur tercatat");
    },
    onError: (e: any) => toast.error(e.response?.data?.message || "Gagal mencatat pengajuan"),
  });

  const decisionMutation = useMutation({
    mutationFn: ({ id, action, reason }: { id: string; action: "approve" | "reject"; reason?: string }) => {
      if (action === "approve") return liburService.approveRequest(id);
      return liburService.rejectRequest(id, reason);
    },
    onSuccess: (res: any) => {
      invalidate();
      if (res?.overQuota) {
        toast.warning("Disetujui — karyawan kini melebihi kuota (ter-flag untuk denda lebih-libur)");
      } else {
        toast.success("Keputusan disimpan");
      }
      setRejectTarget(null);
      setRejectReason("");
    },
    onError: (e: any) => toast.error(e.response?.data?.message || "Gagal menyimpan keputusan"),
  });

  const columns: Column<LiburRequest>[] = [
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
      header: "Tanggal libur",
      cell: (r) => <span className="text-sm font-mono">{formatDate(r.date)}</span>,
    },
    {
      key: "kind",
      header: "Jenis",
      cell: (r) => (
        <span className="text-sm">{r.kind === "advance" ? "Bulan depan" : "Bulan berjalan"}</span>
      ),
    },
    { key: "status", header: "Status", cell: (r) => statusPill(r.status) },
  ];

  const renderActions = (r: LiburRequest) =>
    r.status === "pending" ? (
      <div className="flex items-center justify-end gap-2">
        <button
          type="button"
          title="Setujui"
          aria-label="Setujui"
          onClick={() => decisionMutation.mutate({ id: r.id, action: "approve" })}
          disabled={decisionMutation.isPending}
          className="inline-flex h-8 w-8 items-center justify-center rounded-lg border text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:pointer-events-none disabled:opacity-50"
        >
          <Check className="h-4 w-4" />
        </button>
        <button
          type="button"
          title="Tolak"
          aria-label="Tolak"
          onClick={() => setRejectTarget(r)}
          className="inline-flex h-8 w-8 items-center justify-center rounded-lg border text-muted-foreground transition-colors hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950 dark:hover:text-red-400"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
    ) : undefined;

  return (
    <div className="space-y-4">
      <BreadcrumbHeader title="Approval pengajuan libur" subtitle={`Antrian persetujuan libur periode ${period}`}>
        <Button onClick={() => setCreateOpen(true)}>Buat pengajuan</Button>
      </BreadcrumbHeader>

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
              { value: "cancelled", label: "Dibatalkan" },
              { value: "all", label: "Semua" },
            ],
          },
          {
            key: "kind",
            label: "Jenis",
            type: "select",
            options: [
              { value: "all", label: "Semua" },
              { value: "current", label: "Bulan berjalan" },
              { value: "advance", label: "Bulan depan" },
            ],
          },
          { key: "period", label: "Periode", type: "select", options: monthOptions(3, 2) },
        ]}
        values={{ status: statusFilter, kind: kindFilter, period }}
        onFieldChange={(key, v) => {
          if (key === "status") setStatusFilter(v || "pending");
          if (key === "kind") setKindFilter(v || "all");
          if (key === "period") setPeriod(v || currentPeriod());
          setPage(1);
        }}
        onReset={() => {
          setStatusFilter("pending");
          setKindFilter("all");
          setSearchTerm("");
          setPeriod(currentPeriod());
          setPage(1);
        }}
      />

      {error && (
        <div className="bg-red-50 dark:bg-red-950 border border-red-200 dark:border-red-800 text-red-700 dark:text-red-300 text-sm rounded-lg px-4 py-2.5">
          Gagal memuat antrian libur.
        </div>
      )}

      {/* Desktop table (>=lg). Mobile uses MobileRecordCards below. */}
      <div className="hidden lg:block">
      <DataTable
        actionsPosition="left"
        scrollHeightClass="max-h-[68vh]"
        columns={columns}
        data={pagedRows}
        keyExtractor={(r: LiburRequest) => r.id}
        isLoading={isLoading}
        emptyMessage="Tidak ada pengajuan pada filter ini"
        emptyIcon={<CalendarDays className="w-16 h-16" />}
        actions={renderActions}
      />
      </div>

      {/* Mobile cards (<lg) — same data and actions as the desktop table. */}
      <MobileRecordCards
        data={pagedRows}
        keyExtractor={(r: LiburRequest) => r.id}
        isLoading={isLoading}
        emptyMessage="Tidak ada pengajuan pada filter ini"
        emptyIcon={<CalendarDays className="w-16 h-16 text-gray-300 dark:text-gray-600" />}
        renderCard={(r: LiburRequest) => (
          <MobileRecordCard
            icon={<CalendarDays className="h-5 w-5" />}
            title={r.employee?.user?.fullName || r.employee?.nip}
            subtitle={r.employee?.nip || undefined}
            status={statusPill(r.status)}
            meta={[
              { label: "Tanggal libur", value: formatDate(r.date) },
              { label: "Jenis", value: r.kind === "advance" ? "Bulan depan" : "Bulan berjalan" },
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

      <Dialog open={rejectTarget !== null} onOpenChange={(o) => !o && setRejectTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Tolak pengajuan libur</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <div>
              <label className="block text-sm font-medium mb-1">Alasan penolakan</label>
              <Textarea
                value={rejectReason}
                onChange={(e) => setRejectReason(e.target.value)}
                rows={3}
                className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg text-sm"
              />
            </div>
            <div className="flex gap-2">
              <Button variant="outline" className="flex-1" onClick={() => setRejectTarget(null)}>
                Batal
              </Button>
              <Button
                className="flex-1"
                disabled={decisionMutation.isPending}
                onClick={() =>
                  rejectTarget &&
                  decisionMutation.mutate({ id: rejectTarget.id, action: "reject", reason: rejectReason })
                }
              >
                Tolak
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Buat pengajuan libur</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <div>
              <label className="block text-sm font-medium mb-1">Karyawan</label>
              <FormSelect
                value={formEmployee}
                onChange={(e) => setFormEmployee(e.target.value)}
              >
                <option value="">Pilih karyawan</option>
                {(employees ?? []).map((e) => (
                  <option key={e.id} value={e.id}>
                    {e.user?.fullName || e.nip} ({e.nip})
                  </option>
                ))}
              </FormSelect>
            </div>
            <div>
              <label className="block text-sm font-medium mb-1">Tanggal libur</label>
              <input
                type="date"
                value={formDate}
                onChange={(e) => setFormDate(e.target.value)}
                className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg text-sm"
              />
            </div>
            <Button
              className="w-full"
              disabled={!formEmployee || !formDate || createMutation.isPending}
              onClick={() => createMutation.mutate()}
            >
              {createMutation.isPending ? "Menyimpan..." : "Simpan"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
