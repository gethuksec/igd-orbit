// IGDERP-241 (D5): server-side 72mm thermal receipt HTML (new sales-faktur design).
// Pure builder — shared by the Gotenberg PDF path and unit-tested without it.
// Keep this dependency-free so the template stays identical everywhere.
// Design: Source Code Pro monospace, no Rp prefix, comma thousands,
// Tier/Kode/Yth rows, Rincian Pembayaran, kritik-saran + +0700 timestamp.

export interface ReceiptLineItem {
  name: string;
  sku?: string;
  quantity: number;
  unitPrice: number;
  discountAmount?: number;
}

export interface ReceiptData {
  storeName: string;
  storeTagline?: string;
  branchName?: string;
  branchAddress?: string;
  branchPhone?: string;
  transactionNumber: string;
  createdAt: string | Date;
  cashierName?: string;
  /** Salesperson display name (falls back to cashier). */
  salespersonName?: string;
  /** Payment term display name (Tunai / Tempo …). */
  termName?: string;
  customerName?: string;
  customerCode?: string;
  customerTier?: string;
  items: ReceiptLineItem[];
  subtotal: number;
  discountAmount: number;
  taxAmount: number;
  total: number;
  paymentMethod?: string;
  paidAmount?: number;
  changeAmount?: number;
  isPaid: boolean;
  receiptNotes?: string;
  /** kritik-saran line (settings override, design default). */
  feedbackLine?: string;
  /** Offline queue print: OFF- number + provisional mark, no LUNAS stamp. */
  provisional?: boolean;
  isShipped?: boolean;
  expeditionName?: string | null;
  trackingNumber?: string | null;
  shippingCost?: number;
  shippingAddress?: string | null;
  shippingBearer?: 'BUYER' | 'NONE' | string | null;
}

export function escapeHtml(s: string | number | null | undefined): string {
  return String(s ?? '--').replace(/[&<>"']/g, (c) => {
    switch (c) {
      case '&':
        return '&amp;';
      case '<':
        return '&lt;';
      case '>':
        return '&gt;';
      case '"':
        return '&quot;';
      default:
        return '&#39;';
    }
  });
}

function formatPlain(n: number): string {
  return Math.round(Number(n) || 0).toLocaleString('en-US');
}

function formatDateShort(d: string | Date): string {
  const dt = d instanceof Date ? d : new Date(d);
  if (Number.isNaN(dt.getTime())) return '--';
  const p = (x: number) => String(x).padStart(2, '0');
  return `${p(dt.getDate())}-${p(dt.getMonth() + 1)}-${dt.getFullYear()}`;
}

function formatTimestamp(d: string | Date): string {
  const dt = d instanceof Date ? d : new Date(d);
  if (Number.isNaN(dt.getTime())) return '--';
  const p = (x: number) => String(x).padStart(2, '0');
  return `${p(dt.getDate())}-${p(dt.getMonth() + 1)}-${dt.getFullYear()} ${p(dt.getHours())}:${p(dt.getMinutes())}:${p(dt.getSeconds())} +0700`;
}

function titleCase(s: string): string {
  return s.replace(/^\w/, (c) => c.toUpperCase());
}

function formatShippingBearer(v?: string | null): string | null {
  if (v === 'BUYER') return 'Ditanggung Pembeli';
  if (v === 'NONE') return 'Tanpa Ongkir';
  return null;
}

export function buildSalesReceiptHtml(d: ReceiptData): string {
  const itemBlocks = d.items
    .map((it) => {
      const qty = Number(it.quantity) || 0;
      const price = Number(it.unitPrice) || 0;
      const line = qty * price - (Number(it.discountAmount) || 0);
      const name = escapeHtml(it.name);
      return `<div class="item"><div>- ${name}</div><div class="ind row"><span>${qty} PCS X ${formatPlain(price)}</span><span>${formatPlain(line)}</span></div></div>`;
    })
    .join('\n');

  const totalQty = d.items.reduce((s, it) => s + (Number(it.quantity) || 0), 0);
  const paid = Number(d.paidAmount) || 0;
  const methodLabel = titleCase(String(d.paymentMethod || (d.isPaid ? 'Tunai' : 'Belum')));
  const meta: Array<[string, string]> = [
    ['Tanggal', formatDateShort(d.createdAt)],
    ['Termin', d.termName || (d.isPaid ? 'Tunai' : '--')],
    ['Sales', d.salespersonName || d.cashierName || 'System'],
    ['Yth', d.customerName || 'Walk-in'],
    ['Kode', d.customerCode || '--'],
    ['Tier', d.customerTier || '--'],
  ];
  const metaRows = meta
    .map(([k, v]) => `<div class="meta"><span>${k}</span><span>:</span><span>${escapeHtml(v)}</span></div>`)
    .join('\n');

  const shippingCost = Number(d.shippingCost) || 0;
  const bearerLabel = formatShippingBearer(d.shippingBearer);
  const showShipping =
    !!d.isShipped || !!d.expeditionName || shippingCost > 0;
  const shippingBlock = showShipping
    ? `<section class="ship">
    <div class="meta"><span>Ekspedisi</span><span>:</span><span>${escapeHtml(d.expeditionName || '--')}</span></div>
    ${bearerLabel ? `<div class="meta"><span>Ongkir</span><span>:</span><span>${escapeHtml(bearerLabel)}</span></div>` : ''}
    ${d.trackingNumber ? `<div class="meta"><span>Resi</span><span>:</span><span>${escapeHtml(d.trackingNumber)}</span></div>` : ''}
    ${d.shippingAddress ? `<div class="meta"><span>Alamat Kirim</span><span>:</span><span>${escapeHtml(d.shippingAddress)}</span></div>` : ''}
  </section>`
    : '';

  return `<!DOCTYPE html>
<html lang="id"><head><meta charset="utf-8">
<style>
  * { margin: 0; padding: 0; box-sizing: border-box; }
  body { width: 72mm; font-family: "Source Code Pro", "Courier New", Courier, monospace; font-size: 11px; line-height: 1.45; color: #000; padding: 2mm; }
  header { text-align: center; }
  .b { font-weight: bold; }
  .meta { display: grid; grid-template-columns: 64px 12px 1fr; line-height: 1.7; }
  .items { margin-top: 14px; }
  .ship { margin-top: 10px; }
  .item { margin-bottom: 10px; line-height: 1.6; }
  .ind { padding-left: 12px; }
  .row { display: flex; justify-content: space-between; gap: 8px; }
  .tot { border-top: 1px dashed #000; margin-top: 12px; padding-top: 8px; }
  .tot .rule { border-top: 1px dashed #000; margin-top: 6px; padding-top: 6px; font-weight: bold; }
  .pay { margin-top: 10px; }
  .pay .rule { border-top: 1px dashed #000; margin-top: 6px; padding-top: 6px; font-weight: bold; }
  footer { margin-top: 10px; }
  .ts { text-align: center; padding-top: 20px; }
</style></head><body>
  <header><div class="b">Faktur</div><div class="b">${escapeHtml(d.storeName || d.branchName || '')} - Sales</div><div>${escapeHtml(d.branchAddress || '')}</div><div>Kec. Sumbersari, Kab. Jember, Jawa Timur 68122</div><div>${escapeHtml(d.branchPhone || '')}</div><div class="b" style="padding-top:14px">${escapeHtml(d.transactionNumber)}${d.provisional ? ' (OFFLINE)' : ''}</div></header>
  <section style="margin-top:26px">${metaRows}</section>
  ${shippingBlock}
  <section class="items">${itemBlocks}</section>
  <section class="tot">
    <div class="row"><span>Total Qty</span><span>${totalQty}</span></div>
    <div class="row"><span>Sub Total</span><span>${formatPlain(d.subtotal)}</span></div>
    ${shippingCost > 0 ? `<div class="row"><span>Ongkir</span><span>${formatPlain(shippingCost)}</span></div>` : ''}
    <div class="row rule"><span>Total Faktur</span><span>${formatPlain(d.total)}</span></div>
  </section>
  <section class="pay">
    <div>Rincian Pembayaran</div>
    <div class="row"><span>Bayar ${escapeHtml(methodLabel)}</span><span>${formatPlain(paid)}</span></div>
    <div class="row rule"><span>Total Terbayar</span><span>${formatPlain(d.isPaid ? paid : 0)}</span></div>
  </section>
  <footer><div>*Harga dalam Rupiah</div><div>*Kritik dan saran : ${escapeHtml(d.feedbackLine || '0857 0402 5992')}</div><div class="ts">${formatTimestamp(d.createdAt)}</div></footer>
</body></html>`;
}
