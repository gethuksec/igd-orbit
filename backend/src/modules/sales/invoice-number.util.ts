/**
 * Notion PoS / Sales invoice numbering helpers.
 *
 * - Sales / PoS: SP{YY}{MM}{DD}-{NNN}
 * - Sales return linked to invoice: {transactionNumber}-R{n}
 * - Sales return Tanpa Faktur: SP{YY}{MM}{DD}-R{NNN}
 *
 * Dates and daily sequences follow global Asia/Jakarta (WIB) calendar days.
 * Legacy TRX-* / RET-* numbers remain untouched.
 */
const WIB_OFFSET_MS = 7 * 60 * 60 * 1000;
const SEQUENCE_PAD = 3;

export interface WibDateParts {
  year: string;
  month: string;
  day: string;
  yymmdd: string;
}

export function getWibDateParts(date: Date = new Date()): WibDateParts {
  const wib = new Date(date.getTime() + WIB_OFFSET_MS);
  const year = String(wib.getUTCFullYear());
  const month = String(wib.getUTCMonth() + 1).padStart(2, '0');
  const day = String(wib.getUTCDate()).padStart(2, '0');
  return {
    year,
    month,
    day,
    yymmdd: `${year.slice(-2)}${month}${day}`,
  };
}

export function salesInvoicePrefix(date: Date = new Date()): string {
  return `SP${getWibDateParts(date).yymmdd}`;
}

function padSequence(sequence: number): string {
  const safe = Number.isFinite(sequence) && sequence > 0 ? Math.trunc(sequence) : 1;
  return String(safe).padStart(SEQUENCE_PAD, '0');
}

export function formatSalesInvoiceNumber(
  date: Date,
  sequence: number,
): string {
  return `${salesInvoicePrefix(date)}-${padSequence(sequence)}`;
}

export function formatLinkedSalesReturnNumber(
  transactionNumber: string,
  sequence: number,
): string {
  const safe =
    Number.isFinite(sequence) && sequence > 0 ? Math.trunc(sequence) : 1;
  return `${transactionNumber}-R${safe}`;
}

export function formatManualSalesReturnNumber(
  date: Date,
  sequence: number,
): string {
  return `${salesInvoicePrefix(date)}-R${padSequence(sequence)}`;
}

export function parseSalesInvoiceSequence(
  value: string,
  prefix: string,
): number | null {
  if (typeof value !== 'string') return null;
  const head = `${prefix}-`;
  if (!value.startsWith(head)) return null;
  const suffix = value.slice(head.length);
  if (!/^\d+$/.test(suffix)) return null;
  const n = Number(suffix);
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}

export function parseManualSalesReturnSequence(
  value: string,
  prefix: string,
): number | null {
  if (typeof value !== 'string') return null;
  const head = `${prefix}-R`;
  if (!value.startsWith(head)) return null;
  const suffix = value.slice(head.length);
  if (!/^\d+$/.test(suffix)) return null;
  const n = Number(suffix);
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}

export function nextSequenceFromNumbers(
  numbers: string[],
  parse: (value: string) => number | null,
): number {
  let max = 0;
  for (const number of numbers ?? []) {
    const seq = parse(number);
    if (seq !== null && seq > max) max = seq;
  }
  return max + 1;
}

async function fetchMatchingNumbers(
  delegate: any,
  field: string,
  startsWith: string,
): Promise<string[]> {
  if (!delegate || typeof delegate.findMany !== 'function') return [];
  const rows = await delegate.findMany({
    where: { [field]: { startsWith } },
    select: { [field]: true },
  });
  if (!Array.isArray(rows)) return [];
  return rows
    .map((row: any) => row?.[field])
    .filter((value: any): value is string => typeof value === 'string');
}

export async function nextSalesInvoiceNumber(
  db: any,
  date: Date = new Date(),
): Promise<string> {
  const prefix = salesInvoicePrefix(date);
  const numbers = await fetchMatchingNumbers(
    db?.salesTransaction,
    'transactionNumber',
    `${prefix}-`,
  );
  const sequence = nextSequenceFromNumbers(numbers, (value) =>
    parseSalesInvoiceSequence(value, prefix),
  );
  return formatSalesInvoiceNumber(date, sequence);
}

export async function nextManualSalesReturnNumber(
  db: any,
  date: Date = new Date(),
): Promise<string> {
  const prefix = salesInvoicePrefix(date);
  const numbers = await fetchMatchingNumbers(
    db?.salesReturn,
    'returnNumber',
    `${prefix}-R`,
  );
  const sequence = nextSequenceFromNumbers(numbers, (value) =>
    parseManualSalesReturnSequence(value, prefix),
  );
  return formatManualSalesReturnNumber(date, sequence);
}

export const MAX_UNIQUE_NUMBER_ATTEMPTS = 5;

export function isUniqueConstraintError(error: any): boolean {
  return error?.code === 'P2002';
}

/**
 * Re-run an operation when a unique constraint (daily invoice sequence)
 * collides with a concurrent writer. The callback must regenerate the number
 * on every attempt so the retry sees the winner row and advances the sequence.
 */
export async function retryOnUniqueCollision<T>(
  operation: (attempt: number) => Promise<T>,
  maxAttempts: number = MAX_UNIQUE_NUMBER_ATTEMPTS,
): Promise<T> {
  let lastError: any;
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    try {
      return await operation(attempt);
    } catch (error) {
      if (!isUniqueConstraintError(error) || attempt >= maxAttempts - 1) {
        throw error;
      }
      lastError = error;
    }
  }
  throw lastError;
}
