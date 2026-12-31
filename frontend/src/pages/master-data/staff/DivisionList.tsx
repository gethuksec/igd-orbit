import { useState, useEffect } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Plus, Edit, Trash2, Building2, AlertTriangle } from "lucide-react";
import { divisionsService, type Division } from "@/services/divisions.service";
import { hrService } from "@/services/hr.service";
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
  departmentId: string;
  isActive: boolean;
  kpiAmount: number | null;
}

const defaultForm: FormData = { name: "", departmentId: "", isActive: true, kpiAmount: null };

export default function DivisionList() {
  const queryClient = useQueryClient();
  const [searchTerm, setSearchTerm] = useState("");
  const [page, setPage] = useState(1);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [limit, setLimit] = useState<10 | 20 | 50 | 100>(20);

  const [formModalOpen, setFormModalOpen] = useState(false);
  const [editing, setEditing] = useState<Division | null>(null);
  const [formData, setFormData] = useState<FormData>(defaultForm);
  const [deleteModalOpen, setDeleteModalOpen] = useState(false);
  const [toDelete, setToDelete] = useState<{ id: string; name: string } | null>(null);

  const { data: departments } = useQuery({
    queryKey: ["departments-options"],
    queryFn: async () => {
      const res = await api.get("/departments");
      const body = res.data;
      return (body?.data ?? []) as { id: string; code: string; name: string }[];
    },
  });

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ["divisions", page, limit, searchTerm, statusFilter],
    queryFn: () =>
      divisionsService.getAll({ page, limit, search: searchTerm || undefined }),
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
  }, [statusFilter]);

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

  const saveMutation = useMutation({
    mutationFn: (payload: any) => {
      if (editing) return api.put(`/divisions/${editing.id}`, payload);
      return api.post("/divisions", payload);
    },
    onSuccess: async (res: any) => {
      const divisionId: string | undefined =
        editing?.id ?? res?.data?.id ?? res?.data?.data?.id ?? res?.id;
      if (divisionId && formData.kpiAmount !== null) {
        try {
          await hrService.upsertKpiConfig(divisionId, { default_amount: formData.kpiAmount });
        } catch (e: any) {
          toast.error(e.response?.data?.message || "Divisi tersimpan, default KPI gagal");
          return;
        }
      }
      queryClient.invalidateQueries({ queryKey: ["divisions"] });
      toast.success(editing ? "Divisi berhasil diupdate" : "Divisi berhasil ditambahkan");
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

  const openEditModal = (row: Division) => {
    setEditing(row);
    setFormData({
      name: row.name || "",
      departmentId: row.departmentId || "",
      isActive: row.isActive ?? true,
      kpiAmount: null,
    });
    setFormModalOpen(true);
    hrService
      .getKpiConfig(row.id)
      .then((cfg: any) => {
        const v = cfg?.defaultAmount ?? cfg?.config?.defaultAmount ?? cfg?.data?.defaultAmount;
        const parsed = toNullableNumber(v);
        if (parsed !== null) {
          setFormData((f) => ({ ...f, kpiAmount: parsed }));
        }
      })
      .catch(() => {});
  };

  const deleteMutation = useMutation({
    mutationFn: (id: string) => api.delete(`/divisions/${id}`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["divisions"] });
      toast.success("Divisi berhasil dihapus");
      setDeleteModalOpen(false);
      setToDelete(null);
    },
    onError: (error: any) => {
      toast.error(error.response?.data?.message || "Gagal menghapus divisi");
    },
  });

  const deptName = (id: string) => departments?.find((d) => d.id === id)?.name || "-";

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

  const columns: Column<Division>[] = [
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
      key: "department",
      header: "Departemen",
      cell: (row) => <span>{row.department?.name || deptName(row.departmentId)}</span>,
    },
    {
      key: "employees",
      header: "Karyawan",
      cell: (row) => <span>{row._count?.employees ?? "-"}</span>,
    },
    {
      key: "positions",
      header: "Jabatan",
      cell: (row) => <span>{row._count?.positions ?? "-"}</span>,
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

  const renderActions = (row: Division) => (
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
  );

  return (
    <div className="w-full space-y-3">
      <BreadcrumbHeader title="Divisi" subtitle="Kelola divisi di bawah departemen">
        <Button
          onClick={openCreateModal}
          className="flex items-center gap-2 bg-white dark:bg-gray-900 text-primary-600 dark:text-primary-400 border border-gray-200 dark:border-gray-700 hover:bg-primary-50 dark:hover:bg-primary-950"
        >
          <Plus className="w-5 h-5" />
          <span>Tambah Divisi</span>
        </Button>
      </BreadcrumbHeader>

      {error && (
        <div className="bg-red-50 dark:bg-red-950 border-l-4 border-red-500 rounded-lg p-4 shadow-sm">
          <p className="text-red-800 dark:text-red-200 font-medium">{(error as Error).message || "Terjadi kesalahan"}</p>
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        <StatCard
          icon={<Building2 className="h-5 w-5" />}
          label="Total Divisi"
          value={isLoading ? "-" : total}
          subtitle="Semua divisi terdaftar"
        />
        <StatCard
          icon={<Building2 className="h-5 w-5" />}
          label="Ditampilkan"
          value={isLoading ? "-" : rows.length}
          subtitle="Divisi pada halaman ini"
        />
        <StatCard
          icon={<Building2 className="h-5 w-5" />}
          label="Divisi Aktif"
          value={isLoading ? "-" : activeCount}
        />
      </div>

      <FilterToolbar
        searchValue={searchTerm}
        onSearchChange={setSearchTerm}
        searchPlaceholder="Cari nama divisi..."
        fields={[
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
        values={{ status: statusFilter === "all" ? "" : statusFilter }}
        onFieldChange={(key, v) => {
          if (key === "status") {
            setStatusFilter((v || "all") as StatusFilter);
            setPage(1);
          }
        }}
        onReset={() => {
          setStatusFilter("all");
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
        keyExtractor={(t: Division) => t.id}
        isLoading={isLoading}
        emptyMessage="Tidak ada divisi ditemukan"
        emptyIcon={<Building2 className="w-16 h-16" />}
        actions={renderActions}
      />
      </div>

      {/* Mobile cards (<lg) — same data and actions as the desktop table. */}
      <MobileRecordCards
        data={rows}
        keyExtractor={(t: Division) => t.id}
        isLoading={isLoading}
        emptyMessage="Tidak ada divisi ditemukan"
        emptyIcon={<Building2 className="w-16 h-16 text-gray-300 dark:text-gray-600" />}
        renderCard={(row: Division) => (
          <MobileRecordCard
            icon={<Building2 className="h-5 w-5" />}
            title={row.name}
            subtitle={row.code || undefined}
            status={
              <StatusDot tone={row.isActive ? "ok" : "off"}>
                {row.isActive ? "Aktif" : "Tidak Aktif"}
              </StatusDot>
            }
            meta={[
              { label: "Departemen", value: row.department?.name || deptName(row.departmentId) },
              { label: "Karyawan", value: row._count?.employees ?? "-" },
              { label: "Jabatan", value: row._count?.positions ?? "-" },
              { label: "Terakhir Diupdate", value: formatDateTimeId(row.updatedAt) },
            ]}
            actions={renderActions(row)}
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
            <span className="font-medium tabular-nums">{pagination.total}</span> divisi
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
            <DialogTitle>{editing ? "Edit Divisi" : "Tambah Divisi"}</DialogTitle>
          </DialogHeader>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!formData.departmentId) {
                toast.error("Departemen wajib dipilih");
                return;
              }
              saveMutation.mutate({
                name: formData.name,
                departmentId: formData.departmentId,
                ...(editing ? { isActive: formData.isActive } : {}),
              });
            }}
            className="space-y-4"
          >
            <div>
              <label className="block text-sm font-medium mb-1">Nama Divisi</label>
              <Input
                value={formData.name}
                onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-primary-500 text-sm"
                placeholder="mis. Assistant Store Sales"
                required
              />
            </div>
            <div>
              <label className="block text-sm font-medium mb-1">Departemen</label>
              <FormSelect
                value={formData.departmentId}
                onChange={(e) => setFormData({ ...formData, departmentId: e.target.value })}
                required
              >
                <option value="">— Pilih departemen —</option>
                {(departments || []).map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </FormSelect>
              <p className="text-xs text-muted-foreground mt-1">
                Struktur bisa diubah kapan saja — pindahkan divisi antar departemen lewat kolom ini.
              </p>
              </div>
              <div>
                <label className="block text-sm font-medium mb-1">Default KPI (Rp)</label>
                <CurrencyInput
                  value={formData.kpiAmount}
                  onValueChange={(v) => setFormData({ ...formData, kpiAmount: v })}
                  className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-primary-500 text-sm"
                  placeholder="mis. 700000"
                />
                <p className="text-xs text-muted-foreground mt-1">
                  Nominal dasar per divisi — payroll menghitung bonus = NILAI × nominal ini.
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
              Apakah Anda yakin ingin menghapus divisi <b>{toDelete?.name}</b>? Tindakan ini akan
              melakukan soft delete: data tidak akan muncul di daftar, tetapi masih tersimpan di database.
              Divisi yang masih punya karyawan atau jabatan tidak bisa dihapus — pindahkan dulu.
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
