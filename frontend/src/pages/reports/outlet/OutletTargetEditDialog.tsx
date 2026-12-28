import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { FormSelect } from '@/components/ui/form-select';
import { NumberInput } from '@/components/ui/number-input';
import { CurrencyInput } from '@/components/ui/currency-input';
import { cn } from '@/lib/utils';
import { formatNumber } from '@/utils/format';
import {
  outletTargetsService,
  type OutletTargetConfigDto,
  type OutletTargetReportResponse,
} from '@/services/outlet-targets.service';

interface OutletTargetEditDialogProps {
  open: boolean;
  onClose: () => void;
  branchId: string;
  branchName: string;
  year: number;
  report: OutletTargetReportResponse;
  onSaved: () => void;
}

type TargetStream = 'SERVICE' | 'SPAREPART';
type TargetMetric = 'OMZET' | 'TRANSAKSI' | 'CUSTOMER';

interface TargetOption {
  value: string;
  stream: TargetStream;
  metric: TargetMetric;
  label: string;
}

const TARGET_OPTIONS: TargetOption[] = [
  { value: 'SERVICE:OMZET', stream: 'SERVICE', metric: 'OMZET', label: 'Service — Omzet' },
  {
    value: 'SERVICE:TRANSAKSI',
    stream: 'SERVICE',
    metric: 'TRANSAKSI',
    label: 'Service — Transaksi',
  },
  {
    value: 'SERVICE:CUSTOMER',
    stream: 'SERVICE',
    metric: 'CUSTOMER',
    label: 'Service — Customer',
  },
  {
    value: 'SPAREPART:OMZET',
    stream: 'SPAREPART',
    metric: 'OMZET',
    label: 'Sparepart — Omzet',
  },
  {
    value: 'SPAREPART:TRANSAKSI',
    stream: 'SPAREPART',
    metric: 'TRANSAKSI',
    label: 'Sparepart — Transaksi',
  },
];

const MONTH_NAMES = [
  'Januari',
  'Februari',
  'Maret',
  'April',
  'Mei',
  'Juni',
  'Juli',
  'Agustus',
  'September',
  'Oktober',
  'November',
  'Desember',
];

interface MonthTarget {
  kontribusi: number;
  target: number;
}

type TargetGrid = Record<string, MonthTarget[]>;

type ConfigForm = Pick<
  OutletTargetConfigDto,
  | 'shiftCount'
  | 'daysPerMonth'
  | 'csOmzetFactor'
  | 'csTrxFactor'
  | 'csRatingFactor'
  | 'seOmzetFactor'
  | 'seTrxFactor'
  | 'tcDoneFactor'
  | 'expectedSrvPct'
  | 'expectedSlsPct'
>;

const DEFAULT_CONFIG: ConfigForm = {
  shiftCount: 2,
  daysPerMonth: 30,
  csOmzetFactor: 1.2,
  csTrxFactor: 1.2,
  csRatingFactor: 0.5,
  seOmzetFactor: 1.2,
  seTrxFactor: 1.2,
  tcDoneFactor: 0.85,
  expectedSrvPct: 50,
  expectedSlsPct: 50,
};

function createEmptyGrid(): TargetGrid {
  const grid: TargetGrid = {};
  for (const option of TARGET_OPTIONS) {
    grid[option.value] = Array.from({ length: 12 }, () => ({ kontribusi: 0, target: 0 }));
  }
  return grid;
}

function numberOr(value: unknown, fallback: number): number {
  if (value === null || value === undefined || value === '') return fallback;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function extractConfig(raw: unknown): ConfigForm {
  const source = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  return {
    shiftCount: numberOr(source.shiftCount, DEFAULT_CONFIG.shiftCount),
    daysPerMonth: numberOr(source.daysPerMonth, DEFAULT_CONFIG.daysPerMonth),
    csOmzetFactor: numberOr(source.csOmzetFactor, DEFAULT_CONFIG.csOmzetFactor),
    csTrxFactor: numberOr(source.csTrxFactor, DEFAULT_CONFIG.csTrxFactor),
    csRatingFactor: numberOr(source.csRatingFactor, DEFAULT_CONFIG.csRatingFactor),
    seOmzetFactor: numberOr(source.seOmzetFactor, DEFAULT_CONFIG.seOmzetFactor),
    seTrxFactor: numberOr(source.seTrxFactor, DEFAULT_CONFIG.seTrxFactor),
    tcDoneFactor: numberOr(source.tcDoneFactor, DEFAULT_CONFIG.tcDoneFactor),
    expectedSrvPct: numberOr(source.expectedSrvPct, DEFAULT_CONFIG.expectedSrvPct),
    expectedSlsPct: numberOr(source.expectedSlsPct, DEFAULT_CONFIG.expectedSlsPct),
  };
}

function fillGridFromMonths(
  grid: TargetGrid,
  key: string,
  months: OutletTargetReportResponse['service']['omzet']['months'] | undefined,
) {
  if (!months) return;
  for (const row of months) {
    const month = Math.trunc(numberOr(row.month, 0));
    if (!grid[key] || month < 1 || month > 12) continue;
    grid[key][month - 1] = {
      kontribusi: numberOr(row.kontribusi, 0),
      target: numberOr(row.target, 0),
    };
  }
}

function buildGrid(report: OutletTargetReportResponse): TargetGrid {
  const grid = createEmptyGrid();
  fillGridFromMonths(grid, 'SERVICE:OMZET', report.service?.omzet?.months);
  fillGridFromMonths(grid, 'SERVICE:TRANSAKSI', report.service?.transaksi?.months);
  fillGridFromMonths(grid, 'SERVICE:CUSTOMER', report.service?.customer?.months);
  fillGridFromMonths(grid, 'SPAREPART:OMZET', report.sparepart?.omzet?.months);
  fillGridFromMonths(grid, 'SPAREPART:TRANSAKSI', report.sparepart?.transaksi?.months);
  return grid;
}

function ConfigField({ label, htmlFor, children }: { label: string; htmlFor: string; children: ReactNode }) {
  return (
    <div className="space-y-1.5">
      <label
        htmlFor={htmlFor}
        className="block text-xs font-medium text-gray-700 dark:text-gray-300"
      >
        {label}
      </label>
      {children}
    </div>
  );
}

export default function OutletTargetEditDialog({
  open,
  onClose,
  branchId,
  branchName,
  year,
  report,
  onSaved,
}: OutletTargetEditDialogProps) {
  const [activeTab, setActiveTab] = useState('targets');
  const [selectedKey, setSelectedKey] = useState(TARGET_OPTIONS[0].value);
  const [grid, setGrid] = useState<TargetGrid>(() => createEmptyGrid());
  const [config, setConfig] = useState<ConfigForm>({ ...DEFAULT_CONFIG });
  const [annualTarget, setAnnualTarget] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setActiveTab('targets');
    setSelectedKey(TARGET_OPTIONS[0].value);
    setGrid(buildGrid(report));
    setConfig(extractConfig(report.config));
    setAnnualTarget(null);
    setSaving(false);
  }, [open, branchId, year, report]);

  const selectedOption =
    TARGET_OPTIONS.find((option) => option.value === selectedKey) ?? TARGET_OPTIONS[0];
  const monthRows = grid[selectedOption.value] ?? [];
  const isOmzet = selectedOption.metric === 'OMZET';
  const totalKontribusi = monthRows.reduce(
    (sum, row) => sum + numberOr(row.kontribusi, 0),
    0,
  );
  const isContributionsBalanced = Math.abs(totalKontribusi - 100) <= 0.05;

  const updateMonth = (monthIndex: number, patch: Partial<MonthTarget>) => {
    setGrid((previous) => {
      const key = selectedOption.value;
      const currentRows = previous[key] ?? [];
      const nextRows = currentRows.map((row, index) =>
        index === monthIndex ? { ...row, ...patch } : row,
      );
      return { ...previous, [key]: nextRows };
    });
  };

  const distributeByContribution = () => {
    const annual = numberOr(annualTarget, 0);
    setGrid((previous) => {
      const key = selectedOption.value;
      const currentRows = previous[key] ?? [];
      const nextRows = currentRows.map((row) => ({
        ...row,
        target: Math.round((annual * numberOr(row.kontribusi, 0)) / 100),
      }));
      return { ...previous, [key]: nextRows };
    });
  };

  const setConfigValue = (key: keyof ConfigForm, value: number | null) => {
    setConfig((previous) => ({ ...previous, [key]: value ?? 0 }));
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      const targets = TARGET_OPTIONS.flatMap((option) =>
        (grid[option.value] ?? []).map((row, monthIndex) => ({
          month: monthIndex + 1,
          stream: option.stream,
          metric: option.metric,
          target: numberOr(row.target, 0),
          kontribusi: numberOr(row.kontribusi, 0),
        })),
      );

      await outletTargetsService.saveTargets({
        branchId,
        year,
        targets,
        config,
      });
      toast.success('Target outlet berhasil disimpan');
      onSaved();
      onClose();
    } catch (error: any) {
      toast.error(error?.response?.data?.message || 'Gagal menyimpan target outlet');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(value) => !value && onClose()}>
      <DialogContent className="max-w-3xl max-h-[85vh] flex flex-col">
        <DialogHeader className="shrink-0">
          <DialogTitle>Target Outlet — {branchName}</DialogTitle>
          <DialogDescription>
            Tahun {year} · Atur target dan kontribusi bulanan serta pengaturan rumus outlet.
          </DialogDescription>
        </DialogHeader>

        <Tabs value={activeTab} onValueChange={setActiveTab} className="flex min-h-0 flex-1 flex-col">
          <TabsList className="grid w-full shrink-0 grid-cols-2">
            <TabsTrigger value="targets">Target &amp; Kontribusi</TabsTrigger>
            <TabsTrigger value="formula">Pengaturan Rumus</TabsTrigger>
          </TabsList>

          <TabsContent
            value="targets"
            className="mt-3 min-h-0 flex-1 space-y-3 overflow-y-auto pr-1"
          >
            <div className="space-y-1.5">
              <label
                htmlFor="outlet-target-stream-metric"
                className="block text-xs font-medium text-gray-700 dark:text-gray-300"
              >
                Stream &amp; Metrik
              </label>
              <FormSelect
                id="outlet-target-stream-metric"
                value={selectedKey}
                onValueChange={setSelectedKey}
              >
                {TARGET_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </FormSelect>
            </div>

            <div className="flex flex-wrap items-end gap-2 rounded-lg border bg-muted/30 p-3">
              <div className="min-w-[180px] flex-1 space-y-1.5">
                <label
                  htmlFor="outlet-target-annual"
                  className="block text-xs font-medium text-gray-700 dark:text-gray-300"
                >
                  Target Tahunan
                </label>
                {isOmzet ? (
                  <CurrencyInput
                    id="outlet-target-annual"
                    value={annualTarget}
                    onValueChange={setAnnualTarget}
                    placeholder="0"
                    className="h-9"
                  />
                ) : (
                  <NumberInput
                    id="outlet-target-annual"
                    integer
                    value={annualTarget}
                    onValueChange={setAnnualTarget}
                    placeholder="0"
                    className="h-9"
                  />
                )}
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-9"
                onClick={distributeByContribution}
              >
                Distribusikan sesuai Kontribusi
              </Button>
              <span
                className={cn(
                  'inline-flex h-9 items-center rounded-full border px-3 text-xs font-semibold tabular-nums',
                  isContributionsBalanced
                    ? 'border-green-200 bg-green-50 text-green-700 dark:border-green-800 dark:bg-green-950 dark:text-green-300'
                    : 'border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-300',
                )}
              >
                Total Kontribusi: {formatNumber(Math.round(totalKontribusi * 100) / 100)}%
              </span>
            </div>

            <div className="overflow-hidden rounded-lg border">
              <table className="w-full text-sm">
                <thead className="bg-muted/60 text-left text-xs text-gray-600 dark:text-gray-300">
                  <tr>
                    <th className="px-3 py-2 font-medium">Bulan</th>
                    <th className="px-3 py-2 font-medium">Kontribusi (%)</th>
                    <th className="px-3 py-2 text-right font-medium">
                      Target ({isOmzet ? 'Rp' : 'Jumlah'})
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100 dark:divide-gray-800">
                  {monthRows.map((row, monthIndex) => (
                    <tr key={MONTH_NAMES[monthIndex]}>
                      <td className="px-3 py-1.5 text-gray-700 dark:text-gray-300">
                        {MONTH_NAMES[monthIndex]}
                      </td>
                      <td className="px-3 py-1.5">
                        <NumberInput
                          integer={false}
                          min={0}
                          max={100}
                          value={row.kontribusi}
                          onValueChange={(value) =>
                            updateMonth(monthIndex, { kontribusi: value ?? 0 })
                          }
                          className="h-8 w-24 text-right tabular-nums"
                        />
                      </td>
                      <td className="px-3 py-1.5">
                        <div className="flex justify-end">
                          {isOmzet ? (
                            <CurrencyInput
                              value={row.target}
                              onValueChange={(value) =>
                                updateMonth(monthIndex, { target: value ?? 0 })
                              }
                              className="h-8 w-36 text-right tabular-nums"
                            />
                          ) : (
                            <NumberInput
                              integer
                              value={row.target}
                              onValueChange={(value) =>
                                updateMonth(monthIndex, { target: value ?? 0 })
                              }
                              className="h-8 w-36 text-right tabular-nums"
                            />
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </TabsContent>

          <TabsContent
            value="formula"
            className="mt-3 min-h-0 flex-1 space-y-4 overflow-y-auto pr-1"
          >
            <div className="flex justify-end">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setConfig({ ...DEFAULT_CONFIG })}
              >
                Reset Default
              </Button>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <ConfigField label="Jumlah Shift" htmlFor="outlet-target-shift-count">
                <NumberInput
                  id="outlet-target-shift-count"
                  integer
                  min={0}
                  value={config.shiftCount}
                  onValueChange={(value) => setConfigValue('shiftCount', value)}
                  className="h-9"
                />
              </ConfigField>

              <ConfigField label="Hari / Bulan" htmlFor="outlet-target-days-per-month">
                <NumberInput
                  id="outlet-target-days-per-month"
                  integer
                  min={0}
                  value={config.daysPerMonth}
                  onValueChange={(value) => setConfigValue('daysPerMonth', value)}
                  className="h-9"
                />
              </ConfigField>

              <ConfigField label="Faktor CS Omzet" htmlFor="outlet-target-cs-omzet">
                <NumberInput
                  id="outlet-target-cs-omzet"
                  integer={false}
                  min={0}
                  value={config.csOmzetFactor}
                  onValueChange={(value) => setConfigValue('csOmzetFactor', value)}
                  className="h-9"
                />
              </ConfigField>

              <ConfigField label="Faktor CS Transaksi" htmlFor="outlet-target-cs-trx">
                <NumberInput
                  id="outlet-target-cs-trx"
                  integer={false}
                  min={0}
                  value={config.csTrxFactor}
                  onValueChange={(value) => setConfigValue('csTrxFactor', value)}
                  className="h-9"
                />
              </ConfigField>

              <ConfigField label="Faktor CS Rating" htmlFor="outlet-target-cs-rating">
                <NumberInput
                  id="outlet-target-cs-rating"
                  integer={false}
                  min={0}
                  value={config.csRatingFactor}
                  onValueChange={(value) => setConfigValue('csRatingFactor', value)}
                  className="h-9"
                />
              </ConfigField>

              <ConfigField label="Faktor SE Omzet" htmlFor="outlet-target-se-omzet">
                <NumberInput
                  id="outlet-target-se-omzet"
                  integer={false}
                  min={0}
                  value={config.seOmzetFactor}
                  onValueChange={(value) => setConfigValue('seOmzetFactor', value)}
                  className="h-9"
                />
              </ConfigField>

              <ConfigField label="Faktor SE Transaksi" htmlFor="outlet-target-se-trx">
                <NumberInput
                  id="outlet-target-se-trx"
                  integer={false}
                  min={0}
                  value={config.seTrxFactor}
                  onValueChange={(value) => setConfigValue('seTrxFactor', value)}
                  className="h-9"
                />
              </ConfigField>

              <ConfigField label="Faktor TC HP Done" htmlFor="outlet-target-tc-done">
                <NumberInput
                  id="outlet-target-tc-done"
                  integer={false}
                  min={0}
                  value={config.tcDoneFactor}
                  onValueChange={(value) => setConfigValue('tcDoneFactor', value)}
                  className="h-9"
                />
              </ConfigField>

              <ConfigField label="Expected Service %" htmlFor="outlet-target-expected-srv">
                <NumberInput
                  id="outlet-target-expected-srv"
                  integer={false}
                  min={0}
                  max={100}
                  value={config.expectedSrvPct}
                  onValueChange={(value) => setConfigValue('expectedSrvPct', value)}
                  className="h-9"
                />
              </ConfigField>

              <ConfigField label="Expected Sparepart %" htmlFor="outlet-target-expected-sls">
                <NumberInput
                  id="outlet-target-expected-sls"
                  integer={false}
                  min={0}
                  max={100}
                  value={config.expectedSlsPct}
                  onValueChange={(value) => setConfigValue('expectedSlsPct', value)}
                  className="h-9"
                />
              </ConfigField>
            </div>
          </TabsContent>
        </Tabs>

        <DialogFooter className="shrink-0 gap-2">
          <Button type="button" variant="outline" onClick={onClose} disabled={saving}>
            Batal
          </Button>
          <Button type="button" onClick={handleSave} disabled={saving}>
            {saving && <Loader2 className="h-4 w-4 animate-spin" />}
            Simpan
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
