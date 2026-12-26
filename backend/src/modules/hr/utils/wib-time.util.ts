/**
 * WIB (Asia/Jakarta, UTC+7) date/time helpers.
 * Business calendar days are WIB days; Prisma `@db.Date` columns store the
 * date-only value as UTC midnight, independent of the server timezone.
 */
export const WIB_OFFSET_MS = 7 * 3600 * 1000;

/** UTC-midnight Date representing the WIB calendar date of `date`. */
export function wibDateOnly(date: Date = new Date()): Date {
  const w = new Date(date.getTime() + WIB_OFFSET_MS);
  return new Date(Date.UTC(w.getUTCFullYear(), w.getUTCMonth(), w.getUTCDate()));
}

/** `HH:mm` 24-hour wall time in Asia/Jakarta; `--:--` when missing/invalid. */
export function formatWibTimeHHMM(value: Date | string | null | undefined): string {
  if (!value) return '--:--';
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return '--:--';
  try {
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Jakarta',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    }).formatToParts(d);
    const hh = parts.find((p) => p.type === 'hour')?.value;
    const mm = parts.find((p) => p.type === 'minute')?.value;
    return hh && mm ? `${hh}:${mm}` : '--:--';
  } catch {
    return '--:--';
  }
}

/** `YYYY-MM-DD` calendar date in Asia/Jakarta. */
export function wibDateKey(value: Date | string | null | undefined): string {
  if (!value) return '-';
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) {
    const raw = String(value);
    return /^\d{4}-\d{2}-\d{2}/.test(raw) ? raw.slice(0, 10) : raw;
  }
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Jakarta',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(d);
    const y = parts.find((p) => p.type === 'year')?.value;
    const m = parts.find((p) => p.type === 'month')?.value;
    const day = parts.find((p) => p.type === 'day')?.value;
    return y && m && day ? `${y}-${m}-${day}` : String(value).slice(0, 10);
  } catch {
    return String(value).slice(0, 10);
  }
}
