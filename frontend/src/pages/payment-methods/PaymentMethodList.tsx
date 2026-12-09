import { useState, useEffect } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Plus, Edit, Trash2, Save, Loader2, Wallet, Lock } from "lucide-react";
import { paymentMethodsService } from "../../services/payment-methods.service";
import { BreadcrumbHeader, StatCard, FilterToolbar, DataTable, StatusDot } from "@/components/shared";
import type { Column } from "@/components/shared";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { toast } from "sonner";
import { formatDateTimeId } from "@/lib/utils";

type StatusFilter = "all" | "active" | "inactive";

const EMPTY_FORM = { code: "", name: "", showInPos: true, showInSr: false, isActive: true };

function Toggle({
  checked,
  disabled,
  onChange,
  title,
}: {
  checked: boolean;
  disabled?: boolean;
  onChange: (next: boolean) => void;
  title?: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      title={title}
      disabled={disabled}
      onClick={(e) => {
        e.stopPropagation();
        onChange(!checked);
      }}
      className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${checked ? "bg-green-500" : "bg-gray-300 dark:bg-gray-600"}`}
    >
      <span className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${checked ? "translate-x-6" : "translate-x-1"}`} />
    </button>
  );
}

export default function PaymentMethodList() {
  const queryClient = useQueryClient();
  const [searchTerm, setSearchTerm] = useState("");
  const [page, setPage] = useState(1);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const limit = 20;

  // Modal state
  const [formModalOpen, setFormModalOpen] = useState(false);
  const [editingMethod, setEditingMethod] = useState<any>(null);
  const [formData, setFormData] = useState(EMPTY_FORM);
  const [deleteModalOpen, setDeleteModalOpen] = useState(false);
  const [methodToDelete, setMethodToDelete] = useState<{ id: string; name: string } | null>(null);

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ["payment-methods", page, searchTerm, statusFilter],
    queryFn: () =>
      paymentMethodsService.getAll({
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

  const paymentMethods = data?.data || [];
  const pagination = data?.meta || {
    page: 1,
    limit: 20,
    total: 0,
    totalPages: 1,
  };

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["payment-methods"] });

  const saveMutation = useMutation({
    mutationFn: (data: any) => {
      if (editingMethod) {
        return paymentMethodsService.update(editingMethod.id, data);
      }
      return paymentMethodsService.create(data);
    },
    onSuccess: () => {
      invalidate();
      toast.success(editingMethod ? "Metode berhasil diupdate" : "Metode berhasil ditambahkan");
      setFormModalOpen(false);
      setEditingMethod(null);
      setFormData(EMPTY_FORM);
    },
    onError: (error: any) => {
      toast.error(error.response?.data?.message || "Terjadi kesalahan");
    },
  });

  const toggleMutation = useMutation({
    mutationFn: ({ id, patch }: { id: string; patch: any }) =>
      paymentMethodsService.update(id, patch),
    onSuccess: () => {
      invalidate();
    },
    onError: (error: any) => {
      toast.error(error.response?.data?.message || "Gagal mengubah toggle");
      invalidate();
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => paymentMethodsService.delete(id),
    onSuccess: () => {
      invalidate();
      toast.success("Metode berhasil dihapus");
      setDeleteModalOpen(false);
      setMethodToDelete(null);
    },
    onError: (error: any) => {
      toast.error(error.response?.data?.message || "Gagal menghapus metode");
    },
  });

  const openCreateModal = () => {
    setEditingMethod(null);
    setFormData(EMPTY_FORM);
    setFormModalOpen(true);
  };

  const openEditModal = (method: any) => {
    setEditingMethod(method);
    setFormData({
      code: method.code || "",
      name: method.name || "",
      showInPos: method.showInPos ?? true,
      showInSr: method.showInSr ?? false,
      isActive: method.isActive ?? true,
    });
    setFormModalOpen(true);
  };

  const handleFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const payload: any = {
      name: formData.name,
      showInPos: formData.showInPos,
      showInSr: formData.showInSr,
      isActive: formData.isActive,
    };
    if (!editingMethod && formData.code.trim()) payload.code = formData.code.trim().toLowerCase();
    saveMutation.mutate(payload);
  };

  const activeCount = paymentMethods.filter((e: any) => e.isActive).length;
  const posCount = paymentMethods.filter((e: any) => e.isActive && e.showInPos).length;
  const srCount = paymentMethods.filter((e: any) => e.isActive && e.showInSr).length;

  const columns: Column<any>[] = [
    {
      key: "name",
      stickyLeft: true,
      header: "Metode Pembayaran",
      cell: (method) => (
        <div className="flex items-center gap-4">
          <div className="flex h-10 w-10 items-center justify-center rounded-lg border bg-muted text-muted-foreground">
            <Wallet className="h-5 w-5" />
          </div>
          <div>
            <div className="flex items-center gap-2 text-[15px] font-medium text-foreground">
              {method.name}
              {method.isSystem && (
                <span className="inline-flex items-center rounded-md border bg-muted px-1.5 py-0.5 text-[10px] font-semibold text-muted-foreground">
                  Sistem
                </span>
              )}
            </div>
            <div className="text-xs text-muted-foreground mt-1 font-mono">
              {method.code || "-"}
            </div>
          </div>
        </div>
      ),
    },
    {
      key: "showInPos",
      header: "POS",
      cell: (method: any) =>
        method.isSystem ? (
          <span className="text-xs font-semibold text-green-700 dark:text-green-300">Selalu on</span>
        ) : (
          <Toggle
            checked={!!method.showInPos}
            title={method.showInPos ? "Matikan untuk POS" : "Nyalakan untuk POS"}
            onChange={(next) => toggleMutation.mutate({ id: method.id, patch: { showInPos: next } })}
          />
        ),
    },
    {
      key: "showInSr",
      header: "Retur",
      cell: (method: any) =>
        method.isSystem ? (
          <span className="text-xs font-semibold text-green-700 dark:text-green-300">Selalu on</span>
        ) : (
          <Toggle
            checked={!!method.showInSr}
            title={method.showInSr ? "Matikan untuk retur" : "Nyalakan untuk retur"}
            onChange={(next) => toggleMutation.mutate({ id: method.id, patch: { showInSr: next } })}
          />
        ),
    },
    {
      key: "isActive",
      header: "Status",
      cell: (method) => (
        <StatusDot tone={method.isActive ? "ok" : "off"}>
          {method.isActive ? "Aktif" : "Tidak Aktif"}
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
      <BreadcrumbHeader title="Manajemen Metode Pembayaran" subtitle="Kelola metode bayar + toggle tampil di POS dan Retur">
        <Button onClick={openCreateModal} className="flex items-center gap-2 bg-white dark:bg-gray-900 text-primary-600 dark:text-primary-400 border border-gray-200 dark:border-gray-700 hover:bg-primary-50 dark:hover:bg-primary-950">
          <Plus className="w-5 h-5" />
          <span>Tambah Metode</span>
        </Button>
      </BreadcrumbHeader>

      {error && (
        <div className="bg-red-50 dark:bg-red-950 border-l-4 border-red-500 rounded-lg p-4 shadow-sm">
          <p className="text-red-800 dark:text-red-200 font-medium">
            {(error as Error).message || "Terjadi kesalahan"}
          </p>
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
        <StatCard
          icon={<Wallet className="h-5 w-5" />}
          label="Total Metode"
          value={isLoading ? "-" : pagination.total}
          subtitle="Semua metode terdaftar"
        />
        <StatCard
          icon={<Wallet className="h-5 w-5" />}
          label="Aktif"
          value={isLoading ? "-" : activeCount}
          subtitle="Metode pada halaman ini"
        />
        <StatCard
          icon={<Wallet className="h-5 w-5" />}
          label="Aktif di POS"
          value={isLoading ? "-" : posCount}
          subtitle="Tampil di Metode Bayar"
        />
        <StatCard
          icon={<Wallet className="h-5 w-5" />}
          label="Aktif di Retur"
          value={isLoading ? "-" : srCount}
          subtitle="Pilihan refund Tunai"
        />
      </div>

      <FilterToolbar
        searchValue={searchTerm}
        onSearchChange={setSearchTerm}
        searchPlaceholder="Cari nama / kode metode..."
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

      <DataTable
        actionsPosition="left"
        columns={columns}
        data={paymentMethods}
        keyExtractor={(e: any) => e.id}
        isLoading={isLoading}
        emptyMessage="Tidak ada metode pembayaran ditemukan"
        emptyIcon={<Wallet className="w-16 h-16" />}
        actions={(method: any) => (
          <div className="flex items-center justify-end gap-1">
            {method.isSystem ? (
              <span
                title="Metode sistem tidak dapat diubah"
                className="inline-flex h-8 w-8 items-center justify-center text-muted-foreground"
              >
                <Lock className="h-4 w-4" />
              </span>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => openEditModal(method)}
                  title="Edit"
                  className="inline-flex h-8 w-8 items-center justify-center rounded-lg border text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                >
                  <Edit className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  title="Hapus"
                  onClick={() => {
                    setMethodToDelete({ id: method.id, name: method.name });
                    setDeleteModalOpen(true);
                  }}
                  className="inline-flex h-8 w-8 items-center justify-center rounded-lg border text-muted-foreground transition-colors hover:bg-red-50 dark:hover:bg-red-950 hover:text-red-600 dark:hover:text-red-400"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </>
            )}
          </div>
        )}
      />

      {!isLoading && paymentMethods.length > 0 && (
        <div className="border bg-muted px-4 py-3 rounded-xl">
          <div className="flex items-center justify-between">
            <div className="text-sm text-muted-foreground">
              Menampilkan{" "}
              <span className="font-medium tabular-nums text-foreground">
                {paymentMethods.length}
              </span>{" "}
              dari{" "}
              <span className="font-medium tabular-nums text-foreground">
                {pagination.total}
              </span>{" "}
              metode
              <span className="ml-2 text-muted-foreground">
                (Halaman {pagination.page} dari {pagination.totalPages})
              </span>
            </div>
            <div className="flex gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setPage(page - 1)}
                disabled={page === 1}
              >
                Sebelumnya
              </Button>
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
        </div>
      )}

      {/* Form Modal */}
      <Dialog
        open={formModalOpen}
        onOpenChange={(open) => {
          if (!open) { setFormModalOpen(false); setEditingMethod(null); setFormData(EMPTY_FORM); }
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{editingMethod ? "Edit Metode Pembayaran" : "Tambah Metode Pembayaran"}</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleFormSubmit} className="space-y-4">
            {editingMethod?.isSystem && (
              <div className="flex items-center gap-2 rounded-lg border bg-muted px-3 py-2 text-xs text-muted-foreground">
                <Lock className="h-4 w-4 shrink-0" />
                Metode sistem tidak dapat diubah maupun dinonaktifkan.
              </div>
            )}
            <div>
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                Nama Metode <span className="text-red-500 dark:text-red-400">*</span>
              </label>
              <input
                type="text" required
                value={formData.name}
                onChange={(e) => setFormData(prev => ({ ...prev, name: e.target.value }))}
                disabled={!!editingMethod?.isSystem}
                className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-primary-500 focus:border-transparent disabled:bg-muted disabled:text-muted-foreground"
                placeholder="Contoh: Tunai, Transfer, QRIS"
              />
            </div>
            {!editingMethod && (
              <div>
                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                  Kode (opsional)
                </label>
                <input
                  type="text"
                  value={formData.code}
                  onChange={(e) => setFormData(prev => ({ ...prev, code: e.target.value }))}
                  className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-primary-500 focus:border-transparent font-mono"
                  placeholder="Otomatis dari nama bila kosong"
                />
              </div>
            )}
            <div className="grid grid-cols-2 gap-3">
              <div className="rounded-lg border border-gray-200 dark:border-gray-700 px-3 py-2">
                <div className="text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Tampil di POS</div>
                <div className="flex items-center gap-2">
                  <Toggle checked={formData.showInPos} disabled={!!editingMethod?.isSystem} onChange={(next) => setFormData(prev => ({ ...prev, showInPos: next }))} />
                  <span className="text-sm text-gray-600 dark:text-gray-400">{formData.showInPos ? "On" : "Off"}</span>
                </div>
              </div>
              <div className="rounded-lg border border-gray-200 dark:border-gray-700 px-3 py-2">
                <div className="text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Refund Retur</div>
                <div className="flex items-center gap-2">
                  <Toggle checked={formData.showInSr} disabled={!!editingMethod?.isSystem} onChange={(next) => setFormData(prev => ({ ...prev, showInSr: next }))} />
                  <span className="text-sm text-gray-600 dark:text-gray-400">{formData.showInSr ? "On" : "Off"}</span>
                </div>
              </div>
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                Status
              </label>
              <div className="flex items-center gap-2">
                <Toggle checked={formData.isActive} disabled={!!editingMethod?.isSystem} onChange={(next) => setFormData(prev => ({ ...prev, isActive: next }))} />
                <span className="text-sm text-gray-600 dark:text-gray-400">{formData.isActive ? "Aktif" : "Tidak Aktif"}</span>
              </div>
            </div>
            <div className="flex gap-3 pt-2">
              <button
                type="button"
                onClick={() => { setFormModalOpen(false); setEditingMethod(null); setFormData(EMPTY_FORM); }}
                className="flex-1 px-4 py-2 border border-gray-300 dark:border-gray-600 rounded-lg hover:bg-gray-50 dark:hover:bg-gray-800 font-medium transition-colors"
                disabled={saveMutation.isPending}
              >Batal</button>
              <button
                type="submit"
                disabled={saveMutation.isPending || !!editingMethod?.isSystem}
                className="flex-1 px-4 py-2 bg-primary-600 text-white rounded-lg hover:bg-primary-700 font-medium transition-colors disabled:opacity-50 flex items-center justify-center gap-2"
              >
                {saveMutation.isPending ? (
                  <><Loader2 className="w-4 h-4 animate-spin" /> Menyimpan...</>
                ) : (
                  <><Save className="w-4 h-4" /> Simpan</>
                )}
              </button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Delete Confirmation Dialog */}
      <Dialog
        open={deleteModalOpen}
        onOpenChange={(open) => {
          if (!open) { setDeleteModalOpen(false); setMethodToDelete(null); }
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
                  Apakah Anda yakin ingin menghapus metode <strong>{methodToDelete?.name}</strong>?
                </p>
                <p className="text-xs text-gray-500 dark:text-gray-400">
                  Tindakan ini akan melakukan soft delete. Data tidak akan muncul di daftar, tetapi masih tersimpan di database.
                </p>
              </div>
            </div>
            <div className="flex gap-3 pt-2">
              <button
                onClick={() => { setDeleteModalOpen(false); setMethodToDelete(null); }}
                disabled={deleteMutation.isPending}
                className="flex-1 px-4 py-2 border border-gray-300 dark:border-gray-600 rounded-lg hover:bg-gray-50 dark:hover:bg-gray-800 font-medium transition-colors"
              >Batal</button>
              <button
                onClick={() => { if (methodToDelete) deleteMutation.mutate(methodToDelete.id); }}
                disabled={deleteMutation.isPending}
                className="flex-1 px-4 py-2 bg-red-600 text-white rounded-lg hover:bg-red-700 font-medium transition-colors disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2"
              >
                {deleteMutation.isPending ? (
                  <><Loader2 className="w-4 h-4 animate-spin" /> Menghapus...</>
                ) : "Hapus"}
              </button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
