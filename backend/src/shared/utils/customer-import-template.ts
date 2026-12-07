/**
 * Customer XLSX import — template + parser.
 *
 * Template (EXACT, 22 cols, byte-identical headers):
 * ["KODE","SAPAAN","NAMA","KONTAK (WHATSAPP)","ALAMAT","KELURAHAN","KECAMATAN",
 *  "KABUPATEN/KOTA","PROVINSI","PROFESI","AGAMA","LEVEL","JENIS PELANGGAN",
 *  "JENIS IDENTITAS","NOMOR IDENTITAS","NAMA IDENTITAS","NOMOR NPWP","NAMA NPWP",
 *  "TANGGAL LAHIR(DD/MM/YYYY)","JENIS KELAMIN(L/P)","PLAFON NILAI","KETERANGAN"]
 * Sapaan fixed 5 (IGDERP-360): mas, mbak, bapak, ibu, toko — faktur renders
 * "Sapaan, Nama" with koma separator.
 * plus a 'Contoh' sheet with sample rows and Master reference sheets
 * (Kecamatan / Level / Tipe / Identitas) backing in-sheet dropdowns.
 *
 * Column-mapping layer: headers are matched case-insensitively against
 * alias lists (parentheticals and separators stripped), so the legacy
 * 8-col template still parses — absent columns resolve to ''.
 */
const ExcelJS = require('exceljs');

export interface CustomerImportColumnDef {
  key:
    | 'customerCode'
    | 'greeting'
    | 'name'
    | 'phone'
    | 'address'
    | 'kelurahan'
    | 'subdistrict'
    | 'city'
    | 'province'
    | 'occupation'
    | 'religion'
    | 'level'
    | 'customerType'
    | 'idType'
    | 'idNumber'
    | 'idName'
    | 'taxId'
    | 'taxName'
    | 'dateOfBirth'
    | 'gender'
    | 'creditLimit'
    | 'notes';
  label: string;
  aliases: string[];
  required: boolean;
}

export const IMPORT_COLUMNS: CustomerImportColumnDef[] = [
  {
    key: 'customerCode',
    label: 'KODE',
    aliases: ['kode', 'code', 'customercode', 'kodecustomer', 'kodepelanggan'],
    required: false,
  },
  {
    key: 'greeting',
    label: 'SAPAAN',
    aliases: ['sapaan', 'greeting', 'panggilan', 'salam'],
    required: false,
  },
  {
    key: 'name',
    label: 'NAMA',
    aliases: ['nama', 'name', 'namapelanggan', 'namacustomer', 'customername'],
    required: true,
  },
  {
    key: 'phone',
    label: 'KONTAK (WHATSAPP)',
    aliases: [
      'kontak',
      'kontakwhatsapp',
      'phone',
      'telepon',
      'telp',
      'nohp',
      'handphone',
      'nomortelepon',
      'nomorhp',
      'nomorkontak',
    ],
    required: true,
  },
  {
    key: 'address',
    label: 'ALAMAT',
    aliases: ['alamat', 'address'],
    required: false,
  },
  {
    key: 'kelurahan',
    label: 'KELURAHAN',
    aliases: ['kelurahan', 'village', 'desa'],
    required: false,
  },
  {
    key: 'subdistrict',
    label: 'KECAMATAN',
    aliases: ['kecamatan', 'subdistrict'],
    required: false,
  },
  {
    key: 'city',
    label: 'KABUPATEN/KOTA',
    aliases: ['kabupatenkota', 'kabupaten', 'kota', 'city'],
    required: false,
  },
  {
    key: 'province',
    label: 'PROVINSI',
    aliases: ['provinsi', 'province'],
    required: false,
  },
  {
    key: 'occupation',
    label: 'PROFESI',
    aliases: ['profesi', 'occupation', 'pekerjaan'],
    required: false,
  },
  {
    key: 'religion',
    label: 'AGAMA',
    aliases: ['agama', 'religion'],
    required: false,
  },
  {
    key: 'level',
    label: 'LEVEL',
    aliases: ['level', 'tier', 'tiercode', 'kategoripelanggan', 'kategori'],
    required: false,
  },
  {
    key: 'customerType',
    label: 'JENIS PELANGGAN',
    aliases: [
      'jenispelanggan',
      'typecustomer',
      'customertype',
      'tipecustomer',
      'tipepelanggan',
      'type',
    ],
    required: false,
  },
  {
    key: 'idType',
    label: 'JENIS IDENTITAS',
    aliases: ['jenisidentitas', 'idtype', 'tipeidentitas'],
    required: false,
  },
  {
    key: 'idNumber',
    label: 'NOMOR IDENTITAS',
    aliases: ['nomoridentitas', 'idnumber', 'nomorid'],
    required: false,
  },
  {
    key: 'idName',
    label: 'NAMA IDENTITAS',
    aliases: ['namaidentitas', 'idname', 'namaid'],
    required: false,
  },
  {
    key: 'taxId',
    label: 'NOMOR NPWP',
    aliases: ['nomornpwp', 'npwp', 'taxid', 'nonpwpktp'],
    required: false,
  },
  {
    key: 'taxName',
    label: 'NAMA NPWP',
    aliases: ['namanpwp', 'taxname', 'namapajak'],
    required: false,
  },
  {
    key: 'dateOfBirth',
    label: 'TANGGAL LAHIR(DD/MM/YYYY)',
    aliases: ['tanggallahir', 'dateofbirth', 'dob', 'tanggallahirddmmyyyy'],
    required: false,
  },
  {
    key: 'gender',
    label: 'JENIS KELAMIN(L/P)',
    aliases: ['jeniskelamin', 'gender', 'jk', 'jeniskelaminlp'],
    required: false,
  },
  {
    key: 'creditLimit',
    label: 'PLAFON NILAI',
    aliases: ['plafonnilai', 'plafon', 'creditlimit'],
    required: false,
  },
  {
    key: 'notes',
    label: 'KETERANGAN',
    aliases: ['keterangan', 'notes', 'note', 'catatan', 'description'],
    required: false,
  },
];

const norm = (v: any) =>
  String(v ?? '')
    .toLowerCase()
    .replace(/\(.*?\)/g, '') // strip parentheticals: "TANGGAL LAHIR(DD/MM/YYYY)" -> "TANGGAL LAHIR"
    .replace(/[_\s*/.-]+/g, ''); // strip separators + required stars: "Nama *" -> "nama"

export interface RawCustomerImportRow {
  rowNumber: number;
  customerCode?: string;
  greetingRaw?: string;
  name?: string;
  phone?: string;
  address?: string;
  kelurahan?: string;
  subdistrictRaw?: string;
  cityRaw?: string;
  provinceRaw?: string;
  occupation?: string;
  religion?: string;
  levelRaw?: string;
  customerTypeRaw?: string;
  idTypeRaw?: string;
  idNumber?: string;
  idName?: string;
  taxId?: string;
  taxName?: string;
  dateOfBirthRaw?: string;
  genderRaw?: string;
  creditLimitRaw?: string;
  notes?: string;
}

/** ExcelJS cell -> trimmed string. Date cells become dd/mm/yyyy. */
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

/** Parse an uploaded workbook buffer into raw rows (no DB, no writes). */
export async function parseCustomerImportBuffer(buffer: Buffer): Promise<RawCustomerImportRow[]> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer as any);
  const ws = wb.worksheets[0];
  if (!ws) throw new Error('File Excel kosong (tidak ada sheet)');

  const headerRow = ws.getRow(1);
  const colToKey = new Map<number, CustomerImportColumnDef['key']>();
  headerRow.eachCell((cell: any, col: number) => {
    const h = norm(cellToString(cell.value));
    if (!h) return;
    const def = IMPORT_COLUMNS.find((c) => c.aliases.includes(h));
    if (def && ![...colToKey.values()].includes(def.key)) colToKey.set(col, def.key);
  });

  const keys = new Set(colToKey.values());
  if (!keys.has('name')) throw new Error('Kolom Nama tidak ditemukan di file');
  if (!keys.has('phone')) throw new Error('Kolom Kontak tidak ditemukan di file');

  const rows: RawCustomerImportRow[] = [];
  ws.eachRow((row: any, rowNumber: number) => {
    if (rowNumber === 1) return;
    const get = (key: CustomerImportColumnDef['key']) => {
      for (const [col, k] of colToKey) {
        if (k === key) return cellToString(row.getCell(col).value);
      }
      return '';
    };
    const customerCode = get('customerCode');
    const greetingRaw = get('greeting');
    const name = get('name');
    const phone = get('phone');
    const address = get('address');
    const kelurahan = get('kelurahan');
    const subdistrictRaw = get('subdistrict');
    const cityRaw = get('city');
    const provinceRaw = get('province');
    const occupation = get('occupation');
    const religion = get('religion');
    const levelRaw = get('level');
    const customerTypeRaw = get('customerType');
    const idTypeRaw = get('idType');
    const idNumber = get('idNumber');
    const idName = get('idName');
    const taxId = get('taxId');
    const taxName = get('taxName');
    const dateOfBirthRaw = get('dateOfBirth');
    const genderRaw = get('gender');
    const creditLimitRaw = get('creditLimit');
    const notes = get('notes');
    if (
      !customerCode &&
      !greetingRaw &&
      !name &&
      !phone &&
      !address &&
      !kelurahan &&
      !subdistrictRaw &&
      !cityRaw &&
      !provinceRaw &&
      !occupation &&
      !religion &&
      !levelRaw &&
      !customerTypeRaw &&
      !idTypeRaw &&
      !idNumber &&
      !idName &&
      !taxId &&
      !taxName &&
      !dateOfBirthRaw &&
      !genderRaw &&
      !creditLimitRaw &&
      !notes
    )
      return; // trailing blank
    rows.push({
      rowNumber,
      customerCode: customerCode || undefined,
      greetingRaw: greetingRaw || undefined,
      name: name || undefined,
      phone: phone || undefined,
      address: address || undefined,
      kelurahan: kelurahan || undefined,
      subdistrictRaw: subdistrictRaw || undefined,
      cityRaw: cityRaw || undefined,
      provinceRaw: provinceRaw || undefined,
      occupation: occupation || undefined,
      religion: religion || undefined,
      levelRaw: levelRaw || undefined,
      customerTypeRaw: customerTypeRaw || undefined,
      idTypeRaw: idTypeRaw || undefined,
      idNumber: idNumber || undefined,
      idName: idName || undefined,
      taxId: taxId || undefined,
      taxName: taxName || undefined,
      dateOfBirthRaw: dateOfBirthRaw || undefined,
      genderRaw: genderRaw || undefined,
      creditLimitRaw: creditLimitRaw || undefined,
      notes: notes || undefined,
    });
  });
  if (rows.length === 0) throw new Error('Tidak ada baris data di file');
  if (rows.length > 5000) throw new Error('Maksimal 5000 baris per import');
  return rows;
}

function styleHeader(row: any) {
  row.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  row.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1F6F43' } };
  row.alignment = { vertical: 'middle' };
}

const SAMPLE_ROWS: string[][] = [
  [
    'CUST-001', 'mas', 'Budi Santoso', '081234567890', 'Jl. Merdeka No. 1', 'Kepatihan',
    'Kaliwates', '', '', 'Wiraswasta', 'Islam', 'SILVER', 'retail',
    'KTP', '3509010101900001', 'BUDI SANTOSO', '', '', '15/01/1990', 'L', '1500000', 'Pelanggan setia',
  ],
  [
    '', 'mbak', 'Siti Aminah', '081234567891', 'Jl. Sudirman No. 2', '', 'Sumbersari',
    '', '', '', '', 'USER', 'wholesale', '', '', '', '', '', '20/05/1985', 'P', '', '',
  ],
  [
    '', 'toko', 'PT Maju Jaya', '021987654321', 'Jl. Gatot Subroto No. 10', '', 'Patrang',
    '', '', '', '', '', 'corporate', '', '', '', '123456789012345', 'PT MAJU JAYA', '', '', '', 'Hapus baris contoh sebelum upload',
  ],
];

/**
 * Jember kecamatan master — mirrors frontend src/data/kecamatan-jember.json.
 * Loaded from the shared JSON copy when available, else embedded fallback.
 */
export const KECAMATAN_JEMBER: string[] = (() => {
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { loadSharedDataJson } = require('./wilayah') as typeof import('./wilayah');
    const list = loadSharedDataJson<string[]>('kecamatan-jember.json');
    if (Array.isArray(list) && list.length > 0) return list;
  } catch {
    /* fall through to embedded copy */
  }
  return [
    'Ajung', 'Ambulu', 'Arjasa', 'Balung', 'Bangsalsari', 'Gumukmas',
    'Jelbuk', 'Jenggawah', 'Jombang', 'Kalisat', 'Kaliwates', 'Kencong',
    'Ledokombo', 'Mayang', 'Mumbulsari', 'Pakusari', 'Panti', 'Patrang',
    'Puger', 'Rambipuji', 'Semboro', 'Silo', 'Sukorambi', 'Sukowono',
    'Sumberbaru', 'Sumberjambe', 'Sumbersari', 'Tanggul', 'Tempurejo',
    'Umbulsari', 'Wuluhan',
  ];
})();

export const MASTER_LEVELS: Array<{ level: string; tier: string }> = [
  { level: 'USER', tier: 'REGULAR' },
  { level: 'REGULAR', tier: 'REGULAR' },
  { level: 'SILVER', tier: 'SILVER' },
  { level: 'GOLD', tier: 'GOLD' },
  { level: 'PLATINUM', tier: 'PLATINUM' },
];

export const MASTER_TYPES: string[] = ['retail', 'wholesale', 'corporate'];

export const MASTER_ID_TYPES: string[] = ['KTP', 'SIM', 'PASSPORT', 'KITAS', 'KK'];

/** Sapaan fixed 5 (IGDERP-360, locked — kak dropped, koma render). */
export const MASTER_GREETINGS: string[] = ['mas', 'mbak', 'bapak', 'ibu', 'toko'];

/**
 * Normalize sapaan variants to the canonical 5.
 * MBAK/MBK/MBAG -> mbak, MAS -> mas, PAK/BPK -> bapak, BU -> ibu, TOKO -> toko.
 * Returns canonical lowercase, '' when blank, or null when unknown.
 */
export function normalizeGreeting(raw: string): string | null {
  const t = raw.trim().toLowerCase();
  if (!t) return '';
  if (['mas'].includes(t)) return 'mas';
  if (['mbak', 'mbk', 'mbag', 'mba'].includes(t)) return 'mbak';
  if (['bapak', 'pak', 'bpk', 'bp'].includes(t)) return 'bapak';
  if (['ibu', 'bu'].includes(t)) return 'ibu';
  if (['toko'].includes(t)) return 'toko';
  return null;
}

/** Faktur display: "Sapaan, Nama" with koma, else raw name. */
export function formatCustomerDisplay(greeting: string | null | undefined, name: string): string {
  const g = (greeting ?? '').trim();
  return g ? `${g}, ${name}` : name;
}

function colLetter(n: number): string {
  let s = '';
  while (n > 0) {
    const m = (n - 1) % 26;
    s = String.fromCharCode(65 + m) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

/**
 * Template workbook: 'Import Pelanggan' (headers only, dropdown validations)
 * + 'Contoh' (sample rows) + Master reference sheets (dropdown sources of truth).
 */
export async function buildCustomerImportTemplate(): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const headers = IMPORT_COLUMNS.map((c) => c.label);
  const data = wb.addWorksheet('Import Pelanggan');
  data.addRow(headers);
  styleHeader(data.getRow(1));
  data.columns = IMPORT_COLUMNS.map(() => ({ width: 22 }));

  const keyToCol = new Map<string, number>();
  IMPORT_COLUMNS.forEach((c, i) => keyToCol.set(c.key, i + 1));
  const lastRow = 5001;
  const addList = (key: string, formulae: string[]) => {
    const col = keyToCol.get(key);
    if (!col) return;
    const range = `${colLetter(col)}2:${colLetter(col)}${lastRow}`;
    data.dataValidations.add(range, {
      type: 'list',
      allowBlank: true,
      formulae,
      showDropDown: false,
      showErrorMessage: true,
      errorTitle: 'Nilai tidak valid',
      error: 'Pilih nilai dari daftar yang tersedia',
    });
  };

  // Master sheets (also the dropdown sources of truth).
  // Kecamatan scope: 31 Jember + Lain-lain sentinel (IGDERP-361 — import
  // defaults hantam Jember, non-Jember as Lain-lain then edit in Orbit).
  const kecSheet = wb.addWorksheet('Master Kecamatan');
  kecSheet.addRow(['KECAMATAN (Jember + Lain-lain)']);
  styleHeader(kecSheet.getRow(1));
  for (const k of KECAMATAN_JEMBER) kecSheet.addRow([k]);
  kecSheet.addRow(['Lain-lain']);
  kecSheet.columns = [{ width: 24 }];

  const levelSheet = wb.addWorksheet('Master Level');
  levelSheet.addRow(['LEVEL', 'MAP KE TIER']);
  styleHeader(levelSheet.getRow(1));
  for (const m of MASTER_LEVELS) levelSheet.addRow([m.level, m.tier]);
  levelSheet.columns = [{ width: 16 }, { width: 16 }];

  const typeSheet = wb.addWorksheet('Master Tipe');
  typeSheet.addRow(['JENIS PELANGGAN']);
  styleHeader(typeSheet.getRow(1));
  for (const t of MASTER_TYPES) typeSheet.addRow([t]);
  typeSheet.columns = [{ width: 20 }];

  const idSheet = wb.addWorksheet('Master Identitas');
  idSheet.addRow(['JENIS IDENTITAS']);
  styleHeader(idSheet.getRow(1));
  for (const t of MASTER_ID_TYPES) idSheet.addRow([t]);
  idSheet.addRow(['(lainnya: isi bebas)']);
  idSheet.columns = [{ width: 20 }];

  // Dropdown validations (kecamatan via sheet ref — inline lists cap at 255 chars)
  addList('greeting', ['"mas,mbak,bapak,ibu,toko"']);
  addList('subdistrict', [`'Master Kecamatan'!$A$2:$A$${KECAMATAN_JEMBER.length + 1}`]);
  addList('level', ['"USER,REGULAR,SILVER,GOLD,PLATINUM"']);
  addList('customerType', ['"retail,wholesale,corporate"']);
  addList('idType', ['"KTP,SIM,PASSPORT,KITAS,KK"']);
  addList('gender', ['"L,P"']);

  const sample = wb.addWorksheet('Contoh');
  sample.addRow(headers);
  styleHeader(sample.getRow(1));
  for (const r of SAMPLE_ROWS) sample.addRow(r);
  sample.columns = IMPORT_COLUMNS.map(() => ({ width: 22 }));
  return (await wb.xlsx.writeBuffer()) as Buffer;
}

/** Export header order (byte-identical to the template labels). */
export const CUSTOMER_EXPORT_HEADERS: string[] = IMPORT_COLUMNS.map((c) => c.label);

/**
 * Export workbook: 'Import Pelanggan' sheet with template-identical headers
 * plus one row per customer. Accepts rows either as position arrays (already
 * in template order) or as records keyed by exact header label.
 */
export async function buildCustomerExportWorkbook(
  rows: Array<Record<string, any> | any[]>,
): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const headers = IMPORT_COLUMNS.map((c) => c.label);
  const data = wb.addWorksheet('Import Pelanggan');
  data.addRow(headers);
  styleHeader(data.getRow(1));
  for (const r of rows) {
    data.addRow(Array.isArray(r) ? r : headers.map((h) => r[h] ?? ''));
  }
  data.columns = IMPORT_COLUMNS.map(() => ({ width: 22 }));
  return (await wb.xlsx.writeBuffer()) as Buffer;
}
