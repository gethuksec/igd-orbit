/**
 * Color (Warna) XLSX import template + parser + export workbook.
 *
 * Template contract (single `Data` sheet):
 *   Nama Warna* | Kode | Catatan | Status Aktif
 * - Nama Warna is required; names are normalized to uppercase trim.
 * - Kode is optional; confirm auto-generates a unique CLR-* code when blank.
 * - Catatan is optional.
 * - Status Aktif: Aktif / Nonaktif (blank defaults to Aktif).
 * Headers are matched case-insensitively against alias lists (stars and
 * separators stripped), matching the product/customer template style.
 */
const ExcelJS = require('exceljs');

export type ColorImportColumnKey = 'name' | 'code' | 'notes' | 'status';

export interface ColorImportColumnDef {
  key: ColorImportColumnKey;
  label: string;
  aliases: string[];
  required: boolean;
}

export const COLOR_IMPORT_COLUMNS: ColorImportColumnDef[] = [
  {
    key: 'name',
    label: 'Nama Warna*',
    aliases: ['namawarna', 'name', 'warna', 'color', 'colour', 'namabarang'],
    required: true,
  },
  {
    key: 'code',
    label: 'Kode',
    aliases: ['kode', 'code', 'kodewarna', 'colorcode', 'kodecolor'],
    required: false,
  },
  {
    key: 'notes',
    label: 'Catatan',
    aliases: ['catatan', 'notes', 'note', 'keterangan', 'description'],
    required: false,
  },
  {
    key: 'status',
    label: 'Status Aktif',
    aliases: ['statusaktif', 'status', 'aktif', 'isactive', 'statusactive'],
    required: false,
  },
];

export const COLOR_IMPORT_HEADERS: string[] = COLOR_IMPORT_COLUMNS.map((c) => c.label);
export const COLOR_IMPORT_TEMPLATE_VERSION = 1;

const norm = (v: any) =>
  String(v ?? '')
    .toLowerCase()
    .replace(/\(.*?\)/g, '')
    .replace(/[_\s*]+/g, '');

/** ExcelJS cell -> trimmed string (rich text/formula results supported). */
function cellToString(value: any): string {
  if (value === null || value === undefined) return '';
  if (value instanceof Date) {
    const dd = String(value.getDate()).padStart(2, '0');
    const mm = String(value.getMonth() + 1).padStart(2, '0');
    return `${dd}/${mm}/${value.getFullYear()}`;
  }
  if (typeof value === 'object') {
    if (Array.isArray((value as any).richText)) {
      return (value as any).richText.map((r: any) => r.text ?? '').join('').trim();
    }
    if ((value as any).result !== undefined) return cellToString((value as any).result);
    if ((value as any).text !== undefined) return String((value as any).text).trim();
    return '';
  }
  return String(value).trim();
}

export interface RawColorImportRow {
  rowNumber: number;
  name?: string;
  code?: string;
  notes?: string;
  statusRaw?: string;
}

const PLACEHOLDERS = new Set(['-', '--', '–', '—', 'n/a', 'na', 'null', 'tidak ada']);

/** Parse an uploaded workbook buffer into raw rows (no DB, no writes). */
export async function parseColorImportBuffer(buffer: Buffer): Promise<RawColorImportRow[]> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer as any);
  const ws =
    wb.worksheets.find((w: any) => norm(w.name) === 'data') ?? wb.worksheets[0];
  if (!ws) throw new Error('File Excel kosong (tidak ada sheet)');

  const colToKey = new Map<number, ColorImportColumnKey>();
  const seenKeys = new Set<ColorImportColumnKey>();
  const unknownHeaders: string[] = [];
  const headerRow = ws.getRow(1);
  headerRow.eachCell((cell: any, col: number) => {
    const rawLabel = cellToString(cell.value);
    const h = norm(cell.value);
    if (!h) return;
    const def = COLOR_IMPORT_COLUMNS.find((c) => c.aliases.includes(h));
    if (!def) {
      unknownHeaders.push(rawLabel);
      return;
    }
    if (seenKeys.has(def.key)) {
      unknownHeaders.push(`Duplikat: ${rawLabel}`);
      return;
    }
    seenKeys.add(def.key);
    colToKey.set(col, def.key);
  });
  if (unknownHeaders.length > 0) {
    throw new Error(
      `Header tidak dikenal: ${unknownHeaders.join(', ')} — unduh template terbaru dari menu Import`,
    );
  }
  if (!seenKeys.has('name')) {
    throw new Error('Kolom Nama Warna tidak ditemukan di file');
  }

  const rows: RawColorImportRow[] = [];
  ws.eachRow((row: any, rowNumber: number) => {
    if (rowNumber === 1) return;
    const get = (key: ColorImportColumnKey) => {
      for (const [col, k] of colToKey) {
        if (k === key) return cellToString(row.getCell(col).value);
      }
      return '';
    };
    const opt = (key: ColorImportColumnKey) => {
      const v = get(key);
      return PLACEHOLDERS.has(v.toLowerCase()) ? '' : v;
    };
    const name = get('name');
    const code = opt('code');
    const notes = opt('notes');
    const statusRaw = opt('status');
    if (!name && !code && !notes && !statusRaw) return;
    rows.push({
      rowNumber,
      name: name || undefined,
      code: code || undefined,
      notes: notes || undefined,
      statusRaw: statusRaw || undefined,
    });
  });
  if (rows.length === 0) throw new Error('Tidak ada baris data di file');
  if (rows.length > 5000) throw new Error('Maksimal 5000 baris per import');
  return rows;
}

/** Parse Status Aktif cell: true = Aktif, false = Nonaktif, null = invalid. */
export function parseColorImportStatus(raw?: string): boolean | null {
  const t = String(raw ?? '').trim().toLowerCase();
  if (!t) return true;
  if (['aktif', 'active', 'ya', 'y', 'true', '1'].includes(t)) return true;
  if (
    [
      'nonaktif',
      'non aktif',
      'non-aktif',
      'tidak aktif',
      'inactive',
      'tidak',
      'n',
      'false',
      '0',
    ].includes(t)
  ) {
    return false;
  }
  return null;
}

const RED_FILL = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFF0000' } };
const YELLOW_FILL = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFFF00' } };
const WHITE_FILL = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFFFFF' } };

function styleHeaderRow(row: any, headers: string[]) {
  row.font = { bold: true, color: { argb: 'FF000000' } };
  row.fill = WHITE_FILL;
  row.alignment = { vertical: 'middle', wrapText: true };
  const red = new Set(['Nama Warna*']);
  const yellow = new Set(['Kode']);
  row.eachCell((cell: any, col: number) => {
    const label = headers[col - 1];
    if (red.has(label)) {
      cell.fill = RED_FILL;
      cell.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    } else if (yellow.has(label)) {
      cell.fill = YELLOW_FILL;
    }
  });
}

const CATATAN_LINES = [
  'TEMPLATE WARNA — aturan import:',
  '1. Isi hanya sheet Data. Jangan ubah baris header.',
  '2. Nama Warna WAJIB diisi (header merah); nama dinormalisasi huruf besar.',
  '3. Kode opsional — kosongkan agar sistem membuat kode unik CLR-* otomatis.',
  '4. Catatan opsional.',
  '5. Status Aktif: Aktif atau Nonaktif (kosong default Aktif).',
  '6. Maksimal 5000 baris per import. Baris kosong penuh dilewati.',
];

/** Build the color import template workbook. */
export async function buildColorImportTemplate(): Promise<Buffer> {
  const headers = COLOR_IMPORT_HEADERS;
  const wb = new ExcelJS.Workbook();
  const data = wb.addWorksheet('Data');
  data.addRow(headers);
  styleHeaderRow(data.getRow(1), headers);
  data.addRow(['Hitam', '', 'Contoh catatan warna', 'Aktif']);
  data.addRow(['Putih', '', '', 'Nonaktif']);
  data.columns = headers.map(() => ({ width: 24 }));
  data.getRow(1).height = 24;

  (data as any).dataValidations.add('D2:D5001', {
    type: 'list',
    allowBlank: true,
    formulae: ['"Aktif,Nonaktif"'],
    showDropDown: false,
    showErrorMessage: true,
    errorTitle: 'Status tidak valid',
    error: 'Pilih Aktif atau Nonaktif',
  });

  const catatan = wb.addWorksheet('CATATAN');
  for (const line of CATATAN_LINES) catatan.addRow([line]);
  catatan.getColumn(1).width = 100;

  const meta = wb.addWorksheet('__META');
  meta.addRow(['version', COLOR_IMPORT_TEMPLATE_VERSION]);
  meta.addRow(['generatedAt', new Date().toISOString()]);
  (meta as any).state = 'veryHidden';
  return (await wb.xlsx.writeBuffer()) as Buffer;
}

/**
 * Export workbook: `Data` sheet with headers byte-identical to the template
 * plus one row per color in exact template order.
 */
export async function buildColorExportWorkbook(
  rows: Array<Record<string, any> | any[]>,
): Promise<Buffer> {
  const headers = COLOR_IMPORT_HEADERS;
  const wb = new ExcelJS.Workbook();
  const data = wb.addWorksheet('Data');
  data.addRow(headers);
  styleHeaderRow(data.getRow(1), headers);
  for (const r of rows) {
    data.addRow(Array.isArray(r) ? r : headers.map((h) => r[h] ?? ''));
  }
  data.columns = headers.map(() => ({ width: 24 }));
  data.getRow(1).height = 24;
  return (await wb.xlsx.writeBuffer()) as Buffer;
}
