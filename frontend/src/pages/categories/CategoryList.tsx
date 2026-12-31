import { useState, useEffect } from "react";
import { Link } from "react-router-dom";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Plus, Layers, Award, Eye, Edit, Trash2, Save, Loader2 } from "lucide-react";
import { categoriesService } from "../../services/categories.service";
import { toast } from "sonner";
import { BreadcrumbHeader, StatCard, FilterToolbar, DataTable, StatusDot, RowsPerPageSelect, MobileRecordCard, MobileRecordCards } from "@/components/shared";
import type { Column } from "@/components/shared";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { formatDateTimeId } from "@/lib/utils";

type StatusFilter = "all" | "active" | "inactive";

export default function CategoryList() {
  const queryClient = useQueryClient();
  const [searchTerm, setSearchTerm] = useState("");
  const [page, setPage] = useState(1);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [limit, setLimit] = useState<10 | 20 | 50 | 100>(20);
  const [deleteModalOpen, setDeleteModalOpen] = useState(false);
  const [categoryToDelete, setCategoryToDelete] = useState<{ id: string; name: string } | null>(null);

  // Form Modal state
  const [formModalOpen, setFormModalOpen] = useState(false);
  const [editingCategory, setEditingCategory] = useState<any>(null);
  const [formData, setFormData] = useState({ code: "", name: "", description: "", isActive: true });
  const [generatingCode, setGeneratingCode] = useState(false);

  const handleGenerateCode = async () => {
    setGeneratingCode(true);
    try {
      const { code } = await categoriesService.generateCode();
      setFormData((prev) => ({ ...prev, code }));
    } catch {
      toast.error("Gagal generate kode");
    } finally {
      setGeneratingCode(false);
    }
  };

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ["categories", page, limit, searchTerm, statusFilter],
    queryFn: () =>
      categoriesService.getAll({
        page,
        limit,
        search: searchTerm || undefined,
        ...(statusFilter !== "all" ? { 'filter[isActive]': statusFilter === "active" } : {}),
      }),
  });

  useEffect(() => {
    const debounce = setTimeout(() => {
      setPage(1);
      refetch();
    }, 500);
    return () => clearTimeout(debounce);
  }, [searchTerm]);

  useEffect(() => {
    setPage(1);
  }, [statusFilter]);

  const deleteMutation = useMutation({
    mutationFn: (id: string) => categoriesService.delete(id),
    onSuccess: () => {
      toast.success("Kategori berhasil dihapus");
      setDeleteModalOpen(false);
      setCategoryToDelete(null);
      queryClient.invalidateQueries({ queryKey: ["categories"] });
    },
    onError: (error: any) => {
      toast.error(error.response?.data?.message || "Gagal menghapus kategori");
    },
  });

  const saveMutation = useMutation({
    mutationFn: (data: any) => {
      const submitData = { ...data };
      if (!submitData.code) delete submitData.code;
      if (editingCategory) {
        return categoriesService.update(editingCategory.id, submitData);
      }
      return categoriesService.create(submitData);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["categories"] });
      toast.success(editingCategory ? "Kategori berhasil diupdate" : "Kategori berhasil ditambahkan");
      setFormModalOpen(false);
      setEditingCategory(null);
      setFormData({ code: "", name: "", description: "", isActive: true });
    },
    onError: (error: any) => {
      toast.error(error.response?.data?.message || "Terjadi kesalahan");
    },
  });

  const openCreateModal = () => {
    setEditingCategory(null);
    setFormData({ code: "", name: "", description: "", isActive: true });
    setFormModalOpen(true);
  };

  const openEditModal = (category: any) => {
    setEditingCategory(category);
    setFormData({
      code: category.code || "",
      name: category.name || "",
      description: category.description || "",
      isActive: category.isActive !== false,
    });
    setFormModalOpen(true);
  };

  const handleFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    saveMutation.mutate(formData);
  };

  const categories = data?.data || [];
  const pagination = data?.meta || { page: 1, limit: 20, total: 0, totalPages: 1, totalGrades: 0 };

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

  const renderCategoryActions = (category: any) => (
    <div className="flex items-center justify-end gap-2">
      <Link
        to={`/categories/${category.id}`}
        title="Lihat Detail"
        className="inline-flex h-8 w-8 items-center justify-center rounded-lg border text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
      >
        <Eye className="h-4 w-4" />
      </Link>
      <button
        type="button"
        onClick={() => openEditModal(category)}
        title="Edit"
        className="inline-flex h-8 w-8 items-center justify-center rounded-lg border text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
      >
        <Edit className="h-4 w-4" />
      </button>
      <button
        type="button"
        title="Hapus"
        onClick={(e) => {
          e.stopPropagation();
          setCategoryToDelete({ id: category.id, name: category.name });
          setDeleteModalOpen(true);
        }}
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
      header: "Kategori",
      cell: (category) => (
        <div className="text-[15px] font-medium text-foreground">{category.name}</div>
      ),
    },
    {
      key: "code",
      header: "Kode",
      cell: (category) => (
        <div className="text-sm font-mono font-medium tabular-nums text-foreground">
          {category.code || "-"}
        </div>
      ),
    },
    {
      key: "totalStock",
      header: "Total Stok",
      cell: (category) => (
        <div className="text-sm font-medium tabular-nums text-foreground">{category.totalStock ?? 0}</div>
      ),
    },
    {
      key: "totalSku",
      header: "Total SKU",
      cell: (category) => (
        <div className="text-sm font-medium tabular-nums text-foreground">{category.totalSku ?? category.productCount ?? 0}</div>
      ),
    },
    {
      key: "isActive",
      header: "Status",
      cell: (category) => (
        <StatusDot tone={category.isActive ? "ok" : "off"}>
          {category.isActive ? "Aktif" : "Tidak Aktif"}
        </StatusDot>
      ),
    },
    {
      key: "updatedAt",
      header: "Terakhir Diupdate",
      cell: (category) => formatDate(category.updatedAt),
    },
  ];

  return (
    <div className="w-full space-y-3">
      <BreadcrumbHeader title="Manajemen Kategori" subtitle="Kelola kategori produk">
        <Button
          onClick={openCreateModal}
          className="flex items-center gap-2 bg-white dark:bg-gray-900 text-primary-600 dark:text-primary-400 border border-gray-200 dark:border-gray-700 hover:bg-primary-50 dark:hover:bg-primary-950"
        >
          <Plus className="w-5 h-5" />
          <span>Tambah Kategori</span>
        </Button>
      </BreadcrumbHeader>

      {error && (
        <div className="bg-red-50 dark:bg-red-950 border-l-4 border-red-500 rounded-lg p-4 shadow-sm">
          <p className="text-red-800 dark:text-red-200 font-medium">
            {(error as Error).message || "Terjadi kesalahan"}
          </p>
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        <StatCard
          icon={<Layers className="h-5 w-5" />}
          label="Total Kategori"
          value={isLoading ? "-" : pagination.total}
          subtitle="Semua kategori terdaftar"
        />
        <StatCard
          icon={<Award className="h-5 w-5" />}
          label="Total Grade"
          value={isLoading ? "-" : (pagination.totalGrades ?? "-")}
          subtitle="Grade global aktif"
        />
      </div>

      <FilterToolbar
        searchValue={searchTerm}
        onSearchChange={setSearchTerm}
        searchPlaceholder="Cari nama kategori..."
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
          data={categories}
          keyExtractor={(c: any) => c.id}
          isLoading={isLoading}
          emptyMessage="Tidak ada kategori ditemukan"
          emptyIcon={<Layers className="w-16 h-16" />}
          actions={renderCategoryActions}
        />
      </div>

      {/* Mobile cards (<lg) — same data and actions as the desktop table. */}
      <MobileRecordCards
        data={categories}
        keyExtractor={(c: any) => c.id}
        isLoading={isLoading}
        emptyMessage="Tidak ada kategori ditemukan"
        emptyIcon={<Layers className="w-16 h-16 text-gray-300 dark:text-gray-600" />}
        renderCard={(category: any) => (
          <MobileRecordCard
            icon={<Layers className="h-5 w-5" />}
            title={category.name}
            subtitle={category.code || undefined}
            status={
              <StatusDot tone={category.isActive ? "ok" : "off"}>
                {category.isActive ? "Aktif" : "Tidak Aktif"}
              </StatusDot>
            }
            meta={[
              { label: "Total Stok", value: category.totalStock ?? 0 },
              { label: "Total SKU", value: category.totalSku ?? category.productCount ?? 0 },
            ]}
            actions={renderCategoryActions(category)}
            footer={formatDateTimeId(category.updatedAt)}
          />
        )}
      />

      {!isLoading && categories.length > 0 && (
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
            Menampilkan {categories.length} dari{' '}
            <span className="font-medium tabular-nums">{pagination.total}</span> kategori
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

      {/* Form Modal */}
      <Dialog
        open={formModalOpen}
        onOpenChange={(open) => {
          if (!open) {
            setFormModalOpen(false);
            setEditingCategory(null);
            setFormData({ code: "", name: "", description: "", isActive: true });
          }
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{editingCategory ? "Edit Kategori" : "Tambah Kategori"}</DialogTitle>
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
              Nama Kategori <span className="text-red-500 dark:text-red-400">*</span>
            </label>
            <Input
              type="text"
              required
              value={formData.name}
              onChange={(e) => setFormData({ ...formData, name: e.target.value })}
              className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-primary-500 focus:border-transparent"
              placeholder="Nama kategori"
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
              Deskripsi
            </label>
            <Textarea
              value={formData.description}
              onChange={(e) => setFormData({ ...formData, description: e.target.value })}
              rows={3}
              className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-primary-500 focus:border-transparent"
              placeholder="Deskripsi kategori (opsional)"
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
              Status
            </label>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setFormData(prev => ({ ...prev, isActive: !prev.isActive }))}
                className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors ${formData.isActive ? 'bg-green-500' : 'bg-gray-300 dark:bg-gray-600'}`}
              >
                <span className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${formData.isActive ? 'translate-x-6' : 'translate-x-1'}`} />
              </button>
              <span className="text-sm text-gray-600 dark:text-gray-400">{formData.isActive ? 'Aktif' : 'Tidak Aktif'}</span>
            </div>
          </div>
          <div className="flex gap-3 pt-2">
            <button
              type="button"
              onClick={() => {
                setFormModalOpen(false);
                setEditingCategory(null);
                setFormData({ code: "", name: "", description: "", isActive: true });
              }}
              className="flex-1 px-4 py-2 border border-gray-300 dark:border-gray-600 rounded-lg hover:bg-gray-50 dark:hover:bg-gray-800 font-medium transition-colors"
              disabled={saveMutation.isPending}
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={saveMutation.isPending}
              className="flex-1 px-4 py-2 bg-primary-600 text-white rounded-lg hover:bg-primary-700 font-medium transition-colors disabled:opacity-50 flex items-center justify-center gap-2"
            >
              {saveMutation.isPending ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Menyimpan...
                </>
              ) : (
                <>
                  <Save className="w-4 h-4" />
                  Simpan
                </>
              )}
            </button>
          </div>
        </form>
        </DialogContent>
      </Dialog>

      {/* Delete Confirmation Modal */}
      <Dialog
        open={deleteModalOpen}
        onOpenChange={(open) => {
          if (!open) {
            setDeleteModalOpen(false);
            setCategoryToDelete(null);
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
                Apakah Anda yakin ingin menghapus kategori <strong>{categoryToDelete?.name}</strong>?
              </p>
              <p className="text-xs text-gray-500 dark:text-gray-400">
                Tindakan ini akan melakukan soft delete. Data kategori tidak akan muncul di daftar, tetapi masih tersimpan di database.
                Pastikan kategori tidak memiliki produk atau subkategori yang terkait.
              </p>
            </div>
          </div>
          <div className="flex gap-3 pt-2">
            <button
              onClick={() => {
                setDeleteModalOpen(false);
                setCategoryToDelete(null);
              }}
              className="flex-1 px-4 py-2 border border-gray-300 dark:border-gray-600 rounded-lg hover:bg-gray-50 dark:hover:bg-gray-800 font-medium transition-colors"
              disabled={deleteMutation.isPending}
            >
              Batal
            </button>
            <button
              onClick={() => {
                if (categoryToDelete) {
                  deleteMutation.mutate(categoryToDelete.id);
                }
              }}
              disabled={deleteMutation.isPending}
              className="flex-1 px-4 py-2 bg-red-600 text-white rounded-lg hover:bg-red-700 font-medium transition-colors disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2"
            >
              {deleteMutation.isPending ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Menghapus...
                </>
              ) : (
                "Hapus"
              )}
            </button>
          </div>
        </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
