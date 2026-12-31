import { useState, useEffect } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Plus, Eye, Edit, Trash2, Shield, CheckCircle, XCircle, Loader2, Network, KeyRound, Users } from 'lucide-react';
import { rolesService, type Role } from '../../services/roles.service';
import { toast } from 'sonner';
import { BreadcrumbHeader, StatCard, FilterToolbar, DataTable, StatusDot, RowsPerPageSelect, MobileRecordCard, MobileRecordCards } from '@/components/shared';
import type { Column } from '@/components/shared';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '../../components/ui/dialog';
import RequirePermission from '../../components/guards/RequirePermission';
import { usePermissions } from '../../hooks/usePermissions';
import { RoleHierarchyTree } from './components/RoleHierarchyTree';
import { RoleFormModal } from './components/RoleFormModal';
import { formatDateTimeId } from '@/lib/utils';

export default function RoleList() {
  const [searchTerm, setSearchTerm] = useState('');
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState<10 | 20 | 50 | 100>(20);
  const [deleteModalOpen, setDeleteModalOpen] = useState(false);
  const [roleToDelete, setRoleToDelete] = useState<{ id: string; name: string } | null>(null);
  const [hierarchyModalOpen, setHierarchyModalOpen] = useState(false);
  // D4: create/edit via modal (same surface)
  const [formModal, setFormModal] = useState<{ open: boolean; role: Role | null }>({ open: false, role: null });
  const [searchParams, setSearchParams] = useSearchParams();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const { userRoles } = usePermissions();
  const isSuperAdmin = userRoles.includes('SUPERADMIN');

  // RoleDetail "Edit" → /roles?edit=<id> → open modal here
  const editId = searchParams.get('edit');
  const { data: editRole } = useQuery({
    queryKey: ['role', editId],
    queryFn: () => rolesService.getById(editId!),
    enabled: !!editId,
  });
  useEffect(() => {
    if (editRole) {
      setFormModal({ open: true, role: editRole });
      setSearchParams({}, { replace: true });
    }
  }, [editRole, setSearchParams]);

  // Query for paginated roles
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['roles', page, limit, searchTerm],
    queryFn: () =>
      rolesService.getAll({
        page,
        limit,
        search: searchTerm || undefined,
      }),
  });

  // Query for active roles statistics (fetch all active roles to get accurate count)
  const { data: activeRolesData } = useQuery({
    queryKey: ['roles-active-stats'],
    queryFn: () =>
      rolesService.getAll({
        page: 1,
        limit: 1000,
        isActive: true,
      }),
    enabled: !searchTerm,
  });

  useEffect(() => {
    if (error && (error as any).response?.status === 403) {
      toast.error('Akses ditolak. Anda tidak memiliki izin untuk melihat daftar role.');
    }
  }, [error]);

  useEffect(() => {
    const debounce = setTimeout(() => {
      setPage(1);
      refetch();
    }, 500);
    return () => clearTimeout(debounce);
  }, [searchTerm]);

  const roles = data?.data || [];
  const pagination = data?.meta || { page: 1, limit: 20, total: 0, totalPages: 1 };

  // Calculate active roles count: use stats data if available, otherwise fallback to current page data
  const activeRolesCount = searchTerm
    ? roles.filter((r) => r.isActive).length
    : (activeRolesData?.meta?.total ?? roles.filter((r) => r.isActive).length);

  const deleteMutation = useMutation({
    mutationFn: (id: string) => rolesService.delete(id),
    onSuccess: () => {
      toast.success('Role berhasil dihapus');
      queryClient.invalidateQueries({ queryKey: ['roles'] });
      setDeleteModalOpen(false);
      setRoleToDelete(null);
    },
    onError: (error: any) => {
      toast.error(error.response?.data?.message || 'Gagal menghapus role');
    },
  });

  const systemRoleCount = roles.filter((r) => r.isSystemRole).length;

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
      cell: (role) => (
        <Link to={`/roles/${role.id}`} className="flex items-center gap-3 hover:opacity-80 transition-opacity">
          <div className="flex h-10 w-10 items-center justify-center rounded-lg border bg-muted text-muted-foreground">
            <Shield className="h-5 w-5" />
          </div>
          <div>
            <div className="text-[15px] font-medium text-foreground hover:text-primary-600 dark:hover:text-primary-400 transition-colors">
              {role.name}
            </div>
            <div className="text-xs text-muted-foreground mt-0.5 font-mono">{role.code}</div>
            {role.isSystemRole && (
              <div className="text-xs text-primary-600 dark:text-primary-400 mt-0.5 font-medium">System Role</div>
            )}
          </div>
        </Link>
      ),
    },
    {
      key: 'description',
      header: 'Deskripsi',
      cell: (role) => (
        <div className="text-sm text-muted-foreground">
          {role.description || <span className="italic">-</span>}
        </div>
      ),
    },
    {
      key: 'permissions',
      header: 'Permissions',
      cell: (role) => {
        const count = role.defaultPermissions?.length ?? 0;
        return count > 0 ? (
          <span className="inline-flex items-center gap-1.5 text-sm font-medium text-foreground">
            <KeyRound className="w-4 h-4 text-muted-foreground" />
            {count} permissions
          </span>
        ) : (
          <span className="text-muted-foreground italic text-sm">0 permissions</span>
        );
      },
    },
    {
      key: 'userCount',
      header: 'User',
      cell: (role) => (
        <span className="inline-flex items-center gap-1.5 text-sm text-muted-foreground">
          <Users className="w-4 h-4" />
          {role.userCount ?? 0}
        </span>
      ),
    },
    {
      key: 'isActive',
      header: 'Status',
      cell: (role) => (
        <StatusDot tone={role.isActive ? 'ok' : 'off'}>
          {role.isActive ? 'Aktif' : 'Non-Aktif'}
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

  return (
    <div className="space-y-6">
      <BreadcrumbHeader title="Manajemen Role" subtitle="Kelola role dan permissions">
        <Button
          variant="secondary"
          size="sm"
          className="font-semibold"
          onClick={() => setHierarchyModalOpen(true)}
        >
          <Network className="w-4 h-4" />
          Lihat Hierarki
        </Button>
        <RequirePermission permission="roles.create" fallbackRoles={['SUPERADMIN']}>
          <Button size="sm" className="bg-white dark:bg-gray-900 text-primary-600 dark:text-primary-400 hover:bg-primary-50 dark:hover:bg-primary-950 font-semibold" onClick={() => setFormModal({ open: true, role: null })}>
            <Plus className="w-4 h-4" />
            Tambah Role
          </Button>
        </RequirePermission>
      </BreadcrumbHeader>

      {/* Statistics */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <StatCard
          icon={<Shield className="h-5 w-5" />}
          label="Total Role"
          value={isLoading ? '-' : pagination.total}
          subtitle="Semua role terdaftar"
        />
        <StatCard
          icon={<CheckCircle className="h-5 w-5" />}
          label="Role Aktif"
          value={isLoading ? '-' : activeRolesCount}
          subtitle="Role yang aktif saat ini"
        />
        <StatCard
          icon={<XCircle className="h-5 w-5" />}
          label="System Role"
          value={isLoading ? '-' : systemRoleCount}
          subtitle="Role sistem"
        />
      </div>

      {/* Search & Filter */}
      <FilterToolbar
        searchValue={searchTerm}
        onSearchChange={setSearchTerm}
        searchPlaceholder="Cari nama atau kode role..."
        fields={[]}
        values={{}}
        onFieldChange={() => {}}
        onReset={() => {}}
      />

      {/* Desktop table (>=lg). Mobile uses MobileRecordCards below. */}
      <div className="hidden lg:block">
      <DataTable
        actionsPosition="left"
        scrollHeightClass="max-h-[68vh]"
        columns={columns}
        data={roles}
        keyExtractor={(role) => role.id}
        isLoading={isLoading}
        emptyMessage="Tidak ada role ditemukan"
        emptyIcon={<Shield className="w-16 h-16" />}
        actions={(role) => (
          <div className="flex items-center justify-end gap-2">
            <Link
              to={`/roles/${role.id}`}
              title="Lihat Detail"
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            >
              <Eye className="h-4 w-4" />
            </Link>
            <RequirePermission permission="roles.update" fallbackRoles={['SUPERADMIN']}>
              <button
                type="button"
                title="Edit"
                onClick={() => setFormModal({ open: true, role })}
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg border text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
              >
                <Edit className="h-4 w-4" />
              </button>
            </RequirePermission>
            <RequirePermission permission="roles.delete" fallbackRoles={['SUPERADMIN']}>
              {(!role.isSystemRole || isSuperAdmin) && (
                <button
                  type="button"
                  title="Hapus"
                  onClick={() => {
                    setRoleToDelete({ id: role.id, name: role.name });
                    setDeleteModalOpen(true);
                  }}
                  className="inline-flex h-8 w-8 items-center justify-center rounded-lg border text-muted-foreground transition-colors hover:bg-red-50 dark:hover:bg-red-950 hover:text-red-600 dark:hover:text-red-400"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              )}
            </RequirePermission>
          </div>
        )}
      />
      </div>

      {/* Mobile cards (<lg) — same data and actions as the desktop table. */}
      <MobileRecordCards
        data={roles}
        keyExtractor={(role) => role.id}
        isLoading={isLoading}
        emptyMessage="Tidak ada role ditemukan"
        emptyIcon={<Shield className="w-16 h-16 text-gray-300 dark:text-gray-600" />}
        renderCard={(role) => (
          <MobileRecordCard
            icon={<Shield className="h-5 w-5" />}
            title={role.name}
            subtitle={role.code}
            status={
              <StatusDot tone={role.isActive ? 'ok' : 'off'}>
                {role.isActive ? 'Aktif' : 'Non-Aktif'}
              </StatusDot>
            }
            meta={[
              { label: 'Deskripsi', value: role.description || '-' },
              {
                label: 'Permissions',
                value: `${role.defaultPermissions?.length ?? 0} permissions`,
              },
              { label: 'User', value: role.userCount ?? 0 },
              ...(role.isSystemRole ? [{ label: 'Tipe', value: 'System Role' }] : []),
            ]}
            actions={
              <div className="flex items-center justify-end gap-2">
                <Link
                  to={`/roles/${role.id}`}
                  title="Lihat Detail"
                  aria-label={`Lihat detail ${role.name}`}
                  className="inline-flex h-8 w-8 items-center justify-center rounded-lg border text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                >
                  <Eye className="h-4 w-4" />
                </Link>
                <RequirePermission permission="roles.update" fallbackRoles={['SUPERADMIN']}>
                  <button
                    type="button"
                    title="Edit"
                    aria-label={`Edit ${role.name}`}
                    onClick={() => setFormModal({ open: true, role })}
                    className="inline-flex h-8 w-8 items-center justify-center rounded-lg border text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                  >
                    <Edit className="h-4 w-4" />
                  </button>
                </RequirePermission>
                <RequirePermission permission="roles.delete" fallbackRoles={['SUPERADMIN']}>
                  {(!role.isSystemRole || isSuperAdmin) && (
                    <button
                      type="button"
                      title="Hapus"
                      aria-label={`Hapus ${role.name}`}
                      onClick={() => {
                        setRoleToDelete({ id: role.id, name: role.name });
                        setDeleteModalOpen(true);
                      }}
                      className="inline-flex h-8 w-8 items-center justify-center rounded-lg border text-muted-foreground transition-colors hover:bg-red-50 dark:hover:bg-red-950 hover:text-red-600 dark:hover:text-red-400"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  )}
                </RequirePermission>
              </div>
            }
            footer={`Diperbarui ${formatDateTimeId(role.updatedAt)}`}
          />
        )}
      />

      {/* Pagination */}
      {!isLoading && roles.length > 0 && (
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
            Menampilkan {roles.length} dari{' '}
            <span className="font-medium tabular-nums">{pagination.total}</span> role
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

      {/* Delete Confirmation Dialog */}
      <Dialog
        open={deleteModalOpen}
        onOpenChange={(open) => {
          if (!open) {
            setDeleteModalOpen(false);
            setRoleToDelete(null);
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
                  Apakah Anda yakin ingin menghapus role <strong>{roleToDelete?.name}</strong>?
                </p>
                <p className="text-xs text-gray-500 dark:text-gray-400">
                  Tindakan ini akan melakukan soft delete. Data role tidak akan muncul di daftar, tetapi masih tersimpan di database.
                </p>
              </div>
            </div>
            <div className="flex gap-3 pt-2">
              <Button
                variant="outline"
                className="flex-1"
                onClick={() => {
                  setDeleteModalOpen(false);
                  setRoleToDelete(null);
                }}
                disabled={deleteMutation.isPending}
              >
                Batal
              </Button>
              <Button
                variant="destructive"
                className="flex-1"
                onClick={() => roleToDelete && deleteMutation.mutate(roleToDelete.id)}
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

      {/* Role Hierarchy Modal */}
      <Dialog open={hierarchyModalOpen} onOpenChange={setHierarchyModalOpen}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Network className="w-5 h-5 text-primary-600 dark:text-primary-400" />
              Role Hierarchy
            </DialogTitle>
            <DialogDescription>
              Struktur hierarki role — klik role untuk melihat detailnya
            </DialogDescription>
          </DialogHeader>
          <div className="max-h-[65vh] overflow-y-auto pr-2">
            <RoleHierarchyTree
              onRoleSelect={(roleId) => {
                setHierarchyModalOpen(false);
                navigate(`/roles/${roleId}`);
              }}
            />
          </div>
        </DialogContent>
      </Dialog>

      {/* D4: Create/Edit Role Modal */}
      <RoleFormModal
        open={formModal.open}
        role={formModal.role}
        onClose={() => setFormModal({ open: false, role: null })}
      />
    </div>
  );
}
