import { format } from 'date-fns';
import { id } from 'date-fns/locale';

/**
 * Format currency to Indonesian Rupiah
 */
export function formatCurrency(amount: number): string {
  return new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(amount);
}

/**
 * Format number with Indonesian locale
 */
export function formatNumber(num: number): string {
  return new Intl.NumberFormat('id-ID').format(num);
}

/**
 * Format date with Indonesian locale
 */
export function formatDate(date: Date | string, formatStr: string = 'dd MMMM yyyy'): string {
  return format(new Date(date), formatStr, { locale: id });
}

/**
 * Format date for HTML input type="date" (YYYY-MM-DD)
 */
export function formatDateForInput(date: Date | string | null | undefined): string {
  if (!date) return '';
  const d = new Date(date);
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/**
 * Format date-time with Indonesian locale
 */
export function formatDateTime(date: Date | string): string {
  return format(new Date(date), 'dd MMM yyyy HH:mm', { locale: id });
}

const WIB_TIME_ZONE = 'Asia/Jakarta';

function toValidDate(date: Date | string | null | undefined): Date | null {
  if (!date) return null;
  const d = date instanceof Date ? date : new Date(date);
  return Number.isNaN(d.getTime()) ? null : d;
}

function wibParts(d: Date): Record<string, string> {
  const parts = new Intl.DateTimeFormat('id-ID', {
    timeZone: WIB_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    hourCycle: 'h23',
  }).formatToParts(d);
  const out: Record<string, string> = {};
  for (const p of parts) if (p.type !== 'literal') out[p.type] = p.value;
  return out;
}

/**
 * Format time as HH:mm in Asia/Jakarta (WIB), regardless of device timezone.
 */
export function formatWibTime(date: Date | string | null | undefined): string {
  const d = toValidDate(date);
  if (!d) return '--:--';
  const p = wibParts(d);
  return `${p.hour}:${p.minute}`;
}

/**
 * Format date-time as dd MMM yyyy HH:mm in Asia/Jakarta (WIB).
 */
export function formatWibDateTime(date: Date | string | null | undefined): string {
  const d = toValidDate(date);
  if (!d) return '-';
  const dateParts = new Intl.DateTimeFormat('id-ID', {
    timeZone: WIB_TIME_ZONE,
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).formatToParts(d);
  const dp: Record<string, string> = {};
  for (const p of dateParts) if (p.type !== 'literal') dp[p.type] = p.value;
  const p = wibParts(d);
  const month = (dp.month || '').replace(/\.$/, '');
  return `${dp.day} ${month} ${dp.year} ${p.hour}:${p.minute}`;
}

/**
 * YYYY-MM-DD for the Asia/Jakarta (WIB) calendar date.
 */
export function todayWib(date: Date = new Date()): string {
  const d = toValidDate(date) ?? new Date();
  const p = wibParts(d);
  return `${p.year}-${p.month}-${p.day}`;
}

/**
 * Format relative time (e.g., "2 jam yang lalu")
 */
export function formatRelativeTime(date: Date | string): string {
  const now = new Date();
  const past = new Date(date);
  const diffMs = now.getTime() - past.getTime();
  const diffMins = Math.floor(diffMs / 60000);
  const diffHours = Math.floor(diffMs / 3600000);
  const diffDays = Math.floor(diffMs / 86400000);
  
  if (diffMins < 1) return 'Baru saja';
  if (diffMins < 60) return `${diffMins} menit yang lalu`;
  if (diffHours < 24) return `${diffHours} jam yang lalu`;
  if (diffDays < 7) return `${diffDays} hari yang lalu`;
  return formatDate(date);
}

/**
 * Format phone number
 */
export function formatPhone(phone: string): string {
  // Remove all non-digit characters
  const digits = phone.replace(/\D/g, '');
  
  // Format: 0812-3456-7890
  if (digits.length >= 10) {
    return `${digits.slice(0, 4)}-${digits.slice(4, 8)}-${digits.slice(8)}`;
  }
  return phone;
}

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

export function formatPercent(value: number | null | undefined, decimals = 1): string {
  if (value === null || value === undefined || Number.isNaN(value)) return '—';
  return `${value.toFixed(decimals)}%`;
}

export function formatSignedPercent(value: number | null | undefined, decimals = 1): string {
  if (value === null || value === undefined || Number.isNaN(value)) return '—';
  return `${value > 0 ? '+' : ''}${value.toFixed(decimals)}%`;
}

