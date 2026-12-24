import { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  Plus,
  Store,
  Eye,
  Edit,
  Trash2,
  AlertTriangle,
  Loader2,
  MapPin,
} from 'lucide-react';
import { branchesService, type BranchType } from '../../services/branches.service';
import { BreadcrumbHeader, StatCard, FilterToolbar, DataTable, StatusDot, RowsPerPageSelect } from '@/components/shared';
import type { Column } from '@/components/shared';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { FormSelect } from '@/components/ui/form-select';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '../../components/ui/dialog';
import { toast } from 'sonner';
import { formatDateTimeId } from '@/lib/utils';
import WilayahCascade from '@/components/WilayahCascade';

type StatusFilter = 'all' | 'active' | 'inactive';
type TypeFilter = BranchType | 'all';

interface SimpleFormData {
  name: string;
  code: string;
  type: BranchType;
  latitude: string;
  longitude: string;
  attendanceRadiusM: string;
  phone: string;
  email: string;
  address: string;
  subdistrict: string;
  city: string;
  province: string;
  isActive: boolean;
}

const defaultForm: SimpleFormData = {
  name: '',
  code: '',
  type: 'SALES',
  latitude: '',
  longitude: '',
  attendanceRadiusM: '100',
  phone: '',
  email: '',
  address: '',
  subdistrict: '',
  city: '',
  province: '',
  isActive: true,
};

const parseOptionalNumber = (value: string): number | null => {
  const trimmed = value.trim();
  if (trimmed === '') return null;
  const parsed = Number(trimmed);
  return Number.isFinite(parsed) ? parsed : null;
};

export default function BranchList() {
  const queryClient = useQueryClient();
  const [searchTerm, setSearchTerm] = useState('');
  const [page, setPage] = useState(1);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [typeFilter, setTypeFilter] = useState<TypeFilter>('all');
  const [limit, setLimit] = useState<10 | 20 | 50 | 100>(20);
  const [deleteModalOpen, setDeleteModalOpen] = useState(false);
  const [branchToDelete, setBranchToDelete] = useState<{ id: string; name: string } | null>(null);
  const [showFormModal, setShowFormModal] = useState(false);
  const [editingBranch, setEditingBranch] = useState<any>(null);
  const [formData, setFormData] = useState<SimpleFormData>(defaultForm);

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['branches', page, limit, searchTerm, statusFilter, typeFilter],
    queryFn: () => branchesService.getList({
      page,
      limit,
      search: searchTerm || undefined,
      status: statusFilter === 'all' ? 'all' : statusFilter === 'active' ? 'active' : 'inactive',
      type: typeFilter,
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
    refetch();
  }, [statusFilter, typeFilter]);

  const deleteMutation = useMutation({
    mutationFn: (id: string) => branchesService.delete(id),
    onSuccess: () => {
      toast.success('Cabang berhasil dihapus');
      setDeleteModalOpen(false);
      setBranchToDelete(null);
      queryClient.invalidateQueries({ queryKey: ['branches'] });
    },
    onError: (error: any) => {
      toast.error(error.response?.data?.message || 'Gagal menghapus cabang');
    },
  });

  const createMutation = useMutation({
    mutationFn: (data: any) => branchesService.create(data),
    onSuccess: () => {
      toast.success('Cabang berhasil ditambahkan');
      queryClient.invalidateQueries({ queryKey: ['branches'] });
      setShowFormModal(false);
      setEditingBranch(null);
      setFormData(defaultForm);
    },
    onError: (err: any) => {
      toast.error(err.response?.data?.message || 'Gagal menambahkan cabang');
    },
  });

  const updateMutation = useMutation({
    mutationFn: ({ id, data }: { id: string; data: any }) => branchesService.update(id, data),
    onSuccess: () => {
      toast.success('Cabang berhasil diupdate');
      queryClient.invalidateQueries({ queryKey: ['branches'] });
      setShowFormModal(false);
      setEditingBranch(null);
      setFormData(defaultForm);
    },
    onError: (err: any) => {
      toast.error(err.response?.data?.message || 'Gagal mengupdate cabang');
    },
  });

  const branches = data?.data || [];
  const pagination = data?.meta || { page: 1, limit: 20, total: 0, totalPages: 1 };
  const activeCount = branches.filter((b: any) => b.isActive).length;

  const openCreateModal = () => {
    setEditingBranch(null);
    setFormData(defaultForm);
    setShowFormModal(true);
  };

  const openEditModal = (branch: any) => {
    setEditingBranch(branch);
    setFormData({
      name: branch.name || '',
      code: branch.code || '',
      type: branch.type || 'SALES',
      latitude: branch.latitude != null ? String(branch.latitude) : '',
      longitude: branch.longitude != null ? String(branch.longitude) : '',
      attendanceRadiusM:
        branch.attendanceRadiusM != null ? String(branch.attendanceRadiusM) : '',
      phone: branch.phone || '',
      email: branch.email || '',
      address: branch.address || '',
      subdistrict: branch.subdistrict || '',
      city: branch.city || '',
      province: branch.province || '',
      isActive: branch.isActive !== false,
    });
    setShowFormModal(true);
  };

  const handleFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const payload = {
      ...formData,
      latitude: parseOptionalNumber(formData.latitude),
      longitude: parseOptionalNumber(formData.longitude),
      attendanceRadiusM: parseOptionalNumber(formData.attendanceRadiusM),
    };
    if (editingBranch) {
      updateMutation.mutate({ id: editingBranch.id, data: payload });
    } else {
      createMutation.mutate(payload);
    }
  };

  const isPending = createMutation.isPending || updateMutation.isPending;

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
      key: 'name',
      stickyLeft: true,
      header: 'Kode & Nama',
      cell: (branch) => (
        <div className="flex items-center gap-4">
          <div className="flex h-10 w-10 items-center justify-center rounded-lg border bg-muted text-muted-foreground">
            <Store className="h-5 w-5" />
          </div>
          <div>
            <div className="text-[15px] font-medium text-foreground">{branch.name}</div>
            <div className="text-xs text-muted-foreground mt-1 font-mono">{branch.code || '-'}</div>
          </div>
        </div>
      ),
    },
    {
      key: 'type',
      header: 'Tipe',
      cell: (branch) => (
        <Badge variant={branch.type === 'NON_SALES' ? 'secondary' : 'outline'}>
          {branch.type === 'NON_SALES' ? 'Non-Sales' : 'Sales'}
        </Badge>
      ),
    },
    {
      key: 'location',
      header: 'Lokasi',
      cell: (branch) => (
        <div className="flex items-start gap-2 max-w-md">
          <MapPin className="w-4 h-4 text-gray-400 dark:text-gray-500 mt-0.5 flex-shrink-0" />
          <div className="text-sm text-muted-foreground">
            {branch.address && <div>{branch.address}</div>}
            <div className="text-xs text-muted-foreground mt-0.5">
              {[branch.city, branch.province].filter(Boolean).join(', ') || '-'}
            </div>
          </div>
        </div>
      ),
    },
    {
      key: 'contact',
      header: 'Kontak',
      cell: (branch) => (
        <div className="text-sm text-muted-foreground">
          {branch.phone || '-'}
          {branch.email && <div className="text-xs">{branch.email}</div>}
        </div>
      ),
    },
    {
      key: 'stats',
      header: 'Statistik',
      cell: (branch) => (
        <div className="text-xs text-muted-foreground">
          <div>Users: {branch.userCount || 0}</div>
          <div>Stok: {branch.productStockCount || 0}</div>
          <div>Transaksi: {branch.salesTransactionCount || 0}</div>
        </div>
      ),
    },
    {
      key: 'isActive',
      header: 'Status',
      cell: (branch) => (
        <StatusDot tone={branch.isActive ? 'ok' : 'off'}>
          {branch.isActive ? 'Aktif' : 'Tidak Aktif'}
        </StatusDot>
      ),
    },
    {
      key: 'updatedAt',
      header: 'Terakhir Diupdate',
      cell: (r: any) => (
        <div className='text-sm tabular-nums text-muted-foreground'>
          {formatDateTimeId(r.updatedAt)}
        </div>
      ),
    },
  ];

  const statusBtns: { key: StatusFilter; label: string }[] = [
    { key: 'all', label: 'Semua' },
    { key: 'active', label: 'Aktif' },
    { key: 'inactive', label: 'Tidak Aktif' },
  ];

  return (
    <div className="w-full space-y-3">
      <BreadcrumbHeader title="Manajemen Cabang" subtitle="Kelola cabang dan lokasi">
        <Button
          onClick={openCreateModal}
          className="flex items-center gap-2 bg-white dark:bg-gray-900 text-primary-600 dark:text-primary-400 border border-gray-200 dark:border-gray-700 hover:bg-primary-50 dark:hover:bg-primary-950"
        >
          <Plus className="w-5 h-5" />
          <span>Tambah Cabang</span>
        </Button>
      </BreadcrumbHeader>

      {error && (
        <div className="bg-red-50 dark:bg-red-950 border-l-4 border-red-500 rounded-lg p-4 shadow-sm">
          <p className="text-red-800 dark:text-red-200 font-medium">{(error as Error).message || 'Terjadi kesalahan'}</p>
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        <StatCard
          icon={<Store className="h-5 w-5" />}
          label="Total Cabang"
          value={isLoading ? '-' : pagination.total}
          subtitle="Semua cabang terdaftar"
        />
        <StatCard
          icon={<Store className="h-5 w-5" />}
          label="Total Terisi"
          value={isLoading ? '-' : branches.length}
          subtitle="Cabang pada halaman ini"
        />
        <StatCard
          icon={<Store className="h-5 w-5" />}
          label="Cabang Aktif"
          value={isLoading ? '-' : activeCount}
        />
      </div>

      <FilterToolbar
        searchValue={searchTerm}
        onSearchChange={setSearchTerm}
        searchPlaceholder="Cari cabang, kode, lokasi, kontak..."
        fields={[
          {
            key: 'type',
            label: 'Tipe',
            type: 'select',
            options: [
              { value: 'SALES', label: 'Sales' },
              { value: 'NON_SALES', label: 'Non-Sales' },
            ],
          },
          {
            key: 'status',
            label: 'Status',
            type: 'select',
            options: statusBtns
              .filter((b) => b.key !== 'all')
              .map((b) => ({ value: b.key, label: b.label })),
          },
        ]}
        values={{
          type: typeFilter === 'all' ? '' : typeFilter,
          status: statusFilter === 'all' ? '' : statusFilter,
        }}
        onFieldChange={(key, v) => {
          if (key === 'type') {
            setTypeFilter((v || 'all') as TypeFilter);
            setPage(1);
          }
          if (key === 'status') {
            setStatusFilter((v || 'all') as StatusFilter);
            setPage(1);
          }
        }}
        onReset={() => {
          setTypeFilter('all');
          setStatusFilter('all');
          setPage(1);
        }}
      />

      <DataTable
        actionsPosition="left"
        scrollHeightClass="max-h-[68vh]"
        columns={columns}
        data={branches}
        keyExtractor={(b: any) => b.id}
        isLoading={isLoading}
        emptyMessage="Tidak ada cabang ditemukan"
        emptyIcon={<Store className="w-16 h-16" />}
        actions={(branch: any) => (
          <div className="flex items-center justify-end gap-2">
            <Link
              to={`/branches/${branch.id}`}
              title="Lihat Detail"
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            >
              <Eye className="h-4 w-4" />
            </Link>
            <button
              type="button"
              onClick={() => openEditModal(branch)}
              title="Edit"
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            >
              <Edit className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => {
                setBranchToDelete({ id: branch.id, name: branch.name });
                setDeleteModalOpen(true);
              }}
              title="Hapus"
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border text-muted-foreground transition-colors hover:bg-red-50 dark:hover:bg-red-950 hover:text-red-600 dark:hover:text-red-400"
            >
              <Trash2 className="h-4 w-4" />
            </button>
          </div>
        )}
      />

      {/* Pagination */}
      {!isLoading && branches.length > 0 && (
        <div className="bg-white dark:bg-gray-900 px-6 py-4 rounded-xl border border-gray-200 dark:border-gray-700 flex items-center justify-between gap-3">
          <RowsPerPageSelect
            value={limit}
            options={[10, 20, 50, 100]}
            onChange={(v) => {
              setLimit(v as 10 | 20 | 50 | 100);
              setPage(1);
            }}
          />
          <div className="text-sm text-gray-700 dark:text-gray-300">
            Menampilkan {branches.length} dari{' '}
            <span className="font-medium tabular-nums">{pagination.total}</span> cabang
            <span className="ml-2 text-gray-500 dark:text-gray-400">
              (Halaman {pagination.page} dari {pagination.totalPages})
            </span>
          </div>
          <div className="flex items-center gap-1">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setPage(page - 1)}
              disabled={page === 1}
            >
              Sebelumnya
            </Button>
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
        open={showFormModal}
        onOpenChange={(o) => {
          if (!o) {
            setShowFormModal(false);
            setEditingBranch(null);
            setFormData(defaultForm);
          }
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{editingBranch ? 'Edit Cabang' : 'Tambah Cabang'}</DialogTitle>
          </DialogHeader>
        <form onSubmit={handleFormSubmit} className="space-y-4">
          <div>
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
              Nama Cabang <span className="text-red-500 dark:text-red-400">*</span>
            </label>
            <Input
              type="text"
              required
              value={formData.name}
              onChange={(e) => setFormData({ ...formData, name: e.target.value })}
              placeholder="Nama cabang"
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
              Kode Cabang
            </label>
            <Input
              type="text"
              value={formData.code}
              onChange={(e) => setFormData({ ...formData, code: e.target.value })}
              placeholder="Kode cabang (opsional)"
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
              Tipe Cabang
            </label>
            <FormSelect
              value={formData.type}
              onChange={(e) =>
                setFormData({ ...formData, type: e.target.value as BranchType })
              }
            >
              <option value="SALES">Sales / Outlet</option>
              <option value="NON_SALES">Non-Sales (Kantor / Operasional)</option>
            </FormSelect>
          </div>
          <div className="grid grid-cols-3 gap-4">
            <div>
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                Latitude
              </label>
              <Input
                type="number"
                step="any"
                value={formData.latitude}
                onChange={(e) => setFormData({ ...formData, latitude: e.target.value })}
                placeholder="-6.200000"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                Longitude
              </label>
              <Input
                type="number"
                step="any"
                value={formData.longitude}
                onChange={(e) => setFormData({ ...formData, longitude: e.target.value })}
                placeholder="106.816666"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                Radius (m)
              </label>
              <Input
                type="number"
                min={0}
                value={formData.attendanceRadiusM}
                onChange={(e) =>
                  setFormData({ ...formData, attendanceRadiusM: e.target.value })
                }
                placeholder="100"
              />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                Telepon
              </label>
              <Input
                type="text"
                value={formData.phone}
                onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
                placeholder="Nomor telepon"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                Email
              </label>
              <Input
                type="email"
                value={formData.email}
                onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                placeholder="Email (opsional)"
              />
            </div>
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
              Alamat
            </label>
            <textarea
              value={formData.address}
              onChange={(e) => setFormData({ ...formData, address: e.target.value })}
              rows={2}
              className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-primary-500 focus:border-transparent"
              placeholder="Alamat lengkap (opsional)"
            />
          </div>
          <WilayahCascade
            value={{
              province: formData.province,
              city: formData.city,
              subdistrict: formData.subdistrict,
            }}
            onChange={(next) => setFormData((prev) => ({ ...prev, ...next }))}
          />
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
                setShowFormModal(false);
                setEditingBranch(null);
                setFormData(defaultForm);
              }}
              className="flex-1 px-4 py-2 border border-gray-300 dark:border-gray-600 rounded-lg hover:bg-gray-50 dark:hover:bg-gray-800 font-medium transition-colors"
              disabled={isPending}
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={isPending}
              className="flex-1 px-4 py-2 bg-primary-600 text-white rounded-lg hover:bg-primary-700 font-medium transition-colors disabled:opacity-50 flex items-center justify-center gap-2"
            >
              {isPending ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Menyimpan...
                </>
              ) : (
                editingBranch ? 'Update' : 'Simpan'
              )}
            </button>
          </div>
        </form>
        </DialogContent>
      </Dialog>

      {/* Delete Confirmation Modal */}
      <Dialog
        open={deleteModalOpen}
        onOpenChange={(o) => {
          if (!o) {
            setDeleteModalOpen(false);
            setBranchToDelete(null);
          }
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Hapus Cabang</DialogTitle>
          </DialogHeader>
        <div className="space-y-4">
          <div className="flex items-center gap-3 p-4 bg-red-50 dark:bg-red-950 rounded-lg border border-red-200 dark:border-red-800">
            <AlertTriangle className="w-5 h-5 text-red-600 dark:text-red-400 flex-shrink-0" />
            <p className="text-sm text-red-800 dark:text-red-200">
              Apakah Anda yakin ingin menghapus cabang <strong>{branchToDelete?.name}</strong>?
              <br />
              <span className="text-xs text-red-600 dark:text-red-400 mt-1 block">
                Tindakan ini tidak dapat dibatalkan. Cabang akan dinonaktifkan.
              </span>
            </p>
          </div>
          <div className="flex gap-3 justify-end">
            <button
              onClick={() => {
                setDeleteModalOpen(false);
                setBranchToDelete(null);
              }}
              className="px-4 py-2 border border-gray-300 dark:border-gray-600 rounded-lg text-sm font-medium text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-800"
            >
              Batal
            </button>
            <button
              onClick={() => {
                if (branchToDelete) {
                  deleteMutation.mutate(branchToDelete.id);
                }
              }}
              disabled={deleteMutation.isPending}
              className="px-4 py-2 bg-red-600 text-white rounded-lg text-sm font-medium hover:bg-red-700 disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-2"
            >
              {deleteMutation.isPending && <Loader2 className="w-4 h-4 animate-spin" />}
              Hapus
            </button>
          </div>
        </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
