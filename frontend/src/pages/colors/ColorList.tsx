import { useState, useEffect, useRef } from "react";
import { Link } from "react-router-dom";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {Plus, Palette, Eye, Edit, Trash2, Save, Loader2, Upload} from "lucide-react";
import { colorsService } from "../../services/colors.service";
import { api } from "../../services/api";
import { BreadcrumbHeader, StatCard, FilterToolbar, DataTable, StatusDot, RowsPerPageSelect, ExportButton, datedFilename, MobileRecordCard, MobileRecordCards } from "@/components/shared";
import type { Column } from "@/components/shared";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { toast } from "sonner";
import ColorImportModal from "./ColorImportModal";
import { formatDateTimeId } from "@/lib/utils";

type StatusFilter = "all" | "active" | "inactive";

function colorSwatch(name: string): string {
  let hash = 0;
  for (let i = 0; i < name.length; i++) hash = name.charCodeAt(i) + ((hash << 5) - hash);
  return `hsl(${Math.abs(hash) % 360} 70% 45%)`;
}

export default function ColorList() {
  const queryClient = useQueryClient();
  const [searchTerm, setSearchTerm] = useState("");
  const [page, setPage] = useState(1);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [limit, setLimit] = useState<10 | 20 | 50 | 100>(20);

  // Modal state
  const [formModalOpen, setFormModalOpen] = useState(false);
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [editingColor, setEditingColor] = useState<any>(null);
  const [formData, setFormData] = useState({ name: "", notes: "", isActive: true });
  const [deleteModalOpen, setDeleteModalOpen] = useState(false);
  const [colorToDelete, setColorToDelete] = useState<{ id: string; name: string } | null>(null);
  const searchToolbarRef = useRef<HTMLDivElement>(null);

  // FilterToolbar owns the inline search input; keep autocaps off on it.
  useEffect(() => {
    const input = searchToolbarRef.current?.querySelector("input");
    if (input) input.setAttribute("data-caps", "off");
  }, []);

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ["colors", page, limit, searchTerm, statusFilter],
    queryFn: () =>
      colorsService.getAll({
        page,
        limit,
        search: searchTerm || undefined,
        status: statusFilter === "all" ? "all" : statusFilter === "active" ? "active" : "inactive",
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
  }, [statusFilter]);

  const colors = data?.data || [];
  const pagination = data?.meta || {
    page: 1,
    limit: 20,
    total: 0,
    totalPages: 1,
  };

  const saveMutation = useMutation({
    mutationFn: (data: any) => {
      const submitData = { ...data };
      if (editingColor) {
        return api.put(`/colors/${editingColor.id}`, submitData);
      }
      return api.post("/colors", submitData);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["colors"] });
      toast.success(editingColor ? "Warna berhasil diupdate" : "Warna berhasil ditambahkan");
      setFormModalOpen(false);
      setEditingColor(null);
      setFormData({ name: "", notes: "", isActive: true });
    },
    onError: (error: any) => {
      toast.error(error.response?.data?.message || "Terjadi kesalahan");
    },
  });

  const openCreateModal= () => {
    setEditingColor(null);
    setFormData({ name: "", notes: "", isActive: true });
    setFormModalOpen(true);
  };

  const openEditModal = (color: any) => {
    setEditingColor(color);
    setFormData({ name: color.name || "", notes: color.notes || "", isActive: color.isActive !== false });
    setFormModalOpen(true);
  };

  const handleFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    saveMutation.mutate(formData);
  };

  const deleteMutation = useMutation({
    mutationFn: (id: string) => api.delete(`/colors/${id}`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['colors'] });
      toast.success('Warna berhasil dihapus');
      setDeleteModalOpen(false);
      setColorToDelete(null);
    },
    onError: (error: any) => {
      toast.error(error.response?.data?.message || 'Gagal menghapus warna');
    },
  });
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

  const renderColorActions = (color: any) => (
    <div className="flex items-center justify-end gap-2">
      <Link
        to={`/colors/${color.id}`}
        title="Lihat Detail"
        className="inline-flex h-8 w-8 items-center justify-center rounded-lg border text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
      >
        <Eye className="h-4 w-4" />
      </Link>
      <button
        type="button"
        onClick={() => openEditModal(color)}
        title="Edit"
        className="inline-flex h-8 w-8 items-center justify-center rounded-lg border text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
      >
        <Edit className="h-4 w-4" />
      </button>
      <button
        type="button"
        title="Hapus"
        onClick={() => {
          setColorToDelete({ id: color.id, name: color.name });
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
      header: "Warna",
      cell: (color) => (
        <div className="text-[15px] font-medium text-foreground">{color.name}</div>
      ),
    },
    {
      key: "totalSku",
      header: "Total SKU",
      cell: (color) => (
        <div className="text-sm font-medium tabular-nums text-foreground">{color.totalSku ?? color.productCount ?? 0}</div>
      ),
    },
    {
      key: "totalStock",
      header: "Total Stok",
      cell: (color) => (
        <div className="text-sm font-medium tabular-nums text-foreground">{color.totalStock ?? 0}</div>
      ),
    },
    {
      key: "isActive",
      header: "Status",
      cell: (color) => (
        <StatusDot tone={color.isActive ? "ok" : "off"}>
          {color.isActive ? "Aktif" : "Tidak Aktif"}
        </StatusDot>
      ),
    },
    {
      key: "updatedAt",
      header: "Terakhir Diupdate",
      cell: (color) => formatDate(color.updatedAt),
    },
  ];

  return (
    <div className="w-full space-y-3">
      <BreadcrumbHeader title="Manajemen Warna" subtitle="Kelola warna produk">
        <Button
          variant="outline"
          size="sm"
          onClick={() => setImportModalOpen(true)}
          className="flex items-center gap-2"
        >
          <Upload className="w-4 h-4" />
          <span>Import</span>
        </Button>
        <ExportButton
          label="Export"
          filename={() => datedFilename('warna')}
          onExport={() => colorsService.exportColorsXlsx()}
        />
        <Button
          onClick={openCreateModal}
          className="flex items-center gap-2 bg-white dark:bg-gray-900 text-primary-600 dark:text-primary-400 border border-gray-200 dark:border-gray-700 hover:bg-primary-50 dark:hover:bg-primary-950"
        >
          <Plus className="w-5 h-5" />
          <span>Tambah Warna</span>
        </Button>
      </BreadcrumbHeader>

      {error && (
        <div className="bg-red-50 dark:bg-red-950 border-l-4 border-red-500 rounded-lg p-4 shadow-sm">
          <p className="text-red-800 dark:text-red-200 font-medium">
            {(error as Error).message || "Terjadi kesalahan"}
          </p>
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-1 gap-3">
        <StatCard
          icon={<Palette className="h-5 w-5" />}
          label="Total Warna"
          value={isLoading ? "-" : pagination.total}
          subtitle="Semua warna terdaftar"
        />
      </div>

      <div ref={searchToolbarRef}>
        <FilterToolbar
          searchValue={searchTerm}
          onSearchChange={setSearchTerm}
          searchPlaceholder="Cari nama warna..."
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
      </div>

      {/* Desktop table (>=lg). Mobile uses MobileRecordCards below. */}
      <div className="hidden lg:block">
        <DataTable
          actionsPosition="left"
          scrollHeightClass="max-h-[68vh]"
          columns={columns}
          data={colors}
          keyExtractor={(c: any) => c.id}
          isLoading={isLoading}
          emptyMessage="Tidak ada warna ditemukan"
          emptyIcon={<Palette className="w-16 h-16" />}
          actions={renderColorActions}
        />
      </div>

      {/* Mobile cards (<lg) — same data and actions as the desktop table. */}
      <MobileRecordCards
        data={colors}
        keyExtractor={(c: any) => c.id}
        isLoading={isLoading}
        emptyMessage="Tidak ada warna ditemukan"
        emptyIcon={<Palette className="w-16 h-16 text-gray-300 dark:text-gray-600" />}
        renderCard={(color: any) => (
          <MobileRecordCard
            icon={
              <span
                className="h-5 w-5 rounded-full border border-black/10 dark:border-white/20"
                style={{ backgroundColor: colorSwatch(color.name || "") }}
              />
            }
            title={color.name}
            subtitle={color.code || color.notes || undefined}
            status={
              <StatusDot tone={color.isActive ? "ok" : "off"}>
                {color.isActive ? "Aktif" : "Tidak Aktif"}
              </StatusDot>
            }
            meta={[
              { label: "Total SKU", value: color.totalSku ?? color.productCount ?? 0 },
              { label: "Total Stok", value: color.totalStock ?? 0 },
            ]}
            actions={renderColorActions(color)}
            footer={formatDateTimeId(color.updatedAt)}
          />
        )}
      />

      {!isLoading && colors.length > 0 && (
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
            Menampilkan {colors.length} dari{' '}
            <span className="font-medium tabular-nums">{pagination.total}</span> warna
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
            setEditingColor(null);
            setFormData({ name: "", notes: "", isActive: true });
          }
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{editingColor ? "Edit Warna" : "Tambah Warna"}</DialogTitle>
          </DialogHeader>
        <form onSubmit={handleFormSubmit} className="space-y-4">
          <div>
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
              Nama Warna <span className="text-red-500 dark:text-red-400">*</span>
            </label>
            <Input
              type="text"
              required
              value={formData.name}
              onChange={(e) => setFormData({ ...formData, name: e.target.value })}
              className="w-full"
              placeholder="Nama warna"
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
              Catatan
            </label>
            <Textarea
              value={formData.notes}
              onChange={(e) => setFormData({ ...formData, notes: e.target.value })}
              rows={3}
              className="w-full"
              placeholder="Catatan warna (opsional)"
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Status</label>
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
                setEditingColor(null);
                setFormData({ name: "", notes: "", isActive: true });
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

      {/* Delete Confirmation Dialog */}
      <Dialog
        open={deleteModalOpen}
        onOpenChange={(open) => {
          if (!open) { setDeleteModalOpen(false); setColorToDelete(null); }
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
                  Apakah Anda yakin ingin menghapus warna <strong>{colorToDelete?.name}</strong>?
                </p>
                <p className="text-xs text-gray-500 dark:text-gray-400">
                  Tindakan ini akan melakukan soft delete. Data tidak akan muncul di daftar, tetapi masih tersimpan di database.
                </p>
              </div>
            </div>
            <div className="flex gap-3 pt-2">
              <button
                onClick={() => { setDeleteModalOpen(false); setColorToDelete(null); }}
                disabled={deleteMutation.isPending}
                className="flex-1 px-4 py-2 border border-gray-300 dark:border-gray-600 rounded-lg hover:bg-gray-50 dark:hover:bg-gray-800 font-medium transition-colors"
              >Batal</button>
              <button
                onClick={() => { if (colorToDelete) deleteMutation.mutate(colorToDelete.id); }}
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
      </Dialog>

      {/* Import Excel Modal (xlsx 3-step) */}
      <ColorImportModal
        open={importModalOpen}
        onClose={() => setImportModalOpen(false)}
        onImported={() => {
          refetch();
          queryClient.invalidateQueries({ queryKey: ['colors'] });
        }}
      />
    </div>
  );
}
