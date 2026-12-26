import { useState, useEffect } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import { Plus, FileText, CheckCircle, Clock, Award, Trash2, AlertTriangle, Loader2, Pencil } from "lucide-react";
import { toast } from "sonner";
import { contractsService, type Contract } from "@/services/contracts.service";
import { BreadcrumbHeader, StatCard, FilterToolbar, DataTable, StatusDot, RowsPerPageSelect, MobileRecordCard, MobileRecordCards } from "@/components/shared";
import type { Column } from "@/components/shared";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import IntakeDialog from "@/components/hr/IntakeDialog";
import { ContractImportButton } from "./ContractImportDialog";
import ContractEditDialog from "./ContractEditDialog";

const STAGE_LABEL: Record<string, string> = {
  trial: "Trial",
  probation: "Probation",
  pkwt: "PKWT",
  pkwtt: "PKWTT",
};

const STATUS_TONE: Record<string, "ok" | "warn" | "off" | "bad"> = {
  active: "ok",
  draft: "off",
  expired: "bad",
  renewed: "warn",
  terminated: "bad",
};

const STATUS_LABEL: Record<string, string> = {
  active: "Aktif",
  draft: "Draft",
  expired: "Expired",
  renewed: "Renewed",
  terminated: "Terminated",
};

function fmtDate(v: string | null) {
  if (!v) return "—";
  return new Date(v).toLocaleDateString("id-ID", { day: "2-digit", month: "short", year: "numeric" });
}

function fmtRp(v: number | null | undefined) {
  if (v === null || v === undefined) return "—";
  return "Rp " + Number(v).toLocaleString("id-ID");
}

export default function ContractList() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [searchTerm, setSearchTerm] = useState("");
  const [page, setPage] = useState(1);
  const [typeFilter, setTypeFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [intakeOpen, setIntakeOpen] = useState(false);
  const [deleteModalOpen, setDeleteModalOpen] = useState(false);
  const [editContract, setEditContract] = useState<Contract | null>(null);
  const [contractToDelete, setContractToDelete] = useState<{ id: string; contractNumber: string } | null>(null);
  const [limit, setLimit] = useState<10 | 20 | 50 | 100>(20);

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ["contracts", page, limit, searchTerm, typeFilter, statusFilter],
    queryFn: () =>
      contractsService.getAll({
        page,
        limit,
        search: searchTerm || undefined,
        type: typeFilter || undefined,
        status: statusFilter || undefined,
      }),
  });

  useEffect(() => {
    const debounce = setTimeout(() => {
      setPage(1);
      refetch();
    }, 500);
    return () => clearTimeout(debounce);
  }, [searchTerm, refetch]);

  const deleteMutation = useMutation({
    mutationFn: (id: string) => contractsService.remove(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["contracts"] });
      toast.success("Kontrak draft berhasil dihapus");
      setDeleteModalOpen(false);
      setContractToDelete(null);
    },
    onError: (error: any) => {
      toast.error(error.response?.data?.message || "Gagal menghapus kontrak");
    },
  });

  const rows = data?.data ?? [];
  const total = data?.meta?.total ?? rows.length;
  const pagination = data?.meta ?? { page, limit, total, totalPages: 1 };
  const activeCount = rows.filter((r) => r.status === "active").length;
  const expiringCount = rows.filter((r) => {
    if (r.status !== "active" || !r.endDate) return false;
    const days = (new Date(r.endDate).getTime() - Date.now()) / (1000 * 60 * 60 * 24);
    return days >= 0 && days <= 30;
  }).length;
  const pkwttCount = rows.filter((r) => r.type === "pkwtt").length;

  const getPageNumbers = (current: number, totalPages: number): (number | '...')[] => {
    if (totalPages <= 5) return Array.from({ length: totalPages }, (_, i) => i + 1);
    const pages = new Set<number>([1, current - 1, current, current + 1, totalPages]);
    const sorted = [...pages].filter((p) => p >= 1 && p <= totalPages).sort((a, b) => a - b);
    const result: (number | '...')[] = [];
    let prev = 0;
    for (const p of sorted) {
      if (p - prev > 1) result.push('...');
      result.push(p);
      prev = p;
    }
    return result;
  };

  const columns: Column<Contract>[] = [
    {
      key: "contractNumber",
      header: "NIP",
      cell: (row) => (
        <div>
          <div className="font-mono text-[15px] font-medium">{row.employee?.nip ?? "-"}</div>
          {row.changeReason && row.changeReason !== "initial" && (
            <div className="text-xs text-muted-foreground mt-1">{row.changeReason}</div>
          )}
        </div>
      ),
    },
    {
      key: "employee",
      header: "Karyawan",
      cell: (row) => (
        <div className="text-[15px] font-medium">{row.employee?.user?.fullName ?? "-"}</div>
      ),
    },
    {
      key: "type",
      header: "Stage",
      cell: (row) => (
        <span className="inline-flex items-center rounded-md border px-1.5 py-0.5 text-xs text-muted-foreground">
          {STAGE_LABEL[row.type] ?? row.type}
        </span>
      ),
    },
    {
      key: "period",
      header: "Periode",
      cell: (row) => (
        <div className="text-sm">
          {fmtDate(row.startDate)} – {row.endDate ? fmtDate(row.endDate) : "tetap"}
          <div className="text-xs text-muted-foreground mt-1">{fmtRp(row.basicSalary)}</div>
        </div>
      ),
    },
    {
      key: "position",
      header: "Posisi",
      cell: (row) => (
        <div>
          <span className="text-sm">{row.position?.name ?? "-"}</span>
          {row.grade && (
            <span className="ml-2 font-mono text-xs text-muted-foreground">{row.grade.code}</span>
          )}
        </div>
      ),
    },
    {
      key: "location",
      header: "Cabang",
      cell: (row) => {
        const branchNames = (row.contractBranches ?? []).map((cb) =>
          cb.isPrimary ? `${cb.branch.name} (utama)` : cb.branch.name,
        );
        return <span className="text-sm">{branchNames.join(", ") || "-"}</span>;
      },
    },
    {
      key: "status",
      header: "Status",
      cell: (row) => (
        <StatusDot tone={STATUS_TONE[row.status] ?? "off"}>{STATUS_LABEL[row.status] ?? row.status}</StatusDot>
      ),
    },
  ];

  return (
    <div className="w-full space-y-3">
      <BreadcrumbHeader title="Kontrak Karyawan" subtitle="Kontrak kerja — trial, probation, PKWT, PKWTT">
        <div className="flex items-center gap-2">
          <ContractImportButton onImported={() => queryClient.invalidateQueries({ queryKey: ["contracts"] })} />
          <Button size="sm" onClick={() => setIntakeOpen(true)}>
            <Plus className="w-4 h-4" />
            <span>Kontrak Baru</span>
          </Button>
        </div>
      </BreadcrumbHeader>

      {error && (
        <div className="bg-red-50 dark:bg-red-950 border-l-4 border-red-500 rounded-lg p-4 shadow-sm">
          <p className="text-red-800 dark:text-red-200 font-medium">{(error as Error).message || "Terjadi kesalahan"}</p>
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
        <StatCard icon={<FileText className="h-5 w-5" />} label="Total Kontrak" value={isLoading ? "-" : total} />
        <StatCard icon={<CheckCircle className="h-5 w-5" />} label="Aktif" value={isLoading ? "-" : activeCount} />
        <StatCard
          icon={<Clock className="h-5 w-5" />}
          label="Berakhir ≤ 30 hari"
          value={isLoading ? "-" : expiringCount}
        />
        <StatCard icon={<Award className="h-5 w-5" />} label="PKWTT (tetap)" value={isLoading ? "-" : pkwttCount} />
      </div>

      <FilterToolbar
        searchValue={searchTerm}
        onSearchChange={setSearchTerm}
        searchPlaceholder="Cari nomor kontrak..."
        fields={[
          {
            key: "type",
            label: "Stage",
            type: "select",
            options: [
              { value: "trial", label: "Trial" },
              { value: "probation", label: "Probation" },
              { value: "pkwt", label: "PKWT" },
              { value: "pkwtt", label: "PKWTT" },
            ],
          },
          {
            key: "status",
            label: "Status",
            type: "select",
            options: [
              { value: "active", label: "Aktif" },
              { value: "draft", label: "Draft" },
              { value: "expired", label: "Expired" },
              { value: "renewed", label: "Renewed" },
              { value: "terminated", label: "Terminated" },
            ],
          },
        ]}
        values={{ type: typeFilter, status: statusFilter }}
        onFieldChange={(key, v) => {
          if (key === "type") setTypeFilter(v || "");
          if (key === "status") setStatusFilter(v || "");
          setPage(1);
        }}
        onReset={() => {
          setTypeFilter("");
          setStatusFilter("");
          setPage(1);
        }}
      />

      {/* Desktop table (>=lg). Mobile uses MobileRecordCards below. */}
      <div className="hidden lg:block">
        <DataTable
          actionsPosition="left"
          scrollHeightClass="max-h-[68vh]"
          columns={columns}
          data={rows}
          keyExtractor={(t: Contract) => t.id}
          isLoading={isLoading}
          emptyMessage="Tidak ada kontrak ditemukan"
          emptyIcon={<FileText className="w-16 h-16" />}
          onRowClick={(row: Contract) => {
            if (row.employee?.userId) navigate(`/hr/employees/${row.employee.userId}`);
          }}
          actions={(row: Contract) => {
            if (row.status !== "draft") return null;
            return (
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  title="Ubah draft"
                  onClick={(e) => {
                    e.stopPropagation();
                    setEditContract(row);
                  }}
                  className="inline-flex h-8 w-8 items-center justify-center rounded-lg border text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                >
                  <Pencil className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  title="Hapus draft"
                  onClick={(e) => {
                    e.stopPropagation();
                    setContractToDelete({ id: row.id, contractNumber: row.contractNumber });
                    setDeleteModalOpen(true);
                  }}
                  className="inline-flex h-8 w-8 items-center justify-center rounded-lg border text-muted-foreground transition-colors hover:bg-red-50 dark:hover:bg-red-950 hover:text-red-600 dark:hover:text-red-400"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            );
          }}
        />
      </div>

      {/* Mobile cards (<lg) — same data and actions as the desktop table. */}
      <MobileRecordCards
        data={rows}
        keyExtractor={(t: Contract) => t.id}
        isLoading={isLoading}
        emptyMessage="Tidak ada kontrak ditemukan"
        emptyIcon={<FileText className="w-16 h-16 text-gray-300 dark:text-gray-600" />}
        renderCard={(row: Contract) => {
          const branchNames = (row.contractBranches ?? []).map((cb) =>
            cb.isPrimary ? `${cb.branch.name} (utama)` : cb.branch.name,
          );
          const employeeName = row.employee?.user?.fullName ?? "-";
          const employeeUserId = row.employee?.userId;
          return (
            <MobileRecordCard
              icon={<FileText className="h-5 w-5" />}
              title={
                employeeUserId ? (
                  <button
                    type="button"
                    onClick={() => navigate(`/hr/employees/${employeeUserId}`)}
                    className="text-left hover:underline"
                  >
                    {employeeName}
                  </button>
                ) : (
                  employeeName
                )
              }
              subtitle={`${row.employee?.nip ?? "-"} · ${STAGE_LABEL[row.type] ?? row.type}`}
              status={
                <StatusDot tone={STATUS_TONE[row.status] ?? "off"}>
                  {STATUS_LABEL[row.status] ?? row.status}
                </StatusDot>
              }
              meta={[
                { label: "Posisi", value: row.position?.name ?? "-" },
                {
                  label: "Periode",
                  value: `${fmtDate(row.startDate)} – ${row.endDate ? fmtDate(row.endDate) : "tetap"}`,
                },
                { label: "Gaji pokok", value: fmtRp(row.basicSalary) },
                { label: "Cabang", value: branchNames.join(", ") || "-" },
              ]}
              footer={row.contractNumber}
              actions={
                row.status === "draft" ? (
                  <div className="flex items-center justify-end gap-2">
                    <button
                      type="button"
                      title="Ubah draft"
                      onClick={() => setEditContract(row)}
                      className="inline-flex h-8 w-8 items-center justify-center rounded-lg border text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                    >
                      <Pencil className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      title="Hapus draft"
                      onClick={() => {
                        setContractToDelete({ id: row.id, contractNumber: row.contractNumber });
                        setDeleteModalOpen(true);
                      }}
                      className="inline-flex h-8 w-8 items-center justify-center rounded-lg border text-muted-foreground transition-colors hover:bg-red-50 dark:hover:bg-red-950 hover:text-red-600 dark:hover:text-red-400"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                ) : undefined
              }
            />
          );
        }}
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
            Menampilkan {rows.length} dari{' '}
            <span className="font-medium tabular-nums">{pagination.total}</span> kontrak
            <span className="ml-2 text-gray-500 dark:text-gray-400">
              (Halaman {pagination.page} dari {pagination.totalPages})
            </span>
          </div>
          <div className="flex items-center justify-between gap-1 sm:justify-end">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setPage(page - 1)}
              disabled={page === 1}
            >
              Sebelumnya
            </Button>
            <span className="hidden items-center gap-1 sm:flex">
              {getPageNumbers(pagination.page, pagination.totalPages).map((n, i) =>
                n === '...' ? (
                  <span key={`e${i}`} className="px-1 text-gray-400 dark:text-gray-500">
                    …
                  </span>
                ) : (
                  <Button
                    key={n}
                    variant={n === pagination.page ? 'default' : 'outline'}
                    size="sm"
                    className={n === pagination.page ? 'bg-primary text-white' : ''}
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
              onClick={() => setPage(page + 1)}
              disabled={page >= pagination.totalPages}
            >
              Selanjutnya
            </Button>
          </div>
        </div>
      )}

      <IntakeDialog
        open={intakeOpen}
        mode="kontrak"
        onClose={() => setIntakeOpen(false)}
        onSuccess={() => queryClient.invalidateQueries({ queryKey: ["contracts"] })}
      />

      <ContractEditDialog
        contract={editContract}
        open={!!editContract}
        onClose={() => setEditContract(null)}
        onSuccess={() => queryClient.invalidateQueries({ queryKey: ["contracts"] })}
      />

      {/* Delete Confirmation Dialog — draft only */}
      <Dialog
        open={deleteModalOpen}
        onOpenChange={(open) => {
          if (!open) { setDeleteModalOpen(false); setContractToDelete(null); }
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Konfirmasi Hapus</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <div className="flex items-start gap-3">
              <div className="flex-shrink-0 p-2 bg-red-100 rounded-full">
                <AlertTriangle className="w-5 h-5 text-red-600" />
              </div>
              <div className="flex-1">
                <p className="text-sm text-gray-700 mb-2">
                  Apakah Anda yakin ingin menghapus kontrak draft <strong>{contractToDelete?.contractNumber}</strong>?
                </p>
                <p className="text-xs text-gray-500">
                  Hanya kontrak berstatus draft yang dapat dihapus. Kontrak aktif / expired / terminated / renewed
                  adalah arsip dan tidak dapat dihapus.
                </p>
              </div>
            </div>
            <div className="flex gap-3 pt-2">
              <button
                onClick={() => { setDeleteModalOpen(false); setContractToDelete(null); }}
                disabled={deleteMutation.isPending}
                className="flex-1 px-4 py-2 border border-gray-300 rounded-lg hover:bg-gray-50 font-medium transition-colors"
              >Batal</button>
              <button
                onClick={() => { if (contractToDelete) deleteMutation.mutate(contractToDelete.id); }}
                disabled={deleteMutation.isPending}
                className="flex-1 px-4 py-2 bg-red-600 text-white rounded-lg hover:bg-red-700 font-medium transition-colors disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2"
              >
                {deleteMutation.isPending ? (
                  <><Loader2 className="w-4 h-4 animate-spin" /> Menghapus...</>
                ) : 'Hapus'}
              </button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
