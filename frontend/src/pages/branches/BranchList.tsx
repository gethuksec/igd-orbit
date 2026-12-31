import { useState, useEffect } from 'react';
import { Link, useNavigate } from 'react-router-dom';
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
import { BreadcrumbHeader, StatCard, FilterToolbar, DataTable, StatusDot, RowsPerPageSelect, MobileRecordCard, MobileRecordCards } from '@/components/shared';
import type { Column } from '@/components/shared';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '../../components/ui/dialog';
import { toast } from 'sonner';
import { formatDateTimeId } from '@/lib/utils';

type StatusFilter = 'all' | 'active' | 'inactive';
type TypeFilter = BranchType | 'all';

export default function BranchList() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [searchTerm, setSearchTerm] = useState('');
  const [page, setPage] = useState(1);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [typeFilter, setTypeFilter] = useState<TypeFilter>('all');
  const [limit, setLimit] = useState<10 | 20 | 50 | 100>(20);
  const [deleteModalOpen, setDeleteModalOpen] = useState(false);
  const [branchToDelete, setBranchToDelete] = useState<{ id: string; name: string } | null>(null);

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

  const branches = data?.data || [];
  const pagination = data?.meta || { page: 1, limit: 20, total: 0, totalPages: 1 };
  const activeCount = branches.filter((b: any) => b.isActive).length;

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

  const renderBranchActions = (branch: any) => (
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
        onClick={() => navigate(`/branches/${branch.id}/edit`)}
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
  );

  const statusBtns: { key: StatusFilter; label: string }[] = [
    { key: 'all', label: 'Semua' },
    { key: 'active', label: 'Aktif' },
    { key: 'inactive', label: 'Tidak Aktif' },
  ];

  return (
    <div className="w-full space-y-3">
      <BreadcrumbHeader title="Manajemen Cabang" subtitle="Kelola cabang dan lokasi">
        <Button
          onClick={() => navigate('/branches/new')}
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

      {/* Desktop table (>=lg). Mobile uses MobileRecordCards below. */}
      <div className="hidden lg:block">
      <DataTable
        actionsPosition="left"
        scrollHeightClass="max-h-[68vh]"
        columns={columns}
        data={branches}
        keyExtractor={(b: any) => b.id}
        isLoading={isLoading}
        emptyMessage="Tidak ada cabang ditemukan"
        emptyIcon={<Store className="w-16 h-16" />}
        actions={renderBranchActions}
      />
      </div>

      {/* Mobile cards (<lg) — same data and actions as the desktop table. */}
      <MobileRecordCards
        data={branches}
        keyExtractor={(b: any) => b.id}
        isLoading={isLoading}
        emptyMessage="Tidak ada cabang ditemukan"
        emptyIcon={<Store className="w-16 h-16 text-gray-300 dark:text-gray-600" />}
        renderCard={(branch: any) => (
          <MobileRecordCard
            icon={<Store className="h-5 w-5" />}
            title={branch.name}
            subtitle={branch.code || undefined}
            status={
              <StatusDot tone={branch.isActive ? 'ok' : 'off'}>
                {branch.isActive ? 'Aktif' : 'Tidak Aktif'}
              </StatusDot>
            }
            meta={[
              {
                label: 'Tipe',
                value: (
                  <Badge variant={branch.type === 'NON_SALES' ? 'secondary' : 'outline'}>
                    {branch.type === 'NON_SALES' ? 'Non-Sales' : 'Sales'}
                  </Badge>
                ),
              },
              {
                label: 'Lokasi',
                value:
                  [branch.address, [branch.city, branch.province].filter(Boolean).join(', ')]
                    .filter(Boolean)
                    .join(' · ') || '-',
              },
              {
                label: 'Kontak',
                value: [branch.phone, branch.email].filter(Boolean).join(' · ') || '-',
              },
              {
                label: 'Statistik',
                value: `Users: ${branch.userCount || 0} · Stok: ${branch.productStockCount || 0} · Transaksi: ${branch.salesTransactionCount || 0}`,
              },
            ]}
            actions={renderBranchActions(branch)}
            footer={formatDateTimeId(branch.updatedAt)}
          />
        )}
      />

      {/* Pagination */}
      {!isLoading && branches.length > 0 && (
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
            Menampilkan {branches.length} dari{' '}
            <span className="font-medium tabular-nums">{pagination.total}</span> cabang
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
                Tindakan ini akan melakukan soft delete. Data cabang akan dihapus dari daftar aktif &amp; nonaktif, tetapi masih tersimpan di database.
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
