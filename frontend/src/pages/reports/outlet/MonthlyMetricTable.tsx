import type { ReactNode } from 'react';
import { Badge } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';
import { MobileRecordCard, StatusDot, type MobileCardMeta } from '@/components/shared';
import { cn } from '@/lib/utils';
import type { MetricDataset } from '@/services/outlet-targets.service';
import { formatPercent, formatSignedPercent } from '@/utils/format';
import {
  capaianDotTone,
  capaianTone,
  deltaTone,
  formatMetricVal,
} from './outlet-target-format';

export interface MonthlyMetricTableProps {
  metric: 'omzet' | 'transaksi' | 'customer';
  dataset: MetricDataset;
  year: number;
  prevYear: number;
  streamLabel: string;
}

const STICKY_SHADOW = 'shadow-[4px_0_8px_-4px_rgba(0,0,0,0.12)]';

function MetricLabel(metric: 'omzet' | 'transaksi' | 'customer'): string {
  if (metric === 'omzet') return 'Omzet';
  if (metric === 'transaksi') return 'Transaksi';
  return 'Customer';
}

function ThSticky({ children }: { children: ReactNode }) {
  return (
    <th
      scope="col"
      className={cn(
        'sticky left-0 top-0 z-30 h-12 whitespace-nowrap border-b border-r border-border bg-card px-2.5 text-left text-xs font-medium text-muted-foreground',
        STICKY_SHADOW,
      )}
    >
      {children}
    </th>
  );
}

function ThRight({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <th
      scope="col"
      className={cn(
        'sticky top-0 z-20 h-12 whitespace-nowrap border-b border-border bg-card px-2 text-right text-xs font-medium text-muted-foreground',
        className,
      )}
    >
      {children}
    </th>
  );
}

function TdSticky({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <td
      className={cn(
        'sticky left-0 z-10 whitespace-nowrap border-b border-r border-border bg-card text-left font-medium text-foreground group-hover:bg-muted',
        STICKY_SHADOW,
        className,
      )}
    >
      {children}
    </td>
  );
}

function TdRight({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <td
      className={cn(
        'whitespace-nowrap border-b border-border text-right font-mono tabular-nums',
        className,
      )}
    >
      {children}
    </td>
  );
}

export function MonthlyMetricTable({
  metric,
  dataset,
  year,
  prevYear,
  streamLabel,
}: MonthlyMetricTableProps) {
  const isRp = metric === 'omzet';
  const isCompact = metric === 'omzet';
  const label = MetricLabel(metric);
  const { months, ytd, runRate } = dataset;

  const cellPad = isCompact ? 'px-2' : 'px-4';
  const bodyText = isCompact ? 'text-xs' : 'text-sm';
  const bodyPy = isCompact ? 'py-2.5' : 'py-3';
  const stickyPad = isCompact ? 'px-2.5' : 'px-4';

  const mobileMeta = (row: (typeof months)[number]): MobileCardMeta[] => {
    const meta: MobileCardMeta[] = [
      { label: `${label} ${prevYear}`, value: formatMetricVal(row.prev, isRp) },
      { label: `Target ${year}`, value: formatMetricVal(row.target, isRp) },
      {
        label: 'Realisasi',
        value: (
          <span className="text-primary">
            {formatMetricVal(row.realisasi, isRp)}
          </span>
        ),
      },
      {
        label: 'Grow',
        value: (
          <span className={deltaTone(row.grow)}>
            {formatSignedPercent(row.grow, 1)}
          </span>
        ),
      },
      {
        label: 'Kontribusi',
        value: formatPercent(row.kontribusi, 2),
      },
    ];

    if (metric === 'omzet') {
      meta.push(
        { label: 'VoT', value: formatMetricVal(row.vot, true) },
        {
          label: '% VoT / Compare VoT',
          value: (
            <span className="inline-flex flex-wrap items-center justify-end gap-x-1">
              <span className={deltaTone(row.pctVot)}>
                {formatSignedPercent(row.pctVot, 1)}
              </span>
              <span className="text-muted-foreground" aria-hidden="true">
                ·
              </span>
              <span className={deltaTone(row.compareVot)}>
                {formatMetricVal(row.compareVot, true)}
              </span>
            </span>
          ),
        },
      );
    }

    return meta;
  };

  return (
    <>
      {/* Desktop table */}
      <div className="hidden overflow-x-auto rounded-md border border-border bg-card lg:block">
        <table
          className="w-full border-separate [border-spacing:0] text-sm"
          aria-label={`Rincian Bulanan ${label} (${streamLabel}) · ${year}`}
        >
          <thead className="sticky top-0 z-20 bg-card">
            <tr>
              <ThSticky>Bulan</ThSticky>
              <ThRight className={isCompact ? 'px-2' : 'px-4'}>
                {label} {prevYear}
              </ThRight>
              <ThRight className={isCompact ? 'px-2' : 'px-4'}>
                Kontribusi
              </ThRight>
              <ThRight className={isCompact ? 'px-2' : 'px-4'}>
                Target {year}
              </ThRight>
              <ThRight className={isCompact ? 'px-2' : 'px-4'}>
                Realisasi
              </ThRight>
              <ThRight className={isCompact ? 'px-2' : 'px-4'}>
                Pencapaian
              </ThRight>
              <ThRight className={isCompact ? 'px-2' : 'px-4'}>
                Grow
              </ThRight>
              {metric === 'omzet' && (
                <>
                  <ThRight>VoT</ThRight>
                  <ThRight>% VoT</ThRight>
                  <ThRight className="px-2">Compare VoT</ThRight>
                </>
              )}
            </tr>
          </thead>
          <tbody>
            {months.map((row) => (
              <tr
                key={row.month}
                className="group transition-colors hover:bg-muted/50"
              >
                <TdSticky className={cn(stickyPad, bodyPy, bodyText)}>
                  {row.monthName}
                </TdSticky>
                <TdRight
                  className={cn(cellPad, bodyPy, bodyText, 'text-muted-foreground')}
                >
                  {formatMetricVal(row.prev, isRp)}
                </TdRight>
                <TdRight
                  className={cn(cellPad, bodyPy, bodyText, 'text-muted-foreground')}
                >
                  {formatPercent(row.kontribusi, 2)}
                </TdRight>
                <TdRight
                  className={cn(cellPad, bodyPy, bodyText, 'text-primary')}
                >
                  {formatMetricVal(row.target, isRp)}
                </TdRight>
                <TdRight
                  className={cn(
                    cellPad,
                    bodyPy,
                    bodyText,
                    'font-semibold text-foreground',
                  )}
                >
                  {formatMetricVal(row.realisasi, isRp)}
                </TdRight>
                <TdRight
                  className={cn(
                    cellPad,
                    bodyPy,
                    bodyText,
                    capaianTone(row.pencapaian),
                  )}
                >
                  {formatPercent(row.pencapaian, 1)}
                </TdRight>
                <TdRight
                  className={cn(cellPad, bodyPy, bodyText, deltaTone(row.grow))}
                >
                  {formatSignedPercent(row.grow, 1)}
                </TdRight>
                {metric === 'omzet' && (
                  <>
                    <TdRight
                      className={cn(
                        cellPad,
                        bodyPy,
                        bodyText,
                        'text-muted-foreground',
                      )}
                    >
                      {formatMetricVal(row.vot, true)}
                    </TdRight>
                    <TdRight
                      className={cn(
                        cellPad,
                        bodyPy,
                        bodyText,
                        deltaTone(row.pctVot),
                      )}
                    >
                      {formatSignedPercent(row.pctVot, 1)}
                    </TdRight>
                    <TdRight
                      className={cn(
                        'px-2',
                        bodyPy,
                        bodyText,
                        deltaTone(row.compareVot),
                      )}
                    >
                      {formatMetricVal(row.compareVot, true)}
                    </TdRight>
                  </>
                )}
              </tr>
            ))}

            <tr className="bg-muted/60">
              <td
                className={cn(
                  'sticky left-0 z-10 whitespace-nowrap border-r border-t-2 border-primary border-border bg-muted text-left font-bold text-foreground',
                  STICKY_SHADOW,
                  stickyPad,
                  isCompact ? 'py-3 text-xs' : 'py-3 text-sm',
                )}
              >
                YTD Total
              </td>
              <td
                className={cn(
                  'border-t-2 border-primary bg-muted/60 text-right font-mono font-semibold tabular-nums text-foreground',
                  cellPad,
                  bodyPy,
                  bodyText,
                )}
              >
                {formatMetricVal(ytd.prev, isRp)}
              </td>
              <td
                className={cn(
                  'border-t-2 border-primary bg-muted/60 text-right font-mono font-semibold tabular-nums text-foreground',
                  cellPad,
                  bodyPy,
                  bodyText,
                )}
              >
                {formatPercent(runRate.kontribusiTotal, 2)}
              </td>
              <td
                className={cn(
                  'border-t-2 border-primary bg-muted/60 text-right font-mono font-semibold tabular-nums text-foreground',
                  cellPad,
                  bodyPy,
                  bodyText,
                )}
              >
                {formatMetricVal(ytd.target, isRp)}
              </td>
              <td
                className={cn(
                  'border-t-2 border-primary bg-muted/60 text-right font-mono font-bold tabular-nums text-primary',
                  cellPad,
                  bodyPy,
                  bodyText,
                )}
              >
                {formatMetricVal(ytd.realisasi, isRp)}
              </td>
              <td
                className={cn(
                  'border-t-2 border-primary bg-muted/60 text-right font-mono font-semibold tabular-nums',
                  capaianTone(ytd.pencapaian),
                  cellPad,
                  bodyPy,
                  bodyText,
                )}
              >
                {formatPercent(ytd.pencapaian, 1)}
              </td>
              <td
                className={cn(
                  'border-t-2 border-primary bg-muted/60 text-right font-mono font-semibold tabular-nums',
                  deltaTone(ytd.grow),
                  cellPad,
                  bodyPy,
                  bodyText,
                )}
              >
                {formatSignedPercent(ytd.grow, 1)}
              </td>
              {metric === 'omzet' && (
                <>
                  <td
                    className={cn(
                      'border-t-2 border-primary bg-muted/60 text-right font-mono font-semibold tabular-nums text-muted-foreground',
                      cellPad,
                      bodyPy,
                      bodyText,
                    )}
                  >
                    —
                  </td>
                  <td
                    className={cn(
                      'border-t-2 border-primary bg-muted/60 text-right font-mono font-semibold tabular-nums text-muted-foreground',
                      cellPad,
                      bodyPy,
                      bodyText,
                    )}
                  >
                    —
                  </td>
                  <td
                    className={cn(
                      'border-t-2 border-primary bg-muted/60 px-2 text-right font-mono font-semibold tabular-nums text-muted-foreground',
                      bodyPy,
                      bodyText,
                    )}
                  >
                    —
                  </td>
                </>
              )}
            </tr>
          </tbody>
        </table>
      </div>

      {/* Mobile cards */}
      <div className="space-y-3 lg:hidden">
        <Card className="flex flex-col gap-2.5 rounded-xl border border-border border-l-4 !border-l-primary bg-card p-4 shadow-sm">
          <div className="flex items-center justify-between gap-2 border-b border-border pb-2.5">
            <h3 className="text-sm font-semibold text-foreground">YTD Total</h3>
            <Badge
              variant="outline"
              className="whitespace-nowrap rounded-full border-border bg-muted px-2 py-0.5 font-mono text-[11px] font-semibold tabular-nums text-muted-foreground"
            >
              Kontribusi {formatPercent(runRate.kontribusiTotal, 2)}
            </Badge>
          </div>
          <div className="grid grid-cols-2 gap-x-3 gap-y-2.5">
            <div className="min-w-0">
              <p className="text-xs text-muted-foreground">Prev Year</p>
              <p className="mt-0.5 font-mono text-xs font-medium tabular-nums text-muted-foreground">
                {formatMetricVal(ytd.prev, isRp)}
              </p>
            </div>
            <div className="min-w-0">
              <p className="text-xs text-muted-foreground">Target {year}</p>
              <p className="mt-0.5 font-mono text-xs font-semibold tabular-nums text-foreground">
                {formatMetricVal(ytd.target, isRp)}
              </p>
            </div>
            <div className="min-w-0">
              <p className="text-xs text-muted-foreground">Realisasi</p>
              <p className="mt-0.5 font-mono text-xs font-bold tabular-nums text-primary">
                {formatMetricVal(ytd.realisasi, isRp)}
              </p>
            </div>
            <div className="min-w-0">
              <p className="text-xs text-muted-foreground">Pencapaian</p>
              <div className="mt-1">
                <StatusDot tone={capaianDotTone(ytd.pencapaian)}>
                  <span className={capaianTone(ytd.pencapaian)}>
                    {formatPercent(ytd.pencapaian, 1)}
                  </span>
                </StatusDot>
              </div>
            </div>
            <div className="min-w-0">
              <p className="text-xs text-muted-foreground">Grow</p>
              <p
                className={cn(
                  'mt-0.5 font-mono text-xs font-semibold tabular-nums',
                  deltaTone(ytd.grow),
                )}
              >
                {formatSignedPercent(ytd.grow, 1)}
              </p>
            </div>
            <div className="min-w-0 self-end pb-1.5" aria-hidden="true">
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
                <div
                  className="h-full rounded-full bg-primary"
                  style={{
                    width: `${Math.min(Math.max(ytd.pencapaian ?? 0, 0), 100).toFixed(1)}%`,
                  }}
                />
              </div>
            </div>
          </div>
        </Card>

        {months.map((row) => (
          <MobileRecordCard
            key={row.month}
            title={row.monthName}
            subtitle={streamLabel}
            status={
              <StatusDot tone={capaianDotTone(row.pencapaian)}>
                <span className={capaianTone(row.pencapaian)}>
                  {formatPercent(row.pencapaian, 1)}
                </span>
              </StatusDot>
            }
            meta={mobileMeta(row)}
          />
        ))}
      </div>
    </>
  );
}

export default MonthlyMetricTable;
