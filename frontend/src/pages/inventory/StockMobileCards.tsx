import { Link } from 'react-router-dom';
import { Package } from 'lucide-react';
import { StatusDot } from '@/components/shared';
import { rank1Tier, tierPriceValue, type Tier } from './StockList';

interface StockMobileCardsProps {
  stocks: any[];
  isLoading: boolean;
  tiers: Tier[];
  formatCurrency: (amount: number) => string;
  onOpenHistory: (stock: any) => void;
  canViewHistory?: boolean;
  canEditProduct?: boolean;
  showWarehouseBreakdown?: boolean;
  emptyMessage?: string;
}

/**
 * Mobile card list for Manajemen Stok (<lg), aligned with the 11-column
 * desktop table. Row/card clicks no longer open history; actions are explicit
 * and permission-gated (product edit + movement history).
 */
export function StockMobileCards({
  stocks,
  isLoading,
  tiers,
  formatCurrency,
  onOpenHistory,
  canViewHistory = false,
  canEditProduct = false,
  showWarehouseBreakdown = false,
  emptyMessage = 'Tidak ada stok ditemukan',
}: StockMobileCardsProps) {
  if (isLoading) {
    return (
      <div className="space-y-3 lg:hidden" aria-label="Memuat stok">
        {[0, 1, 2].map((i) => (
          <div
            key={i}
            className="animate-pulse rounded-xl border border-gray-200 bg-white p-4 dark:border-gray-700 dark:bg-gray-900"
          >
            <div className="mb-2 h-4 w-2/3 rounded bg-gray-200 dark:bg-gray-700" />
            <div className="h-3 w-1/3 rounded bg-gray-200 dark:bg-gray-700" />
            <div className="mt-3 h-4 w-1/4 rounded bg-gray-200 dark:bg-gray-700" />
          </div>
        ))}
      </div>
    );
  }

  if (stocks.length === 0) {
    return (
      <div className="flex flex-col items-center gap-2 rounded-xl border border-gray-200 bg-white px-4 py-10 text-center dark:border-gray-700 dark:bg-gray-900 lg:hidden">
        <Package className="h-12 w-12 text-gray-300 dark:text-gray-600" />
        <p className="text-sm font-medium text-gray-600 dark:text-gray-300">{emptyMessage}</p>
      </div>
    );
  }

  return (
    <div className="space-y-3 lg:hidden">
      {stocks.map((stock: any) => {
        const quantityAvailable = Number(stock.quantityAvailable ?? 0);
        const minStock = Number(stock.minStock ?? stock.product?.minStock ?? 0);
        const isLow = stock.stockStatus
          ? stock.stockStatus === 'low'
          : minStock > 0 && quantityAvailable > 0 && quantityAvailable <= minStock;
        const regular = Number(stock.product?.sellingPrice || 0);
        const rank1 = rank1Tier(tiers);
        const productId = stock.product?.id || stock.productId;
        const productName = stock.product?.name || '-';
        const breakdown = Array.isArray(stock.warehouseBreakdown)
          ? stock.warehouseBreakdown
          : [];
        const unitName = stock.product?.unit?.name || '-';
        const metaRows = [
          ['Barcode', stock.product?.barcode || '-'],
          ['Kategori', stock.product?.category?.name || '-'],
          ['Grade', stock.product?.productGrade?.name || stock.product?.grade || '-'],
          ['Merek', stock.product?.brand?.name || '-'],
          ['Warna', stock.product?.color?.name || '-'],
          ['Satuan', unitName],
          [
            'Umur',
            stock.product?.umurHari === null || stock.product?.umurHari === undefined
              ? '-'
              : `${stock.product.umurHari} hari`,
          ],
          [
            'Usia',
            stock.product?.usiaHari === null || stock.product?.usiaHari === undefined
              ? '-'
              : `${stock.product.usiaHari} hari`,
          ],
        ];
        return (
          <article
            key={stock.id}
            className="min-w-0 rounded-xl border border-gray-200 bg-white p-4 shadow-sm dark:border-gray-700 dark:bg-gray-900"
          >
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border bg-muted text-muted-foreground">
                <Package className="h-5 w-5" />
              </div>
              <div className="min-w-0 flex-1">
                {canEditProduct && productId ? (
                  <Link
                    to={`/products/${productId}/edit`}
                    className="block truncate text-[15px] font-medium text-foreground hover:text-primary-600 hover:underline dark:hover:text-primary-400"
                  >
                    {productName}
                  </Link>
                ) : (
                  <div className="truncate text-[15px] font-medium text-foreground">
                    {productName}
                  </div>
                )}
                <div className="mt-0.5 truncate font-mono text-xs text-muted-foreground">
                  {stock.product?.barcode || '-'}
                </div>
              </div>
              <div className="shrink-0 text-right">
                <div className="font-medium tabular-nums text-green-600 dark:text-green-400">
                  {formatCurrency(regular)}
                </div>
                {rank1 && (
                  <div className="text-xs tabular-nums text-red-600 dark:text-red-400">
                    <span className="text-muted-foreground">Silver: </span>
                    {formatCurrency(tierPriceValue(rank1, regular, stock.product?.memberPricing))}
                  </div>
                )}
              </div>
            </div>

            <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-2 text-sm">
                <span className="shrink-0 whitespace-nowrap text-muted-foreground">Stok:</span>
                <span
                  className={`font-mono font-medium tabular-nums ${
                    isLow ? 'text-red-600 dark:text-red-400' : 'text-foreground'
                  }`}
                >
                  {quantityAvailable} {unitName !== '-' ? unitName : 'pcs'}
                </span>
                {isLow && <StatusDot tone="bad">Rendah</StatusDot>}
              </div>
              {canViewHistory && (
                <button
                  type="button"
                  onClick={() => onOpenHistory(stock)}
                  className="shrink-0 text-sm font-medium text-primary-600 hover:underline dark:text-primary-400"
                >
                  Lihat Historis
                </button>
              )}
            </div>

            {showWarehouseBreakdown && breakdown.length > 0 && (
              <div className="mt-2 space-y-1 rounded-lg border border-gray-100 bg-muted/40 p-2 text-xs dark:border-gray-800">
                <div className="font-medium text-muted-foreground">Stok per gudang</div>
                {breakdown.map((row: any) => (
                  <div
                    key={row.warehouseId || `${row.warehouseName}-${row.branchName}`}
                    className="flex items-center justify-between gap-2"
                  >
                    <span className="truncate text-muted-foreground">
                      {row.warehouseName || '-'}
                      {row.branchName && row.branchName !== row.warehouseName
                        ? ` (${row.branchName})`
                        : ''}
                    </span>
                    <span className="shrink-0 font-semibold tabular-nums">
                      {row.available ?? 0}
                    </span>
                  </div>
                ))}
              </div>
            )}

            <div className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1 text-xs tabular-nums text-muted-foreground">
              {metaRows.map(([label, value]) => (
                <div key={label} className="min-w-0 flex gap-1">
                  <span className="shrink-0">{label}:</span>
                  <span className="truncate font-medium text-foreground">{value}</span>
                </div>
              ))}
            </div>
          </article>
        );
      })}
    </div>
  );
}
