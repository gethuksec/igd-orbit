import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Shield, SlidersHorizontal } from 'lucide-react';
import { rolesService } from '../../services/roles.service';
import { toast } from 'sonner';
import { BreadcrumbHeader, FilterToolbar, DataTable, MobileRecordCard, MobileRecordCards } from '@/components/shared';
import type { Column } from '@/components/shared';
import { Button } from '@/components/ui/button';
import { formatDateTimeId } from '@/lib/utils';
import { FormSelect } from '@/components/ui/form-select';

/**
 * IGDERP-329 — Mandatory Rules role list (locked mock 2026-12-01).
 * DataTable master-table pattern: Aksi frozen left (icon only),
 * template name cell (icon + name + mono code), template pagination.
 */
export default function MandatoryRulesList() {
  const [searchTerm, setSearchTerm] = useState('');
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState<10 | 20 | 50 | 100>(10);
  const navigate = useNavigate();

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['roles', page, limit, searchTerm],
    queryFn: () =>
      rolesService.getAll({
        page,
        limit,
        search: searchTerm || undefined,
      }),
  });

  useEffect(() => {
    if (error && (error as any).response?.status === 403) {
      toast.error('Akses ditolak. Anda tidak memiliki izin untuk melihat Mandatory Rules.');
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
  const pagination = data?.meta || { page: 1, limit: 10, total: 0, totalPages: 1 };

  const columns: Column<any>[] = [
    {
      key: 'name',
      stickyLeft: true,
      header: 'Nama',
      cell: (role) => (
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-lg border bg-muted text-muted-foreground">
            <Shield className="h-5 w-5" />
          </div>
          <div>
            <div className="text-[15px] font-medium text-foreground">{role.name}</div>
            <div className="text-xs text-muted-foreground mt-0.5 font-mono">{role.code}</div>
          </div>
        </div>
      ),
    },
    {
      key: 'updatedAt',
      header: 'Terakhir Diupdate',
      cell: (r: any) => (
        <div className="text-sm tabular-nums text-muted-foreground">
          {formatDateTimeId(r.updatedAt)}
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <BreadcrumbHeader
        title="Mandatory Rules"
        subtitle={`${pagination.total} peran · aturan per peran per menu`}
      />

      <FilterToolbar
        searchValue={searchTerm}
        onSearchChange={setSearchTerm}
        searchPlaceholder="Cari nama peran..."
        fields={[]}
        values={{}}
        onFieldChange={() => {}}
        onReset={() => {}}
      />

      {/* Desktop table (>=lg). Mobile uses MobileRecordCards below. */}
      <div className="hidden lg:block">
      <DataTable
        actionsPosition="left"
        columns={columns}
        data={roles}
        keyExtractor={(role) => role.id}
        isLoading={isLoading}
        emptyMessage="Tidak ada role ditemukan"
        emptyIcon={<Shield className="w-16 h-16" />}
        actions={(role) => (
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              title="Atur mandatory rules"
              onClick={() => navigate(`/mandatory-rules/${role.id}`)}
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            >
              <SlidersHorizontal className="h-4 w-4" />
            </button>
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
            actions={
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  title="Atur mandatory rules"
                  aria-label={`Atur mandatory rules ${role.name}`}
                  onClick={() => navigate(`/mandatory-rules/${role.id}`)}
                  className="inline-flex h-8 w-8 items-center justify-center rounded-lg border text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                >
                  <SlidersHorizontal className="h-4 w-4" />
                </button>
              </div>
            }
            footer={formatDateTimeId(role.updatedAt)}
          />
        )}
      />

      {!isLoading && roles.length > 0 && (
        <div className="bg-white dark:bg-gray-900 px-4 sm:px-6 py-4 rounded-xl border border-gray-200 dark:border-gray-700 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="text-center text-sm text-muted-foreground sm:text-left">
            Menampilkan <span className="font-medium tabular-nums text-foreground">{roles.length}</span> dari{' '}
            <span className="font-medium tabular-nums text-foreground">{pagination.total}</span> peran
            <span className="ml-2 text-muted-foreground/70">
              (Halaman {pagination.page} dari {pagination.totalPages})
            </span>
          </div>
          <div className="flex items-center justify-between gap-2 sm:justify-end">
            <FormSelect selectSize="sm" wrapperClassName="w-20"
              value={limit}
              onChange={(e) => {
                setLimit(parseInt(e.target.value) as 10 | 20 | 50 | 100);
                setPage(1);
              }}
              title="Per Halaman"
            >
              <option value={10}>10</option>
              <option value={20}>20</option>
              <option value={50}>50</option>
              <option value={100}>100</option>
            </FormSelect>
            <Button variant="outline" size="sm" onClick={() => setPage(page - 1)} disabled={page === 1}>
              Sebelumnya
            </Button>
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
    </div>
  );
}
