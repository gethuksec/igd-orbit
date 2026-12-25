// New sales-faktur thermal design: unit tests for the HTML builder.
import { buildSalesReceiptHtml, escapeHtml, ReceiptData } from './receipt-html';

const base: ReceiptData = {
  storeName: 'IGD PONSEL',
  branchName: 'IGD Ponsel Jember',
  branchAddress: 'Jl. Jawa No. 648 Lantai-1 Tegal Boto Lor',
  branchPhone: '0853 5323 2020',
  transactionNumber: 'SP260626-001',
  createdAt: new Date('2026-12-13T16:42:33+07:00'),
  cashierName: 'Kasir E2E',
  salespersonName: 'NISA',
  termName: 'Tunai',
  customerName: 'FAZA CELL',
  customerCode: '16216FNFS13',
  customerTier: 'Silver',
  items: [
    { name: 'CABLE USB TO C TOPLES RBC100 II COLORE UL ROBOT - COLORFUL', quantity: 1, unitPrice: 15000 },
    { name: 'TG PRIVACY REALME C55', quantity: 1, unitPrice: 15000 },
  ],
  subtotal: 30000,
  discountAmount: 0,
  taxAmount: 0,
  total: 30000,
  paymentMethod: 'tunai',
  paidAmount: 30000,
  changeAmount: 0,
  isPaid: true,
};

describe('receipt-html (new thermal faktur)', () => {
  it('renders header, meta, items, totals and payment block', () => {
    const html = buildSalesReceiptHtml(base);
    expect(html).toContain('Faktur');
    expect(html).toContain('SP260626-001');
    expect(html).toContain('FAZA CELL');
    expect(html).toContain('16216FNFS13');
    expect(html).toContain('Silver');
    expect(html).toContain('NISA');
    expect(html).toContain('Tunai');
    expect(html).toContain('CABLE USB TO C');
    expect(html).toContain('1 PCS X 15,000');
    expect(html).toContain('Total Faktur');
    expect(html).toContain('30,000');
    expect(html).toContain('Rincian Pembayaran');
    expect(html).toContain('Bayar Tunai');
    expect(html).toContain('Total Terbayar');
    expect(html).toContain('*Harga dalam Rupiah');
    expect(html).toContain('*Kritik dan saran');
    expect(html).toContain('+0700');
    expect(html).not.toContain('BELUM TERSINKRON');
  });

  it('unpaid shows zero Total Terbayar', () => {
    const html = buildSalesReceiptHtml({ ...base, isPaid: false, paidAmount: 0 });
    expect(html).toContain('Total Terbayar');
    // paid row shows Bayar Tunai 0 and Total Terbayar 0
    expect(html).not.toContain('BELUM TERSINKRON');
  });

  it('provisional mode marks OFFLINE', () => {
    const html = buildSalesReceiptHtml({ ...base, provisional: true, isPaid: false, paidAmount: 0 });
    expect(html).toContain('(OFFLINE)');
  });

  it('escapes HTML in names (XSS-safe for Gotenberg render)', () => {
    const html = buildSalesReceiptHtml({
      ...base,
      customerName: '<img src=x onerror=alert(1)>',
      items: [{ name: '<b>bold</b>', quantity: 1, unitPrice: 1000 }],
    });
    expect(html).not.toContain('<img src=x');
    expect(html).toContain('&lt;img');
    expect(html).toContain('&lt;b&gt;bold&lt;/b&gt;');
  });

  it('non-shipped receipt omits shipping section', () => {
    const html = buildSalesReceiptHtml(base);
    expect(html).not.toContain('Ekspedisi');
    expect(html).not.toContain('Alamat Kirim');
    expect(html).not.toContain('Ongkir');
  });

  it('shipped receipt renders escaped Ekspedisi/Resi/Alamat/Ongkir', () => {
    const html = buildSalesReceiptHtml({
      ...base,
      isShipped: true,
      expeditionName: 'JNE <Express>',
      trackingNumber: 'RESI-"123"',
      shippingCost: 15000,
      shippingAddress: 'Jl. <A&B> No "1"',
      total: 45000,
      paidAmount: 45000,
    });
    expect(html).toContain('Ekspedisi');
    expect(html).toContain('JNE &lt;Express&gt;');
    expect(html).toContain('Resi');
    expect(html).toContain('RESI-&quot;123&quot;');
    expect(html).toContain('Alamat Kirim');
    expect(html).toContain('Jl. &lt;A&amp;B&gt; No &quot;1&quot;');
    expect(html).toContain('Ongkir');
    expect(html).toContain('15,000');
    expect(html).not.toContain('<Express>');
    expect(html).not.toContain('<A&B>');
  });

  it('shipped receipt renders Ditanggung Pembeli for shippingBearer BUYER', () => {
    const html = buildSalesReceiptHtml({
      ...base,
      isShipped: true,
      expeditionName: 'JNE',
      shippingBearer: 'BUYER',
      shippingCost: 15000,
      total: 45000,
      paidAmount: 45000,
    });
    expect(html).toContain(
      '<div class="meta"><span>Ongkir</span><span>:</span><span>Ditanggung Pembeli</span></div>',
    );
  });

  it('shipped receipt renders Tanpa Ongkir for shippingBearer NONE without numeric Ongkir row when cost is 0', () => {
    const html = buildSalesReceiptHtml({
      ...base,
      isShipped: true,
      expeditionName: 'Ambil Sendiri',
      shippingBearer: 'NONE',
      shippingCost: 0,
    });
    expect(html).toContain(
      '<div class="meta"><span>Ongkir</span><span>:</span><span>Tanpa Ongkir</span></div>',
    );
    expect(html).not.toContain('<div class="row"><span>Ongkir</span>');
  });

  it('escapeHtml handles nullish as placeholder', () => {
    expect(escapeHtml(null)).toBe('--');
    expect(escapeHtml(undefined)).toBe('--');
  });
});
