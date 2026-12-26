import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Package, Eye, Plus, AlertCircle, Printer } from 'lucide-react';
import { BreadcrumbHeader, FilterToolbar, StatusDot, DataTable, RowsPerPageSelect, MobileRecordCard, MobileRecordCards } from '@/components/shared';
import type { Column } from '@/components/shared';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { purchasingService, type GoodsReceipt } from '@/services/purchasing.service';
import { labelPrintingService } from '@/services/labelPrinting.service';
import { formatDate } from '@/utils/format';
import { useBranchFilter } from '@/components/branch/BranchFilter';

const STATUS_TONE: Record<string, { label: string; tone: 'ok' | 'warn' | 'off' | 'bad' }> = {
  draft: { label: 'Draft', tone: 'off' },
  received: { label: 'Received', tone: 'warn' },
  inspected: { label: 'Inspected', tone: 'warn' },
  approved: { label: 'Approved', tone: 'ok' },
  rejected: { label: 'Rejected', tone: 'bad' },
  cancelled: { label: 'Cancelled', tone: 'bad' },
};

export default function GoodsReceiptList() {
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState<10 | 20 | 50 | 100>(20);
  const { branchId, setBranchId } = useBranchFilter({ scope: 'sales' });
  const navigate = useNavigate();

  // Queue-wide pending barcode labels (created on GR approve) — one-click print.
  const { data: labelInfo } = useQuery({
    queryKey: ['label-jobs-pending'],
    queryFn: () => labelPrintingService.getJobs({ status: 'pending' }),
  });
  const pendingLabelCount = labelInfo?.pendingCount || 0;

  const printPendingLabels = async () => {
    const resp = await labelPrintingService.getJobs({ status: 'pending' });
    const ids = resp.data.map((j) => j.id);
    if (ids.length) navigate(`/purchasing/label-print/sheet?ids=${ids.join(',')}`);
  };

  const { data, isLoading, error } = useQuery({
    queryKey: ['goods-receipts', page, limit, searchTerm, statusFilter, branchId],
    queryFn: async () => {
      try {
        const result = await purchasingService.getGoodsReceipts({
          page,
          limit,
          search: searchTerm || undefined,
          status: statusFilter !== 'all' ? statusFilter : undefined,
          branchId: branchId || undefined,
        });
        return result;
      } catch (err: any) {
        console.error('Error fetching goods receipts:', err);
        throw err;
      }
    },
  });

  // Backend returns { data: [], total, page, limit, totalPages }
  const goodsReceipts = data?.data || [];
  const total = data?.total || 0;

  const getStatusBadge = (status: string) => {
    const meta = STATUS_TONE[status];
    return meta ? <StatusDot tone={meta.tone}>{meta.label}</StatusDot> : null;
  };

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

  const columns: Column<GoodsReceipt>[] = [
    {
      key: 'grNumber',
      header: 'Nomor GR',
      stickyLeft: true,
      cell: (gr) => (
        <div className="flex items-center gap-1.5">
          <Link
            to={`/purchasing/goods-receipt/${gr.id}`}
            className="font-mono font-medium text-primary hover:underline"
          >
            {gr.grNumber}
          </Link>
          {gr.isTransferOutlet === true && (
            <Badge variant="secondary" className="px-2 py-0 text-[10px] leading-5 font-medium">
              Transfer Outlet
            </Badge>
          )}
        </div>
      ),
    },
    {
      key: 'poNumber',
      header: 'PO Number',
      cell: (gr) =>
        gr.purchaseOrder?.poNumber ? (
          <Link
            to={`/purchasing/po/${gr.purchaseOrderId}`}
            className="font-mono text-primary hover:underline"
          >
            {gr.purchaseOrder.poNumber}
          </Link>
        ) : (
          <span className="text-muted-foreground">-</span>
        ),
    },
    {
      key: 'receiptDate',
      header: 'Tanggal',
      cell: (gr) => <span className="text-sm">{formatDate(gr.receiptDate)}</span>,
    },
    {
      key: 'status',
      header: 'Status',
      cell: (gr) => getStatusBadge(gr.status),
    },
  ];

  return (
    <div className="w-full space-y-6">
      <BreadcrumbHeader title="Goods Receipt" subtitle="Kelola penerimaan barang">
        <Button variant="outline" onClick={printPendingLabels} disabled={pendingLabelCount === 0}>
          <Printer />
          Label Pending ({pendingLabelCount})
        </Button>
        <Button asChild>
          <Link to="/purchasing/goods-receipt/new">
            <Plus />
            GR Baru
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
        searchPlaceholder="Cari nomor GR, PO..."
        branchFilter={{ value: branchId, onChange: setBranchId, allowAll: true }}
        branchScope="sales"
        fields={[
          {
            key: 'status',
            label: 'Status',
            type: 'select',
            options: [
              { value: 'draft', label: 'Draft' },
              { value: 'received', label: 'Received' },
              { value: 'inspected', label: 'Inspected' },
              { value: 'approved', label: 'Approved' },
              { value: 'rejected', label: 'Rejected' },
              { value: 'cancelled', label: 'Cancelled' },
            ],
          },
        ]}
        values={{
          status: statusFilter === 'all' ? '' : statusFilter,
        }}
        onFieldChange={(key, v) => {
          if (key === 'status') {
            setStatusFilter(v || 'all');
            setPage(1);
          }
        }}
        onReset={() => {
          setStatusFilter('all');
          setPage(1);
        }}
      />

      {error ? (
        <div className="p-12 text-center">
          <AlertCircle className="w-12 h-12 text-destructive mx-auto mb-4" />
          <p className="text-destructive">Gagal memuat data goods receipt</p>
        </div>
      ) : (
        <>
          <div className="hidden lg:block">
            <DataTable
              actionsPosition="left"
              columns={columns}
              data={goodsReceipts}
              keyExtractor={(gr) => gr.id}
              isLoading={isLoading}
              emptyMessage="Tidak ada data goods receipt"
              emptyIcon={<Package className="w-16 h-16" />}
              scrollHeightClass="max-h-[68vh]"
              actions={(gr) => (
                <div className="flex items-center gap-2">
                  <Link
                    to={`/purchasing/goods-receipt/${gr.id}`}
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
            data={goodsReceipts}
            keyExtractor={(gr) => gr.id}
            isLoading={isLoading}
            emptyMessage="Tidak ada data goods receipt"
            emptyIcon={<Package className="w-16 h-16 text-gray-300 dark:text-gray-600" />}
            renderCard={(gr) => (
              <MobileRecordCard
                icon={<Package className="h-5 w-5" />}
                title={
                  <Link
                    to={`/purchasing/goods-receipt/${gr.id}`}
                    className="font-mono text-primary hover:underline"
                  >
                    {gr.grNumber}
                  </Link>
                }
                subtitle={gr.branch?.name || '-'}
                status={getStatusBadge(gr.status)}
                meta={[
                  {
                    label: 'PO Number',
                    value: gr.purchaseOrder?.poNumber ? (
                      <Link
                        to={`/purchasing/po/${gr.purchaseOrderId}`}
                        className="font-mono text-primary hover:underline"
                      >
                        {gr.purchaseOrder.poNumber}
                      </Link>
                    ) : (
                      '-'
                    ),
                  },
                  { label: 'Tanggal', value: formatDate(gr.receiptDate) },
                ]}
                actions={
                  <Link
                    to={`/purchasing/goods-receipt/${gr.id}`}
                    title="Lihat Detail"
                    className="inline-flex h-8 w-8 items-center justify-center rounded-lg border text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                  >
                    <Eye className="h-4 w-4" />
                  </Link>
                }
                footer={gr.isTransferOutlet ? 'Transfer Outlet' : undefined}
              />
            )}
          />

          {!isLoading && goodsReceipts.length > 0 && (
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
                Menampilkan {goodsReceipts.length} dari{' '}
                <span className="font-medium tabular-nums">{pagination.total}</span> goods receipt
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
