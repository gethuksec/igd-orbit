import { Test, TestingModule } from '@nestjs/testing';
import { PrismaService } from '../../shared/services/prisma.service';
import { ColorsService } from './colors.service';
import {
  buildColorImportTemplate,
  parseColorImportBuffer,
  parseColorImportStatus,
  COLOR_IMPORT_HEADERS,
} from '../../shared/utils/color-import-template';

const ExcelJS = require('exceljs');

async function xlsx(
  rows: any[][],
  headers: string[] = COLOR_IMPORT_HEADERS,
): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Data');
  ws.addRow(headers);
  for (const r of rows) ws.addRow(r);
  return (await wb.xlsx.writeBuffer()) as Buffer;
}

describe('Color XLSX import template/parser', () => {
  it('builds template with the exact 4 headers + CATATAN sheet', async () => {
    const buffer = await buildColorImportTemplate();
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buffer as any);
    const ws = wb.getWorksheet('Data');
    expect(ws).toBeTruthy();
    const headers: string[] = [];
    ws!.getRow(1).eachCell((cell: any) => headers.push(String(cell.value)));
    expect(headers).toEqual(['Nama Warna*', 'Kode', 'Catatan', 'Status Aktif']);
    expect(wb.getWorksheet('CATATAN')).toBeTruthy();
  });

  it('parses rows and skips fully blank rows / placeholders', async () => {
    const buf = await xlsx([
      [' merah ', '-', 'catatan', ''],
      ['', '', '', ''],
      ['Biru', 'CLR-BIRU', '-', 'Nonaktif'],
    ]);
    const rows = await parseColorImportBuffer(buf);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({
      rowNumber: 2,
      name: 'merah',
      code: undefined,
      notes: 'catatan',
      statusRaw: undefined,
    });
    expect(rows[1]).toMatchObject({
      rowNumber: 4,
      name: 'Biru',
      code: 'CLR-BIRU',
      notes: undefined,
      statusRaw: 'Nonaktif',
    });
  });

  it('rejects unknown headers and missing Nama Warna column', async () => {
    await expect(
      parseColorImportBuffer(await xlsx([['Hitam', '', '', 'Aktif']], ['Nama Warna*', 'Kode', 'Catatan', 'Foo'])),
    ).rejects.toThrow(/Header tidak dikenal/);
    await expect(
      parseColorImportBuffer(await xlsx([['Hitam', '', '', 'Aktif']], ['Kode', 'Catatan', 'Status Aktif'])),
    ).rejects.toThrow(/Kolom Nama Warna tidak ditemukan/);
  });

  it('parses Status Aktif values with Aktif default', () => {
    expect(parseColorImportStatus(undefined)).toBe(true);
    expect(parseColorImportStatus('Aktif')).toBe(true);
    expect(parseColorImportStatus('Nonaktif')).toBe(false);
    expect(parseColorImportStatus('non aktif')).toBe(false);
    expect(parseColorImportStatus('entah')).toBeNull();
  });
});

describe('ColorsService — XLSX color import', () => {
  let service: ColorsService;
  let prisma: any;

  beforeEach(async () => {
    prisma = {
      color: {
        findMany: jest.fn().mockResolvedValue([]),
        findFirst: jest.fn().mockResolvedValue(null),
        findUnique: jest.fn().mockResolvedValue(null),
        create: jest.fn(async ({ data }: any) => ({ id: 'color-new', ...data })),
        update: jest.fn(async ({ where, data }: any) => ({ id: where.id, ...data })),
      },
    };
    const module: TestingModule = await Test.createTestingModule({
      providers: [ColorsService, { provide: PrismaService, useValue: prisma }],
    }).compile();
    service = module.get<ColorsService>(ColorsService);
  });

  describe('previewColorImport', () => {
    it('returns create actions for new colors with uppercase normalized names', async () => {
      const buf = await xlsx([
        [' merah ', '', 'Catatan', ''],
        ['Biru', 'CLR-BIRU', '', 'Nonaktif'],
      ]);
      const out = await service.previewColorImport(buf);
      expect(out.validCount).toBe(2);
      expect(out.errorCount).toBe(0);
      expect(out.duplicateCount).toBe(0);
      expect(out.rows[0]).toMatchObject({
        rowNumbers: [2],
        name: 'MERAH',
        isActive: true,
        action: 'create',
        errors: [],
      });
      expect(out.rows[1]).toMatchObject({
        name: 'BIRU',
        code: 'CLR-BIRU',
        isActive: false,
        action: 'create',
      });
      expect(prisma.color.create).not.toHaveBeenCalled();
      expect(prisma.color.update).not.toHaveBeenCalled();
    });

    it('marks existing DB matches update in overwrite mode and skip in skip mode', async () => {
      prisma.color.findMany.mockResolvedValue([
        { id: 'c1', code: 'CLR-1', name: 'Merah' },
      ]);
      const buf = await xlsx([['merah', '', '', 'Aktif']]);

      const overwrite = await service.previewColorImport(buf, 'overwrite');
      expect(overwrite.rows[0].action).toBe('update');
      expect(overwrite.duplicateCount).toBe(1);

      const skip = await service.previewColorImport(buf, 'skip');
      expect(skip.rows[0].action).toBe('skip');
      expect(skip.duplicateCount).toBe(1);
    });

    it('flags missing name, invalid status, and duplicate name/code within file', async () => {
      const buf = await xlsx([
        ['', '', '', 'Aktif'],
        ['Merah', 'CLR-1', '', 'Aktif'],
        ['MERAH', 'clr-1', '', 'Entah'],
      ]);
      const out = await service.previewColorImport(buf);
      expect(out.validCount).toBe(0);
      expect(out.errorCount).toBe(3);
      expect(out.rows[0].errors.join(' | ')).toMatch(/Nama Warna wajib diisi/);
      expect(out.rows[1].errors.join(' | ')).toMatch(/Nama Warna 'MERAH' duplikat dalam file/);
      expect(out.rows[1].errors.join(' | ')).toMatch(/Kode 'CLR-1' duplikat dalam file/);
      expect(out.rows[2].errors.join(' | ')).toMatch(/Status Aktif harus Aktif atau Nonaktif/);
      expect(prisma.color.create).not.toHaveBeenCalled();
    });

    it('rejects malformed/unparseable buffer as BadRequest', async () => {
      await expect(service.previewColorImport(Buffer.from('not xlsx'))).rejects.toThrow();
    });
  });

  describe('confirmColorImport', () => {
    it('overwrite updates existing and creates new rows with auto CLR-* code', async () => {
      prisma.color.findFirst
        .mockResolvedValueOnce({ id: 'c1', code: 'CLR-1', name: 'MERAH', deletedAt: null })
        .mockResolvedValueOnce(null);
      jest.spyOn(service, 'generateCode').mockResolvedValue('CLR-AUTO');

      const out = await service.confirmColorImport({
        fileName: 'template-warna.xlsx',
        duplicateMode: 'overwrite',
        rows: [
          {
            rowNumbers: [2],
            name: ' merah ',
            notes: 'Catatan baru',
            isActive: false,
          },
          {
            rowNumbers: [3],
            name: 'Biru',
            isActive: true,
          },
        ],
      });

      expect(out).toMatchObject({ created: 1, updated: 1, skipped: 0, failed: 0 });
      expect(prisma.color.update).toHaveBeenCalledWith({
        where: { id: 'c1' },
        data: { name: 'MERAH', isActive: false, notes: 'Catatan baru' },
      });
      expect(prisma.color.create).toHaveBeenCalledWith({
        data: {
          code: 'CLR-AUTO',
          name: 'BIRU',
          notes: null,
          isActive: true,
        },
      });
    });

    it('skip leaves existing rows untouched and counts them as skipped', async () => {
      prisma.color.findFirst.mockResolvedValue({
        id: 'c1',
        code: 'CLR-1',
        name: 'MERAH',
        deletedAt: null,
      });

      const out = await service.confirmColorImport({
        fileName: 'template-warna.xlsx',
        duplicateMode: 'skip',
        rows: [{ rowNumbers: [2], name: 'merah', isActive: true }],
      });

      expect(out).toMatchObject({ created: 0, updated: 0, skipped: 1, failed: 0 });
      expect(prisma.color.update).not.toHaveBeenCalled();
      expect(prisma.color.create).not.toHaveBeenCalled();
    });

    it('creates with an explicit code when provided', async () => {
      const out = await service.confirmColorImport({
        fileName: 'template-warna.xlsx',
        rows: [{ rowNumbers: [2], name: 'Hijau', code: 'CLR-HIJAU', isActive: true }],
      });
      expect(out).toMatchObject({ created: 1, failed: 0 });
      expect(prisma.color.findFirst).toHaveBeenCalledWith({
        where: { code: 'CLR-HIJAU', deletedAt: null },
      });
      expect(prisma.color.create).toHaveBeenCalledWith({
        data: {
          code: 'CLR-HIJAU',
          name: 'HIJAU',
          notes: null,
          isActive: true,
        },
      });
    });

    it('reports validation/conflict errors per row without throwing', async () => {
      prisma.color.findFirst
        .mockResolvedValueOnce({ id: 'c1', code: 'CLR-1', deletedAt: null })
        .mockResolvedValueOnce({ id: 'c2', code: 'CLR-2', deletedAt: null });

      const out = await service.confirmColorImport({
        fileName: 'template-warna.xlsx',
        rows: [
          { rowNumbers: [2], name: '   ', isActive: true },
          { rowNumbers: [3], name: 'Kuning', code: 'CLR-2', isActive: true },
        ],
      });

      expect(out).toMatchObject({ created: 0, updated: 0, skipped: 0, failed: 2 });
      expect(out.errors[0]).toMatchObject({ row: 2 });
      expect(out.errors[0].error).toMatch(/Nama Warna wajib diisi/);
      expect(out.errors[1]).toMatchObject({ row: 3 });
      expect(out.errors[1].error).toMatch(/sudah digunakan warna lain/);
      expect(prisma.color.create).not.toHaveBeenCalled();
      expect(prisma.color.update).not.toHaveBeenCalled();
    });

    it('rejects an empty row list', async () => {
      await expect(
        service.confirmColorImport({ fileName: 'f.xlsx', rows: [] }),
      ).rejects.toThrow(/Tidak ada baris valid/);
    });
  });

  describe('exportColorsToXlsx', () => {
    it('exports active non-deleted colors in template column order', async () => {
      prisma.color.findMany.mockResolvedValue([
        { name: 'Hitam', code: 'CLR-HITAM', notes: 'Dasar', isActive: true },
        { name: 'Putih', code: 'CLR-PUTIH', notes: null, isActive: false },
      ]);
      const buf = await service.exportColorsToXlsx();
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load(buf as any);
      const ws = wb.getWorksheet('Data');
      const headers: string[] = [];
      ws!.getRow(1).eachCell((cell: any) => headers.push(String(cell.value)));
      expect(headers).toEqual(['Nama Warna*', 'Kode', 'Catatan', 'Status Aktif']);
      expect(ws!.getRow(2).values).toEqual(
        expect.arrayContaining(['Hitam', 'CLR-HITAM', 'Dasar', 'Aktif']),
      );
      expect(ws!.getRow(3).getCell(4).value).toBe('Nonaktif');
    });
  });
});
