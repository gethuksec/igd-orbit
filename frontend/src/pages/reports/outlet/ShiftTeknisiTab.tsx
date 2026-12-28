import { Inbox } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';
import { MobileRecordCard, StatusDot } from '@/components/shared';
import { cn } from '@/lib/utils';
import type { OutletTargetReportResponse } from '@/services/outlet-targets.service';
import { formatNumber, formatPercent } from '@/utils/format';
import {
  capaianDotTone,
  capaianTone,
  formatMetricVal,
} from './outlet-target-format';

export interface ShiftTeknisiTabProps {
  shift: OutletTargetReportResponse['shift'];
  year: number;
}

type ShiftCardData = OutletTargetReportResponse['shift']['cs'];

const STICKY_SHADOW = 'shadow-[4px_0_8px_-4px_rgba(0,0,0,0.12)]';

function ShiftCard({
  card,
  monthName,
  year,
}: {
  card: ShiftCardData;
  monthName: string;
  year: number;
}) {
  return (
    <Card className="flex min-w-0 flex-col gap-3 rounded-xl border border-border bg-card p-4 shadow-sm">
      <div className="flex items-center justify-between gap-2">
        <h4 className="whitespace-nowrap text-sm font-semibold text-foreground">
          {card.label}
        </h4>
        <Badge
          variant="outline"
          className="min-w-0 max-w-[180px] truncate whitespace-nowrap rounded-md border-border bg-muted px-2 py-0.5 font-mono text-xs font-normal text-muted-foreground"
          title={card.scope}
        >
          {card.scope}
        </Badge>
      </div>

      {card.rows.length > 0 ? (
        <table className="w-full border-separate [border-spacing:0]" aria-label={`${card.label} ${monthName} ${year}`}>
          <thead>
            <tr>
              <th
                scope="col"
                className="border-b border-border pb-2 text-left text-xs font-medium text-muted-foreground"
              >
                Komponen
              </th>
              <th
                scope="col"
                className="border-b border-border pb-2 text-right text-xs font-medium text-muted-foreground"
              >
                Monthly
              </th>
              <th
                scope="col"
                className="border-b border-border pb-2 text-right text-xs font-medium text-muted-foreground"
              >
                Daily
              </th>
            </tr>
          </thead>
          <tbody>
            {card.rows.map((row, index) => (
              <tr key={row.label}>
                <td
                  className={cn(
                    'whitespace-nowrap py-2.5 text-left text-xs font-medium text-foreground',
                    index < card.rows.length - 1 && 'border-b border-border',
                  )}
                >
                  {row.label}
                </td>
                <td
                  className={cn(
                    'whitespace-nowrap py-2.5 text-right font-mono text-xs tabular-nums text-foreground',
                    index < card.rows.length - 1 && 'border-b border-border',
                  )}
                >
                  {formatMetricVal(row.monthly, row.isCurrency)}
                </td>
                <td
                  className={cn(
                    'whitespace-nowrap py-2.5 text-right font-mono text-xs tabular-nums text-muted-foreground',
                    index < card.rows.length - 1 && 'border-b border-border',
                  )}
                >
                  {formatMetricVal(row.daily, row.isCurrency)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <div className="flex min-h-[150px] flex-1 flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-border bg-muted/40 px-4 py-8 text-center">
          <Inbox className="h-5 w-5 text-muted-foreground" aria-hidden="true" />
          <p className="max-w-[220px] text-xs text-muted-foreground">
            Belum ada target untuk{' '}
            <span className="font-medium text-foreground">
              {monthName} {year}
            </span>
            .
          </p>
        </div>
      )}
    </Card>
  );
}

function CapaianCell({ value, bold }: { value: number | null; bold?: boolean }) {
  return (
    <span className="inline-flex justify-end">
      <StatusDot tone={capaianDotTone(value)}>
        <span
          className={cn(
            'font-mono text-sm tabular-nums',
            capaianTone(value),
            bold && 'font-semibold',
          )}
        >
          {formatPercent(value, 2)}
        </span>
      </StatusDot>
    </span>
  );
}

function AchTable({ shift, year }: { shift: ShiftTeknisiTabProps['shift']; year: number }) {
  const totals = shift.achTeknisiTotals;

  return (
    <div className="hidden overflow-x-auto rounded-md border border-border bg-card lg:block">
      <table
        className="w-full border-separate [border-spacing:0] text-sm"
        aria-label={`Pencapaian Teknisi (Ach Teknisi) ${year}`}
      >
        <thead className="sticky top-0 z-20 bg-card">
          <tr>
            <th
              scope="col"
              className={cn(
                'sticky left-0 top-0 z-30 h-12 whitespace-nowrap border-b border-r border-border bg-card px-4 text-left text-xs font-medium text-muted-foreground',
                STICKY_SHADOW,
              )}
            >
              Bulan
            </th>
            <th
              scope="col"
              className="sticky top-0 z-20 h-12 whitespace-nowrap border-b border-border bg-card px-4 text-right text-xs font-medium text-muted-foreground"
            >
              Done + Ready
            </th>
            <th
              scope="col"
              className="sticky top-0 z-20 h-12 whitespace-nowrap border-b border-border bg-card px-4 text-right text-xs font-medium text-muted-foreground"
            >
              Target
            </th>
            <th
              scope="col"
              className="sticky top-0 z-20 h-12 whitespace-nowrap border-b border-border bg-card px-4 text-right text-xs font-medium text-muted-foreground"
            >
              Capaian
            </th>
          </tr>
        </thead>
        <tbody>
          {shift.achTeknisi.map((row) => (
            <tr
              key={row.month}
              className="group transition-colors hover:bg-muted/50"
            >
              <td
                className={cn(
                  'sticky left-0 z-10 whitespace-nowrap border-b border-r border-border bg-card px-4 py-3 text-left font-medium text-foreground group-hover:bg-muted',
                  STICKY_SHADOW,
                )}
              >
                {row.monthName}
              </td>
              <td className="whitespace-nowrap border-b border-border px-4 py-3 text-right font-mono text-sm tabular-nums text-foreground">
                {formatNumber(row.doneReady)}
              </td>
              <td className="whitespace-nowrap border-b border-border px-4 py-3 text-right font-mono text-sm tabular-nums text-foreground">
                {formatNumber(row.target)}
              </td>
              <td className="whitespace-nowrap border-b border-border px-4 py-3 text-right">
                <CapaianCell value={row.capaian} />
              </td>
            </tr>
          ))}
          <tr className="bg-muted/60">
            <td
              className={cn(
                'sticky left-0 z-10 whitespace-nowrap border-r border-t-2 border-primary border-border bg-muted px-4 py-3 text-left text-sm font-bold text-foreground',
                STICKY_SHADOW,
              )}
            >
              Total / Avg
            </td>
            <td className="whitespace-nowrap border-t-2 border-primary bg-muted/60 px-4 py-3 text-right font-mono text-sm font-semibold tabular-nums text-foreground">
              {formatNumber(totals.doneReady)}
            </td>
            <td className="whitespace-nowrap border-t-2 border-primary bg-muted/60 px-4 py-3 text-right font-mono text-sm font-semibold tabular-nums text-foreground">
              {formatNumber(totals.target)}
            </td>
            <td className="whitespace-nowrap border-t-2 border-primary bg-muted/60 px-4 py-3 text-right">
              <CapaianCell value={totals.capaian} bold />
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  );
}

function AchMobileList({ shift }: { shift: ShiftTeknisiTabProps['shift'] }) {
  const totals = shift.achTeknisiTotals;

  const meta = (doneReady: number, target: number, capaian: number | null) => [
    { label: 'Done + Ready', value: formatNumber(doneReady) },
    { label: 'Target', value: formatNumber(target) },
    {
      label: 'Capaian',
      value: (
        <span className={capaianTone(capaian)}>
          {formatPercent(capaian, 2)}
        </span>
      ),
    },
  ];

  return (
    <div className="space-y-3 lg:hidden">
      <MobileRecordCard
        title="Total / Avg"
        status={
          <StatusDot tone={capaianDotTone(totals.capaian)}>
            <span className={capaianTone(totals.capaian)}>
              {formatPercent(totals.capaian, 2)}
            </span>
          </StatusDot>
        }
        meta={meta(totals.doneReady, totals.target, totals.capaian)}
        className="border-l-4 !border-l-primary"
      />
      {shift.achTeknisi.map((row) => (
        <MobileRecordCard
          key={row.month}
          title={row.monthName}
          status={
            <StatusDot tone={capaianDotTone(row.capaian)}>
              <span className={capaianTone(row.capaian)}>
                {formatPercent(row.capaian, 2)}
              </span>
            </StatusDot>
          }
          meta={meta(row.doneReady, row.target, row.capaian)}
        />
      ))}
    </div>
  );
}

export function ShiftTeknisiTab({ shift, year }: ShiftTeknisiTabProps) {
  return (
    <div className="flex flex-col gap-3">
      <div className="min-w-0">
        <h3 className="text-base font-semibold text-foreground">
          Target Shift &amp; Teknisi
        </h3>
        <p className="mt-1 text-xs text-muted-foreground">
          Target bulanan &amp; harian per shift untuk {shift.monthName} {year}.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
        <ShiftCard card={shift.cs} monthName={shift.monthName} year={year} />
        <ShiftCard card={shift.se} monthName={shift.monthName} year={year} />
        <ShiftCard card={shift.tc} monthName={shift.monthName} year={year} />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
        <h3 className="text-base font-semibold text-foreground">
          Pencapaian Teknisi (Ach Teknisi)
        </h3>
        <span className="text-xs text-muted-foreground">
          Done + Ready vs Target · {year}
        </span>
      </div>

      <AchTable shift={shift} year={year} />
      <AchMobileList shift={shift} />
    </div>
  );
}

export default ShiftTeknisiTab;
