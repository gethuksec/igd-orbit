import { buildInvoiceA5Html, SalesInvoiceDetail } from './invoice-a5-html';

const baseDetail = (overrides: Partial<SalesInvoiceDetail> = {}): SalesInvoiceDetail => ({
  id: 'tx-1',
  invoiceNumber: 'INV-001',
  date: '2026-01-10T00:00:00.000Z',
  dueDate: '2026-02-15T00:00:00.000Z',
  status: 'completed',
  paymentStatus: 'partial',
  transactionType: 'pos',
  branch: {
    id: 'branch-1',
    name: 'Cabang Jember',
    phone: '0331-123',
    address: 'Jl. Merdeka No. 1',
  },
  warehouseId: 'wh-1',
  customer: {
    id: 'cust-1',
    name: 'Budi Santoso',
    phone: '081234',
    address: 'Jl. Pelanggan',
  },
  salesPersonName: 'Andi Sales',
  cashierName: 'Rina Kasir',
  paymentTermName: 'Tempo 30',
  notes: 'Catatan pengiriman',
  items: [
    {
      id: 'item-1',
      productId: 'prod-1',
      barcode: '899123',
      sku: 'SKU-LCD',
      productName: 'LCD iPhone',
      unitName: 'PCS',
      quantity: 2,
      unitPrice: 100000,
      discountAmount: 5000,
      subtotal: 195000,
    },
  ],
  totalQty: 2,
  subtotal: 200000,
  discountAmount: 10000,
  taxAmount: 21000,
  totalFaktur: 211000,
  payments: [
    {
      id: 'pay-1',
      label: 'Bayar Tunai',
      method: 'cash',
      amount: 100000,
      paidAt: '2026-01-10T01:00:00.000Z',
    },
    {
      id: 'arp-1',
      label: 'Pelunasan Piutang (Transfer)',
      method: 'transfer',
      amount: 111000,
      paidAt: '2026-01-15T00:00:00.000Z',
    },
  ],
  totalTerbayar: 211000,
  ...overrides,
});

describe('invoice-a5-html', () => {
  it('sets A5 landscape print CSS for 194mm x 132mm printable area', () => {
    const html = buildInvoiceA5Html(baseDetail());

    expect(html).toContain('@page { size: A5 landscape; margin: 8mm; }');
    expect(html).toContain('width: 194mm');
    expect(html).toContain('min-height: 132mm');
    expect(html).toContain('font-size: 10px');
    expect(html).toContain('display: table-header-group');
    expect(html).toContain('break-inside: avoid');
  });

  it('renders the Nota Penjualan header and info band', () => {
    const html = buildInvoiceA5Html(baseDetail());

    expect(html).toContain('Cabang Jember');
    expect(html).toContain('0331-123');
    expect(html).toContain('Jl. Merdeka No. 1');
    expect(html).toContain('NOTA PENJUALAN');
    expect(html).toContain('INV-001');

    expect(html).toContain('Kepada Yth:');
    expect(html).toContain('Budi Santoso');
    expect(html).toContain('Telp.: 081234');
    expect(html).toContain('Jl. Pelanggan');
    expect(html).toContain('Tanggal');
    expect(html).toContain('10-01-2026');
    expect(html).toContain('Sales');
    expect(html).toContain('Andi Sales');
    expect(html).toContain('Termin');
    expect(html).toContain('Tempo 30');
    expect(html).toContain('Jatuh Tempo');
    expect(html).toContain('15-02-2026');
  });

  it('renders items, totals, payments, notes and signatures', () => {
    const html = buildInvoiceA5Html(baseDetail());

    expect(html).toContain('No');
    expect(html).toContain('Barcode');
    expect(html).toContain('Nama Produk');
    expect(html).toContain('Qty');
    expect(html).toContain('Harga');
    expect(html).toContain('Diskon');
    expect(html).toContain('Sub Total');
    expect(html).toContain('899123');
    expect(html).toContain('LCD iPhone');
    expect(html).toContain('2 PCS');
    expect(html).toContain('Rp 100.000');
    expect(html).toContain('Rp 5.000');
    expect(html).toContain('Rp 195.000');

    expect(html).toContain('Keterangan');
    expect(html).toContain('Catatan pengiriman');
    expect(html).toContain('*Kritik dan saran : 0857 0482 5992');
    expect(html).toContain('Total Qty');
    expect(html).toContain('Sub Total');
    expect(html).toContain('Diskon Faktur');
    expect(html).toContain('Pajak');
    expect(html).toContain('Total Faktur');
    expect(html).toContain('Rp 211.000');
    expect(html).toContain('Rincian Pembayaran');
    expect(html).toContain('Bayar Tunai');
    expect(html).toContain('Pelunasan Piutang (Transfer)');
    expect(html).toContain('Rp 111.000');
    expect(html).toContain('Total Terbayar');
    expect(html).toContain('Rp 211.000');

    expect(html).toContain('Pembeli');
    expect(html).toContain('Penanggung Jawab');
    expect(html).toContain('Penjual');
    expect(html).toContain('( Budi Santoso )');
    expect(html).toContain('(  )');
    expect(html).toContain('( Andi Sales )');
  });

  it('uses sku and cashier fallback and omits zero discount/tax rows', () => {
    const html = buildInvoiceA5Html(
      baseDetail({
        salesPersonName: null,
        cashierName: 'Rina Kasir',
        discountAmount: 0,
        taxAmount: 0,
        items: [
          {
            id: 'item-2',
            productId: 'prod-2',
            barcode: null,
            sku: 'SKU-ONLY',
            productName: 'Baterai',
            unitName: null,
            quantity: 1,
            unitPrice: 50000,
            discountAmount: 0,
            subtotal: 50000,
          },
        ],
      }),
    );

    expect(html).toContain('SKU-ONLY');
    expect(html).toContain('( Rina Kasir )');
    expect(html).not.toContain('Diskon Faktur');
    expect(html).not.toContain('Pajak');
  });

  it('escapes all dynamic strings to prevent XSS in Gotenberg render', () => {
    const xss = '<img src=x onerror=alert(1)>';
    const script = '<script>alert("x")</script>';
    const html = buildInvoiceA5Html(
      baseDetail({
        invoiceNumber: `INV-${xss}`,
        branch: {
          id: 'branch-1',
          name: `Cabang ${xss}`,
          phone: script,
          address: `Alamat ${xss}`,
        },
        customer: {
          id: 'cust-1',
          name: `Budi ${xss}`,
          phone: script,
          address: `Jl. ${xss}`,
        },
        salesPersonName: script,
        cashierName: xss,
        paymentTermName: xss,
        notes: script,
        items: [
          {
            id: 'item-1',
            productId: 'prod-1',
            barcode: xss,
            sku: script,
            productName: script,
            unitName: xss,
            quantity: 1,
            unitPrice: 1000,
            discountAmount: 0,
            subtotal: 1000,
          },
        ],
        payments: [
          {
            id: 'pay-1',
            label: script,
            method: 'cash',
            amount: 1000,
            paidAt: '2026-01-10T01:00:00.000Z',
          },
        ],
      }),
    );

    expect(html).not.toContain('<img src=x');
    expect(html).not.toContain('<script>');
    expect(html).toContain('&lt;img src=x onerror=alert(1)&gt;');
    expect(html).toContain('&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;');
  });

  it('renders shipping info and Ongkir row when shipped, with HTML escaping', () => {
    const html = buildInvoiceA5Html(
      baseDetail({
        isShipped: true,
        expeditionId: 'exp-1',
        expeditionCode: 'JNE',
        expeditionName: 'JNE <Express>',
        shippingCost: 15000,
        trackingNumber: 'RESI-"123"',
        shippingAddress: 'Jl. <A&B> No "1"',
        totalFaktur: 226000,
      }),
    );

    expect(html).toContain('Ekspedisi');
    expect(html).toContain('JNE &lt;Express&gt;');
    expect(html).toContain('No. Resi');
    expect(html).toContain('RESI-&quot;123&quot;');
    expect(html).toContain('Alamat Kirim');
    expect(html).toContain('Jl. &lt;A&amp;B&gt; No &quot;1&quot;');
    expect(html).toContain('Ongkir');
    expect(html).toContain('Rp 15.000');
    expect(html).not.toContain('<Express>');
    expect(html).not.toContain('<A&B>');
  });

  it('renders Ditanggung Pembeli for shippingBearer BUYER while keeping numeric Ongkir row', () => {
    const html = buildInvoiceA5Html(
      baseDetail({
        isShipped: true,
        expeditionName: 'JNE',
        shippingBearer: 'BUYER',
        shippingCost: 15000,
        totalFaktur: 226000,
      }),
    );

    expect(html).toContain(
      '<span class="label">Ongkir</span><span>Ditanggung Pembeli</span>',
    );
    expect(html).toContain('Rp 15.000');
  });

  it('renders Tanpa Ongkir for shippingBearer NONE with no numeric Ongkir row when cost is 0', () => {
    const html = buildInvoiceA5Html(
      baseDetail({
        isShipped: true,
        expeditionName: 'Ambil Sendiri',
        shippingBearer: 'NONE',
        shippingCost: 0,
      }),
    );

    expect(html).toContain(
      '<span class="label">Ongkir</span><span>Tanpa Ongkir</span>',
    );
    expect(html).not.toContain('<span>Ongkir</span>');
  });

  it('non-shipped invoice omits shipping info and Ongkir row', () => {
    const html = buildInvoiceA5Html(baseDetail());
    expect(html).not.toContain('Ekspedisi');
    expect(html).not.toContain('No. Resi');
    expect(html).not.toContain('Alamat Kirim');
    expect(html).not.toContain('Ongkir');
  });

  it('handles empty items/payments and optional nullable fields', () => {
    const html = buildInvoiceA5Html(
      baseDetail({
        branch: null,
        customer: null,
        salesPersonName: null,
        cashierName: null,
        paymentTermName: null,
        notes: null,
        dueDate: null,
        items: [],
        totalQty: 0,
        subtotal: 0,
        discountAmount: 0,
        taxAmount: 0,
        totalFaktur: 0,
        payments: [],
        totalTerbayar: 0,
      }),
    );

    expect(html).toContain('NOTA PENJUALAN');
    expect(html).toContain('Tidak ada item');
    expect(html).toContain('Pembayaran');
    expect(html).toContain('Jatuh Tempo');
    expect(html).not.toContain('Diskon Faktur');
    expect(html).not.toContain('Pajak');
    expect(html).not.toContain('undefined');
    expect(html).not.toContain('null');
    expect(html).toContain('(  )');
  });
});
