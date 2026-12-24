import { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Plus, Eye, Package } from 'lucide-react';
import { serviceReturnsService } from '../../services/service-returns.service';
import { useBranchFilter } from '@/components/branch/BranchFilter';
import { BreadcrumbHeader, DataTable, FilterToolbar, StatusDot, RowsPerPageSelect } from '@/components/shared';
import type { Column } from '@/components/shared';
import { Button } from '@/components/ui/button';

export default function ServiceReturnsList() {
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedStatus, setSelectedStatus] = useState<string>('ALL');
  const [selectedReturnType, setSelectedReturnType] = useState<string>('ALL');
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState<10 | 20 | 50 | 100>(20);
  const { branchId, setBranchId } = useBranchFilter({ scope: 'sales' });

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['service-returns', page, limit, searchTerm, selectedStatus, selectedReturnType, branchId],
    queryFn: () =>
      serviceReturnsService.getAll({
        page,
        limit,
        search: searchTerm || undefined,
        status: selectedStatus !== 'ALL' ? selectedStatus : undefined,
        returnType: selectedReturnType !== 'ALL' ? selectedReturnType : undefined,
        branchId: branchId || undefined,
      }),
  });

  useEffect(() => {
    const debounce = setTimeout(() => {
      setPage(1);
      refetch();
    }, 500);
    return () => clearTimeout(debounce);
  }, [searchTerm, selectedStatus, selectedReturnType, refetch]);

  const returns = data?.data || [];
  const pagination = data?.meta || { page: 1, limit: 20, total: 0, totalPages: 1 };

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

  const getStatusTone = (status: string): 'ok' | 'warn' | 'off' | 'bad' => {
    const s = status?.toLowerCase();
    if (s === 'approved' || s === 'resolved') return 'ok';
    if (s === 'rejected') return 'bad';
    if (s === 'pending' || s === 'investigating') return 'warn';
    return 'off';
  };

  const getStatusBadge = (status: string) => {
    return <StatusDot tone={getStatusTone(status)}>{status}</StatusDot>;
  };

  const getReturnTypeLabel = (type: string) => {
    const map: Record<string, string> = {
      're-service': 'Re-Service',
      complaint: 'Complaint',
      warranty: 'Warranty',
      combination: 'Combination',
    };
    return map[type] || type;
  };

  const columns: Column<any>[] = [
    {
      key: 'returnNumber',
      stickyLeft: true,
      header: 'Return Number',
      cell: (ret) => (
        <Link
          to={`/service-returns/${ret.id}`}
          className="text-sm font-medium text-primary-600 dark:text-primary-400 hover:text-primary-700 dark:hover:text-primary-300 transition-colors"
        >
          {ret.returnNumber}
        </Link>
      ),
    },
    {
      key: 'serviceOrder',
      header: 'Service Order',
      cell: (ret) =>
        ret.serviceOrder ? (
          <Link
            to={`/service-orders/${ret.serviceOrder.id}`}
            className="text-sm text-primary-600 dark:text-primary-400 hover:text-primary-700 dark:hover:text-primary-300 font-medium transition-colors"
          >
            {ret.serviceOrder.serviceNumber}
          </Link>
        ) : (
          <span className="text-sm text-muted-foreground">-</span>
        ),
    },
    {
      key: 'customer',
      header: 'Customer',
      cell: (ret) => {
        const so = ret.serviceOrder;
        if (!so) return <span className="text-sm text-foreground">-</span>;
        const soAny = so as any;
        const customerId = soAny.customer?.id || soAny.customerId || null;
        const customerName = so.customerName || soAny.customer?.name || soAny.customer?.fullName || '-';
        return customerId ? (
          <Link
            to={`/customers/${customerId}`}
            className="text-sm text-primary-600 dark:text-primary-400 hover:text-primary-700 dark:hover:text-primary-300 font-medium transition-colors hover:underline"
          >
            {customerName}
          </Link>
        ) : (
          <span className="text-sm text-foreground">{customerName}</span>
        );
      },
    },
    {
      key: 'device',
      header: 'Device',
      cell: (ret) => (
        <div className="text-sm text-foreground">
          {ret.serviceOrder?.deviceType || '-'}
          {ret.serviceOrder?.deviceUnit && <> {ret.serviceOrder.deviceUnit}</>}
        </div>
      ),
    },
    {
      key: 'returnType',
      header: 'Tipe',
      cell: (ret) => (
        <span className="text-sm font-medium text-foreground">{getReturnTypeLabel(ret.returnType)}</span>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      cell: (ret) => getStatusBadge(ret.status),
    },
    {
      key: 'returnedAt',
      header: 'Returned Date',
      cell: (ret) => (
        <div className="text-sm text-foreground">
          {new Date(ret.returnedAt).toLocaleDateString('id-ID', {
            year: 'numeric',
            month: 'short',
            day: 'numeric',
          })}
        </div>
      ),
    },
  ];

  return (
    <div className="w-full space-y-3">
      <BreadcrumbHeader
        title="Retur & Komplain Service"
        subtitle="Kelola retur dan komplain service"
      >
        <Link to="/service-returns/new">
          <Button className="flex items-center gap-2 bg-white dark:bg-gray-900 text-primary-600 dark:text-primary-400 border border-gray-200 dark:border-gray-700 hover:bg-primary-50 dark:hover:bg-primary-950">
            <Plus className="w-5 h-5" />
            <span>Tambah Retur</span>
          </Button>
        </Link>
      </BreadcrumbHeader>

      {error && (
        <div className="bg-red-50 dark:bg-red-950 border-l-4 border-red-500 rounded-lg p-4 shadow-sm">
          <p className="text-red-800 dark:text-red-200 font-medium">Gagal memuat data. Silakan coba lagi.</p>
        </div>
      )}

      <FilterToolbar
        searchValue={searchTerm}
        onSearchChange={setSearchTerm}
        searchPlaceholder="Cari return number, service order, atau nama customer..."
        branchScope="sales"
        branchFilter={{ value: branchId, onChange: setBranchId, allowAll: true }}
        fields={[
          {
            key: 'status',
            label: 'Status',
            type: 'select',
            options: [
              { value: 'pending', label: 'Pending' },
              { value: 'investigating', label: 'Investigating' },
              { value: 'approved', label: 'Approved' },
              { value: 'rejected', label: 'Rejected' },
              { value: 'resolved', label: 'Resolved' },
            ],
          },
          {
            key: 'returnType',
            label: 'Tipe Retur',
            type: 'select',
            options: [
              { value: 're-service', label: 'Re-Service' },
              { value: 'complaint', label: 'Complaint' },
              { value: 'warranty', label: 'Warranty' },
              { value: 'combination', label: 'Combination' },
            ],
          },
        ]}
        values={{
          status: selectedStatus === 'ALL' ? '' : selectedStatus,
          returnType: selectedReturnType === 'ALL' ? '' : selectedReturnType,
        }}
        onFieldChange={(key, v) => {
          if (key === 'status') {
            setSelectedStatus((v || 'ALL') as any);
            setPage(1);
          }
          if (key === 'returnType') {
            setSelectedReturnType((v || 'ALL') as any);
            setPage(1);
          }
        }}
        onReset={() => {
          setSelectedStatus('ALL');
          setSelectedReturnType('ALL');
          setPage(1);
        }}
      />

      <DataTable
        actionsPosition="left"
        scrollHeightClass="max-h-[68vh]"
        columns={columns}
        data={returns}
        keyExtractor={(ret: any) => ret.id}
        isLoading={isLoading}
        emptyMessage="Tidak ada data retur service"
        emptyIcon={<Package className="w-16 h-16" />}
        actions={(ret: any) => (
          <div className="flex items-center justify-end gap-2">
            <Link
              to={`/service-returns/${ret.id}`}
              title="Lihat Detail"
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            >
              <Eye className="h-4 w-4" />
            </Link>
          </div>
        )}
      />

      {/* Pagination */}
      {!isLoading && returns.length > 0 && (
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
            Menampilkan {returns.length} dari{' '}
            <span className="font-medium tabular-nums">{pagination.total}</span> data
            <span className="ml-2 text-gray-500 dark:text-gray-400">
              (Halaman {pagination.page} dari {pagination.totalPages})
            </span>
          </div>
          <div className="flex items-center justify-between gap-1 sm:justify-end">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setPage((p) => Math.max(1, p - 1))}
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
              onClick={() => setPage((p) => Math.min(pagination.totalPages, p + 1))}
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
