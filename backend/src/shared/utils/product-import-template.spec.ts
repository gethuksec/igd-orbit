/**
 * Product XLSX template/parse unit specs (pure, no DB) — fixated contract.
 */
const ExcelJS = require('exceljs');
const {
  buildProductImportTemplate,
  buildProductImportHeaders,
  readProductImportHeaderInfo,
  parseProductImportBuffer,
  parseProductImportNumber,
  resolveProductImportMasters,
  PRODUCT_IMPORT_COLUMNS,
  PRODUCT_IMPORT_HEADERS,
} = require('./product-import-template');

async function toBuffer(headers: string[], rows: any[][]): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Data');
  ws.addRow(headers);
  for (const r of rows) ws.addRow(r);
  return (await wb.xlsx.writeBuffer()) as Buffer;
}

const MASTERS = {
  tiers: ['USER', 'SILVER', 'GOLD', 'PLATINUM'],
  branches: ['IGD Jember Pusat', 'IGD Jember Kalisat'],
  warehouses: ['Gudang Pusat', 'Gudang Cabang Jember'],
  categories: ['Sparepart', 'Accessories'],
  grades: ['A', 'B'],
  brands: ['Merek X'],
  colors: ['Hitam'],
  units: ['pcs', 'service'],
};

describe('parseProductImportNumber', () => {
  it.each([
    [10, 10],
    ['10', 10],
    ['10,5', 10.5],
    ['1.000,5', 1000.5],
    [' 7 ', 7],
  ])('parses %p as %p', (input, expected) => {
    expect(parseProductImportNumber(input)).toBe(expected);
  });

  it.each([['abc'], [''], [null], [undefined], [NaN]])('rejects %p', (input) => {
    expect(parseProductImportNumber(input)).toBeNull();
  });
});

describe('fixated template contract', () => {
  it('ships USER as the base tier (rank 0 — regulars are tiered)', async () => {
    const masters = resolveProductImportMasters({});
    expect(masters.tiers).toEqual(['USER', 'SILVER', 'GOLD', 'PLATINUM']);
    const headers = buildProductImportHeaders({});
    expect(headers).not.toContain('Harga REGULAR');
    expect(headers).toContain('Harga USER');
    expect(headers).toContain('Harga SILVER');
  });
  it('keeps aliases unique across column defs (first match wins)', () => {
    const seen = new Map<string, string>();
    const dupes: string[] = [];
    for (const def of PRODUCT_IMPORT_COLUMNS as Array<{ key: string; aliases: string[] }>) {
      for (const a of def.aliases) {
        if (seen.has(a)) dupes.push(`${a} (in ${seen.get(a)} + ${def.key})`);
        else seen.set(a, def.key);
      }
    }
    expect(dupes).toEqual([]);
  });
  it('builds dynamic headers: base 14 + tiers + branches + warranty v3 + warehouses', () => {
    const headers = buildProductImportHeaders(MASTERS);
    expect(headers.slice(0, 14)).toEqual([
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
    ]);
    expect(headers).toContain('Harga USER');
    expect(headers).toContain('Harga PLATINUM');
    expect(headers).toContain('Harga IGD Jember Pusat');
    expect(headers).toContain('Masa Garansi USER'); // IGDERP-359 v3
    expect(headers).toContain('Masa Garansi SILVER');
    expect(headers).toContain('Stok Gudang Pusat');
    expect(headers).not.toContain('Harga Member T1');
  });

  it('template has Data + anchors + CATATAN, no Contoh sheet', async () => {
    const buf = await buildProductImportTemplate(MASTERS);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buf as any);
    const names = wb.worksheets.map((w: any) => w.name);
    expect(names).toContain('Data');
    expect(names).toContain('_KATEGORI');
    expect(names).toContain('_GRADE');
    expect(names).toContain('_MEREK');
    expect(names).toContain('_WARNA');
    expect(names).toContain('_SATUAN');
    expect(names).toContain('_OUTLET');
    expect(names).toContain('_TIER');
    expect(names).toContain('_GUDANG');
    expect(names).toContain('CATATAN');
    expect(names).toContain('__META');
    expect(names).not.toContain('Contoh');
    // Data: header + 2 example rows inside the same sheet
    expect(wb.getWorksheet('Data')!.rowCount).toBe(3);
  });

  it('embeds a master snapshot readable via header info', async () => {
    const buf = await buildProductImportTemplate(MASTERS);
    const info = await readProductImportHeaderInfo(buf);
    expect(info.headers).toEqual(buildProductImportHeaders(MASTERS));
    expect(info.meta.version).toBe('3'); // IGDERP-359 v3
    expect(JSON.parse(info.meta.tiers)).toEqual(MASTERS.tiers);
    expect(JSON.parse(info.meta.warehouses)).toEqual(MASTERS.warehouses);
  });

  it('marks mandatory red + auto-create yellow, normal columns white/black', async () => {
    const buf = await buildProductImportTemplate(MASTERS);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buf as any);
    const row = wb.getWorksheet('Data')!.getRow(1);
    const fillOf = (label: string) => {
      let found = '';
      row.eachCell((c: any, col: number) => {
        if ((row.values as any[])[col] === label) found = c.fill?.fgColor?.argb || '';
      });
      return found;
    };
    expect(fillOf('Item')).toBe('FFFF0000');
    expect(fillOf('Satuan')).toBe('FFFF0000');
    expect(fillOf('Kategori')).toBe('FFFF0000');
    expect(fillOf('Grade')).toBe('FFFF0000');
    expect(fillOf('Harga Reguler')).toBe('FFFF0000');
    expect(fillOf('Harga Modal')).toBe('FFFF0000');
    expect(fillOf('Merek')).toBe('FFFFFF00');
    expect(fillOf('Warna')).toBe('FFFFFF00');
    expect(fillOf('Barcode')).toBe('FFFFFFFF');
    const fontOf = (label: string) => {
      let found = '';
      row.eachCell((c: any, col: number) => {
        if ((row.values as any[])[col] === label) found = c.font?.color?.argb || '';
      });
      return found;
    };
    expect(fontOf('Item')).toBe('FFFFFFFF'); // white text on red
    expect(fontOf('Barcode')).toBe('FF000000'); // black text on white
  });

  it('parses dynamic Harga {TIER} + Stok {Warehouse} columns', async () => {
    // Legacy-shaped masters (no USER tier) + legacy Harga REGULAR → USER.
    const headers = buildProductImportHeaders({ ...MASTERS, tiers: ['SILVER', 'GOLD', 'PLATINUM'] });
    const row = Array(headers.length).fill('');
    row[0] = 'B-001';
    row[1] = 'Produk A';
    row[9] = 150000;
    row[13] = 100000;
    row[headers.indexOf('Stok Gudang Pusat')] = 10;
    // Legacy pre-pivot header spells USER.
    headers.push('Harga REGULAR');
    row.push(5);
    const buf = await toBuffer(headers, [row]);
    const rows = await parseProductImportBuffer(buf);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ barcode: 'B-001', name: 'Produk A' });
    expect(rows[0].userRaw).toBe('5');
    expect(rows[0].stocksRaw['Stok Gudang Pusat']).toBe(10);
  });

  it('parses v3 Masa Garansi {TIER} columns (IGDERP-359)', async () => {
    // Legacy-shaped masters (no USER tier) + legacy Masa Garansi REGULAR → USER.
    const headers = buildProductImportHeaders({ ...MASTERS, tiers: ['SILVER', 'GOLD', 'PLATINUM'] });
    const row = Array(headers.length).fill('');
    row[0] = 'B-001';
    row[1] = 'Produk A';
    row[9] = 150000;
    row[13] = 100000;
    // Legacy pre-pivot warranty header spells USER.
    headers.push('Masa Garansi REGULAR');
    row.push(30);
    row[headers.indexOf('Masa Garansi SILVER')] = '60';
    const buf = await toBuffer(headers, [row]);
    const rows = await parseProductImportBuffer(buf);
    expect(rows).toHaveLength(1);
    expect(rows[0].warrantyDaysRaw).toMatchObject({ user: 30, silver: '60' });
  });

  it('rejects unknown Masa Garansi tier suffix', async () => {
    const headers = [...buildProductImportHeaders(MASTERS), 'Masa Garansi VIP'];
    const row = Array(headers.length).fill('');
    row[0] = 'B-001';
    row[1] = 'Produk A';
    await expect(toBuffer(headers, [row]).then((b) => parseProductImportBuffer(b))).rejects.toThrow(
      /Masa Garansi VIP/,
    );
  });

  it('still parses the legacy 29-col layout via aliases + static stock labels', async () => {
    const row = Array(PRODUCT_IMPORT_HEADERS.length).fill('');
    row[0] = 'B-001';
    row[1] = 'Produk A';
    row[9] = 150000;
    row[13] = 100000;
    row[19] = 10;
    const buf = await toBuffer(PRODUCT_IMPORT_HEADERS, [row]);
    const rows = await parseProductImportBuffer(buf);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ barcode: 'B-001', name: 'Produk A' });
    expect(rows[0].stocksRaw[PRODUCT_IMPORT_HEADERS[19]]).toBe(10);
  });

  it('matches aliases (kode produk / jumlah style tolerance)', async () => {
    const buf = await toBuffer(
      ['Barcode *', 'ITEM', 'Harga Reguler (wajib)', 'harga_modal', 'JASA(Y/N)', 'SN(1)/Bahan(2)'],
      [['B-1', 'Produk X', 5000, 3000, 'Y', '1']],
    );
    const rows = await parseProductImportBuffer(buf);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      barcode: 'B-1',
      name: 'Produk X',
      sellingPriceRaw: '5000',
      isServiceRaw: 'Y',
      trackSerialRaw: '1',
    });
  });

  it('throws when the Item column is missing', async () => {
    await expect(toBuffer(['Barcode'], [['B-1']]).then((b) => parseProductImportBuffer(b))).rejects.toThrow(
      /Item/,
    );
  });

  it('hard-stops on unrecognized headers, naming them', async () => {
    await expect(
      toBuffer(['Barcode', 'Item', 'Kolom Ngawur'], [['B-1', 'Produk X', 'zzz']]).then((b) =>
        parseProductImportBuffer(b),
      ),
    ).rejects.toThrow(/Header tidak dikenal: Kolom Ngawur/);
  });

  it('hard-stops on duplicate headers', async () => {
    await expect(
      toBuffer(['Barcode', 'Item', 'Item'], [['B-1', 'Produk X', 'Produk Y']]).then((b) =>
        parseProductImportBuffer(b),
      ),
    ).rejects.toThrow(/Duplikat/);
  });

  it('throws on empty data and caps at 5000 rows', async () => {
    await expect(toBuffer(buildProductImportHeaders(MASTERS), []).then((b) => parseProductImportBuffer(b))).rejects.toThrow(
      /Tidak ada baris/,
    );
    const many = Array.from({ length: 5001 }, (_, i) => ['', `Produk ${i}`]);
    await expect(
      toBuffer(['Barcode', 'Item'], many).then((b) => parseProductImportBuffer(b)),
    ).rejects.toThrow(/5000/);
  });

  it('skips fully blank rows', async () => {
    const buf = await toBuffer(['Barcode', 'Item'], [['B-1', 'A'], [], ['B-2', 'B']]);
    const rows = await parseProductImportBuffer(buf);
    expect(rows.map((r: any) => r.barcode)).toEqual(['B-1', 'B-2']);
  });
});
