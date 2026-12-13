import { Link } from 'react-router-dom';
import { Package, Edit, Trash2 } from 'lucide-react';
import { StatusDot } from '@/components/shared';
import { formatDateTimeId } from '@/lib/utils';

interface ProductMobileCardsProps {
  products: any[];
  isLoading: boolean;
  formatCurrency: (amount: number) => string;
  onDelete: (id: string, name: string) => void;
  emptyMessage?: string;
}

/**
 * Phase A (mobile list cards): card rendering of the product list for
 * viewports below lg. Mirrors the Stitch "Manajemen Produk" mobile design —
 * icon + name/SKU, green selling price, red cost reference, total stock,
 * and the same view/edit/delete actions as the desktop DataTable.
 * Desktop table is untouched; this component only renders on <lg.
 */
export function ProductMobileCards({
  products,
  isLoading,
  formatCurrency,
  onDelete,
  emptyMessage = 'Tidak ada produk ditemukan',
}: ProductMobileCardsProps) {
  if (isLoading) {
    return (
      <div className="space-y-3 lg:hidden" aria-label="Memuat produk">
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

  if (products.length === 0) {
    return (
      <div className="flex flex-col items-center gap-2 rounded-xl border border-gray-200 bg-white px-4 py-10 text-center dark:border-gray-700 dark:bg-gray-900 lg:hidden">
        <Package className="h-12 w-12 text-gray-300 dark:text-gray-600" />
        <p className="text-sm font-medium text-gray-600 dark:text-gray-300">{emptyMessage}</p>
      </div>
    );
  }

  return (
    <div className="space-y-3 lg:hidden">
      {products.map((product: any) => {
        const totalStock = product.totalStock ?? 0;
        const isLow = totalStock < (product.minStock ?? 0);
        return (
          <article
            key={product.id}
            className="min-w-0 rounded-xl border border-gray-200 bg-white p-4 shadow-sm dark:border-gray-700 dark:bg-gray-900"
          >
            <div className="flex items-start gap-3">
              <Link
                to={`/products/${product.id}`}
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border bg-muted text-muted-foreground"
                aria-label={`Lihat ${product.name}`}
              >
                <Package className="h-5 w-5" />
              </Link>
              <div className="min-w-0 flex-1">
                <Link
                  to={`/products/${product.id}`}
                  className="block truncate text-[15px] font-medium text-foreground"
                >
                  {product.name}
                </Link>
                <div className="mt-0.5 truncate font-mono text-xs text-muted-foreground">
                  {product.sku || product.barcode || '-'}
                </div>
              </div>
              <div className="shrink-0 text-right">
                <div className="font-medium tabular-nums text-green-600 dark:text-green-400">
                  {formatCurrency(product.sellingPrice || 0)}
                </div>
                <div className="text-xs tabular-nums text-red-600 dark:text-red-400">
                  {formatCurrency(product.costPrice || 0)}
                </div>
              </div>
            </div>
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-2 text-sm">
                <span className="shrink-0 whitespace-nowrap text-muted-foreground">Total stok:</span>
                <span
                  className={`font-mono font-medium tabular-nums ${
                    isLow ? 'text-red-600 dark:text-red-400' : 'text-foreground'
                  }`}
                >
                  {totalStock} pcs
                </span>
                {isLow && <StatusDot tone="bad">Rendah</StatusDot>}
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <Link
                  to={`/products/${product.id}`}
                  className="text-sm font-medium text-primary-600 hover:underline dark:text-primary-400"
                >
                  Lihat Detail
                </Link>
                <Link
                  to={`/products/${product.id}/edit`}
                  title="Edit"
                  aria-label={`Edit ${product.name}`}
                  className="inline-flex h-8 w-8 items-center justify-center rounded-lg border text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                >
                  <Edit className="h-4 w-4" />
                </Link>
                <button
                  type="button"
                  title="Hapus"
                  aria-label={`Hapus ${product.name}`}
                  onClick={() => onDelete(product.id, product.name)}
                  className="inline-flex h-8 w-8 items-center justify-center rounded-lg border text-muted-foreground transition-colors hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950 dark:hover:text-red-400"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            </div>
            <div className="mt-2 text-xs tabular-nums text-muted-foreground">
              {formatDateTimeId(product.updatedAt)}
            </div>
          </article>
        );
      })}
    </div>
  );
}
