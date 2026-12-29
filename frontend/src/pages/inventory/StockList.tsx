import { useState, useEffect, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Package, Barcode, CheckCircle2, Download, X } from 'lucide-react';
import { api } from '../../services/api';
import { useBranchFilter } from '@/components/branch/BranchFilter';
import { BreadcrumbHeader, DataTable, FilterToolbar, RowsPerPageSelect, StatusDot } from '@/components/shared';
import type { Column } from '@/components/shared';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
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
import { usePermissions } from '@/hooks/usePermissions';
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
  { key: 'memberPrice', label: 'Harga Member (rank 1)' },
  { key: 'category', label: 'Kategori' },
  { key: 'grade', label: 'Grade' },
  { key: 'brand', label: 'Merek' },
  { key: 'color', label: 'Warna' },
  { key: 'umurHari', label: 'Umur (hari)' },
  { key: 'usiaHari', label: 'Usia (hari)' },
  { key: 'unit', label: 'Satuan' },
  { key: 'ageDays', label: 'Umur Stok (hari)' },
  { key: 'soldQty', label: 'Total Terjual (Unit)' },
  { key: 'soldAmount', label: 'Total Terjual (Rp)' },
];

// Feedback Stok: show User/base price + Silver tier price ONLY (no Modal /
// Modal Purata or extra tier rows).
function TierPriceCell({
  regular,
  tiers,
  memberPricing,
}: {
  regular: number;
  tiers: Tier[];
  memberPricing?: Record<string, any> | null;
}) {
  const ranked = rankTiers(tiers);
  const silver = ranked[1] ?? ranked[0];
  return (
    <div className="w-fit ml-auto text-right">
      <div className="text-sm font-semibold text-foreground">{formatCurrency(regular)}</div>
      {silver && (
        <div className="text-[11px] leading-5 text-muted-foreground flex items-center justify-end gap-1.5">
          <span>{silver.code?.toUpperCase() === 'SILVER' ? 'Silver' : silver.name}</span>
          <span
            className="font-semibold text-red-600 dark:text-red-400 font-mono"
            data-testid={`tier-price-${silver.id}`}
          >
            {formatCurrency(tierPriceValue(silver, regular, memberPricing))}
          </span>
        </div>
      )}
    </div>
  );
}

function StockQtyCell({
  stock,
  showBreakdown,
  canViewHistory,
  onOpenHistory,
}: {
  stock: any;
  showBreakdown: boolean;
  canViewHistory: boolean;
  onOpenHistory: (stock: any) => void;
}) {
  const qty = Number(stock.quantityAvailable || 0);
  const minStock = Number(stock.minStock ?? stock.product?.minStock ?? 0);
  const isLow = stock.stockStatus
    ? stock.stockStatus === 'low'
    : minStock > 0 && qty > 0 && qty <= minStock;
  const toneClass = isLow ? 'text-red-600 dark:text-red-400' : 'text-foreground';
  const breakdown = Array.isArray(stock.warehouseBreakdown) ? stock.warehouseBreakdown : [];

  const qtyNode = canViewHistory ? (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        onOpenHistory(stock);
      }}
      className={`text-base font-bold underline decoration-dotted underline-offset-4 cursor-pointer ${toneClass}`}
      title="Lihat historis produk"
    >
      {qty}
    </button>
  ) : (
    <span className={`text-base font-bold ${toneClass}`}>{qty}</span>
  );

  const content = (
    <div className="flex items-center gap-2 w-fit">
      {qtyNode}
      {isLow && <StatusDot tone="bad">Rendah</StatusDot>}
    </div>
  );

  if (!showBreakdown) return content;

  return (
    <TooltipProvider delayDuration={0}>
      <Tooltip>
        <TooltipTrigger asChild>{content}</TooltipTrigger>
        <TooltipContent
          side="bottom"
          align="start"
          sideOffset={8}
          className="bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 shadow-lg rounded-lg p-3 text-gray-900 dark:text-gray-100 text-xs"
        >
          <div className="space-y-1 min-w-[220px]">
            <div className="text-xs font-semibold mb-1">Stok per gudang</div>
            {breakdown.length ? (
              breakdown.map((row: any) => {
                const warehouseName = row.warehouseName || '-';
                const branchLabel = row.branchName;
                return (
                  <div
                    key={row.warehouseId || `${warehouseName}-${branchLabel}`}
                    className="flex items-center justify-between gap-4 text-xs"
                  >
                    <span className="text-muted-foreground">
                      {warehouseName}
                      {branchLabel && branchLabel !== warehouseName && (
                        <span className="ml-1 opacity-70">({branchLabel})</span>
                      )}
                    </span>
                    <span className="font-bold tabular-nums">{row.available ?? 0}</span>
                  </div>
                );
              })
            ) : (
              <div className="text-xs text-muted-foreground">Tidak ada data gudang</div>
            )}
          </div>
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}

function KpiCard({
  icon,
  label,
  value,
  subtitle,
}: {
  icon: ReactNode;
  label: string;
  value: string | number;
  subtitle?: string;
}) {
  return (
    <Card>
      <CardContent className="flex items-center gap-3 p-4">
        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground">
          {icon}
        </div>
        <div className="min-w-0">
          <p className="text-xs text-muted-foreground">{label}</p>
          <p className="font-mono text-xl font-semibold tabular-nums leading-tight">{value}</p>
          {subtitle && <p className="truncate text-[11px] text-muted-foreground">{subtitle}</p>}
        </div>
      </CardContent>
    </Card>
  );
}

export default function StockList() {
  const [searchTerm, setSearchTerm] = useState('');
  const [page, setPage] = useState(1);
  // IGDERP-88: cabang + threshold live in the filter popup (not inline).
  // stockStatus doubles as the IGDERP-104 drill-down target.
  const { branchId: defaultBranchId, branches } = useBranchFilter({ scope: 'sales' });
  const [popupBranchId, setPopupBranchId] = useState(defaultBranchId);
  const [hideZero, setHideZero] = useState(false);
  const [stockStatus, setStockStatus] = useState<string | undefined>(undefined);
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  // IGDERP-90: per-product movement modal (permission-gated from Stok cell)
  const [movementProduct, setMovementProduct] = useState<any | null>(null);
  // IGDERP-106 export column popup
  const [exportOpen, setExportOpen] = useState(false);
  const [exportCols, setExportCols] = useState<string[]>(EXPORT_COLUMNS.map((c) => c.key));
  const [exporting, setExporting] = useState(false);
  const [limit, setLimit] = useState<10 | 20 | 50 | 100>(20);
  const { hasPermission } = usePermissions();
  const canEditProduct =
    hasPermission('master_data.product.edit') || hasPermission('master_data.product.manage');
  const canViewHistory = hasPermission('inventory.history.view');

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
  const summary =
    data?.meta?.summary || { totalProducts: 0, totalSku: 0, activeCount: 0 };
  const tiers: Tier[] = (data?.meta?.tiers || []).filter((t: Tier) => t.isActive !== false);
  const accessibleWarehouseCount = Number(data?.meta?.accessibleWarehouseCount || 0);
  const showWarehouseBreakdown = accessibleWarehouseCount > 1 || branches.length > 1;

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
      key: 'barcode',
      header: 'Barcode',
      cell: (stock) => (
        <span className="font-mono text-[13px] tabular-nums text-foreground">
          {stock.product?.barcode || '-'}
        </span>
      ),
    },
    {
      key: 'product',
      header: 'Produk',
      stickyLeft: true,
      frozenWidth: 280,
      cell: (stock) => {
        const productId = stock.product?.id || stock.productId;
        const productName = stock.product?.name || '-';
        const nameNode =
          canEditProduct && productId ? (
            <Link
              to={`/products/${productId}/edit`}
              className="block truncate text-sm font-semibold text-foreground hover:text-primary-600 dark:hover:text-primary-400 hover:underline"
            >
              {productName}
            </Link>
          ) : (
            <span className="block truncate text-sm font-semibold text-foreground">
              {productName}
            </span>
          );
        return (
          <div className="min-w-0 max-w-[240px]">
            <Tooltip>
              <TooltipTrigger asChild>{nameNode}</TooltipTrigger>
              <TooltipContent
                side="bottom"
                align="start"
                sideOffset={8}
                className="bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 shadow-lg rounded-lg p-3 text-gray-900 dark:text-gray-100 text-xs whitespace-normal break-words max-w-[280px] pointer-events-none"
              >
                <p className="font-semibold text-sm">{productName}</p>
              </TooltipContent>
            </Tooltip>
          </div>
        );
      },
    },
    {
      key: 'price',
      header: 'Harga',
      headerClassName: 'text-right',
      className: 'text-right',
      cell: (stock) => (
        <TierPriceCell
          regular={Number(stock.product?.sellingPrice || 0)}
          tiers={tiers}
          memberPricing={stock.product?.memberPricing}
        />
      ),
    },
    {
      key: 'available',
      header: 'Stok',
      cell: (stock) => (
        <StockQtyCell
          stock={stock}
          showBreakdown={showWarehouseBreakdown}
          canViewHistory={canViewHistory}
          onOpenHistory={(row) => setMovementProduct(row.product || { id: row.productId })}
        />
      ),
    },
    {
      key: 'category',
      header: 'Kategori',
      cell: (stock) => (
        <div className="text-sm text-foreground">{stock.product?.category?.name || '-'}</div>
      ),
    },
    {
      key: 'grade',
      header: 'Grade',
      cell: (stock) => (
        <div className="text-sm text-foreground">
          {stock.product?.productGrade?.name || stock.product?.grade || '-'}
        </div>
      ),
    },
    {
      key: 'brand',
      header: 'Merek',
      cell: (stock) => (
        <div className="text-sm text-foreground">{stock.product?.brand?.name || '-'}</div>
      ),
    },
    {
      key: 'color',
      header: 'Warna',
      cell: (stock) => (
        <div className="text-sm text-foreground">{stock.product?.color?.name || '-'}</div>
      ),
    },
    {
      key: 'umur',
      header: 'Umur',
      cell: (stock) => (
        <div className="text-sm text-foreground whitespace-nowrap">
          {stock.product?.umurHari === null || stock.product?.umurHari === undefined
            ? '-'
            : `${stock.product.umurHari} hari`}
        </div>
      ),
    },
    {
      key: 'usia',
      header: 'Usia',
      cell: (stock) => (
        <div className="text-sm text-foreground whitespace-nowrap">
          {stock.product?.usiaHari === null || stock.product?.usiaHari === undefined
            ? '-'
            : `${stock.product.usiaHari} hari`}
        </div>
      ),
    },
    {
      key: 'unit',
      header: 'Satuan',
      cell: (stock) => (
        <div className="text-sm text-foreground">{stock.product?.unit?.name || '-'}</div>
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

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <KpiCard
          icon={<Package className="h-4 w-4" />}
          label="Total Produk"
          value={isLoading ? '-' : summary.totalProducts ?? pagination.total}
          subtitle="Produk unik sesuai filter"
        />
        <KpiCard
          icon={<Barcode className="h-4 w-4" />}
          label="Total SKU"
          value={isLoading ? '-' : summary.totalSku ?? 0}
          subtitle="SKU unik"
        />
        <KpiCard
          icon={<CheckCircle2 className="h-4 w-4" />}
          label="Produk Aktif"
          value={isLoading ? '-' : summary.activeCount ?? 0}
          subtitle="Produk dengan stok tersedia"
        />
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
          { key: 'date', label: 'Periode Penjualan (Export)', type: 'date-range' },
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
          />
        </TooltipProvider>
      </div>

      <StockMobileCards
        stocks={stocks}
        isLoading={isLoading}
        tiers={tiers}
        formatCurrency={formatCurrency}
        canViewHistory={canViewHistory}
        canEditProduct={canEditProduct}
        showWarehouseBreakdown={showWarehouseBreakdown}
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

      {/* IGDERP-90: per-product movement history (permission-gated from Stok) */}
      <ProductMovementModal
        product={movementProduct}
        open={!!movementProduct}
        onClose={() => setMovementProduct(null)}
      />
    </div>
  );
}
