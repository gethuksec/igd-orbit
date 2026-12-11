/**
 * Product XLSX import template contract — FIXATED (IGDERP-327/328, v3 IGDERP-359).
 *
 * ONE `Data` sheet (single flat header row + example rows inside it) plus
 * live anchor sheets (`_KATEGORI`, `_GRADE`, `_MEREK`, `_WARNA`, `_SATUAN`,
 * `_OUTLET`, `_TIER`, `_GUDANG`) and a `CATATAN` rules sheet. No `Contoh`
 * sheet — its old ErZap 29-col layout confused importers (Data vs Contoh
 * had different structures). Headers are matched case-insensitively against
 * alias lists (lowercase, strip parentheticals, spaces/underscores/stars),
 * so minor client header variations still parse.
 *
 * Locked rules (R8, 30 Nov):
 * - KATEGORI + GRADE never auto-create — must match anchor sheets.
 * - WARNA + MEREK auto-create yes, reported in preview (`willCreate*`).
 * - Tier/outlet/supplier must pre-exist.
 * - Red mandatory: ITEM, SATUAN, KATEGORI, GRADE, HARGA REGULER, HARGA MODAL.
 * v3 (IGDERP-359): `Masa Garansi {TIER}` cols in days, optional, header locked
 * `masa garansi`; parser + preview support; auto-detect warranty on
 * transaction from product + customer tier (30d fallback).
 */
const ExcelJS = require('exceljs');

export interface ProductImportColumnDef {
  key: string;
  label: string;
  aliases: string[];
  required: boolean;
}

/**
 * Live masters driving the dynamic template. All lists are display names
 * in template order. Empty lists fall back to built-in defaults so the
 * template is never unusable on a fresh DB.
 */
export interface ProductImportMasters {
  tiers?: string[];
  branches?: string[];
  warehouses?: string[];
  categories?: string[];
  grades?: string[];
  brands?: string[];
  colors?: string[];
  units?: string[];
}

const DEFAULT_MASTERS: Required<ProductImportMasters> = {
  // No REGULAR tier — regular customers pay sellingPrice with no tier row.
  // Existing DBs that still carry an active REGULAR row keep working: the
  // template/ preview are live-tier-driven, so Harga REGULAR still appears
  // and validates there (back-compat), it just ships on no fresh template.
  tiers: ['SILVER', 'GOLD', 'PLATINUM'],
  branches: ['IGD Jember Pusat', 'IGD Jember Kalisat', 'IGD Jember iSaid'],
  warehouses: ['Gudang Pusat', 'Gudang Cabang Jember'],
  categories: ['Elektronik', 'Handphone', 'Laptop', 'Sparepart', 'Accessories'],
  grades: ['99', 'A', 'B', 'C'],
  brands: [],
  colors: [],
  units: ['pcs', 'service'],
};

const withDefaults = (m?: ProductImportMasters): Required<ProductImportMasters> => ({
  tiers: m?.tiers?.length ? m.tiers : DEFAULT_MASTERS.tiers,
  branches: m?.branches?.length ? m.branches : DEFAULT_MASTERS.branches,
  warehouses: m?.warehouses?.length ? m.warehouses : DEFAULT_MASTERS.warehouses,
  categories: m?.categories?.length ? m.categories : DEFAULT_MASTERS.categories,
  grades: m?.grades?.length ? m.grades : DEFAULT_MASTERS.grades,
  brands: m?.brands ?? [],
  colors: m?.colors ?? [],
  units: m?.units?.length ? m.units : DEFAULT_MASTERS.units,
});

/** Resolve masters with built-in fallbacks (same rule the builder uses). */
export function resolveProductImportMasters(m?: ProductImportMasters): Required<ProductImportMasters> {
  return withDefaults(m);
}

/** Fixated template version — bump when the layout contract changes. */
export const PRODUCT_IMPORT_TEMPLATE_VERSION = 3;

/** Base columns: Barcode, Item*, Nama Tercetak, Satuan*, Kategori*, Grade*,
 * Merek, Ukuran, Warna, Harga Reguler*, Jasa(Y/N), SN(1)/Bahan(2),
 * Harga Modal*, Supplier. HARGA MEMBER T1 and HARGA PACK are dropped. */
const BASE_LABELS = [
  'Barcode',
  'Item',
  'Nama Tercetak',
  'Satuan',
  'Kategori',
  'Grade',
  'Merek',
  'Ukuran',
  'Warna',
  'Harga Reguler',
  'Jasa(Y/N)',
  'SN(1)/Bahan(2)',
  'Harga Modal',
  'Supplier',
];

/**
 * Build the dynamic Data header row from live masters (IGDERP-359 v3):
 * base 14 + `Harga {TIER}` per tier + `Harga {Branch}` per branch
 * + `Masa Garansi {TIER}` per tier (days, optional) + `Stok {Warehouse}` per warehouse.
 */
export function buildProductImportHeaders(masters?: ProductImportMasters): string[] {
  const m = withDefaults(masters);
  return [
    ...BASE_LABELS,
    ...m.tiers.map((t) => `Harga ${t}`),
    ...m.branches.map((b) => `Harga ${b}`),
    ...m.tiers.map((t) => `Masa Garansi ${t}`),
    ...m.warehouses.map((w) => `Stok ${w}`),
  ];
}

/**
 * Legacy static headers (old 29-col ErZap layout). Kept for parser
 * back-compat only — the builder no longer emits them.
 */
export const PRODUCT_IMPORT_HEADERS: string[] = [
  'Barcode',
  'Item',
  'Nama Tercetak',
  'Satuan',
  'Kategori',
  'Grade',
  'Merek',
  'Ukuran',
  'Warna',
  'Harga Reguler',
  'Harga Member T1',
  'Jasa(Y/N)',
  'SN(1)/Bahan(2)',
  'Harga Modal',
  'Supplier',
  'Platinum',
  'Gold',
  'Silver',
  'User',
  'Stok IGD Kalisat - Spare Part',
  'Stok IGD Kalisat - Service',
  'Stok IGD Jember - Spare Part',
  'Stok IGD Jember - Service',
  'Stok iSaid Jember - Spare Part',
  'Stok iSaid Jember - Service',
  'Stok Warehouse - IGD MWH - Bad Stock',
  'Stok Warehouse - IGD MWH - Buffer',
  'Stok Marketplace - Good Stock',
  'Stok Marketplace - Bad Stock',
];

/** Fixed per-warehouse opening-stock columns (subset of the 29 headers). */
export const PRODUCT_STOCK_LABELS: string[] = PRODUCT_IMPORT_HEADERS.slice(19);

export const PRODUCT_IMPORT_COLUMNS: ProductImportColumnDef[] = [
  { key: 'barcode', label: 'Barcode', aliases: ['barcode', 'barkod', 'ean', 'upc'], required: false },
  { key: 'name', label: 'Item', aliases: ['item', 'namaproduk', 'nama_produk', 'name', 'product', 'productname', 'namabarang', 'namaitem'], required: true },
  { key: 'printedName', label: 'Nama Tercetak', aliases: ['namatercetak', 'printedname', 'namacetak'], required: false },
  { key: 'unit', label: 'Satuan', aliases: ['satuan', 'unit'], required: true },
  { key: 'category', label: 'Kategori', aliases: ['kategori', 'category'], required: true },
  { key: 'grade', label: 'Grade', aliases: ['grade'], required: true },
  { key: 'brand', label: 'Merek', aliases: ['merek', 'brand', 'merk'], required: false },
  { key: 'size', label: 'Ukuran', aliases: ['ukuran', 'size'], required: false },
  { key: 'color', label: 'Warna', aliases: ['warna', 'color', 'colour'], required: false },
  { key: 'sellingPrice', label: 'Harga Reguler', aliases: ['hargareguler', 'hargajual', 'sellingprice'], required: true },
  { key: 'memberT1', label: 'Harga Member T1', aliases: ['hargamembert1', 'membert1'], required: false },
  { key: 'isService', label: 'Jasa(Y/N)', aliases: ['jasa', 'jasayn', 'isservice'], required: false },
  { key: 'trackSerial', label: 'SN(1)/Bahan(2)', aliases: ['sn', 'sn/bahan', 'snbahan', 'trackserial'], required: false },
  { key: 'costPrice', label: 'Harga Modal', aliases: ['hargamodal', 'costprice', 'hargabeli'], required: true },
  { key: 'supplier', label: 'Supplier', aliases: ['supplier', 'pemasok'], required: false },
  { key: 'platinum', label: 'Platinum', aliases: ['platinum', 'hargaplatinum'], required: false },
  { key: 'gold', label: 'Gold', aliases: ['gold', 'hargagold'], required: false },
  { key: 'silver', label: 'Silver', aliases: ['silver', 'hargasilver'], required: false },
  { key: 'user', label: 'User', aliases: ['user', 'hargauser'], required: false },
  { key: 'regular', label: 'Regular', aliases: ['regular', 'hargaregular'], required: false },
];

const norm = (v: any) =>
  String(v ?? '')
    .toLowerCase()
    .replace(/\(.*?\)/g, '') // strip parentheticals: "Jasa(Y/N)" -> "Jasa"
    .replace(/[_\s*]+/g, ''); // strip separators + required stars

const normLabel = (label: string) => norm(label);

export interface RawProductImportRow {
  rowNumber: number;
  barcode?: string;
  name?: string;
  printedName?: string;
  unit?: string;
  category?: string;
  grade?: string;
  brand?: string;
  size?: string;
  color?: string;
  sellingPriceRaw: any;
  memberT1Raw: any;
  isServiceRaw: any;
  trackSerialRaw: any;
  costPriceRaw: any;
  supplier?: string;
  platinumRaw: any;
  goldRaw: any;
  silverRaw: any;
  userRaw: any;
  regularRaw: any;
  /** Tier price cells keyed by tier code (lowercase), from `Harga {TIER}` cols. */
  tierPricesRaw: Record<string, any>;
  /** Warranty-day cells keyed by tier code (lowercase), from `Masa Garansi {TIER}` cols (IGDERP-359 v3). */
  warrantyDaysRaw: Record<string, any>;
  /** Branch price cells keyed by branch name (lowercase). */
  branchPricesRaw: Record<string, any>;
  /** Raw cell per stock column, keyed by the exact template label. */
  stocksRaw: Record<string, any>;
}

/** Parse an uploaded workbook buffer into raw rows (no DB, no writes). */
export async function parseProductImportBuffer(buffer: Buffer): Promise<RawProductImportRow[]> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer as any);
  const ws =
    wb.worksheets.find((w: any) => norm(w.name) === 'data') ?? wb.worksheets[0];
  if (!ws) throw new Error('File Excel kosong (tidak ada sheet)');

  const stockNorm = new Map(PRODUCT_STOCK_LABELS.map((l) => [normLabel(l), l]));
  const colToKey = new Map<number, string>();
  const colToStock = new Map<number, string>();
  const colToTier = new Map<number, string>();
  const colToWarranty = new Map<number, string>();
  const colToBranchPrice = new Map<number, string>();
  const unknownHeaders: string[] = [];
  const seenLabels = new Set<string>();
  const headerRow = ws.getRow(1);
  headerRow.eachCell((cell: any, col: number) => {
    const rawLabel = cell.value === null || cell.value === undefined ? '' : String(cell.value);
    const h = norm(cell.value);
    if (!h) return;
    const def = PRODUCT_IMPORT_COLUMNS.find((c) => c.aliases.includes(h));
    if (def && ![...colToKey.values()].includes(def.key)) {
      colToKey.set(col, def.key);
      seenLabels.add(h);
      return;
    }
    // Dynamic `Harga {TIER}` columns (e.g. "Harga Platinum", "Harga REGULAR").
    // A known tier name always resolves as tier — a repeat is a duplicate,
    // never silently a branch price column.
    if (h.startsWith('harga')) {
      const tier = h.slice('harga'.length);
      const tierDef = PRODUCT_IMPORT_COLUMNS.find(
        (c) => ['platinum', 'gold', 'silver', 'user', 'regular'].includes(c.key) && c.aliases.includes(tier),
      );
      if (tierDef) {
        if (![...colToTier.values()].includes(tierDef.key) && ![...colToKey.values()].includes(tierDef.key)) {
          colToTier.set(col, tierDef.key);
          seenLabels.add(h);
        } else {
          unknownHeaders.push(`Duplikat: ${rawLabel}`);
        }
        return;
      }
      // Otherwise treat as a branch price column (keyed by raw header).
      if (![...colToBranchPrice.values()].includes(String(cell.value))) {
        colToBranchPrice.set(col, String(cell.value));
        seenLabels.add(h);
        return;
      }
    }
    // v3 `Masa Garansi {TIER}` columns (IGDERP-359) — days, optional.
    // Locked header `masa garansi`; bare `garansi` accepted as alias.
    {
      const g = h.startsWith('masa') ? h.slice('masa'.length) : h;
      if (g.startsWith('garansi')) {
        const tier = g.slice('garansi'.length);
        const tierDef = PRODUCT_IMPORT_COLUMNS.find(
          (c) => ['platinum', 'gold', 'silver', 'user', 'regular'].includes(c.key) && c.aliases.includes(tier),
        );
        if (tierDef) {
          if (![...colToWarranty.values()].includes(tierDef.key)) {
            colToWarranty.set(col, tierDef.key);
            seenLabels.add(h);
          } else {
            unknownHeaders.push(`Duplikat: ${rawLabel}`);
          }
          return;
        }
        unknownHeaders.push(rawLabel);
        return;
      }
    }
    const stockLabel = stockNorm.get(h);
    if (stockLabel && ![...colToStock.values()].includes(stockLabel)) {
      colToStock.set(col, stockLabel);
      seenLabels.add(h);
      return;
    }
    // Dynamic `Stok {Warehouse}` columns — accept any Stok-prefixed header
    // so live warehouse names parse without a static allowlist.
    if (h.startsWith('stok') && ![...colToStock.values()].includes(String(cell.value))) {
      colToStock.set(col, String(cell.value));
      seenLabels.add(h);
      return;
    }
    // Full hard stop: every non-empty header must be recognized. Collect
    // the display label (or a duplicate note) and fail below.
    if (seenLabels.has(h)) unknownHeaders.push(`Duplikat: ${rawLabel}`);
    else unknownHeaders.push(rawLabel);
  });
  if (unknownHeaders.length > 0) {
    throw new Error(`Header tidak dikenal: ${unknownHeaders.join(', ')} — unduh template terbaru dari menu Import`);
  }

  if (![...colToKey.values()].includes('name')) {
    throw new Error('Kolom Item tidak ditemukan di file');
  }

  const rows: RawProductImportRow[] = [];
  ws.eachRow((row: any, rowNumber: number) => {
    if (rowNumber === 1) return;
    const get = (key: string) => {
      for (const [col, k] of colToKey) {
        if (k === key) {
          const v = row.getCell(col).value;
          return v === null || v === undefined ? '' : String(v).trim();
        }
      }
      return '';
    };
    const name = get('name');
    const barcode = get('barcode');
    // The generated template's example rows (and the XLSX exporter) write '-'
    // for an empty optional cell, so '-'-in-Optional columns must mean "none",
    // not "a size/brand literally named -". Without this the template taught
    // users to produce files the importer rejected with
    // "Ukuran '-' tidak ditemukan" on every row.
    const PLACEHOLDERS = new Set(['-', '--', '–', '—', 'n/a', 'na', 'null', 'tidak ada']);
    const opt = (key: string): string => {
      const v = get(key);
      return PLACEHOLDERS.has(v.trim().toLowerCase()) ? '' : v;
    };
    if (!name && !barcode) {
      // skip fully blank rows (all mapped cells empty)
      let any = false;
      row.eachCell((c: any) => {
        if (c.value !== null && c.value !== undefined && String(c.value).trim() !== '') any = true;
      });
      if (!any) return;
    }
    const stocksRaw: Record<string, any> = {};
    for (const [col, label] of colToStock) {
      const v = row.getCell(col).value;
      stocksRaw[label] = v === null || v === undefined ? '' : (typeof v === 'string' ? v.trim() : v);
    }
    const tierPricesRaw: Record<string, any> = {};
    for (const [col, tier] of colToTier) {
      const v = row.getCell(col).value;
      tierPricesRaw[tier] = v === null || v === undefined ? '' : (typeof v === 'string' ? v.trim() : v);
    }
    const warrantyDaysRaw: Record<string, any> = {};
    for (const [col, tier] of colToWarranty) {
      const v = row.getCell(col).value;
      warrantyDaysRaw[tier] = v === null || v === undefined ? '' : (typeof v === 'string' ? v.trim() : v);
    }
    const branchPricesRaw: Record<string, any> = {};
    for (const [col, label] of colToBranchPrice) {
      const v = row.getCell(col).value;
      branchPricesRaw[String(label)] =
        v === null || v === undefined ? '' : (typeof v === 'string' ? v.trim() : v);
    }
    // Legacy tier raws stay populated (platinum/gold/silver/user/regular)
    // either from their own column or from the matching dynamic Harga cell.
    const tierRaw = (k: string) => {
      const direct = get(k);
      if (direct !== '') return direct;
      return tierPricesRaw[k] ?? '';
    };
    rows.push({
      rowNumber,
      barcode: opt('barcode') || undefined,
      name: name || undefined,
      printedName: opt('printedName') || undefined,
      unit: get('unit') || undefined,
      category: get('category') || undefined,
      grade: get('grade') || undefined,
      brand: opt('brand') || undefined,
      size: opt('size') || undefined,
      color: opt('color') || undefined,
      sellingPriceRaw: get('sellingPrice'),
      memberT1Raw: get('memberT1'),
      isServiceRaw: get('isService'),
      trackSerialRaw: get('trackSerial'),
      costPriceRaw: get('costPrice'),
      supplier: opt('supplier') || undefined,
      platinumRaw: tierRaw('platinum'),
      goldRaw: tierRaw('gold'),
      silverRaw: tierRaw('silver'),
      userRaw: tierRaw('user'),
      regularRaw: tierRaw('regular'),
      tierPricesRaw,
      warrantyDaysRaw,
      branchPricesRaw,
      stocksRaw,
    });
  });
  if (rows.length === 0) throw new Error('Tidak ada baris data di file');
  if (rows.length > 5000) throw new Error('Maksimal 5000 baris per import');
  return rows;
}

/** Header row + embedded master snapshot of an uploaded workbook. */
export interface ProductImportHeaderInfo {
  headers: string[];
  meta: Record<string, string>;
}

export async function readProductImportHeaderInfo(buffer: Buffer): Promise<ProductImportHeaderInfo> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer as any);
  const ws =
    wb.worksheets.find((w: any) => norm(w.name) === 'data') ?? wb.worksheets[0];
  const headers: string[] = [];
  if (ws) {
    ws.getRow(1).eachCell((cell: any) => {
      const v = cell.value === null || cell.value === undefined ? '' : String(cell.value).trim();
      if (v) headers.push(v);
    });
  }
  const meta: Record<string, string> = {};
  const metaWs = wb.getWorksheet('__META');
  if (metaWs) {
    metaWs.eachRow((row: any) => {
      const k = row.getCell(1).value;
      const v = row.getCell(2).value;
      if (k !== null && k !== undefined && String(k).trim() !== '') {
        meta[String(k).trim()] = v === null || v === undefined ? '' : String(v);
      }
    });
  }
  return { headers, meta };
}

/** Indonesian/US-tolerant number parse: 10 | "10" | "10,5" | "1.000,5". */
export function parseProductImportNumber(v: any): number | null {
  if (v === '' || v === null || v === undefined) return null;
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  const s = String(v).trim();
  if (!s) return null;
  const direct = Number(s);
  if (Number.isFinite(direct)) return direct;
  const idFmt = Number(s.replace(/\./g, '').replace(',', '.'));
  return Number.isFinite(idFmt) ? idFmt : null;
}

const RED_FILL = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFF0000' } };
const YELLOW_FILL = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFFF00' } };
const WHITE_FILL = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFFFFF' } };

function styleHeaderRow(row: any, header: string[]) {
  // Normal columns: white fill, black text. Red = mandatory, yellow = auto-create.
  row.font = { bold: true, color: { argb: 'FF000000' } };
  row.fill = WHITE_FILL;
  row.alignment = { vertical: 'middle', wrapText: true };
  // Mandatory red: ITEM, SATUAN, KATEGORI, GRADE, HARGA REGULER, HARGA MODAL.
  // Auto-create yellow: MEREK, WARNA.
  const red = new Set(['Item', 'Satuan', 'Kategori', 'Grade', 'Harga Reguler', 'Harga Modal']);
  const yellow = new Set(['Merek', 'Warna']);
  row.eachCell((cell: any, col: number) => {
    const label = header[col - 1];
    if (red.has(label)) {
      cell.fill = RED_FILL;
      cell.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    } else if (yellow.has(label)) cell.fill = YELLOW_FILL;
  });
}

function addAnchorSheet(wb: any, title: string, values: string[]) {
  const ws = wb.addWorksheet(title);
  ws.addRow([title.replace(/^_/, '')]);
  ws.getRow(1).font = { bold: true };
  for (const v of values) ws.addRow([v]);
  ws.getColumn(1).width = 30;
  return ws;
}

const CATATAN_LINES = [
  'TEMPLATE PRODUK — aturan fixated (IGDERP-327/328):',
  '1. Isi hanya sheet Data. Sheet lain (_KATEGORI, _GRADE, dst) adalah acuan dari master Orbit — JANGAN diubah.',
  '2. Kolom header MERAH wajib diisi: ITEM, SATUAN, KATEGORI, GRADE, HARGA REGULER, HARGA MODAL.',
  '3. KATEGORI + GRADE tidak auto-create — pilih dari dropdown (sumber _KATEGORI/_GRADE). Nilai baru DITOLAK.',
  '4. MEREK + WARNA auto-create (header kuning) — nilai baru dibuat saat import dan dilaporkan.',
  '5. Harga tier/outlet + stok gudang di-generate dari master Orbit saat unduh — nama harus sama dengan master.',
  '6. Kolom harga & stok default 0 — sel yang dikosongkan dibaca sebagai 0; ubah sesuai kondisi berlaku sebelum import.',
  '7. Masa Garansi {TIER} opsional (hari, cth 30) — transaksi auto-detect garansi dari tier pelanggan, fallback 30 hari bila kosong.',
  '8. Maksimal 5000 baris per import. Baris kosong penuh dilewati.',
];

/** Template workbook: `Data` (headers + 2 example rows) + live anchor sheets + CATATAN. No `Contoh` sheet. */
export async function buildProductImportTemplate(masters?: ProductImportMasters): Promise<Buffer> {
  const m = withDefaults(masters);
  const headers = buildProductImportHeaders(m);
  const wb = new ExcelJS.Workbook();
  const data = wb.addWorksheet('Data');
  data.addRow(headers);
  styleHeaderRow(data.getRow(1), headers);
  // Two example rows inside Data (not a separate sheet).
  const tierCount = m.tiers.length;
  const branchCount = m.branches.length;
  const whCount = m.warehouses.length;
  const ex = (
    barcode: string,
    item: string,
    satuan: string,
    kategori: string,
    grade: string,
    merek: string,
    warna: string,
    reguler: number,
    modal: number,
  ) => [
    barcode,
    item,
    item,
    satuan,
    kategori,
    grade,
    merek,
    '-',
    warna,
    reguler,
    'N',
    '2',
    modal,
    '',
    ...m.tiers.map(() => 0),
    ...m.branches.map(() => 0),
    ...m.tiers.map(() => 30),
    ...m.warehouses.map(() => 0),
  ];
  data.addRow(ex('899000000001', 'Contoh Produk A', m.units[0] ?? 'pcs', m.categories[0] ?? '', m.grades[0] ?? '', m.brands[0] ?? 'Contoh Merek', m.colors[0] ?? 'Hitam', 150000, 100000));
  data.addRow(ex('899000000002', 'Contoh Produk B', m.units[0] ?? 'pcs', m.categories[0] ?? '', m.grades[0] ?? '', m.brands[0] ?? 'Contoh Merek', m.colors[0] ?? 'Putih', 200000, 140000));
  void tierCount;
  void branchCount;
  void whCount;
  data.columns = headers.map(() => ({ width: 22 }));
  data.getRow(1).height = 30;

  // Dropdown validations for anchor columns (E=Kategori, F=Grade).
  const catList = m.categories.map((c) => `"${c}"`).join(',');
  const gradeList = m.grades.map((g) => `"${g}"`).join(',');
  if (m.categories.length) {
    (data as any).dataValidations.add('E3:E1000', {
      type: 'list',
      formulae: [`"${m.categories.join(',')}"`],
      showErrorMessage: true,
      errorTitle: 'Kategori tidak dikenal',
      error: 'Pilih kategori dari daftar anchor (_KATEGORI).',
    });
    void catList;
  }
  if (m.grades.length) {
    (data as any).dataValidations.add('F3:F1000', {
      type: 'list',
      formulae: [`"${m.grades.join(',')}"`],
      showErrorMessage: true,
      errorTitle: 'Grade tidak dikenal',
      error: 'Pilih grade dari daftar anchor (_GRADE).',
    });
    void gradeList;
  }

  addAnchorSheet(wb, '_KATEGORI', m.categories);
  addAnchorSheet(wb, '_GRADE', m.grades);
  addAnchorSheet(wb, '_MEREK', m.brands);
  addAnchorSheet(wb, '_WARNA', m.colors);
  addAnchorSheet(wb, '_SATUAN', m.units);
  addAnchorSheet(wb, '_OUTLET', m.branches);
  addAnchorSheet(wb, '_TIER', m.tiers);
  addAnchorSheet(wb, '_GUDANG', m.warehouses);
  const catatan = wb.addWorksheet('CATATAN');
  for (const line of CATATAN_LINES) catatan.addRow([line]);
  catatan.getColumn(1).width = 120;
  // Embedded master snapshot — lets preview tell a stale download
  // (new tier/outlet/warehouse added after download) from a current one.
  const meta = wb.addWorksheet('__META');
  meta.addRow(['version', PRODUCT_IMPORT_TEMPLATE_VERSION]);
  meta.addRow(['generatedAt', new Date().toISOString()]);
  meta.addRow(['tiers', JSON.stringify(m.tiers)]);
  meta.addRow(['branches', JSON.stringify(m.branches)]);
  meta.addRow(['warehouses', JSON.stringify(m.warehouses)]);
  (meta as any).state = 'veryHidden';
  return (await wb.xlsx.writeBuffer()) as Buffer;
}

/**
 * Export workbook: `Data` sheet with headers byte-identical to the template
 * plus one row per product, columns in exact template order.
 * Accepts rows either as position arrays (already in template order) or as
 * records keyed by exact header label.
 */
export async function buildProductExportWorkbook(
  rows: Array<Record<string, any> | any[]>,
  masters?: ProductImportMasters,
): Promise<Buffer> {
  const headers = buildProductImportHeaders(masters);
  const wb = new ExcelJS.Workbook();
  const data = wb.addWorksheet('Data');
  data.addRow(headers);
  styleHeaderRow(data.getRow(1), headers);
  for (const r of rows) {
    data.addRow(Array.isArray(r) ? r : headers.map((h) => r[h] ?? ''));
  }
  data.columns = headers.map(() => ({ width: 22 }));
  return (await wb.xlsx.writeBuffer()) as Buffer;
}
