export const INDONESIAN_MONTHS = [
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
] as const;

export interface OutletTargetConfigDto {
  shiftCount: number;
  daysPerMonth: number;
  csOmzetFactor: number;
  csTrxFactor: number;
  csRatingFactor: number;
  seOmzetFactor: number;
  seTrxFactor: number;
  tcDoneFactor: number;
  expectedSrvPct: number;
  expectedSlsPct: number;
}

export const DEFAULT_OUTLET_TARGET_CONFIG: OutletTargetConfigDto = {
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

export interface MonthlyRawInput {
  prev: number[];
  target: number[];
  kontribusi: number[];
  realisasi: number[];
  prevTrx?: number[];
  realisasiTrx?: number[];
}

export interface MonthlyMetricRow {
  month: number;
  monthName: string;
  prev: number;
  target: number;
  kontribusi: number;
  realisasi: number;
  pencapaian: number | null;
  grow: number | null;
  vot: number | null;
  prevVot: number | null;
  pctVot: number | null;
  compareVot: number | null;
}

export interface MetricYtdSummary {
  prev: number;
  target: number;
  realisasi: number;
  pencapaian: number | null;
  grow: number | null;
}

export interface MetricMomMtdSummary {
  momPrev: number | null;
  momCurr: number;
  momPct: number | null;
  difference: number;
  mtd: number | null;
  mtdValue: number | null;
}

export interface MetricRunRateSummary {
  anualPrev: number;
  anualTarget: number;
  kontribusiTotal: number;
  monthPrev: number;
  monthTarget: number;
  dailyPrev: number;
  dailyTarget: number;
  forecast: number | null;
  dailyAvg: number | null;
  trxAvg: number | null;
}

export interface MetricDataset {
  kind: 'omzet' | 'count';
  months: MonthlyMetricRow[];
  ytd: MetricYtdSummary;
  momMtd: MetricMomMtdSummary;
  runRate: MetricRunRateSummary;
}

export interface ShiftTargetRow {
  label: string;
  monthly: number;
  daily: number;
  isCurrency: boolean;
}

export interface ShiftTargetCard {
  label: string;
  scope: string;
  rows: ShiftTargetRow[];
}

export interface AchTeknisiRow {
  month: number;
  monthName: string;
  target: number;
  doneReady: number;
  capaian: number | null;
}

export interface ExpectedMonthRow {
  month: number;
  monthName: string;
  srvTarget: number;
  srvKontribusi: number;
  srvOmzet: number;
  slsTarget: number;
  slsKontribusi: number;
  slsOmzet: number;
  totalTarget: number;
  totalOmzet: number;
}

export interface OutletGroupShareRow {
  branchId: string;
  branchCode: string;
  branchName: string;
  srvTarget: number;
  slsTarget: number;
  totalTarget: number;
  srvRealisasi: number;
  slsRealisasi: number;
  totalRealisasi: number;
  porsiPct: number | null;
  pencapaian: number | null;
}

export interface OutletTargetReportResponse {
  branchId: string | null;
  branchCode: string | null;
  branchName: string;
  year: number;
  isGroup?: boolean;
  availableYears?: number[];
  meta?: {
    branchId: string | null;
    branchCode: string | null;
    branchName: string;
    isGroup: boolean;
    year: number;
    prevYear: number;
    shiftMonth: number;
    refMonth: number;
    elapsedDays: number;
    daysInRefMonth: number;
    availableYears: number[];
    config: OutletTargetConfigDto;
  };
  period: {
    refMonth: number;
    elapsedDays: number;
    daysInRefMonth: number;
  };
  config: OutletTargetConfigDto;
  service: {
    omzet: MetricDataset;
    transaksi: MetricDataset;
    customer: MetricDataset;
  };
  sparepart: {
    omzet: MetricDataset;
    transaksi: MetricDataset;
    customer: MetricDataset;
  };
  shift: {
    month: number;
    monthName: string;
    cs: ShiftTargetCard;
    se: ShiftTargetCard;
    tc: ShiftTargetCard;
    achTeknisi: AchTeknisiRow[];
    achTeknisiTotals: {
      target: number;
      doneReady: number;
      capaian: number | null;
    };
  };
  expected: {
    rows: ExpectedMonthRow[];
    totalSrvTarget: number;
    totalSlsTarget: number;
    totalTarget: number;
    totalSrvOmzet: number;
    totalSlsOmzet: number;
    totalOmzet: number;
    srvGrowPct: number | null;
    slsGrowPct: number | null;
    totalGrowPct: number | null;
  };
  groupShares: OutletGroupShareRow[];
}

const WIB_OFFSET_MS = 7 * 60 * 60 * 1000;

function sum(values: number[]): number {
  return values.reduce((total, value) => total + value, 0);
}

export function getDaysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

export function getWibDateParts(now: Date = new Date()): {
  year: number;
  month: number;
  day: number;
  daysInMonth: number;
} {
  const wib = new Date(now.getTime() + WIB_OFFSET_MS);
  const year = wib.getUTCFullYear();
  const month = wib.getUTCMonth() + 1;
  const day = wib.getUTCDate();
  return {
    year,
    month,
    day,
    daysInMonth: getDaysInMonth(year, month),
  };
}

export function getPeriodContext(
  year: number,
  now: Date = new Date(),
): { refMonth: number; elapsedDays: number; daysInRefMonth: number } {
  const current = getWibDateParts(now);
  if (year < current.year) {
    return { refMonth: 12, elapsedDays: 31, daysInRefMonth: 31 };
  }
  if (year > current.year) {
    return { refMonth: 12, elapsedDays: 0, daysInRefMonth: 31 };
  }
  return {
    refMonth: current.month,
    elapsedDays: current.day,
    daysInRefMonth: current.daysInMonth,
  };
}

export function buildMetricDataset(params: {
  kind: 'omzet' | 'count';
  year: number;
  months: Array<{
    month: number;
    prev: number;
    kontribusi: number;
    target: number;
    realisasi: number;
    prevTrx?: number;
    realisasiTrx?: number;
  }>;
  config: OutletTargetConfigDto;
  period: { refMonth: number; elapsedDays: number; daysInRefMonth: number };
}): MetricDataset {
  const { kind, months: rawMonths, config, period } = params;

  const orderedRawMonths = [...rawMonths].sort((a, b) => a.month - b.month);

  const rows: MonthlyMetricRow[] = orderedRawMonths.map((raw) => {
    const pencapaian = raw.target > 0 ? (raw.realisasi / raw.target) * 100 : null;
    const grow = raw.prev > 0 ? ((raw.realisasi - raw.prev) / raw.prev) * 100 : null;

    let vot: number | null = null;
    let prevVot: number | null = null;
    let pctVot: number | null = null;
    let compareVot: number | null = null;

    if (kind === 'omzet') {
      const realisasiTrx = raw.realisasiTrx ?? 0;
      const prevTrx = raw.prevTrx ?? 0;
      vot = realisasiTrx > 0 ? raw.realisasi / realisasiTrx : null;
      prevVot = prevTrx > 0 ? raw.prev / prevTrx : null;
      pctVot =
        vot != null && prevVot != null && prevVot > 0
          ? ((vot - prevVot) / prevVot) * 100
          : null;
      compareVot = vot != null && prevVot != null ? vot - prevVot : null;
    }

    return {
      month: raw.month,
      monthName: INDONESIAN_MONTHS[raw.month - 1] ?? '',
      prev: raw.prev,
      target: raw.target,
      kontribusi: raw.kontribusi,
      realisasi: raw.realisasi,
      pencapaian,
      grow,
      vot,
      prevVot,
      pctVot,
      compareVot,
    };
  });

  const rowByMonth = new Map<number, MonthlyMetricRow>(rows.map((row) => [row.month, row]));

  const isFuture = period.elapsedDays === 0;
  const ytdRows = rows.filter((row) => row.month >= 1 && row.month <= period.refMonth);
  const annualMonths = rows.filter((row) => row.month >= 1 && row.month <= 12);

  const ytdPrev = sum(ytdRows.map((row) => row.prev));
  const ytdTarget = isFuture
    ? sum(annualMonths.map((row) => row.target))
    : sum(ytdRows.map((row) => row.target));
  const ytdRealisasi = isFuture ? 0 : sum(ytdRows.map((row) => row.realisasi));
  const ytdPencapaian = ytdTarget > 0 ? (ytdRealisasi / ytdTarget) * 100 : null;
  const ytdGrow = ytdPrev > 0 ? ((ytdRealisasi - ytdPrev) / ytdPrev) * 100 : null;

  const ytd: MetricYtdSummary = {
    prev: ytdPrev,
    target: ytdTarget,
    realisasi: ytdRealisasi,
    pencapaian: ytdPencapaian,
    grow: ytdGrow,
  };

  const refRow = rowByMonth.get(period.refMonth);
  const momCurr = refRow?.realisasi ?? 0;
  const refTarget = refRow?.target ?? 0;
  const momPrev =
    period.refMonth > 1 ? (rowByMonth.get(period.refMonth - 1)?.realisasi ?? null) : null;
  const momPct = momPrev != null && momPrev > 0 ? ((momCurr - momPrev) / momPrev) * 100 : null;
  const difference = momCurr - refTarget;
  const refCap = refRow?.pencapaian ?? null;
  const mtd =
    refCap != null && period.daysInRefMonth > 0
      ? refCap - (period.elapsedDays / period.daysInRefMonth) * 100
      : null;
  const mtdValue =
    period.daysInRefMonth > 0
      ? momCurr - (refTarget * period.elapsedDays) / period.daysInRefMonth
      : null;

  const momMtd: MetricMomMtdSummary = {
    momPrev,
    momCurr,
    momPct,
    difference,
    mtd,
    mtdValue,
  };

  const anualPrev = sum(annualMonths.map((row) => row.prev));
  const anualTarget = sum(annualMonths.map((row) => row.target));
  const kontribusiTotal = sum(annualMonths.map((row) => row.kontribusi));
  const monthPrev = anualPrev / 12;
  const monthTarget = anualTarget / 12;
  const dailyPrev = monthPrev / config.daysPerMonth;
  const dailyTarget = monthTarget / config.daysPerMonth;

  let forecast: number | null = null;
  if (kind === 'omzet' && refTarget > 0 && period.elapsedDays > 0) {
    forecast =
      (((momCurr / period.elapsedDays) * period.daysInRefMonth) / refTarget) * 100;
  }

  const dailyAvg = period.elapsedDays > 0 ? momCurr / period.elapsedDays : null;

  let trxAvg: number | null = null;
  if (kind === 'omzet') {
    const ytdRealisasiTrx = isFuture
      ? 0
      : sum(
          orderedRawMonths
            .filter((raw) => raw.month >= 1 && raw.month <= period.refMonth)
            .map((raw) => raw.realisasiTrx ?? 0),
        );
    trxAvg = ytdRealisasiTrx > 0 ? ytdRealisasi / ytdRealisasiTrx : null;
  }

  const runRate: MetricRunRateSummary = {
    anualPrev,
    anualTarget,
    kontribusiTotal,
    monthPrev,
    monthTarget,
    dailyPrev,
    dailyTarget,
    forecast,
    dailyAvg,
    trxAvg,
  };

  return {
    kind,
    months: rows,
    ytd,
    momMtd,
    runRate,
  };
}

export function buildShiftSection(params: {
  shiftMonth: number;
  branchLabel: string;
  srvOmzetTarget: number[];
  srvTrxTarget: number[];
  srvCustomerTarget: number[];
  slsOmzetTarget: number[];
  slsTrxTarget: number[];
  doneReadyByMonth: number[];
  config: OutletTargetConfigDto;
}): OutletTargetReportResponse['shift'] {
  const {
    shiftMonth,
    branchLabel,
    srvOmzetTarget,
    srvTrxTarget,
    srvCustomerTarget,
    slsOmzetTarget,
    slsTrxTarget,
    doneReadyByMonth,
    config,
  } = params;

  const m = shiftMonth - 1;
  const srvOmzet = srvOmzetTarget[m] ?? 0;
  const srvTrx = srvTrxTarget[m] ?? 0;
  const srvCustomer = srvCustomerTarget[m] ?? 0;
  const slsOmzet = slsOmzetTarget[m] ?? 0;
  const slsTrx = slsTrxTarget[m] ?? 0;

  const csOmzetMonthly = (srvOmzet * config.csOmzetFactor) / config.shiftCount;
  const csTrxMonthly = Math.round((srvCustomer * config.csTrxFactor) / config.shiftCount);
  const csRatingMonthly = Math.round((srvTrx * config.csRatingFactor) / config.shiftCount);

  const cs: ShiftTargetCard = {
    label: 'Target Shift CS',
    scope: `${branchLabel} SRV`,
    rows: [
      {
        label: 'Omzet',
        monthly: csOmzetMonthly,
        daily: csOmzetMonthly / config.daysPerMonth,
        isCurrency: true,
      },
      {
        label: 'Transaksi',
        monthly: csTrxMonthly,
        daily: Math.round(csTrxMonthly / config.daysPerMonth),
        isCurrency: false,
      },
      {
        label: 'Rating',
        monthly: csRatingMonthly,
        daily: Math.round(csRatingMonthly / config.daysPerMonth),
        isCurrency: false,
      },
    ],
  };

  const seOmzetMonthly = (slsOmzet * config.seOmzetFactor) / config.shiftCount;
  const seTrxMonthly = Math.round((slsTrx * config.seTrxFactor) / config.shiftCount);

  const se: ShiftTargetCard = {
    label: 'Target Shift SE',
    scope: `${branchLabel} SLS`,
    rows: [
      {
        label: 'Omzet',
        monthly: seOmzetMonthly,
        daily: seOmzetMonthly / config.daysPerMonth,
        isCurrency: true,
      },
      {
        label: 'Transaksi',
        monthly: seTrxMonthly,
        daily: Math.round(seTrxMonthly / config.daysPerMonth),
        isCurrency: false,
      },
    ],
  };

  const tcDoneMonthly = Math.round(srvTrx * config.tcDoneFactor);
  const tc: ShiftTargetCard = {
    label: 'Target TC',
    scope: 'Teknisi',
    rows: [
      {
        label: 'HP Done',
        monthly: tcDoneMonthly,
        daily: Math.round(tcDoneMonthly / config.daysPerMonth),
        isCurrency: false,
      },
    ],
  };

  const achTeknisi: AchTeknisiRow[] = Array.from({ length: 12 }, (_, index) => {
    const target = Math.round((srvTrxTarget[index] ?? 0) * config.tcDoneFactor);
    const doneReady = doneReadyByMonth[index] ?? 0;
    return {
      month: index + 1,
      monthName: INDONESIAN_MONTHS[index],
      target,
      doneReady,
      capaian: target > 0 ? (doneReady / target) * 100 : null,
    };
  });

  const totalTarget = sum(achTeknisi.map((row) => row.target));
  const totalDoneReady = sum(achTeknisi.map((row) => row.doneReady));

  return {
    month: shiftMonth,
    monthName: INDONESIAN_MONTHS[m] ?? '',
    cs,
    se,
    tc,
    achTeknisi,
    achTeknisiTotals: {
      target: totalTarget,
      doneReady: totalDoneReady,
      capaian: totalTarget > 0 ? (totalDoneReady / totalTarget) * 100 : null,
    },
  };
}

export function buildExpectedSection(params: {
  srvOmzetTarget: number[];
  srvKontribusi: number[];
  slsOmzetTarget: number[];
  slsKontribusi: number[];
  config: OutletTargetConfigDto;
}): OutletTargetReportResponse['expected'] {
  const { srvOmzetTarget, srvKontribusi, slsOmzetTarget, slsKontribusi, config } = params;

  const rows: ExpectedMonthRow[] = Array.from({ length: 12 }, (_, index) => {
    const srvTarget = srvOmzetTarget[index] ?? 0;
    const slsTarget = slsOmzetTarget[index] ?? 0;
    const srvOmzet = srvTarget * (1 + config.expectedSrvPct / 100);
    const slsOmzet = slsTarget * (1 + config.expectedSlsPct / 100);
    return {
      month: index + 1,
      monthName: INDONESIAN_MONTHS[index],
      srvTarget,
      srvKontribusi: srvKontribusi[index] ?? 0,
      srvOmzet,
      slsTarget,
      slsKontribusi: slsKontribusi[index] ?? 0,
      slsOmzet,
      totalTarget: srvTarget + slsTarget,
      totalOmzet: srvOmzet + slsOmzet,
    };
  });

  const totalSrvTarget = sum(rows.map((row) => row.srvTarget));
  const totalSlsTarget = sum(rows.map((row) => row.slsTarget));
  const totalTarget = totalSrvTarget + totalSlsTarget;
  const totalSrvOmzet = sum(rows.map((row) => row.srvOmzet));
  const totalSlsOmzet = sum(rows.map((row) => row.slsOmzet));
  const totalOmzet = totalSrvOmzet + totalSlsOmzet;

  return {
    rows,
    totalSrvTarget,
    totalSlsTarget,
    totalTarget,
    totalSrvOmzet,
    totalSlsOmzet,
    totalOmzet,
    srvGrowPct:
      totalSrvTarget > 0 ? ((totalSrvOmzet - totalSrvTarget) / totalSrvTarget) * 100 : null,
    slsGrowPct:
      totalSlsTarget > 0 ? ((totalSlsOmzet - totalSlsTarget) / totalSlsTarget) * 100 : null,
    totalGrowPct: totalTarget > 0 ? ((totalOmzet - totalTarget) / totalTarget) * 100 : null,
  };
}

export function buildGroupShares(
  branches: Array<{
    branchId: string;
    branchCode: string;
    branchName: string;
    srvTarget: number;
    slsTarget: number;
    srvRealisasi: number;
    slsRealisasi: number;
  }>,
): OutletGroupShareRow[] {
  const grandTotalTarget = sum(branches.map((branch) => branch.srvTarget + branch.slsTarget));

  return branches.map((branch) => {
    const totalTarget = branch.srvTarget + branch.slsTarget;
    const totalRealisasi = branch.srvRealisasi + branch.slsRealisasi;
    return {
      branchId: branch.branchId,
      branchCode: branch.branchCode,
      branchName: branch.branchName,
      srvTarget: branch.srvTarget,
      slsTarget: branch.slsTarget,
      totalTarget,
      srvRealisasi: branch.srvRealisasi,
      slsRealisasi: branch.slsRealisasi,
      totalRealisasi,
      porsiPct: grandTotalTarget > 0 ? (totalTarget / grandTotalTarget) * 100 : null,
      pencapaian: totalTarget > 0 ? (totalRealisasi / totalTarget) * 100 : null,
    };
  });
}
