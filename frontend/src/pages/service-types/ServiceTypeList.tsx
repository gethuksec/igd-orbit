import { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  Plus,
  Edit,
  Trash2,
  Eye,
  Wrench,
  Clock,
  Save,
  Loader2,
  } from 'lucide-react';
import { serviceTypesService } from '../../services/service-types.service';
import { toast } from 'sonner';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { BreadcrumbHeader, StatCard, FilterToolbar, DataTable, StatusDot, RowsPerPageSelect, MobileRecordCard, MobileRecordCards } from '@/components/shared';
import type { Column } from '@/components/shared';
import { CurrencyInput } from '@/components/ui/currency-input';
import { NumberInput } from '@/components/ui/number-input';
import { toNullableNumber } from '@/utils/numberInput';
import { formatDateTimeId } from '@/lib/utils';

export default function ServiceTypeList() {
  const [searchTerm, setSearchTerm] = useState('');
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState<10 | 20 | 50 | 100>(20);
  const [deleteModalOpen, setDeleteModalOpen] = useState(false);
  const [serviceTypeToDelete, setServiceTypeToDelete] = useState<{ id: string; name: string } | null>(null);
  const queryClient = useQueryClient();

  type StatusFilter = 'all' | 'active' | 'inactive';
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');

  // Form Modal state
  const [formModalOpen, setFormModalOpen] = useState(false);
  const [editingServiceType, setEditingServiceType] = useState<any>(null);
  const [formData, setFormData] = useState({
    name: '',
    code: '',
    description: '',
    basePrice: null as number | null,
    minPrice: null as number | null,
    maxPrice: null as number | null,
    slaHours: null as number | null,
    isActive: true,
  });

  const { data: serviceTypes = [], isLoading, error, refetch } = useQuery({
    queryKey: ['service-types', searchTerm, statusFilter],
    queryFn: () => serviceTypesService.getAll({ status: statusFilter }),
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
    refetch();
  }, [statusFilter, refetch]);

  const deleteMutation = useMutation({
    mutationFn: (id: string) => serviceTypesService.delete(id),
    onSuccess: () => {
      toast.success('Layanan berhasil dihapus');
      setDeleteModalOpen(false);
      setServiceTypeToDelete(null);
      queryClient.invalidateQueries({ queryKey: ['service-types'] });
    },
    onError: (error: any) => {
      toast.error(error.response?.data?.message || 'Gagal menghapus layanan');
    },
  });

  const saveMutation = useMutation({
    mutationFn: (data: any) => {
      const submitData = {
        ...data,
        basePrice: data.basePrice,
        minPrice: data.minPrice ?? undefined,
        maxPrice: data.maxPrice ?? undefined,
        slaHours: data.slaHours,
      };
      if (editingServiceType) {
        return serviceTypesService.update(editingServiceType.id, submitData);
      }
      return serviceTypesService.create(submitData);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['service-types'] });
      toast.success(editingServiceType ? 'Layanan berhasil diupdate' : 'Layanan berhasil ditambahkan');
      setFormModalOpen(false);
      setEditingServiceType(null);
      setFormData({
        name: '',
        code: '',
        description: '',
        basePrice: null,
        minPrice: null,
        maxPrice: null,
        slaHours: null,
        isActive: true,
      });
    },
    onError: (error: any) => {
      toast.error(error.response?.data?.message || 'Terjadi kesalahan');
    },
  });

  const openCreateModal = () => {
    setEditingServiceType(null);
    setFormData({
      name: '',
      code: '',
      description: '',
      basePrice: null,
      minPrice: null,
      maxPrice: null,
      slaHours: null,
      isActive: true,
    });
    setFormModalOpen(true);
  };

  const openEditModal = (st: any) => {
    setEditingServiceType(st);
    setFormData({
      name: st.name || '',
      code: st.code || '',
      description: st.description || '',
      basePrice: toNullableNumber(st.basePrice),
      minPrice: toNullableNumber(st.minPrice),
      maxPrice: toNullableNumber(st.maxPrice),
      slaHours: toNullableNumber(st.slaHours),
      isActive: st.isActive !== false,
    });
    setFormModalOpen(true);
  };

  const handleFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (formData.basePrice === null || formData.basePrice < 0) {
      toast.error('Harga Dasar wajib diisi dan minimal 0');
      return;
    }
    if (formData.slaHours === null || formData.slaHours < 0) {
      toast.error('SLA wajib diisi dan minimal 0');
      return;
    }
    if (
      (formData.minPrice !== null && formData.minPrice < 0) ||
      (formData.maxPrice !== null && formData.maxPrice < 0)
    ) {
      toast.error('Harga minimum/maksimum minimal 0');
      return;
    }
    saveMutation.mutate(formData);
  };

  const activeCount = serviceTypes.filter((st) => st.isActive).length;
  const totalServiceOrders = serviceTypes.reduce((acc, st) => acc + (st.serviceOrderCount || 0), 0);

  const formatPrice = (price: number) => {
    return new Intl.NumberFormat('id-ID', {
      style: 'currency',
      currency: 'IDR',
      minimumFractionDigits: 0,
    }).format(price);
  };

  const formatSLA = (hours: number) => {
    if (hours < 24) {
      return `${hours} jam`;
    }
    return `${Math.floor(hours / 24)} hari`;
  };

  const totalPages = Math.max(1, Math.ceil(serviceTypes.length / limit));
  const currentPage = Math.min(page, totalPages);
  const paginatedServiceTypes = serviceTypes.slice((currentPage - 1) * limit, currentPage * limit);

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

  const renderServiceTypeActions = (st: any) => (
    <div className="flex items-center justify-end gap-2">
      <Link
        to={`/service-types/${st.id}`}
        title="Lihat Detail"
        className="inline-flex h-8 w-8 items-center justify-center rounded-lg border text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
      >
        <Eye className="h-4 w-4" />
      </Link>
      <button
        type="button"
        onClick={() => openEditModal(st)}
        title="Edit"
        className="inline-flex h-8 w-8 items-center justify-center rounded-lg border text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
      >
        <Edit className="h-4 w-4" />
      </button>
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          setServiceTypeToDelete({ id: st.id, name: st.name });
          setDeleteModalOpen(true);
        }}
        title="Hapus"
        className="inline-flex h-8 w-8 items-center justify-center rounded-lg border text-muted-foreground transition-colors hover:bg-red-50 dark:hover:bg-red-950 hover:text-red-600 dark:hover:text-red-400"
      >
        <Trash2 className="h-4 w-4" />
      </button>
    </div>
  );

  const columns: Column<any>[] = [
    {
      key: 'name',
      stickyLeft: true,
      header: 'Layanan',
      cell: (st) => (
        <div className="flex items-center gap-4">
          <div className="flex h-10 w-10 items-center justify-center rounded-lg border bg-muted text-muted-foreground">
            <Wrench className="h-5 w-5" />
          </div>
          <div>
            <div className="text-[15px] font-medium text-foreground">{st.name}</div>
            <div className="text-xs text-muted-foreground mt-1 font-mono">{st.code}</div>
          </div>
        </div>
      ),
    },
    {
      key: 'price',
      header: 'Harga',
      cell: (st) => (
        <div className="text-sm">
          {st.minPrice && st.maxPrice ? (
            <div>
              <div className="font-medium tabular-nums text-foreground">
                {formatPrice(st.minPrice)} - {formatPrice(st.maxPrice)}
              </div>
              <div className="text-xs text-muted-foreground">Base: {formatPrice(st.basePrice)}</div>
            </div>
          ) : (
            <div className="font-medium tabular-nums text-foreground">{formatPrice(st.basePrice)}</div>
          )}
        </div>
      ),
    },
    {
      key: 'sla',
      header: 'SLA',
      cell: (st) => (
        <div className="text-sm font-medium tabular-nums text-foreground">{formatSLA(st.slaHours)}</div>
      ),
    },
    {
      key: 'serviceOrderCount',
      header: 'Service Order',
      cell: (st) => (
        <div className="text-sm font-medium tabular-nums text-foreground">{st.serviceOrderCount || 0}</div>
      ),
    },
    {
      key: 'isActive',
      header: 'Status',
      cell: (st) => (
        <StatusDot tone={st.isActive ? 'ok' : 'off'}>
          {st.isActive ? 'Aktif' : 'Tidak Aktif'}
        </StatusDot>
      ),
    },
    {
      key: 'updatedAt',
      header: 'Terakhir Diupdate',
      cell: (st) => formatDate(st.updatedAt),
    },
  ];

  return (
    <div className="w-full space-y-3">
      <BreadcrumbHeader title="Manajemen Layanan" subtitle="Kelola jenis layanan servis">
        <Button
          onClick={openCreateModal}
          className="flex items-center gap-2 bg-white dark:bg-gray-900 text-primary-600 dark:text-primary-400 border border-gray-200 dark:border-gray-700 hover:bg-primary-50 dark:hover:bg-primary-950"
        >
          <Plus className="w-5 h-5" />
          <span>Tambah Layanan</span>
        </Button>
      </BreadcrumbHeader>

      {error && (
        <div className="bg-red-50 dark:bg-red-950 border-l-4 border-red-500 rounded-lg p-4 shadow-sm">
          <p className="text-red-800 dark:text-red-200 font-medium">{(error as Error).message || 'Terjadi kesalahan'}</p>
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        <StatCard
          icon={<Wrench className="h-5 w-5" />}
          label="Total Layanan"
          value={isLoading ? '-' : serviceTypes.length}
          subtitle="Semua layanan terdaftar"
        />
        <StatCard
          icon={<Clock className="h-5 w-5" />}
          label="Total Service Order"
          value={isLoading ? '-' : totalServiceOrders}
          subtitle="Dari semua layanan"
        />
        <StatCard
          icon={<Wrench className="h-5 w-5" />}
          label="Layanan Aktif"
          value={isLoading ? '-' : activeCount}
        />
      </div>

      <FilterToolbar
        searchValue={searchTerm}
        onSearchChange={setSearchTerm}
        searchPlaceholder="Cari nama layanan, kode, deskripsi"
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
          }
        }}
        onReset={() => {
          setStatusFilter("all");
        }}
      />

      {/* Desktop table (>=lg). Mobile uses MobileRecordCards below. */}
      <div className="hidden lg:block">
      <DataTable
        actionsPosition="left"
        scrollHeightClass="max-h-[68vh]"
        columns={columns}
        data={paginatedServiceTypes}
        keyExtractor={(st: any) => st.id}
        isLoading={isLoading}
        emptyMessage="Tidak ada layanan ditemukan"
        emptyIcon={<Wrench className="w-16 h-16" />}
        actions={renderServiceTypeActions}
      />
      </div>

      {/* Mobile cards (<lg) — same data and actions as the desktop table. */}
      <MobileRecordCards
        data={paginatedServiceTypes}
        keyExtractor={(st: any) => st.id}
        isLoading={isLoading}
        emptyMessage="Tidak ada layanan ditemukan"
        emptyIcon={<Wrench className="w-16 h-16 text-gray-300 dark:text-gray-600" />}
        renderCard={(st: any) => (
          <MobileRecordCard
            icon={<Wrench className="h-5 w-5" />}
            title={st.name}
            subtitle={st.code || undefined}
            status={
              <StatusDot tone={st.isActive ? 'ok' : 'off'}>
                {st.isActive ? 'Aktif' : 'Tidak Aktif'}
              </StatusDot>
            }
            meta={[
              {
                label: 'Harga',
                value:
                  st.minPrice && st.maxPrice
                    ? `${formatPrice(st.minPrice)} - ${formatPrice(st.maxPrice)}`
                    : formatPrice(st.basePrice),
              },
              { label: 'SLA', value: formatSLA(st.slaHours) },
              { label: 'Service Order', value: st.serviceOrderCount || 0 },
            ]}
            actions={renderServiceTypeActions(st)}
            footer={formatDateTimeId(st.updatedAt)}
          />
        )}
      />

      {!isLoading && serviceTypes.length > 0 && (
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
            Menampilkan {paginatedServiceTypes.length} dari{' '}
            <span className="font-medium tabular-nums">{serviceTypes.length}</span> layanan
            <span className="ml-2 text-gray-500 dark:text-gray-400">
              (Halaman {currentPage} dari {totalPages})
            </span>
          </div>
          <div className="flex items-center justify-between gap-1 sm:justify-end">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setPage(currentPage - 1)}
              disabled={currentPage === 1}
            >
              Sebelumnya
            </Button>
            <span className="hidden items-center gap-1 sm:flex">
              {getPageNumbers(currentPage, totalPages).map((n, i) =>
                n === '...' ? (
                  <span key={`e${i}`} className="px-1 text-gray-400 dark:text-gray-500">
                    …
                  </span>
                ) : (
                  <Button
                    key={n}
                    variant={n === currentPage ? 'default' : 'outline'}
                    size="sm"
                    className={n === currentPage ? 'bg-primary text-white' : ''}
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
              onClick={() => setPage(currentPage + 1)}
              disabled={currentPage >= totalPages}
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
            setEditingServiceType(null);
            setFormData({
              name: '',
              code: '',
              description: '',
              basePrice: null,
              minPrice: null,
              maxPrice: null,
              slaHours: null,
              isActive: true,
            });
          }
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{editingServiceType ? 'Edit Layanan' : 'Tambah Layanan'}</DialogTitle>
          </DialogHeader>
        <form onSubmit={handleFormSubmit} className="space-y-4">
          <div>
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
              Nama Layanan <span className="text-red-500 dark:text-red-400">*</span>
            </label>
            <Input
              type="text"
              required
              value={formData.name}
              onChange={(e) => setFormData({ ...formData, name: e.target.value })}
              className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-primary-500 focus:border-transparent"
              placeholder="Nama layanan"
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
              Kode Layanan <span className="text-red-500 dark:text-red-400">*</span>
            </label>
            <input
              type="text"
              required
              value={formData.code}
              onChange={(e) => setFormData({ ...formData, code: e.target.value })}
              className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-primary-500 focus:border-transparent"
              placeholder="Kode layanan"
              data-caps="off"
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
              Deskripsi
            </label>
            <Textarea
              value={formData.description}
              onChange={(e) => setFormData({ ...formData, description: e.target.value })}
              rows={2}
              className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-primary-500 focus:border-transparent"
              placeholder="Deskripsi layanan (opsional)"
            />
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                Harga Dasar <span className="text-red-500 dark:text-red-400">*</span>
              </label>
              <CurrencyInput
                value={formData.basePrice}
                onValueChange={(value) =>
                  setFormData({ ...formData, basePrice: value })
                }
                className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-primary-500 focus:border-transparent"
                placeholder="0"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                Harga Minimum
              </label>
              <CurrencyInput
                value={formData.minPrice}
                onValueChange={(value) =>
                  setFormData({ ...formData, minPrice: value })
                }
                className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-primary-500 focus:border-transparent"
                placeholder="0"
              />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                Harga Maksimum
              </label>
              <CurrencyInput
                value={formData.maxPrice}
                onValueChange={(value) =>
                  setFormData({ ...formData, maxPrice: value })
                }
                className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-primary-500 focus:border-transparent"
                placeholder="0"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                SLA (Jam) <span className="text-red-500 dark:text-red-400">*</span>
              </label>
              <NumberInput
                integer={false}
                value={formData.slaHours}
                onValueChange={(value) =>
                  setFormData({ ...formData, slaHours: value })
                }
                className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-primary-500 focus:border-transparent"
                placeholder="24"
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
                setEditingServiceType(null);
                setFormData({
                  name: '',
                  code: '',
                  description: '',
                  basePrice: null,
                  minPrice: null,
                  maxPrice: null,
                  slaHours: null,
                  isActive: true,
                });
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
            setServiceTypeToDelete(null);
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
                Apakah Anda yakin ingin menghapus layanan <strong>{serviceTypeToDelete?.name}</strong>?
              </p>
              <p className="text-xs text-gray-500 dark:text-gray-400">
                Tindakan ini akan melakukan soft delete (set isActive = false). Layanan tidak akan muncul di daftar, tetapi masih tersimpan di database.
              </p>
            </div>
          </div>
          <div className="flex gap-3 pt-2">
            <button
              onClick={() => {
                setDeleteModalOpen(false);
                setServiceTypeToDelete(null);
              }}
              className="flex-1 px-4 py-2 border border-gray-300 dark:border-gray-600 rounded-lg hover:bg-gray-50 dark:hover:bg-gray-800 font-medium transition-colors"
              disabled={deleteMutation.isPending}
            >
              Batal
            </button>
            <button
              onClick={() => {
                if (serviceTypeToDelete) {
                  deleteMutation.mutate(serviceTypeToDelete.id);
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
                'Hapus'
              )}
            </button>
          </div>
        </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
