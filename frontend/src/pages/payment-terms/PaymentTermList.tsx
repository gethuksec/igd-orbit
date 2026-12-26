import { useState, useEffect } from "react";
import { Link } from "react-router-dom";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {Plus, Eye, Edit, Trash2, Save, Loader2, CreditCard, Lock} from "lucide-react";
import { paymentTermsService } from "../../services/payment-terms.service";
import { api } from "../../services/api";
import { BreadcrumbHeader, StatCard, FilterToolbar, DataTable, StatusDot, RowsPerPageSelect, MobileRecordCard, MobileRecordCards } from "@/components/shared";
import type { Column } from "@/components/shared";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NumberInput } from "@/components/ui/number-input";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import SearchableSelect from "@/components/shared/SearchableSelect";
import { toNullableNumber } from "@/utils/numberInput";
import { toast } from "sonner";
import { formatDateTimeId } from "@/lib/utils";

type StatusFilter = "all" | "active" | "inactive";

export default function PaymentTermList() {
  const queryClient = useQueryClient();
  const [searchTerm, setSearchTerm] = useState("");
  const [page, setPage] = useState(1);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [limit, setLimit] = useState<10 | 20 | 50 | 100>(20);

  // Modal state
  const [formModalOpen, setFormModalOpen] = useState(false);
  const [editingPaymentTerm, setEditingPaymentTerm] = useState<any>(null);
  const [formData, setFormData] = useState<{
    name: string;
    days: number | null;
    isActive: boolean;
    allowedRoleIds: string[];
  }>({ name: "", days: null, isActive: true, allowedRoleIds: [] });
  const [deleteModalOpen, setDeleteModalOpen] = useState(false);
  const [paymentTermToDelete, setPaymentTermToDelete] = useState<{ id: string; name: string } | null>(null);

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ["payment-terms", page, limit, searchTerm, statusFilter],
    queryFn: () =>
      paymentTermsService.getAll({
        page,
        limit,
        search: searchTerm || undefined,
        status: statusFilter === "all" ? "all" : statusFilter === "active" ? "active" : "inactive",
      }),
  });

  // IGDERP-387: role options for the Akses Role picker.
  // SUPERADMIN/OWNER are implicitly all-access — never offered here.
  const { data: rolesResp } = useQuery({
    queryKey: ["roles", "termin-access"],
    queryFn: () => api.get("/roles", { params: { limit: 100 } }),
  });
  const roleOptions: { value: string; label: string; sub?: string }[] = (
    (rolesResp as any)?.data?.data ?? (rolesResp as any)?.data ?? []
  ).filter(
    (role: any) => role.code !== "SUPERADMIN" && role.code !== "OWNER",
  ).map((role: any) => ({
    value: role.id,
    label: role.code,
    sub: role.name,
  }));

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

  const paymentTerms = data?.data || [];
  const pagination = data?.meta || {
    page: 1,
    limit: 20,
    total: 0,
    totalPages: 1,
  };

  const saveMutation = useMutation({
    mutationFn: (data: any) => {
      if (editingPaymentTerm) {
        return api.put(`/payment-terms/${editingPaymentTerm.id}`, data);
      }
      return api.post("/payment-terms", data);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["payment-terms"] });
      toast.success(editingPaymentTerm ? "Termin berhasil diupdate" : "Termin berhasil ditambahkan");
      setFormModalOpen(false);
      setEditingPaymentTerm(null);
      setFormData({ name: "", days: null, isActive: true, allowedRoleIds: [] });
    },
    onError: (error: any) => {
      toast.error(error.response?.data?.message || "Terjadi kesalahan");
    },
  });

  const openCreateModal = () => {
    setEditingPaymentTerm(null);
    setFormData({ name: "", days: null, isActive: true, allowedRoleIds: [] });
    setFormModalOpen(true);
  };

  const openEditModal = (paymentTerm: any) => {
    setEditingPaymentTerm(paymentTerm);
    setFormData({
      name: paymentTerm.name || "",
      days: toNullableNumber(paymentTerm.days),
      isActive: paymentTerm.isActive ?? true,
      allowedRoleIds: (paymentTerm.allowedRoles ?? []).map((r: any) => r.id),
    });
    setFormModalOpen(true);
  };

  const handleFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (formData.days === null || formData.days < 0) {
      toast.error("Jangka waktu wajib diisi (minimal 0)");
      return;
    }
    saveMutation.mutate(formData);
  };

  const activeCount = paymentTerms.filter((e: any) => e.isActive).length;

  const deleteMutation = useMutation({
    mutationFn: (id: string) => api.delete(`/payment-terms/${id}`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['payment-terms'] });
      toast.success('Termin berhasil dihapus');
      setDeleteModalOpen(false);
      setPaymentTermToDelete(null);
    },
    onError: (error: any) => {
      toast.error(error.response?.data?.message || 'Gagal menghapus termin');
    },
  });

  const getDaysLabel = (days: number): string => {
    if (days === 0) return "Cash / COD";
    if (days === 1) return `${days} Hari`;
    return `${days} Hari`;
  };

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

  const renderPaymentTermActions = (paymentTerm: any) => (
    <div className="flex items-center justify-end gap-2">
      <Link
        to={`/payment-terms/${paymentTerm.id}`}
        title="Lihat Detail"
        className="inline-flex h-8 w-8 items-center justify-center rounded-lg border text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
      >
        <Eye className="h-4 w-4" />
      </Link>
      {paymentTerm.isSystem ? (
        <span
          title="Termin sistem tidak dapat diubah"
          className="inline-flex h-8 w-8 items-center justify-center text-muted-foreground"
        >
          <Lock className="h-4 w-4" />
        </span>
      ) : (
        <>
          <button
            type="button"
            onClick={() => openEditModal(paymentTerm)}
            title="Edit"
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
          >
            <Edit className="h-4 w-4" />
          </button>
          <button
            type="button"
            title="Hapus"
            onClick={() => {
              setPaymentTermToDelete({ id: paymentTerm.id, name: paymentTerm.name });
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
      header: "Termin Pembayaran",
      cell: (paymentTerm) => (
        <div className="flex items-center gap-4">
          <div className="flex h-10 w-10 items-center justify-center rounded-lg border bg-muted text-muted-foreground">
            <CreditCard className="h-5 w-5" />
          </div>
          <div>
            <div className="flex items-center gap-2 text-[15px] font-medium text-foreground">
              {paymentTerm.name}
              {paymentTerm.isSystem && (
                <span className="inline-flex items-center rounded-md border bg-muted px-1.5 py-0.5 text-[10px] font-semibold text-muted-foreground">
                  Sistem
                </span>
              )}
            </div>
            <div className="text-xs text-muted-foreground mt-1 font-mono">
              {paymentTerm.code || "-"}
            </div>
          </div>
        </div>
      ),
    },
    {
      key: "days",
      header: "Jangka Waktu",
      cell: (paymentTerm) => (
        <span className={`inline-flex items-center px-3 py-1.5 rounded-lg text-xs font-semibold border ${
          paymentTerm.days === 0
            ? "bg-blue-100 dark:bg-blue-950 text-blue-800 dark:text-blue-200 border-blue-200 dark:border-blue-800"
            : "bg-amber-100 dark:bg-amber-950 text-amber-800 dark:text-amber-200 border-amber-200 dark:border-amber-800"
        }`}>
          {getDaysLabel(paymentTerm.days)}
        </span>
      ),
    },
    {
      key: "allowedRoles",
      header: "Akses Role",
      cell: (paymentTerm: any) =>
        paymentTerm.isSystem ? (
          <span className="inline-flex items-center rounded-md border bg-muted px-2 py-1 text-[11px] font-semibold text-muted-foreground">
            Semua role
          </span>
        ) : paymentTerm.allowedRoles?.length ? (
          <div className="flex flex-wrap gap-1">
            {paymentTerm.allowedRoles.map((role: any) => (
              <span
                key={role.id}
                className="inline-flex items-center rounded-md border bg-muted px-1.5 py-0.5 font-mono text-[11px] font-semibold text-muted-foreground"
              >
                {role.code}
              </span>
            ))}
          </div>
        ) : (
          <span className="text-xs text-muted-foreground">—</span>
        ),
    },
    {
      key: "isActive",
      header: "Status",
      cell: (paymentTerm) => (
        <StatusDot tone={paymentTerm.isActive ? "ok" : "off"}>
          {paymentTerm.isActive ? "Aktif" : "Tidak Aktif"}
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
      <BreadcrumbHeader title="Manajemen Termin Pembayaran" subtitle="Kelola termin pembayaran untuk faktur dan transaksi">
        <Button onClick={openCreateModal} className="flex items-center gap-2 bg-white dark:bg-gray-900 text-primary-600 dark:text-primary-400 border border-gray-200 dark:border-gray-700 hover:bg-primary-50 dark:hover:bg-primary-950">
          <Plus className="w-5 h-5" />
          <span>Tambah Termin</span>
        </Button>
      </BreadcrumbHeader>

      {error && (
        <div className="bg-red-50 dark:bg-red-950 border-l-4 border-red-500 rounded-lg p-4 shadow-sm">
          <p className="text-red-800 dark:text-red-200 font-medium">
            {(error as Error).message || "Terjadi kesalahan"}
          </p>
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        <StatCard
          icon={<CreditCard className="h-5 w-5" />}
          label="Total Termin"
          value={isLoading ? "-" : pagination.total}
          subtitle="Semua termin terdaftar"
        />
        <StatCard
          icon={<CreditCard className="h-5 w-5" />}
          label="Total Terisi"
          value={isLoading ? "-" : paymentTerms.length}
          subtitle="Termin pada halaman ini"
        />
        <StatCard
          icon={<CreditCard className="h-5 w-5" />}
          label="Termin Aktif"
          value={isLoading ? "-" : activeCount}
        />
      </div>

      <FilterToolbar
        searchValue={searchTerm}
        onSearchChange={setSearchTerm}
        searchPlaceholder="Cari nama termin..."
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
          data={paymentTerms}
          keyExtractor={(e: any) => e.id}
          isLoading={isLoading}
          emptyMessage="Tidak ada termin pembayaran ditemukan"
          emptyIcon={<CreditCard className="w-16 h-16" />}
          actions={renderPaymentTermActions}
        />
      </div>

      {/* Mobile cards (<lg) — same data and actions as the desktop table. */}
      <MobileRecordCards
        data={paymentTerms}
        keyExtractor={(e: any) => e.id}
        isLoading={isLoading}
        emptyMessage="Tidak ada termin pembayaran ditemukan"
        emptyIcon={<CreditCard className="w-16 h-16 text-gray-300 dark:text-gray-600" />}
        renderCard={(paymentTerm: any) => (
          <MobileRecordCard
            icon={<CreditCard className="h-5 w-5" />}
            title={paymentTerm.name}
            subtitle={paymentTerm.code || undefined}
            status={
              <StatusDot tone={paymentTerm.isActive ? "ok" : "off"}>
                {paymentTerm.isActive ? "Aktif" : "Tidak Aktif"}
              </StatusDot>
            }
            meta={[
              { label: "Jangka Waktu", value: getDaysLabel(paymentTerm.days) },
              {
                label: "Akses Role",
                value: paymentTerm.isSystem
                  ? "Semua role"
                  : paymentTerm.allowedRoles?.length
                    ? paymentTerm.allowedRoles.map((r: any) => r.code).join(", ")
                    : "—",
              },
            ]}
            actions={renderPaymentTermActions(paymentTerm)}
            footer={formatDateTimeId(paymentTerm.updatedAt)}
          />
        )}
      />

      {!isLoading && paymentTerms.length > 0 && (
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
            Menampilkan {paymentTerms.length} dari{' '}
            <span className="font-medium tabular-nums">{pagination.total}</span> termin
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
          if (!open) { setFormModalOpen(false); setEditingPaymentTerm(null); setFormData({ name: "", days: null, isActive: true, allowedRoleIds: [] }); }
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{editingPaymentTerm ? "Edit Termin Pembayaran" : "Tambah Termin Pembayaran"}</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleFormSubmit} className="space-y-4">
            {editingPaymentTerm?.isSystem && (
              <div className="flex items-center gap-2 rounded-lg border bg-muted px-3 py-2 text-xs text-muted-foreground">
                <Lock className="h-4 w-4 shrink-0" />
                Termin sistem tidak dapat diubah maupun dinonaktifkan.
              </div>
            )}
            <div>
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                Nama Termin <span className="text-red-500 dark:text-red-400">*</span>
              </label>
              <Input
                type="text" required
                value={formData.name}
                onChange={(e) => setFormData(prev => ({ ...prev, name: e.target.value }))}
                disabled={!!editingPaymentTerm?.isSystem}
                className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-primary-500 focus:border-transparent disabled:bg-muted disabled:text-muted-foreground"
                placeholder="Contoh: Cash, 30 Hari, 60 Hari"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                Jangka Waktu (hari) <span className="text-red-500 dark:text-red-400">*</span>
              </label>
              <NumberInput
                required integer={true} min={0}
                value={formData.days}
                onValueChange={(days) => setFormData(prev => ({ ...prev, days }))}
                disabled={!!editingPaymentTerm?.isSystem}
                className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-primary-500 focus:border-transparent disabled:bg-muted disabled:text-muted-foreground"
                placeholder="0 = Cash / COD"
              />
              <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">
                Masukkan 0 untuk pembayaran tunai / COD
              </p>
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                Status
              </label>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setFormData(prev => ({ ...prev, isActive: !prev.isActive }))}
                  disabled={!!editingPaymentTerm?.isSystem}
                  className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors disabled:opacity-50 ${formData.isActive ? 'bg-green-500' : 'bg-gray-300 dark:bg-gray-600'}`}
                >
                  <span className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${formData.isActive ? 'translate-x-6' : 'translate-x-1'}`} />
                </button>
                <span className="text-sm text-gray-600 dark:text-gray-400">{formData.isActive ? 'Aktif' : 'Tidak Aktif'}</span>
              </div>
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                Akses Role
              </label>
              {editingPaymentTerm?.isSystem ? (
                <div className="w-full rounded-lg border bg-muted px-3 py-2 text-sm text-muted-foreground">
                  Semua role
                </div>
              ) : (
                <SearchableSelect
                  multiple
                  options={roleOptions}
                  value={formData.allowedRoleIds}
                  onChange={(value) => setFormData(prev => ({ ...prev, allowedRoleIds: value }))}
                  placeholder="Pilih role…"
                  searchPlaceholder="Cari role…"
                  emptyText="Role tidak ditemukan"
                />
              )}
              <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">
                Role yang boleh memilih termin ini saat transaksi.
              </p>
            </div>
            <div className="flex gap-3 pt-2">
              <button
                type="button"
                onClick={() => { setFormModalOpen(false); setEditingPaymentTerm(null); setFormData({ name: "", days: null, isActive: true, allowedRoleIds: [] }); }}
                className="flex-1 px-4 py-2 border border-gray-300 dark:border-gray-600 rounded-lg hover:bg-gray-50 dark:hover:bg-gray-800 font-medium transition-colors"
                disabled={saveMutation.isPending}
              >Batal</button>
              <button
                type="submit"
                disabled={saveMutation.isPending || !!editingPaymentTerm?.isSystem}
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
          if (!open) { setDeleteModalOpen(false); setPaymentTermToDelete(null); }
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
                  Apakah Anda yakin ingin menghapus termin <strong>{paymentTermToDelete?.name}</strong>?
                </p>
                <p className="text-xs text-gray-500 dark:text-gray-400">
                  Tindakan ini akan melakukan soft delete. Data tidak akan muncul di daftar, tetapi masih tersimpan di database.
                </p>
              </div>
            </div>
            <div className="flex gap-3 pt-2">
              <button
                onClick={() => { setDeleteModalOpen(false); setPaymentTermToDelete(null); }}
                disabled={deleteMutation.isPending}
                className="flex-1 px-4 py-2 border border-gray-300 dark:border-gray-600 rounded-lg hover:bg-gray-50 dark:hover:bg-gray-800 font-medium transition-colors"
              >Batal</button>
              <button
                onClick={() => { if (paymentTermToDelete) deleteMutation.mutate(paymentTermToDelete.id); }}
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
