import { useState, useEffect } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Plus, Edit, Trash2, Loader2, Smartphone, AlertTriangle, ListOrdered } from "lucide-react";
import { deviceTypesService } from "../../services/device-types.service";
import { BreadcrumbHeader, StatCard, FilterToolbar, DataTable, StatusDot, RowsPerPageSelect, MobileRecordCard, MobileRecordCards } from "@/components/shared";
import type { Column } from "@/components/shared";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { usePermissions } from "@/hooks/usePermissions";
import { toast } from "sonner";
import { NumberInput } from "@/components/ui/number-input";
import { toNullableNumber } from "@/utils/numberInput";
import { formatDateTimeId } from "@/lib/utils";

type StatusFilter = "all" | "active" | "inactive";

interface DeviceTypeForm {
  name: string;
  isActive: boolean;
  sortOrder: number | null;
}

// IGDERP-169: device type master — strict source for Smart Repair intake (no free "lainnya").
export default function DeviceTypeList() {
  const queryClient = useQueryClient();
  const { hasPermission } = usePermissions();
  const [searchTerm, setSearchTerm] = useState("");
  const [page, setPage] = useState(1);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [limit, setLimit] = useState<10 | 20 | 50 | 100>(20);

  const [formModalOpen, setFormModalOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<any>(null);
  const [formData, setFormData] = useState<DeviceTypeForm>({ name: "", isActive: true, sortOrder: null });
  const [deleteModalOpen, setDeleteModalOpen] = useState(false);
  const [itemToDelete, setItemToDelete] = useState<{ id: string; name: string } | null>(null);

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ["device-types", page, limit, searchTerm, statusFilter],
    queryFn: () =>
      deviceTypesService.getAll({
        page,
        limit,
        search: searchTerm || undefined,
        status: statusFilter,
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

  const items = data?.data || [];
  const pagination = data?.meta || { page: 1, limit: 20, total: 0, totalPages: 1 };

  const saveMutation = useMutation({
    mutationFn: (data: any) => {
      if (editingItem) {
        return deviceTypesService.update(editingItem.id, data);
      }
      return deviceTypesService.create(data);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["device-types"] });
      toast.success(editingItem ? "Tipe perangkat berhasil diupdate" : "Tipe perangkat berhasil ditambahkan");
      setFormModalOpen(false);
      setEditingItem(null);
      setFormData({ name: "", isActive: true, sortOrder: null });
    },
    onError: (err: any) => {
      toast.error(err.response?.data?.message || "Terjadi kesalahan");
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => deviceTypesService.remove(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["device-types"] });
      toast.success("Tipe perangkat berhasil dihapus");
      setDeleteModalOpen(false);
      setItemToDelete(null);
    },
    onError: (err: any) => {
      toast.error(err.response?.data?.message || "Gagal menghapus tipe perangkat");
    },
  });

  const openCreateModal = () => {
    setEditingItem(null);
    setFormData({ name: "", isActive: true, sortOrder: null });
    setFormModalOpen(true);
  };

  const openEditModal = (item: any) => {
    setEditingItem(item);
    setFormData({
      name: item.name || "",
      isActive: item.isActive !== false,
      sortOrder: toNullableNumber(item.sortOrder),
    });
    setFormModalOpen(true);
  };

  const handleFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    saveMutation.mutate({
      name: formData.name,
      isActive: formData.isActive,
      sortOrder:
        formData.sortOrder !== null && formData.sortOrder > 0 ? formData.sortOrder : undefined,
    });
  };

  const activeCount = items.filter((i: any) => i.isActive).length;
  const inactiveCount = items.filter((i: any) => !i.isActive).length;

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

  const renderDeviceTypeActions = (item: any) => (
    <div className="flex items-center justify-end gap-2">
      {hasPermission('service.checkpoint.edit') && (
        <button type="button" onClick={() => openEditModal(item)} title="Edit" className="inline-flex h-8 w-8 items-center justify-center rounded-lg border text-muted-foreground transition-colors hover:bg-muted hover:text-foreground">
          <Edit className="h-4 w-4" />
        </button>
      )}
      {hasPermission('service.checkpoint.delete') && (
        <button
          type="button"
          title="Hapus"
          onClick={() => {
            setItemToDelete({ id: item.id, name: item.name });
            setDeleteModalOpen(true);
          }}
          className="inline-flex h-8 w-8 items-center justify-center rounded-lg border text-muted-foreground transition-colors hover:bg-red-50 dark:hover:bg-red-950 hover:text-red-600 dark:hover:text-red-400"
        >
          <Trash2 className="h-4 w-4" />
        </button>
      )}
    </div>
  );

  const columns: Column<any>[] = [
    {
      key: "name",
      stickyLeft: true,
      header: "Tipe Perangkat",
      cell: (item) => (
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-lg border bg-muted text-muted-foreground">
            <Smartphone className="h-5 w-5" />
          </div>
          <div>
            <div className="text-sm font-semibold text-foreground">{item.name}</div>
            <div className="text-xs text-muted-foreground font-mono">{item.code}</div>
          </div>
        </div>
      ),
    },
    {
      key: "sortOrder",
      header: "Urutan",
      cell: (item) => (
        <div className="flex items-center gap-1.5 text-sm text-muted-foreground">
          <ListOrdered className="w-4 h-4" />
          <span className="font-mono">{item.sortOrder}</span>
        </div>
      ),
    },
    {
      key: "isActive",
      header: "Status",
      cell: (item) => (
        <StatusDot tone={item.isActive ? "ok" : "off"}>
          {item.isActive ? "Aktif" : "Tidak Aktif"}
        </StatusDot>
      ),
    },
    {
      key: "updatedAt",
      header: "Terakhir Diupdate",
      cell: (item) => formatDate(item.updatedAt),
    },
  ];

  return (
    <div className="w-full space-y-3">
      <BreadcrumbHeader title="Tipe Perangkat" subtitle="Master tipe perangkat untuk form Smart Repair">
        {hasPermission('service.checkpoint.create') && (
          <Button onClick={openCreateModal} className="flex items-center gap-2 bg-white dark:bg-gray-900 text-primary-600 dark:text-primary-400 border border-gray-200 dark:border-gray-700 hover:bg-primary-50 dark:hover:bg-primary-950">
            <Plus className="w-5 h-5" />
            <span>Tambah Tipe</span>
          </Button>
        )}
      </BreadcrumbHeader>

      {error && (
        <div className="bg-red-50 dark:bg-red-950 border-l-4 border-red-500 rounded-lg p-4 shadow-sm">
          <p className="text-red-800 dark:text-red-200 font-medium">{(error as Error).message || "Terjadi kesalahan"}</p>
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        <StatCard icon={<Smartphone className="h-5 w-5" />} label="Total Tipe" value={isLoading ? "-" : pagination.total} subtitle="Semua tipe terdaftar" />
        <StatCard icon={<Smartphone className="h-5 w-5" />} label="Tipe Aktif" value={isLoading ? "-" : activeCount} />
        <StatCard icon={<Smartphone className="h-5 w-5" />} label="Tipe Non-Aktif" value={isLoading ? "-" : inactiveCount} />
      </div>

      <FilterToolbar
        searchValue={searchTerm}
        onSearchChange={setSearchTerm}
        searchPlaceholder="Cari tipe perangkat..."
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
        data={items}
        keyExtractor={(i: any) => i.id}
        isLoading={isLoading}
        emptyMessage="Tidak ada tipe perangkat ditemukan"
        emptyIcon={<Smartphone className="w-16 h-16" />}
        actions={renderDeviceTypeActions}
      />
      </div>

      {/* Mobile cards (<lg) — same data and actions as the desktop table. */}
      <MobileRecordCards
        data={items}
        keyExtractor={(i: any) => i.id}
        isLoading={isLoading}
        emptyMessage="Tidak ada tipe perangkat ditemukan"
        emptyIcon={<Smartphone className="w-16 h-16 text-gray-300 dark:text-gray-600" />}
        renderCard={(item: any) => (
          <MobileRecordCard
            icon={<Smartphone className="h-5 w-5" />}
            title={item.name}
            subtitle={item.code || undefined}
            status={
              <StatusDot tone={item.isActive ? "ok" : "off"}>
                {item.isActive ? "Aktif" : "Tidak Aktif"}
              </StatusDot>
            }
            meta={[
              { label: "Urutan", value: item.sortOrder },
              { label: "Dibuat", value: formatDateTimeId(item.createdAt) },
            ]}
            actions={renderDeviceTypeActions(item)}
            footer={formatDateTimeId(item.updatedAt)}
          />
        )}
      />

      {!isLoading && items.length > 0 && (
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
            Menampilkan {items.length} dari{' '}
            <span className="font-medium tabular-nums">{pagination.total}</span> tipe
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
          if (!open) { setFormModalOpen(false); setEditingItem(null); setFormData({ name: "", isActive: true, sortOrder: null }); }
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{editingItem ? "Edit Tipe Perangkat" : "Tambah Tipe Perangkat"}</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleFormSubmit} className="space-y-4">
            <div>
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                Nama Tipe <span className="text-red-500 dark:text-red-400">*</span>
              </label>
              <Input
                type="text" required
                value={formData.name}
                onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-primary-500 focus:border-transparent"
                placeholder="Contoh: Smartwatch, Desktop..."
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Urutan</label>
              <NumberInput
                integer={true}
                value={formData.sortOrder}
                onValueChange={(v) => setFormData({ ...formData, sortOrder: v })}
                className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-primary-500 focus:border-transparent"
                placeholder="0"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Status</label>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setFormData((prev) => ({ ...prev, isActive: !prev.isActive }))}
                  className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors ${formData.isActive ? 'bg-green-500' : 'bg-gray-300 dark:bg-gray-600'}`}
                >
                  <span className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${formData.isActive ? 'translate-x-6' : 'translate-x-1'}`} />
                </button>
                <span className="text-sm text-gray-600 dark:text-gray-400">{formData.isActive ? 'Aktif' : 'Tidak Aktif'}</span>
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setFormModalOpen(false)}>Batal</Button>
              <Button type="submit" disabled={saveMutation.isPending}>
                {saveMutation.isPending ? <Loader2 className="w-4 h-4 animate-spin" /> : null} Simpan
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Delete Modal */}
      <Dialog open={deleteModalOpen} onOpenChange={setDeleteModalOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Hapus Tipe Perangkat</DialogTitle>
          </DialogHeader>
          <div className="flex items-start gap-3">
            <AlertTriangle className="w-5 h-5 text-red-600 dark:text-red-400 shrink-0 mt-0.5" />
            <p className="text-sm text-gray-600 dark:text-gray-400">
              Hapus <b>{itemToDelete?.name}</b>? Tipe yang dipakai service order tidak bisa dihapus — nonaktifkan saja.
            </p>
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setDeleteModalOpen(false)}>Batal</Button>
            <Button
              type="button"
              variant="destructive"
              disabled={deleteMutation.isPending}
              onClick={() => itemToDelete && deleteMutation.mutate(itemToDelete.id)}
            >
              {deleteMutation.isPending ? <Loader2 className="w-4 h-4 animate-spin" /> : null} Hapus
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
