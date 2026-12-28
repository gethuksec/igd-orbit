import { api } from './api';

export type OutletTargetStream = 'SERVICE' | 'SPAREPART';

export type OutletTargetMetric = 'OMZET' | 'TRANSAKSI' | 'CUSTOMER';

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

export interface UpsertOutletTargetItem {
  month: number;
  stream: OutletTargetStream;
  metric: OutletTargetMetric;
  target: number;
  kontribusi: number;
}

export interface UpsertOutletTargetsPayload {
  branchId: string;
  year: number;
  targets: UpsertOutletTargetItem[];
  config?: Partial<OutletTargetConfigDto>;
}

export interface ImportPreviewError {
  rowNumber: number;
  field?: string;
  message: string;
}

export interface ImportPreviewRow {
  rowNumber: number;
  stream: OutletTargetStream | null;
  metric: OutletTargetMetric | null;
  month: number | null;
  target: number | null;
  kontribusi: number | null;
  valid: boolean;
  errors: string[];
}

export interface ImportPreviewResponse {
  detectedFormat: 'ORBIT_TEMPLATE' | 'GOOGLE_SHEET';
  branchId: string;
  year: number;
  totalRows: number;
  validCount: number;
  errorCount: number;
  rows: ImportPreviewRow[];
  errors: ImportPreviewError[];
}

export interface ImportConfirmPayload {
  branchId: string;
  year: number;
  rows: UpsertOutletTargetItem[];
}

function stripEmptyParams(
  params: Record<string, string | number | undefined | null>,
): Record<string, string | number> {
  const cleaned: Record<string, string | number> = {};
  Object.entries(params).forEach(([key, value]) => {
    if (value === undefined || value === null || value === '') return;
    cleaned[key] = value;
  });
  return cleaned;
}

export const outletTargetsService = {
  async getReport(params: {
    year: number;
    branchId?: string;
    shiftMonth?: number;
  }): Promise<OutletTargetReportResponse> {
    const response = await api.get<OutletTargetReportResponse>('/outlet-targets/report', {
      params: stripEmptyParams(params),
    });
    return response.data;
  },

  async exportReport(params: {
    year: number;
    branchId?: string;
    shiftMonth?: number;
  }): Promise<Blob> {
    const response = await api.get<Blob>('/outlet-targets/report/export', {
      params: stripEmptyParams(params),
      responseType: 'blob',
    });
    return response.data;
  },

  async saveTargets(
    payload: UpsertOutletTargetsPayload,
  ): Promise<{ savedCount: number; branchId: string; year: number }> {
    const response = await api.put<{ savedCount: number; branchId: string; year: number }>(
      '/outlet-targets/targets',
      payload,
    );
    return response.data;
  },

  async downloadTemplate(params: { branchId: string; year: number }): Promise<Blob> {
    const response = await api.get<Blob>('/outlet-targets/import/template', {
      params,
      responseType: 'blob',
    });
    return response.data;
  },

  async previewImport(params: {
    file: File;
    branchId: string;
    year: number;
  }): Promise<ImportPreviewResponse> {
    const form = new FormData();
    form.append('file', params.file);
    form.append('branchId', params.branchId);
    form.append('year', String(params.year));
    const response = await api.post<ImportPreviewResponse>(
      '/outlet-targets/import/preview',
      form,
      { headers: { 'Content-Type': 'multipart/form-data' } },
    );
    return response.data;
  },

  async confirmImport(
    payload: ImportConfirmPayload,
  ): Promise<{ savedCount: number; branchId: string; year: number }> {
    const response = await api.post<{ savedCount: number; branchId: string; year: number }>(
      '/outlet-targets/import/confirm',
      payload,
    );
    return response.data;
  },
};
