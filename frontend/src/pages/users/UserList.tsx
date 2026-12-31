import { useState, useEffect } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Eye, Edit, Trash2, Users, Mail, Phone, Shield, CheckCircle, XCircle, RefreshCw, Loader2 } from 'lucide-react';
import { usersService, type User } from '../../services/users.service';
import { toast } from 'sonner';
import { BreadcrumbHeader, StatCard, FilterToolbar, DataTable, StatusDot, RowsPerPageSelect, MobileRecordCard, MobileRecordCards } from '@/components/shared';
import type { Column } from '@/components/shared';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { formatDateTimeId } from '@/lib/utils';
import RequirePermission from '../../components/guards/RequirePermission';
import { UserFormModal } from './components/UserFormModal';
type StatusFilter = 'all' | 'active' | 'banned';

export default function UserList() {
  const [searchTerm, setSearchTerm] = useState('');
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState<10 | 20 | 50 | 100>(20);
  const [sortBy, setSortBy] = useState<'createdAt' | 'fullName'>('createdAt');
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('desc');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [deleteModalOpen, setDeleteModalOpen] = useState(false);
  const [userToDelete, setUserToDelete] = useState<{ id: string; fullName: string } | null>(null);
  // D4: create/edit via modal (same surface)
  const [formModal, setFormModal] = useState<{ open: boolean; user: User | null }>({ open: false, user: null });
  const [searchParams, setSearchParams] = useSearchParams();

  // UserDetail "Edit" → /users?edit=<id> → open modal here
  const editId = searchParams.get('edit');
  const { data: editUser } = useQuery({
    queryKey: ['user', editId],
    queryFn: () => usersService.getById(editId!),
    enabled: !!editId,
  });
  useEffect(() => {
    if (editUser) {
      setFormModal({ open: true, user: editUser });
      setSearchParams({}, { replace: true });
    }
  }, [editUser, setSearchParams]);
  const queryClient = useQueryClient();

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['users', page, limit, searchTerm, sortBy, sortOrder],
    queryFn: () =>
      usersService.getAll({
        page,
        limit,
        search: searchTerm || undefined,
        sort: sortBy,
        order: sortOrder,
      }),
  });

  useEffect(() => {
    if (error) {
      const errorResponse = error as any;
      if (errorResponse.response?.status === 403) {
        toast.error('Akses ditolak. Anda tidak memiliki izin untuk melihat daftar pengguna.');
      } else if (errorResponse.response?.status === 401) {
        toast.error('Session expired. Silakan login kembali.');
      } else {
        toast.error(errorResponse.response?.data?.message || 'Gagal memuat daftar pengguna');
      }
    }
  }, [error]);

  useEffect(() => {
    const debounce = setTimeout(() => {
      setPage(1);
      refetch();
    }, 500);
    return () => clearTimeout(debounce);
  }, [searchTerm]);

  const users = data?.data || [];
  const pagination = data?.meta || { page: 1, limit: 20, total: 0, totalPages: 1 };

  // Client-side status filter
  const filteredUsers = users.filter((user) => {
    if (statusFilter === 'active') return user.isActive;
    if (statusFilter === 'banned') return !user.isActive;
    return true;
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => usersService.delete(id),
    onSuccess: () => {
      toast.success('Pengguna berhasil dihapus');
      queryClient.invalidateQueries({ queryKey: ['users'] });
      setDeleteModalOpen(false);
      setUserToDelete(null);
    },
    onError: (error: any) => {
      toast.error(error.response?.data?.message || 'Gagal menghapus pengguna');
    },
  });

  const reactivateMutation = useMutation({
    mutationFn: (id: string) => usersService.reactivate(id),
    onSuccess: () => {
      toast.success('Pengguna berhasil diaktifkan kembali');
      queryClient.invalidateQueries({ queryKey: ['users'] });
    },
    onError: (error: any) => {
      toast.error(error.response?.data?.message || 'Gagal reactivasi pengguna');
    },
  });

  const handleSort = (column: string) => {
    setPage(1);
    if (sortBy === column) {
      setSortOrder((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortBy(column as 'createdAt' | 'fullName');
      setSortOrder(column === 'fullName' ? 'asc' : 'desc');
    }
  };

  const activeCount = users.filter((u) => u.isActive).length;
  const inactiveCount = users.filter((u) => !u.isActive).length;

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
      key: 'fullName',
      stickyLeft: true,
      header: 'Nama & Email',
      sortable: true,
      cell: (user) => (
        <Link to={`/users/${user.id}`} className="flex items-center gap-3 hover:opacity-80 transition-opacity">
          <div className="flex h-10 w-10 items-center justify-center rounded-lg border bg-muted text-sm font-medium text-muted-foreground">
            {user.fullName?.charAt(0).toUpperCase() || '?'}
          </div>
          <div>
            <div className="text-[15px] font-medium text-foreground hover:text-primary-600 dark:hover:text-primary-400 transition-colors">
              {user.fullName}
            </div>
            <div className="flex items-center gap-1.5 text-xs text-muted-foreground mt-0.5">
              <Mail className="w-3 h-3" />
              {user.email}
            </div>
          </div>
        </Link>
      ),
    },
    {
      key: 'phone',
      header: 'Telepon',
      cell: (user) =>
        user.phone ? (
          <div className="flex items-center gap-2 text-sm text-foreground">
            <Phone className="w-4 h-4 text-muted-foreground" />
            {user.phone}
          </div>
        ) : (
          <span className="text-muted-foreground italic text-sm">-</span>
        ),
    },
    {
      key: 'roles',
      header: 'Roles',
      cell: (user) =>
        user.roles && user.roles.length > 0 ? (
          <div className="flex flex-wrap gap-1.5">
            {user.roles.map((role: any) => {
              const roleName = role.name || role.role?.name || 'Unknown Role';
              return (
                <span
                  key={role.id}
                  className="inline-flex items-center gap-1 px-2 py-0.5 bg-primary-50 dark:bg-primary-950 text-primary-700 dark:text-primary-300 border border-primary-100 rounded-md text-xs font-medium"
                >
                  <Shield className="w-3 h-3" />
                  {roleName}
                </span>
              );
            })}
          </div>
        ) : (
          <span className="text-muted-foreground italic text-xs">Tidak ada role</span>
        ),
    },
    {
      key: 'createdAt',
      header: 'Tanggal Dibuat',
      sortable: true,
      cell: (user) => (
        <div>
          <div className="text-sm text-foreground">
            {new Date(user.createdAt).toLocaleDateString('id-ID', {
              year: 'numeric',
              month: 'short',
              day: 'numeric',
            })}
          </div>
          <div className="text-xs text-muted-foreground mt-0.5">
            {new Date(user.createdAt).toLocaleTimeString('id-ID', {
              hour: '2-digit',
              minute: '2-digit',
            })}
          </div>
        </div>
      ),
    },
    {
      key: 'isActive',
      header: 'Status',
      cell: (user) => (
        <StatusDot tone={user.isActive ? 'ok' : 'bad'}>
          {user.isActive ? 'Aktif' : 'Dibanned'}
        </StatusDot>
      ),
    },
    {
      key: 'updatedAt',
      header: 'Terakhir Diupdate',
      cell: (user) => (
        <div>
          <div className="text-sm text-foreground">
            {user.updatedAt ? new Date(user.updatedAt).toLocaleDateString('id-ID', { year: 'numeric', month: 'short', day: 'numeric' }) : '-'}
          </div>
          <div className="text-xs text-muted-foreground mt-0.5">
            {user.updatedAt ? new Date(user.updatedAt).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' }).replace(/\./g, ':') : ''}
          </div>
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <BreadcrumbHeader title="Manajemen Pengguna" subtitle="Kelola pengguna dan akses sistem">
      </BreadcrumbHeader>

      {/* Statistics */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <StatCard
          icon={<Users className="h-5 w-5" />}
          label="Total Pengguna"
          value={isLoading ? '-' : pagination.total}
          subtitle="Semua pengguna terdaftar"
        />
        <StatCard
          icon={<CheckCircle className="h-5 w-5" />}
          label="Pengguna Aktif"
          value={isLoading ? '-' : activeCount}
          subtitle="Pengguna yang aktif"
        />
        <StatCard
          icon={<XCircle className="h-5 w-5" />}
          label="Pengguna Non-Aktif"
          value={isLoading ? '-' : inactiveCount}
          subtitle="Pengguna yang dinonaktifkan"
        />
      </div>

      {/* Search & Filter */}
      <FilterToolbar
        searchValue={searchTerm}
        onSearchChange={setSearchTerm}
        searchPlaceholder="Cari nama, email, atau telepon..."
        fields={[
          {
            key: 'status',
            label: 'Status',
            type: 'select',
            options: [
              { value: 'active', label: 'Aktif' },
              { value: 'banned', label: 'Dibanned' },
            ],
          },
        ]}
        values={{ status: statusFilter === 'all' ? '' : statusFilter }}
        onFieldChange={(key, v) => {
          if (key === 'status') {
            setStatusFilter((v || 'all') as StatusFilter);
            setPage(1);
          }
        }}
        onReset={() => {
          setStatusFilter('all');
          setPage(1);
        }}
      />

      {/* Desktop table (>=lg). Mobile uses MobileRecordCards below. */}
      <div className="hidden lg:block">
      <DataTable
        actionsPosition="left"
        actionsWidth={168}
        scrollHeightClass="max-h-[68vh]"
        columns={columns}
        data={filteredUsers}
        keyExtractor={(user) => user.id}
        isLoading={isLoading}
        emptyMessage={filteredUsers.length === 0 && users.length > 0 ? 'Tidak ada pengguna dengan status ini' : 'Tidak ada pengguna ditemukan'}
        emptyIcon={<Users className="w-16 h-16" />}
        sortColumn={sortBy}
        sortDirection={sortOrder}
        onSort={handleSort}
        actions={(user) => (
          <div className="flex items-center justify-end gap-2">
            <Link
              to={`/users/${user.id}`}
              title="Lihat Detail"
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            >
              <Eye className="h-4 w-4" />
            </Link>
            {!user.isActive && (
              <button
                type="button"
                title="Reaktivasi"
                disabled={reactivateMutation.isPending}
                onClick={() => reactivateMutation.mutate(user.id)}
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg border text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
              >
                <RefreshCw className={`h-4 w-4 ${reactivateMutation.isPending ? 'animate-spin' : ''}`} />
              </button>
            )}
            <RequirePermission permission="users.update" fallbackRoles={['SUPERADMIN', 'CHR']}>
              <button
                type="button"
                title="Edit"
                onClick={() => setFormModal({ open: true, user })}
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg border text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
              >
                <Edit className="h-4 w-4" />
              </button>
            </RequirePermission>
            <RequirePermission permission="users.delete" fallbackRoles={['SUPERADMIN']}>
              <button
                type="button"
                title="Hapus"
                onClick={() => {
                  setUserToDelete({ id: user.id, fullName: user.fullName });
                  setDeleteModalOpen(true);
                }}
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg border text-muted-foreground transition-colors hover:bg-red-50 dark:hover:bg-red-950 hover:text-red-600 dark:hover:text-red-400"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            </RequirePermission>
          </div>
        )}
      />
      </div>

      {/* Mobile cards (<lg) — same data and actions as the desktop table. */}
      <MobileRecordCards
        data={filteredUsers}
        keyExtractor={(user) => user.id}
        isLoading={isLoading}
        emptyMessage={filteredUsers.length === 0 && users.length > 0 ? 'Tidak ada pengguna dengan status ini' : 'Tidak ada pengguna ditemukan'}
        emptyIcon={<Users className="w-16 h-16 text-gray-300 dark:text-gray-600" />}
        renderCard={(user) => (
          <MobileRecordCard
            icon={user.fullName?.charAt(0).toUpperCase() || '?'}
            title={user.fullName}
            subtitle={user.email}
            status={
              <StatusDot tone={user.isActive ? 'ok' : 'bad'}>
                {user.isActive ? 'Aktif' : 'Dibanned'}
              </StatusDot>
            }
            meta={[
              { label: 'Telepon', value: user.phone || '-' },
              {
                label: 'Roles',
                value:
                  user.roles && user.roles.length > 0
                    ? user.roles
                        .map((role: any) => role.name || role.role?.name || 'Unknown Role')
                        .join(', ')
                    : 'Tidak ada role',
              },
              { label: 'Dibuat', value: formatDateTimeId(user.createdAt) },
            ]}
            actions={
              <div className="flex items-center justify-end gap-2">
                <Link
                  to={`/users/${user.id}`}
                  title="Lihat Detail"
                  aria-label={`Lihat detail ${user.fullName}`}
                  className="inline-flex h-8 w-8 items-center justify-center rounded-lg border text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                >
                  <Eye className="h-4 w-4" />
                </Link>
                {!user.isActive && (
                  <button
                    type="button"
                    title="Reaktivasi"
                    aria-label={`Reaktivasi ${user.fullName}`}
                    disabled={reactivateMutation.isPending}
                    onClick={() => reactivateMutation.mutate(user.id)}
                    className="inline-flex h-8 w-8 items-center justify-center rounded-lg border text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                  >
                    <RefreshCw className={`h-4 w-4 ${reactivateMutation.isPending ? 'animate-spin' : ''}`} />
                  </button>
                )}
                <RequirePermission permission="users.update" fallbackRoles={['SUPERADMIN', 'CHR']}>
                  <button
                    type="button"
                    title="Edit"
                    aria-label={`Edit ${user.fullName}`}
                    onClick={() => setFormModal({ open: true, user })}
                    className="inline-flex h-8 w-8 items-center justify-center rounded-lg border text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                  >
                    <Edit className="h-4 w-4" />
                  </button>
                </RequirePermission>
                <RequirePermission permission="users.delete" fallbackRoles={['SUPERADMIN']}>
                  <button
                    type="button"
                    title="Hapus"
                    aria-label={`Hapus ${user.fullName}`}
                    onClick={() => {
                      setUserToDelete({ id: user.id, fullName: user.fullName });
                      setDeleteModalOpen(true);
                    }}
                    className="inline-flex h-8 w-8 items-center justify-center rounded-lg border text-muted-foreground transition-colors hover:bg-red-50 dark:hover:bg-red-950 hover:text-red-600 dark:hover:text-red-400"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </RequirePermission>
              </div>
            }
            footer={user.updatedAt ? `Diperbarui ${formatDateTimeId(user.updatedAt)}` : undefined}
          />
        )}
      />

      {/* Pagination */}
      {!isLoading && users.length > 0 && (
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
            Menampilkan <span className="font-medium tabular-nums">{filteredUsers.length}</span> dari{' '}
            <span className="font-medium tabular-nums">{pagination.total}</span> pengguna
            <span className="ml-2 text-gray-500 dark:text-gray-400">
              (Halaman {pagination.page} dari {pagination.totalPages})
            </span>
          </div>
          <div className="flex items-center justify-between gap-1 sm:justify-end">
            <Button variant="outline" size="sm" onClick={() => setPage(page - 1)} disabled={page === 1}>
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
            <Button variant="outline" size="sm" onClick={() => setPage(page + 1)} disabled={page >= pagination.totalPages}>
              Selanjutnya
            </Button>
          </div>
        </div>
      )}

      {/* Delete Confirmation Dialog */}
      <Dialog
        open={deleteModalOpen}
        onOpenChange={(open) => {
          if (!open) {
            setDeleteModalOpen(false);
            setUserToDelete(null);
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
                  Apakah Anda yakin ingin menghapus pengguna <strong>{userToDelete?.fullName}</strong>?
                </p>
                <p className="text-xs text-gray-500 dark:text-gray-400">
                  Tindakan ini akan melakukan soft delete. Data pengguna tidak akan muncul di daftar, tetapi masih tersimpan di database.
                </p>
              </div>
            </div>
            <div className="flex gap-3 pt-2">
              <Button
                variant="outline"
                className="flex-1"
                onClick={() => {
                  setDeleteModalOpen(false);
                  setUserToDelete(null);
                }}
                disabled={deleteMutation.isPending}
              >
                Batal
              </Button>
              <Button
                variant="destructive"
                className="flex-1"
                onClick={() => userToDelete && deleteMutation.mutate(userToDelete.id)}
                disabled={deleteMutation.isPending}
              >
                {deleteMutation.isPending ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" /> Menghapus...
                  </>
                ) : (
                  'Hapus'
                )}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* D4: Create/Edit User Modal */}
      <UserFormModal
        open={formModal.open}
        user={formModal.user}
        onClose={() => setFormModal({ open: false, user: null })}
      />
    </div>
  );
}
