import { useState, useEffect } from "react";
import { Link } from "react-router-dom";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Plus, Medal, Eye, Edit, Trash2, Loader2 } from "lucide-react";
import { customerTiersService } from "../../../services/customer-tiers.service";
import type { CustomerTier } from "../../../services/customer-tiers.service";
import { toast } from "sonner";
import { BreadcrumbHeader, StatCard, FilterToolbar, DataTable, StatusDot, RowsPerPageSelect, MobileRecordCard, MobileRecordCards } from "@/components/shared";
import type { Column } from "@/components/shared";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { formatDateTimeId } from "@/lib/utils";
import { NumberInput } from "@/components/ui/number-input";
import { CurrencyInput } from "@/components/ui/currency-input";
import { toNullableNumber } from "@/utils/numberInput";

type StatusFilter = "all" | "active" | "inactive";

interface FormData {
  name: string;
  description: string;
  level: number | null;
  minPurchaseAmount: number | null;
  isActive: boolean;
}

interface TierPayload {
  name: string;
  description: string;
  level: string;
  minPurchaseAmount: number | null;
  isActive: boolean;
}

const defaultForm: FormData = {
  name: "",
  description: "",
  level: null,
  minPurchaseAmount: null,
  isActive: true,
};

export default function CustomerTierList() {
  const [searchTerm, setSearchTerm] = useState("");
  const [page, setPage] = useState(1);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [limit, setLimit] = useState<10 | 20 | 50 | 100>(20);
  const [showModal, setShowModal] = useState(false);
  const [editing, setEditing] = useState<CustomerTier | null>(null);
  const [form, setForm] = useState<FormData>(defaultForm);
  const [deleteModalOpen, setDeleteModalOpen] = useState(false);
  const [tierToDelete, setTierToDelete] = useState<{ id: string; name: string } | null>(null);
  const queryClient = useQueryClient();

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ["customer-tiers", page, limit, searchTerm, statusFilter],
    queryFn: () =>
      customerTiersService.getAll({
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

  const createMutation = useMutation({
    mutationFn: (data: TierPayload) => customerTiersService.create(data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["customer-tiers"] });
      toast.success("Tier berhasil dibuat");
      closeModal();
    },
    onError: (err: any) => toast.error(err?.response?.data?.message || "Gagal membuat tier"),
  });

  const updateMutation = useMutation({
    mutationFn: ({ id, data }: { id: string; data: TierPayload }) => customerTiersService.update(id, data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["customer-tiers"] });
      toast.success("Tier berhasil diupdate");
      closeModal();
    },
    onError: (err: any) => toast.error(err?.response?.data?.message || "Gagal mengupdate tier"),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => customerTiersService.delete(id),
    onSuccess: () => {
      toast.success("Tier berhasil dihapus");
      setDeleteModalOpen(false);
      setTierToDelete(null);
      queryClient.invalidateQueries({ queryKey: ["customer-tiers"] });
    },
    onError: (err: any) => toast.error(err?.response?.data?.message || "Gagal menghapus tier"),
  });

  const closeModal = () => {
    setShowModal(false);
    setEditing(null);
    setForm(defaultForm);
  };

  const openEdit = (tier: CustomerTier) => {
    const minPurchaseAmount = toNullableNumber(tier.minPurchaseAmount);
    setEditing(tier);
    setForm({
      name: tier.name,
      description: tier.description || "",
      level: toNullableNumber(tier.level),
      minPurchaseAmount: minPurchaseAmount && minPurchaseAmount > 0 ? minPurchaseAmount : null,
      isActive: tier.isActive,
    });
    setShowModal(true);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (form.level === null || form.level < 0) {
      toast.error("Level wajib diisi dan minimal 0");
      return;
    }
    if (form.minPurchaseAmount !== null && form.minPurchaseAmount < 0) {
      toast.error("Min. pembelian minimal 0");
      return;
    }
    const payload: TierPayload = {
      ...form,
      level: String(form.level),
      minPurchaseAmount: form.minPurchaseAmount && form.minPurchaseAmount > 0 ? form.minPurchaseAmount : null,
    };
    if (editing) {
      updateMutation.mutate({ id: editing.id, data: payload });
    } else {
      createMutation.mutate(payload);
    }
  };

  const tiers = data?.data || [];
  const pagination = data?.meta || { page: 1, limit: 20, total: 0, totalPages: 1 };

  const activeCount = tiers.filter((t: CustomerTier) => t.isActive).length;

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

  const renderTierActions = (tier: CustomerTier) => (
    <div className="flex items-center justify-end gap-2">
      <Link
        to={`/master-data/customer-tiers/${tier.id}`}
        title="Lihat Detail"
        className="inline-flex h-8 w-8 items-center justify-center rounded-lg border text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
      >
        <Eye className="h-4 w-4" />
      </Link>
      <button
        type="button"
        onClick={() => openEdit(tier)}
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
          setTierToDelete({ id: tier.id, name: tier.name });
          setDeleteModalOpen(true);
        }}
        className="inline-flex h-8 w-8 items-center justify-center rounded-lg border text-muted-foreground transition-colors hover:bg-red-50 dark:hover:bg-red-950 hover:text-red-600 dark:hover:text-red-400"
      >
        <Trash2 className="h-4 w-4" />
      </button>
    </div>
  );

  const columns: Column<CustomerTier>[] = [
    {
      key: "name",
      stickyLeft: true,
      header: "Nama Tier",
      cell: (tier) => (
        <div className="flex items-center gap-4">
          <div className="flex h-10 w-10 items-center justify-center rounded-lg border bg-muted text-muted-foreground">
            <Medal className="h-5 w-5" />
          </div>
          <div>
            <div className="text-[15px] font-medium text-foreground">
              {tier.name}
            </div>
            <div className="text-xs text-muted-foreground mt-1 font-mono">
              {tier.code || "-"}
            </div>
          </div>
        </div>
      ),
    },
    {
      key: "level",
      header: "Level",
      cell: (tier) => (
        <div className="text-sm font-medium tabular-nums text-foreground">{tier.level}</div>
      ),
    },
    {
      key: "minPurchaseAmount",
      header: "Min. Pembelian",
      cell: (tier) => {
        const n = toNullableNumber(tier.minPurchaseAmount);
        return <div className="text-sm font-mono tabular-nums text-foreground">{n && n > 0 ? `Rp ${n.toLocaleString('id-ID')}` : '-'}</div>;
      },
    },
    {
      key: "isActive",
      header: "Status",
      cell: (tier) => (
        <StatusDot tone={tier.isActive ? "ok" : "off"}>
          {tier.isActive ? "Aktif" : "Tidak Aktif"}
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
      <BreadcrumbHeader title="Manajemen Tier Pelanggan" subtitle="Kelola level tier pelanggan">
        <Button
          onClick={() => setShowModal(true)}
          className="flex items-center gap-2 bg-white dark:bg-gray-900 text-primary-600 dark:text-primary-400 border border-gray-200 dark:border-gray-700 hover:bg-primary-50 dark:hover:bg-primary-950"
        >
          <Plus className="w-5 h-5" />
          <span>Tambah Tier</span>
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
          icon={<Medal className="h-5 w-5" />}
          label="Total Tier Pelanggan"
          value={isLoading ? "-" : pagination.total}
          subtitle="Semua tier terdaftar"
        />
        <StatCard
          icon={<Medal className="h-5 w-5" />}
          label="Tier Aktif"
          value={isLoading ? "-" : activeCount}
          subtitle="Aktif di template & transaksi"
        />
      </div>

      <FilterToolbar
        searchValue={searchTerm}
        onSearchChange={setSearchTerm}
        searchPlaceholder="Cari nama tier..."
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
          data={tiers}
          keyExtractor={(t: CustomerTier) => t.id}
          isLoading={isLoading}
          emptyMessage="Tidak ada tier pelanggan ditemukan"
          emptyIcon={<Medal className="w-16 h-16" />}
          actions={renderTierActions}
        />
      </div>

      {/* Mobile cards (<lg) — same data and actions as the desktop table. */}
      <MobileRecordCards
        data={tiers}
        keyExtractor={(t: CustomerTier) => t.id}
        isLoading={isLoading}
        emptyMessage="Tidak ada tier pelanggan ditemukan"
        emptyIcon={<Medal className="w-16 h-16 text-gray-300 dark:text-gray-600" />}
        renderCard={(tier: CustomerTier) => (
          <MobileRecordCard
            icon={<Medal className="h-5 w-5" />}
            title={tier.name}
            subtitle={tier.code || undefined}
            status={
              <StatusDot tone={tier.isActive ? "ok" : "off"}>
                {tier.isActive ? "Aktif" : "Tidak Aktif"}
              </StatusDot>
            }
            meta={[{ label: "Level", value: tier.level }]}
            actions={renderTierActions(tier)}
            footer={formatDateTimeId(tier.updatedAt)}
          />
        )}
      />

      {!isLoading && tiers.length > 0 && (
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
            Menampilkan {tiers.length} dari{' '}
            <span className="font-medium tabular-nums">{pagination.total}</span> tier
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

      {/* Create/Edit Modal */}
      <Dialog
        open={showModal}
        onOpenChange={(open) => {
          if (!open) closeModal();
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{editing ? "Edit Tier" : "Tambah Tier"}</DialogTitle>
          </DialogHeader>
        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-sm font-medium mb-1">Nama Tier *</label>
            <Input
              type="text"
              required
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-primary-500"
              placeholder="Contoh: Silver, Gold, Platinum"
            />
          </div>
          <div>
            <label className="block text-sm font-medium mb-1">Deskripsi</label>
            <Textarea
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
              className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-primary-500"
              rows={3}
            />
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-medium mb-1">Level *</label>
              <NumberInput
                integer={true}
                value={form.level}
                onValueChange={(v) => setForm({ ...form, level: v })}
                placeholder="0"
                className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-primary-500"
              />
            </div>
            <div>
              <label className="block text-sm font-medium mb-1">Min. Pembelian (Rp)</label>
              <CurrencyInput
                value={form.minPurchaseAmount}
                onValueChange={(v) => setForm({ ...form, minPurchaseAmount: v })}
                placeholder="Opsional"
                min={0}
                className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-primary-500"
              />
            </div>
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
              Status
            </label>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setForm(prev => ({ ...prev, isActive: !prev.isActive }))}
                className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors ${form.isActive ? 'bg-green-500' : 'bg-gray-300 dark:bg-gray-600'}`}
              >
                <span className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${form.isActive ? 'translate-x-6' : 'translate-x-1'}`} />
              </button>
              <span className="text-sm text-gray-600 dark:text-gray-400">{form.isActive ? 'Aktif' : 'Tidak Aktif'}</span>
            </div>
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

      {/* Delete Confirmation Modal */}
      <Dialog
        open={deleteModalOpen}
        onOpenChange={(open) => {
          if (!open) {
            setDeleteModalOpen(false);
            setTierToDelete(null);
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
                Apakah Anda yakin ingin menghapus tier <strong>{tierToDelete?.name}</strong>?
              </p>
              <p className="text-xs text-gray-500 dark:text-gray-400">
                Tindakan ini akan menghapus tier pelanggan secara permanen.
              </p>
            </div>
          </div>
          <div className="flex gap-3 pt-2">
            <button
              onClick={() => {
                setDeleteModalOpen(false);
                setTierToDelete(null);
              }}
              className="flex-1 px-4 py-2 border border-gray-300 dark:border-gray-600 rounded-lg hover:bg-gray-50 dark:hover:bg-gray-800 font-medium transition-colors"
              disabled={deleteMutation.isPending}
            >
              Batal
            </button>
            <button
              onClick={() => {
                if (tierToDelete) {
                  deleteMutation.mutate(tierToDelete.id);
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
