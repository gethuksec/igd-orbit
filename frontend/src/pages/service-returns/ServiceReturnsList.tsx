import { useState, useEffect } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Plus, Eye, Package } from 'lucide-react';
import { serviceReturnsService } from '../../services/service-returns.service';
import { useBranchFilter } from '@/components/branch/BranchFilter';
import { BreadcrumbHeader, DataTable, FilterToolbar, StatusDot, RowsPerPageSelect, MobileRecordCard, MobileRecordCards } from '@/components/shared';
import type { Column } from '@/components/shared';
import { usePermissions } from '@/hooks/usePermissions';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';

const STATUS_LABELS: Record<string, string> = {
  pending: 'Pending',
  approved: 'Disetujui',
  rejected: 'Ditolak',
  resolved: 'Selesai',
};

const RETURN_TYPE_LABELS: Record<string, string> = {
  're-service': 'Service Ulang',
  complaint: 'Komplain',
  warranty: 'Garansi',
  combination: 'Kombinasi',
};

export default function ServiceReturnsList() {
  const navigate = useNavigate();
  const { hasPermission } = usePermissions();
  const [searchTerm, setSearchTerm] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [selectedStatus, setSelectedStatus] = useState<string>('ALL');
  const [selectedReturnType, setSelectedReturnType] = useState<string>('ALL');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState<10 | 20 | 50 | 100>(20);
  const { branchId, setBranchId } = useBranchFilter();
  const canCreate = hasPermission('service.return.create');

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchTerm);
      setPage(1);
    }, 400);
    return () => clearTimeout(timer);
  }, [searchTerm]);

  const { data, isLoading, error } = useQuery({
    queryKey: [
      'service-returns',
      page,
      limit,
      debouncedSearch,
      selectedStatus,
      selectedReturnType,
      startDate,
      endDate,
      branchId,
    ],
    queryFn: () =>
      serviceReturnsService.getAll({
        page,
        limit,
        search: debouncedSearch.trim() || undefined,
        status: selectedStatus !== 'ALL' ? selectedStatus : undefined,
        returnType: selectedReturnType !== 'ALL' ? selectedReturnType : undefined,
        startDate: startDate || undefined,
        endDate: endDate || undefined,
        branchId: branchId || undefined,
      }),
  });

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
    switch (status?.toLowerCase()) {
      case 'approved':
      case 'resolved':
        return 'ok';
      case 'rejected':
        return 'bad';
      case 'pending':
        return 'warn';
      default:
        return 'off';
    }
  };

  const getStatusBadge = (status: string) => (
    <StatusDot tone={getStatusTone(status)}>
      {STATUS_LABELS[status?.toLowerCase()] || status}
    </StatusDot>
  );

  const columns: Column<any>[] = [
    {
      key: 'returnNumber',
      stickyLeft: true,
      header: 'No. Retur',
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
      header: 'Perangkat',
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
        <span className="text-sm font-medium text-foreground">
          {RETURN_TYPE_LABELS[ret.returnType] || ret.returnType}
        </span>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      cell: (ret) => getStatusBadge(ret.status),
    },
    {
      key: 'returnedAt',
      header: 'Tanggal Retur',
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
        {canCreate && (
          <Button onClick={() => navigate('/service-returns/new')} className="flex items-center gap-2">
            <Plus className="w-4 h-4" />
            <span>Tambah Retur</span>
          </Button>
        )}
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
        branchFilter={{ value: branchId, onChange: setBranchId, allowAll: true }}
        fields={[
          {
            key: 'status',
            label: 'Status',
            type: 'select',
            options: [
              { value: 'pending', label: 'Pending' },
              { value: 'approved', label: 'Disetujui' },
              { value: 'rejected', label: 'Ditolak' },
              { value: 'resolved', label: 'Selesai' },
            ],
          },
          {
            key: 'returnType',
            label: 'Tipe Retur',
            type: 'select',
            options: [
              { value: 're-service', label: 'Service Ulang' },
              { value: 'complaint', label: 'Komplain' },
              { value: 'warranty', label: 'Garansi' },
              { value: 'combination', label: 'Kombinasi' },
            ],
          },
          { key: 'date', label: 'Tanggal Retur', type: 'date-range' },
        ]}
        values={{
          status: selectedStatus === 'ALL' ? '' : selectedStatus,
          returnType: selectedReturnType === 'ALL' ? '' : selectedReturnType,
          dateFrom: startDate,
          dateTo: endDate,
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
          if (key === 'dateFrom') {
            setStartDate(v);
            setPage(1);
          }
          if (key === 'dateTo') {
            setEndDate(v);
            setPage(1);
          }
        }}
        onReset={() => {
          setSelectedStatus('ALL');
          setSelectedReturnType('ALL');
          setStartDate('');
          setEndDate('');
          setPage(1);
        }}
      />

      <div className="hidden lg:block">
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
      </div>

      <MobileRecordCards
        data={returns}
        keyExtractor={(ret: any) => ret.id}
        isLoading={isLoading}
        emptyMessage="Tidak ada data retur service"
        emptyIcon={<Package className="w-16 h-16 text-gray-300 dark:text-gray-600" />}
        renderCard={(ret: any) => {
          const so = ret.serviceOrder;
          const soAny = so as any;
          const customerName = so?.customerName || soAny?.customer?.name || soAny?.customer?.fullName || '-';
          return (
            <MobileRecordCard
              icon={<Package className="h-5 w-5" />}
              title={
                <Link
                  to={`/service-returns/${ret.id}`}
                  className="text-primary-600 hover:underline dark:text-primary-400"
                >
                  {ret.returnNumber}
                </Link>
              }
              subtitle={customerName}
              status={getStatusBadge(ret.status)}
              meta={[
                {
                  label: 'Service Order',
                  value: so ? (
                    <Link
                      to={`/service-orders/${so.id}`}
                      className="text-primary-600 hover:underline dark:text-primary-400"
                    >
                      {so.serviceNumber}
                    </Link>
                  ) : (
                    '-'
                  ),
                },
                {
                  label: 'Perangkat',
                  value: `${ret.serviceOrder?.deviceType || '-'}${ret.serviceOrder?.deviceUnit ? ` ${ret.serviceOrder.deviceUnit}` : ''}`,
                },
                {
                  label: 'Tipe',
                  value: RETURN_TYPE_LABELS[ret.returnType] || ret.returnType,
                },
                {
                  label: 'Tanggal Retur',
                  value: new Date(ret.returnedAt).toLocaleDateString('id-ID', {
                    year: 'numeric',
                    month: 'short',
                    day: 'numeric',
                  }),
                },
              ]}
              actions={
                <Link
                  to={`/service-returns/${ret.id}`}
                  title="Lihat Detail"
                  className="inline-flex h-8 w-8 items-center justify-center rounded-lg border text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                >
                  <Eye className="h-4 w-4" />
                </Link>
              }
            />
          );
        }}
      />

      {/* Pagination */}
      {!isLoading && returns.length > 0 && (
        <Card className="px-4 py-4 sm:px-6">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <RowsPerPageSelect
              value={limit}
              options={[10, 20, 50, 100]}
              onChange={(v) => {
                setLimit(v as 10 | 20 | 50 | 100);
                setPage(1);
              }}
            />
            <div className="text-center text-sm text-muted-foreground sm:text-left">
              Menampilkan {returns.length} dari{' '}
              <span className="font-medium tabular-nums">{pagination.total}</span> data
              <span className="ml-2">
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
                    <span key={`e${i}`} className="px-1 text-muted-foreground">
                      …
                    </span>
                  ) : (
                    <Button
                      key={n}
                      variant={n === pagination.page ? 'default' : 'outline'}
                      size="sm"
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
        </Card>
      )}
    </div>
  );
}
