import type { ServiceReportStatusBucket } from '@/services/service-reports.service';

export const STATUS_BUCKETS: ReadonlyArray<{
  bucket: ServiceReportStatusBucket;
  label: string;
}> = [
  { bucket: 'ON PROSES', label: 'On Proses' },
  { bucket: 'CANCEL', label: 'Cancel' },
  { bucket: 'READY', label: 'Ready' },
  { bucket: 'KOMPLAIN', label: 'Komplain' },
  { bucket: 'SELESAI DIAMBIL', label: 'Selesai Diambil' },
  { bucket: 'KOMPLAIN DIAMBIL', label: 'Komplain Diambil' },
  { bucket: 'CANCEL DIAMBIL', label: 'Cancel Diambil' },
];

const numberFormatter = new Intl.NumberFormat('id-ID');
const DATE_VALUE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

export function formatNumber(value: number | null | undefined): string {
  const safe = typeof value === 'number' && Number.isFinite(value) ? value : 0;
  return numberFormatter.format(safe);
}

export function formatRupiah(value: number | null | undefined): string {
  return `Rp ${formatNumber(value)}`;
}

export function countStatus(
  counts: Partial<Record<ServiceReportStatusBucket, number>> | null | undefined,
  bucket: ServiceReportStatusBucket,
): number {
  const value = counts?.[bucket];
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

export function toDateInputValue(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function getDefaultDateRange(): { from: string; to: string } {
  const now = new Date();
  const firstDayOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);
  return {
    from: toDateInputValue(firstDayOfMonth),
    to: toDateInputValue(now),
  };
}

export function resolveDateParam(value: string | null, fallback: string): string {
  return value && DATE_VALUE_PATTERN.test(value) ? value : fallback;
}

export interface ReportLinkParams {
  branchId?: string;
  from: string;
  to: string;
}

export function buildStatusNotesLink({
  branchId = '',
  from,
  to,
  bucket,
}: ReportLinkParams & { bucket: ServiceReportStatusBucket }): string {
  const params = new URLSearchParams();
  if (branchId) params.set('branchId', branchId);
  params.set('from', from);
  params.set('to', to);
  params.set('technicianId', 'all');
  params.set('statusBucket', bucket);
  return `/reports/service/notes?${params.toString()}`;
}

export function buildTechnicianNotesLink({
  branchId = '',
  from,
  to,
  technicianId,
  bucket,
}: ReportLinkParams & {
  technicianId: string;
  bucket: ServiceReportStatusBucket;
}): string {
  const params = new URLSearchParams();
  if (branchId) params.set('branchId', branchId);
  params.set('from', from);
  params.set('to', to);
  params.set('technicianId', technicianId);
  params.set('statusBucket', bucket);
  return `/reports/service/notes?${params.toString()}`;
}
