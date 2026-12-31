import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Plus, Award, Pencil, Ban, Loader2, Trash2 } from "lucide-react";
import { productGradesService } from "../../services/productGrades.service";
import { BreadcrumbHeader, StatCard, FilterToolbar, DataTable, StatusDot, RowsPerPageSelect, MobileRecordCard, MobileRecordCards } from "@/components/shared";
import type { Column } from "@/components/shared";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { toast } from "sonner";
import { formatDateTimeId } from "@/lib/utils";

type StatusFilter = "all" | "active" | "inactive";

// IGDERP-333 — global product grade master (one list for every category).
export default function ProductGradeList() {
  const queryClient = useQueryClient();
  const [searchTerm, setSearchTerm] = useState("");
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState<10 | 20 | 50 | 100>(20);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");

  const [formModalOpen, setFormModalOpen] = useState(false);
  const [editingGrade, setEditingGrade] = useState<any>(null);
  const [formData, setFormData] = useState({ code: "", name: "", isActive: true });
  const [generatingCode, setGeneratingCode] = useState(false);
  const [deactivateTarget, setDeactivateTarget] = useState<any>(null);
  const [deleteTarget, setDeleteTarget] = useState<any>(null);

  const { data: grades = [], isLoading } = useQuery({
    queryKey: ["product-grades"],
    queryFn: () => productGradesService.list(),
  });

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ["product-grades"] });
  };

  const handleGenerateCode = async () => {
    setGeneratingCode(true);
    try {
      const { code } = await productGradesService.generateCode();
      setFormData((prev) => ({ ...prev, code }));
    } catch {
      toast.error("Gagal generate kode");
    } finally {
      setGeneratingCode(false);
    }
  };

  const saveMutation = useMutation({
    mutationFn: (data: any) => {
      const submitData = { ...data };
      if (!submitData.code) delete submitData.code;
      if (editingGrade) {
        return productGradesService.update(editingGrade.id, submitData);
      }
      return productGradesService.create(submitData);
    },
    onSuccess: () => {
      invalidate();
      toast.success(editingGrade ? "Grade berhasil diupdate" : "Grade berhasil ditambahkan");
      setFormModalOpen(false);
      setEditingGrade(null);
      setFormData({ code: "", name: "", isActive: true });
    },
    onError: (error: any) => {
      toast.error(error.response?.data?.message || "Terjadi kesalahan");
    },
  });

  const deactivateMutation = useMutation({
    mutationFn: (gradeId: string) => productGradesService.update(gradeId, { isActive: false }),
    onSuccess: () => {
      invalidate();
      toast.success("Grade dinonaktifkan");
      setDeactivateTarget(null);
    },
    onError: (error: any) => {
      toast.error(error.response?.data?.message || "Terjadi kesalahan");
      setDeactivateTarget(null);
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (gradeId: string) => productGradesService.delete(gradeId),
    onSuccess: () => {
      invalidate();
      toast.success("Grade berhasil dihapus");
      setDeleteTarget(null);
    },
    onError: (error: any) => {
      toast.error(error.response?.data?.message || "Terjadi kesalahan");
      setDeleteTarget(null);
    },
  });

  const openCreateModal = () => {
    setEditingGrade(null);
    setFormData({ code: "", name: "", isActive: true });
    setFormModalOpen(true);
  };

  const openEditModal = (grade: any) => {
    setEditingGrade(grade);
    setFormData({ code: grade.code || "", name: grade.name || "", isActive: grade.isActive !== false });
    setFormModalOpen(true);
  };

  const handleFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!formData.name.trim()) {
      toast.error("Nama grade wajib diisi");
      return;
    }
    saveMutation.mutate({ ...formData, name: formData.name.trim() });
  };

  const filtered = (grades || []).filter((g: any) => {
    if (statusFilter === "active" && g.isActive === false) return false;
    if (statusFilter === "inactive" && g.isActive !== false) return false;
    if (searchTerm.trim()) {
      const q = searchTerm.trim().toLowerCase();
      return (g.name || "").toLowerCase().includes(q) || (g.code || "").toLowerCase().includes(q);
    }
    return true;
  });

  const activeCount = (grades || []).filter((g: any) => g.isActive !== false).length;

  const totalPages = Math.max(1, Math.ceil(filtered.length / limit));
  const currentPage = Math.min(page, totalPages);
  const paginated = filtered.slice((currentPage - 1) * limit, currentPage * limit);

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

  const formatDate = (dateStr: string) => {
    if (!dateStr) return '-';
    const date = new Date(dateStr);
    return (
      <div>
        <div className="text-sm font-medium text-foreground">
          {date.toLocaleDateString('id-ID', { year: 'numeric', month: 'short', day: 'numeric' })}
        </div>
        <div className="text-xs text-muted-foreground mt-0.5">
          {date.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })}
        </div>
      </div>
    );
  };

  const renderGradeActions = (grade: any) => (
    <div className="flex items-center justify-end gap-2">
      <button
        type="button"
        onClick={() => openEditModal(grade)}
        title="Edit"
        className="inline-flex h-8 w-8 items-center justify-center rounded-lg border text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
      >
        <Pencil className="h-4 w-4" />
      </button>
      {grade.isActive !== false && (
        <button
          type="button"
          onClick={() => setDeactivateTarget(grade)}
          title="Nonaktifkan"
          className="inline-flex h-8 w-8 items-center justify-center rounded-lg border text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
        >
          <Ban className="h-4 w-4" />
        </button>
      )}
      <button
        type="button"
        title="Hapus"
        onClick={() => setDeleteTarget(grade)}
        className="inline-flex h-8 w-8 items-center justify-center rounded-lg border text-muted-foreground transition-colors hover:bg-red-50 dark:hover:bg-red-950 hover:text-red-600 dark:hover:text-red-400"
      >
        <Trash2 className="h-4 w-4" />
      </button>
    </div>
  );

  const columns: Column<any>[] = [
    {
      key: "name",
      stickyLeft: true,
      header: "Grade",
      cell: (grade) => (
        <div className="text-[15px] font-medium text-foreground">{grade.name}</div>
      ),
    },
    {
      key: "code",
      header: "Kode",
      cell: (grade) => (
        <div className="text-sm font-mono text-muted-foreground">{grade.code}</div>
      ),
    },
    {
      key: "isActive",
      header: "Status",
      cell: (grade) => (
        <StatusDot tone={grade.isActive !== false ? "ok" : "off"}>
          {grade.isActive !== false ? "Aktif" : "Nonaktif"}
        </StatusDot>
      ),
    },
    {
      key: "updatedAt",
      header: "Terakhir Diupdate",
      cell: (grade) => formatDate(grade.updatedAt),
    },
  ];

  return (
    <div className="w-full space-y-3">
      <BreadcrumbHeader title="Grade Produk" subtitle="Grade global — berlaku untuk semua kategori">
        <Button onClick={openCreateModal} className="flex items-center gap-2">
          <Plus className="w-5 h-5" />
          <span>Tambah Grade</span>
        </Button>
      </BreadcrumbHeader>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        <StatCard
          icon={<Award className="h-5 w-5" />}
          label="Total Grade"
          value={isLoading ? "-" : grades.length}
          subtitle="Grade global semua kategori"
        />
        <StatCard
          icon={<Award className="h-5 w-5" />}
          label="Grade Aktif"
          value={isLoading ? "-" : activeCount}
          subtitle="Bisa dipakai produk baru"
        />
      </div>

      <FilterToolbar
        searchValue={searchTerm}
        onSearchChange={(value) => {
          setSearchTerm(value);
          setPage(1);
        }}
        searchPlaceholder="Cari nama / kode grade..."
        fields={[
          {
            key: "status",
            label: "Status",
            type: "select",
            options: [
              { value: "active", label: "Aktif" },
              { value: "inactive", label: "Nonaktif" },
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
          setSearchTerm("");
          setPage(1);
        }}
      />

      {/* Desktop table (>=lg). Mobile uses MobileRecordCards below. */}
      <div className="hidden lg:block">
        <DataTable
          actionsPosition="left"
          scrollHeightClass="max-h-[68vh]"
          columns={columns}
          data={paginated}
          keyExtractor={(g: any) => g.id}
          isLoading={isLoading}
          emptyMessage="Belum ada grade (mis. A, B, ORI, KW)"
          emptyIcon={<Award className="w-16 h-16" />}
          actions={renderGradeActions}
        />
      </div>

      {/* Mobile cards (<lg) — same data and actions as the desktop table. */}
      <MobileRecordCards
        data={paginated}
        keyExtractor={(g: any) => g.id}
        isLoading={isLoading}
        emptyMessage="Belum ada grade (mis. A, B, ORI, KW)"
        emptyIcon={<Award className="w-16 h-16 text-gray-300 dark:text-gray-600" />}
        renderCard={(grade: any) => (
          <MobileRecordCard
            icon={<Award className="h-5 w-5" />}
            title={grade.name}
            subtitle={grade.code || undefined}
            status={
              <StatusDot tone={grade.isActive !== false ? "ok" : "off"}>
                {grade.isActive !== false ? "Aktif" : "Nonaktif"}
              </StatusDot>
            }
            actions={renderGradeActions(grade)}
            footer={formatDateTimeId(grade.updatedAt)}
          />
        )}
      />

      {!isLoading && filtered.length > 0 && (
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
            Menampilkan {paginated.length} dari{' '}
            <span className="font-medium tabular-nums">{filtered.length}</span> grade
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
                n === '...' ? (
                  <span key={`e${i}`} className="px-1 text-gray-400 dark:text-gray-500">
                    …
                  </span>
                ) : (
                  <Button
                    key={n}
                    variant={n === currentPage ? 'default' : 'outline'}
                    size="sm"
                    className={n === currentPage ? 'bg-primary text-white' : ''}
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

      {/* Form modal */}
      <Dialog
        open={formModalOpen}
        onOpenChange={(open) => {
          if (!open) {
            setFormModalOpen(false);
            setEditingGrade(null);
            setFormData({ code: "", name: "", isActive: true });
          }
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{editingGrade ? "Edit Grade" : "Tambah Grade"}</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleFormSubmit} className="space-y-4">
            <div>
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                Kode
              </label>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={formData.code}
                  onChange={(e) => setFormData({ ...formData, code: e.target.value.toUpperCase() })}
                  maxLength={10}
                  className="flex-1 min-w-0 px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-primary-500 focus:border-transparent font-mono uppercase"
                  placeholder="Otomatis jika kosong"
                  data-caps="off"
                />
                <button
                  type="button"
                  onClick={handleGenerateCode}
                  disabled={generatingCode}
                  className="shrink-0 px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg hover:bg-gray-50 dark:hover:bg-gray-800 font-medium transition-colors disabled:opacity-50 text-sm"
                >
                  {generatingCode ? "..." : "Generate"}
                </button>
              </div>
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                Nama Grade <span className="text-red-500 dark:text-red-400">*</span>
              </label>
              <Input
                type="text"
                value={formData.name}
                onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-primary-500 focus:border-transparent"
                placeholder="cth: A, B, ORI, KW"
                required
              />
            </div>
            {editingGrade && (
              <div className="flex items-center gap-2">
                <input
                  type="checkbox"
                  id="grade-active"
                  checked={formData.isActive}
                  onChange={(e) => setFormData({ ...formData, isActive: e.target.checked })}
                  className="w-4 h-4 rounded border-gray-300 text-primary-600 focus:ring-primary-500"
                />
                <label htmlFor="grade-active" className="text-sm text-gray-700 dark:text-gray-300">
                  Aktif
                </label>
              </div>
            )}
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" onClick={() => setFormModalOpen(false)}>
                Batal
              </Button>
              <Button type="submit" disabled={saveMutation.isPending}>
                {saveMutation.isPending ? "Menyimpan..." : editingGrade ? "Simpan" : "Tambah"}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Deactivate confirm modal */}
      <Dialog open={!!deactivateTarget} onOpenChange={(open) => { if (!open) setDeactivateTarget(null); }}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Nonaktifkan Grade</DialogTitle>
          </DialogHeader>
          <p className="text-sm text-gray-600 dark:text-gray-400">
            Nonaktifkan grade <span className="font-semibold">"{deactivateTarget?.name}"</span>?
            {deactivateTarget && " Grade yang masih dipakai produk tidak bisa dinonaktifkan."}
          </p>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setDeactivateTarget(null)}>
              Batal
            </Button>
            <Button
              type="button"
              variant="destructive"
              disabled={deactivateMutation.isPending}
              onClick={() => deactivateTarget && deactivateMutation.mutate(deactivateTarget.id)}
            >
              {deactivateMutation.isPending ? "Memproses..." : "Nonaktifkan"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Delete confirm modal */}
      <Dialog open={!!deleteTarget} onOpenChange={(open) => { if (!open) setDeleteTarget(null); }}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Hapus Grade</DialogTitle>
          </DialogHeader>
          <p className="text-sm text-gray-600 dark:text-gray-400">
            Hapus grade <span className="font-semibold">"{deleteTarget?.name}"</span>?
            <span className="block mt-1">
              Tindakan ini akan melakukan soft delete. Data grade tidak akan muncul di daftar, tetapi masih tersimpan di database.
              {deleteTarget && " Grade yang masih dipakai produk tidak bisa dihapus."}
            </span>
          </p>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setDeleteTarget(null)}>
              Batal
            </Button>
            <Button
              type="button"
              variant="destructive"
              disabled={deleteMutation.isPending}
              onClick={() => deleteTarget && deleteMutation.mutate(deleteTarget.id)}
            >
              {deleteMutation.isPending ? <Loader2 className="w-4 h-4 animate-spin" /> : "Hapus"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
