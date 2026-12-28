import type { ReactNode } from 'react';
import { Badge } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';
import { cn } from '@/lib/utils';
import type { MetricDataset } from '@/services/outlet-targets.service';
import {
  INDONESIAN_MONTHS,
  formatPercent,
  formatSignedPercent,
} from '@/utils/format';
import {
  capaianTone,
  deltaTone,
  formatMetricVal,
} from './outlet-target-format';

export interface MonthlySummaryCardsProps {
  metric: 'omzet' | 'transaksi' | 'customer';
  dataset: MetricDataset;
  year: number;
  prevYear: number;
}

function resolveRefMonth(year: number): number {
  const currentYear = new Date().getFullYear();
  if (year !== currentYear) return 12;
  const wib = new Date(Date.now() + 7 * 60 * 60 * 1000);
  return wib.getUTCMonth() + 1;
}

function HeaderBadge({ children }: { children: ReactNode }) {
  return (
    <Badge
      variant="outline"
      className="whitespace-nowrap rounded-md border-border bg-muted px-2 py-0.5 font-mono text-xs font-normal tabular-nums text-muted-foreground"
    >
      {children}
    </Badge>
  );
}

function MetricBlock({
  label,
  value,
  valueClassName,
}: {
  label: ReactNode;
  value: ReactNode;
  valueClassName?: string;
}) {
  return (
    <div className="min-w-0">
      <p className="text-xs leading-tight text-muted-foreground">{label}</p>
      <div
        className={cn(
          'mt-0.5 font-mono text-xs leading-4 tabular-nums',
          valueClassName ?? 'font-medium text-foreground',
        )}
      >
        {value}
      </div>
    </div>
  );
}

function PairRow({
  label,
  prev,
  target,
}: {
  label: string;
  prev: string;
  target: string;
}) {
  return (
    <div className="flex items-baseline justify-between gap-2">
      <span className="shrink-0 text-xs text-muted-foreground">{label}</span>
      <span className="flex min-w-0 flex-wrap items-baseline justify-end gap-x-1 gap-y-0.5 font-mono text-[11px] leading-4 tracking-tight tabular-nums">
        <span className="whitespace-nowrap text-muted-foreground">{prev}</span>
        <span className="text-muted-foreground" aria-hidden="true">
          ·
        </span>
        <span className="whitespace-nowrap font-semibold text-foreground">
          {target}
        </span>
      </span>
    </div>
  );
}

export function MonthlySummaryCards({
  metric,
  dataset,
  year,
  prevYear,
}: MonthlySummaryCardsProps) {
  const isRp = metric === 'omzet';
  const { ytd, momMtd, runRate } = dataset;

  const prevLabel =
    metric === 'omzet'
      ? `Omzet ${prevYear}`
      : metric === 'transaksi'
        ? `Transaksi ${prevYear}`
        : `Customer ${prevYear}`;

  const refMonth = resolveRefMonth(year);
  const refBulan = INDONESIAN_MONTHS[refMonth - 1] ?? '';
  const prevBulan =
    refMonth === 1
      ? INDONESIAN_MONTHS[11]
      : (INDONESIAN_MONTHS[refMonth - 2] ?? '');

  return (
    <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
      {/* Card 1: YTD */}
      <Card className="flex min-w-0 flex-col gap-3 rounded-xl border border-border bg-card p-4 shadow-sm">
        <div className="flex items-center justify-between gap-2 border-b border-border pb-2.5">
          <h3 className="whitespace-nowrap text-sm font-semibold text-foreground">
            YTD
          </h3>
          <HeaderBadge>
            Kontribusi {formatPercent(runRate.kontribusiTotal, 2)}
          </HeaderBadge>
        </div>
        <div className="grid grid-cols-2 gap-x-3 gap-y-2.5">
          <MetricBlock
            label={prevLabel}
            value={formatMetricVal(ytd.prev, isRp)}
            valueClassName="font-medium text-muted-foreground"
          />
          <MetricBlock
            label={`Target ${year}`}
            value={formatMetricVal(ytd.target, isRp)}
            valueClassName="font-semibold text-foreground"
          />
          <MetricBlock
            label="Realisasi"
            value={formatMetricVal(ytd.realisasi, isRp)}
            valueClassName="font-bold text-primary"
          />
          <MetricBlock
            label="Pencapaian · Grow"
            value={
              <>
                <span className={capaianTone(ytd.pencapaian)}>
                  {formatPercent(ytd.pencapaian, 1)}
                </span>
                <span className="text-muted-foreground"> · </span>
                <span className={deltaTone(ytd.grow)}>
                  {formatSignedPercent(ytd.grow, 1)}
                </span>
              </>
            }
            valueClassName="font-semibold text-foreground"
          />
        </div>
      </Card>

      {/* Card 2: MoM & MTD */}
      <Card className="flex min-w-0 flex-col gap-3 rounded-xl border border-border bg-card p-4 shadow-sm">
        <div className="flex items-center justify-between gap-2 border-b border-border pb-2.5">
          <h3 className="whitespace-nowrap text-sm font-semibold text-foreground">
            MoM &amp; MTD
          </h3>
          <HeaderBadge>MoM {formatPercent(momMtd.momPct, 2)}</HeaderBadge>
        </div>
        <div className="grid grid-cols-2 gap-x-3 gap-y-2.5">
          <MetricBlock
            label={`MoM Sebelumnya (${prevBulan})`}
            value={formatMetricVal(momMtd.momPrev, isRp)}
            valueClassName="font-medium text-muted-foreground"
          />
          <MetricBlock
            label={`MoM Berjalan (${refBulan})`}
            value={formatMetricVal(momMtd.momCurr, isRp)}
            valueClassName="font-semibold text-foreground"
          />
          <MetricBlock
            label="Difference"
            value={formatMetricVal(momMtd.difference, isRp)}
            valueClassName={cn('font-semibold', deltaTone(momMtd.difference))}
          />
          <MetricBlock
            label="MTD · MTD Value"
            value={
              <>
                <span className={capaianTone(momMtd.mtd)}>
                  {formatPercent(momMtd.mtd, 2)}
                </span>
                <span
                  className={cn(
                    'block font-semibold',
                    deltaTone(momMtd.mtdValue),
                  )}
                >
                  {formatMetricVal(momMtd.mtdValue, isRp)}
                </span>
              </>
            }
            valueClassName="font-semibold text-foreground"
          />
        </div>
      </Card>

      {/* Card 3: Anual · Month · Daily */}
      <Card className="flex min-w-0 flex-col gap-3 rounded-xl border border-border bg-card p-4 shadow-sm">
        <div className="flex items-center justify-between gap-2 border-b border-border pb-2.5">
          <h3 className="whitespace-nowrap text-sm font-semibold text-foreground">
            Anual · Month · Daily
          </h3>
          <HeaderBadge>
            {metric === 'omzet'
              ? `Forecast ${formatPercent(runRate.forecast, 2)}`
              : `Kontribusi ${formatPercent(runRate.kontribusiTotal, 2)}`}
          </HeaderBadge>
        </div>
        <div className="flex flex-col gap-1.5">
          <PairRow
            label="Anual"
            prev={formatMetricVal(runRate.anualPrev, isRp)}
            target={formatMetricVal(runRate.anualTarget, isRp)}
          />
          <PairRow
            label="Month"
            prev={formatMetricVal(runRate.monthPrev, isRp)}
            target={formatMetricVal(runRate.monthTarget, isRp)}
          />
          <PairRow
            label="Daily"
            prev={formatMetricVal(runRate.dailyPrev, isRp)}
            target={formatMetricVal(runRate.dailyTarget, isRp)}
          />
        </div>
        <div className="mt-auto flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-t border-border pt-2.5">
          <span className="whitespace-nowrap">
            <span className="text-xs text-muted-foreground">Daily Avg: </span>
            <span className="font-mono text-xs font-semibold tabular-nums text-primary">
              {formatMetricVal(runRate.dailyAvg, isRp)}
            </span>
          </span>
          {metric === 'omzet' && (
            <span className="whitespace-nowrap">
              <span className="text-xs text-muted-foreground">Trx Avg: </span>
              <span className="font-mono text-xs font-semibold tabular-nums text-primary">
                {formatMetricVal(runRate.trxAvg, true)}
              </span>
            </span>
          )}
        </div>
      </Card>
    </div>
  );
}

export default MonthlySummaryCards;
