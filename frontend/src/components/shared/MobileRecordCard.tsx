import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

export interface MobileCardMeta {
  label: string;
  value: ReactNode;
}

export interface MobileRecordCardProps {
  /** Icon or initial-avatar box on the left (h-10 w-10 treatment applied). */
  icon?: ReactNode;
  title: ReactNode;
  subtitle?: ReactNode;
  /** Status badge rendered top-right (e.g. StatusDot). */
  status?: ReactNode;
  /** Label/value rows under the header (e.g. Total SKU, Total Stok). */
  meta?: MobileCardMeta[];
  /** Icon action buttons rendered bottom-left. */
  actions?: ReactNode;
  /** Small trailing line rendered bottom-right (e.g. updated timestamp). */
  footer?: ReactNode;
  className?: string;
}

/**
 * Reusable mobile record card — the Stitch "Manajemen" list anatomy shared
 * by every master-data list on small screens: icon + title/subtitle + status
 * on top, compact label/value meta rows, icon actions, optional footer.
 * Light + dark themes. Callers render it only below lg (the desktop
 * DataTable stays untouched) — see MobileRecordCards.
 */
export function MobileRecordCard({
  icon,
  title,
  subtitle,
  status,
  meta,
  actions,
  footer,
  className,
}: MobileRecordCardProps) {
  return (
    <article
      className={cn(
        'min-w-0 rounded-xl border border-gray-200 bg-white p-4 shadow-sm dark:border-gray-700 dark:bg-gray-900',
        className,
      )}
    >
      <div className="flex items-start gap-3">
        {icon && (
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border bg-muted text-sm font-medium text-muted-foreground">
            {icon}
          </div>
        )}
        <div className="min-w-0 flex-1">
          <div className="truncate text-[15px] font-medium text-foreground">{title}</div>
          {subtitle && (
            <div className="mt-0.5 truncate font-mono text-xs text-muted-foreground">{subtitle}</div>
          )}
        </div>
        {status && <div className="shrink-0">{status}</div>}
      </div>
      {meta && meta.length > 0 && (
        <div className="mt-3 space-y-1.5">
          {meta.map((m) => (
            <div key={m.label} className="flex items-center justify-between gap-2 text-sm">
              <span className="shrink-0 text-muted-foreground">{m.label}</span>
              <div className="min-w-0 truncate text-right font-medium tabular-nums text-foreground">
                {m.value}
              </div>
            </div>
          ))}
        </div>
      )}
      {(actions || footer) && (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
          {actions ? <div className="flex items-center gap-2">{actions}</div> : <span />}
          {footer && <div className="text-xs tabular-nums text-muted-foreground">{footer}</div>}
        </div>
      )}
    </article>
  );
}

export interface MobileRecordCardsProps<T> {
  data: T[];
  keyExtractor: (item: T) => string | number;
  isLoading?: boolean;
  emptyMessage?: string;
  emptyIcon?: ReactNode;
  renderCard: (item: T) => ReactNode;
  className?: string;
}

/**
 * List wrapper: loading skeletons, empty state, then one MobileRecordCard
 * per row via renderCard. The wrapper carries `lg:hidden` by default so the
 * desktop DataTable (wrapped `hidden lg:block` by the page) takes over at lg.
 */
export function MobileRecordCards<T>({
  data,
  keyExtractor,
  isLoading,
  emptyMessage = 'Tidak ada data ditemukan',
  emptyIcon,
  renderCard,
  className,
}: MobileRecordCardsProps<T>) {
  if (isLoading) {
    return (
      <div className={cn('space-y-3 lg:hidden', className)} aria-label="Memuat data">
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

  if (data.length === 0) {
    return (
      <div
        className={cn(
          'flex flex-col items-center gap-2 rounded-xl border border-gray-200 bg-white px-4 py-10 text-center dark:border-gray-700 dark:bg-gray-900 lg:hidden',
          className,
        )}
      >
        {emptyIcon}
        <p className="text-sm font-medium text-gray-600 dark:text-gray-300">{emptyMessage}</p>
      </div>
    );
  }

  return (
    <div className={cn('space-y-3 lg:hidden', className)}>
      {data.map((item) => (
        <div key={keyExtractor(item)} className="min-w-0">
          {renderCard(item)}
        </div>
      ))}
    </div>
  );
}
