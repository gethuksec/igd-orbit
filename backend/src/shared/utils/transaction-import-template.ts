/**
 * Transaction XLSX import template + parser — IGDERP transaction import.
 *
 * Two accepted layouts (lenient, not 1:1):
 * - Simplified template (Data sheet, ~15 cols) for manual input.
 * - Reference rekap file (77 cols: Rekap Penjualan) — extra columns ignored.
 * Core required: No Faktur, Tanggal Faktur, Outlet, Gudang, Kode Pelanggan,
 * Barcode, Jumlah, Harga (@Harga / Harga Satuan), Jenis Pembayaran 1.
 * Grouping: one No Faktur = one transaction, N rows = N items.
 * Follow-on rows prefix header numerics with "mrg " — stripped, first-row wins.
 * Skip rules (preview-level, never imported): Status contains Retur,
 * Tipe Penjualan = Service. Deposit allowed with bypass flag at confirm.
 */
const ExcelJS = require('exceljs');

export const TRANSACTION_IMPORT_TEMPLATE_VERSION = 1;

export interface TransactionImportMasters {
  outlets?: string[];
  warehouses?: string[];
}

const DEFAULT_MASTERS: Required<TransactionImportMasters> = {
  outlets: ['IGD Kalisat - Spare Part'],
  warehouses: ['IGD Kalisat - Spare Part'],
};

export const resolveTransactionImportMasters = (
  m?: TransactionImportMasters,
): Required<TransactionImportMasters> => ({
  outlets: m?.outlets?.length ? m.outlets : DEFAULT_MASTERS.outlets,
  warehouses: m?.warehouses?.length ? m.warehouses : DEFAULT_MASTERS.warehouses,
});

const norm = (v: any): string =>
  String(v ?? '')
    .toLowerCase()
    .replace(/\(.*?\)/g, '')
    .replace(/[_\s*%\-/]+/g, '')
    .replace(/@/g, '')
    .trim();

export interface TransactionImportColumnDef {
  key: string;
  label: string;
  aliases: string[];
  required: boolean;
}

// Canonical keys used by the parser.
const COLS: TransactionImportColumnDef[] = [
  { key: 'noFaktur', label: 'No Faktur', aliases: ['nofaktur', 'nomorfaktur', 'transactionnumber', 'nofak'], required: true },
  { key: 'tanggal', label: 'Tanggal Faktur', aliases: ['tanggalfaktur', 'tanggal', 'invoicedate', 'tgl'], required: true },
  { key: 'outlet', label: 'Outlet', aliases: ['outlet', 'branch', 'cabang', 'toko'], required: true },
  { key: 'gudang', label: 'Gudang', aliases: ['gudang', 'warehouse'], required: true },
  { key: 'kodePelanggan', label: 'Kode Pelanggan', aliases: ['kodepelanggan', 'customercode', 'kodecustomer', 'kodecust'], required: true },
  { key: 'namaPelanggan', label: 'Nama Pelanggan', aliases: ['namapelanggan', 'customername', 'namacustomer'], required: false },
  { key: 'barcode', label: 'Barcode', aliases: ['barcode', 'barkod'], required: true },
  { key: 'namaBarang', label: 'Nama Barang', aliases: ['namabarang', 'productname', 'namaproduk', 'item'], required: false },
  { key: 'jumlah', label: 'Jumlah', aliases: ['jumlah', 'qty', 'quantity'], required: true },
  { key: 'harga', label: 'Harga Satuan', aliases: ['hargasatuan', 'harga', 'hargajual', 'hargaperpcs'], required: true },
  { key: 'pay1', label: 'Jenis Pembayaran 1', aliases: ['jenispembayaran1', 'pembayaran1', 'payment1', 'jenispembayaran'], required: true },
  { key: 'kas1', label: 'Kas/Bank Pembayaran 1', aliases: ['kasbankpembayaran1', 'kasbank1', 'kas1', 'bank1', 'kasbank'], required: false },
  { key: 'nom1', label: 'Nominal Pembayaran 1', aliases: ['nominalpembayaran1', 'nominal1', 'bayar1'], required: false },
  { key: 'pay2', label: 'Jenis Pembayaran 2', aliases: ['jenispembayaran2', 'pembayaran2', 'payment2'], required: false },
  { key: 'nom2', label: 'Nominal Pembayaran 2', aliases: ['nominalpembayaran2', 'nominal2', 'bayar2'], required: false },
  { key: 'tipe', label: 'Tipe Penjualan', aliases: ['tipepenjualan', 'tipe', 'type'], required: false },
  { key: 'status', label: 'Status', aliases: ['status'], required: false },
  { key: 'totalFaktur', label: 'Total Faktur', aliases: ['totalfaktur', 'total'], required: false },
  { key: 'totalRetur', label: 'Total Faktur Retur', aliases: ['totalfakturretur', 'totalretur', 'retur'], required: false },
  { key: 'sales', label: 'Sales', aliases: ['sales', 'salesperson'], required: false },
  { key: 'catatan', label: 'Catatan', aliases: ['catatan', 'keterangan', 'notes', 'note'], required: false },
];

export function buildTransactionImportHeaders(): string[] {
  return COLS.map((c) => c.label + (c.required ? '*' : ''));
}

export interface RawTransactionImportRow {
  rowNumber: number;
  values: Record<string, any>;
}

/** Strip "mrg X" merge markers back to X (string or number). */
export function stripMrg(v: any): any {
  if (typeof v === 'string') {
    const t = v.trim();
    if (t.toLowerCase().startsWith('mrg ')) {
      const rest = t.slice(4).trim();
      const n = Number(rest);
      return rest === '' ? null : Number.isFinite(n) ? n : rest;
    }
    return t === '' ? null : t;
  }
  return v === '' ? null : v;
}

export function mapPaymentMethod(v: any): string {
  const t = String(v ?? '').toLowerCase().trim();
  if (!t) return 'cash';
  if (t.includes('deposit')) return 'deposit';
  if (t.includes('qris') || t.includes('e-wallet') || t.includes('ewallet') || t.includes('ovo') || t.includes('dana') || t.includes('gopay')) return 'e-wallet';
  if (t.includes('transfer') || t.includes('bank')) return 'transfer';
  if (t.includes('card') || t.includes('kartu') || t.includes('debit') || t.includes('kredit')) return 'card';
  if (t.includes('credit') || t.includes('kredit') || t.includes('tempo') || t.includes('termin')) return 'credit';
  return 'cash'; // Bayar Tunai + default
}

export function parseImportDate(v: any): string | null {
  if (v === null || v === undefined || v === '') return null;
  if (v instanceof Date && !isNaN(v.getTime())) return v.toISOString().slice(0, 10);
  const s = String(v).trim();
  // 05-Dec-2026
  const m = s.match(/^(\d{1,2})-([A-Za-z]{3})-(\d{4})/);
  if (m) {
    const mon: Record<string, string> = { jan: '01', feb: '02', mar: '03', apr: '04', may: '05', jun: '06', jul: '07', aug: '08', sep: '09', oct: '10', nov: '11', dec: '12' };
    const mm = mon[m[2].toLowerCase()];
    if (mm) return `${m[3]}-${mm}-${m[1].padStart(2, '0')}`;
  }
  // DD/MM/YYYY or YYYY-MM-DD passthrough
  const m2 = s.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})/);
  if (m2) return `${m2[3]}-${m2[2].padStart(2, '0')}-${m2[1].padStart(2, '0')}`;
  const m3 = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m3) return `${m3[1]}-${m3[2]}-${m3[3]}`;
  return null;
}

export async function parseTransactionImportBuffer(buffer: Buffer): Promise<RawTransactionImportRow[]> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer as any);
  const ws =
    wb.worksheets.find((w: any) => norm(w.name) === 'datatransaksi') ??
    wb.worksheets.find((w: any) => norm(w.name) === 'data') ??
    wb.worksheets.find((w: any) => norm(w.name).includes('rekap')) ??
    wb.worksheets[0];
  if (!ws) throw new Error('File Excel kosong (tidak ada sheet)');

  const colToKey = new Map<number, string>();
  const headerRow = ws.getRow(1);
  headerRow.eachCell((cell: any, col: number) => {
    const h = norm(cell.value);
    if (!h) return;
    const def = COLS.find((c) => c.aliases.includes(h));
    // @Harga in reference file normalizes to "harga" via @-strip — map it.
    if (def && ![...colToKey.values()].includes(def.key)) colToKey.set(col, def.key);
    // Unknown headers ignored (reference file has 77 cols, template has 21).
  });

  const missing = COLS.filter((c) => c.required && ![...colToKey.values()].includes(c.key));
  if (missing.length > 0) {
    throw new Error(`Kolom wajib tidak ditemukan: ${missing.map((c) => c.label).join(', ')} — unduh template terbaru dari menu Import`);
  }

  const rows: RawTransactionImportRow[] = [];
  ws.eachRow((row: any, rowNumber: number) => {
    if (rowNumber === 1) return;
    const values: Record<string, any> = {};
    let empty = true;
    for (const [col, key] of colToKey) {
      const raw = row.getCell(col).value;
      // Excel rich-text / hyperlink objects
      const flat = raw !== null && typeof raw === 'object' && !(raw instanceof Date)
        ? (Array.isArray((raw as any).richText) ? (raw as any).richText.map((t: any) => t.text).join('') : (raw as any).text ?? (raw as any).result ?? '')
        : raw;
      const v = stripMrg(typeof flat === 'string' ? flat.trim() : flat);
      values[key] = v;
      if (v !== null && v !== undefined && String(v).trim() !== '') empty = false;
    }
    if (empty) return;
    rows.push({ rowNumber, values });
  });
  if (rows.length === 0) throw new Error('File tidak berisi baris data');
  return rows;
}

export function buildTransactionImportTemplate(masters?: TransactionImportMasters): Promise<Buffer> {
  const live = resolveTransactionImportMasters(masters);
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Data Transaksi');

  const headers = buildTransactionImportHeaders();
  const headerRow = ws.addRow(headers);
  headerRow.eachCell((cell: any) => {
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1F4E79' } };
    cell.font = { color: { argb: 'FFFFFFFF' }, bold: true, size: 10 };
    cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
  });
  ws.views = [{ state: 'frozen', ySplit: 1 }];

  // Example rows: one single-line + one 2-line invoice showing mrg convention is NOT needed in template.
  ws.addRow(['J1226-0001', '05-12-2026', live.outlets[0] ?? '', live.warehouses[0] ?? '', 'CUST001', 'WALI CELL', '8991234567890', 'LCD+TS Contoh', 1, 100000, 'Bayar Tunai', 'Kasir', 100000, '', '', 'Member', 'Ditutup', 100000, 0, 'SISKA', '']);
  ws.addRow(['J1226-0002', '05-12-2026', live.outlets[0] ?? '', live.warehouses[0] ?? '', 'CUST002', 'AGUS CELL', '8991234567891', 'Baterai Contoh', 2, 50000, 'Deposit Pelanggan', '', 100000, '', '', 'Member', 'Ditutup', 100000, 0, 'FARA', 'deposit, kas dikosongkan']);

  const widths = [14, 14, 26, 26, 15, 20, 18, 30, 9, 13, 19, 16, 18, 19, 18, 14, 12, 13, 15, 12, 24];
  widths.forEach((w, i) => { ws.getColumn(i + 1).width = w; });

  // Anchor sheets (master-fed).
  const mkAnchor = (name: string, values: string[]) => {
    const a = wb.addWorksheet(name);
    a.getColumn(1).width = 32;
    const h = a.addRow([name.replace('_', '') + ' (master — jangan diubah manual)']);
    h.font = { bold: true };
    for (const v of values) a.addRow([v]);
    a.state = 'veryHidden';
  };
  mkAnchor('_OUTLET', live.outlets);
  mkAnchor('_GUDANG', live.warehouses);

  // Dropdown validations on template data range.
  try {
    const lastRow = 5000;
    const colIdx = (label: string) => headers.findIndex((h) => String(h).toLowerCase().startsWith(label.toLowerCase())) + 1;
    const letter = (n: number) => { let s = ''; while (n > 0) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); } return s; };
    const oc = colIdx('Outlet');
    const gc = colIdx('Gudang');
    if (oc > 0) ws.dataValidations.add(`${letter(oc)}2:${letter(oc)}${lastRow}`, { type: 'list', formulae: [`_OUTLET!$A$2:$A$${Math.max(2, live.outlets.length + 1)}`], showErrorMessage: true, errorTitle: 'Outlet tidak dikenal', error: 'Pilih Outlet dari master' });
    if (gc > 0) ws.dataValidations.add(`${letter(gc)}2:${letter(gc)}${lastRow}`, { type: 'list', formulae: [`_GUDANG!$A$2:$A$${Math.max(2, live.warehouses.length + 1)}`], showErrorMessage: true, errorTitle: 'Gudang tidak dikenal', error: 'Pilih Gudang dari master' });
  } catch { /* validation is best-effort */ }

  const note = wb.addWorksheet('CATATAN');
  note.getColumn(1).width = 110;
  const lines = [
    'ATURAN IMPORT TRANSAKSI (v1)',
    '',
    '1. Satu No Faktur = satu transaksi. Multi-line: ulang No Faktur di tiap baris barang (parser mengelompokkan otomatis). Awalan "mrg " dari file rekap diabaikan — nilai header diambil dari baris pertama.',
    '2. Outlet + Gudang wajib dari master (dropdown). Kode Pelanggan harus sudah ada (match kode, tidak auto-create). Barcode harus sudah ada (match ketat, tidak auto-create).',
    '3. RETUR TIDAK DIIMPORT: baris Status mengandung Retur dilewati — hanya transaksi sukses yang dibuat. Berlaku juga untuk Tipe Penjualan = Service (pemakaian internal). Keduanya dilaporkan sebagai dilewati, bukan error.',
    '4. Deposit: Jenis Pembayaran "Deposit Pelanggan" diimport sebagai deposit. Saldo tidak dicek saat import (bypass) dan Kas/Bank dikosongkan. Riwayat deposit dicatat dengan keterangan import-bypass.',
    '5. CoA/Jurnal: belum dipetakan (menyusul). Kas/Bank disimpan sebagai teks mentah.',
    '6. Duplikat: No Faktur yang sudah ada dilewati (mode skip) atau diupdate (mode overwrite). Re-import file yang sama tidak menggandakan stok.',
  ];
  for (const l of lines) note.addRow([l]);

  return wb.xlsx.writeBuffer() as Promise<Buffer>;
}
