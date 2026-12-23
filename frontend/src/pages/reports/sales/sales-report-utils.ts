import type { SalesReportFilters } from '@/services/sales-reports.service';

const numberFormatter = new Intl.NumberFormat('id-ID');
const decimalFormatter = new Intl.NumberFormat('id-ID', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

function toDateInputValue(date: Date): string {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

function parseDateValue(iso: string | null | undefined): Date | null {
  if (!iso) return null;
  const trimmed = iso.trim();
  if (!trimmed) return null;
  const dateOnly = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (dateOnly) {
    const date = new Date(Number(dateOnly[1]), Number(dateOnly[2]) - 1, Number(dateOnly[3]));
    return Number.isNaN(date.getTime()) ? null : date;
  }
  const parsed = new Date(trimmed);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

export function getDefaultSalesDateRange(): { dateFrom: string; dateTo: string } {
  const now = new Date();
  const firstDayOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);
  return {
    dateFrom: toDateInputValue(firstDayOfMonth),
    dateTo: toDateInputValue(now),
  };
}

export function formatRupiah(value: number): string {
  const safe = Number.isFinite(value) ? value : 0;
  const sign = safe < 0 ? '-' : '';
  return `${sign}Rp ${numberFormatter.format(Math.abs(safe))}`;
}

export function formatRupiahDec(value: number): string {
  const safe = Number.isFinite(value) ? value : 0;
  const sign = safe < 0 ? '-' : '';
  return `${sign}Rp ${decimalFormatter.format(Math.abs(safe))}`;
}

export function formatMarkupPct(pct: number | null | undefined): string {
  if (pct === null || pct === undefined || !Number.isFinite(pct)) return '-';
  return `${pct.toFixed(2)} %`;
}

export function formatDateId(iso: string | null | undefined): string {
  const date = parseDateValue(iso);
  if (!date) return '-';
  return `${pad2(date.getDate())}-${pad2(date.getMonth() + 1)}-${date.getFullYear()}`;
}

export function formatTimeId(iso: string | null | undefined): string {
  const date = parseDateValue(iso);
  if (!date) return '-';
  return `${pad2(date.getHours())}:${pad2(date.getMinutes())}:${pad2(date.getSeconds())}`;
}

export function formatDateTimeId(iso: string | null | undefined): string {
  const date = parseDateValue(iso);
  if (!date) return '-';
  return `${pad2(date.getDate())}-${pad2(date.getMonth() + 1)}-${date.getFullYear()} ${pad2(
    date.getHours(),
  )}:${pad2(date.getMinutes())}:${pad2(date.getSeconds())}`;
}

export function formatQty(qty: number, unitName?: string): string {
  const safe = Number.isFinite(qty) ? qty : 0;
  const qtyText = Number.isInteger(safe) ? String(safe) : String(Number(safe.toFixed(3)));
  const unit = unitName?.trim();
  return unit ? `${qtyText} ${unit}` : qtyText;
}

const STRING_FILTER_KEYS: ReadonlyArray<keyof SalesReportFilters> = [
  'branchId',
  'warehouseId',
  'supplierId',
  'batchNumber',
  'arStatus',
  'transactionType',
  'customerTypeId',
  'customerTierId',
  'customerId',
  'invoiceNumber',
  'paymentTermId',
  'paymentMethod',
  'cashAccountId',
  'cashierId',
  'salesPersonId',
  'status',
  'notes',
  'country',
  'province',
  'city',
  'subdistrict',
  'search',
];

export function parseSalesReportFilters(searchParams: URLSearchParams): SalesReportFilters {
  const filters: SalesReportFilters = {};

  const rawFrom = searchParams.get('dateFrom');
  const rawTo = searchParams.get('dateTo');
  const hasFrom = Boolean(rawFrom);
  const hasTo = Boolean(rawTo);
  if (!hasFrom && !hasTo) {
    const range = getDefaultSalesDateRange();
    filters.dateFrom = range.dateFrom;
    filters.dateTo = range.dateTo;
  } else {
    if (hasFrom && rawFrom) filters.dateFrom = rawFrom;
    if (hasTo && rawTo) filters.dateTo = rawTo;
  }

  STRING_FILTER_KEYS.forEach((key) => {
    const raw = searchParams.get(key);
    if (raw !== null && raw !== '') {
      (filters as unknown as Record<string, unknown>)[key] = raw;
    }
  });

  const detailProduk = searchParams.get('detailProduk');
  if (detailProduk === 'true' || detailProduk === 'false') {
    filters.detailProduk = detailProduk;
  }

  const rawPage = Number(searchParams.get('page'));
  const rawLimit = Number(searchParams.get('limit'));
  filters.page = Number.isFinite(rawPage) && rawPage > 0 ? Math.floor(rawPage) : 1;
  filters.limit = Number.isFinite(rawLimit) && rawLimit > 0 ? Math.floor(rawLimit) : 20;

  return filters;
}

export function serializeSalesReportFilters(filters: SalesReportFilters): URLSearchParams {
  const params = new URLSearchParams();
  Object.entries(filters).forEach(([key, value]) => {
    if (value === undefined || value === null || value === '') return;
    params.set(key, String(value));
  });
  return params;
}

export function buildPeriodSubtitle(
  prefix: string,
  branchLabel: string,
  dateFrom?: string,
  dateTo?: string,
): string {
  const parts: string[] = [];
  if (prefix) parts.push(prefix);
  if (branchLabel) parts.push(branchLabel);
  if (dateFrom && dateTo) {
    parts.push(`${formatDateId(dateFrom)} s.d. ${formatDateId(dateTo)}`);
  } else if (dateFrom) {
    parts.push(`sejak ${formatDateId(dateFrom)}`);
  } else if (dateTo) {
    parts.push(`s.d. ${formatDateId(dateTo)}`);
  }
  return parts.join(' · ');
}
