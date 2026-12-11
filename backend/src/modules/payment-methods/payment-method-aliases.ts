/**
 * IGDERP-388 — canonical payment method codes + legacy alias normalization.
 *
 * Canonical set (stored in `payment_methods.code`, also the only values the
 * POS/Sales/SR flows persist since this change):
 *   cash | transfer | e-wallet | card | credit | deposit
 *
 * History: the POS frontend sent `e_wallet`/`credit_card`, the service-order
 * flow uses `qris`/`e_wallet`/`debit_card`, and the XLSX import accepts
 * display strings (Bayar Tunai, QRIS, Bank Transfer, Kartu, ...). All of
 * those keep working — they normalize to a canonical code here, and unknown
 * values fail fast quoting the offender.
 */
export const PAYMENT_METHOD_CODES = [
  'cash',
  'transfer',
  'e-wallet',
  'card',
  'credit',
  'deposit',
] as const;

export type PaymentMethodCode = (typeof PAYMENT_METHOD_CODES)[number];

export type PaymentMethodSurface = 'pos' | 'sr' | 'service';

/** Separator-stripped legacy spellings -> canonical code. */
const ALIAS_BY_FLAT: Record<string, string> = {
  tunai: 'cash',
  bayartunai: 'cash',
  transfer: 'transfer',
  banktransfer: 'transfer',
  bank: 'transfer',
  ewallet: 'e-wallet',
  ewalletcash: 'e-wallet',
  qris: 'e-wallet',
  ovo: 'e-wallet',
  dana: 'e-wallet',
  gopay: 'e-wallet',
  kartu: 'card',
  kartukredit: 'card',
  kartudebit: 'card',
  creditcard: 'card',
  debitcard: 'card',
  debit: 'card',
  kredit: 'credit',
  tempo: 'credit',
  termin: 'credit',
  deposit: 'deposit',
  depositpelanggan: 'deposit',
};

/**
 * Normalize any legacy/display spelling to a canonical method code.
 * Returns '' for empty input and passes unknown values through untouched —
 * the resolver rejects those with a 400 quoting the original value.
 */
export function normalizePaymentMethodCode(v: unknown): string {
  const t = String(v ?? '').toLowerCase().trim();
  if (!t) return '';
  if ((PAYMENT_METHOD_CODES as readonly string[]).includes(t)) return t;
  const flat = t.replace(/[\s_\-]+/g, '');
  return ALIAS_BY_FLAT[flat] ?? t;
}
