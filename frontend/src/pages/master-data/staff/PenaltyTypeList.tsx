import { useState, useEffect } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Plus, Edit, Trash2, Save, Loader2, Gavel } from "lucide-react";
import { penaltyTypesService, type PenaltyType } from "@/services/penalty-types.service";
import { rolesService, type Role } from "@/services/roles.service";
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
import { NumberInput } from '@/components/ui/number-input';
import { toNullableNumber } from '@/utils/numberInput';

type StatusFilter = "all" | "active" | "inactive";

interface FormData {
  name: string;
  description: string;
  calculation: string;
  defaultAmount: number | null;
  priority: number | null;
  approverRole: string;
  isActive: boolean;
}

const defaultForm: FormData = {
  name: "",
  description: "",
  calculation: "fixed",
  defaultAmount: null,
  priority: null,
  approverRole: "HS",
  isActive: true,
};

const calcBadge = (c: string) =>
  c === "flexible"
    ? "bg-blue-100 dark:bg-blue-950 text-blue-800 dark:text-blue-200 border-blue-200 dark:border-blue-800"
    : c === "percent-tier"
      ? "bg-purple-100 dark:bg-purple-950 text-purple-800 dark:text-purple-200 border-purple-200 dark:border-purple-800"
      : "bg-gray-100 dark:bg-gray-800 text-gray-800 dark:text-gray-200 border-gray-200 dark:border-gray-700";

const calcLabel = (c: string) =>
  c === "flexible" ? "flexible" : c === "percent-tier" ? "percent-tier" : "fixed";

export default function PenaltyTypeList() {
  const queryClient = useQueryClient();
  const [searchTerm, setSearchTerm] = useState("");
  const [page, setPage] = useState(1);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [limit, setLimit] = useState<10 | 20 | 50 | 100>(20);

  const [formModalOpen, setFormModalOpen] = useState(false);
  const [editing, setEditing] = useState<PenaltyType | null>(null);
  const [formData, setFormData] = useState<FormData>(defaultForm);
  const [deleteModalOpen, setDeleteModalOpen] = useState(false);
  const [toDelete, setToDelete] = useState<{ id: string; name: string } | null>(null);

  const { data: rolesData } = useQuery({
    queryKey: ["roles-active"],
    queryFn: () => rolesService.getAll({ limit: 100, isActive: true }),
  });
  const roles: Role[] = rolesData?.data || [];

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ["penalty-types", page, limit, searchTerm, statusFilter],
    queryFn: () =>
      penaltyTypesService.getAll({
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

  const rows = data?.data || [];
  const pagination = data?.meta || { page: 1, limit: 20, total: 0, totalPages: 1 };
  const activeCount = rows.filter((t: PenaltyType) => t.isActive).length;

  const toPayload = (f: FormData) => {
    if (!editing) {
      // Tambah: minimal — calculation defaults to flexible, priority 0, active
      return {
        name: f.name,
        description: f.description || undefined,
        calculation: "flexible",
        defaultAmount: f.defaultAmount === null ? undefined : f.defaultAmount,
        priority: 0,
        approverRole: f.approverRole || undefined,
      };
    }
    return {
      name: f.name,
      description: f.description || undefined,
      calculation: f.calculation,
      defaultAmount: f.defaultAmount === null ? undefined : f.defaultAmount,
      priority: f.priority === null ? undefined : f.priority,
      approverRole: f.approverRole || undefined,
      isActive: f.isActive,
    };
  };

  const saveMutation = useMutation({
    mutationFn: (payload: any) => {
      if (editing) return api.put(`/penalty-types/${editing.id}`, payload);
      const { isActive: _omit, ...createPayload } = payload;
      return api.post("/penalty-types", createPayload);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["penalty-types"] });
      toast.success(editing ? "Denda berhasil diupdate" : "Denda berhasil ditambahkan");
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

  const openEditModal = (row: PenaltyType) => {
    setEditing(row);
    setFormData({
      name: row.name || "",
      description: row.description || "",
      calculation: row.calculation || "fixed",
      defaultAmount: toNullableNumber(row.defaultAmount),
      priority: toNullableNumber(row.priority),
      approverRole: row.approverRole || "HS",
      isActive: row.isActive ?? true,
    });
    setFormModalOpen(true);
  };

  const deleteMutation = useMutation({
    mutationFn: (id: string) => api.delete(`/penalty-types/${id}`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["penalty-types"] });
      toast.success("Denda berhasil dihapus");
      setDeleteModalOpen(false);
      setToDelete(null);
    },
    onError: (error: any) => {
      toast.error(error.response?.data?.message || "Gagal menghapus denda");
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

  const columns: Column<PenaltyType>[] = [
    {
      key: "name",
      stickyLeft: true,
      header: "Nama",
      cell: (row) => (
        <div>
          <div className="text-[15px] font-medium text-foreground">{row.name}</div>
          {row.description && (
            <div className="text-xs text-muted-foreground mt-1 font-mono">{row.description}</div>
          )}
          <div className="text-xs text-muted-foreground mt-1 font-mono">{row.code || "-"}</div>
        </div>
      ),
    },
    {
      key: "calculation",
      header: "Perhitungan",
      cell: (row) => (
        <span className={`inline-flex items-center px-3 py-1.5 rounded-lg text-xs font-semibold border ${calcBadge(row.calculation)}`}>
          {calcLabel(row.calculation)}
        </span>
      ),
    },
    {
      key: "defaultAmount",
      header: "Nominal Default",
      cell: (row) =>
        row.calculation === "flexible" ? (
          <span className="text-xs text-muted-foreground">— flexible —</span>
        ) : (
          <span>Rp {(row.defaultAmount ?? 0).toLocaleString("id-ID")}</span>
        ),
    },
    {
      key: "priority",
      header: "Prioritas",
      cell: (row) => (
        <span className="inline-flex items-center px-3 py-1.5 rounded-lg text-xs font-semibold border bg-amber-100 dark:bg-amber-950 text-amber-800 dark:text-amber-200 border-amber-200 dark:border-amber-800">
          {row.priority ?? 0}
        </span>
      ),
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

  return (
    <div className="w-full space-y-3">
      <BreadcrumbHeader title="Denda" subtitle="Kelola jenis denda & nominal">
        <Button
          onClick={openCreateModal}
          className="flex items-center gap-2 bg-white dark:bg-gray-900 text-primary-600 dark:text-primary-400 border border-gray-200 dark:border-gray-700 hover:bg-primary-50 dark:hover:bg-primary-950"
        >
          <Plus className="w-5 h-5" />
          <span>Tambah Denda</span>
        </Button>
      </BreadcrumbHeader>

      {error && (
        <div className="bg-red-50 dark:bg-red-950 border-l-4 border-red-500 rounded-lg p-4 shadow-sm">
          <p className="text-red-800 dark:text-red-200 font-medium">{(error as Error).message || "Terjadi kesalahan"}</p>
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        <StatCard
          icon={<Gavel className="h-5 w-5" />}
          label="Total Denda"
          value={isLoading ? "-" : pagination.total}
          subtitle="Semua jenis denda terdaftar"
        />
        <StatCard
          icon={<Gavel className="h-5 w-5" />}
          label="Ditampilkan"
          value={isLoading ? "-" : rows.length}
          subtitle="Denda pada halaman ini"
        />
        <StatCard
          icon={<Gavel className="h-5 w-5" />}
          label="Denda Aktif"
          value={isLoading ? "-" : activeCount}
        />
      </div>

      <FilterToolbar
        searchValue={searchTerm}
        onSearchChange={setSearchTerm}
        searchPlaceholder="Cari nama denda..."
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

      <div className="hidden lg:block">
      <DataTable
        actionsPosition="left"
        scrollHeightClass="max-h-[68vh]"
        columns={columns}
        data={rows}
        keyExtractor={(t: PenaltyType) => t.id}
        isLoading={isLoading}
        emptyMessage="Tidak ada denda ditemukan"
        emptyIcon={<Gavel className="w-16 h-16" />}
        actions={(row: PenaltyType) => (
          <div className="flex items-center justify-end gap-2">
            <button type="button" onClick={() => openEditModal(row)} title="Edit" className="inline-flex h-8 w-8 items-center justify-center rounded-lg border text-muted-foreground transition-colors hover:bg-muted hover:text-foreground">
              <Edit className="h-4 w-4" />
            </button>
            <button
              type="button"
              title="Hapus"
              onClick={() => {
                setToDelete({ id: row.id, name: row.name });
                setDeleteModalOpen(true);
              }}
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border text-muted-foreground transition-colors hover:bg-red-50 dark:hover:bg-red-950 hover:text-red-600 dark:hover:text-red-400"
            >
              <Trash2 className="h-4 w-4" />
            </button>
          </div>
        )}
      />
      </div>

      <MobileRecordCards
        data={rows}
        keyExtractor={(t: PenaltyType) => t.id}
        isLoading={isLoading}
        emptyMessage="Tidak ada denda ditemukan"
        emptyIcon={<Gavel className="w-16 h-16 text-gray-300 dark:text-gray-600" />}
        renderCard={(row: PenaltyType) => (
          <MobileRecordCard
            icon={<Gavel className="h-5 w-5" />}
            title={row.name}
            subtitle={row.code || undefined}
            status={
              <StatusDot tone={row.isActive ? "ok" : "off"}>
                {row.isActive ? "Aktif" : "Tidak Aktif"}
              </StatusDot>
            }
            meta={[
              { label: "Perhitungan", value: calcLabel(row.calculation) },
              {
                label: "Nominal Default",
                value:
                  row.calculation === "flexible"
                    ? "— flexible —"
                    : `Rp ${(row.defaultAmount ?? 0).toLocaleString("id-ID")}`,
              },
              { label: "Prioritas", value: row.priority ?? 0 },
            ]}
            actions={
              <div className="flex items-center gap-2">
                <button type="button" onClick={() => openEditModal(row)} title="Edit" className="inline-flex h-8 w-8 items-center justify-center rounded-lg border text-muted-foreground transition-colors hover:bg-muted hover:text-foreground">
                  <Edit className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  title="Hapus"
                  onClick={() => {
                    setToDelete({ id: row.id, name: row.name });
                    setDeleteModalOpen(true);
                  }}
                  className="inline-flex h-8 w-8 items-center justify-center rounded-lg border text-muted-foreground transition-colors hover:bg-red-50 dark:hover:bg-red-950 hover:text-red-600 dark:hover:text-red-400"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            }
            footer={formatDateTimeId(row.updatedAt)}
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
            <span className="font-medium tabular-nums">{pagination.total}</span> denda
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
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{editing ? "Edit Denda" : "Tambah Denda"}</DialogTitle>
          </DialogHeader>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              saveMutation.mutate(toPayload(formData));
            }}
            className="space-y-4"
          >
            <div>
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                Nama Denda <span className="text-red-500 dark:text-red-400">*</span>
              </label>
              <Input
                type="text"
                required
                value={formData.name}
                onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-primary-500 focus:border-transparent"
                placeholder="cth: Denda Terlambat"
              />
            </div>
            {editing && (
            <div>
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Perhitungan</label>
              <FormSelect
                value={formData.calculation}
                onChange={(e) => setFormData({ ...formData, calculation: e.target.value })}
              >
                <option value="fixed">fixed — nominal tetap</option>
                <option value="percent-tier">percent-tier — tier % nominal layer</option>
                <option value="flexible">flexible — nominal saat penindakan</option>
              </FormSelect>
              <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">Pulang-cepat pakai percent-tier 25–100%.</p>
            </div>
            )}
            <div>
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Nominal Default (Rp)</label>
              <CurrencyInput
                value={formData.defaultAmount}
                onValueChange={(v) => setFormData({ ...formData, defaultAmount: v })}
                className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-primary-500 focus:border-transparent"
                placeholder="0"
              />
              <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">0 = belum diset, HR isi nominalnya.</p>
            </div>
            {editing && (
            <div>
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Prioritas</label>
              <NumberInput
                integer={true}
                value={formData.priority}
                onValueChange={(v) => setFormData({ ...formData, priority: v })}
                className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-primary-500 focus:border-transparent"
                placeholder="0"
              />
              <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">Lebih tinggi menang saat bentrok (alpha 10 &gt; lebih-libur 4).</p>
            </div>
            )}
            <div>
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Approver</label>
              {roles.length > 0 ? (
                <FormSelect
                  value={formData.approverRole}
                  onChange={(e) => setFormData({ ...formData, approverRole: e.target.value })}
                >
                  {roles.map((r) => (
                    <option key={r.id} value={r.code}>
                      {r.name} ({r.code})
                    </option>
                  ))}
                </FormSelect>
              ) : (
                <input
                  type="text"
                  value={formData.approverRole}
                  onChange={(e) => setFormData({ ...formData, approverRole: e.target.value })}
                  className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-primary-500 focus:border-transparent"
                  data-caps="off"
                />
              )}
            </div>
            {editing && (
              <div>
                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Status</label>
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
            <div className="flex gap-3 pt-2">
              <button
                type="button"
                onClick={() => {
                  setFormModalOpen(false);
                  setEditing(null);
                  setFormData(defaultForm);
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
                  Apakah Anda yakin ingin menghapus denda <strong>{toDelete?.name}</strong>?
                </p>
                <p className="text-xs text-gray-500 dark:text-gray-400">
                  Tindakan ini akan melakukan soft delete. Data tidak akan muncul di daftar, tetapi masih
                  tersimpan di database.
                </p>
              </div>
            </div>
            <div className="flex gap-3 pt-2">
              <button
                onClick={() => {
                  setDeleteModalOpen(false);
                  setToDelete(null);
                }}
                disabled={deleteMutation.isPending}
                className="flex-1 px-4 py-2 border border-gray-300 dark:border-gray-600 rounded-lg hover:bg-gray-50 dark:hover:bg-gray-800 font-medium transition-colors"
              >
                Batal
              </button>
              <button
                onClick={() => {
                  if (toDelete) deleteMutation.mutate(toDelete.id);
                }}
                disabled={deleteMutation.isPending}
                className="flex-1 px-4 py-2 bg-red-600 text-white rounded-lg hover:bg-red-700 font-medium transition-colors disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2"
              >
                {deleteMutation.isPending ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" /> Menghapus...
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
