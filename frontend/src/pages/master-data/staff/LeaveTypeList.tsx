import { useState, useEffect } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Plus, Edit, Trash2, Save, Loader2, CalendarDays } from "lucide-react";
import { leaveTypesService, type LeaveType } from "@/services/leave-types.service";
import { api } from "@/services/api";
import { BreadcrumbHeader, StatCard, FilterToolbar, DataTable, StatusDot, RowsPerPageSelect, MobileRecordCard, MobileRecordCards } from "@/components/shared";
import type { Column } from "@/components/shared";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { toast } from "sonner";
import { formatDateTimeId } from "@/lib/utils";
import { NumberInput } from "@/components/ui/number-input";
import { toNullableNumber } from "@/utils/numberInput";

type StatusFilter = "all" | "active" | "inactive";

interface FormData {
  name: string;
  isPaid: boolean;
  quotaDays: number | null;
  maxApplyDelayDays: number | null;
  maxRequestsPerMonth: number | null;
  minTenureMonths: number | null;
  requiresAttachment: boolean;
  isActive: boolean;
}

const defaultForm: FormData = {
  name: "",
  isPaid: true,
  quotaDays: 12,
  maxApplyDelayDays: null,
  maxRequestsPerMonth: null,
  minTenureMonths: null,
  requiresAttachment: true,
  isActive: true,
};

export default function LeaveTypeList() {
  const queryClient = useQueryClient();
  const [searchTerm, setSearchTerm] = useState("");
  const [page, setPage] = useState(1);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [limit, setLimit] = useState<10 | 20 | 50 | 100>(20);

  const [formModalOpen, setFormModalOpen] = useState(false);
  const [editing, setEditing] = useState<LeaveType | null>(null);
  const [formData, setFormData] = useState<FormData>(defaultForm);
  const [deleteModalOpen, setDeleteModalOpen] = useState(false);
  const [toDelete, setToDelete] = useState<{ id: string; name: string } | null>(null);

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ["leave-types", page, limit, searchTerm, statusFilter],
    queryFn: () =>
      leaveTypesService.getAll({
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
  const activeCount = rows.filter((t: LeaveType) => t.isActive).length;

  const toPayload = (f: FormData) => ({
    name: f.name,
    isPaid: f.isPaid,
    quotaDays: f.quotaDays ?? 12,
    maxApplyDelayDays: f.maxApplyDelayDays ?? undefined,
    maxRequestsPerMonth: f.maxRequestsPerMonth ?? undefined,
    minTenureMonths: f.minTenureMonths ?? undefined,
    requiresAttachment: f.requiresAttachment,
    isActive: f.isActive,
  });

  const saveMutation = useMutation({
    mutationFn: (payload: any) => {
      if (editing) return api.put(`/leave-types/${editing.id}`, payload);
      const { isActive: _omit, ...createPayload } = payload;
      return api.post("/leave-types", createPayload);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["leave-types"] });
      toast.success(editing ? "Tipe cuti berhasil diupdate" : "Tipe cuti berhasil ditambahkan");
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

  const openEditModal = (row: LeaveType) => {
    setEditing(row);
    setFormData({
      name: row.name || "",
      isPaid: row.isPaid ?? true,
      quotaDays: toNullableNumber(row.quotaDays) ?? 12,
      maxApplyDelayDays: toNullableNumber(row.maxApplyDelayDays),
      maxRequestsPerMonth: toNullableNumber(row.maxRequestsPerMonth),
      minTenureMonths: toNullableNumber(row.minTenureMonths),
      requiresAttachment: row.requiresAttachment ?? false,
      isActive: row.isActive ?? true,
    });
    setFormModalOpen(true);
  };

  const deleteMutation = useMutation({
    mutationFn: (id: string) => api.delete(`/leave-types/${id}`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["leave-types"] });
      toast.success("Tipe cuti berhasil dihapus");
      setDeleteModalOpen(false);
      setToDelete(null);
    },
    onError: (error: any) => {
      toast.error(error.response?.data?.message || "Gagal menghapus tipe cuti");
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

  const columns: Column<LeaveType>[] = [
    {
      key: "name",
      stickyLeft: true,
      header: "Nama",
      cell: (row) => (
        <div>
          <div className="text-[15px] font-medium text-foreground">{row.name}</div>
          <div className="text-xs text-muted-foreground mt-1 font-mono">{row.code || "-"}</div>
        </div>
      ),
    },
    {
      key: "isPaid",
      header: "Berbayar",
      cell: (row) => (
        <StatusDot tone={row.isPaid ? "ok" : "off"}>
          {row.isPaid ? "Ya" : "Tidak"}
        </StatusDot>
      ),
    },
    {
      key: "quotaDays",
      header: "Kuota/thn",
      cell: (row) => (row.isPaid ? <span>{row.quotaDays} hari</span> : <span className="text-muted-foreground">—</span>),
    },
    {
      key: "maxApplyDelayDays",
      header: "Max H",
      cell: (row) =>
        row.maxApplyDelayDays === null || row.maxApplyDelayDays === undefined ? (
          <span className="text-muted-foreground">—</span>
        ) : (
          <span>H+{row.maxApplyDelayDays}</span>
        ),
    },
    {
      key: "maxRequestsPerMonth",
      header: "Max/bln",
      cell: (row) =>
        row.maxRequestsPerMonth === null || row.maxRequestsPerMonth === undefined ? (
          <span className="text-muted-foreground">—</span>
        ) : (
          <span>{row.maxRequestsPerMonth}x</span>
        ),
    },
    {
      key: "minTenureMonths",
      header: "Min. Kerja",
      cell: (row) =>
        row.minTenureMonths === null || row.minTenureMonths === undefined ? (
          <span className="text-muted-foreground">—</span>
        ) : (
          <span>{row.minTenureMonths} bln</span>
        ),
    },
    {
      key: "requiresAttachment",
      header: "Lampiran",
      cell: (row) => (row.requiresAttachment ? <span>Wajib</span> : <span className="text-muted-foreground">Tidak</span>),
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

  const toggle = (on: boolean, onToggle: () => void) => (
    <div className="flex items-center gap-2">
      <button
        type="button"
        onClick={onToggle}
        className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors ${on ? "bg-green-500" : "bg-gray-300 dark:bg-gray-600"}`}
      >
        <span className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${on ? "translate-x-6" : "translate-x-1"}`} />
      </button>
      <span className="text-sm text-gray-600 dark:text-gray-400">{on ? "Ya" : "Tidak"}</span>
    </div>
  );

  return (
    <div className="w-full space-y-3">
      <BreadcrumbHeader title="Cuti" subtitle="Kelola tipe cuti, kuota & aturan pengajuan">
        <Button
          onClick={openCreateModal}
          className="flex items-center gap-2 bg-white dark:bg-gray-900 text-primary-600 dark:text-primary-400 border border-gray-200 dark:border-gray-700 hover:bg-primary-50 dark:hover:bg-primary-950"
        >
          <Plus className="w-5 h-5" />
          <span>Tambah Cuti</span>
        </Button>
      </BreadcrumbHeader>

      {error && (
        <div className="bg-red-50 dark:bg-red-950 border-l-4 border-red-500 rounded-lg p-4 shadow-sm">
          <p className="text-red-800 dark:text-red-200 font-medium">{(error as Error).message || "Terjadi kesalahan"}</p>
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        <StatCard
          icon={<CalendarDays className="h-5 w-5" />}
          label="Total Tipe"
          value={isLoading ? "-" : pagination.total}
          subtitle="Semua tipe cuti terdaftar"
        />
        <StatCard
          icon={<CalendarDays className="h-5 w-5" />}
          label="Ditampilkan"
          value={isLoading ? "-" : rows.length}
          subtitle="Tipe pada halaman ini"
        />
        <StatCard
          icon={<CalendarDays className="h-5 w-5" />}
          label="Tipe Aktif"
          value={isLoading ? "-" : activeCount}
        />
      </div>

      <FilterToolbar
        searchValue={searchTerm}
        onSearchChange={setSearchTerm}
        searchPlaceholder="Cari nama cuti..."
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
        keyExtractor={(t: LeaveType) => t.id}
        isLoading={isLoading}
        emptyMessage="Tidak ada tipe cuti ditemukan"
        emptyIcon={<CalendarDays className="w-16 h-16" />}
        actions={(row: LeaveType) => (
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
        keyExtractor={(t: LeaveType) => t.id}
        isLoading={isLoading}
        emptyMessage="Tidak ada tipe cuti ditemukan"
        emptyIcon={<CalendarDays className="w-16 h-16 text-gray-300 dark:text-gray-600" />}
        renderCard={(row: LeaveType) => (
          <MobileRecordCard
            icon={<CalendarDays className="h-5 w-5" />}
            title={row.name}
            subtitle={row.code || undefined}
            status={
              <StatusDot tone={row.isActive ? "ok" : "off"}>
                {row.isActive ? "Aktif" : "Tidak Aktif"}
              </StatusDot>
            }
            meta={[
              { label: "Berbayar", value: row.isPaid ? "Ya" : "Tidak" },
              {
                label: "Kuota/thn",
                value: row.isPaid ? `${row.quotaDays} hari` : "—",
              },
              {
                label: "Max H",
                value:
                  row.maxApplyDelayDays === null || row.maxApplyDelayDays === undefined
                    ? "—"
                    : `H+${row.maxApplyDelayDays}`,
              },
              {
                label: "Max/bln",
                value:
                  row.maxRequestsPerMonth === null || row.maxRequestsPerMonth === undefined
                    ? "—"
                    : `${row.maxRequestsPerMonth}x`,
              },
              {
                label: "Min. Kerja",
                value:
                  row.minTenureMonths === null || row.minTenureMonths === undefined
                    ? "—"
                    : `${row.minTenureMonths} bln`,
              },
              { label: "Lampiran", value: row.requiresAttachment ? "Wajib" : "Tidak" },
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
            <DialogTitle>{editing ? "Edit Cuti" : "Tambah Cuti"}</DialogTitle>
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
                Nama Tipe Cuti <span className="text-red-500 dark:text-red-400">*</span>
              </label>
              <Input
                type="text"
                required
                value={formData.name}
                onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-primary-500 focus:border-transparent"
                placeholder="cth: Cuti Melahirkan"
              />
            </div>
            {editing && (
            <div>
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Berbayar (paid leave)</label>
              {toggle(formData.isPaid, () => setFormData((p) => ({ ...p, isPaid: !p.isPaid })))}
            </div>
            )}
            <div>
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Kuota per tahun (hari)</label>
              <NumberInput
                integer={true}
                value={formData.quotaDays}
                onValueChange={(v) => setFormData({ ...formData, quotaDays: v })}
                className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-primary-500 focus:border-transparent"
                placeholder="12"
              />
            </div>
            {editing && (
            <div>
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Max pengajuan (hari setelah mulai)</label>
              <NumberInput
                integer={true}
                value={formData.maxApplyDelayDays}
                onValueChange={(v) => setFormData({ ...formData, maxApplyDelayDays: v })}
                className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-primary-500 focus:border-transparent"
                placeholder="kosong = wajib H-3"
              />
              <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">0 = boleh diajukan di hari H (seperti Sakit).</p>
            </div>
            )}
            <div>
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Max pengajuan per bulan (x)</label>
              <NumberInput
                integer={true}
                value={formData.maxRequestsPerMonth}
                onValueChange={(v) => setFormData({ ...formData, maxRequestsPerMonth: v })}
                className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-primary-500 focus:border-transparent"
                placeholder="kosong = tanpa batas"
              />
              <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">1 = sebulan 1x (seperti Sakit).</p>
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Masa kerja minimum (bulan)</label>
              <NumberInput
                integer={true}
                value={formData.minTenureMonths}
                onValueChange={(v) => setFormData({ ...formData, minTenureMonths: v })}
                className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-primary-500 focus:border-transparent"
                placeholder="kosong = tanpa syarat"
              />
              <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">cth: 12 = baru boleh ambil setelah 1 tahun kerja.</p>
            </div>
            {editing && (
            <div>
              <label className="flex items-center gap-2 text-sm text-gray-700 dark:text-gray-300">
                <input
                  type="checkbox"
                  checked={formData.requiresAttachment}
                  onChange={(e) => setFormData({ ...formData, requiresAttachment: e.target.checked })}
                  className="rounded border-gray-300 dark:border-gray-600"
                />
                Wajib lampiran
              </label>
            </div>
            )}
            {editing && (
              <div>
                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Status</label>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setFormData((prev) => ({ ...prev, isActive: !prev.isActive }))}
                    className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors ${formData.isActive ? "bg-green-500" : "bg-gray-300 dark:bg-gray-600"}`}
                  >
                    <span className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${formData.isActive ? "translate-x-6" : "translate-x-1"}`} />
                  </button>
                  <span className="text-sm text-gray-600 dark:text-gray-400">{formData.isActive ? "Aktif" : "Tidak Aktif"}</span>
                </div>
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
                  Apakah Anda yakin ingin menghapus tipe cuti <strong>{toDelete?.name}</strong>?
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
