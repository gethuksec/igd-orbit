import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Check, Eye, Stamp, X } from "lucide-react";
import { hrService, leaveTypeName, type LeaveRequest } from "@/services/hr.service";
import { leaveTypesService } from "@/services/leave-types.service";
import { formatDate } from "@/utils/format";
import { BreadcrumbHeader, FilterToolbar, DataTable, StatusDot, RowsPerPageSelect, MobileRecordCard, MobileRecordCards } from "@/components/shared";
import type { Column } from "@/components/shared";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { usePermissions } from "@/hooks/usePermissions";
import { toast } from "sonner";
import { FormSelect } from '@/components/ui/form-select';
import { Textarea } from '@/components/ui/textarea';

function statusPill(status: string) {
  if (status === "approved") return <StatusDot tone="ok">Disetujui</StatusDot>;
  if (status === "manager_approved") return <StatusDot tone="info">Disetujui atasan</StatusDot>;
  if (status === "rejected") return <StatusDot tone="bad">Ditolak</StatusDot>;
  if (status === "cancelled") return <StatusDot tone="off">Dibatalkan</StatusDot>;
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

export default function ApprovalCutiPage() {
  const queryClient = useQueryClient();
  const { hasAnyRole } = usePermissions();
  // IGDERP-314: mirror LeaveService.approveLeave — step 1 is atasan N+1
  // (HS/SPV see the buttons; the service enforces the holder check).
  // Viewers without an approver role get Detail instead of buttons
  // that would 403.
  const canStep1 = hasAnyRole(["HS", "SPV"]);
  // IGDERP-314 follow-up: step 2 finalizer is CHR, or SPV-HRD as HR head
  // (no CHR user on prod). Mirrors LeaveService.approveLeaveHr.
  const canStep2 = hasAnyRole(["CHR", "SPV-HRD"]);
  const [searchTerm, setSearchTerm] = useState("");
  const [statusFilter, setStatusFilter] = useState("pending");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState<10 | 20 | 50 | 100>(20);
  const [detail, setDetail] = useState<LeaveRequest | null>(null);
  const [rejectTarget, setRejectTarget] = useState<LeaveRequest | null>(null);
  const [rejectReason, setRejectReason] = useState("");
  const [createOpen, setCreateOpen] = useState(false);
  const [fType, setFType] = useState("");
  const [fStart, setFStart] = useState("");
  const [fEnd, setFEnd] = useState("");
  const [fReason, setFReason] = useState("");

  const { data, isLoading, error } = useQuery({
    queryKey: ["approval-cuti", statusFilter, dateFrom, dateTo],
    queryFn: () =>
      hrService.getLeaveRequests({
        status: statusFilter === "all" ? undefined : statusFilter,
        startDate: dateFrom || undefined,
        endDate: dateTo || undefined,
      }),
  });

  // IGDERP-308: self-service lookup — approvers without master-data
  // roles (e.g. HS) can still resolve type names.
  const { data: leaveTypes } = useQuery({
    queryKey: ["leave-types-options"],
    queryFn: () => leaveTypesService.getActiveOptions(),
  });

  const rows = (data?.data ?? []).filter((r: LeaveRequest) => {
    if (!searchTerm) return true;
    const s = searchTerm.toLowerCase();
    return (
      r.employee?.user?.fullName?.toLowerCase().includes(s) ||
      r.employee?.nip?.toLowerCase().includes(s) ||
      leaveTypeName(r.leaveType).toLowerCase().includes(s)
    );
  });

  const total = rows.length;
  const totalPages = Math.max(1, Math.ceil(total / limit));
  const currentPage = Math.min(page, totalPages);
  const pagedRows = rows.slice((currentPage - 1) * limit, currentPage * limit);

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["approval-cuti"] });

  const approveMutation = useMutation({
    mutationFn: (id: string) => hrService.approveLeave(id, {}),
    onSuccess: () => {
      invalidate();
      setDetail(null);
      toast.success("Cuti disetujui");
    },
    onError: (e: any) => toast.error(e.response?.data?.message || "Gagal menyetujui"),
  });

  const rejectMutation = useMutation({
    mutationFn: ({ id, reason }: { id: string; reason: string }) =>
      hrService.rejectLeave(id, { reason }),
    onSuccess: () => {
      invalidate();
      setRejectTarget(null);
      setRejectReason("");
      setDetail(null);
      toast.success("Cuti ditolak");
    },
    onError: (e: any) => toast.error(e.response?.data?.message || "Gagal menolak"),
  });

  // IGDERP-314 follow-up: step-2 finalize from the ERP queue (HR head).
  const approveHrMutation = useMutation({
    mutationFn: (id: string) => hrService.approveLeaveHr(id),
    onSuccess: () => {
      invalidate();
      setDetail(null);
      toast.success("Cuti disetujui final");
    },
    onError: (e: any) => toast.error(e.response?.data?.message || "Gagal finalisasi"),
  });

  const createMutation = useMutation({
    mutationFn: () =>
      hrService.requestLeave({ leave_type: fType, start_date: fStart, end_date: fEnd, reason: fReason }),
    onSuccess: () => {
      invalidate();
      setCreateOpen(false);
      setFType("");
      setFStart("");
      setFEnd("");
      setFReason("");
      toast.success("Pengajuan cuti tercatat");
    },
    onError: (e: any) => toast.error(e.response?.data?.message || "Gagal mengajukan cuti"),
  });

  const columns: Column<LeaveRequest>[] = [
    {
      key: "employee",
      stickyLeft: true,
      header: "Karyawan",
      cell: (r) => (
        <span>
          <span className="block font-medium">{r.employee?.user?.fullName || r.employee?.nip || "-"}</span>
          <span className="block text-xs text-muted-foreground font-mono">{r.employee?.nip}</span>
        </span>
      ),
    },
    { key: "type", header: "Tipe", cell: (r) => <span className="text-sm">{leaveTypeName(r.leaveType)}</span> },
    {
      key: "period",
      header: "Periode",
      cell: (r) => (
        <span className="text-sm font-mono">
          {formatDate(r.startDate)} – {formatDate(r.endDate)} · {r.totalDays} hari
        </span>
      ),
    },
    { key: "status", header: "Status", cell: (r) => statusPill(r.status) },
  ];

  const renderActions = (r: LeaveRequest) => (
    <div className="flex items-center justify-end gap-2">
      {r.status === "pending" && canStep1 ? (
        <>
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
          <button
            type="button"
            title="Tolak"
            aria-label="Tolak"
            onClick={() => setRejectTarget(r)}
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border text-muted-foreground transition-colors hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950 dark:hover:text-red-400"
          >
            <X className="h-4 w-4" />
          </button>
        </>
      ) : r.status === "manager_approved" && canStep2 ? (
        <>
          <button
            type="button"
            title="Final"
            aria-label="Final"
            onClick={() => approveHrMutation.mutate(r.id)}
            disabled={approveHrMutation.isPending}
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
        </>
      ) : (
        <button
          type="button"
          title="Detail"
          aria-label="Detail"
          onClick={() => setDetail(r)}
          className="inline-flex h-8 w-8 items-center justify-center rounded-lg border text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
        >
          <Eye className="h-4 w-4" />
        </button>
      )}
    </div>
  );

  return (
    <div className="space-y-4">
      <BreadcrumbHeader title="Approval cuti" subtitle="Antrian persetujuan cuti karyawan">
        <Button onClick={() => setCreateOpen(true)}>Ajukan cuti</Button>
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
              { value: "manager_approved", label: "Disetujui atasan" },
              { value: "approved", label: "Disetujui" },
              { value: "rejected", label: "Ditolak" },
              { value: "cancelled", label: "Dibatalkan" },
              { value: "all", label: "Semua" },
            ],
          },
          { key: "date", label: "Tanggal", type: "date-range" },
        ]}
        values={{ status: statusFilter, dateFrom, dateTo }}
        onFieldChange={(key, v) => {
          if (key === "status") setStatusFilter(v || "pending");
          if (key === "dateFrom") setDateFrom(v);
          if (key === "dateTo") setDateTo(v);
          setPage(1);
        }}
        onReset={() => {
          setStatusFilter("pending");
          setSearchTerm("");
          setDateFrom("");
          setDateTo("");
          setPage(1);
        }}
      />

      {error && (
        <div className="bg-red-50 dark:bg-red-950 border border-red-200 dark:border-red-800 text-red-700 dark:text-red-300 text-sm rounded-lg px-4 py-2.5">
          Gagal memuat antrian cuti.
        </div>
      )}

      {/* Desktop table (>=lg). Mobile uses MobileRecordCards below. */}
      <div className="hidden lg:block">
      <DataTable
        actionsPosition="left"
        scrollHeightClass="max-h-[68vh]"
        columns={columns}
        data={pagedRows}
        keyExtractor={(r: LeaveRequest) => r.id}
        isLoading={isLoading}
        emptyMessage="Tidak ada pengajuan pada filter ini"
        emptyIcon={<Stamp className="w-16 h-16" />}
        actions={renderActions}
      />
      </div>

      {/* Mobile cards (<lg) — same data and actions as the desktop table. */}
      <MobileRecordCards
        data={pagedRows}
        keyExtractor={(r: LeaveRequest) => r.id}
        isLoading={isLoading}
        emptyMessage="Tidak ada pengajuan pada filter ini"
        emptyIcon={<Stamp className="w-16 h-16 text-gray-300 dark:text-gray-600" />}
        renderCard={(r: LeaveRequest) => (
          <MobileRecordCard
            icon={<Stamp className="h-5 w-5" />}
            title={r.employee?.user?.fullName || r.employee?.nip || "-"}
            subtitle={r.employee?.nip || undefined}
            status={statusPill(r.status)}
            meta={[
              { label: "Tipe", value: leaveTypeName(r.leaveType) },
              {
                label: "Periode",
                value: `${formatDate(r.startDate)} – ${formatDate(r.endDate)} · ${r.totalDays} hari`,
              },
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

      <Dialog open={detail !== null} onOpenChange={(o) => !o && setDetail(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {detail?.employee?.user?.fullName} · {detail && leaveTypeName(detail.leaveType)}
            </DialogTitle>
          </DialogHeader>
          {detail && (
            <div className="space-y-2 text-sm">
              <p>
                <span className="text-muted-foreground">Periode:</span> {formatDate(detail.startDate)} –{" "}
                {formatDate(detail.endDate)} ({detail.totalDays} hari)
              </p>
              <p>
                <span className="text-muted-foreground">Alasan:</span> {detail.reason}
              </p>
              <p>
                <span className="text-muted-foreground">Status:</span> {statusPill(detail.status)}
              </p>
              {detail.status === "pending" && canStep1 && (
                <div className="flex gap-2 pt-2">
                  <Button className="flex-1" onClick={() => approveMutation.mutate(detail.id)}>
                    Setujui
                  </Button>
                  <Button variant="outline" className="flex-1" onClick={() => setRejectTarget(detail)}>
                    Tolak
                  </Button>
                </div>
              )}
              {detail.status === "manager_approved" && canStep2 && (
                <div className="flex gap-2 pt-2">
                  <Button
                    className="flex-1"
                    onClick={() => approveHrMutation.mutate(detail.id)}
                    disabled={approveHrMutation.isPending}
                  >
                    Final
                  </Button>
                  <Button variant="outline" className="flex-1" onClick={() => setRejectTarget(detail)}>
                    Tolak
                  </Button>
                </div>
              )}
            </div>
          )}
        </DialogContent>
      </Dialog>

      <Dialog open={rejectTarget !== null} onOpenChange={(o) => !o && setRejectTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Tolak pengajuan</DialogTitle>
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
                disabled={!rejectReason.trim() || rejectMutation.isPending}
                onClick={() =>
                  rejectTarget && rejectMutation.mutate({ id: rejectTarget.id, reason: rejectReason })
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
            <DialogTitle>Ajukan cuti</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <div>
              <label className="block text-sm font-medium mb-1">Tipe cuti</label>
              <FormSelect
                value={fType}
                onChange={(e) => setFType(e.target.value)}
              >
                <option value="">Pilih tipe</option>
                {(leaveTypes ?? []).map((t: any) => (
                  <option key={t.id} value={t.code}>
                    {t.name}
                  </option>
                ))}
              </FormSelect>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-sm font-medium mb-1">Mulai</label>
                <input
                  type="date"
                  value={fStart}
                  onChange={(e) => setFStart(e.target.value)}
                  className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg text-sm"
                />
              </div>
              <div>
                <label className="block text-sm font-medium mb-1">Selesai</label>
                <input
                  type="date"
                  value={fEnd}
                  onChange={(e) => setFEnd(e.target.value)}
                  className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg text-sm"
                />
              </div>
            </div>
            <div>
              <label className="block text-sm font-medium mb-1">Alasan</label>
              <Textarea
                value={fReason}
                onChange={(e) => setFReason(e.target.value)}
                rows={3}
                className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg text-sm"
              />
            </div>
            <Button
              className="w-full"
              disabled={!fType || !fStart || !fEnd || !fReason.trim() || createMutation.isPending}
              onClick={() => createMutation.mutate()}
            >
              {createMutation.isPending ? "Menyimpan..." : "Ajukan"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
