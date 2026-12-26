import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ChevronDown, Eye, Package, Clock, Boxes, Banknote } from 'lucide-react';
import {
  BreadcrumbHeader,
  StatCard,
  StatusDot,
  FilterToolbar,
  DataTable,
  RowsPerPageSelect,
  MobileRecordCard,
  MobileRecordCards,
} from '@/components/shared';
import type { Column } from '@/components/shared';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { purchasingService, type PurchaseReturn } from '@/services/purchasing.service';
import { formatCurrency, formatDate } from '@/utils/format';

const fmtQty = (n: number) => new Intl.NumberFormat('id-ID').format(n);

export default function PurchaseReturnList() {
  const navigate = useNavigate();
  const [searchTerm, setSearchTerm] = useState('');
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState<10 | 20 | 50 | 100>(100);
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

  const { data, isLoading } = useQuery({
    queryKey: ['purchase-returns', page, limit, searchTerm],
    queryFn: () =>
      purchasingService.getPurchaseReturns({
        page,
        limit,
        search: searchTerm || undefined,
      }),
  });

  const returns = data?.data || [];
  const total = data?.total || 0;

  const pagination = {
    page: data?.page || page,
    limit: data?.limit || limit,
    total,
    totalPages: data?.totalPages || 1,
  };

  const now = new Date();
  const isThisMonth = (d: string) => {
    const dt = new Date(d);
    return dt.getMonth() === now.getMonth() && dt.getFullYear() === now.getFullYear();
  };
  const thisMonth = returns.filter((r) => isThisMonth(r.createdAt));
  const openCount = returns.filter((r) => r.status !== 'completed').length;
  const totalQty = returns.reduce((s, r) => s + Number(r.totalQty || 0), 0);
  const monthValue = thisMonth.reduce((s, r) => s + Number(r.totalValue || 0), 0);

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

  const columns: Column<PurchaseReturn>[] = [
    {
      key: 'returnNumber',
      header: 'No. Retur',
      stickyLeft: true,
      cell: (r) => (
        <div>
          <div className="flex items-center gap-1.5">
            <span className="font-medium">{r.returnNumber}</span>
            {r.sourceSalesReturnId && (
              <Badge variant="secondary" className="px-2 py-0 text-[10px] leading-5 font-medium">
                Transfer Outlet
              </Badge>
            )}
          </div>
          {r.branch?.name && (
            <div className="text-xs text-muted-foreground mt-0.5">{r.branch.name}</div>
          )}
        </div>
      ),
    },
    {
      key: 'createdAt',
      header: 'Tanggal',
      cell: (r) => formatDate(r.createdAt),
    },
    {
      key: 'invoiceNumber',
      header: 'No. Invoice',
      cell: (r) => r.invoiceNumber || '-',
    },
    {
      key: 'supplier',
      header: 'Supplier',
      cell: (r) => (
        <>
          <div>{r.supplier?.name || '-'}</div>
          <div className="text-xs text-gray-500 dark:text-gray-400">{r.supplier?.customerCode}</div>
        </>
      ),
    },
    {
      key: 'purchaseOrder',
      header: 'No. PO',
      cell: (r) =>
        r.purchaseOrder?.poNumber ? (
          r.purchaseOrder.poNumber
        ) : (
          <span className="text-gray-400 dark:text-gray-500">
            — <span className="text-xs">(manual)</span>
          </span>
        ),
    },
    {
      key: 'items',
      header: 'Produk / Qty',
      cell: (r) => (
        <>
          <div className="font-medium">{r.items?.length || 0} produk</div>
          <div className="text-xs text-gray-500 dark:text-gray-400">{fmtQty(Number(r.totalQty || 0))} unit</div>
        </>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      cell: (r) =>
        r.status === 'completed' ? (
          <StatusDot tone="ok">Selesai</StatusDot>
        ) : (
          <StatusDot tone="warn">Pending</StatusDot>
        ),
    },
    {
      key: 'totalValue',
      header: 'Nilai',
      className: 'text-right',
      headerClassName: 'text-right',
      cell: (r) => (
        <span className="font-medium">{formatCurrency(Number(r.totalValue || 0))}</span>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <BreadcrumbHeader title="Retur Pembelian" subtitle="Kelola retur pembelian ke supplier">
        <div className="relative" ref={menuRef}>
          <Button onClick={() => setMenuOpen((v) => !v)}>
            Buat Retur
            <ChevronDown className="w-4 h-4 ml-1" />
          </Button>
          {menuOpen && (
            <div className="absolute right-0 top-full mt-2 w-72 bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 rounded-lg shadow-lg z-20 p-1.5">
              <button
                type="button"
                className="w-full text-left px-3 py-2.5 rounded-md hover:bg-gray-50 dark:hover:bg-gray-800"
                onClick={() => navigate('/purchasing/returns/new?mode=po')}
              >
                <div className="text-sm font-medium text-gray-900 dark:text-gray-100">Dari PO</div>
                <div className="text-xs text-gray-500 dark:text-gray-400">Pilih PO yang sudah diterima</div>
              </button>
              <button
                type="button"
                className="w-full text-left px-3 py-2.5 rounded-md hover:bg-gray-50 dark:hover:bg-gray-800"
                onClick={() => navigate('/purchasing/returns/new?mode=manual')}
              >
                <div className="text-sm font-medium text-gray-900 dark:text-gray-100">Manual (tanpa PO)</div>
                <div className="text-xs text-gray-500 dark:text-gray-400">Input invoice &amp; produk manual</div>
              </button>
            </div>
          )}
        </div>
      </BreadcrumbHeader>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <StatCard icon={<Package className="h-5 w-5" />} label="Total Retur" value={String(total)} />
        <StatCard icon={<Clock className="h-5 w-5" />} label="Pending" value={String(openCount)} />
        <StatCard icon={<Boxes className="h-5 w-5" />} label="Total Qty Diretur" value={fmtQty(totalQty)} />
        <StatCard icon={<Banknote className="h-5 w-5" />} label="Nilai Retur · Bulan Ini" value={formatCurrency(monthValue)} />
      </div>

      <FilterToolbar
        searchValue={searchTerm}
        onSearchChange={(v) => {
          setSearchTerm(v);
          setPage(1);
        }}
        searchPlaceholder="Cari nomor retur, nomor invoice, nomor PO, atau supplier..."
        fields={[]}
        values={{}}
        onFieldChange={() => {}}
        onReset={() => {
          setSearchTerm('');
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
          emptyMessage="Belum ada retur pembelian"
          emptyIcon={<Package className="w-16 h-16" />}
          scrollHeightClass="max-h-[68vh]"
          actions={(r) => (
            <div className="flex items-center gap-2">
              <button
                type="button"
                title="Lihat Detail"
                onClick={() => navigate(`/purchasing/returns/${r.id}`)}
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
        emptyMessage="Belum ada retur pembelian"
        emptyIcon={<Package className="w-16 h-16 text-gray-300 dark:text-gray-600" />}
        renderCard={(r) => (
          <MobileRecordCard
            icon={<Package className="h-5 w-5" />}
            title={
              <span className="flex items-center gap-1.5">
                {r.returnNumber}
                {r.sourceSalesReturnId && (
                  <Badge variant="secondary" className="px-2 py-0 text-[10px] leading-5 font-medium">
                    Transfer Outlet
                  </Badge>
                )}
              </span>
            }
            subtitle={r.supplier?.name || '-'}
            status={
              r.status === 'completed' ? (
                <StatusDot tone="ok">Selesai</StatusDot>
              ) : (
                <StatusDot tone="warn">Pending</StatusDot>
              )
            }
            meta={[
              { label: 'Tanggal', value: formatDate(r.createdAt) },
              { label: 'No. Invoice', value: r.invoiceNumber || '-' },
              {
                label: 'Produk / Qty',
                value: `${r.items?.length || 0} produk · ${fmtQty(Number(r.totalQty || 0))} unit`,
              },
              { label: 'Nilai', value: formatCurrency(Number(r.totalValue || 0)) },
            ]}
            actions={
              <button
                type="button"
                title="Lihat Detail"
                onClick={() => navigate(`/purchasing/returns/${r.id}`)}
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg border text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
              >
                <Eye className="h-4 w-4" />
              </button>
            }
            footer={r.branch?.name || undefined}
          />
        )}
      />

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
