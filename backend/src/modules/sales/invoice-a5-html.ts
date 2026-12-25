// A5 landscape Nota Penjualan HTML builder for Gotenberg PDF export.
// Pure/dependency-free so it can be unit-tested without Gotenberg or Nest.

function escapeHtml(s: string | number | null | undefined): string {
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

export interface SalesInvoiceBranch {
  id: string;
  name: string;
  phone: string | null;
  address: string | null;
}

export interface SalesInvoiceCustomer {
  id: string;
  name: string;
  phone: string | null;
  address: string | null;
}

export interface SalesInvoiceItem {
  id: string;
  productId: string;
  barcode: string | null;
  sku: string | null;
  productName: string | null;
  unitName?: string | null;
  quantity: number;
  unitPrice: number;
  discountAmount: number;
  subtotal: number;
}

export interface SalesInvoicePayment {
  id: string;
  label: string;
  method: string;
  amount: number;
  paidAt: string | null;
}

export interface SalesInvoiceDetail {
  id: string;
  invoiceNumber: string;
  date: string | null;
  dueDate: string | null;
  status: string;
  paymentStatus: string;
  transactionType: string;
  branch: SalesInvoiceBranch | null;
  warehouseId: string | null;
  customer: SalesInvoiceCustomer | null;
  salesPersonName: string | null;
  cashierName: string | null;
  paymentTermName: string | null;
  notes: string | null;
  items: SalesInvoiceItem[];
  totalQty: number;
  subtotal: number;
  discountAmount: number;
  taxAmount: number;
  totalFaktur: number;
  payments: SalesInvoicePayment[];
  totalTerbayar: number;
  isShipped?: boolean;
  expeditionId?: string | null;
  expeditionCode?: string | null;
  expeditionName?: string | null;
  shippingCost?: number;
  trackingNumber?: string | null;
  shippingAddress?: string | null;
  shippingBearer?: 'BUYER' | 'NONE' | string | null;
}

function text(
  value: string | number | null | undefined,
  fallback = '-',
): string {
  if (value === null || value === undefined || value === '') {
    return escapeHtml(fallback);
  }
  return escapeHtml(value);
}

function formatShippingBearer(v?: string | null): string | null {
  if (v === 'BUYER') return 'Ditanggung Pembeli';
  if (v === 'NONE') return 'Tanpa Ongkir';
  return null;
}

function formatPlainNumber(value: number): string {
  const safe = Number.isFinite(Number(value)) ? Number(value) : 0;
  const rounded = Math.round((safe + Number.EPSILON) * 100) / 100;
  const [intPart, fracPart = ''] = rounded.toFixed(2).split('.');
  const cleanedFrac = fracPart.replace(/0+$/, '');
  const grouped = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return cleanedFrac ? `${grouped},${cleanedFrac}` : grouped;
}

function formatRupiah(value: number): string {
  const safe = Number.isFinite(Number(value)) ? Number(value) : 0;
  const sign = safe < 0 ? '-' : '';
  return `${sign}Rp ${formatPlainNumber(Math.abs(safe))}`;
}

function formatQty(qty: number, unitName?: string | null): string {
  const safe = Number.isFinite(Number(qty)) ? Number(qty) : 0;
  const qtyText = Number.isInteger(safe)
    ? String(safe)
    : String(Number(safe.toFixed(3)));
  const unit = unitName?.trim();
  return unit ? `${qtyText} ${unit}` : qtyText;
}

function formatDateId(iso: string | null | undefined): string {
  if (!iso) return '-';
  const trimmed = String(iso).trim();
  if (!trimmed) return '-';
  const isoPrefix = /^(\d{4})-(\d{2})-(\d{2})/.exec(trimmed);
  if (isoPrefix) {
    return `${isoPrefix[3]}-${isoPrefix[2]}-${isoPrefix[1]}`;
  }
  const date = new Date(trimmed);
  if (Number.isNaN(date.getTime())) return '-';
  const p = (x: number) => String(x).padStart(2, '0');
  return `${p(date.getDate())}-${p(date.getMonth() + 1)}-${date.getFullYear()}`;
}

export function buildInvoiceA5Html(detail: SalesInvoiceDetail): string {
  const branch = detail.branch;
  const customer = detail.customer;
  const signer = detail.salesPersonName || detail.cashierName || '';
  const items = detail.items ?? [];
  const payments = detail.payments ?? [];

  const itemRows = items.length
    ? items
        .map((item, index) => {
          const barcode = item.barcode || item.sku || '-';
          return `<tr>
            <td class="num no">${index + 1}</td>
            <td class="mono barcode">${text(barcode)}</td>
            <td class="product">${text(item.productName)}</td>
            <td class="num mono">${escapeHtml(formatQty(item.quantity, item.unitName))}</td>
            <td class="num mono">${escapeHtml(formatRupiah(item.unitPrice))}</td>
            <td class="num mono">${escapeHtml(formatRupiah(item.discountAmount))}</td>
            <td class="num mono strong">${escapeHtml(formatRupiah(item.subtotal))}</td>
          </tr>`;
        })
        .join('\n')
    : `<tr><td colspan="7" class="empty">Tidak ada item</td></tr>`;

  const paymentRows = payments.length
    ? payments
        .map(
          (payment) => `<div class="row">
            <span>${text(payment.label)}</span>
            <span class="value">${escapeHtml(formatRupiah(payment.amount))}</span>
          </div>`,
        )
        .join('\n')
    : `<div class="row">
        <span>Pembayaran</span>
        <span class="value">-</span>
      </div>`;

  const discountRow =
    detail.discountAmount > 0
      ? `<div class="row">
          <span>Diskon Faktur</span>
          <span class="value">${escapeHtml(formatRupiah(detail.discountAmount))}</span>
        </div>`
      : '';
  const taxRow =
    detail.taxAmount > 0
      ? `<div class="row">
          <span>Pajak</span>
          <span class="value">${escapeHtml(formatRupiah(detail.taxAmount))}</span>
        </div>`
      : '';
  const shippingCost =
    Number.isFinite(Number(detail.shippingCost)) ? Number(detail.shippingCost) : 0;
  const shippingRow =
    shippingCost > 0
      ? `<div class="row">
          <span>Ongkir</span>
          <span class="value">${escapeHtml(formatRupiah(shippingCost))}</span>
        </div>`
      : '';
  const showShipping = !!detail.isShipped || !!detail.expeditionName;
  const bearerLabel = formatShippingBearer(detail.shippingBearer);
  const shippingInfoRows = showShipping
    ? `
      <span class="label">Ekspedisi</span><span>${text(detail.expeditionName)}</span>
      ${bearerLabel ? `<span class="label">Ongkir</span><span>${escapeHtml(bearerLabel)}</span>` : ''}
      <span class="label">No. Resi</span><span>${text(detail.trackingNumber)}</span>
      <span class="label">Alamat Kirim</span><span>${text(detail.shippingAddress)}</span>`
    : '';

  const branchMeta = [
    branch?.phone
      ? `<div class="branch-meta">${text(branch.phone)}</div>`
      : '',
    branch?.address
      ? `<div class="branch-meta">${text(branch.address)}</div>`
      : '',
  ]
    .filter(Boolean)
    .join('');

  const customerAddress = customer?.address
    ? `<div class="customer-meta">${text(customer.address)}</div>`
    : '';

  return `<!DOCTYPE html>
<html lang="id">
<head>
<meta charset="utf-8">
<title>Nota Penjualan ${text(detail.invoiceNumber)}</title>
<style>
  @page { size: A5 landscape; margin: 8mm; }
  * { box-sizing: border-box; margin: 0; padding: 0; }
  html, body { width: 194mm; }
  body {
    font-family: Arial, Helvetica, "Liberation Sans", sans-serif;
    font-size: 10px;
    line-height: 1.3;
    color: #000;
    -webkit-print-color-adjust: exact;
    print-color-adjust: exact;
  }
  .page { width: 194mm; min-height: 132mm; display: flex; flex-direction: column; }
  .mono { font-family: "DejaVu Sans Mono", "Liberation Mono", "Courier New", monospace; }
  .strong { font-weight: 700; }
  header {
    display: flex;
    justify-content: space-between;
    align-items: flex-start;
    gap: 6mm;
    padding-bottom: 2.5px;
    border-bottom: 1px solid #000;
  }
  .branch-name { font-size: 12px; font-weight: 700; line-height: 1.2; }
  .branch-meta { font-size: 9px; color: #222; }
  .doc-right { text-align: right; flex-shrink: 0; }
  .doc-title { font-size: 11px; font-weight: 700; letter-spacing: 0.4px; }
  .doc-number { font-family: "DejaVu Sans Mono", "Liberation Mono", "Courier New", monospace; font-size: 12px; font-weight: 700; }
  .info {
    display: flex;
    justify-content: space-between;
    gap: 6mm;
    padding: 3px 0;
    border-bottom: 1px solid #000;
  }
  .info-left { flex: 1; min-width: 0; }
  .info-label { color: #333; }
  .customer-meta { color: #222; word-break: break-word; }
  .info-right {
    display: grid;
    grid-template-columns: 22mm 1fr;
    column-gap: 2mm;
    row-gap: 0.5px;
    min-width: 62mm;
  }
  .info-right .label { color: #333; }
  .items-wrap { padding: 2.5px 0; flex: 1 1 auto; }
  table.items { width: 100%; border-collapse: collapse; table-layout: fixed; }
  table.items thead { display: table-header-group; }
  table.items tr { break-inside: avoid; }
  table.items th {
    font-size: 9px;
    text-transform: uppercase;
    text-align: left;
    padding: 2px 3px;
    border-bottom: 1px solid #000;
  }
  table.items td {
    padding: 1.8px 3px;
    vertical-align: top;
    border-bottom: 0.5px solid #ddd;
    word-break: break-word;
  }
  table.items th.num, table.items td.num { text-align: right; white-space: nowrap; }
  table.items td.no { width: 7mm; color: #333; }
  table.items td.barcode { font-size: 9px; overflow-wrap: anywhere; }
  table.items td.product { font-weight: 500; }
  table.items td.empty { text-align: center; color: #555; padding: 8px 3px; }
  .lower {
    display: flex;
    justify-content: space-between;
    align-items: flex-start;
    gap: 8mm;
    border-top: 1px solid #000;
    padding-top: 3px;
    break-inside: avoid;
  }
  .notes { flex: 1; min-width: 0; }
  .notes-label { font-size: 9px; font-weight: 700; text-transform: uppercase; margin-bottom: 1px; }
  .notes-text { white-space: pre-wrap; word-break: break-word; }
  .feedback { margin-top: 3px; font-size: 9px; color: #222; }
  .summary { width: 78mm; flex-shrink: 0; }
  .row {
    display: flex;
    justify-content: space-between;
    align-items: baseline;
    gap: 4mm;
    padding: 0.3px 0;
  }
  .row.bold { font-weight: 700; }
  .row .value { font-family: "DejaVu Sans Mono", "Liberation Mono", "Courier New", monospace; white-space: nowrap; }
  .summary-section { border-top: 1px solid #000; margin-top: 2px; padding-top: 2px; }
  .summary-heading { font-size: 9px; font-weight: 700; margin-bottom: 1px; }
  .signatures {
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: 4mm;
    text-align: center;
    border-top: 1px solid #000;
    margin-top: 3px;
    padding-top: 3px;
    break-inside: avoid;
  }
  .sig-label { font-weight: 600; }
  .sig-space { height: 11mm; }
  .sig-name { word-break: break-word; }
</style>
</head>
<body>
<div class="page">
  <header>
    <div class="branch">
      <div class="branch-name">${text(branch?.name)}</div>
      ${branchMeta}
    </div>
    <div class="doc-right">
      <div class="doc-title">NOTA PENJUALAN</div>
      <div class="doc-number">${text(detail.invoiceNumber)}</div>
    </div>
  </header>

  <section class="info">
    <div class="info-left">
      <div><span class="info-label">Kepada Yth:</span> <span class="strong">${text(customer?.name)}</span></div>
      <div class="info-label">Telp.: ${text(customer?.phone)}</div>
      ${customerAddress}
    </div>
    <div class="info-right">
      <span class="label">Tanggal</span><span>${formatDateId(detail.date)}</span>
      <span class="label">Sales</span><span>${text(detail.salesPersonName || detail.cashierName)}</span>
      <span class="label">Termin</span><span>${text(detail.paymentTermName)}</span>
      <span class="label">Jatuh Tempo</span><span>${formatDateId(detail.dueDate)}</span>
      ${shippingInfoRows}
    </div>
  </section>

  <section class="items-wrap">
    <table class="items">
      <colgroup>
        <col style="width: 7mm">
        <col style="width: 25mm">
        <col>
        <col style="width: 16mm">
        <col style="width: 21mm">
        <col style="width: 18mm">
        <col style="width: 22mm">
      </colgroup>
      <thead>
        <tr>
          <th class="num">No</th>
          <th>Barcode</th>
          <th>Nama Produk</th>
          <th class="num">Qty</th>
          <th class="num">Harga</th>
          <th class="num">Diskon</th>
          <th class="num">Sub Total</th>
        </tr>
      </thead>
      <tbody>
        ${itemRows}
      </tbody>
    </table>
  </section>

  <section class="lower">
    <div class="notes">
      <div class="notes-label">Keterangan</div>
      <div class="notes-text">${text(detail.notes)}</div>
      <div class="feedback">*Kritik dan saran : 0857 0482 5992</div>
    </div>
    <div class="summary">
      <div class="row"><span>Total Qty</span><span class="value">${escapeHtml(formatQty(detail.totalQty))}</span></div>
      <div class="row"><span>Sub Total</span><span class="value">${escapeHtml(formatRupiah(detail.subtotal))}</span></div>
      ${discountRow}
      ${taxRow}
      ${shippingRow}
      <div class="row bold"><span>Total Faktur</span><span class="value">${escapeHtml(formatRupiah(detail.totalFaktur))}</span></div>
      <div class="summary-section">
        <div class="summary-heading">Rincian Pembayaran</div>
        ${paymentRows}
      </div>
      <div class="summary-section">
        <div class="row bold"><span>Total Terbayar</span><span class="value">${escapeHtml(formatRupiah(detail.totalTerbayar))}</span></div>
      </div>
    </div>
  </section>

  <footer class="signatures">
    <div>
      <div class="sig-label">Pembeli</div>
      <div class="sig-space"></div>
      <div class="sig-name">( ${escapeHtml(customer?.name ?? '')} )</div>
    </div>
    <div>
      <div class="sig-label">Penanggung Jawab</div>
      <div class="sig-space"></div>
      <div class="sig-name">(  )</div>
    </div>
    <div>
      <div class="sig-label">Penjual</div>
      <div class="sig-space"></div>
      <div class="sig-name">( ${escapeHtml(signer)} )</div>
    </div>
  </footer>
</div>
</body>
</html>`;
}
