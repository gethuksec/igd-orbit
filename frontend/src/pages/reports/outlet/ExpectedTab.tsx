import type { ReactNode } from 'react';
import { Layers, Package, Wrench } from 'lucide-react';
import { MobileRecordCard, StatCard, StatusDot } from '@/components/shared';
import { cn } from '@/lib/utils';
import type {
  OutletGroupShareRow,
  OutletTargetReportResponse,
} from '@/services/outlet-targets.service';
import { formatPercent, formatSignedPercent } from '@/utils/format';
import {
  capaianDotTone,
  capaianTone,
  formatMetricVal,
} from './outlet-target-format';

export interface ExpectedTabProps {
  expected: OutletTargetReportResponse['expected'];
  groupShares: OutletGroupShareRow[];
  isGroup: boolean;
  branchName: string;
  year: number;
}

const STICKY_SHADOW = 'shadow-[4px_0_8px_-4px_rgba(0,0,0,0.12)]';

function ThRight({ children }: { children: ReactNode }) {
  return (
    <th
      scope="col"
      className="sticky top-0 z-20 h-12 whitespace-nowrap border-b border-border bg-card px-4 text-right text-xs font-medium text-muted-foreground"
    >
      {children}
    </th>
  );
}

function ThSticky({ children }: { children: ReactNode }) {
  return (
    <th
      scope="col"
      className={cn(
        'sticky left-0 top-0 z-30 h-12 whitespace-nowrap border-b border-r border-border bg-card px-4 text-left text-xs font-medium text-muted-foreground',
        STICKY_SHADOW,
      )}
    >
      {children}
    </th>
  );
}

export function ExpectedTab({
  expected,
  groupShares,
  isGroup,
  branchName,
  year,
}: ExpectedTabProps) {
  const srvKontribusiTotal = expected.rows.reduce(
    (total, row) => total + row.srvKontribusi,
    0,
  );
  const slsKontribusiTotal = expected.rows.reduce(
    (total, row) => total + row.slsKontribusi,
    0,
  );

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <h3 className="text-base font-semibold text-foreground">
            Expected {year} Stretch Projection
          </h3>
          <p className="mt-1 text-xs text-muted-foreground">
            Proyeksi stretch Service &amp; Spare Part di atas Target {year}.
          </p>
        </div>
        <span className="text-xs text-muted-foreground">
          {branchName} · Januari – Desember {year}
        </span>
      </div>

      <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
        <StatCard
          icon={<Wrench className="h-5 w-5" />}
          label="Expected Service"
          value={formatMetricVal(expected.totalSrvOmzet, true)}
          subtitle={`Grow ${formatSignedPercent(expected.srvGrowPct, 2)} vs Target ${year}`}
        />
        <StatCard
          icon={<Package className="h-5 w-5" />}
          label="Expected Spare Part"
          value={formatMetricVal(expected.totalSlsOmzet, true)}
          subtitle={`Grow ${formatSignedPercent(expected.slsGrowPct, 2)} vs Target ${year}`}
        />
        <StatCard
          icon={<Layers className="h-5 w-5" />}
          label="Total Expected Combined"
          value={formatMetricVal(expected.totalOmzet, true)}
          subtitle="Service + Spare Part"
        />
      </div>

      {/* Desktop monthly breakdown */}
      <div className="hidden overflow-x-auto rounded-md border border-border bg-card lg:block">
        <table
          className="w-full border-separate [border-spacing:0] text-sm"
          aria-label={`Rincian Expected ${year} per Bulan`}
        >
          <thead className="sticky top-0 z-20 bg-card">
            <tr>
              <ThSticky>Bulan</ThSticky>
              <ThRight>Expected Service</ThRight>
              <ThRight>Kontribusi SRV</ThRight>
              <ThRight>Expected Spare Part</ThRight>
              <ThRight>Kontribusi SLS</ThRight>
              <ThRight>Total Expected</ThRight>
            </tr>
          </thead>
          <tbody>
            {expected.rows.map((row) => (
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
                  {formatMetricVal(row.srvOmzet, true)}
                </td>
                <td className="whitespace-nowrap border-b border-border px-4 py-3 text-right font-mono text-sm tabular-nums text-muted-foreground">
                  {formatPercent(row.srvKontribusi, 2)}
                </td>
                <td className="whitespace-nowrap border-b border-border px-4 py-3 text-right font-mono text-sm tabular-nums text-foreground">
                  {formatMetricVal(row.slsOmzet, true)}
                </td>
                <td className="whitespace-nowrap border-b border-border px-4 py-3 text-right font-mono text-sm tabular-nums text-muted-foreground">
                  {formatPercent(row.slsKontribusi, 2)}
                </td>
                <td className="whitespace-nowrap border-b border-border px-4 py-3 text-right font-mono text-sm font-semibold tabular-nums text-primary">
                  {formatMetricVal(row.totalOmzet, true)}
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
                Total
              </td>
              <td className="whitespace-nowrap border-t-2 border-primary bg-muted/60 px-4 py-3 text-right font-mono text-sm font-semibold tabular-nums text-foreground">
                {formatMetricVal(expected.totalSrvOmzet, true)}
              </td>
              <td className="whitespace-nowrap border-t-2 border-primary bg-muted/60 px-4 py-3 text-right font-mono text-sm font-semibold tabular-nums text-foreground">
                {formatPercent(srvKontribusiTotal, 2)}
              </td>
              <td className="whitespace-nowrap border-t-2 border-primary bg-muted/60 px-4 py-3 text-right font-mono text-sm font-semibold tabular-nums text-foreground">
                {formatMetricVal(expected.totalSlsOmzet, true)}
              </td>
              <td className="whitespace-nowrap border-t-2 border-primary bg-muted/60 px-4 py-3 text-right font-mono text-sm font-semibold tabular-nums text-foreground">
                {formatPercent(slsKontribusiTotal, 2)}
              </td>
              <td className="whitespace-nowrap border-t-2 border-primary bg-muted/60 px-4 py-3 text-right font-mono text-sm font-bold tabular-nums text-primary">
                {formatMetricVal(expected.totalOmzet, true)}
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      {/* Mobile monthly breakdown */}
      <div className="space-y-3 lg:hidden">
        {expected.rows.map((row) => (
          <MobileRecordCard
            key={row.month}
            title={row.monthName}
            status={
              <div className="text-right">
                <p className="text-[11px] leading-4 text-muted-foreground">
                  Total Expected
                </p>
                <p className="whitespace-nowrap font-mono text-xs font-semibold tabular-nums text-primary">
                  {formatMetricVal(row.totalOmzet, true)}
                </p>
              </div>
            }
            meta={[
              {
                label: 'Expected Service',
                value: formatMetricVal(row.srvOmzet, true),
              },
              {
                label: 'Kontribusi SRV',
                value: formatPercent(row.srvKontribusi, 2),
              },
              {
                label: 'Expected Spare Part',
                value: formatMetricVal(row.slsOmzet, true),
              },
              {
                label: 'Kontribusi SLS',
                value: formatPercent(row.slsKontribusi, 2),
              },
            ]}
          />
        ))}
      </div>

      {isGroup && groupShares.length > 0 && (
        <div className="flex flex-col gap-3 pt-1">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0">
              <h3 className="text-base font-semibold text-foreground">
                Porsi Outlet (IGD Group)
              </h3>
              <p className="mt-1 text-xs text-muted-foreground">
                Kontribusi target &amp; realisasi per cabang · {branchName} · {year}
              </p>
            </div>
          </div>

          <div className="hidden overflow-x-auto rounded-md border border-border bg-card lg:block">
            <table
              className="w-full border-separate [border-spacing:0] text-sm"
              aria-label={`Porsi Outlet (IGD Group) ${year}`}
            >
              <thead className="sticky top-0 z-20 bg-card">
                <tr>
                  <ThSticky>Cabang</ThSticky>
                  <ThRight>Target SRV</ThRight>
                  <ThRight>Target SLS</ThRight>
                  <ThRight>Total Target</ThRight>
                  <ThRight>Realisasi</ThRight>
                  <ThRight>Porsi %</ThRight>
                  <ThRight>Capaian %</ThRight>
                </tr>
              </thead>
              <tbody>
                {groupShares.map((row) => (
                  <tr
                    key={row.branchId}
                    className="group transition-colors hover:bg-muted/50"
                  >
                    <td
                      className={cn(
                        'sticky left-0 z-10 whitespace-nowrap border-b border-r border-border bg-card px-4 py-3 text-left font-medium text-foreground group-hover:bg-muted',
                        STICKY_SHADOW,
                      )}
                    >
                      {row.branchName}
                    </td>
                    <td className="whitespace-nowrap border-b border-border px-4 py-3 text-right font-mono text-sm tabular-nums text-muted-foreground">
                      {formatMetricVal(row.srvTarget, true)}
                    </td>
                    <td className="whitespace-nowrap border-b border-border px-4 py-3 text-right font-mono text-sm tabular-nums text-muted-foreground">
                      {formatMetricVal(row.slsTarget, true)}
                    </td>
                    <td className="whitespace-nowrap border-b border-border px-4 py-3 text-right font-mono text-sm tabular-nums text-foreground">
                      {formatMetricVal(row.totalTarget, true)}
                    </td>
                    <td className="whitespace-nowrap border-b border-border px-4 py-3 text-right font-mono text-sm font-semibold tabular-nums text-primary">
                      {formatMetricVal(row.totalRealisasi, true)}
                    </td>
                    <td className="whitespace-nowrap border-b border-border px-4 py-3 text-right font-mono text-sm tabular-nums text-foreground">
                      {formatPercent(row.porsiPct, 2)}
                    </td>
                    <td
                      className={cn(
                        'whitespace-nowrap border-b border-border px-4 py-3 text-right font-mono text-sm tabular-nums',
                        capaianTone(row.pencapaian),
                      )}
                    >
                      {formatPercent(row.pencapaian, 1)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="space-y-3 lg:hidden">
            {groupShares.map((row) => (
              <MobileRecordCard
                key={row.branchId}
                title={row.branchName}
                subtitle={row.branchCode}
                status={
                  <StatusDot tone={capaianDotTone(row.pencapaian)}>
                    <span className={capaianTone(row.pencapaian)}>
                      {formatPercent(row.pencapaian, 1)}
                    </span>
                  </StatusDot>
                }
                meta={[
                  { label: 'Target SRV', value: formatMetricVal(row.srvTarget, true) },
                  { label: 'Target SLS', value: formatMetricVal(row.slsTarget, true) },
                  {
                    label: 'Total Target',
                    value: formatMetricVal(row.totalTarget, true),
                  },
                  {
                    label: 'Realisasi',
                    value: (
                      <span className="text-primary">
                        {formatMetricVal(row.totalRealisasi, true)}
                      </span>
                    ),
                  },
                  { label: 'Porsi %', value: formatPercent(row.porsiPct, 2) },
                  {
                    label: 'Capaian %',
                    value: (
                      <span className={capaianTone(row.pencapaian)}>
                        {formatPercent(row.pencapaian, 1)}
                      </span>
                    ),
                  },
                ]}
              />
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

export default ExpectedTab;
