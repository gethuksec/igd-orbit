import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ChevronDown, Eye, FileX2 } from 'lucide-react';
import {
  BreadcrumbHeader,
  DataTable,
  FilterToolbar,
  RowsPerPageSelect,
  StatusDot,
  MobileRecordCard,
  MobileRecordCards,
} from '@/components/shared';
import type { Column, FilterField } from '@/components/shared';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { usePermissions } from '@/hooks/usePermissions';
import { salesService, type SalesReturn } from '@/services/sales.service';
import { formatCurrency, formatDate } from '@/utils/format';

const SETTLEMENT: Record<string, { label: string; tone: 'ok' | 'warn' | 'off' | 'bad' | 'info' }> = {
  cash: { label: 'Tunai', tone: 'ok' },
  deposit: { label: 'Deposit', tone: 'info' },
  exchange: { label: 'Tukar Barang', tone: 'warn' },
  credit: { label: 'Kredit / AR', tone: 'off' },
};

const filterFields: FilterField[] = [
  {
    key: 'settlementType',
    label: 'Penyelesaian',
    type: 'select',
    options: [
      { value: 'cash', label: 'Tunai / Refund' },
      { value: 'deposit', label: 'Deposit Pelanggan' },
      { value: 'exchange', label: 'Tukar Barang' },
      { value: 'credit', label: 'Kredit / AR' },
    ],
  },
  {
    key: 'mode',
    label: 'Mode',
    type: 'select',
    options: [
      { value: 'invoice', label: 'Dari Faktur' },
      { value: 'manual', label: 'Tanpa Faktur' },
    ],
  },
  { key: 'date', label: 'Tanggal Retur', type: 'date-range' },
];

export default function ReturnsList() {
  const navigate = useNavigate();
  const { hasPermission } = usePermissions();
  const canCreate = hasPermission('sales.retur.create');

  const [searchTerm, setSearchTerm] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState<10 | 20 | 50 | 100>(20);
  const [filters, setFilters] = useState({
    settlementType: '',
    mode: '',
    startDate: '',
    endDate: '',
  });
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleOutsideClick = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, []);

  // Debounce search so keystrokes don't race the query key.
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchTerm);
      setPage(1);
    }, 400);
    return () => clearTimeout(timer);
  }, [searchTerm]);

  const queryParams = useMemo(
    () => ({
      page,
      limit,
      search: debouncedSearch || undefined,
      settlementType: filters.settlementType || undefined,
      mode: filters.mode || undefined,
      startDate: filters.startDate || undefined,
      endDate: filters.endDate || undefined,
    }),
    [page, limit, debouncedSearch, filters],
  );

  const { data, isLoading } = useQuery({
    queryKey: [
      'sales-returns',
      page,
      limit,
      debouncedSearch,
      filters.settlementType,
      filters.mode,
      filters.startDate,
      filters.endDate,
    ],
    queryFn: () => salesService.getReturns(queryParams),
  });

  const returns = data?.data || [];
  const pagination = data?.meta || { page: 1, limit: 20, total: 0, totalPages: 1 };

  const settlementBadge = (type: string) => {
    const s = SETTLEMENT[type] || { label: type || '-', tone: 'off' as const };
    return <StatusDot tone={s.tone}>{s.label}</StatusDot>;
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

  const columns: Column<SalesReturn>[] = [
    {
      key: 'returnNumber',
      header: 'No. Retur',
      stickyLeft: true,
      cell: (r) => (
        <Link
          to={`/sales/returns/${r.id}`}
          className="font-medium text-primary-600 hover:underline dark:text-primary-400"
        >
          {r.returnNumber}
        </Link>
      ),
    },
    {
      key: 'mode',
      header: 'Mode',
      cell: (r) => (
        <Badge variant={r.mode === 'manual' ? 'secondary' : 'outline'}>
          {r.mode === 'manual' ? 'Tanpa Faktur' : 'Dari Faktur'}
        </Badge>
      ),
    },
    {
      key: 'transactionNumber',
      header: 'No. Faktur',
      cell: (r) => r.transaction?.transactionNumber || '-',
    },
    {
      key: 'date',
      header: 'Tanggal',
      cell: (r) => {
        const date = r.returnDate || r.createdAt;
        return date ? formatDate(date) : '-';
      },
    },
    {
      key: 'customer',
      header: 'Pelanggan',
      cell: (r) => r.customer?.name || '-',
    },
    {
      key: 'warehouse',
      header: 'Gudang',
      cell: (r) => r.warehouse?.name || '-',
    },
    {
      key: 'reason',
      header: 'Alasan',
      cell: (r) => (
        <span
          className="block max-w-[200px] truncate"
          title={r.reason || r.reasonCategory || ''}
        >
          {r.reasonCategory || r.reason || '-'}
        </span>
      ),
    },
    {
      key: 'settlementType',
      header: 'Penyelesaian',
      cell: (r) => settlementBadge(r.settlementType),
    },
    {
      key: 'refundAmount',
      header: 'Total Retur',
      className: 'text-right',
      headerClassName: 'text-right',
      cell: (r) => (
        <span className="font-medium tabular-nums">
          {formatCurrency(Number(r.refundAmount ?? 0))}
        </span>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <BreadcrumbHeader title="Retur Penjualan" subtitle="Kelola retur penjualan pelanggan">
        {canCreate && (
          <div className="relative" ref={menuRef}>
            <Button onClick={() => setMenuOpen((v) => !v)}>
              Buat Retur
              <ChevronDown className="ml-1 h-4 w-4" />
            </Button>
            {menuOpen && (
              <div className="absolute right-0 top-full z-20 mt-2 w-72 rounded-lg border border-gray-200 bg-white p-1.5 shadow-lg dark:border-gray-700 dark:bg-gray-900">
                <button
                  type="button"
                  className="w-full rounded-md px-3 py-2.5 text-left hover:bg-gray-50 dark:hover:bg-gray-800"
                  onClick={() => navigate('/sales/returns/new?mode=invoice')}
                >
                  <div className="text-sm font-medium text-gray-900 dark:text-gray-100">
                    Dari Faktur
                  </div>
                  <div className="text-xs text-gray-500 dark:text-gray-400">
                    Pilih faktur penjualan yang selesai
                  </div>
                </button>
                <button
                  type="button"
                  className="w-full rounded-md px-3 py-2.5 text-left hover:bg-gray-50 dark:hover:bg-gray-800"
                  onClick={() => navigate('/sales/returns/new?mode=manual')}
                >
                  <div className="text-sm font-medium text-gray-900 dark:text-gray-100">
                    Tanpa Faktur
                  </div>
                  <div className="text-xs text-gray-500 dark:text-gray-400">
                    Input retur manual tanpa faktur
                  </div>
                </button>
              </div>
            )}
          </div>
        )}
      </BreadcrumbHeader>

      <FilterToolbar
        searchValue={searchTerm}
        onSearchChange={(v) => {
          setSearchTerm(v);
          setPage(1);
        }}
        searchPlaceholder="Cari nomor retur, nomor faktur, atau pelanggan..."
        fields={filterFields}
        values={{
          settlementType: filters.settlementType,
          mode: filters.mode,
          dateFrom: filters.startDate,
          dateTo: filters.endDate,
        }}
        onFieldChange={(key, value) => {
          setPage(1);
          setFilters((prev) => {
            if (key === 'settlementType') return { ...prev, settlementType: value };
            if (key === 'mode') return { ...prev, mode: value };
            if (key === 'dateFrom') return { ...prev, startDate: value };
            if (key === 'dateTo') return { ...prev, endDate: value };
            return prev;
          });
        }}
        onReset={() => {
          setSearchTerm('');
          setDebouncedSearch('');
          setFilters({ settlementType: '', mode: '', startDate: '', endDate: '' });
          setPage(1);
        }}
      />

      <div className="hidden lg:block">
        <DataTable
          actionsPosition="left"
          columns={columns}
          data={returns}
          keyExtractor={(r) => r.id}
          isLoading={isLoading}
          emptyMessage="Belum ada retur penjualan"
          emptyIcon={<FileX2 className="h-16 w-16" />}
          scrollHeightClass="max-h-[68vh]"
          actions={(r) => (
            <div className="flex items-center gap-2">
              <button
                type="button"
                title="Lihat Detail"
                onClick={() => navigate(`/sales/returns/${r.id}`)}
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg border text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
              >
                <Eye className="h-4 w-4" />
              </button>
            </div>
          )}
        />
      </div>

      <MobileRecordCards
        data={returns}
        keyExtractor={(r) => r.id}
        isLoading={isLoading}
        emptyMessage="Belum ada retur penjualan"
        emptyIcon={<FileX2 className="h-16 w-16 text-gray-300 dark:text-gray-600" />}
        renderCard={(r) => {
          const date = r.returnDate || r.createdAt;
          return (
            <MobileRecordCard
              icon={<FileX2 className="h-5 w-5" />}
              title={
                <Link
                  to={`/sales/returns/${r.id}`}
                  className="text-primary-600 hover:underline dark:text-primary-400"
                >
                  {r.returnNumber}
                </Link>
              }
              subtitle={r.customer?.name || '-'}
              status={settlementBadge(r.settlementType)}
              meta={[
                { label: 'Tanggal', value: date ? formatDate(date) : '-' },
                { label: 'No. Faktur', value: r.transaction?.transactionNumber || '-' },
                {
                  label: 'Mode',
                  value: r.mode === 'manual' ? 'Tanpa Faktur' : 'Dari Faktur',
                },
                {
                  label: 'Total Retur',
                  value: formatCurrency(Number(r.refundAmount ?? 0)),
                },
              ]}
              actions={
                <button
                  type="button"
                  title="Lihat Detail"
                  onClick={() => navigate(`/sales/returns/${r.id}`)}
                  className="inline-flex h-8 w-8 items-center justify-center rounded-lg border text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                >
                  <Eye className="h-4 w-4" />
                </button>
              }
              footer={r.warehouse?.name || undefined}
            />
          );
        }}
      />

      {!isLoading && returns.length > 0 && (
        <div className="flex flex-col gap-3 rounded-xl border border-gray-200 bg-white px-4 py-4 dark:border-gray-700 dark:bg-gray-900 sm:flex-row sm:items-center sm:justify-between sm:px-6">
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
            <span className="font-medium tabular-nums">{pagination.total}</span> retur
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
    </div>
  );
}
