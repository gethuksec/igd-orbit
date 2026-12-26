/**
 * Convert a form/API value to a finite number, preserving 0 as a real value.
 * Empty strings, whitespace, null, undefined, and non-finite values become null.
 */
export function toNullableNumber(v: unknown): number | null {
  if (v === null || v === undefined) return null;

  if (typeof v === 'string') {
    if (v.trim() === '') return null;
    const parsed = Number(v);
    if (!Number.isFinite(parsed)) return null;
    return parsed === 0 ? 0 : parsed;
  }

  if (typeof v === 'number') {
    if (!Number.isFinite(v)) return null;
    return v === 0 ? 0 : v;
  }

  return null;
}

/**
 * Format an integer with Indonesian thousand dots (e.g. 150000 -> "150.000").
 */
export function formatDotInteger(
  value: number | null | undefined,
  opts: { allowNegative?: boolean } = {},
): string {
  if (value === null || value === undefined || Number.isNaN(value)) return '';
  if (!Number.isFinite(value)) return '';

  const truncated = Math.trunc(value);
  if (truncated === 0) return '0';

  const allowNegative = opts.allowNegative ?? false;
  const negative = truncated < 0 && allowNegative;
  const digits = String(Math.abs(truncated)).replace(/\B(?=(\d{3})+(?!\d))/g, '.');

  return `${negative ? '-' : ''}${digits}`;
}

/**
 * Parse a dot-formatted integer string (including pasted "Rp 150.000").
 */
export function parseDotInteger(
  raw: string,
  opts: { allowNegative?: boolean } = {},
): number | null {
  const allowNegative = opts.allowNegative ?? false;
  const negative = allowNegative && raw.trim().startsWith('-');
  const digits = raw.replace(/\D/g, '');

  if (digits === '') return null;

  const parsed = Number(digits);
  if (!Number.isFinite(parsed)) return null;
  if (parsed === 0) return 0;

  return negative ? -parsed : parsed;
}

/**
 * Format a plain numeric draft without thousand separators.
 */
export function formatNumberDraft(value: number | null | undefined): string {
  if (value === null || value === undefined || Number.isNaN(value)) return '';
  if (!Number.isFinite(value)) return '';
  if (value === 0) return '0';
  return String(value);
}

/**
 * Sanitize a typed numeric string into an intermediate display string and parsed number.
 */
export function sanitizeNumberInput(
  raw: string,
  opts: { integer?: boolean; allowNegative?: boolean } = {},
): { display: string; parsed: number | null } {
  const integer = opts.integer ?? true;
  const allowNegative = opts.allowNegative ?? false;
  const negative = allowNegative && raw.trimStart().startsWith('-');

  if (integer) {
    const digits = raw.replace(/\D/g, '');
    if (digits === '') {
      return { display: negative ? '-' : '', parsed: null };
    }

    const normalizedDigits = digits.replace(/^0+(?=\d)/, '');
    const numeric = Number(normalizedDigits);
    const parsed = Number.isFinite(numeric)
      ? negative && numeric !== 0
        ? -numeric
        : numeric
      : null;

    return {
      display: `${negative ? '-' : ''}${normalizedDigits}`,
      parsed,
    };
  }

  let body = '';
  let hasDecimal = false;

  for (const char of raw) {
    if (char >= '0' && char <= '9') {
      body += char;
    } else if ((char === '.' || char === ',') && !hasDecimal) {
      body += '.';
      hasDecimal = true;
    }
  }

  body = body.replace(/^0+(?=\d)/, '');
  body = body.replace(/^0+(?=\.)/, '0');

  const display = `${negative ? '-' : ''}${body}`;

  if (body === '' || body === '.') {
    return { display, parsed: null };
  }

  const numeric = Number(body);
  if (!Number.isFinite(numeric)) {
    return { display, parsed: null };
  }

  return {
    display,
    parsed: negative && numeric !== 0 ? -numeric : numeric,
  };
}
