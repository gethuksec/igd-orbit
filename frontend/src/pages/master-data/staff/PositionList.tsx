import { useState, useEffect } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Plus, Edit, Trash2, Briefcase, AlertTriangle } from "lucide-react";
import { positionsService, type Position } from "@/services/positions.service";
import { api } from "@/services/api";
import { BreadcrumbHeader, StatCard, FilterToolbar, DataTable, StatusDot, RowsPerPageSelect, MobileRecordCard, MobileRecordCards } from "@/components/shared";
import type { Column } from "@/components/shared";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Switch } from "@/components/ui/switch";
import { toast } from "sonner";
import { formatDateTimeId } from "@/lib/utils";
import { FormSelect } from '@/components/ui/form-select';
import { CurrencyInput } from '@/components/ui/currency-input';
import { toNullableNumber } from '@/utils/numberInput';

type StatusFilter = "all" | "active" | "inactive";

interface FormData {
  name: string;
  rank: string;
  divisionId: string;
  departmentId: string;
  minSalary: number | null;
  defaultRoleId: string;
  defaultShiftId: string;
  parentPositionId: string;
  isActive: boolean;
  // IGDERP-393: jabatan-level staff-picker eligibility (client Q2)
  showOnPosPicker: boolean;
  showOnSrPicker: boolean;
  showOnTechnicianPicker: boolean;
  showOnStockRequestPicker: boolean;
}

const defaultForm: FormData = {
  name: "",
  rank: "6",
  divisionId: "",
  departmentId: "",
  minSalary: null,
  defaultRoleId: "",
  defaultShiftId: "",
  parentPositionId: "",
  isActive: true,
  showOnPosPicker: false,
  showOnSrPicker: false,
  showOnTechnicianPicker: false,
  showOnStockRequestPicker: false,
};

const formatRp = (v: number | null | undefined) =>
  v === null || v === undefined
    ? "—"
    : "Rp " + Number(v).toLocaleString("id-ID");

export default function PositionList() {
  const queryClient = useQueryClient();
  const [searchTerm, setSearchTerm] = useState("");
  const [page, setPage] = useState(1);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [rankFilter, setRankFilter] = useState("");
  const [limit, setLimit] = useState<10 | 20 | 50 | 100>(20);

  const [formModalOpen, setFormModalOpen] = useState(false);
  const [editing, setEditing] = useState<Position | null>(null);
  const [formData, setFormData] = useState<FormData>(defaultForm);
  const [deleteModalOpen, setDeleteModalOpen] = useState(false);
  const [toDelete, setToDelete] = useState<{ id: string; name: string } | null>(null);

  const { data: divisions } = useQuery({
    queryKey: ["divisions-options"],
    queryFn: async () => {
      const res = await api.get("/divisions");
      return ((res.data?.data ?? []) as { id: string; name: string }[]);
    },
  });
  const { data: departments } = useQuery({
    queryKey: ["departments-options"],
    queryFn: async () => {
      const res = await api.get("/departments");
      return ((res.data?.data ?? []) as { id: string; name: string }[]);
    },
  });
  const { data: roles } = useQuery({
    queryKey: ["roles-options"],
    queryFn: async () => {
      const res = await api.get("/roles", { params: { limit: 100 } });
      const body = res.data;
      return ((body?.data ?? body ?? []) as { id: string; code: string; name: string }[]);
    },
  });
  const { data: shiftOptions } = useQuery({
    queryKey: ["shifts-options"],
    queryFn: async () => {
      const res = await api.get("/shifts", { params: { limit: 200, status: "active" } });
      return ((res.data?.data ?? []) as { id: string; code: string; name: string }[]);
    },
  });
  const { data: parentOptions } = useQuery({
    queryKey: ["positions-parent-options"],
    queryFn: async () => {
      const res = await positionsService.getAll({ limit: 200 });
      return [...(res.data ?? [])].sort((a, b) => a.rank - b.rank || a.code.localeCompare(b.code));
    },
    staleTime: 60_000,
  });

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ["positions", page, limit, searchTerm, statusFilter, rankFilter],
    queryFn: () =>
      positionsService.getAll({
        page,
        limit,
        search: searchTerm || undefined,
        rank: rankFilter ? Number(rankFilter) : undefined,
      }),
  });

  useEffect(() => {
    const debounce = setTimeout(() => {
      setPage(1);
      refetch();
    }, 500);
    return () => clearTimeout(debounce);
  }, [searchTerm, refetch]);

  useEffect(() => {
    setPage(1);
  }, [statusFilter, rankFilter]);

  const allRows = data?.data || [];
  const rows =
    statusFilter === "all"
      ? allRows
      : allRows.filter((d) => (statusFilter === "active" ? d.isActive : !d.isActive));
  const total = data?.meta?.total ?? data?.total ?? rows.length;
  const totalPages = data?.meta?.totalPages ?? 1;
  const curPage = data?.meta?.page ?? page;
  const pagination = { page: curPage, limit, total, totalPages };
  const activeCount = allRows.filter((d) => d.isActive).length;
  const staffCount = allRows.filter((d) => d.rank === 6).length;

  const saveMutation = useMutation({
    mutationFn: (payload: any) => {
      if (editing) return api.put(`/positions/${editing.id}`, payload);
      return api.post("/positions", payload);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["positions"] });
      toast.success(editing ? "Jabatan berhasil diupdate" : "Jabatan berhasil ditambahkan");
      setFormModalOpen(false);
      setEditing(null);
      setFormData(defaultForm);
    },
    onError: (error: any) => {
      toast.error(error.response?.data?.message || "Terjadi kesalahan");
    },
  });

  const openCreateModal = () => {
    setEditing(null);
    setFormData(defaultForm);
    setFormModalOpen(true);
  };

  const openEditModal = (row: Position) => {
    setEditing(row);
    setFormData({
      name: row.name || "",
      rank: String(row.rank ?? 6),
      divisionId: row.divisionId || "",
      departmentId: row.departmentId || "",
      minSalary: toNullableNumber(row.minSalary),
      defaultRoleId: row.defaultRoleId || "",
      defaultShiftId: row.defaultShiftId || "",
      parentPositionId: row.parentPositionId || row.parentPosition?.id || "",
      isActive: row.isActive ?? true,
      showOnPosPicker: (row as any).showOnPosPicker ?? false,
      showOnSrPicker: (row as any).showOnSrPicker ?? false,
      showOnTechnicianPicker: (row as any).showOnTechnicianPicker ?? false,
      showOnStockRequestPicker: (row as any).showOnStockRequestPicker ?? false,
    });
    setFormModalOpen(true);
  };

  // Only higher levels (smaller rank number) can be the direct atasan, never self.
  const eligibleParents = (parentOptions || []).filter(
    (p) => p.rank < Number(formData.rank) && (!editing || p.id !== editing.id),
  );

  // Rank change can invalidate the chosen atasan — clear it quietly.
  useEffect(() => {
    if (!formData.parentPositionId) return;
    const stillEligible = eligibleParents.some((p) => p.id === formData.parentPositionId);
    if (!stillEligible) setFormData((f) => ({ ...f, parentPositionId: "" }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [formData.rank]);

  const deleteMutation = useMutation({
    mutationFn: (id: string) => api.delete(`/positions/${id}`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["positions"] });
      toast.success("Jabatan berhasil dihapus");
      setDeleteModalOpen(false);
      setToDelete(null);
    },
    onError: (error: any) => {
      toast.error(error.response?.data?.message || "Gagal menghapus jabatan");
    },
  });

  const isStaffRank = Number(formData.rank) === 6;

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

  const columns: Column<Position>[] = [
    {
      key: "name",
      stickyLeft: true,
      header: "Nama",
      cell: (row) => (
        <div>
          <div className="text-[15px] font-medium text-foreground">{row.name}</div>
          <div className="text-xs text-muted-foreground mt-1 font-mono">{row.code || "-"}</div>
        </div>
      ),
    },
    {
      key: "rank",
      header: "Level",
      cell: (row) => (
        <span className="inline-flex items-center px-3 py-1.5 rounded-lg text-xs font-semibold border bg-purple-100 dark:bg-purple-950 text-purple-800 dark:text-purple-200 border-purple-200 dark:border-purple-800">
          L{row.rank}
        </span>
      ),
    },
    {
      key: "grade",
      header: "Grade",
      cell: (row) => {
        // IGDERP-380: one row per title — show its active pivot rungs.
        const rungs = (row.positionGrades || [])
          .filter((p) => p.isActive)
          .map((p) => p.grade)
          .sort((a, b) => a.rank - b.rank);
        if (rungs.length === 0) return <span className="text-muted-foreground">—</span>;
        if (rungs.length === 6)
          return (
            <span className="inline-flex items-center px-3 py-1.5 rounded-lg text-xs font-semibold border bg-blue-100 dark:bg-blue-950 text-blue-800 dark:text-blue-200 border-blue-200 dark:border-blue-800">
              G1–G6
            </span>
          );
        return (
          <span className="inline-flex flex-wrap gap-1">
            {rungs.map((g) => (
              <span
                key={g.id}
                className="inline-flex items-center px-2 py-1 rounded-md text-xs font-semibold border bg-blue-100 dark:bg-blue-950 text-blue-800 dark:text-blue-200 border-blue-200 dark:border-blue-800"
              >
                G{g.rank}
              </span>
            ))}
          </span>
        );
      },
    },
    {
      key: "parent",
      header: "Atasan",
      cell: (row) =>
        row.parentPosition ? (
          <div>
            <div className="text-sm font-medium text-foreground">{row.parentPosition.name}</div>
            <div className="text-xs text-muted-foreground mt-0.5 font-mono">
              {row.parentPosition.code} · L{row.parentPosition.rank}
            </div>
          </div>
        ) : (
          <span className="text-muted-foreground">—</span>
        ),
    },
    {
      key: "division",
      header: "Divisi",
      cell: (row) => <span>{row.division?.name || "-"}</span>,
    },
    {
      key: "defaultShift",
      header: "Default shift",
      cell: (row) =>
        row.defaultShift ? (
          <span className="inline-flex items-center px-2 py-1 rounded-full text-xs font-semibold bg-gray-900 text-white">
            {row.defaultShift.code}
          </span>
        ) : (
          <span className="text-muted-foreground">—</span>
        ),
    },
    {
      key: "minSalary",
      header: "Min. Gaji",
      cell: (row) => <span>{formatRp(row.minSalary)}</span>,
    },
    {
      key: "employees",
      header: "Karyawan",
      cell: (row) => <span>{row._count?.employees ?? "-"}</span>,
    },
    {
      // IGDERP-393: jabatan-level staff-picker eligibility (client Q2)
      key: "picker",
      header: "Picker",
      cell: (row: any) => (
        <span className="inline-flex flex-wrap gap-1">
          {row.showOnPosPicker ? (
            <span className="inline-flex items-center px-2 py-0.5 rounded-md text-xs font-semibold border bg-emerald-100 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-200 border-emerald-200 dark:border-emerald-800">PoS</span>
          ) : null}
          {row.showOnSrPicker ? (
            <span className="inline-flex items-center px-2 py-0.5 rounded-md text-xs font-semibold border bg-sky-100 dark:bg-sky-950 text-sky-800 dark:text-sky-200 border-sky-200 dark:border-sky-800">SR</span>
          ) : null}
          {row.showOnTechnicianPicker ? (
            <span className="inline-flex items-center px-2 py-0.5 rounded-md text-xs font-semibold border bg-amber-100 dark:bg-amber-950 text-amber-800 dark:text-amber-200 border-amber-200 dark:border-amber-800">Teknisi</span>
          ) : null}
          {row.showOnStockRequestPicker ? (
            <span className="inline-flex items-center px-2 py-0.5 rounded-md text-xs font-semibold border bg-rose-100 dark:bg-rose-950 text-rose-800 dark:text-rose-200 border-rose-200 dark:border-rose-800">Stok</span>
          ) : null}
          {!row.showOnPosPicker && !row.showOnSrPicker && !row.showOnTechnicianPicker && !row.showOnStockRequestPicker ? (
            <span className="text-muted-foreground">—</span>
          ) : null}
        </span>
      ),
    },
    {
      key: "isActive",
      header: "Status",
      cell: (row) => (
        <StatusDot tone={row.isActive ? "ok" : "off"}>
          {row.isActive ? "Aktif" : "Tidak Aktif"}
        </StatusDot>
      ),
    },
    {
      key: "updatedAt",
      header: "Terakhir Diupdate",
      cell: (r: any) => (
        <div className="text-sm tabular-nums text-muted-foreground">
          {formatDateTimeId(r.updatedAt)}
        </div>
      ),
    },
  ];

  return (
    <div className="w-full space-y-3">
      <BreadcrumbHeader title="Jabatan" subtitle="Master jabatan — pengganti position teks bebas">
        <Button
          onClick={openCreateModal}
          className="flex items-center gap-2 bg-white dark:bg-gray-900 text-primary-600 dark:text-primary-400 border border-gray-200 dark:border-gray-700 hover:bg-primary-50 dark:hover:bg-primary-950"
        >
          <Plus className="w-5 h-5" />
          <span>Tambah Jabatan</span>
        </Button>
      </BreadcrumbHeader>

      {error && (
        <div className="bg-red-50 dark:bg-red-950 border-l-4 border-red-500 rounded-lg p-4 shadow-sm">
          <p className="text-red-800 dark:text-red-200 font-medium">{(error as Error).message || "Terjadi kesalahan"}</p>
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        <StatCard
          icon={<Briefcase className="h-5 w-5" />}
          label="Total Jabatan"
          value={isLoading ? "-" : total}
          subtitle="Semua jabatan terdaftar"
        />
        <StatCard
          icon={<Briefcase className="h-5 w-5" />}
          label="Jabatan Staff"
          value={isLoading ? "-" : staffCount}
          subtitle="Level 6 — bergelar G1–G6"
        />
        <StatCard
          icon={<Briefcase className="h-5 w-5" />}
          label="Jabatan Aktif"
          value={isLoading ? "-" : activeCount}
        />
      </div>

      <FilterToolbar
        searchValue={searchTerm}
        onSearchChange={setSearchTerm}
        searchPlaceholder="Cari nama jabatan..."
        fields={[
          {
            key: "rank",
            label: "Level",
            type: "select",
            options: [0, 1, 2, 3, 4, 5, 6].map((r) => ({ value: String(r), label: `L${r}` })),
          },
          {
            key: "status",
            label: "Status",
            type: "select",
            options: [
              { value: "active", label: "Aktif" },
              { value: "inactive", label: "Tidak Aktif" },
            ],
          },
        ]}
        values={{ rank: rankFilter, status: statusFilter === "all" ? "" : statusFilter }}
        onFieldChange={(key, v) => {
          if (key === "status") setStatusFilter((v || "all") as StatusFilter);
          if (key === "rank") setRankFilter(v || "");
          setPage(1);
        }}
        onReset={() => {
          setStatusFilter("all");
          setRankFilter("");
          setPage(1);
        }}
      />

      <div className="hidden lg:block">
      <DataTable
        actionsPosition="left"
        scrollHeightClass="max-h-[68vh]"
        columns={columns}
        data={rows}
        keyExtractor={(t: Position) => t.id}
        isLoading={isLoading}
        emptyMessage="Tidak ada jabatan ditemukan"
        emptyIcon={<Briefcase className="w-16 h-16" />}
        actions={(row: Position) => (
          <div className="flex items-center justify-end gap-2">
            <button type="button" onClick={() => openEditModal(row)} title="Edit" className="inline-flex h-8 w-8 items-center justify-center rounded-lg border text-muted-foreground transition-colors hover:bg-muted hover:text-foreground">
              <Edit className="h-4 w-4" />
            </button>
            <button
              type="button"
              title="Hapus"
              aria-label={`Hapus ${row.name}`}
              onClick={() => {
                setToDelete({ id: row.id, name: row.name });
                setDeleteModalOpen(true);
              }}
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border text-muted-foreground transition-colors hover:bg-red-50 dark:hover:bg-red-950 hover:text-red-600 dark:hover:text-red-400"
            >
              <Trash2 className="h-4 w-4" />
            </button>
          </div>
        )}
      />
      </div>

      <MobileRecordCards
        data={rows}
        keyExtractor={(t: Position) => t.id}
        isLoading={isLoading}
        emptyMessage="Tidak ada jabatan ditemukan"
        emptyIcon={<Briefcase className="w-16 h-16 text-gray-300 dark:text-gray-600" />}
        renderCard={(row: Position) => (
          <MobileRecordCard
            icon={<Briefcase className="h-5 w-5" />}
            title={row.name}
            subtitle={row.code || undefined}
            status={
              <StatusDot tone={row.isActive ? "ok" : "off"}>
                {row.isActive ? "Aktif" : "Tidak Aktif"}
              </StatusDot>
            }
            meta={[
              { label: "Level", value: `L${row.rank}` },
              { label: "Divisi", value: row.division?.name || "-" },
              { label: "Min. Gaji", value: formatRp(row.minSalary) },
              { label: "Karyawan", value: row._count?.employees ?? "-" },
            ]}
            actions={
              <div className="flex items-center gap-2">
                <button type="button" onClick={() => openEditModal(row)} title="Edit" className="inline-flex h-8 w-8 items-center justify-center rounded-lg border text-muted-foreground transition-colors hover:bg-muted hover:text-foreground">
                  <Edit className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  title="Hapus"
                  aria-label={`Hapus ${row.name}`}
                  onClick={() => {
                    setToDelete({ id: row.id, name: row.name });
                    setDeleteModalOpen(true);
                  }}
                  className="inline-flex h-8 w-8 items-center justify-center rounded-lg border text-muted-foreground transition-colors hover:bg-red-50 dark:hover:bg-red-950 hover:text-red-600 dark:hover:text-red-400"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            }
            footer={formatDateTimeId(row.updatedAt)}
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
            Menampilkan {rows.length} dari{' '}
            <span className="font-medium tabular-nums">{pagination.total}</span> jabatan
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

      <Dialog
        open={formModalOpen}
        onOpenChange={(open) => {
          if (!open) {
            setFormModalOpen(false);
            setEditing(null);
            setFormData(defaultForm);
          }
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{editing ? "Edit Jabatan" : "Tambah Jabatan"}</DialogTitle>
          </DialogHeader>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              // IGDERP-380: one row per title — staff auto-links G1–G6,
              // non-staff auto-links G1. Rungs are toggled on the Grade page.
              saveMutation.mutate({
                name: formData.name,
                rank: Number(formData.rank),
                divisionId: formData.divisionId || undefined,
                departmentId: formData.departmentId || undefined,
                minSalary: formData.minSalary === null ? undefined : formData.minSalary,
                defaultRoleId: formData.defaultRoleId || undefined,
                defaultShiftId: formData.defaultShiftId || null,
                parentPositionId: formData.parentPositionId || null,
                showOnPosPicker: formData.showOnPosPicker,
                showOnSrPicker: formData.showOnSrPicker,
                showOnTechnicianPicker: formData.showOnTechnicianPicker,
                showOnStockRequestPicker: formData.showOnStockRequestPicker,
                ...(editing ? { isActive: formData.isActive } : {}),
              });
            }}
            className="space-y-4"
          >
            <div>
              <label className="block text-sm font-medium mb-1">Nama Jabatan</label>
              <Input
                value={formData.name}
                onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-primary-500 text-sm"
                placeholder="mis. STAFF WAREHOUSE"
                required
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-sm font-medium mb-1">Level (L0–L6)</label>
                <FormSelect
                  value={formData.rank}
                  onChange={(e) => setFormData({ ...formData, rank: e.target.value })}
                >
                  {[0, 1, 2, 3, 4, 5, 6].map((r) => (
                    <option key={r} value={String(r)}>
                      L{r}
                    </option>
                  ))}
                </FormSelect>
              </div>
              <div>
                <label className="block text-sm font-medium mb-1">Grade</label>
                <p className="text-xs text-muted-foreground border border-dashed border-gray-300 dark:border-gray-600 rounded-lg px-3 py-2">
                  {isStaffRank
                    ? "Staff otomatis mendapat G1–G6. Atur rung aktif di halaman Grade."
                    : "Non-staff otomatis G1 (disembunyikan di halaman Grade)."}
                </p>
              </div>
            </div>
            <div>
              <label className="block text-sm font-medium mb-1">Atasan langsung</label>
              <FormSelect
                value={formData.parentPositionId}
                onChange={(e) => setFormData({ ...formData, parentPositionId: e.target.value })}
              >
                <option value="">— Puncak (tanpa atasan) —</option>
                {eligibleParents.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.code} · {p.name} (L{p.rank})
                  </option>
                ))}
              </FormSelect>
              <p className="text-xs text-muted-foreground mt-1">
                Satu level di atas — yang menyetujui/menolak pengajuan tim ini.
              </p>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-sm font-medium mb-1">Divisi</label>
                <FormSelect
                  value={formData.divisionId}
                  onChange={(e) => setFormData({ ...formData, divisionId: e.target.value })}
                >
                  <option value="">— Tanpa divisi —</option>
                  {(divisions || []).map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                    </option>
                  ))}
                </FormSelect>
              </div>
              <div>
                <label className="block text-sm font-medium mb-1">Departemen</label>
                <FormSelect
                  value={formData.departmentId}
                  onChange={(e) => setFormData({ ...formData, departmentId: e.target.value })}
                >
                  <option value="">— Tanpa departemen —</option>
                  {(departments || []).map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                    </option>
                  ))}
                </FormSelect>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-sm font-medium mb-1">Min. Gaji (Rp)</label>
                <CurrencyInput
                  value={formData.minSalary}
                  onValueChange={(v) => setFormData({ ...formData, minSalary: v })}
                  className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-primary-500 text-sm"
                  placeholder="mis. 3000000"
                />
                <p className="text-xs text-muted-foreground mt-1">
                  Batas bawah saja — tidak ada batas atas.
                </p>
              </div>
              <div>
                <label className="block text-sm font-medium mb-1">Role Default</label>
                <FormSelect
                  value={formData.defaultRoleId}
                  onChange={(e) => setFormData({ ...formData, defaultRoleId: e.target.value })}
                >
                  <option value="">— Tanpa role —</option>
                  {(roles || []).map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.code} — {r.name}
                    </option>
                  ))}
                </FormSelect>
                <p className="text-xs text-muted-foreground mt-1">
                  Saran role saat intake kontrak (bisa dioverride).
                </p>
              </div>
            </div>
            <div>
              <label className="block text-sm font-medium mb-1">Default Shift (opsional)</label>
              <FormSelect
                value={formData.defaultShiftId}
                onChange={(e) => setFormData({ ...formData, defaultShiftId: e.target.value })}
              >
                <option value="">— Tanpa default shift —</option>
                {(shiftOptions || []).map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.code} · {s.name}
                  </option>
                ))}
              </FormSelect>
              <p className="text-xs text-muted-foreground mt-1">
                Dipakai sebagai saran shift saat assign roster &amp; acuan jam attendance bila tanpa roster.
              </p>
            </div>
            {editing && (
              <div>
                <label className="block text-sm font-medium mb-1">Status</label>
                <label className="flex cursor-pointer items-center gap-2.5">
                  <Switch
                    checked={formData.isActive}
                    onCheckedChange={(v) => setFormData({ ...formData, isActive: v })}
                  />
                  <StatusDot tone={formData.isActive ? "ok" : "off"}>
                    {formData.isActive ? "Aktif" : "Tidak Aktif"}
                  </StatusDot>
                </label>
              </div>
            )}
            <div className="rounded-lg border border-gray-200 dark:border-gray-700 p-3 space-y-2">
              <p className="text-sm font-medium">Tampil di pilihan staff</p>
              <label className="flex items-center gap-2 text-sm cursor-pointer">
                <input
                  type="checkbox"
                  checked={formData.showOnPosPicker}
                  onChange={(e) => setFormData({ ...formData, showOnPosPicker: e.target.checked })}
                  className="h-4 w-4 rounded"
                />
                <span>Picker Sales PoS <span className="text-muted-foreground">(CS-side)</span></span>
              </label>
              <label className="flex items-center gap-2 text-sm cursor-pointer">
                <input
                  type="checkbox"
                  checked={formData.showOnSrPicker}
                  onChange={(e) => setFormData({ ...formData, showOnSrPicker: e.target.checked })}
                  className="h-4 w-4 rounded"
                />
                <span>Picker Recipient Smart Repair <span className="text-muted-foreground">(CS + SE)</span></span>
              </label>
              <label className="flex items-center gap-2 text-sm cursor-pointer">
                <input
                  type="checkbox"
                  checked={formData.showOnTechnicianPicker}
                  onChange={(e) => setFormData({ ...formData, showOnTechnicianPicker: e.target.checked })}
                  className="h-4 w-4 rounded"
                />
                <span>Picker Teknisi <span className="text-muted-foreground">(Smart Repair)</span></span>
              </label>
              <label className="flex items-center gap-2 text-sm cursor-pointer">
                <input
                  type="checkbox"
                  checked={formData.showOnStockRequestPicker}
                  onChange={(e) => setFormData({ ...formData, showOnStockRequestPicker: e.target.checked })}
                  className="h-4 w-4 rounded"
                />
                <span>Picker Request Stok <span className="text-muted-foreground">(Intake Outlet)</span></span>
              </label>
            </div>
            <div className="flex gap-2 pt-2">
              <Button type="button" variant="outline" className="flex-1" onClick={() => setFormModalOpen(false)}>
                Batal
              </Button>
              <Button type="submit" className="flex-1" disabled={saveMutation.isPending}>
                {saveMutation.isPending ? "Menyimpan..." : editing ? "Simpan" : "Tambah"}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={deleteModalOpen} onOpenChange={setDeleteModalOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Konfirmasi Hapus</DialogTitle>
          </DialogHeader>
          <div className="flex items-start gap-3 bg-amber-50 dark:bg-amber-950 border border-amber-200 dark:border-amber-800 rounded-lg p-3">
            <AlertTriangle className="w-5 h-5 text-amber-600 dark:text-amber-400 mt-0.5" />
            <p className="text-sm text-amber-800 dark:text-amber-200">
              Apakah Anda yakin ingin menghapus jabatan <b>{toDelete?.name}</b>? Tindakan ini akan
              melakukan soft delete: data tidak akan muncul di daftar, tetapi masih tersimpan di database.
              Jabatan yang masih dipakai karyawan tidak bisa dihapus — pindahkan dulu.
            </p>
          </div>
          <div className="flex gap-2 pt-2">
            <Button type="button" variant="outline" className="flex-1" onClick={() => setDeleteModalOpen(false)}>
              Batal
            </Button>
            <Button
              className="flex-1 bg-red-600 hover:bg-red-700 text-white"
              disabled={deleteMutation.isPending}
              onClick={() => toDelete && deleteMutation.mutate(toDelete.id)}
            >
              {deleteMutation.isPending ? "Menghapus..." : "Hapus"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
