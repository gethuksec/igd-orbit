/**
 * Pure parser for Erzap 77-column "Rekap Penjualan" XLSX exports.
 *
 * No DB or filesystem side effects beyond loading the supplied workbook data.
 * Groups item rows by No Faktur, preserves the two Catatan columns as invoice
 * header notes (first) and item notes (second), normalizes `mrg ` continuation
 * prefixes, and reconciles invoice totals for non-void transactions.
 */
import * as fs from 'fs';
const ExcelJS = require('exceljs');

export type ErzapInvoiceStatus =
  'completed' | 'void' | 'retur_total' | 'retur_partial';

export type ErzapPaymentMethodCode =
  'cash' | 'e-wallet' | 'transfer' | 'deposit' | 'credit' | 'card';

export interface ErzapParsedPayment {
  leg: 1 | 2;
  paymentMethod: ErzapPaymentMethodCode;
  rawMethod: string;
  kasBank: string | null;
  amount: number;
  tendered: number;
  change: number;
  status: 'completed' | 'refunded';
}

export interface ErzapParsedItem {
  rowNumber: number;
  barcode: string;
  productName: string;
  kodeRef: string | null;
  category: string | null;
  brand: string | null;
  unit: string | null;
  quantity: number;
  unitPrice: number;
  discountAmount: number;
  subtotal: number;
  hppDetail: number;
  unitCost: number;
  labaDetail: number;
  itemNotes: string | null;
}

export interface ErzapParsedInvoice {
  transactionNumber: string;
  rowNumbers: number[];
  outletName: string;
  warehouseName: string;
  invoiceDate: Date;
  createdAt: Date;
  updatedAt: Date;
  voidedAt: Date | null;
  termin: string;
  tipePenjualan: string;
  isTransferOutlet: boolean;
  statusRaw: string;
  status: ErzapInvoiceStatus;
  paymentStatus: 'paid' | 'refunded';
  customerCode: string | null;
  customerName: string | null;
  customerPhone: string | null;
  customerTierRaw: string | null;
  customerAddress: string | null;
  salesName: string | null;
  operatorName: string | null;
  expeditionName: string | null;
  trackingNumber: string | null;
  keterangan: string | null;
  headerNotes: string | null;
  subtotal: number;
  shippingCost: number;
  discountAmount: number;
  taxAmount: number;
  roundingAmount: number;
  total: number;
  totalHpp: number;
  totalLaba: number;
  totalRetur: number;
  payments: ErzapParsedPayment[];
  items: ErzapParsedItem[];
}

export interface ErzapParseStats {
  totalItemRows: number;
  totalInvoices: number;
  byStatus: Record<ErzapInvoiceStatus, number>;
  byOutlet: Record<string, number>;
  transferOutletCount: number;
  externalServiceCount: number;
  walkInCount: number;
  splitPaymentCount: number;
  nonContiguousInvoiceNumbers: string[];
  sumTotalFaktur: number;
  sumTotalHpp: number;
  sumTotalLaba: number;
  sumTotalRetur: number;
  sumVoidRetainedPayments: number;
  reconciliationMismatches: Array<{
    transactionNumber: string;
    reason: string;
  }>;
}

export interface ErzapParseOptions {
  internalServiceCustomerCodes?: string[];
}

export interface ErzapParseResult {
  invoices: ErzapParsedInvoice[];
  warnings: string[];
  stats: ErzapParseStats;
}

export const DEFAULT_INTERNAL_SERVICE_CUSTOMER_CODES: readonly string[] = [
  '5LBT9I221',
  '1GAK9133114',
  'KDJ1NI231',
];

function flattenCellValue(raw: any): any {
  if (raw === null || raw === undefined) return null;
  if (raw instanceof Date) return raw;
  if (typeof raw !== 'object') return raw;
  if (Array.isArray(raw.richText)) {
    return raw.richText
      .map((part: any) =>
        part && typeof part.text === 'string' ? part.text : '',
      )
      .join('');
  }
  if (typeof raw.text === 'string') return raw.text;
  if ('result' in raw) return flattenCellValue(raw.result);
  if (typeof raw.error === 'string') return null;
  return '';
}

function cleanRawText(value: string): string {
  return value
    .replace(/_x000D_/gi, '')
    .replace(/\r/g, '')
    .trim();
}

function normHeader(value: any): string {
  const flat = flattenCellValue(value);
  return String(flat ?? '')
    .replace(/_x000D_/gi, '')
    .toLowerCase()
    .replace(/%/g, 'pct')
    .replace(/[^a-z0-9]+/g, '');
}

const FIELD_ALIASES = {
  transactionNumber: [
    'nofaktur',
    'nomorfaktur',
    'transactionnumber',
    'nofak',
    'invoicenumber',
    'nomorinvoice',
  ],
  outletName: ['outlet', 'namaoutlet', 'outletname', 'cabang', 'toko'],
  warehouseName: [
    'gudang',
    'namagudang',
    'warehouse',
    'warehousename',
    'gudangasal',
  ],
  invoiceDate: [
    'tanggalfaktur',
    'tglfaktur',
    'tanggal',
    'tanggalinvoice',
    'invoicedate',
    'tgl',
  ],
  createdAt: ['logdibuat', 'dibuat', 'tanggaldibuat', 'createdat', 'created'],
  updatedAt: [
    'logdiperbaharui',
    'logdiperbarui',
    'diperbaharui',
    'diperbarui',
    'tanggaldiperbaharui',
    'tanggaldiperbarui',
    'updatedat',
    'updated',
  ],
  termin: [
    'termin',
    'terminpembayaran',
    'paymentterm',
    'paymenttermname',
    'tenor',
  ],
  tipePenjualan: [
    'tipepenjualan',
    'jenispenjualan',
    'tipetransaksi',
    'jenistransaksi',
    'salestype',
    'transactiontype',
    'tipe',
  ],
  statusRaw: [
    'status',
    'statusfaktur',
    'statusinvoice',
    'statuspenjualan',
    'statustransaksi',
  ],
  customerCode: [
    'kodepelanggan',
    'kodecustomer',
    'kodecust',
    'customercode',
    'kodeklien',
  ],
  customerName: [
    'namapelanggan',
    'namacustomer',
    'customername',
    'pelanggan',
    'namacust',
  ],
  customerPhone: [
    'notelppelanggan',
    'noteleponpelanggan',
    'noteleponhp',
    'telppelanggan',
    'nohppelanggan',
    'nohandphone',
    'nomorhandphone',
    'teleponpelanggan',
    'hppelanggan',
    'kontakpelanggan',
    'customerphone',
    'phonecustomer',
    'notelp',
    'notelepon',
    'notelephone',
    'telepon',
    'telp',
    'nohp',
    'nomorhp',
    'handphone',
    'phone',
    'hp',
    'kontak',
  ],
  customerTierRaw: [
    'tipepelanggan',
    'tipecustomer',
    'customertype',
    'tierpelanggan',
    'customertier',
    'levelpelanggan',
    'levelcustomer',
    'grupelanggan',
    'groupelanggan',
    'kategoripelanggan',
    'jenispelanggan',
    'jeniscustomer',
    'tier',
  ],
  customerAddress: ['alamat', 'alamatpelanggan', 'customeraddress'],
  salesName: [
    'sales',
    'namasales',
    'salesman',
    'namasalesman',
    'salesperson',
    'salesname',
  ],
  operatorName: [
    'operator',
    'namaoperator',
    'kasir',
    'namakasir',
    'operatorname',
  ],
  expeditionName: [
    'ekspedisi',
    'namaexpedisi',
    'expedition',
    'expeditionname',
    'kurir',
    'namakurir',
  ],
  trackingNumber: [
    'noresi',
    'nomorresi',
    'noresipengiriman',
    'nomorresipengiriman',
    'resipengiriman',
    'resi',
    'trackingnumber',
    'trackingno',
    'tracking',
    'waybill',
    'nowaybill',
    'nomorwaybill',
    'airwaybill',
    'noairwaybill',
    'nomortracking',
  ],
  keterangan: ['keterangan', 'description', 'remark', 'remarks', 'info'],
  headerNotes: [
    'catatanfaktur',
    'catatanheader',
    'catataninvoice',
    'catatanpenjualan',
    'catatantransaksi',
    'headernotes',
  ],
  subtotal: [
    'totalpenjualan',
    'subtotalfaktur',
    'subtotalinvoice',
    'subtotalheader',
    'subtotalpenjualan',
    'subtotaltransaksi',
  ],
  shippingCost: [
    'ongkir',
    'biayaongkir',
    'ongkoskirim',
    'biayapengiriman',
    'ongkospengiriman',
    'shippingcost',
    'shipping',
    'biayakirim',
    'deliverycost',
  ],
  discountAmount: [
    'potongan',
    'voucher',
    'cashback',
    'pointpelanggan',
    'poinpelanggan',
    'potonganmarketplace',
    'diskonfaktur',
    'diskoninvoice',
    'diskonheader',
    'diskonpenjualan',
    'discountinvoice',
    'discountheader',
  ],
  taxAmount: ['ppn', 'tax', 'taxamount', 'jumlahpajak', 'ppnkeluaran'],
  roundingAmount: [
    'pembulatan',
    'rounding',
    'roundingamount',
    'selisihpembulatan',
    'adjustment',
  ],
  total: [
    'totalfaktur',
    'grandtotal',
    'totalinvoice',
    'totalbayar',
    'totalnett',
    'nettotal',
    'totaltransaksi',
  ],
  totalHpp: [
    'totalhpp',
    'hpptotal',
    'totalhppfaktur',
    'totalmodal',
    'totalhargapokok',
    'totalcost',
  ],
  totalLaba: [
    'laba',
    'totallaba',
    'labatotal',
    'totallabafaktur',
    'totalprofit',
    'totalmargin',
    'totalkeuntungan',
  ],
  totalRetur: [
    'totalfakturretur',
    'totalretur',
    'totalreturfaktur',
    'totalreturn',
    'retur',
    'totalreturpenjualan',
  ],
  payMethod1: [
    'jenispembayaran1',
    'pembayaran1',
    'payment1',
    'paymentmethod1',
    'jenisbayar1',
    'metodepembayaran1',
    'tipemembayaran1',
    'carapembayaran1',
    'metodebayar1',
    'jenispembayaran',
    'jenisbayar',
    'metodepembayaran',
  ],
  kasBank1: [
    'kasbankpembayaran1',
    'kasbank1',
    'kas1',
    'bank1',
    'kasbank',
    'akunpembayaran1',
    'akunkasbank1',
    'coapembayaran1',
    'kasbankpembayaran',
  ],
  nom1: [
    'nominalpembayaran1',
    'nominal1',
    'nom1',
    'bayar1',
    'amount1',
    'jumlahpembayaran1',
    'nominalbayar1',
    'nominalpembayaran',
    'nominalbayar',
  ],
  payMethod2: [
    'jenispembayaran2',
    'pembayaran2',
    'payment2',
    'paymentmethod2',
    'jenisbayar2',
    'metodepembayaran2',
    'tipemembayaran2',
    'carapembayaran2',
    'metodebayar2',
  ],
  kasBank2: [
    'kasbankpembayaran2',
    'kasbank2',
    'kas2',
    'bank2',
    'akunpembayaran2',
    'akunkasbank2',
    'coapembayaran2',
  ],
  nom2: [
    'nominalpembayaran2',
    'nominal2',
    'nom2',
    'bayar2',
    'amount2',
    'jumlahpembayaran2',
    'nominalbayar2',
  ],
  change: [
    'nominalkembalian',
    'kembalian',
    'uangkembalian',
    'uangkembali',
    'change',
    'changeamount',
    'nominalkembali',
  ],
  barcode: ['barcode', 'barkod', 'kodebarcode', 'scanbarcode'],
  productName: [
    'namabarang',
    'namaproduk',
    'productname',
    'namaitem',
    'itemname',
    'namaprodukitem',
    'namabarangitem',
    'produk',
    'barang',
  ],
  kodeRef: [
    'koderef',
    'kodereferensi',
    'refcode',
    'kodesku',
    'sku',
    'kodeitem',
    'kodebarang',
    'kodeproduk',
  ],
  category: [
    'kategori',
    'kategoriproduk',
    'kategoribarang',
    'category',
    'jenisbarang',
    'jenisproduk',
  ],
  brand: ['merek', 'merk', 'brand', 'merekbarang', 'brandname'],
  unit: ['satuan', 'unit', 'satuanbarang', 'uom', 'unitname'],
  quantity: [
    'jumlah',
    'qty',
    'quantity',
    'jumlahbarang',
    'jumlahitem',
    'jumlahqty',
  ],
  unitPrice: [
    'harga',
    'hargasatuan',
    'hargajual',
    'unitprice',
    'price',
    'hargaperpcs',
    'hargaitem',
    'hargabarang',
    'nilaijual',
  ],
  itemDiscountAmount: [
    'diskonitem',
    'diskonbaris',
    'diskonproduk',
    'potonganitem',
    'itemdiscount',
    'discountitem',
    'diskonitemproduk',
  ],
  itemSubtotal: [
    'subtotal',
    'subtotalitem',
    'subtotalbaris',
    'subtotalproduk',
    'itemsubtotal',
    'totalitem',
    'totalbaris',
  ],
  hppDetail: [
    'hppdetail',
    'hppd',
    'hppitem',
    'hpp',
    'costdetail',
    'hargapokokdetail',
    'hargapokokitem',
    'hargapokok',
    'hargamodal',
    'hargamodalitem',
    'costprice',
    'modal',
    'modalitem',
  ],
  labaDetail: [
    'labadetail',
    'labaitem',
    'profitdetail',
    'profititem',
    'keuntunganitem',
    'marginitem',
    'labaproduk',
  ],
  itemNotes: [
    'catatanitem',
    'catatanbarang',
    'catatanproduk',
    'catatanitembaris',
    'itemnotes',
  ],
} as const;

type MappedField = keyof typeof FIELD_ALIASES;
type CellMap = Partial<Record<MappedField, CellRead>>;

interface CellRead {
  value: any;
  hadMrg: boolean;
}

interface DataRow {
  rowNumber: number;
  cells: CellMap;
}

interface InvoiceGroup {
  transactionNumber: string;
  rowNumbers: number[];
  rows: DataRow[];
}

const ALIAS_TO_FIELD = new Map<string, MappedField>();
for (const field of Object.keys(FIELD_ALIASES) as MappedField[]) {
  for (const alias of FIELD_ALIASES[field]) {
    const key = normHeader(alias);
    if (key && !ALIAS_TO_FIELD.has(key)) {
      ALIAS_TO_FIELD.set(key, field);
    }
  }
}

const AMBIGUOUS_DISCOUNT_HEADERS = new Set(['diskon', 'discount']);
const AMBIGUOUS_TOTAL_HEADERS = new Set(['total']);

const HEADER_CONFLICT_FIELDS: MappedField[] = [
  'outletName',
  'warehouseName',
  'invoiceDate',
  'createdAt',
  'updatedAt',
  'termin',
  'tipePenjualan',
  'statusRaw',
  'customerCode',
  'customerName',
  'customerPhone',
  'customerTierRaw',
  'customerAddress',
  'salesName',
  'operatorName',
  'expeditionName',
  'trackingNumber',
  'keterangan',
  'headerNotes',
  'subtotal',
  'shippingCost',
  'discountAmount',
  'taxAmount',
  'roundingAmount',
  'total',
  'totalHpp',
  'totalLaba',
  'totalRetur',
  'payMethod1',
  'kasBank1',
  'nom1',
  'payMethod2',
  'kasBank2',
  'nom2',
  'change',
];

const NUMERIC_HEADER_FIELDS = new Set<MappedField>([
  'subtotal',
  'shippingCost',
  'discountAmount',
  'taxAmount',
  'roundingAmount',
  'total',
  'totalHpp',
  'totalLaba',
  'totalRetur',
  'nom1',
  'nom2',
  'change',
]);

const RECONCILIATION_TOLERANCE = 0.05;

const MONTH_SHORT: Record<string, number> = {
  jan: 0,
  feb: 1,
  mar: 2,
  apr: 3,
  may: 4,
  mei: 4,
  jun: 5,
  jul: 6,
  aug: 7,
  agu: 7,
  agt: 7,
  sep: 8,
  oct: 9,
  okt: 9,
  nov: 10,
  dec: 11,
  des: 11,
};

function readCellValue(raw: any): CellRead {
  const flat = flattenCellValue(raw);
  if (typeof flat === 'string') {
    const cleaned = cleanRawText(flat);
    if (cleaned === '') return { value: null, hadMrg: false };
    const match = /^mrg(?:\s+([\s\S]*))?$/i.exec(cleaned);
    if (match) {
      const rest = cleanRawText(match[1] ?? '');
      return { value: rest === '' ? null : rest, hadMrg: true };
    }
    return { value: cleaned, hadMrg: false };
  }
  if (flat === null || flat === undefined) {
    return { value: null, hadMrg: false };
  }
  return { value: flat, hadMrg: false };
}

function valueToText(value: any): string | null {
  if (value === null || value === undefined) return null;
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value.toISOString();
  }
  const text = cleanRawText(String(value));
  return text === '' ? null : text;
}

function isEmptyCellValue(value: any): boolean {
  if (value === null || value === undefined) return true;
  if (typeof value === 'string') return cleanRawText(value) === '';
  return false;
}

function parseNumberValue(value: any): number {
  if (value === null || value === undefined) return 0;
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return 0;
    return Object.is(value, -0) ? 0 : value;
  }
  if (typeof value === 'boolean') return value ? 1 : 0;
  if (value instanceof Date) return 0;

  let text = cleanRawText(String(value)).replace(/\s+/g, '');
  if (!text) return 0;
  text = text.replace(/^Rp\.?/i, '');

  let negative = false;
  if (/^\(.*\)$/.test(text)) {
    negative = true;
    text = text.slice(1, -1);
  }
  if (text.endsWith('%')) text = text.slice(0, -1);

  const hasDot = text.includes('.');
  const hasComma = text.includes(',');
  if (hasDot && hasComma) {
    if (text.lastIndexOf(',') > text.lastIndexOf('.')) {
      text = text.replace(/\./g, '').replace(/,/g, '.');
    } else {
      text = text.replace(/,/g, '');
    }
  } else if (hasComma) {
    const parts = text.split(',');
    text =
      parts.length === 2 ? `${parts[0]}.${parts[1]}` : text.replace(/,/g, '');
  } else if (hasDot) {
    const parts = text.split('.');
    if (parts.length > 2) text = parts.join('');
  }

  text = text.replace(/[^0-9eE+\-.]/g, '');
  let number = Number(text);
  if (!Number.isFinite(number)) number = 0;
  if (negative) number = -number;
  return Object.is(number, -0) ? 0 : number;
}

function makeUtcDate(year: number, month: number, day: number): Date | null {
  const date = new Date(Date.UTC(year, month, day));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month ||
    date.getUTCDate() !== day
  ) {
    return null;
  }
  return date;
}

function parseInvoiceDateValue(value: any): Date | null {
  if (value === null || value === undefined) return null;
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) return null;
    return makeUtcDate(
      value.getUTCFullYear(),
      value.getUTCMonth(),
      value.getUTCDate(),
    );
  }
  if (typeof value === 'number' && Number.isFinite(value)) {
    const serialDay = Math.floor(value);
    const date = new Date(Date.UTC(1899, 11, 30) + serialDay * 86400000);
    if (Number.isNaN(date.getTime())) return null;
    return makeUtcDate(
      date.getUTCFullYear(),
      date.getUTCMonth(),
      date.getUTCDate(),
    );
  }

  const text = valueToText(value);
  if (!text) return null;

  let match = /^(\d{1,2})[-/\s]([A-Za-z]{3,})[-/\s](\d{4})/.exec(text);
  if (match) {
    const month = MONTH_SHORT[match[2].slice(0, 3).toLowerCase()];
    if (month === undefined) return null;
    return makeUtcDate(Number(match[3]), month, Number(match[1]));
  }
  match = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/.exec(text);
  if (match) {
    return makeUtcDate(
      Number(match[1]),
      Number(match[2]) - 1,
      Number(match[3]),
    );
  }
  match = /^(\d{1,2})[-/](\d{1,2})[-/](\d{4})/.exec(text);
  if (match) {
    return makeUtcDate(
      Number(match[3]),
      Number(match[2]) - 1,
      Number(match[1]),
    );
  }
  return null;
}

function parseOffsetMinutes(value: string | undefined): number | null {
  if (!value) return null;
  if (value.toUpperCase() === 'Z') return 0;
  const match = /^([+-])(\d{2}):?(\d{2})$/.exec(value);
  if (!match) return null;
  const total = Number(match[2]) * 60 + Number(match[3]);
  return match[1] === '+' ? total : -total;
}

function parseTimestampValue(value: any): Date | null {
  if (value === null || value === undefined) return null;
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : new Date(value.getTime());
  }
  if (typeof value === 'number' && Number.isFinite(value)) {
    const date = new Date(Date.UTC(1899, 11, 30) + value * 86400000);
    return Number.isNaN(date.getTime()) ? null : date;
  }

  const text = valueToText(value);
  if (!text) return null;

  let match =
    /^(\d{1,2})[-/](\d{1,2})[-/](\d{4})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?)?(?:\s*(Z|[+-]\d{2}:?\d{2}))?$/i.exec(
      text,
    );
  if (match) {
    const hasTime = match[4] !== undefined;
    const fraction = match[7] ?? '';
    const ms = fraction ? Number(fraction.padEnd(3, '0')) : 0;
    const offset = parseOffsetMinutes(match[8]);
    const effectiveOffset = offset ?? (hasTime ? 7 * 60 : 0);
    const utcBase = Date.UTC(
      Number(match[3]),
      Number(match[2]) - 1,
      Number(match[1]),
      Number(match[4] ?? 0),
      Number(match[5] ?? 0),
      Number(match[6] ?? 0),
      ms,
    );
    if (Number.isNaN(utcBase)) return null;
    const date = new Date(utcBase - effectiveOffset * 60000);
    return Number.isNaN(date.getTime()) ? null : date;
  }

  match =
    /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?)?(?:\s*(Z|[+-]\d{2}:?\d{2}))?$/i.exec(
      text,
    );
  if (match) {
    const offset = parseOffsetMinutes(match[8]);
    if (offset !== null) {
      const fraction = match[7] ?? '';
      const ms = fraction ? Number(fraction.padEnd(3, '0')) : 0;
      const utcBase = Date.UTC(
        Number(match[1]),
        Number(match[2]) - 1,
        Number(match[3]),
        Number(match[4] ?? 0),
        Number(match[5] ?? 0),
        Number(match[6] ?? 0),
        ms,
      );
      if (Number.isNaN(utcBase)) return null;
      const date = new Date(utcBase - offset * 60000);
      return Number.isNaN(date.getTime()) ? null : date;
    }
    const fallback = new Date(text.replace(' ', 'T'));
    if (!Number.isNaN(fallback.getTime())) return fallback;
  }

  const fallback = new Date(text);
  return Number.isNaN(fallback.getTime()) ? null : fallback;
}

function headerValuesEqual(field: MappedField, a: any, b: any): boolean {
  if (NUMERIC_HEADER_FIELDS.has(field)) {
    return Math.abs(parseNumberValue(a) - parseNumberValue(b)) < 1e-9;
  }
  if (field === 'invoiceDate') {
    const da = parseInvoiceDateValue(a);
    const db = parseInvoiceDateValue(b);
    if (da && db) return da.getTime() === db.getTime();
  }
  if (field === 'createdAt' || field === 'updatedAt') {
    const da = parseTimestampValue(a);
    const db = parseTimestampValue(b);
    if (da && db) return da.getTime() === db.getTime();
  }
  const sa = valueToText(a) ?? '';
  const sb = valueToText(b) ?? '';
  return sa.toLowerCase() === sb.toLowerCase();
}

function formatWarningValue(value: any): string {
  if (value instanceof Date) return value.toISOString();
  return String(value ?? '');
}

function mergeHeaderCells(group: InvoiceGroup, warnings: string[]): CellMap {
  const merged: CellMap = {};
  for (const row of group.rows) {
    for (const field of HEADER_CONFLICT_FIELDS) {
      const read = row.cells[field];
      if (!read) continue;
      if (isEmptyCellValue(read.value)) continue;

      const existing = merged[field];
      if (read.hadMrg) {
        if (!existing || isEmptyCellValue(existing.value)) {
          merged[field] = read;
        }
        continue;
      }

      if (!existing || isEmptyCellValue(existing.value)) {
        merged[field] = read;
        continue;
      }

      if (!headerValuesEqual(field, existing.value, read.value)) {
        warnings.push(
          `Konflik field header '${field}' pada faktur ${group.transactionNumber} baris ${row.rowNumber}: '${formatWarningValue(read.value)}' berbeda dari '${formatWarningValue(existing.value)}' (nilai pertama dipertahankan)`,
        );
      }
    }
  }
  return merged;
}

function mapPaymentMethod(rawMethod: string): ErzapPaymentMethodCode {
  const value = rawMethod.trim().toLowerCase();
  if (!value) return 'cash';
  if (value.includes('deposit')) return 'deposit';
  if (
    value.includes('qris') ||
    value.includes('e-wallet') ||
    value.includes('ewallet') ||
    value.includes('e wallet') ||
    value.includes('ovo') ||
    value.includes('dana') ||
    value.includes('gopay') ||
    value.includes('shopeepay') ||
    value.includes('linkaja')
  ) {
    return 'e-wallet';
  }
  if (value.includes('transfer') || value.includes('bank')) {
    return 'transfer';
  }
  if (
    value.includes('kredit') ||
    value.includes('credit') ||
    value.includes('tempo') ||
    value.includes('termin')
  ) {
    return 'credit';
  }
  if (
    value.includes('kartu') ||
    value.includes('card') ||
    value.includes('debit')
  ) {
    return 'card';
  }
  return 'cash';
}

function mapInvoiceStatus(rawStatus: string): ErzapInvoiceStatus {
  const value = rawStatus.trim().toLowerCase().replace(/\s+/g, ' ');
  if (value === 'dibatalkan' || value === 'void' || value === 'batal') {
    return 'void';
  }
  if (
    value === 'retur total' ||
    value === 'retur_total' ||
    value === 'returtotal'
  ) {
    return 'retur_total';
  }
  if (
    value === 'retur sebagian' ||
    value === 'retur_partial' ||
    value === 'returpartial' ||
    value === 'retur partial'
  ) {
    return 'retur_partial';
  }
  return 'completed';
}

function roundMoney(value: number): number {
  const rounded = Math.round(value * 100) / 100;
  return Object.is(rounded, -0) ? 0 : rounded;
}

function buildPayments(params: {
  pay1Raw: string | null;
  pay2Raw: string | null;
  kas1: string | null;
  kas2: string | null;
  nom1: number;
  nom2: number;
  change: number;
  refunded: boolean;
}): ErzapParsedPayment[] {
  const payments: ErzapParsedPayment[] = [];
  const shouldAddLeg1 =
    !params.refunded || params.pay1Raw !== null || params.nom1 > 0;
  const shouldAddLeg2 = params.pay2Raw !== null || params.nom2 > 0;

  const addLeg = (
    leg: 1 | 2,
    rawMethod: string | null,
    kasBank: string | null,
    tendered: number,
  ): ErzapParsedPayment => ({
    leg,
    paymentMethod: mapPaymentMethod(rawMethod ?? ''),
    rawMethod: rawMethod ?? '',
    kasBank,
    amount: tendered,
    tendered,
    change: 0,
    status: params.refunded ? 'refunded' : 'completed',
  });

  if (shouldAddLeg1) {
    payments.push(addLeg(1, params.pay1Raw, params.kas1, params.nom1));
  }
  if (shouldAddLeg2) {
    payments.push(addLeg(2, params.pay2Raw, params.kas2, params.nom2));
  }

  const changeAmount = params.change > 0 ? params.change : 0;
  if (changeAmount > 0 && payments.length > 0) {
    const leg1 = payments.find((payment) => payment.leg === 1);
    const leg2 = payments.find((payment) => payment.leg === 2);
    let target: ErzapParsedPayment | undefined;
    if (
      leg2 &&
      leg2.paymentMethod === 'cash' &&
      leg2.tendered >= changeAmount
    ) {
      target = leg2;
    } else if (leg1 && leg1.paymentMethod === 'cash') {
      target = leg1;
    } else if (leg2) {
      target = leg2;
    } else {
      target = leg1;
    }
    if (target) {
      target.change = changeAmount;
      target.amount = roundMoney(target.tendered - changeAmount);
    }
  }

  return payments;
}

function parseItemRow(row: DataRow): ErzapParsedItem {
  const barcode = valueToText(row.cells.barcode?.value) ?? '';
  const productName = valueToText(row.cells.productName?.value) ?? '';
  const quantity = parseNumberValue(row.cells.quantity?.value);
  const unitPrice = parseNumberValue(row.cells.unitPrice?.value);
  const discountAmount = parseNumberValue(row.cells.itemDiscountAmount?.value);
  const subtotal = parseNumberValue(row.cells.itemSubtotal?.value);
  const hppDetail = parseNumberValue(row.cells.hppDetail?.value);
  const labaDetail = parseNumberValue(row.cells.labaDetail?.value);
  const unitCost =
    quantity > 0 ? Math.round((hppDetail / quantity) * 100) / 100 : 0;

  return {
    rowNumber: row.rowNumber,
    barcode,
    productName,
    kodeRef: valueToText(row.cells.kodeRef?.value),
    category: valueToText(row.cells.category?.value),
    brand: valueToText(row.cells.brand?.value),
    unit: valueToText(row.cells.unit?.value),
    quantity,
    unitPrice,
    discountAmount,
    subtotal,
    hppDetail,
    unitCost,
    labaDetail,
    itemNotes: valueToText(row.cells.itemNotes?.value),
  };
}

function mapHeaders(
  headerRow: any,
  worksheetColumnCount: number,
): Partial<Record<MappedField, number>> {
  const columns: Partial<Record<MappedField, number>> = {};
  const catatanCols: number[] = [];
  const ambiguousDiscountCols: number[] = [];
  const ambiguousTotalCols: number[] = [];

  const maxColumn = Math.max(
    worksheetColumnCount || 0,
    headerRow.cellCount || 0,
    1,
  );
  for (let col = 1; col <= maxColumn; col += 1) {
    const header = normHeader(headerRow.getCell(col).value);
    if (!header) continue;

    if (header === 'catatan') {
      catatanCols.push(col);
      continue;
    }
    if (AMBIGUOUS_DISCOUNT_HEADERS.has(header)) {
      ambiguousDiscountCols.push(col);
      continue;
    }
    if (AMBIGUOUS_TOTAL_HEADERS.has(header)) {
      ambiguousTotalCols.push(col);
      continue;
    }

    const field = ALIAS_TO_FIELD.get(header);
    // First match wins: later item columns must never clobber earlier invoice columns.
    if (field && columns[field] === undefined) {
      columns[field] = col;
    } else if (field === 'customerTierRaw' && header === 'jenispelanggan') {
      // Prefer Jenis Pelanggan (usually populated) over Kategori Pelanggan.
      columns.customerTierRaw = col;
    }
  }

  for (const col of catatanCols) {
    if (columns.headerNotes === undefined) columns.headerNotes = col;
    else if (columns.itemNotes === undefined) columns.itemNotes = col;
  }

  const assignAmbiguous = (
    firstField: MappedField,
    secondField: MappedField,
    cols: number[],
  ) => {
    for (const col of cols) {
      if (columns[firstField] === undefined) columns[firstField] = col;
      else if (columns[secondField] === undefined) columns[secondField] = col;
    }
  };

  assignAmbiguous(
    'discountAmount',
    'itemDiscountAmount',
    ambiguousDiscountCols,
  );
  assignAmbiguous('total', 'itemSubtotal', ambiguousTotalCols);

  return columns;
}

function resolveInputBuffer(input: string | Buffer | ArrayBuffer): Buffer {
  if (typeof input === 'string') {
    const trimmed = input.trim();
    if (trimmed.startsWith('PK')) {
      return Buffer.from(trimmed, 'binary');
    }
    try {
      if (
        trimmed.length > 0 &&
        trimmed.length < 4096 &&
        fs.existsSync(trimmed)
      ) {
        return fs.readFileSync(trimmed);
      }
    } catch {
      // Best-effort path detection; fall through to base64/binary handling.
    }
    const dataUriMatch = /^data:[^;]+;base64,([\s\S]+)$/i.exec(trimmed);
    const base64 = (dataUriMatch ? dataUriMatch[1] : trimmed).replace(
      /\s+/g,
      '',
    );
    if (base64) {
      const decoded = Buffer.from(base64, 'base64');
      if (decoded.length > 0) return decoded;
    }
    return Buffer.from(input, 'binary');
  }
  if (input instanceof ArrayBuffer) {
    return Buffer.from(new Uint8Array(input));
  }
  return Buffer.from(input as any);
}

export async function parseErzapSalesWorkbook(
  input: string | Buffer | ArrayBuffer,
  options?: ErzapParseOptions,
): Promise<ErzapParseResult> {
  const buffer = resolveInputBuffer(input);
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer as any);

  const worksheets = wb.worksheets as any[];
  const normSheetName = (worksheet: any) =>
    String(worksheet?.name ?? '')
      .trim()
      .toLowerCase();
  const ws =
    worksheets.find(
      (worksheet) => normSheetName(worksheet) === 'rekap penjualan',
    ) ??
    worksheets.find((worksheet) =>
      normSheetName(worksheet).includes('rekap'),
    ) ??
    worksheets[0];
  if (!ws) throw new Error('File Excel kosong (tidak ada sheet)');

  const columns = mapHeaders(ws.getRow(1), ws.columnCount);
  if (columns.transactionNumber === undefined) {
    throw new Error('Kolom wajib tidak ditemukan: No Faktur');
  }

  const groups = new Map<string, InvoiceGroup>();
  const mappedEntries: Array<[MappedField, number]> = [];
  for (const field of Object.keys(columns) as MappedField[]) {
    const col = columns[field];
    if (typeof col === 'number') mappedEntries.push([field, col]);
  }

  ws.eachRow((row: any, rowNumber: number) => {
    if (rowNumber === 1) return;

    const cells: CellMap = {};
    let hasValue = false;
    for (const [field, col] of mappedEntries) {
      const read = readCellValue(row.getCell(col).value);
      cells[field] = read;
      if (!isEmptyCellValue(read.value)) hasValue = true;
    }
    if (!hasValue) return;

    const transactionNumber = valueToText(
      cells.transactionNumber?.value ?? null,
    );
    if (!transactionNumber) return;

    const dataRow: DataRow = { rowNumber, cells };
    const existing = groups.get(transactionNumber);
    if (existing) {
      existing.rowNumbers.push(rowNumber);
      existing.rows.push(dataRow);
    } else {
      groups.set(transactionNumber, {
        transactionNumber,
        rowNumbers: [rowNumber],
        rows: [dataRow],
      });
    }
  });

  const warnings: string[] = [];
  const invoices: ErzapParsedInvoice[] = [];
  const stats: ErzapParseStats = {
    totalItemRows: 0,
    totalInvoices: 0,
    byStatus: {
      completed: 0,
      void: 0,
      retur_total: 0,
      retur_partial: 0,
    },
    byOutlet: {},
    transferOutletCount: 0,
    externalServiceCount: 0,
    walkInCount: 0,
    splitPaymentCount: 0,
    nonContiguousInvoiceNumbers: [],
    sumTotalFaktur: 0,
    sumTotalHpp: 0,
    sumTotalLaba: 0,
    sumTotalRetur: 0,
    sumVoidRetainedPayments: 0,
    reconciliationMismatches: [],
  };

  const internalServiceCodes = new Set(
    (
      options?.internalServiceCustomerCodes ??
      DEFAULT_INTERNAL_SERVICE_CUSTOMER_CODES
    ).map((code) => code.trim().toLowerCase()),
  );

  for (const group of groups.values()) {
    const firstRowNumber = group.rowNumbers[0];
    const lastRowNumber = group.rowNumbers[group.rowNumbers.length - 1];
    if (lastRowNumber - firstRowNumber + 1 !== group.rowNumbers.length) {
      stats.nonContiguousInvoiceNumbers.push(group.transactionNumber);
    }

    const merged = mergeHeaderCells(group, warnings);
    const getText = (field: MappedField): string | null =>
      valueToText(merged[field]?.value ?? null);
    const getNumber = (field: MappedField): number =>
      parseNumberValue(merged[field]?.value ?? null);

    const transactionNumber = group.transactionNumber;
    const outletName = getText('outletName') ?? '';
    const warehouseName = getText('warehouseName') ?? '';
    const invoiceDate =
      parseInvoiceDateValue(merged.invoiceDate?.value ?? null) ??
      new Date(Date.UTC(1970, 0, 1));
    const createdAt =
      parseTimestampValue(merged.createdAt?.value ?? null) ?? invoiceDate;
    const updatedAt =
      parseTimestampValue(merged.updatedAt?.value ?? null) ?? invoiceDate;
    const termin = getText('termin') ?? '';
    const tipePenjualan = getText('tipePenjualan') ?? '';
    const statusRaw = getText('statusRaw') ?? '';
    const status = mapInvoiceStatus(statusRaw);
    const isVoid = status === 'void';
    const customerCode = getText('customerCode');
    const customerName = getText('customerName');
    const customerPhone = getText('customerPhone');
    const customerTierRaw = getText('customerTierRaw');
    const customerAddressRaw = getText('customerAddress');
    const customerAddress =
      customerAddressRaw === null || customerAddressRaw === '-'
        ? null
        : customerAddressRaw;
    const salesName = getText('salesName');
    const operatorName = getText('operatorName');
    const expeditionName = getText('expeditionName');
    const trackingNumber = getText('trackingNumber');
    const keterangan = getText('keterangan');
    const headerNotes = getText('headerNotes');

    const isService = tipePenjualan.trim().toLowerCase() === 'service';
    const isTransferOutlet =
      isService &&
      customerCode !== null &&
      internalServiceCodes.has(customerCode.toLowerCase());

    const parsedSubtotal = getNumber('subtotal');
    const shippingCost = getNumber('shippingCost');
    const discountAmount = getNumber('discountAmount');
    const taxAmount = getNumber('taxAmount');
    const roundingAmount = getNumber('roundingAmount');
    const parsedTotal = getNumber('total');
    const parsedTotalHpp = getNumber('totalHpp');
    const parsedTotalLaba = getNumber('totalLaba');
    const totalRetur = getNumber('totalRetur');

    const payments = buildPayments({
      pay1Raw: getText('payMethod1'),
      pay2Raw: getText('payMethod2'),
      kas1: getText('kasBank1'),
      kas2: getText('kasBank2'),
      nom1: getNumber('nom1'),
      nom2: getNumber('nom2'),
      change: getNumber('change'),
      refunded: isVoid,
    });

    const parsedItems = group.rows.map(parseItemRow);
    const items = isVoid
      ? parsedItems.map((item) => ({
          ...item,
          quantity: 0,
          unitPrice: 0,
          subtotal: 0,
          hppDetail: 0,
          unitCost: 0,
        }))
      : parsedItems;

    const invoice: ErzapParsedInvoice = {
      transactionNumber,
      rowNumbers: [...group.rowNumbers],
      outletName,
      warehouseName,
      invoiceDate,
      createdAt,
      updatedAt,
      voidedAt: isVoid ? new Date(updatedAt.getTime()) : null,
      termin,
      tipePenjualan,
      isTransferOutlet,
      statusRaw,
      status,
      paymentStatus: isVoid ? 'refunded' : 'paid',
      customerCode,
      customerName,
      customerPhone,
      customerTierRaw,
      customerAddress,
      salesName,
      operatorName,
      expeditionName,
      trackingNumber,
      keterangan,
      headerNotes,
      subtotal: isVoid ? 0 : parsedSubtotal,
      shippingCost,
      discountAmount,
      taxAmount,
      roundingAmount,
      total: isVoid ? 0 : parsedTotal,
      totalHpp: isVoid ? 0 : parsedTotalHpp,
      totalLaba: isVoid ? 0 : parsedTotalLaba,
      totalRetur,
      payments,
      items,
    };

    invoices.push(invoice);

    stats.totalInvoices += 1;
    stats.totalItemRows += invoice.items.length;
    stats.byStatus[invoice.status] += 1;
    stats.byOutlet[invoice.outletName] =
      (stats.byOutlet[invoice.outletName] ?? 0) + 1;
    if (invoice.isTransferOutlet) stats.transferOutletCount += 1;
    if (isService && !invoice.isTransferOutlet) {
      stats.externalServiceCount += 1;
    }
    if (invoice.customerCode === null) stats.walkInCount += 1;
    if (invoice.payments.length > 1) stats.splitPaymentCount += 1;
    stats.sumTotalFaktur += invoice.total;
    stats.sumTotalHpp += invoice.totalHpp;
    stats.sumTotalLaba += invoice.totalLaba;
    stats.sumTotalRetur += invoice.totalRetur;

    if (isVoid) {
      stats.sumVoidRetainedPayments += invoice.payments.reduce(
        (sum, payment) => sum + payment.amount,
        0,
      );
      continue;
    }

    const itemSubtotalSum = invoice.items.reduce(
      (sum, item) => sum + item.subtotal,
      0,
    );
    if (
      Math.abs(itemSubtotalSum - invoice.subtotal) >
      RECONCILIATION_TOLERANCE + 1e-9
    ) {
      stats.reconciliationMismatches.push({
        transactionNumber,
        reason: `Item subtotal sum (${roundMoney(itemSubtotalSum)}) != subtotal (${roundMoney(invoice.subtotal)})`,
      });
    }

    const formulaTotal =
      invoice.subtotal +
      invoice.shippingCost -
      invoice.discountAmount +
      invoice.taxAmount +
      invoice.roundingAmount;
    if (
      Math.abs(formulaTotal - invoice.total) >
      RECONCILIATION_TOLERANCE + 1e-9
    ) {
      stats.reconciliationMismatches.push({
        transactionNumber,
        reason: `Invoice formula (${roundMoney(formulaTotal)}) != total (${roundMoney(invoice.total)})`,
      });
    }

    const itemHppSum = invoice.items.reduce(
      (sum, item) => sum + item.hppDetail,
      0,
    );
    if (
      Math.abs(itemHppSum - invoice.totalHpp) >
      RECONCILIATION_TOLERANCE + 1e-9
    ) {
      stats.reconciliationMismatches.push({
        transactionNumber,
        reason: `Item HPP sum (${roundMoney(itemHppSum)}) != total HPP (${roundMoney(invoice.totalHpp)})`,
      });
    }

    const paymentSum = invoice.payments.reduce(
      (sum, payment) => sum + payment.amount,
      0,
    );
    if (
      Math.abs(paymentSum - invoice.total) >
      RECONCILIATION_TOLERANCE + 1e-9
    ) {
      stats.reconciliationMismatches.push({
        transactionNumber,
        reason: `Payment sum (${roundMoney(paymentSum)}) != total (${roundMoney(invoice.total)})`,
      });
    }
  }

  stats.sumTotalFaktur = roundMoney(stats.sumTotalFaktur);
  stats.sumTotalHpp = roundMoney(stats.sumTotalHpp);
  stats.sumTotalLaba = roundMoney(stats.sumTotalLaba);
  stats.sumTotalRetur = roundMoney(stats.sumTotalRetur);
  stats.sumVoidRetainedPayments = roundMoney(stats.sumVoidRetainedPayments);

  return { invoices, warnings, stats };
}
