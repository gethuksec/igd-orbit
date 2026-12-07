/**
 * Customer import template/parse unit specs (pure, no DB).
 * Mirrors stock-import-template.spec.ts.
 */
const ExcelJS = require('exceljs');
const {
  IMPORT_COLUMNS,
  buildCustomerImportTemplate,
  parseCustomerImportBuffer,
  KECAMATAN_JEMBER,
  MASTER_LEVELS,
} = require('./customer-import-template');

const EXPECTED_HEADERS = [
  'KODE',
  'SAPAAN',
  'NAMA',
  'KONTAK (WHATSAPP)',
  'ALAMAT',
  'KELURAHAN',
  'KECAMATAN',
  'KABUPATEN/KOTA',
  'PROVINSI',
  'PROFESI',
  'AGAMA',
  'LEVEL',
  'JENIS PELANGGAN',
  'JENIS IDENTITAS',
  'NOMOR IDENTITAS',
  'NAMA IDENTITAS',
  'NOMOR NPWP',
  'NAMA NPWP',
  'TANGGAL LAHIR(DD/MM/YYYY)',
  'JENIS KELAMIN(L/P)',
  'PLAFON NILAI',
  'KETERANGAN',
];

async function toBuffer(headers: string[], rows: any[][]): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Import Pelanggan');
  ws.addRow(headers);
  for (const r of rows) ws.addRow(r);
  return (await wb.xlsx.writeBuffer()) as Buffer;
}

describe('customer IMPORT_COLUMNS', () => {
  it('matches the 22-col template exactly (header order)', () => {
    expect(IMPORT_COLUMNS.map((c: any) => c.label)).toEqual(EXPECTED_HEADERS);
  });

  it('normalizes sapaan variants to the fixed 5 (IGDERP-360)', () => {
    const { normalizeGreeting, formatCustomerDisplay } = require('./customer-import-template');
    expect(normalizeGreeting('MBK')).toBe('mbak');
    expect(normalizeGreeting('MBAG')).toBe('mbak');
    expect(normalizeGreeting('MBAK')).toBe('mbak');
    expect(normalizeGreeting('Pak')).toBe('bapak');
    expect(normalizeGreeting('Bu')).toBe('ibu');
    expect(normalizeGreeting('Toko')).toBe('toko');
    expect(normalizeGreeting('kak')).toBeNull();
    expect(normalizeGreeting('')).toBe('');
    expect(formatCustomerDisplay('mbak', 'Rina')).toBe('mbak, Rina');
    expect(formatCustomerDisplay('', 'Rina')).toBe('Rina');
  });
});

describe('customer template round-trip', () => {
  it("template has main + 'Contoh' + Master sheets", async () => {
    const buf = await buildCustomerImportTemplate();
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buf as any);
    expect(wb.worksheets.map((w: any) => w.name)).toEqual([
      'Import Pelanggan',
      'Master Kecamatan',
      'Master Level',
      'Master Tipe',
      'Master Identitas',
      'Contoh',
    ]);
    const main = wb.getWorksheet('Import Pelanggan')!;
    expect(main.rowCount).toBe(1); // headers only
    expect((main.getRow(1).values as any[]).slice(1)).toEqual(EXPECTED_HEADERS);
    expect(wb.getWorksheet('Contoh')!.rowCount).toBeGreaterThan(1);
  });

  it('master sheets carry the dropdown sources of truth', async () => {
    const buf = await buildCustomerImportTemplate();
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buf as any);
    const kec = wb.getWorksheet('Master Kecamatan')!;
    expect(kec.rowCount).toBe(KECAMATAN_JEMBER.length + 2); // header + 31 Jember + Lain-lain (IGDERP-361)
    expect((kec.getRow(2).values as any[])[1]).toBe(KECAMATAN_JEMBER[0]);
    const level = wb.getWorksheet('Master Level')!;
    const levels = level.getColumn(1).values.slice(2);
    expect(levels).toEqual(MASTER_LEVELS.map((m: any) => m.level));
  });

  it('template parses back through the import parser', async () => {
    const tpl = await buildCustomerImportTemplate();
    // Contoh sheet is samples; main sheet is headers-only -> build a data copy
    const buf = await toBuffer(EXPECTED_HEADERS, [
      [
        'C-1', 'mas', 'Budi', '081234567890', 'Jl. A', 'Kepatihan', 'Kaliwates',
        '', '', 'Wiraswasta', 'Islam', 'SILVER', 'retail',
        'KTP', '3509010101900001', 'BUDI SANTOSO', '', '', '15/01/1990', 'L', '1500000', 'ok',
      ],
    ]);
    expect(tpl).toBeInstanceOf(Buffer);
    const rows = await parseCustomerImportBuffer(buf);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      customerCode: 'C-1',
      greetingRaw: 'mas',
      name: 'Budi',
      phone: '081234567890',
      kelurahan: 'Kepatihan',
      subdistrictRaw: 'Kaliwates',
      occupation: 'Wiraswasta',
      religion: 'Islam',
      levelRaw: 'SILVER',
      customerTypeRaw: 'retail',
      idTypeRaw: 'KTP',
      idNumber: '3509010101900001',
      idName: 'BUDI SANTOSO',
      dateOfBirthRaw: '15/01/1990',
      genderRaw: 'L',
      creditLimitRaw: '1500000',
    });
  });

  it('legacy 8-col template still parses (absent cols resolve to empty)', async () => {
    const buf = await toBuffer(
      ['Kode', 'Nama', 'Kontak', 'Alamat', 'Tanggal Lahir(dd/mm/yyyy)', 'Jenis Kelamin(L/P)', 'Type Customer', 'Keterangan'],
      [['C-1', 'Budi', '081234567890', 'Jl. A', '15/01/1990', 'L', 'retail', 'x']],
    );
    const rows = await parseCustomerImportBuffer(buf);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ name: 'Budi', phone: '081234567890' });
    expect(rows[0].subdistrictRaw).toBeUndefined();
    expect(rows[0].levelRaw).toBeUndefined();
  });

  it('matches Indonesian/English header aliases', async () => {
    const buf = await toBuffer(
      ['kode', 'nama', 'telepon', 'alamat', 'kelurahan', 'kecamatan', 'kota', 'provinsi', 'profesi', 'agama', 'tier', 'customer type', 'id type', 'id number', 'tax id', 'tanggal lahir', 'jenis kelamin', 'plafon', 'notes'],
      [['C-1', 'Budi', '081234567890', 'Jl. A', 'Kep', 'Kaliwates', 'Jember', 'Jawa Timur', 'Wiraswasta', 'Islam', 'SILVER', 'retail', 'KTP', '123', '456', '15/01/1990', 'L', '1500000', 'x']],
    );
    const rows = await parseCustomerImportBuffer(buf);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      name: 'Budi',
      phone: '081234567890',
      kelurahan: 'Kep',
      subdistrictRaw: 'Kaliwates',
      cityRaw: 'Jember',
      levelRaw: 'SILVER',
    });
  });

  it('tolerates required-star and parenthetical headers', async () => {
    const buf = await toBuffer(['Kode', 'Nama *', 'Kontak (wajib isi)'], [['', 'Budi', '081234567890']]);
    const rows = await parseCustomerImportBuffer(buf);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ name: 'Budi', phone: '081234567890' });
  });

  it('converts Excel date cells to dd/mm/yyyy strings', async () => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Import Pelanggan');
    ws.addRow(EXPECTED_HEADERS);
    ws.addRow(['', '', 'Budi', '081234567890', '', '', '', '', '', '', '', '', 'retail', '', '', '', '', '', new Date(1990, 0, 15), 'L', '', '']);
    const buf = (await wb.xlsx.writeBuffer()) as Buffer;
    const rows = await parseCustomerImportBuffer(buf);
    expect(rows[0].dateOfBirthRaw).toBe('15/01/1990');
  });

  it('throws when Nama or Kontak columns are missing', async () => {
    await expect(
      toBuffer(['Kode', 'Kontak'], [['C-1', '081234567890']]).then((b) => parseCustomerImportBuffer(b)),
    ).rejects.toThrow(/Nama/);
    await expect(
      toBuffer(['Kode', 'Nama'], [['C-1', 'Budi']]).then((b) => parseCustomerImportBuffer(b)),
    ).rejects.toThrow(/Kontak/);
  });

  it('throws on empty data and caps at 5000 rows', async () => {
    await expect(
      toBuffer(['Nama', 'Kontak'], []).then((b) => parseCustomerImportBuffer(b)),
    ).rejects.toThrow(/Tidak ada baris/);
    const many = Array.from({ length: 5001 }, (_, i) => [`Pelanggan ${i}`, '081234567890']);
    await expect(
      toBuffer(['Nama', 'Kontak'], many).then((b) => parseCustomerImportBuffer(b)),
    ).rejects.toThrow(/5000/);
  });

  it('skips fully blank rows', async () => {
    const buf = await toBuffer(
      ['Nama', 'Kontak'],
      [['Budi', '081234567890'], [], ['Siti', '081234567891']],
    );
    const rows = await parseCustomerImportBuffer(buf);
    expect(rows.map((r: any) => r.name)).toEqual(['Budi', 'Siti']);
  });
});
