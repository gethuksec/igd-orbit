import {
  parseErzapSalesWorkbook,
  DEFAULT_INTERNAL_SERVICE_CUSTOMER_CODES,
  type ErzapParseResult,
  type ErzapParsedInvoice,
} from './erzap-sales-parser';

const ExcelJS = require('exceljs');

const HEADERS_77: string[] = [
  'Outlet', // 1
  'Gudang', // 2
  'No Faktur', // 3
  'Tanggal Faktur', // 4
  'Kode SO', // 5
  'Termin', // 6
  'Tipe Penjualan', // 7
  'Total Penjualan', // 8
  'Ongkos Kirim', // 9
  'Potongan', // 10
  'Total Faktur', // 11
  'Uang Muka', // 12
  'Cashback', // 13
  'Voucher', // 14
  'Kode Voucher', // 15
  'Point Pelanggan', // 16
  'Potongan Marketplace', // 17
  'Pembulatan', // 18
  'Total HPP', // 19
  'Laba', // 20
  'PPN', // 21
  'Status PPN', // 22
  'Jenis Pembayaran 1', // 23
  'Kas/Bank Pembayaran 1', // 24
  'Nominal Pembayaran 1', // 25
  'Jenis Pembayaran 2', // 26
  'Kas/Bank Pembayaran 2', // 27
  'Nominal Pembayaran 2', // 28
  'Nominal Kembalian', // 29
  'Status', // 30
  'Total Faktur Retur', // 31
  'Ekspedisi', // 32
  'Keterangan', // 33
  'Catatan', // 34 (invoice-level)
  'Kode Pelanggan', // 35
  'Nama Pelanggan', // 36
  'No Telepon / HP', // 37
  'Email', // 38
  'Jenis Pelanggan', // 39
  'Kategori Pelanggan', // 40
  'Alamat', // 41
  'Provinsi', // 42
  'Kota', // 43
  'Kabupaten', // 44
  'Kecamatan', // 45
  'Barcode', // 46
  'Nama Barang', // 47
  'Kode Ref', // 48
  'Kategori', // 49
  'Sub Kategori', // 50
  'Merek', // 51
  'Jenis', // 52
  'Ukuran', // 53
  'Warna', // 54
  'Panjang(cm)', // 55
  'Lebar(cm)', // 56
  'Tinggi(cm)', // 57
  'Catatan', // 58 (item-level)
  'Jumlah', // 59
  'Satuan', // 60
  '@Harga', // 61
  '@Diskon', // 62
  '@Diskon(%)', // 63
  '@Diskon Extra', // 64
  '@Diskon Extra(%)', // 65
  'Sub Total', // 66
  'HPP Detail', // 67
  '@Cashback', // 68
  'Pajak', // 69
  'Laba Detail', // 70
  'Promo', // 71
  'Sales', // 72
  'Operator', // 73
  'Log Dibuat', // 74
  'Log Dibuat (Mobile)', // 75
  'Log Diperbaharui', // 76
  'No Resi', // 77
];

function headerIndex(label: string, occurrence = 1): number {
  let seen = 0;
  for (let index = 0; index < HEADERS_77.length; index += 1) {
    if (HEADERS_77[index] === label) {
      seen += 1;
      if (seen === occurrence) return index + 1;
    }
  }
  throw new Error(`Header ${label}#${occurrence} tidak ditemukan`);
}

function makeRow(values: Record<string, any>): any[] {
  const row = new Array(HEADERS_77.length).fill(null);
  for (const [key, value] of Object.entries(values)) {
    const match = /^(.*)#(\d+)$/.exec(key);
    const label = match ? match[1] : key;
    const occurrence = match ? Number(match[2]) : 1;
    row[headerIndex(label, occurrence) - 1] = value;
  }
  return row;
}

function invoiceRow(
  noFaktur: string,
  overrides: Record<string, any> = {},
): any[] {
  return makeRow({
    Outlet: 'IGD Kalisat - Spare Part',
    Gudang: 'IGD Kalisat - Spare Part',
    'No Faktur': noFaktur,
    'Tanggal Faktur': '01-Nov-2026',
    Termin: 'Tunai',
    'Tipe Penjualan': 'Retail',
    'Total Penjualan': 100000,
    'Ongkos Kirim': 0,
    Potongan: 0,
    'Total Faktur': 100000,
    Pembulatan: 0,
    'Total HPP': 60000,
    Laba: 40000,
    PPN: 0,
    'Jenis Pembayaran 1': 'Bayar Tunai',
    'Kas/Bank Pembayaran 1': 'Kasir',
    'Nominal Pembayaran 1': 100000,
    'Jenis Pembayaran 2': null,
    'Kas/Bank Pembayaran 2': null,
    'Nominal Pembayaran 2': 0,
    'Nominal Kembalian': 0,
    Status: 'Ditutup',
    'Total Faktur Retur': 0,
    Ekspedisi: 'JNE',
    Keterangan: 'Penjualan',
    'Catatan#1': 'Header note',
    'Kode Pelanggan': 'CUST001',
    'Nama Pelanggan': 'WALI CELL',
    'No Telepon / HP': '08123456789',
    'Jenis Pelanggan': 'Member',
    'Kategori Pelanggan': null,
    Barcode: '8991234567890',
    'Nama Barang': 'LCD+TS',
    'Kode Ref': 'REF-1',
    Kategori: 'Sparepart',
    Merek: 'Merek X',
    'Catatan#2': 'Item note',
    Jumlah: 1,
    Satuan: 'pcs',
    '@Harga': 100000,
    '@Diskon': 0,
    '@Diskon(%)': 0,
    '@Diskon Extra': 0,
    '@Diskon Extra(%)': 0,
    'Sub Total': 100000,
    'HPP Detail': 60000,
    '@Cashback': 0,
    Pajak: 0,
    'Laba Detail': 40000,
    Sales: 'SISKA',
    Operator: 'FARA',
    'Log Dibuat': '01-11-2026 08:15:30 +0700',
    'Log Dibuat (Mobile)': '01-11-2026 23:59:59 +0700',
    'Log Diperbaharui': '01-11-2026 09:45:00 +0700',
    'No Resi': 'RESI-1',
    ...overrides,
  });
}

async function workbookBuffer(
  sheets: Array<{ name: string; headers: string[]; rows: any[][] }>,
): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  for (const sheet of sheets) {
    const ws = wb.addWorksheet(sheet.name);
    ws.addRow(sheet.headers);
    for (const row of sheet.rows) ws.addRow(row);
  }
  return (await wb.xlsx.writeBuffer()) as Buffer;
}

function fullWorkbook(rows: any[][]): Promise<Buffer> {
  return workbookBuffer([
    { name: 'Rekap Penjualan', headers: HEADERS_77, rows },
  ]);
}

function byTransactionNumber(
  result: ErzapParseResult,
): Record<string, ErzapParsedInvoice> {
  const map: Record<string, ErzapParsedInvoice> = {};
  for (const invoice of result.invoices) {
    map[invoice.transactionNumber] = invoice;
  }
  return map;
}

describe('erzap-sales-parser', () => {
  it('parses the exact 77-column layout, both Catatan columns, WIB timestamps, decimal-artifact barcode, and reconciles cleanly', async () => {
    expect(HEADERS_77).toHaveLength(77);
    expect(HEADERS_77[7]).toBe('Total Penjualan');
    expect(HEADERS_77[10]).toBe('Total Faktur');
    expect(HEADERS_77[19]).toBe('Laba');
    expect(HEADERS_77[20]).toBe('PPN');
    expect(HEADERS_77[32]).toBe('Keterangan');
    expect(HEADERS_77[33]).toBe('Catatan');
    expect(HEADERS_77[36]).toBe('No Telepon / HP');
    expect(HEADERS_77[38]).toBe('Jenis Pelanggan');
    expect(HEADERS_77[56]).toBe('Tinggi(cm)');
    expect(HEADERS_77[57]).toBe('Catatan');
    expect(HEADERS_77[58]).toBe('Jumlah');
    expect(HEADERS_77[61]).toBe('@Diskon');
    expect(HEADERS_77[62]).toBe('@Diskon(%)');
    expect(HEADERS_77[65]).toBe('Sub Total');
    expect(HEADERS_77[68]).toBe('Pajak');
    expect(HEADERS_77[73]).toBe('Log Dibuat');
    expect(HEADERS_77[74]).toBe('Log Dibuat (Mobile)');

    const buffer = await fullWorkbook([
      invoiceRow('J1226-0001', {
        Outlet: ' IGD Kalisat - Spare Part _x000D_ ',
        Gudang: 'Gudang Utama',
        'Tanggal Faktur': '01-Nov-2026',
        'Log Dibuat': '01-11-2026 08:15:30 +0700',
        'Log Dibuat (Mobile)': '01-11-2026 23:59:59 +0700',
        'Log Diperbaharui': '01-11-2026 09:45:00 +0700',
        'Kode Pelanggan': ' CUST001 ',
        'Nama Pelanggan': 'WALI_x000D_ CELL',
        'No Telepon / HP': '08123456789',
        'Jenis Pelanggan': 'Member',
        'Kategori Pelanggan': 'Gold',
        'Total Penjualan': 100000,
        Potongan: 0,
        Cashback: 77777,
        PPN: 1100,
        'Total Faktur': 101100,
        Laba: 41000,
        'Nominal Pembayaran 1': 101100,
        Sales: ' SISKA ',
        Keterangan: ' Ket_x000D_ ',
        'Catatan#1': ' Header_x000D_ note ',
        'Catatan#2': ' Item_x000D_ note ',
        Barcode: ' 8991234567890.0 ',
        'Nama Barang': ' LCD+TS ',
        'Kode Ref': ' REF-1 ',
        Kategori: ' Sparepart ',
        Merek: ' Merek X ',
        Satuan: ' pcs ',
        Jumlah: 2,
        '@Harga': 50000,
        '@Diskon': 0,
        '@Diskon(%)': 50,
        '@Diskon Extra': 777,
        '@Diskon Extra(%)': 25,
        'Sub Total': 100000,
        'HPP Detail': 60000,
        '@Cashback': 55555,
        Pajak: 99999,
        'Laba Detail': 40000,
      }),
    ]);

    const result = await parseErzapSalesWorkbook(buffer);
    expect(result.warnings).toEqual([]);
    expect(result.invoices).toHaveLength(1);

    const invoice = result.invoices[0];
    expect(invoice).toMatchObject({
      transactionNumber: 'J1226-0001',
      rowNumbers: [2],
      outletName: 'IGD Kalisat - Spare Part',
      warehouseName: 'Gudang Utama',
      termin: 'Tunai',
      tipePenjualan: 'Retail',
      isTransferOutlet: false,
      statusRaw: 'Ditutup',
      status: 'completed',
      paymentStatus: 'paid',
      customerCode: 'CUST001',
      customerName: 'WALI CELL',
      customerPhone: '08123456789',
      customerTierRaw: 'Member',
      salesName: 'SISKA',
      operatorName: 'FARA',
      expeditionName: 'JNE',
      trackingNumber: 'RESI-1',
      keterangan: 'Ket',
      headerNotes: 'Header note',
      subtotal: 100000,
      shippingCost: 0,
      discountAmount: 0,
      taxAmount: 1100,
      roundingAmount: 0,
      total: 101100,
      totalHpp: 60000,
      totalLaba: 41000,
      totalRetur: 0,
      voidedAt: null,
    });
    expect(invoice.invoiceDate.toISOString()).toBe('2026-11-01T00:00:00.000Z');
    expect(invoice.createdAt.toISOString()).toBe('2026-11-01T01:15:30.000Z');
    expect(invoice.updatedAt.toISOString()).toBe('2026-11-01T02:45:00.000Z');
    expect(invoice.customerPhone).toBe('08123456789');
    expect(invoice.headerNotes).toBe('Header note');
    expect(invoice.items[0].itemNotes).toBe('Item note');

    expect(invoice.payments).toEqual([
      {
        leg: 1,
        paymentMethod: 'cash',
        rawMethod: 'Bayar Tunai',
        kasBank: 'Kasir',
        amount: 101100,
        tendered: 101100,
        change: 0,
        status: 'completed',
      },
    ]);
    expect(invoice.items).toEqual([
      {
        rowNumber: 2,
        barcode: '8991234567890.0',
        productName: 'LCD+TS',
        kodeRef: 'REF-1',
        category: 'Sparepart',
        brand: 'Merek X',
        unit: 'pcs',
        quantity: 2,
        unitPrice: 50000,
        discountAmount: 0,
        subtotal: 100000,
        hppDetail: 60000,
        unitCost: 30000,
        labaDetail: 40000,
        itemNotes: 'Item note',
      },
    ]);

    expect(result.stats).toMatchObject({
      totalItemRows: 1,
      totalInvoices: 1,
      byStatus: {
        completed: 1,
        void: 0,
        retur_total: 0,
        retur_partial: 0,
      },
      byOutlet: { 'IGD Kalisat - Spare Part': 1 },
      transferOutletCount: 0,
      externalServiceCount: 0,
      walkInCount: 0,
      splitPaymentCount: 0,
      nonContiguousInvoiceNumbers: [],
      sumTotalFaktur: 101100,
      sumTotalHpp: 60000,
      sumTotalLaba: 41000,
      sumTotalRetur: 0,
      sumVoidRetainedPayments: 0,
      reconciliationMismatches: [],
    });
    expect(result.stats.sumTotalFaktur).toBe(101100);
    expect(result.stats.sumTotalHpp).toBe(60000);
    expect(result.stats.sumTotalLaba).toBe(41000);
    expect(result.stats.reconciliationMismatches).toEqual([]);
    expect(result.warnings).toEqual([]);
  });

  it('maps invoice discount aliases with first-match-wins and ignores later item columns', async () => {
    const headers = [
      'No Faktur',
      'Tanggal Faktur',
      'Cashback',
      '@Cashback',
      'Total Penjualan',
      'Total Faktur',
      'Nominal Pembayaran 1',
      'Jumlah',
      '@Harga',
      'Sub Total',
      'HPP Detail',
      'Laba Detail',
      'Total HPP',
      'Laba',
      'PPN',
      'Pajak',
      'Log Dibuat',
      'Log Dibuat (Mobile)',
    ];
    const row = [
      'J-ALIAS',
      '01-Nov-2026',
      5000,
      99999,
      50000,
      45000,
      45000,
      1,
      50000,
      50000,
      30000,
      20000,
      30000,
      20000,
      0,
      77777,
      '01-11-2026 08:15:30 +0700',
      '01-11-2026 23:59:59 +0700',
    ];
    const result = await parseErzapSalesWorkbook(
      await workbookBuffer([{ name: 'Rekap Penjualan', headers, rows: [row] }]),
    );
    expect(result.warnings).toEqual([]);
    expect(result.stats.reconciliationMismatches).toEqual([]);
    expect(result.invoices[0]).toMatchObject({
      subtotal: 50000,
      discountAmount: 5000,
      total: 45000,
      totalHpp: 30000,
      totalLaba: 20000,
      taxAmount: 0,
    });
    expect(result.invoices[0].createdAt.toISOString()).toBe(
      '2026-11-01T01:15:30.000Z',
    );

    const discountAliases: Array<[string, number]> = [
      ['Voucher', 4000],
      ['Point Pelanggan', 3000],
      ['Potongan Marketplace', 2000],
    ];
    for (const [discountHeader, discountValue] of discountAliases) {
      const aliasHeaders = [
        'No Faktur',
        discountHeader,
        'Total Penjualan',
        'Total Faktur',
        'Nominal Pembayaran 1',
        'Jumlah',
        '@Harga',
        'Sub Total',
        'HPP Detail',
        'Total HPP',
      ];
      const aliasRow = [
        `J-${discountHeader}`,
        discountValue,
        50000,
        50000 - discountValue,
        50000 - discountValue,
        1,
        50000,
        50000,
        30000,
        30000,
      ];
      const aliasResult = await parseErzapSalesWorkbook(
        await workbookBuffer([
          { name: 'Rekap Penjualan', headers: aliasHeaders, rows: [aliasRow] },
        ]),
      );
      expect(aliasResult.stats.reconciliationMismatches).toEqual([]);
      expect(aliasResult.invoices[0].discountAmount).toBe(discountValue);
    }
  });

  it('strips mrg prefixes, groups non-contiguous rows, and warns on conflicting non-mrg header fields', async () => {
    const buffer = await fullWorkbook([
      invoiceRow('J-NONCONTIG-1', {
        'Total Penjualan': 150000,
        'Total Faktur': 150000,
        'Total HPP': 90000,
        Laba: 60000,
        'Nominal Pembayaran 1': 150000,
        Barcode: '111',
        '@Harga': 50000,
        'Sub Total': 50000,
        'HPP Detail': 45000,
        'Laba Detail': 5000,
      }),
      invoiceRow('J-CONTIG-2', {
        'Kode Pelanggan': 'CUST002',
        'Total Penjualan': 50000,
        'Total Faktur': 50000,
        'Total HPP': 30000,
        Laba: 20000,
        'Nominal Pembayaran 1': 50000,
        Barcode: '222',
        '@Harga': 'mrg 50000.0',
        '@Diskon': 'mrg 0.0',
        'Kode Ref': 'mrg REF-2',
        'Catatan#2': 'mrg ',
        'Sub Total': 50000,
        'HPP Detail': 30000,
        'Laba Detail': 20000,
      }),
      invoiceRow('J-NONCONTIG-1', {
        Outlet: 'mrg Different Outlet',
        'Total Penjualan': 'mrg 150000.0',
        'Total Faktur': 'mrg 999999.0',
        'Total HPP': 'mrg 90000.0',
        Laba: 'mrg 60000.0',
        'Nominal Pembayaran 1': 'mrg 150000.0',
        Sales: 'BUDI',
        Barcode: '333',
        '@Harga': 100000,
        'Kode Ref': 'mrg ',
        '@Diskon': 'mrg 0.0',
        'Sub Total': 100000,
        'HPP Detail': 45000,
        'Laba Detail': 55000,
        'Catatan#2': 'Item 2 note',
      }),
    ]);

    const result = await parseErzapSalesWorkbook(buffer);
    expect(result.invoices.map((invoice) => invoice.transactionNumber)).toEqual(
      ['J-NONCONTIG-1', 'J-CONTIG-2'],
    );
    expect(result.stats.nonContiguousInvoiceNumbers).toEqual(['J-NONCONTIG-1']);
    expect(result.stats.totalItemRows).toBe(3);
    expect(result.stats.reconciliationMismatches).toEqual([]);

    expect(result.warnings).toHaveLength(1);
    expect(result.warnings[0]).toMatch(/J-NONCONTIG-1/);
    expect(result.warnings[0]).toMatch(/salesName/);

    const first = result.invoices[0];
    expect(first.rowNumbers).toEqual([2, 4]);
    expect(first.outletName).toBe('IGD Kalisat - Spare Part');
    expect(first.salesName).toBe('SISKA');
    expect(first.total).toBe(150000);
    expect(first.items.map((item) => item.rowNumber)).toEqual([2, 4]);
    expect(first.items.map((item) => item.barcode)).toEqual(['111', '333']);
    expect(first.items[1].kodeRef).toBeNull();
    expect(first.items[1].itemNotes).toBe('Item 2 note');

    const second = result.invoices[1];
    expect(second.rowNumbers).toEqual([3]);
    expect(second.items[0].unitPrice).toBe(50000);
    expect(second.items[0].discountAmount).toBe(0);
    expect(second.items[0].kodeRef).toBe('REF-2');
    expect(second.items[0].itemNotes).toBeNull();
  });

  it('locates exact Rekap Penjualan case-insensitively, then first sheet containing rekap, then first sheet', async () => {
    const exactBuffer = await workbookBuffer([
      {
        name: 'Rekap Harian',
        headers: HEADERS_77,
        rows: [invoiceRow('J-REKAP')],
      },
      {
        name: 'rekaP PENJUALAN',
        headers: HEADERS_77,
        rows: [invoiceRow('J-EXACT')],
      },
    ]);
    const exact = await parseErzapSalesWorkbook(exactBuffer);
    expect(exact.invoices.map((invoice) => invoice.transactionNumber)).toEqual([
      'J-EXACT',
    ]);

    const rekapFallbackBuffer = await workbookBuffer([
      { name: 'Cover', headers: ['Info'], rows: [['Sampul']] },
      {
        name: 'Rekap Harian',
        headers: HEADERS_77,
        rows: [invoiceRow('J-REKAP')],
      },
    ]);
    const rekapFallback = await parseErzapSalesWorkbook(rekapFallbackBuffer);
    expect(
      rekapFallback.invoices.map((invoice) => invoice.transactionNumber),
    ).toEqual(['J-REKAP']);

    const firstSheetBuffer = await workbookBuffer([
      {
        name: 'Data',
        headers: HEADERS_77,
        rows: [invoiceRow('J-FIRST')],
      },
      { name: 'Lain', headers: ['Info'], rows: [['Abaikan']] },
    ]);
    const firstSheet = await parseErzapSalesWorkbook(firstSheetBuffer);
    expect(
      firstSheet.invoices.map((invoice) => invoice.transactionNumber),
    ).toEqual(['J-FIRST']);
  });

  it('parses all Tanggal Faktur formats, WIB/ISO/Date logs, and falls back to invoiceDate', async () => {
    const buffer = await fullWorkbook([
      invoiceRow('J-DATE-1', {
        'Tanggal Faktur': '01-Nov-2026',
        'Log Dibuat': '01-11-2026 08:15:30 +0700',
        'Log Diperbaharui': null,
      }),
      invoiceRow('J-DATE-2', {
        'Tanggal Faktur': '02-11-2026',
        'Log Dibuat': null,
        'Log Diperbaharui': '2026-11-02T03:04:05.000Z',
      }),
      invoiceRow('J-DATE-3', {
        'Tanggal Faktur': '2026-11-03',
        'Log Dibuat': '2026-11-03T03:04:05+07:00',
        'Log Diperbaharui': new Date(Date.UTC(2026, 10, 3, 4, 5, 6)),
      }),
      invoiceRow('J-DATE-4', {
        'Tanggal Faktur': new Date(Date.UTC(2026, 10, 4)),
        'Log Dibuat': null,
        'Log Diperbaharui': null,
      }),
    ]);

    const result = await parseErzapSalesWorkbook(buffer);
    const byNo = byTransactionNumber(result);

    expect(byNo['J-DATE-1'].invoiceDate.toISOString()).toBe(
      '2026-11-01T00:00:00.000Z',
    );
    expect(byNo['J-DATE-1'].createdAt.toISOString()).toBe(
      '2026-11-01T01:15:30.000Z',
    );
    expect(byNo['J-DATE-1'].updatedAt.toISOString()).toBe(
      '2026-11-01T00:00:00.000Z',
    );

    expect(byNo['J-DATE-2'].invoiceDate.toISOString()).toBe(
      '2026-11-02T00:00:00.000Z',
    );
    expect(byNo['J-DATE-2'].createdAt.toISOString()).toBe(
      '2026-11-02T00:00:00.000Z',
    );
    expect(byNo['J-DATE-2'].updatedAt.toISOString()).toBe(
      '2026-11-02T03:04:05.000Z',
    );

    expect(byNo['J-DATE-3'].invoiceDate.toISOString()).toBe(
      '2026-11-03T00:00:00.000Z',
    );
    expect(byNo['J-DATE-3'].createdAt.toISOString()).toBe(
      '2026-11-02T20:04:05.000Z',
    );
    expect(byNo['J-DATE-3'].updatedAt.toISOString()).toBe(
      '2026-11-03T04:05:06.000Z',
    );

    expect(byNo['J-DATE-4'].invoiceDate.toISOString()).toBe(
      '2026-11-04T00:00:00.000Z',
    );
    expect(byNo['J-DATE-4'].createdAt.toISOString()).toBe(
      '2026-11-04T00:00:00.000Z',
    );
    expect(byNo['J-DATE-4'].updatedAt.toISOString()).toBe(
      '2026-11-04T00:00:00.000Z',
    );
  });

  it('maps payment methods in the right order including Kredit -> credit', async () => {
    const cases: Array<[string, string]> = [
      ['Deposit Pelanggan', 'deposit'],
      ['QRIS', 'e-wallet'],
      ['Transfer Bank', 'transfer'],
      ['Kredit', 'credit'],
      ['Tempo', 'credit'],
      ['Kartu Debit', 'card'],
      ['Bayar Tunai', 'cash'],
      ['Credit Card', 'credit'],
    ];
    const rows = cases.map(([method], index) =>
      invoiceRow(`J-PAY-${index + 1}`, {
        'Total Penjualan': 10000,
        'Total Faktur': 10000,
        'Total HPP': 6000,
        Laba: 4000,
        Jumlah: 1,
        '@Harga': 10000,
        'Sub Total': 10000,
        'HPP Detail': 6000,
        'Laba Detail': 4000,
        'Nominal Pembayaran 1': 10000,
        'Jenis Pembayaran 1': method,
      }),
    );

    const result = await parseErzapSalesWorkbook(await fullWorkbook(rows));
    expect(result.stats.reconciliationMismatches).toEqual([]);
    result.invoices.forEach((invoice, index) => {
      const [rawMethod, expectedMethod] = cases[index];
      expect(invoice.payments).toHaveLength(1);
      expect(invoice.payments[0].paymentMethod).toBe(expectedMethod);
      expect(invoice.payments[0].rawMethod).toBe(rawMethod);
    });
  });

  it('splits Deposit + Cash and applies Kembalian to the cash leg; handles single cash change', async () => {
    const buffer = await fullWorkbook([
      invoiceRow('J-SPLIT', {
        'Total Penjualan': 85000,
        'Total Faktur': 85000,
        'Total HPP': 50000,
        Laba: 35000,
        '@Harga': 85000,
        'Sub Total': 85000,
        'HPP Detail': 50000,
        'Laba Detail': 35000,
        'Jenis Pembayaran 1': 'Deposit Pelanggan',
        'Kas/Bank Pembayaran 1': 'Deposit Pelanggan',
        'Nominal Pembayaran 1': 50000,
        'Jenis Pembayaran 2': 'Bayar Tunai',
        'Kas/Bank Pembayaran 2': 'Kasir',
        'Nominal Pembayaran 2': 50000,
        'Nominal Kembalian': 15000,
      }),
      invoiceRow('J-CHANGE', {
        'Total Penjualan': 30000,
        'Total Faktur': 30000,
        'Total HPP': 20000,
        Laba: 10000,
        '@Harga': 30000,
        'Sub Total': 30000,
        'HPP Detail': 20000,
        'Laba Detail': 10000,
        'Nominal Pembayaran 1': 50000,
        'Nominal Kembalian': 20000,
      }),
    ]);

    const result = await parseErzapSalesWorkbook(buffer);
    expect(result.stats.splitPaymentCount).toBe(1);
    expect(result.stats.reconciliationMismatches).toEqual([]);

    const split = result.invoices.find(
      (invoice) => invoice.transactionNumber === 'J-SPLIT',
    )!;
    expect(split.payments).toEqual([
      {
        leg: 1,
        paymentMethod: 'deposit',
        rawMethod: 'Deposit Pelanggan',
        kasBank: 'Deposit Pelanggan',
        amount: 50000,
        tendered: 50000,
        change: 0,
        status: 'completed',
      },
      {
        leg: 2,
        paymentMethod: 'cash',
        rawMethod: 'Bayar Tunai',
        kasBank: 'Kasir',
        amount: 35000,
        tendered: 50000,
        change: 15000,
        status: 'completed',
      },
    ]);
    expect(
      split.payments.reduce((sum, payment) => sum + payment.amount, 0),
    ).toBe(85000);

    const changeOnly = result.invoices.find(
      (invoice) => invoice.transactionNumber === 'J-CHANGE',
    )!;
    expect(changeOnly.payments).toEqual([
      {
        leg: 1,
        paymentMethod: 'cash',
        rawMethod: 'Bayar Tunai',
        kasBank: 'Kasir',
        amount: 30000,
        tendered: 50000,
        change: 20000,
        status: 'completed',
      },
    ]);
  });

  it('maps retur statuses and handles Dibatalkan void invoices with refunded payments', async () => {
    const buffer = await fullWorkbook([
      invoiceRow('J-RETUR-TOTAL', { Status: 'Retur Total' }),
      invoiceRow('J-RETUR-PARTIAL', { Status: 'Retur Sebagian' }),
      invoiceRow('J-VOID', {
        Status: 'Dibatalkan',
        'Total Penjualan': 85000,
        'Total Faktur': 85000,
        'Total HPP': 50000,
        Laba: 35000,
        'Log Diperbaharui': '01-11-2026 12:00:00 +0700',
        '@Harga': 85000,
        'Sub Total': 85000,
        'HPP Detail': 50000,
        'Laba Detail': 35000,
        'Nominal Pembayaran 1': 100000,
        'Nominal Kembalian': 15000,
      }),
    ]);

    const result = await parseErzapSalesWorkbook(buffer);
    const byNo = byTransactionNumber(result);

    expect(byNo['J-RETUR-TOTAL'].status).toBe('retur_total');
    expect(byNo['J-RETUR-PARTIAL'].status).toBe('retur_partial');
    expect(result.stats.byStatus).toEqual({
      completed: 0,
      void: 1,
      retur_total: 1,
      retur_partial: 1,
    });

    const voidInvoice = byNo['J-VOID'];
    expect(voidInvoice.transactionNumber).toBe('J-VOID');
    expect(voidInvoice.status).toBe('void');
    expect(voidInvoice.paymentStatus).toBe('refunded');
    expect(voidInvoice.voidedAt?.toISOString()).toBe(
      '2026-11-01T05:00:00.000Z',
    );
    expect(voidInvoice.voidedAt?.getTime()).toBe(
      voidInvoice.updatedAt.getTime(),
    );
    expect(voidInvoice.subtotal).toBe(0);
    expect(voidInvoice.total).toBe(0);
    expect(voidInvoice.totalHpp).toBe(0);
    expect(voidInvoice.totalLaba).toBe(0);
    expect(voidInvoice.items[0]).toMatchObject({
      quantity: 0,
      unitPrice: 0,
      subtotal: 0,
      hppDetail: 0,
      unitCost: 0,
    });
    expect(voidInvoice.payments).toEqual([
      {
        leg: 1,
        paymentMethod: 'cash',
        rawMethod: 'Bayar Tunai',
        kasBank: 'Kasir',
        amount: 85000,
        tendered: 100000,
        change: 15000,
        status: 'refunded',
      },
    ]);
    expect(result.stats.sumVoidRetainedPayments).toBe(85000);
    expect(result.stats.sumTotalFaktur).toBe(200000);
    expect(result.stats.reconciliationMismatches).toEqual([]);
  });

  it('distinguishes internal Service transfer-outlet from external Service and counts walk-in customers', async () => {
    expect(DEFAULT_INTERNAL_SERVICE_CUSTOMER_CODES).toEqual([
      '5LBT9I221',
      '1GAK9133114',
      'KDJ1NI231',
    ]);

    const buffer = await fullWorkbook([
      invoiceRow('J-INT', {
        'Tipe Penjualan': 'Service',
        'Kode Pelanggan': '5lbt9i221',
      }),
      invoiceRow('J-EXT', {
        'Tipe Penjualan': 'Service',
        'Kode Pelanggan': 'EXT001',
      }),
      invoiceRow('J-WALK', {
        'Tipe Penjualan': 'Retail',
        'Kode Pelanggan': null,
        'Nama Pelanggan': 'Walk In',
      }),
      invoiceRow('J-RETAIL', { 'Kode Pelanggan': 'CUST001' }),
    ]);

    const result = await parseErzapSalesWorkbook(buffer);
    const byNo = byTransactionNumber(result);
    expect(byNo['J-INT'].isTransferOutlet).toBe(true);
    expect(byNo['J-EXT'].isTransferOutlet).toBe(false);
    expect(byNo['J-WALK'].isTransferOutlet).toBe(false);
    expect(byNo['J-WALK'].customerCode).toBeNull();
    expect(result.stats.transferOutletCount).toBe(1);
    expect(result.stats.externalServiceCount).toBe(1);
    expect(result.stats.walkInCount).toBe(1);

    const customBuffer = await fullWorkbook([
      invoiceRow('J-CUSTOM', {
        'Tipe Penjualan': 'Service',
        'Kode Pelanggan': 'CUSTOM1',
      }),
    ]);
    const defaultResult = await parseErzapSalesWorkbook(customBuffer);
    expect(defaultResult.invoices[0].isTransferOutlet).toBe(false);
    expect(defaultResult.stats.transferOutletCount).toBe(0);
    expect(defaultResult.stats.externalServiceCount).toBe(1);

    const customResult = await parseErzapSalesWorkbook(customBuffer, {
      internalServiceCustomerCodes: ['custom1'],
    });
    expect(customResult.invoices[0].isTransferOutlet).toBe(true);
    expect(customResult.stats.transferOutletCount).toBe(1);
    expect(customResult.stats.externalServiceCount).toBe(0);
  });

  it('extracts customerAddress and keeps Service rows non-transfer when internalServiceCustomerCodes is empty', async () => {
    const buffer = await fullWorkbook([
      invoiceRow('J-ADDR', {
        'Tipe Penjualan': 'Service',
        'Kode Pelanggan': '5LBT9I221',
        Alamat: ' Jl. Mawar No. 1 _x000D_ ',
      }),
      invoiceRow('J-ADDR-DASH', {
        'Tipe Penjualan': 'Service',
        'Kode Pelanggan': '5LBT9I221',
        Alamat: ' - ',
      }),
    ]);

    const result = await parseErzapSalesWorkbook(buffer, {
      internalServiceCustomerCodes: [],
    });
    const byNo = byTransactionNumber(result);
    expect(byNo['J-ADDR'].customerAddress).toBe('Jl. Mawar No. 1');
    expect(byNo['J-ADDR-DASH'].customerAddress).toBeNull();
    expect(byNo['J-ADDR'].isTransferOutlet).toBe(false);
    expect(byNo['J-ADDR-DASH'].isTransferOutlet).toBe(false);
    expect(result.stats.transferOutletCount).toBe(0);
    expect(result.stats.externalServiceCount).toBe(2);
    expect(result.warnings).toEqual([]);
    expect(result.stats.reconciliationMismatches).toEqual([]);
  });

  it('rounds unitCost to two decimals and returns 0 when quantity is 0', async () => {
    const shared = {
      'Total Penjualan': 150000,
      'Total Faktur': 150000,
      'Total HPP': 105000,
      Laba: 45000,
      'Nominal Pembayaran 1': 150000,
    };
    const buffer = await fullWorkbook([
      invoiceRow('J-UNIT-COST', {
        ...shared,
        Barcode: 'UC-1',
        Jumlah: 3,
        '@Harga': 50000,
        'Sub Total': 150000,
        'HPP Detail': 100000,
        'Laba Detail': 50000,
      }),
      invoiceRow('J-UNIT-COST', {
        ...shared,
        Barcode: 'UC-2',
        Jumlah: 0,
        '@Harga': 0,
        'Sub Total': 0,
        'HPP Detail': 5000,
        'Laba Detail': 0,
      }),
    ]);

    const result = await parseErzapSalesWorkbook(buffer);
    expect(result.stats.reconciliationMismatches).toEqual([]);
    expect(result.invoices[0].items).toHaveLength(2);
    expect(result.invoices[0].items[0].unitCost).toBe(33333.33);
    expect(result.invoices[0].items[1].unitCost).toBe(0);
  });

  it('records reconciliation mismatches for item subtotal, formula, HPP, and payments while respecting tolerance and formula signs', async () => {
    const buffer = await fullWorkbook([
      invoiceRow('J-BAD', {
        'Total Penjualan': 100000,
        'Total Faktur': 120000,
        'Total HPP': 90000,
        Laba: 10000,
        'Nominal Pembayaran 1': 100000,
        Jumlah: 1,
        '@Harga': 90000,
        'Sub Total': 90000,
        'HPP Detail': 50000,
        'Laba Detail': 40000,
      }),
      invoiceRow('J-FORMULA', {
        'Total Penjualan': 100000,
        'Ongkos Kirim': 10000,
        Potongan: 5000,
        PPN: 1100,
        Pembulatan: 100,
        'Total Faktur': 106200,
        'Nominal Pembayaran 1': 106200,
      }),
      invoiceRow('J-TOLERANCE', {
        'Total Penjualan': 100000.05,
        'Total Faktur': 100000.05,
        'Nominal Pembayaran 1': 100000.05,
        '@Harga': 100000,
        'Sub Total': 100000,
      }),
    ]);

    const result = await parseErzapSalesWorkbook(buffer);
    expect(result.stats.reconciliationMismatches).toHaveLength(4);
    expect(
      result.stats.reconciliationMismatches.every(
        (mismatch) => mismatch.transactionNumber === 'J-BAD',
      ),
    ).toBe(true);
    const reasons = result.stats.reconciliationMismatches
      .map((mismatch) => mismatch.reason)
      .join('\n');
    expect(reasons).toMatch(/Item subtotal sum/);
    expect(reasons).toMatch(/Invoice formula/);
    expect(reasons).toMatch(/Item HPP sum/);
    expect(reasons).toMatch(/Payment sum/);
  });

  it('accepts Buffer, ArrayBuffer, and base64 string inputs', async () => {
    const buffer = await fullWorkbook([invoiceRow('J-INPUT')]);
    const arrayBuffer = buffer.buffer.slice(
      buffer.byteOffset,
      buffer.byteOffset + buffer.byteLength,
    ) as unknown as ArrayBuffer;

    const fromBuffer = await parseErzapSalesWorkbook(buffer);
    const fromArrayBuffer = await parseErzapSalesWorkbook(arrayBuffer);
    const fromBase64 = await parseErzapSalesWorkbook(buffer.toString('base64'));

    expect(fromBuffer.invoices[0].transactionNumber).toBe('J-INPUT');
    expect(fromArrayBuffer.invoices[0].transactionNumber).toBe('J-INPUT');
    expect(fromBase64.invoices[0].transactionNumber).toBe('J-INPUT');
  });
});
