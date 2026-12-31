import { useState, useEffect, useMemo } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Eye, Receipt, RotateCcw, Upload, ArrowRight, Banknote, CheckCircle2, X } from 'lucide-react';
import { salesService } from '../../services/sales.service';
import { usePermissions } from '@/hooks/usePermissions';
import { useBranchFilter } from '@/components/branch/BranchFilter';
import { getDefaultSalesDateRange } from '../reports/sales/sales-report-utils';
import {
  BreadcrumbHeader,
  DataTable,
  FilterToolbar,
  RowsPerPageSelect,
  StatusDot,
  MobileRecordCard,
  MobileRecordCards,
  StatCard,
} from '@/components/shared';
import type { Column } from '@/components/shared';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import SalesImportModal from './SalesImportModal';

const STATUS_TONE: Record<string, { label: string; tone: 'ok' | 'warn' | 'off' | 'bad' }> = {
  draft: { label: 'Draft', tone: 'off' },
  completed: { label: 'Selesai', tone: 'ok' },
  retur: { label: 'Retur', tone: 'warn' },
  cancelled: { label: 'Batal', tone: 'bad' },
  void: { label: 'Void', tone: 'bad' },
  held: { label: 'Held', tone: 'warn' },
  pending: { label: 'Pending', tone: 'warn' },
};

export default function SalesHistory() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const defaultRange = useMemo(() => getDefaultSalesDateRange(), []);
  const [searchTerm, setSearchTerm] = useState('');
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState<10 | 20 | 50 | 100>(20);
  const [filterStatus, setFilterStatus] = useState('');
  const [startDate, setStartDate] = useState(defaultRange.dateFrom);
  const [endDate, setEndDate] = useState(defaultRange.dateTo);
  const [sortBy, setSortBy] = useState<'createdAt' | 'transactionNumber'>('createdAt');
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('desc');
  const [showImportModal, setShowImportModal] = useState(false);
  const { branchId, setBranchId } = useBranchFilter({ scope: 'sales' });
  const { hasPermission } = usePermissions();

  const canCreateReturn = hasPermission('sales.retur.create');
  // Import writes via POST /sales/transactions (RolesGuard: CS, CR, HS, SPV);
  // list viewers (sales.history.view) may open the modal, confirm is role-gated server-side.
  const canImport = hasPermission('sales.history.view');

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: [
      'sales-transactions',
      page,
      limit,
      searchTerm,
      filterStatus,
      branchId,
      startDate,
      endDate,
      sortBy,
      sortOrder,
    ],
    queryFn: () =>
      salesService.getAll({
        page,
        limit,
        search: searchTerm || undefined,
        status: filterStatus || undefined,
        branchId: branchId || undefined,
        startDate: startDate || undefined,
        endDate: endDate || undefined,
        sort: sortBy,
        order: sortOrder,
      }),
  });

  useEffect(() => {
    const debounce = setTimeout(() => {
      setPage(1);
      refetch();
    }, 500);
    return () => clearTimeout(debounce);
  }, [searchTerm]);

  const transactions = data?.data || [];
  const pagination = data?.meta || { page: 1, limit: 20, total: 0, totalPages: 1 };

  const summary = {
    totalRevenue: data?.summary?.totalRevenue ?? 0,
    totalTransactions: data?.summary?.totalTransactions ?? pagination.total,
    completedCount: data?.summary?.completedCount ?? 0,
    returCount: data?.summary?.returCount ?? 0,
  };

  const formatCurrency = (amount: number) =>
    new Intl.NumberFormat('id-ID', {
      style: 'currency',
      currency: 'IDR',
      minimumFractionDigits: 0,
    }).format(amount);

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

  const formatTransactionDate = (invoiceDate?: string | null, createdAt?: string) => {
    if (invoiceDate) {
      const raw = String(invoiceDate).slice(0, 10);
      const [y, m, d] = raw.split('-').map(Number);
      const date = new Date(y, m - 1, d);
      return (
        <div className="text-sm font-medium text-foreground">
          {date.toLocaleDateString('id-ID', { year: 'numeric', month: 'short', day: 'numeric' })}
        </div>
      );
    }
    return formatDate(createdAt || '');
  };

  const badge = (status: string) => {
    const s = STATUS_TONE[status?.toLowerCase()] || STATUS_TONE.pending;
    return <StatusDot tone={s.tone}>{s.label}</StatusDot>;
  };

  const handleSort = (column: string) => {
    if (sortBy === column) {
      setSortOrder(sortOrder === 'asc' ? 'desc' : 'asc');
    } else {
      setSortBy(column as 'createdAt' | 'transactionNumber');
      setSortOrder(column === 'transactionNumber' ? 'asc' : 'desc');
    }
    setPage(1);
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

  const columns: Column<any>[] = [
    {
      key: 'transactionNumber',
      stickyLeft: true,
      header: 'No. Transaksi',
      sortable: true,
      cell: (t) => (
        <div>
          <div className="flex items-center gap-1.5">
            <Link
              to={`/sales/transactions/${t.id}`}
              className="text-[15px] font-medium text-foreground hover:text-primary-600 dark:hover:text-primary-400 transition-colors"
            >
              {t.transactionNumber}
            </Link>
            {t.isTransferOutlet === true && (
              <Badge variant="secondary" className="px-2 py-0 text-[10px] leading-5 font-medium">
                Transfer Outlet
              </Badge>
            )}
          </div>
          <div className="text-xs text-muted-foreground mt-0.5">
            {t.branch?.name || '-'}
          </div>
        </div>
      ),
    },
    {
      key: 'createdAt',
      header: 'Tanggal',
      sortable: true,
      cell: (t) => formatTransactionDate(t.invoiceDate, t.createdAt),
    },
    {
      key: 'customer',
      header: 'Pelanggan',
      cell: (t) => (
        <div>
          <div className="text-sm font-medium text-foreground">{t.customer?.name || '-'}</div>
          {t.customer?.customerCode && (
            <div className="text-xs text-muted-foreground mt-0.5 font-mono">
              {t.customer.customerCode}
            </div>
          )}
        </div>
      ),
    },
    {
      key: 'items',
      header: 'Items',
      className: 'text-right',
      headerClassName: 'text-right',
      cell: (t) => (
        <span className="text-sm tabular-nums">
          {t.itemCount || t.items?.length || 0} item
        </span>
      ),
    },
    {
      key: 'total',
      header: 'Total',
      className: 'text-right',
      headerClassName: 'text-right',
      cell: (t) => (
        <span className="text-sm font-medium tabular-nums text-primary-600 dark:text-primary-400">
          {formatCurrency(t.total ?? t.totalPrice ?? 0)}
        </span>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      cell: (t) => badge(t.status),
    },
  ];

  return (
    <div className="w-full space-y-3">
      <BreadcrumbHeader
        title="Riwayat Penjualan"
        subtitle="Daftar semua transaksi penjualan"
      >
        {canImport && (
          <Button variant="outline" size="sm" onClick={() => setShowImportModal(true)}>
            <Upload className="w-4 h-4" />
            Import
          </Button>
        )}
        <Button asChild variant="outline" size="sm">
          <Link to="/sales/returns">
            Retur Penjualan <ArrowRight className="h-4 w-4" />
          </Link>
        </Button>
      </BreadcrumbHeader>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
        <StatCard
          icon={<Banknote className="h-5 w-5" />}
          label="Total Pendapatan"
          value={isLoading ? '-' : formatCurrency(summary.totalRevenue)}
          subtitle={
            filterStatus
              ? `Status: ${STATUS_TONE[filterStatus]?.label || filterStatus}`
              : 'Transaksi selesai (non-transfer)'
          }
        />
        <StatCard
          icon={<Receipt className="h-5 w-5" />}
          label="Total Transaksi"
          value={isLoading ? '-' : summary.totalTransactions.toLocaleString('id-ID')}
          subtitle={
            filterStatus || searchTerm || branchId || startDate || endDate
              ? 'Sesuai filter aktif'
              : 'Semua transaksi terdaftar'
          }
        />
        <StatCard
          icon={<CheckCircle2 className="h-5 w-5" />}
          label="Selesai"
          value={isLoading ? '-' : summary.completedCount.toLocaleString('id-ID')}
          subtitle="Transaksi selesai"
        />
        <StatCard
          icon={<RotateCcw className="h-5 w-5" />}
          label="Retur"
          value={isLoading ? '-' : summary.returCount.toLocaleString('id-ID')}
          subtitle="Transaksi diretur"
        />
      </div>

      {error && (
        <div className="bg-red-50 dark:bg-red-950 border-l-4 border-red-500 rounded-lg p-4 shadow-sm">
          <p className="text-red-800 dark:text-red-200 font-medium">
            {(error as Error).message || 'Terjadi kesalahan'}
          </p>
        </div>
      )}

      <FilterToolbar
        searchValue={searchTerm}
        onSearchChange={setSearchTerm}
        searchPlaceholder="Cari nomor transaksi, pelanggan, atau produk..."
        branchFilter={{
          value: branchId,
          onChange: (v) => {
            setBranchId(v);
            setPage(1);
          },
          allowAll: true,
        }}
        branchScope="sales"
        fields={[
          {
            key: 'status',
            label: 'Status',
            type: 'select',
            options: [
              { value: 'draft', label: 'Draft' },
              { value: 'completed', label: 'Selesai' },
              { value: 'pending', label: 'Pending' },
              { value: 'held', label: 'Held' },
              { value: 'retur', label: 'Retur' },
              { value: 'void', label: 'Void' },
              { value: 'cancelled', label: 'Batal' },
            ],
          },
        ]}
        values={{ status: filterStatus }}
        onFieldChange={(key, v) => {
          if (key === 'status') {
            setFilterStatus(v);
            setPage(1);
          }
        }}
        onReset={() => {
          setFilterStatus('');
          setStartDate(defaultRange.dateFrom);
          setEndDate(defaultRange.dateTo);
          setPage(1);
        }}
      >
        <div className="flex items-center gap-1.5">
          <Input
            type="date"
            aria-label="Tanggal mulai"
            value={startDate}
            max={endDate || undefined}
            onChange={(e) => {
              setStartDate(e.target.value);
              setPage(1);
            }}
            className="h-10 w-[145px]"
          />
          <span className="text-xs text-muted-foreground">–</span>
          <Input
            type="date"
            aria-label="Tanggal akhir"
            value={endDate}
            min={startDate || undefined}
            onChange={(e) => {
              setEndDate(e.target.value);
              setPage(1);
            }}
            className="h-10 w-[145px]"
          />
          {(startDate || endDate) && (
            <Button
              type="button"
              variant="ghost"
              size="icon"
              title="Semua periode"
              aria-label="Hapus filter periode"
              onClick={() => {
                setStartDate('');
                setEndDate('');
                setPage(1);
              }}
              className="h-10 w-8 text-muted-foreground hover:text-foreground"
            >
              <X className="h-4 w-4" />
            </Button>
          )}
        </div>
      </FilterToolbar>

      <div className="hidden lg:block">
        <DataTable
          actionsPosition="left"
          scrollHeightClass="max-h-[68vh]"
          columns={columns}
          data={transactions}
          keyExtractor={(t: any) => t.id}
          isLoading={isLoading}
          emptyMessage="Tidak ada transaksi ditemukan"
          emptyIcon={<Receipt className="w-16 h-16" />}
          sortColumn={sortBy}
          sortDirection={sortOrder}
          onSort={handleSort}
          actions={(transaction: any) => {
            const isSelesai = transaction.status?.toLowerCase() === 'completed';
            return (
              <div className="flex items-center justify-end gap-2">
                <Link
                  to={`/sales/transactions/${transaction.id}`}
                  title="Lihat Detail"
                  className="inline-flex h-8 w-8 items-center justify-center rounded-lg border text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                >
                  <Eye className="h-4 w-4" />
                </Link>
                {isSelesai && canCreateReturn && (
                  <button
                    type="button"
                    onClick={() =>
                      navigate(`/sales/returns/new?mode=invoice&transactionId=${transaction.id}`)
                    }
                    title="Buat Retur"
                    className="inline-flex h-8 items-center gap-1.5 px-2.5 rounded-lg bg-primary-600 text-white text-xs font-medium hover:bg-primary-700"
                  >
                    <RotateCcw className="w-3.5 h-3.5" /> Retur
                  </button>
                )}
              </div>
            );
          }}
        />
      </div>

      <MobileRecordCards
        data={transactions}
        keyExtractor={(t: any) => t.id}
        isLoading={isLoading}
        emptyMessage="Tidak ada transaksi ditemukan"
        emptyIcon={<Receipt className="w-16 h-16 text-gray-300 dark:text-gray-600" />}
        renderCard={(transaction: any) => {
          const isSelesai = transaction.status?.toLowerCase() === 'completed';
          return (
            <MobileRecordCard
              icon={<Receipt className="h-5 w-5" />}
              title={
                <span className="flex items-center gap-1.5">
                  <Link
                    to={`/sales/transactions/${transaction.id}`}
                    className="text-primary hover:underline"
                  >
                    {transaction.transactionNumber}
                  </Link>
                  {transaction.isTransferOutlet === true && (
                    <Badge variant="secondary" className="px-2 py-0 text-[10px] leading-5 font-medium">
                      Transfer Outlet
                    </Badge>
                  )}
                </span>
              }
              subtitle={transaction.customer?.name || '-'}
              status={badge(transaction.status)}
              meta={[
                { label: 'Cabang', value: transaction.branch?.name || '-' },
                { label: 'Tanggal', value: formatTransactionDate(transaction.invoiceDate, transaction.createdAt) },
                {
                  label: 'Items',
                  value: `${transaction.itemCount || transaction.items?.length || 0} item`,
                },
                {
                  label: 'Total',
                  value: formatCurrency(transaction.total ?? transaction.totalPrice ?? 0),
                },
              ]}
              actions={
                <>
                  <Link
                    to={`/sales/transactions/${transaction.id}`}
                    title="Lihat Detail"
                    className="inline-flex h-8 w-8 items-center justify-center rounded-lg border text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                  >
                    <Eye className="h-4 w-4" />
                  </Link>
                  {isSelesai && canCreateReturn && (
                    <button
                      type="button"
                      onClick={() =>
                        navigate(`/sales/returns/new?mode=invoice&transactionId=${transaction.id}`)
                      }
                      title="Buat Retur"
                      className="inline-flex h-8 items-center gap-1.5 px-2.5 rounded-lg bg-primary-600 text-white text-xs font-medium hover:bg-primary-700"
                    >
                      <RotateCcw className="w-3.5 h-3.5" /> Retur
                    </button>
                  )}
                </>
              }
            />
          );
        }}
      />

      {/* Pagination */}
      {!isLoading && transactions.length > 0 && (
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
            Menampilkan {transactions.length} dari{' '}
            <span className="font-medium tabular-nums">{pagination.total}</span> transaksi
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

      {/* Import Excel Modal (xlsx 3-step; preview/confirm endpoints land with BE) */}
      <SalesImportModal
        open={showImportModal}
        onClose={() => setShowImportModal(false)}
        onImported={() => {
          setShowImportModal(false);
          refetch();
          queryClient.invalidateQueries({ queryKey: ['sales-transactions'] });
        }}
      />
    </div>
  );
}
