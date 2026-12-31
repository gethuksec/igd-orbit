import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "@/services/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { BreadcrumbHeader, FilterToolbar, DataTable, StatusDot, RowsPerPageSelect, MobileRecordCard, MobileRecordCards } from "@/components/shared";
import type { Column } from "@/components/shared";
import { Building2, Plus, Pencil, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { FormSelect } from '@/components/ui/form-select';

interface Department {
  id: string;
  code: string;
  name: string;
  description?: string;
  level?: number;
  parentDepartmentId?: string | null;
  isActive: boolean;
  parentDepartment?: { id: string; name: string } | null;
  branch?: { id: string; name: string } | null;
  _count?: { employees: number };
}

interface FormData {
  code: string;
  name: string;
  parentDepartmentId: string | undefined;
  isActive: boolean;
}

const defaultForm: FormData = {
  code: "",
  name: "",
  parentDepartmentId: "",
  isActive: true,
};

export default function DepartmentList() {
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState<10 | 20 | 50 | 100>(20);
  const [showModal, setShowModal] = useState(false);
  const [editing, setEditing] = useState<Department | null>(null);
  const [form, setForm] = useState<FormData>(defaultForm);
  const [deleteModalOpen, setDeleteModalOpen] = useState(false);
  const [toDelete, setToDelete] = useState<{ id: string; name: string } | null>(null);
  const queryClient = useQueryClient();

  const { data, isLoading } = useQuery({
    queryKey: ["departments-list", page, limit, search],
    queryFn: async () => {
      const params = new URLSearchParams({ page: String(page), limit: String(limit) });
      if (search) params.set("search", search);
      const res = await api.get("/departments?" + params.toString());
      return res.data as {
        data: Department[];
        meta: { page: number; limit: number; total: number; totalPages: number };
      };
    },
  });

  const departments = data?.data || [];
  const pagination = data?.meta || { page: 1, limit, total: 0, totalPages: 1 };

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

  const createMutation = useMutation({
    mutationFn: (data: FormData) => api.post("/departments", data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["departments-list"] });
      queryClient.invalidateQueries({ queryKey: ["departments"] });
      toast.success("Departemen berhasil dibuat");
      closeModal();
    },
    onError: (err: any) => toast.error(err?.response?.data?.message || "Gagal membuat departemen"),
  });

  const updateMutation = useMutation({
    mutationFn: ({ id, data }: { id: string; data: Omit<FormData, 'parentDepartmentId'> & { parentDepartmentId?: string } }) => api.put("/departments/" + id, data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["departments-list"] });
      queryClient.invalidateQueries({ queryKey: ["departments"] });
      toast.success("Departemen berhasil diupdate");
      closeModal();
    },
    onError: (err: any) => toast.error(err?.response?.data?.message || "Gagal mengupdate departemen"),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => api.delete("/departments/" + id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["departments-list"] });
      queryClient.invalidateQueries({ queryKey: ["departments"] });
      toast.success("Departemen berhasil dihapus");
      setDeleteModalOpen(false);
      setToDelete(null);
    },
    onError: (err: any) => toast.error(err?.response?.data?.message || "Gagal menghapus departemen"),
  });

  const closeModal = () => {
    setShowModal(false);
    setEditing(null);
    setForm(defaultForm);
  };

  const openCreate = () => {
    setForm(defaultForm);
    setEditing(null);
    setShowModal(true);
  };

  const openEdit = (dept: Department) => {
    setEditing(dept);
    setForm({
      code: dept.code,
      name: dept.name,
      parentDepartmentId: dept.parentDepartment?.id || (dept as any).parentDepartmentId || '',
      isActive: dept.isActive,
    });
    setShowModal(true);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const payload = {
      code: form.code,
      name: form.name,
      parentDepartmentId: form.parentDepartmentId || undefined,
      isActive: form.isActive,
    };
    if (editing) {
      updateMutation.mutate({ id: editing.id, data: payload });
    } else {
      createMutation.mutate(payload as any);
    }
  };

  const columns: Column<Department>[] = [
    {
      key: "code",
      header: "Kode",
      stickyLeft: true,
      cell: (dept) => (
        <span className="font-mono text-sm text-gray-500 dark:text-gray-400">{dept.code}</span>
      ),
    },
    {
      key: "name",
      header: "Nama",
      cell: (dept) => (
        <span className="text-sm font-medium text-gray-900 dark:text-gray-100">{dept.name}</span>
      ),
    },
    {
      key: "level",
      header: "Level",
      headerClassName: "text-center",
      className: "text-center",
      cell: (dept) => (
        <span className="font-mono text-xs text-muted-foreground">L{dept.level ?? 1}</span>
      ),
    },
    {
      key: "parentDepartment",
      header: "Induk",
      cell: (dept) => (
        <span className="text-sm text-gray-500 dark:text-gray-400">
          {dept.parentDepartment?.name || "—"}
        </span>
      ),
    },
    {
      key: "branch",
      header: "Cabang",
      cell: (dept) => (
        <span className="text-sm text-gray-500 dark:text-gray-400">{dept.branch?.name || "-"}</span>
      ),
    },
    {
      key: "employees",
      header: "Jml Karyawan",
      headerClassName: "text-center",
      className: "text-center",
      cell: (dept) => (
        <span className="text-sm text-gray-500 dark:text-gray-400">{dept._count?.employees || 0}</span>
      ),
    },
    {
      key: "isActive",
      header: "Status",
      headerClassName: "text-center",
      className: "text-center",
      cell: (dept) => (
        <StatusDot tone={dept.isActive ? "ok" : "off"}>
          {dept.isActive ? "Aktif" : "Nonaktif"}
        </StatusDot>
      ),
    },
  ];

  const renderActions = (dept: Department) => (
    <div className="flex items-center justify-end gap-2">
      <button type="button" onClick={() => openEdit(dept)} title="Edit" className="inline-flex h-8 w-8 items-center justify-center rounded-lg border text-muted-foreground transition-colors hover:bg-muted hover:text-foreground">
        <Pencil className="h-4 w-4" />
      </button>
      <button
        type="button"
        onClick={() => {
          setToDelete({ id: dept.id, name: dept.name });
          setDeleteModalOpen(true);
        }}
        title="Hapus"
        aria-label={`Hapus ${dept.name}`}
        className="inline-flex h-8 w-8 items-center justify-center rounded-lg border text-muted-foreground transition-colors hover:bg-red-50 dark:hover:bg-red-950 hover:text-red-600 dark:hover:text-red-400"
      >
        <Trash2 className="h-4 w-4" />
      </button>
    </div>
  );

  return (
    <div className="w-full space-y-3">
      <BreadcrumbHeader title="Departemen" subtitle="Kelola departemen organisasi">
        <Button onClick={openCreate} className="flex items-center gap-2">
          <Plus className="w-4 h-4" /> Tambah Departemen
        </Button>
      </BreadcrumbHeader>

      {/* Toolbar: search inline + filter popup (IGDERP-110) */}
      <FilterToolbar
        searchValue={search}
        onSearchChange={(v) => {
          setSearch(v);
          setPage(1);
        }}
        searchPlaceholder="Cari departemen..."
        fields={[]}
        values={{}}
        onFieldChange={() => {}}
        onReset={() => {}}
      />

      {/* Desktop table (>=lg). Mobile uses MobileRecordCards below. */}
      <div className="hidden lg:block">
      <DataTable
        actionsPosition="left"
        scrollHeightClass="max-h-[68vh]"
        columns={columns}
        data={departments}
        keyExtractor={(dept: Department) => dept.id}
        isLoading={isLoading}
        emptyMessage="Belum ada data departemen"
        emptyIcon={<Building2 className="w-16 h-16" />}
        actions={renderActions}
      />
      </div>

      {/* Mobile cards (<lg) — same data and actions as the desktop table. */}
      <MobileRecordCards
        data={departments}
        keyExtractor={(dept: Department) => dept.id}
        isLoading={isLoading}
        emptyMessage="Belum ada data departemen"
        emptyIcon={<Building2 className="w-16 h-16 text-gray-300 dark:text-gray-600" />}
        renderCard={(dept: Department) => (
          <MobileRecordCard
            icon={<Building2 className="h-5 w-5" />}
            title={dept.name}
            subtitle={dept.code || undefined}
            status={
              <StatusDot tone={dept.isActive ? "ok" : "off"}>
                {dept.isActive ? "Aktif" : "Nonaktif"}
              </StatusDot>
            }
            meta={[
              { label: "Level", value: `L${dept.level ?? 1}` },
              { label: "Induk", value: dept.parentDepartment?.name || "—" },
              { label: "Cabang", value: dept.branch?.name || "-" },
              { label: "Jml Karyawan", value: dept._count?.employees || 0 },
            ]}
            actions={renderActions(dept)}
          />
        )}
      />

      {!isLoading && departments.length > 0 && (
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
            Menampilkan {departments.length} dari{' '}
            <span className="font-medium tabular-nums">{pagination.total}</span> departemen
            <span className="ml-2 text-gray-500 dark:text-gray-400">
              (Halaman {pagination.page} dari {pagination.totalPages})
            </span>
          </div>
          <div className="flex items-center justify-between gap-1 sm:justify-end">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setPage(page - 1)}
              disabled={page <= 1}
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

      <Dialog open={showModal} onOpenChange={(o) => { if (!o) closeModal(); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{editing ? "Edit Departemen" : "Tambah Departemen"}</DialogTitle>
          </DialogHeader>
        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-sm font-medium mb-1">Kode Departemen *</label>
            <input
              type="text"
              required
              value={form.code}
              onChange={(e) => setForm({ ...form, code: e.target.value })}
              className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-primary-500 font-mono"
              placeholder="Contoh: FIN, SALES, TECH"
              data-caps="off"
            />
          </div>
          <div>
            <label className="block text-sm font-medium mb-1">Nama Departemen *</label>
            <Input
              type="text"
              required
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-primary-500"
              placeholder="Contoh: Sales & Marketing, Finance"
            />
          </div>
          <div>
            <label className="block text-sm font-medium mb-1">Induk (Opsional)</label>
            <FormSelect
              value={form.parentDepartmentId ?? ""}
              onChange={(e) => setForm({ ...form, parentDepartmentId: e.target.value })}
            >
              <option value="">Tanpa induk (level 1)</option>
              {(data?.data || []).filter((d: Department) => !editing || d.id !== editing.id).map((d: Department) => (
                <option key={d.id} value={d.id}>{d.name} (L{d.level ?? 1})</option>
              ))}
            </FormSelect>
            <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">Level anak = induk + 1 (level 0 dicadangkan).</p>
          </div>
          <div className="flex items-center gap-2">
            <input
              type="checkbox"
              id="isActive"
              checked={form.isActive}
              onChange={(e) => setForm({ ...form, isActive: e.target.checked })}
              className="rounded border-gray-300 dark:border-gray-600"
            />
            <label htmlFor="isActive" className="text-sm">Aktif</label>
          </div>
          <div className="flex gap-2 pt-2">
            <Button type="button" variant="outline" className="flex-1" onClick={closeModal}>Batal</Button>
            <Button type="submit" className="flex-1" disabled={createMutation.isPending || updateMutation.isPending}>
              {createMutation.isPending || updateMutation.isPending ? "Menyimpan..." : "Simpan"}
            </Button>
          </div>
        </form>
        </DialogContent>
      </Dialog>

      <Dialog
        open={deleteModalOpen}
        onOpenChange={(open) => {
          if (!open) {
            setDeleteModalOpen(false);
            setToDelete(null);
          }
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Konfirmasi Hapus</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <div className="flex items-start gap-3">
              <div className="flex-1">
                <p className="text-sm text-gray-700 dark:text-gray-300 mb-2">
                  Apakah Anda yakin ingin menghapus departemen <strong>{toDelete?.name}</strong>?
                </p>
                <p className="text-xs text-gray-500 dark:text-gray-400">
                  Tindakan ini akan melakukan soft delete. Data tidak akan muncul di daftar, tetapi masih
                  tersimpan di database.
                </p>
              </div>
            </div>
            <div className="flex gap-3 pt-2">
              <Button
                type="button"
                variant="outline"
                className="flex-1"
                disabled={deleteMutation.isPending}
                onClick={() => {
                  setDeleteModalOpen(false);
                  setToDelete(null);
                }}
              >
                Batal
              </Button>
              <Button
                type="button"
                className="flex-1 bg-red-600 hover:bg-red-700 text-white"
                disabled={deleteMutation.isPending}
                onClick={() => {
                  if (toDelete) deleteMutation.mutate(toDelete.id);
                }}
              >
                {deleteMutation.isPending ? "Menghapus..." : "Hapus"}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
