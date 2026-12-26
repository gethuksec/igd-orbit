import { useState, useEffect } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Plus, Warehouse as WarehouseIcon, MapPin, Phone, Eye, Edit, Trash2, Loader2, Building2 } from "lucide-react";
import { warehousesService } from "../../services/warehouses.service";
import { branchesService } from "../../services/branches.service";
import WarehouseFormModal from "./WarehouseFormModal";
import { BreadcrumbHeader, StatCard, FilterToolbar, DataTable, StatusDot, RowsPerPageSelect, MobileRecordCard, MobileRecordCards } from "@/components/shared";
import type { Column } from "@/components/shared";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { toast } from "sonner";
import { formatDateTimeId } from "@/lib/utils";

type StatusFilter = "all" | "active" | "inactive";

export default function WarehouseList() {
  const [searchParams] = useSearchParams();
  const queryClient = useQueryClient();
  const [searchTerm, setSearchTerm] = useState("");
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState<10 | 20 | 50 | 100>(20);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [outletFilter, setOutletFilter] = useState<string>(searchParams.get("outletId") || "");

  // Modal state (create/edit + delete)
  const [formModalOpen, setFormModalOpen] = useState(false);
  const [editingWarehouseId, setEditingWarehouseId] = useState<string | undefined>(undefined);
  const [deleteModalOpen, setDeleteModalOpen] = useState(false);
  const [warehouseToDelete, setWarehouseToDelete] = useState<{ id: string; name: string } | null>(null);

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ["warehouses", page, limit, searchTerm, statusFilter, outletFilter],
    queryFn: () =>
      warehousesService.getAll({
        page,
        limit,
        search: searchTerm || undefined,
        ...(statusFilter !== "all" ? { status: statusFilter } : {}),
        ...(outletFilter ? { outletId: outletFilter } : {}),
      }),
  });

  // Active outlets (branches) for the filter dropdown — public endpoint (role-safe)
  const { data: outletsData } = useQuery({
    queryKey: ["branches-active", { salesOnly: true }],
    queryFn: () => branchesService.getActive({ salesOnly: true }),
  });
  const outlets = outletsData || [];

  useEffect(() => {
    const debounce = setTimeout(() => {
      setPage(1);
      refetch();
    }, 500);
    return () => clearTimeout(debounce);
  }, [searchTerm]);

  useEffect(() => {
    setPage(1);
  }, [statusFilter, outletFilter]);

  const warehouses = data?.data || [];
  const pagination = data?.meta || {
    page: 1,
    limit: 20,
    total: 0,
    totalPages: 1,
  };

  const deleteMutation = useMutation({
    mutationFn: (id: string) => warehousesService.delete(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["warehouses"] });
      queryClient.invalidateQueries({ queryKey: ["pos-warehouses"] });
      toast.success("Gudang berhasil dihapus");
      setDeleteModalOpen(false);
      setWarehouseToDelete(null);
    },
    onError: (error: any) => {
      toast.error(error.response?.data?.message || "Gagal menghapus gudang");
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

  const columns: Column<any>[] = [
    {
      key: "name",
      stickyLeft: true,
      header: "Gudang",
      cell: (wh) => (
        <div className="flex items-center gap-4">
          <div className="flex h-10 w-10 items-center justify-center rounded-lg border bg-muted text-muted-foreground">
            <WarehouseIcon className="h-5 w-5" />
          </div>
          <div>
            <div className="text-[15px] font-medium text-foreground flex items-center gap-2">
              {wh.name}
              {wh.isMarketplace === true && (
                <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-purple-100 dark:bg-purple-950 text-purple-700 dark:text-purple-300">
                  Marketplace
                </span>
              )}
            </div>
            <div className="text-xs text-muted-foreground mt-1 font-mono">
              {wh.code || "-"}
            </div>
          </div>
        </div>
      ),
    },
    {
      key: "outlet",
      header: "Outlet",
      cell: (wh) => (
        <div className="flex items-center gap-2 text-sm text-foreground">
          <Building2 className="w-4 h-4 text-muted-foreground" />
          <span>{wh.outlet?.name || "-"}</span>
          {wh.outlet?.code && (
            <span className="text-xs text-muted-foreground font-mono">({wh.outlet.code})</span>
          )}
        </div>
      ),
    },
    {
      key: "city",
      header: "Kota",
      cell: (wh) => (
        <div className="flex items-center gap-1.5 text-sm text-muted-foreground">
          <MapPin className="w-4 h-4" />
          {wh.city || "-"}
        </div>
      ),
    },
    {
      key: "address",
      header: "Alamat",
      cell: (wh) => (
        <div className="text-sm text-muted-foreground max-w-[220px] truncate" title={wh.address || ""}>
          {wh.address || "-"}
        </div>
      ),
    },
    {
      key: "phone",
      header: "Telepon",
      cell: (wh) => (
        <div className="flex items-center gap-1.5 text-sm text-muted-foreground">
          <Phone className="w-4 h-4" />
          {wh.phone || "-"}
        </div>
      ),
    },
    {
      key: "contactPerson",
      header: "Contact Person",
      cell: (wh) => (
        <div className="text-sm text-foreground">
          <div>{wh.contactPerson || "-"}</div>
          {wh.mobilePhone && (
            <div className="text-xs text-muted-foreground mt-0.5">{wh.mobilePhone}</div>
          )}
        </div>
      ),
    },
    {
      // IGDERP-393: per-warehouse PoS/SR usability + sector (client Q4)
      key: "usage",
      header: "Pakai di",
      cell: (wh) => (
        <span className="inline-flex flex-wrap gap-1">
          {wh.showOnPos !== false ? (
            <span className="inline-flex items-center px-2 py-0.5 rounded-md text-xs font-semibold border bg-emerald-100 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-200 border-emerald-200 dark:border-emerald-800">PoS</span>
          ) : null}
          {wh.showOnSr !== false ? (
            <span className="inline-flex items-center px-2 py-0.5 rounded-md text-xs font-semibold border bg-sky-100 dark:bg-sky-950 text-sky-800 dark:text-sky-200 border-sky-200 dark:border-sky-800">SR</span>
          ) : null}
          <span className="text-xs text-muted-foreground">
            {wh.sector === "SALES" ? "· Sales" : wh.sector === "SERVICE" ? "· Service" : ""}
          </span>
        </span>
      ),
    },
    {
      key: "isActive",
      header: "Status",
      cell: (wh) => (
        <StatusDot tone={wh.isActive ? "ok" : "off"}>
          {wh.isActive ? "Aktif" : "Tidak Aktif"}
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

  const renderWarehouseActions = (wh: any) => (
    <div className="flex items-center justify-end gap-2">
      <Link
        to={`/warehouses/${wh.id}`}
        title="Lihat Detail"
        className="inline-flex h-8 w-8 items-center justify-center rounded-lg border text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
      >
        <Eye className="h-4 w-4" />
      </Link>
      <button
        type="button"
        onClick={() => {
          setEditingWarehouseId(wh.id);
          setFormModalOpen(true);
        }}
        title="Edit"
        className="inline-flex h-8 w-8 items-center justify-center rounded-lg border text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
      >
        <Edit className="h-4 w-4" />
      </button>
      <button
        type="button"
        title="Hapus"
        onClick={() => {
          setWarehouseToDelete({ id: wh.id, name: wh.name });
          setDeleteModalOpen(true);
        }}
        className="inline-flex h-8 w-8 items-center justify-center rounded-lg border text-muted-foreground transition-colors hover:bg-red-50 dark:hover:bg-red-950 hover:text-red-600 dark:hover:text-red-400"
      >
        <Trash2 className="h-4 w-4" />
      </button>
    </div>
  );

  const activeCount = warehouses.filter((w: any) => w.isActive).length;
  const outletCount = new Set(warehouses.map((w: any) => w.outletId)).size;

  return (
    <div className="w-full space-y-3">
      <BreadcrumbHeader title="Manajemen Gudang" subtitle="Kelola gudang per outlet">
        <Button
          onClick={() => {
            setEditingWarehouseId(undefined);
            setFormModalOpen(true);
          }}
          className="flex items-center gap-2"
        >
          <Plus className="w-5 h-5" />
          <span>Tambah Gudang</span>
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
          icon={<WarehouseIcon className="h-5 w-5" />}
          label="Total Gudang"
          value={isLoading ? "-" : pagination.total}
          subtitle="Semua gudang terdaftar"
        />
        <StatCard
          icon={<Building2 className="h-5 w-5" />}
          label="Total Outlet"
          value={isLoading ? "-" : outletCount}
          subtitle="Outlet pemilik gudang"
        />
        <StatCard
          icon={<WarehouseIcon className="h-5 w-5" />}
          label="Gudang Aktif"
          value={isLoading ? "-" : activeCount}
        />
      </div>

      <FilterToolbar
        searchValue={searchTerm}
        onSearchChange={setSearchTerm}
        searchPlaceholder="Cari nama gudang, kode, kota..."
        fields={[
          {
            key: "outlet",
            label: "Outlet",
            type: "select",
            options: outlets.map((b: any) => ({
              value: b.id,
              label: `${b.name} (${b.code})`,
            })),
          },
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
        values={{
          outlet: outletFilter,
          status: statusFilter === "all" ? "" : statusFilter,
        }}
        onFieldChange={(key, v) => {
          if (key === "outlet") {
            setOutletFilter(v || "");
            setPage(1);
          }
          if (key === "status") {
            setStatusFilter((v || "all") as StatusFilter);
            setPage(1);
          }
        }}
        onReset={() => {
          setOutletFilter("");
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
        data={warehouses}
        keyExtractor={(w: any) => w.id}
        isLoading={isLoading}
        emptyMessage="Tidak ada gudang ditemukan"
        emptyIcon={<WarehouseIcon className="w-16 h-16" />}
        actions={renderWarehouseActions}
      />
      </div>

      {/* Mobile cards (<lg) — same data and actions as the desktop table. */}
      <MobileRecordCards
        data={warehouses}
        keyExtractor={(w: any) => w.id}
        isLoading={isLoading}
        emptyMessage="Tidak ada gudang ditemukan"
        emptyIcon={<WarehouseIcon className="w-16 h-16 text-gray-300 dark:text-gray-600" />}
        renderCard={(wh: any) => (
          <MobileRecordCard
            icon={<WarehouseIcon className="h-5 w-5" />}
            title={
              <span className="inline-flex items-center gap-2">
                {wh.name}
                {wh.isMarketplace === true && (
                  <span className="rounded-full bg-purple-100 px-2 py-0.5 text-[11px] font-semibold text-purple-700 dark:bg-purple-950 dark:text-purple-300">
                    Marketplace
                  </span>
                )}
              </span>
            }
            subtitle={wh.code || undefined}
            status={
              <StatusDot tone={wh.isActive ? "ok" : "off"}>
                {wh.isActive ? "Aktif" : "Tidak Aktif"}
              </StatusDot>
            }
            meta={[
              {
                label: "Outlet",
                value: `${wh.outlet?.name || "-"}${wh.outlet?.code ? ` (${wh.outlet.code})` : ""}`,
              },
              {
                label: "Lokasi",
                value: [wh.address, wh.city].filter(Boolean).join(", ") || "-",
              },
              { label: "Telepon", value: wh.phone || "-" },
              {
                label: "Pakai di",
                value: (
                  <span className="inline-flex flex-wrap items-center justify-end gap-1">
                    {wh.showOnPos !== false && (
                      <span className="inline-flex items-center rounded-md border border-emerald-200 bg-emerald-100 px-2 py-0.5 text-xs font-semibold text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950 dark:text-emerald-200">
                        PoS
                      </span>
                    )}
                    {wh.showOnSr !== false && (
                      <span className="inline-flex items-center rounded-md border border-sky-200 bg-sky-100 px-2 py-0.5 text-xs font-semibold text-sky-800 dark:border-sky-800 dark:bg-sky-950 dark:text-sky-200">
                        SR
                      </span>
                    )}
                    {(wh.sector === "SALES" || wh.sector === "SERVICE") && (
                      <span className="text-xs text-muted-foreground">
                        {wh.sector === "SALES" ? "Sales" : "Service"}
                      </span>
                    )}
                  </span>
                ),
              },
            ]}
            actions={renderWarehouseActions(wh)}
            footer={formatDateTimeId(wh.updatedAt)}
          />
        )}
      />

      {/* Pagination */}
      {!isLoading && warehouses.length > 0 && (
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
            Menampilkan {warehouses.length} dari{' '}
            <span className="font-medium tabular-nums">{pagination.total}</span> gudang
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
      <WarehouseFormModal
        open={formModalOpen}
        onClose={() => {
          setFormModalOpen(false);
          setEditingWarehouseId(undefined);
        }}
        warehouseId={editingWarehouseId}
      />

      {/* Delete Confirmation Dialog */}
      <Dialog
        open={deleteModalOpen}
        onOpenChange={(open) => {
          if (!open) {
            setDeleteModalOpen(false);
            setWarehouseToDelete(null);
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
                  Apakah Anda yakin ingin menghapus gudang <strong>{warehouseToDelete?.name}</strong>?
                </p>
                <p className="text-xs text-gray-500 dark:text-gray-400">
                  Tindakan ini akan melakukan soft delete. Data tidak akan muncul di daftar, tetapi masih tersimpan di database.
                </p>
                <p className="mt-2 text-xs text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950 border border-amber-200 dark:border-amber-800 rounded-lg px-3 py-2">
                  Gudang yang memiliki stok, pergerakan stok, transfer, opname, atau transaksi tidak dapat dihapus — pesan error dari server akan ditampilkan apa adanya.
                </p>
              </div>
            </div>
            <div className="flex gap-3 pt-2">
              <button
                onClick={() => {
                  setDeleteModalOpen(false);
                  setWarehouseToDelete(null);
                }}
                disabled={deleteMutation.isPending}
                className="flex-1 px-4 py-2 border border-gray-300 dark:border-gray-600 rounded-lg hover:bg-gray-50 dark:hover:bg-gray-800 font-medium transition-colors"
              >
                Batal
              </button>
              <button
                onClick={() => {
                  if (warehouseToDelete) deleteMutation.mutate(warehouseToDelete.id);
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
