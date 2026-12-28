import { formatCurrency, formatNumber } from '@/utils/format';

export function capaianTone(pct: number | null): string {
  if (pct === null) return 'text-muted-foreground';
  if (pct >= 100) return 'text-emerald-600 dark:text-emerald-400';
  if (pct >= 85) return 'text-amber-600 dark:text-amber-400';
  return 'text-red-600 dark:text-red-400';
}

export function deltaTone(val: number | null): string {
  if (val === null) return 'text-muted-foreground';
  if (val > 0) return 'text-emerald-600 dark:text-emerald-400';
  if (val < 0) return 'text-red-600 dark:text-red-400';
  return 'text-muted-foreground';
}

export function capaianDotTone(pct: number | null): 'ok' | 'warn' | 'bad' | 'off' {
  if (pct === null) return 'off';
  if (pct >= 100) return 'ok';
  if (pct >= 85) return 'warn';
  return 'bad';
}

export function formatMetricVal(val: number | null | undefined, isRp: boolean): string {
  if (val === null || val === undefined) return '—';
  return isRp ? formatCurrency(Math.round(val)) : formatNumber(Math.round(val));
}
