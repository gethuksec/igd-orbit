import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { FileText, Eye, Plus, CheckCircle, XCircle, Clock, Package, AlertCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { purchasingService, type PurchaseOrder } from '@/services/purchasing.service';
import { formatCurrency, formatDate } from '@/utils/format';
import { useBranchFilter } from '@/components/branch/BranchFilter';
import {
  BreadcrumbHeader,
  FilterToolbar,
  StatCard,
  StatusDot,
  DataTable,
  RowsPerPageSelect,
  MobileRecordCard,
  MobileRecordCards,
} from '@/components/shared';
import type { Column } from '@/components/shared';

export default function PurchaseOrderList() {
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState<10 | 20 | 50 | 100>(20);
  const { branchId, setBranchId } = useBranchFilter({ scope: 'sales' });

  const { data, isLoading, error } = useQuery({
    queryKey: ['purchase-orders', page, limit, searchTerm, statusFilter, branchId],
    queryFn: async () => {
      return purchasingService.getPurchaseOrders({
        page,
        limit,
        search: searchTerm || undefined,
        status: statusFilter !== 'all' ? statusFilter : undefined,
        branchId: branchId || undefined,
      });
    },
  });

  // Backend returns { data: [], total, page, limit, totalPages }
  const purchaseOrders = data?.data || [];
  const total = data?.total || 0;

  const filteredOrders = purchaseOrders.filter((order: PurchaseOrder) => {
    if (!searchTerm) return true;
    const search = searchTerm.toLowerCase();
    return (
      order.poNumber.toLowerCase().includes(search) ||
      order.supplier?.name.toLowerCase().includes(search) ||
      order.supplier?.customerCode.toLowerCase().includes(search)
    );
  });

  const STATUS_TONE: Record<string, 'ok' | 'warn' | 'off' | 'bad'> = {
    draft: 'off',
    pending: 'warn',
    approved: 'ok',
    ordered: 'warn',
    partially_received: 'warn',
    received: 'ok',
    cancelled: 'bad',
    rejected: 'bad',
  };

  const STATUS_LABEL: Record<string, string> = {
    draft: 'Draft',
    pending: 'Pending',
    approved: 'Approved',
    ordered: 'Ordered',
    partially_received: 'Partial',
    received: 'Received',
    cancelled: 'Cancelled',
    rejected: 'Rejected',
  };

  const getStatusBadge = (status: string) => {
    const label = STATUS_LABEL[status];
    return label ? <StatusDot tone={STATUS_TONE[status]}>{label}</StatusDot> : null;
  };

  const statusCounts = {
    draft: filteredOrders.filter((o: PurchaseOrder) => o.status === 'draft').length,
    pending: filteredOrders.filter((o: PurchaseOrder) => o.status === 'pending').length,
    approved: filteredOrders.filter((o: PurchaseOrder) => o.status === 'approved').length,
    ordered: filteredOrders.filter((o: PurchaseOrder) => o.status === 'ordered').length,
    received: filteredOrders.filter((o: PurchaseOrder) => o.status === 'received' || o.status === 'partially_received').length,
    rejected: filteredOrders.filter((o: PurchaseOrder) => o.status === 'rejected').length,
    cancelled: filteredOrders.filter((o: PurchaseOrder) => o.status === 'cancelled').length,
  };

  const statCards = [
    { label: 'Total PO', value: total, icon: FileText },
    { label: 'Pending', value: statusCounts.pending, icon: Clock },
    { label: 'Approved', value: statusCounts.approved, icon: CheckCircle },
    { label: 'Received', value: statusCounts.received, icon: Package },
    { label: 'Rejected', value: statusCounts.rejected, icon: XCircle },
  ];

  const pagination = {
    page: data?.page || page,
    limit: data?.limit || limit,
    total,
    totalPages: data?.totalPages || 1,
  };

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

  const columns: Column<PurchaseOrder>[] = [
    {
      key: 'poNumber',
      header: 'Nomor PO',
      stickyLeft: true,
      cell: (order) => (
        <div className="flex items-center gap-1.5">
          <Link
            to={`/purchasing/po/${order.id}`}
            className="font-mono font-medium text-primary hover:underline"
          >
            {order.poNumber}
          </Link>
          {order.isTransferOutlet === true && (
            <Badge variant="secondary" className="px-2 py-0 text-[10px] leading-5 font-medium">
              Transfer Outlet
            </Badge>
          )}
        </div>
      ),
    },
    {
      key: 'supplier',
      header: 'Supplier',
      cell: (order) => (
        <>
          <div className="font-medium text-sm">{order.supplier?.name || 'N/A'}</div>
          <div className="text-xs text-muted-foreground">{order.supplier?.customerCode}</div>
        </>
      ),
    },
    {
      key: 'orderDate',
      header: 'Tanggal',
      cell: (order) => (
        <>
          <div className="text-sm">{formatDate(order.orderDate)}</div>
          {order.expectedDeliveryDate && (
            <div className="text-xs text-muted-foreground">
              Perkiraan: {formatDate(order.expectedDeliveryDate)}
            </div>
          )}
          {order.dueDate && (
            <div
              className={`text-xs ${
                order.isOverdue ? 'font-medium text-red-600 dark:text-red-400' : 'text-muted-foreground'
              }`}
            >
              Jatuh tempo: {formatDate(order.dueDate)}
              {order.isOverdue && ' (terlambat)'}
            </div>
          )}
        </>
      ),
    },
    {
      key: 'totalAmount',
      header: 'Total',
      cell: (order) => (
        <div className="text-sm font-medium tabular-nums">{formatCurrency(order.totalAmount)}</div>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      cell: (order) => getStatusBadge(order.status),
    },
  ];

  return (
    <div className="w-full space-y-6">
      {/* Header */}
      <BreadcrumbHeader title="Purchase Order" subtitle="Kelola purchase order dan pembelian">
        <Button asChild>
          <Link to="/purchasing/po/new">
            <Plus />
            PO Baru
          </Link>
        </Button>
      </BreadcrumbHeader>

      {/* Toolbar: search inline + branch inline + filter popup (IGDERP-110) */}
      <FilterToolbar
        searchValue={searchTerm}
        onSearchChange={(v) => {
          setSearchTerm(v);
          setPage(1);
        }}
        searchPlaceholder="Cari nomor PO, supplier..."
        branchScope="sales"
        fields={[
          {
            key: 'branch',
            label: 'Cabang',
            type: 'branch',
          },
          {
            key: 'status',
            label: 'Status',
            type: 'select',
            options: [
              { value: 'draft', label: 'Draft' },
              { value: 'pending', label: 'Pending' },
              { value: 'approved', label: 'Approved' },
              { value: 'ordered', label: 'Ordered' },
              { value: 'partially_received', label: 'Partially Received' },
              { value: 'received', label: 'Received' },
              { value: 'rejected', label: 'Rejected' },
              { value: 'cancelled', label: 'Cancelled' },
            ],
          },
        ]}
        values={{
          branch: branchId || '',
          status: statusFilter === 'all' ? '' : statusFilter,
        }}
        onFieldChange={(key, v) => {
          if (key === 'status') {
            setStatusFilter(v || 'all');
            setPage(1);
          } else if (key === 'branch') {
            setBranchId(v || '');
            setPage(1);
          }
        }}
        onReset={() => {
          setStatusFilter('all');
          setBranchId('');
          setPage(1);
        }}
      />

      {/* Stats Cards */}
      <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-5 gap-4">
        {statCards.map((c) => (
          <StatCard key={c.label} icon={<c.icon className="h-5 w-5" />} label={c.label} value={c.value} />
        ))}
      </div>

      {/* Table */}
      {error ? (
        <div className="p-12 text-center">
          <AlertCircle className="w-12 h-12 text-destructive mx-auto mb-4" />
          <p className="text-destructive">Gagal memuat data purchase order</p>
        </div>
      ) : (
        <>
          <div className="hidden lg:block">
            <DataTable
              actionsPosition="left"
              columns={columns}
              data={filteredOrders}
              keyExtractor={(order) => order.id}
              isLoading={isLoading}
              emptyMessage="Tidak ada data purchase order"
              emptyIcon={<FileText className="w-16 h-16" />}
              scrollHeightClass="max-h-[68vh]"
              actions={(order) => (
                <div className="flex items-center gap-2">
                  <Link
                    to={`/purchasing/po/${order.id}`}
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
            data={filteredOrders}
            keyExtractor={(order) => order.id}
            isLoading={isLoading}
            emptyMessage="Tidak ada data purchase order"
            emptyIcon={<FileText className="w-16 h-16 text-gray-300 dark:text-gray-600" />}
            renderCard={(order) => (
              <MobileRecordCard
                icon={<FileText className="h-5 w-5" />}
                title={
                  <Link
                    to={`/purchasing/po/${order.id}`}
                    className="font-mono text-primary hover:underline"
                  >
                    {order.poNumber}
                  </Link>
                }
                subtitle={order.supplier?.name || 'N/A'}
                status={getStatusBadge(order.status)}
                meta={[
                  { label: 'Tanggal', value: formatDate(order.orderDate) },
                  { label: 'Total', value: formatCurrency(order.totalAmount) },
                ]}
                actions={
                  <Link
                    to={`/purchasing/po/${order.id}`}
                    title="Lihat Detail"
                    className="inline-flex h-8 w-8 items-center justify-center rounded-lg border text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                  >
                    <Eye className="h-4 w-4" />
                  </Link>
                }
                footer={order.isTransferOutlet ? 'Transfer Outlet' : undefined}
              />
            )}
          />

          {!isLoading && filteredOrders.length === 0 && (
            <div className="text-center">
              <Link to="/purchasing/po/new" className="text-primary hover:underline">
                Buat PO baru
              </Link>
            </div>
          )}

          {!isLoading && filteredOrders.length > 0 && (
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
                Menampilkan {filteredOrders.length} dari{' '}
                <span className="font-medium tabular-nums">{pagination.total}</span> purchase order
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
        </>
      )}
    </div>
  );
}
