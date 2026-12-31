import { useState, useEffect } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Plus, Edit, Trash2, Save, Loader2, Wallet, Lock } from "lucide-react";
import { paymentMethodsService } from "../../services/payment-methods.service";
import { BreadcrumbHeader, StatCard, FilterToolbar, DataTable, StatusDot, RowsPerPageSelect, MobileRecordCard, MobileRecordCards } from "@/components/shared";
import type { Column } from "@/components/shared";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Switch } from "@/components/ui/switch";
import { toast } from "sonner";
import { formatDateTimeId } from "@/lib/utils";

const EMPTY_FORM = { code: "", name: "", showInPos: true, showInSr: false, showInService: false, isActive: true };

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
  const [limit, setLimit] = useState<10 | 20 | 50 | 100>(20);

  // Modal state
  const [formModalOpen, setFormModalOpen] = useState(false);
  const [editingMethod, setEditingMethod] = useState<any>(null);
  const [formData, setFormData] = useState(EMPTY_FORM);
  const [deleteModalOpen, setDeleteModalOpen] = useState(false);
  const [methodToDelete, setMethodToDelete] = useState<{ id: string; name: string } | null>(null);

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ["payment-methods", page, limit, searchTerm],
    queryFn: () =>
      paymentMethodsService.getAll({
        page,
        limit,
        search: searchTerm || undefined,
      }),
  });

  useEffect(() => {
    const debounce = setTimeout(() => {
      setPage(1);
      refetch();
    }, 500);
    return () => clearTimeout(debounce);
  }, [searchTerm, refetch]);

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
      showInService: method.showInService ?? false,
      isActive: method.isActive !== false,
    });
    setFormModalOpen(true);
  };

  const handleFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const payload: any = {
      name: formData.name,
      showInPos: formData.showInPos,
      showInSr: formData.showInSr,
      showInService: formData.showInService,
    };
    if (editingMethod && !editingMethod.isSystem) payload.isActive = formData.isActive;
    if (!editingMethod && formData.code.trim()) payload.code = formData.code.trim().toLowerCase();
    saveMutation.mutate(payload);
  };

  const posCount = paymentMethods.filter((e: any) => e.showInPos).length;
  const srCount = paymentMethods.filter((e: any) => e.showInSr).length;
  const svcCount = paymentMethods.filter((e: any) => e.showInService).length;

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

  const renderMethodActions = (method: any) => (
    <div className="flex items-center justify-end gap-2">
      {method.isSystem ? (
        <span
          title="Metode sistem tidak dapat diubah"
          className="inline-flex h-8 w-8 items-center justify-center rounded-lg border text-muted-foreground"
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
  );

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
      cell: (method) => formatDate(method.updatedAt),
    },
  ];

  return (
    <div className="w-full space-y-3">
      <BreadcrumbHeader title="Manajemen Metode Pembayaran" subtitle="Kelola metode bayar + toggle tampil di POS, Retur, dan Service">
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
        <StatCard
          icon={<Wallet className="h-5 w-5" />}
          label="Aktif di Service"
          value={isLoading ? "-" : svcCount}
          subtitle="Terima Pembayaran"
        />
      </div>

      <FilterToolbar
        searchValue={searchTerm}
        onSearchChange={setSearchTerm}
        searchPlaceholder="Cari nama / kode metode..."
        fields={[]}
        values={{}}
        onFieldChange={() => {}}
        onReset={() => setPage(1)}
      />

      {/* Desktop table (>=lg). Mobile uses MobileRecordCards below. */}
      <div className="hidden lg:block">
        <DataTable
          actionsPosition="left"
          scrollHeightClass="max-h-[68vh]"
          columns={columns}
          data={paymentMethods}
          keyExtractor={(e: any) => e.id}
          isLoading={isLoading}
          emptyMessage="Tidak ada metode pembayaran ditemukan"
          emptyIcon={<Wallet className="w-16 h-16" />}
          actions={renderMethodActions}
        />
      </div>

      {/* Mobile cards (<lg) — same data and actions as the desktop table. */}
      <MobileRecordCards
        data={paymentMethods}
        keyExtractor={(e: any) => e.id}
        isLoading={isLoading}
        emptyMessage="Tidak ada metode pembayaran ditemukan"
        emptyIcon={<Wallet className="w-16 h-16 text-gray-300 dark:text-gray-600" />}
        renderCard={(method: any) => (
          <MobileRecordCard
            icon={<Wallet className="h-5 w-5" />}
            title={method.name}
            subtitle={method.code || undefined}
            status={
              <StatusDot tone={method.isActive ? "ok" : "off"}>
                {method.isActive ? "Aktif" : "Tidak Aktif"}
              </StatusDot>
            }
            meta={[
              { label: "Tampil di POS", value: method.showInPos ? "Ya" : "Tidak" },
              { label: "Refund Retur", value: method.showInSr ? "Ya" : "Tidak" },
              { label: "Service", value: method.showInService ? "Ya" : "Tidak" },
            ]}
            actions={renderMethodActions(method)}
            footer={formatDateTimeId(method.updatedAt)}
          />
        )}
      />

      {!isLoading && paymentMethods.length > 0 && (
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
            Menampilkan {paymentMethods.length} dari{' '}
            <span className="font-medium tabular-nums">{pagination.total}</span> metode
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
              <Input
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
                  data-caps="off"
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
              <div className="rounded-lg border border-gray-200 dark:border-gray-700 px-3 py-2">
                <div className="text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Service</div>
                <div className="flex items-center gap-2">
                  <Toggle checked={formData.showInService} disabled={!!editingMethod?.isSystem} onChange={(next) => setFormData(prev => ({ ...prev, showInService: next }))} />
                  <span className="text-sm text-gray-600 dark:text-gray-400">{formData.showInService ? "On" : "Off"}</span>
                </div>
              </div>
              {editingMethod && !editingMethod.isSystem && (
                <div className="rounded-lg border border-gray-200 dark:border-gray-700 px-3 py-2">
                  <div className="text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Status</div>
                  <div className="flex items-center gap-2">
                    <Switch
                      checked={formData.isActive}
                      onCheckedChange={(next) => setFormData(prev => ({ ...prev, isActive: next }))}
                      aria-label="Status metode pembayaran"
                    />
                    <span className="text-sm text-gray-600 dark:text-gray-400">{formData.isActive ? "Aktif" : "Tidak Aktif"}</span>
                  </div>
                </div>
              )}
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
