import { useState, useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Package, AlertTriangle, Warehouse, Download, X } from 'lucide-react';
import { api } from '../../services/api';
import { useBranchFilter } from '@/components/branch/BranchFilter';
import { BreadcrumbHeader, StatCard, DataTable, FilterToolbar, RowsPerPageSelect, StatusDot } from '@/components/shared';
import type { Column } from '@/components/shared';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from '@/components/ui/dialog';
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@/components/ui/tooltip';
import { formatCurrency } from '../../utils/format';
import ProductMovementModal from './ProductMovementModal';
import { StockMobileCards } from './StockMobileCards';

export interface Tier {
  id: string;
  code: string;
  name: string;
  level?: number | null;
  isActive?: boolean;
}

export function tierPriceValue(
  tier: Tier,
  regular: number,
  memberPricing?: Record<string, any> | null,
): number {
  const stored = memberPricing?.[tier.id];
  if (typeof stored === 'number' && stored > 0) return stored;
  if (stored && typeof stored.price === 'number' && stored.price > 0) return stored.price;
  return regular;
}

export function rankTiers(tiers: Tier[]): Tier[] {
  return [...tiers].sort((a, b) => (Number(a.level ?? 0) || 0) - (Number(b.level ?? 0) || 0));
}

export function rank1Tier(tiers: Tier[]): Tier | undefined {
  const ranked = rankTiers(tiers);
  return ranked[1] ?? ranked[0];
}

// Mirrors backend StockService.EXPORT_COLUMNS (IGDERP-106)
const EXPORT_COLUMNS: { key: string; label: string }[] = [
  { key: 'sku', label: 'SKU' },
  { key: 'product', label: 'Produk' },
  { key: 'barcode', label: 'Barcode' },
  { key: 'branch', label: 'Cabang' },
  { key: 'warehouse', label: 'Gudang' },
  { key: 'available', label: 'Stok Tersedia' },
  { key: 'minStock', label: 'Min Stock' },
  { key: 'regularPrice', label: 'Harga Reguler' },
  { key: 'memberPrice', label: 'Harga Member' },
  { key: 'ageDays', label: 'Umur Stok (hari)' },
  { key: 'soldQty', label: 'Total Terjual (Unit)' },
  { key: 'soldAmount', label: 'Total Terjual (Rp)' },
];

// IGDERP-88: tier prices rendered INLINE (QA R2 23 Sep: hover-only tooltip was
// unverifiable — "static text". Values now visible per row, no hover needed).
// IGDERP-195: prefer per-product master values (memberPricing[tierId]) over
// the computed discount fallback, so the list matches /products master.
// IGDERP-331: inventory shows 2 rows (reguler + silver); gold/platinum live
// in a tooltip that opens DOWNWARD (top-full) so the first row is never
// clipped by the sticky header.
function TierPriceCell({
  regular,
  tiers,
  memberPricing,
  masterMin,
  warrantyByTier,
}: {
  regular: number;
  tiers: Tier[];
  memberPricing?: Record<string, any> | null;
  masterMin?: number | null;
  warrantyByTier?: Record<string, any> | null; // IGDERP-359
}) {
  const warrantyOf = (t: Tier) => {
    const d = (warrantyByTier as any)?.[t.id];
    return d != null && d !== '' ? d : 30;
  };
  const tierValue = (t: Tier) => tierPriceValue(t, regular, memberPricing);
  // Rank-1 tier inline; the rest live in the tooltip (rank = level asc).
  const ranked = rankTiers(tiers);
  const rank1 = ranked[1] ?? ranked[0];
  const rest = ranked.filter((t) => t !== rank1);
  return (
    <div className="group/tip relative w-fit ml-auto text-right">
      <div className="text-sm font-semibold text-foreground">{formatCurrency(regular)}</div>
      {rank1 && (
        <div className="text-[11px] leading-5 text-muted-foreground flex items-center justify-end gap-1.5">
          <span>{rank1.name}</span>
          <span className="font-semibold text-red-600 dark:text-red-400 font-mono" data-testid={`tier-price-${rank1.id}`}>
            {formatCurrency(tierValue(rank1))}
          </span>
        </div>
      )}
      {Number(masterMin) > 0 && (!rank1 || Number(masterMin) !== tierValue(rank1)) && (
        <div className="text-[11px] leading-5 text-muted-foreground flex items-center justify-end gap-1.5">
          <span>Minimum (master)</span>
          <span className="font-semibold text-foreground font-mono">{formatCurrency(Number(masterMin))}</span>
        </div>
      )}
      {rest.length > 0 && (
        <div className="absolute top-full right-0 mt-1 whitespace-nowrap rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 shadow-lg px-3 py-2 z-50 hidden group-hover/tip:block pointer-events-none">
          {rest.map((t) => (
            <div key={t.id} className="text-[11px] leading-5 text-muted-foreground flex items-center justify-end gap-1.5">
              <span>{t.name}</span>
              <span className="font-semibold text-red-600 dark:text-red-400 font-mono" data-testid={`tier-price-${t.id}`}>
                {formatCurrency(tierValue(t))}
              </span>
            </div>
          ))}
          {/* IGDERP-359: warranty per tier (blank = 30d fallback) */}
          <div className="text-[11px] leading-5 text-muted-foreground flex items-center justify-end gap-1.5 border-t border-gray-100 dark:border-gray-800 mt-1 pt-1" data-testid="tier-warranty-line">
            <span>Garansi</span>
            <span className="font-semibold text-foreground font-mono">
              {[rank1, ...rest].filter(Boolean).map((t) => `${t!.name} ${warrantyOf(t!)}h`).join(' · ')}
            </span>
          </div>
        </div>
      )}
    </div>
  );
}

 // IGDERP-89: per-warehouse breakdown, fetched lazily on first hover
function WarehouseBreakdown({ productId }: { productId: string }) {
  const { data, isLoading } = useQuery({
    queryKey: ['product-stock-breakdown', productId],
    queryFn: async () => {
      const response = await api.get(`/inventory/stock/${productId}`);
      return response.data;
    },
    staleTime: 60_000,
  });
  if (isLoading) return <div className="text-xs text-muted-foreground">Memuat...</div>;
  const stocks = data?.stocks || [];
  if (!stocks.length) return <div className="text-xs text-muted-foreground">Tidak ada data gudang</div>;
  return (
    <div className="space-y-1 min-w-[220px]">
      <div className="text-xs font-semibold mb-1">Stok per gudang</div>
      {stocks.map((s: any) => {
        const warehouseName = s.warehouse?.name || '-';
        const branchLabel = s.branch?.name || s.warehouse?.outlet?.name || 'Pusat';
        return (
          <div key={s.id} className="flex items-center justify-between gap-4 text-xs">
            <span className="text-muted-foreground">
              {warehouseName}
              {branchLabel !== warehouseName && (
                <span className="ml-1 opacity-70">({branchLabel})</span>
              )}
            </span>
            <span className="font-bold">{s.quantityAvailable ?? 0}</span>
          </div>
        );
      })}
    </div>
  );
}

function StockQtyCell({ stock }: { stock: any }) {
  const [open, setOpen] = useState(false);
  const qty = Number(stock.quantityAvailable || 0);
  const minStock = Number(stock.minStock ?? stock.product?.minStock ?? 0);
  const isLow = stock.stockStatus
    ? stock.stockStatus === 'low'
    : minStock > 0 && qty > 0 && qty <= minStock;
  return (
    // IGDERP-194 (QA R2 23 Sep): delayDuration=0 — default 700ms made hover
    // checks miss the popover; tooltip opens instantly on hover AND click
    <TooltipProvider delayDuration={0}>
      <Tooltip open={open} onOpenChange={setOpen}>
        <TooltipTrigger asChild>
          {/* IGDERP-194: click toggles too; stopPropagation keeps the row drawer shut */}
          <div
            className="flex items-center gap-2 cursor-help w-fit"
            onMouseEnter={() => setOpen(true)}
            onClick={(e) => {
              e.stopPropagation();
              setOpen((o) => !o);
            }}
          >
            {/* dotted underline = hoverable affordance (QA R2: no visual cue) */}
            <span className={`text-base font-bold underline decoration-dotted underline-offset-4 ${isLow ? 'text-red-600 dark:text-red-400' : 'text-foreground'}`}>
              {stock.quantityAvailable || 0}
            </span>
            {isLow && <StatusDot tone="bad">Rendah</StatusDot>}
          </div>
        </TooltipTrigger>
        <TooltipContent side="right" className="max-w-xs">
          {open && stock.productId ? (
            <WarehouseBreakdown productId={stock.productId} />
          ) : (
            <div className="text-xs text-muted-foreground">Tidak ada data gudang</div>
          )}
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}

export default function StockList() {
  const [searchTerm, setSearchTerm] = useState('');
  const [page, setPage] = useState(1);
  // IGDERP-88: cabang + threshold live in the filter popup (not inline).
  // stockStatus doubles as the IGDERP-104 drill-down target.
  const { branchId: defaultBranchId } = useBranchFilter({ scope: 'sales' });
  const [popupBranchId, setPopupBranchId] = useState(defaultBranchId);
  const [hideZero, setHideZero] = useState(false);
  const [stockStatus, setStockStatus] = useState<string | undefined>(undefined);
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  // IGDERP-90: per-product movement modal
  const [movementProduct, setMovementProduct] = useState<any | null>(null);
  // IGDERP-106 export column popup
  const [exportOpen, setExportOpen] = useState(false);
  const [exportCols, setExportCols] = useState<string[]>(EXPORT_COLUMNS.map((c) => c.key));
  const [exporting, setExporting] = useState(false);
  const [limit, setLimit] = useState<10 | 20 | 50 | 100>(20);

  useEffect(() => {
    setPage(1);
  }, [searchTerm, popupBranchId, hideZero, stockStatus, startDate, endDate]);

  const { data, isLoading, error } = useQuery({
    queryKey: ['product-stocks', page, limit, searchTerm, popupBranchId, hideZero, stockStatus, startDate, endDate],
    queryFn: async () => {
      const response = await api.get('/inventory/stock', {
        params: {
          page,
          limit,
          search: searchTerm || undefined,
          branchId: popupBranchId || undefined,
          hideZero: hideZero || undefined,
          stockStatus: stockStatus || undefined,
          dateFrom: startDate || undefined,
          dateTo: endDate || undefined,
        },
      });
      return response.data;
    },
  });

  const stocks = data?.data || [];
  const pagination = data?.meta || { page: 1, limit: 20, total: 0, totalPages: 1 };
  const summary = data?.meta?.summary || { totalSoldQty: 0, totalSoldAmount: 0 };
  const periodHint =
    startDate && endDate
      ? `${startDate} s/d ${endDate}`
      : startDate
        ? `mulai ${startDate}`
        : endDate
          ? `s/d ${endDate}`
          : 'semua periode';
  const tiers: Tier[] = (data?.meta?.tiers || []).filter((t: Tier) => t.isActive !== false);

  const lowStockCount = stocks.filter((s: any) => s.stockStatus === 'low').length;

  const toggleExportCol = (key: string) =>
    setExportCols((prev) => (prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]));

  const handleExport = async () => {
    if (!exportCols.length) return;
    setExporting(true);
    try {
      const response = await api.get('/inventory/stock/export', {
        params: {
          search: searchTerm || undefined,
          branchId: popupBranchId || undefined,
          hideZero: hideZero || undefined,
          stockStatus: stockStatus || undefined,
          dateFrom: startDate || undefined,
          dateTo: endDate || undefined,
          columns: exportCols.join(','),
        },
        responseType: 'blob',
      });
      const csvText = await response.data.text();
      const url = window.URL.createObjectURL(new Blob([csvText], { type: 'text/csv;charset=utf-8' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = `stok-${new Date().toISOString().split('T')[0]}.csv`;
      a.click();
      window.URL.revokeObjectURL(url);
      setExportOpen(false);
    } finally {
      setExporting(false);
    }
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
      key: 'product',
      header: 'Produk',
      stickyLeft: true,
      frozenWidth: 280,
      // IGDERP-90: the whole row opens the per-product movement modal
      cell: (stock) => (
        <div className="min-w-0 max-w-[200px]">
          <Tooltip>
            <TooltipTrigger asChild>
              <div className="truncate text-sm font-semibold text-foreground">{stock.product?.name || '-'}</div>
            </TooltipTrigger>
            <TooltipContent
              side="bottom"
              align="start"
              sideOffset={8}
              className="bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 shadow-lg rounded-lg p-3 text-gray-900 dark:text-gray-100 text-xs whitespace-normal break-words max-w-[280px] pointer-events-none"
            >
              <p className="font-semibold text-sm">{stock.product?.name || '-'}</p>
            </TooltipContent>
          </Tooltip>
          <div className="truncate font-mono text-xs text-muted-foreground">{stock.product?.sku || '-'}</div>
        </div>
      ),
    },
    {
      key: 'branch',
      header: 'Cabang',
      cell: (stock) => (
        <div className="text-sm text-foreground">
          {stock.branch?.name || stock.warehouse?.outlet?.name || stock.warehouse?.name || '-'}
        </div>
      ),
    },
    {
      key: 'available',
      header: 'Stok Tersedia',
      cell: (stock) => <StockQtyCell stock={stock} />,
    },
    {
      // IGDERP-91: days since this (product, branch) pair first held stock > 0
      key: 'age',
      header: 'Umur',
      cell: (stock) => (
        <div className="text-sm text-foreground">
          {stock.ageDays === null || stock.ageDays === undefined ? '-' : `${stock.ageDays} hari`}
        </div>
      ),
    },
    {
      key: 'minStock',
      header: 'Min Stock',
      cell: (stock) => (
        <div className="text-sm text-foreground">
          {stock.minStock ?? stock.product?.minStock ?? 0}
        </div>
      ),
    },
    {
      // IGDERP-88: reguler inline; member per tier lives in the hover tooltip
      key: 'sellPrice',
      header: 'Harga Jual',
      headerClassName: 'text-right',
      className: 'text-right',
      cell: (stock) => (
        <TierPriceCell
          regular={Number(stock.product?.sellingPrice || 0)}
          tiers={tiers}
          memberPricing={stock.product?.memberPricing}
          masterMin={stock.product?.minSellingPrice}
          warrantyByTier={(stock.product as any)?.warrantyByTier}
        />
      ),
    },
    {
      key: 'totalSold',
      header: 'Total Terjual',
      headerClassName: 'text-right',
      className: 'text-right',
      cell: (stock) => (
        <div className="ml-auto text-right">
          <div className="text-sm font-semibold text-foreground tabular-nums">
            {formatCurrency(Number(stock.soldAmount || 0))}
          </div>
          <div className="text-xs text-muted-foreground tabular-nums">
            {Number(stock.soldQty || 0).toLocaleString('id-ID')} unit
          </div>
        </div>
      ),
    },
  ];

  return (
    <div className="w-full space-y-3">
      <BreadcrumbHeader title="Manajemen Stok" subtitle="Kelola stok produk per cabang" />

      {error && (
        <div className="bg-red-50 dark:bg-red-950 border-l-4 border-red-500 rounded-lg p-4 shadow-sm">
          <p className="text-red-800 dark:text-red-200 font-medium">{(error as Error).message || 'Terjadi kesalahan'}</p>
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        {/* IGDERP-104: summary click drills down (filter auto-applied, same page) */}
        <div
          className="cursor-pointer"
          title="Tampilkan semua (reset filter)"
          onClick={() => setStockStatus(undefined)}
        >
          <StatCard
            icon={<Warehouse className="w-6 h-6 text-white" />}
            iconBg="from-primary-500 to-primary-600"
            label="Total Produk"
            value={isLoading ? '-' : pagination.total}
            subtitle="Produk dengan stok — klik untuk reset"
          />
        </div>
        <StatCard
          icon={<Package className="w-6 h-6 text-white" />}
          iconBg="from-green-500 to-green-600"
          label="Total Terjual"
          value={isLoading ? '-' : formatCurrency(Number(summary.totalSoldAmount || 0))}
          subtitle={
            isLoading
              ? 'Total penjualan sesuai filter'
              : `${Number(summary.totalSoldQty || 0).toLocaleString('id-ID')} unit terjual · ${periodHint}`
          }
        />
        <div
          className={`cursor-pointer rounded-xl ${stockStatus === 'low' ? 'ring-2 ring-yellow-500' : ''}`}
          title="Filter: hanya stok rendah"
          onClick={() => setStockStatus((s) => (s === 'low' ? undefined : 'low'))}
        >
          <StatCard
            icon={<AlertTriangle className="w-6 h-6 text-white" />}
            iconBg="from-yellow-500 to-yellow-600"
            label="Stok Rendah"
            value={isLoading ? '-' : data?.meta?.summary?.lowStockCount ?? lowStockCount}
            subtitle="Perlu restock — klik untuk filter"
            badge={{ text: 'Alert', className: 'bg-yellow-100 dark:bg-yellow-950 text-yellow-800 dark:text-yellow-200' }}
          />
        </div>
      </div>

      {stockStatus && (
        <div className="flex items-center gap-2">
          <span className="inline-flex items-center gap-1 px-3 py-1 rounded-full text-xs font-semibold bg-yellow-100 dark:bg-yellow-950 text-yellow-800 dark:text-yellow-200 border border-yellow-200 dark:border-yellow-800">
            Filter: {stockStatus === 'low' ? 'Stok rendah' : stockStatus}
            <button
              aria-label="Reset filter status"
              className="ml-1 hover:text-yellow-900 dark:hover:text-yellow-100"
              onClick={() => setStockStatus(undefined)}
            >
              <X className="w-3 h-3" />
            </button>
          </span>
        </div>
      )}

      {/* IGDERP-88: cabang + status + threshold live in the filter popup;
          Export rides inline with search via the toolbar children slot (106) */}
      <FilterToolbar
        searchValue={searchTerm}
        onSearchChange={setSearchTerm}
        searchPlaceholder="Cari produk atau SKU..."
        branchScope="sales"
        fields={[
          { key: 'branchId', label: 'Cabang', type: 'branch' },
          {
            key: 'stockStatus',
            label: 'Status stok',
            type: 'select',
            options: [
              { value: 'low', label: 'Stok rendah' },
              { value: 'out', label: 'Kosong' },
              { value: 'available', label: 'Tersedia' },
            ],
          },
          { key: 'hideZero', label: 'Sembunyikan stok kosong', type: 'toggle' },
          { key: 'date', label: 'Periode Penjualan', type: 'date-range' },
        ]}
        values={{
          branchId: popupBranchId,
          stockStatus: stockStatus || '',
          hideZero: hideZero ? 'true' : '',
          dateFrom: startDate,
          dateTo: endDate,
        }}
        onFieldChange={(key, v) => {
          if (key === 'branchId') setPopupBranchId(v);
          else if (key === 'stockStatus') setStockStatus(v || undefined);
          else if (key === 'hideZero') setHideZero(v === 'true');
          else if (key === 'dateFrom') setStartDate(v);
          else if (key === 'dateTo') setEndDate(v);
        }}
        onReset={() => {
          setPopupBranchId('');
          setStockStatus(undefined);
          setHideZero(false);
          setStartDate('');
          setEndDate('');
        }}
      >
        <Button variant="outline" size="sm" onClick={() => setExportOpen(true)}>
          <Download className="w-4 h-4 mr-1" />
          Export
        </Button>
      </FilterToolbar>

      <div className="hidden lg:block">
        <TooltipProvider delayDuration={0}>
          <DataTable
            columns={columns}
            data={stocks}
            keyExtractor={(stock: any) => stock.id}
            isLoading={isLoading}
            emptyMessage="Tidak ada stok ditemukan"
            emptyIcon={<Package className="w-16 h-16" />}
            scrollHeightClass="max-h-[68vh]"
            onRowClick={(stock: any) => setMovementProduct(stock.product || { id: stock.productId })}
          />
        </TooltipProvider>
      </div>

      <StockMobileCards
        stocks={stocks}
        isLoading={isLoading}
        tiers={tiers}
        formatCurrency={formatCurrency}
        onOpenHistory={(stock: any) => setMovementProduct(stock.product || { id: stock.productId })}
      />

      {/* Pagination */}
      {!isLoading && stocks.length > 0 && (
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
            Menampilkan {stocks.length} dari{' '}
            <span className="font-medium tabular-nums">{pagination.total}</span> stok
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

      {/* IGDERP-106: export column picker — active list filters are applied */}
      <Dialog open={exportOpen} onOpenChange={setExportOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Export Stok (CSV)</DialogTitle>
          </DialogHeader>
          <p className="text-xs text-muted-foreground">
            Filter aktif (cabang, pencarian, status, threshold, periode) ikut diterapkan.
          </p>
          <div className="grid grid-cols-2 gap-2 py-2">
            {EXPORT_COLUMNS.map((c) => (
              <label key={c.key} className="flex items-center gap-2 text-sm cursor-pointer">
                <Checkbox
                  checked={exportCols.includes(c.key)}
                  onCheckedChange={() => toggleExportCol(c.key)}
                />
                {c.label}
              </label>
            ))}
          </div>
          <DialogFooter>
            <Button
              variant="outline"
              size="sm"
              onClick={() =>
                setExportCols(
                  exportCols.length === EXPORT_COLUMNS.length ? [] : EXPORT_COLUMNS.map((c) => c.key),
                )
              }
            >
              {exportCols.length === EXPORT_COLUMNS.length ? 'Hapus semua' : 'Pilih semua'}
            </Button>
            <Button size="sm" onClick={handleExport} disabled={!exportCols.length || exporting}>
              {exporting ? 'Mengekspor...' : `Export (${exportCols.length})`}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* IGDERP-90: per-product movement history (replaces the dedicated page) */}
      <ProductMovementModal
        product={movementProduct}
        open={!!movementProduct}
        onClose={() => setMovementProduct(null)}
      />
    </div>
  );
}
