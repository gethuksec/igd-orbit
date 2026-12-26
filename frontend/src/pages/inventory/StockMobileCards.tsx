import { Package } from 'lucide-react';
import { StatusDot } from '@/components/shared';
import { rank1Tier, tierPriceValue, type Tier } from './StockList';

interface StockMobileCardsProps {
  stocks: any[];
  isLoading: boolean;
  tiers: Tier[];
  formatCurrency: (amount: number) => string;
  onOpenHistory: (stock: any) => void;
  emptyMessage?: string;
}

/**
 * Mobile card list for Manajemen Stok (<lg). Mirrors ProductMobileCards'
 * 3-row card anatomy: product identity + prices, stock + history action,
 * and compact branch/age/sales metadata. Tapping the card or the action
 * opens the same movement history modal as the desktop row.
 */
export function StockMobileCards({
  stocks,
  isLoading,
  tiers,
  formatCurrency,
  onOpenHistory,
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
        const minStock = Number(stock.minStock ?? 0);
        const isLow = quantityAvailable < minStock;
        const regular = Number(stock.product?.sellingPrice || 0);
        const rank1 = rank1Tier(tiers);
        const branchName = stock.branch?.name || '-';
        const ageDays = stock.ageDays;
        return (
          <article
            key={stock.id}
            onClick={() => onOpenHistory(stock)}
            className="min-w-0 cursor-pointer rounded-xl border border-gray-200 bg-white p-4 shadow-sm dark:border-gray-700 dark:bg-gray-900"
          >
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border bg-muted text-muted-foreground">
                <Package className="h-5 w-5" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="truncate text-[15px] font-medium text-foreground">
                  {stock.product?.name || '-'}
                </div>
                <div className="mt-0.5 truncate font-mono text-xs text-muted-foreground">
                  {stock.product?.sku || stock.product?.barcode || '-'}
                </div>
              </div>
              <div className="shrink-0 text-right">
                <div className="font-medium tabular-nums text-green-600 dark:text-green-400">
                  {formatCurrency(regular)}
                </div>
                {rank1 && (
                  <div className="text-xs tabular-nums text-red-600 dark:text-red-400">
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
                  {quantityAvailable} pcs
                </span>
                {isLow && <StatusDot tone="bad">Rendah</StatusDot>}
              </div>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onOpenHistory(stock);
                }}
                className="shrink-0 text-sm font-medium text-primary-600 hover:underline dark:text-primary-400"
              >
                Lihat Riwayat
              </button>
            </div>

            <div className="mt-2 text-xs tabular-nums text-muted-foreground">
              {branchName} · Umur {ageDays != null ? `${ageDays} hari` : '-'} · Terjual{' '}
              {Number(stock.soldQty ?? 0)} unit ({formatCurrency(Number(stock.soldAmount || 0))})
            </div>
          </article>
        );
      })}
    </div>
  );
}
