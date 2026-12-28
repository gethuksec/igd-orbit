import { OutletTargetsIoService } from './outlet-targets-io.service';
import {
  DEFAULT_OUTLET_TARGET_CONFIG,
  OutletTargetReportResponse,
  buildExpectedSection,
  buildGroupShares,
  buildMetricDataset,
  buildShiftSection,
  getPeriodContext,
} from './outlet-targets-calc.util';

const ExcelJS = require('exceljs');

const MONTHS = [
  'Januari',
  'Februari',
  'Maret',
  'April',
  'Mei',
  'Juni',
  'Juli',
  'Agustus',
  'September',
  'Oktober',
  'November',
  'Desember',
];

function fillRow(
  ws: any,
  row: number,
  startCol: number,
  values: any[],
): void {
  values.forEach((value, index) => {
    ws.getCell(row, startCol + index).value = value;
  });
}

async function writeWorkbookBuffer(wb: any): Promise<Buffer> {
  return Buffer.from(await wb.xlsx.writeBuffer());
}

function findPreviewRow(
  result: any,
  stream: string,
  metric: string,
  month: number,
): any {
  return result.rows.find(
    (row: any) =>
      row.stream === stream && row.metric === metric && row.month === month,
  );
}

async function buildOrbitTemplateBuffer(rows: any[][]): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Target & Kontribusi');
  ws.addRow(['Stream', 'Metrik', 'Bulan', 'Target', 'Kontribusi (%)']);
  for (const row of rows) {
    ws.addRow(row);
  }
  return writeWorkbookBuffer(wb);
}

async function buildGoogleSheetBuffer(): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Target IGD Jbr');

  // Omzet block (Service in A..M, Sparepart/SLS in U..AG).
  ws.getCell(2, 1).value = 'Omzet';
  fillRow(ws, 2, 2, MONTHS);
  ws.getCell(2, 21).value = 'Omzet';
  fillRow(ws, 2, 22, MONTHS);

  ws.getCell(3, 1).value = 'Kontribusi';
  fillRow(ws, 3, 2, [
    0.0797, 0.0689, 0.073, 0.0872, 0.0927, 0.082, 0.0757, 0.0759, 0.0901,
    0.0914, 0.0897, 0.0937,
  ]);
  ws.getCell(3, 21).value = 'Kontribusi';
  fillRow(ws, 3, 22, [
    '7.46%',
    8.4,
    '8.13%',
    '8.17%',
    '8.46%',
    '7.97%',
    '7.82%',
    '7.79%',
    '8.58%',
    '8.73%',
    '10.07%',
    '8.98%',
  ]);

  ws.getCell(4, 1).value = 'Target 2026';
  fillRow(ws, 4, 2, [
    'Rp240.889.350',
    'Rp208.355.850',
    ...Array.from({ length: 10 }, (_, index) => `Rp${(index + 2) * 1000000}`),
  ]);
  ws.getCell(4, 21).value = 'Target 2026';
  fillRow(ws, 4, 22, [
    'Rp294.258.300',
    'Rp309.332.100',
    ...Array.from({ length: 10 }, (_, index) => `Rp${(index + 2) * 2000000}`),
  ]);

  // Realisasi rows must be ignored.
  ws.getCell(5, 1).value = 'Realisasi';
  fillRow(
    ws,
    5,
    2,
    Array.from({ length: 12 }, () => 'Rp999.999.999'),
  );
  ws.getCell(5, 21).value = 'Realisasi';
  fillRow(
    ws,
    5,
    22,
    Array.from({ length: 12 }, () => 'Rp888.888.888'),
  );

  // Transaksi block.
  ws.getCell(7, 1).value = 'Transaksi';
  fillRow(ws, 7, 2, MONTHS);
  ws.getCell(7, 21).value = 'Transaksi';
  fillRow(ws, 7, 22, MONTHS);

  ws.getCell(8, 1).value = 'Kontribusi';
  fillRow(
    ws,
    8,
    2,
    Array.from({ length: 12 }, () => 8.33),
  );
  ws.getCell(8, 21).value = 'Kontribusi';
  fillRow(
    ws,
    8,
    22,
    Array.from({ length: 12 }, () => '7.19%'),
  );

  ws.getCell(9, 1).value = 'Target 2026';
  fillRow(ws, 9, 2, [
    1219,
    1157,
    ...Array.from({ length: 10 }, (_, index) => 1000 + index),
  ]);
  ws.getCell(9, 21).value = 'Target 2026';
  fillRow(ws, 9, 22, [
    2607,
    2878,
    ...Array.from({ length: 10 }, (_, index) => 2000 + index),
  ]);

  // Customer block (Service only).
  ws.getCell(12, 1).value = 'Customer';
  fillRow(ws, 12, 2, MONTHS);
  ws.getCell(13, 1).value = 'Kontribusi';
  fillRow(
    ws,
    13,
    2,
    Array.from({ length: 12 }, () => 8.87),
  );
  ws.getCell(14, 1).value = 'Target 2026';
  fillRow(ws, 14, 2, [
    1127,
    1261,
    ...Array.from({ length: 10 }, (_, index) => 1500 + index),
  ]);

  // Expected section repeats "Kontribusi"; parser must keep the first
  // Kontribusi row belonging to each metric section.
  ws.getCell(16, 1).value = 'Expected 2026 - Service';
  ws.getCell(17, 1).value = 'Omzet 2026';
  fillRow(
    ws,
    17,
    2,
    Array.from({ length: 12 }, () => 'Rp1.000.000'),
  );
  ws.getCell(18, 1).value = 'Kontribusi';
  fillRow(
    ws,
    18,
    2,
    Array.from({ length: 12 }, () => 99.99),
  );

  return writeWorkbookBuffer(wb);
}

describe('OutletTargetsIoService', () => {
  let service: OutletTargetsIoService;
  let prisma: any;

  beforeEach(() => {
    prisma = {
      branch: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'br-jbr',
          code: 'IGD-JBR',
          name: 'IGD Jember',
        }),
      },
      outletTarget: {
        findMany: jest.fn().mockResolvedValue([]),
      },
      $transaction: jest.fn(async (callback: any) => callback(prisma)),
    };
    service = new OutletTargetsIoService(prisma);
  });

  it('round-trips generateTemplate into previewImport as ORBIT_TEMPLATE', async () => {
    prisma.outletTarget.findMany.mockResolvedValue([
      {
        stream: 'SERVICE',
        metric: 'OMZET',
        month: 1,
        target: { toNumber: () => 123456 },
        kontribusi: { toNumber: () => 7.5 },
      },
    ]);

    const template = await service.generateTemplate('br-jbr', 2026);
    expect(template.filename).toBe('template-target-outlet-igd-jbr-2026.xlsx');
    expect(Buffer.isBuffer(template.buffer)).toBe(true);

    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(template.buffer);
    expect(wb.getWorksheet('Target & Kontribusi')).toBeDefined();
    expect(wb.getWorksheet('Panduan')).toBeDefined();
    const templateSheet = wb.getWorksheet('Target & Kontribusi');
    expect(templateSheet.rowCount).toBe(61);
    expect(templateSheet.getRow(1).getCell(1).value).toBe('Stream');
    expect(templateSheet.getRow(1).getCell(5).value).toBe('Kontribusi (%)');
    expect(templateSheet.getRow(1).font?.bold).toBe(true);

    const preview = await service.previewImport(
      template.buffer,
      'br-jbr',
      2026,
    );
    expect(preview.detectedFormat).toBe('ORBIT_TEMPLATE');
    expect(preview.totalRows).toBe(60);
    expect(preview.validCount).toBe(60);
    expect(preview.errorCount).toBe(0);
    expect(preview.errors).toEqual([]);

    const firstRow = findPreviewRow(preview, 'SERVICE', 'OMZET', 1);
    expect(firstRow).toMatchObject({
      month: 1,
      stream: 'SERVICE',
      metric: 'OMZET',
      target: 123456,
      kontribusi: 7.5,
      valid: true,
    });
    expect(
      findPreviewRow(preview, 'SERVICE', 'OMZET', 2),
    ).toMatchObject({ target: 0, kontribusi: 0 });
    expect(
      findPreviewRow(preview, 'SPAREPART', 'TRANSAKSI', 12),
    ).toMatchObject({ target: 0, kontribusi: 0 });
  });

  it('parses a Google Sheet Target Store export for SRV and SLS Target 2026 & Kontribusi', async () => {
    const buffer = await buildGoogleSheetBuffer();
    const result = await service.previewImport(buffer, 'br-jbr', 2026);

    expect(result.detectedFormat).toBe('GOOGLE_SHEET');
    expect(result.totalRows).toBe(60);
    expect(result.validCount).toBe(60);
    expect(result.errorCount).toBe(0);
    expect(result.errors).toEqual([]);

    expect(findPreviewRow(result, 'SERVICE', 'OMZET', 1)).toMatchObject({
      target: 240889350,
      kontribusi: 7.97,
      valid: true,
    });
    expect(findPreviewRow(result, 'SERVICE', 'OMZET', 2)).toMatchObject({
      target: 208355850,
      kontribusi: 6.89,
    });
    expect(findPreviewRow(result, 'SPAREPART', 'OMZET', 1)).toMatchObject({
      target: 294258300,
      kontribusi: 7.46,
    });
    expect(findPreviewRow(result, 'SPAREPART', 'OMZET', 2)).toMatchObject({
      target: 309332100,
      kontribusi: 8.4,
    });
    expect(findPreviewRow(result, 'SERVICE', 'TRANSAKSI', 1)).toMatchObject({
      target: 1219,
      kontribusi: 8.33,
    });
    expect(findPreviewRow(result, 'SPAREPART', 'TRANSAKSI', 1)).toMatchObject({
      target: 2607,
      kontribusi: 7.19,
    });
    expect(findPreviewRow(result, 'SERVICE', 'CUSTOMER', 1)).toMatchObject({
      target: 1127,
      kontribusi: 8.87,
    });
    expect(findPreviewRow(result, 'SPAREPART', 'CUSTOMER', 1)).toBeUndefined();
  });

  it('flags all invalid target/kontribusi/month/combo rows with block-all validation', async () => {
    const buffer = await buildOrbitTemplateBuffer([
      ['SERVICE', 'OMZET', 'Januari', 100, 10],
      ['SERVICE', 'OMZET', '13', 100, 10],
      ['SPAREPART', 'CUSTOMER', 'Januari', 100, 10],
      ['SERVICE', 'TRANSAKSI', 'Februari', -5, 10],
      ['SERVICE', 'TRANSAKSI', 'Maret', 100, 150],
      ['SERVICE', 'TRANSAKSI', 'April', 'bukan-angka', 10],
    ]);

    const result = await service.previewImport(buffer, 'br-jbr', 2026);

    expect(result.detectedFormat).toBe('ORBIT_TEMPLATE');
    expect(result.totalRows).toBe(6);
    expect(result.validCount).toBe(1);
    expect(result.errorCount).toBe(5);
    expect(result.rows[0].valid).toBe(true);
    expect(result.rows[1].valid).toBe(false);
    expect(result.rows[1].errors.join(' ')).toMatch(/Bulan/);
    expect(result.rows[2].errors.join(' ')).toMatch(/SPAREPART \+ CUSTOMER/);
    expect(result.rows[3].errors.join(' ')).toMatch(/Target/);
    expect(result.rows[4].errors.join(' ')).toMatch(/Kontribusi/);
    expect(result.rows[5].errors.join(' ')).toMatch(/Target/);
    expect(
      result.errors.some(
        (error) => error.rowNumber === 3 && error.field === 'month',
      ),
    ).toBe(true);
    expect(
      result.errors.some(
        (error) => error.rowNumber === 4 && error.field === 'metric',
      ),
    ).toBe(true);
    expect(result.errors.length).toBeGreaterThanOrEqual(5);
  });

  it('exports multi-sheet ExcelJS report with expected sheet names', async () => {
    const now = new Date('2026-12-28T05:00:00.000Z');
    const config = DEFAULT_OUTLET_TARGET_CONFIG;
    const period = getPeriodContext(2026, now);
    const makeMonths = (base: number) =>
      Array.from({ length: 12 }, (_, index) => ({
        month: index + 1,
        prev: base,
        kontribusi: 100 / 12,
        target: base * 2,
        realisasi: base * 1.5,
        prevTrx: 10,
        realisasiTrx: 15,
      }));

    const srvOmzet = buildMetricDataset({
      kind: 'omzet',
      year: 2026,
      months: makeMonths(100000),
      config,
      period,
    });
    const srvTransaksi = buildMetricDataset({
      kind: 'count',
      year: 2026,
      months: makeMonths(100),
      config,
      period,
    });
    const srvCustomer = buildMetricDataset({
      kind: 'count',
      year: 2026,
      months: makeMonths(80),
      config,
      period,
    });
    const slsOmzet = buildMetricDataset({
      kind: 'omzet',
      year: 2026,
      months: makeMonths(120000),
      config,
      period,
    });
    const slsTransaksi = buildMetricDataset({
      kind: 'count',
      year: 2026,
      months: makeMonths(120),
      config,
      period,
    });
    const slsCustomer = buildMetricDataset({
      kind: 'count',
      year: 2026,
      months: makeMonths(60),
      config,
      period,
    });

    const srvOmzetTarget = Array.from({ length: 12 }, () => 200000);
    const srvTrxTarget = Array.from({ length: 12 }, () => 200);
    const srvCustomerTarget = Array.from({ length: 12 }, () => 160);
    const slsOmzetTarget = Array.from({ length: 12 }, () => 240000);
    const slsTrxTarget = Array.from({ length: 12 }, () => 240);

    const shift = buildShiftSection({
      shiftMonth: 12,
      branchLabel: 'IGD Jember',
      srvOmzetTarget,
      srvTrxTarget,
      srvCustomerTarget,
      slsOmzetTarget,
      slsTrxTarget,
      doneReadyByMonth: Array.from({ length: 12 }, () => 150),
      config,
    });
    const expected = buildExpectedSection({
      srvOmzetTarget,
      srvKontribusi: Array.from({ length: 12 }, () => 100 / 12),
      slsOmzetTarget,
      slsKontribusi: Array.from({ length: 12 }, () => 100 / 12),
      config,
    });
    const groupShares = buildGroupShares([
      {
        branchId: 'br-jbr',
        branchCode: 'IGD-JBR',
        branchName: 'IGD Jember',
        srvTarget: 2400000,
        slsTarget: 2880000,
        srvRealisasi: 1800000,
        slsRealisasi: 2160000,
      },
      {
        branchId: 'br-kst',
        branchCode: 'IGD-KST',
        branchName: 'IGD Kalisat',
        srvTarget: 1200000,
        slsTarget: 1440000,
        srvRealisasi: 900000,
        slsRealisasi: 1080000,
      },
    ]);

    const report: OutletTargetReportResponse = {
      branchId: 'br-jbr',
      branchCode: 'IGD-JBR',
      branchName: 'IGD Jember',
      year: 2026,
      period,
      config,
      service: {
        omzet: srvOmzet,
        transaksi: srvTransaksi,
        customer: srvCustomer,
      },
      sparepart: {
        omzet: slsOmzet,
        transaksi: slsTransaksi,
        customer: slsCustomer,
      },
      shift,
      expected,
      groupShares,
    };
    (report as any).meta = { isGroup: true };

    const exported = await service.exportReport(report);
    expect(exported.filename).toBe('target-outlet-igd-jbr-2026.xlsx');
    expect(Buffer.isBuffer(exported.buffer)).toBe(true);

    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(exported.buffer);
    expect(wb.creator).toBe('ORBIT');
    expect(wb.worksheets.map((sheet: any) => sheet.name)).toEqual([
      'Omzet Service',
      'Omzet Sparepart',
      'Transaksi',
      'Customer',
      'Shift & Teknisi',
      'Expected',
    ]);

    const omzetService = wb.getWorksheet('Omzet Service');
    expect(omzetService.getCell(1, 1).value).toBe('Bulan');
    expect(omzetService.getCell(1, 10).value).toBe('Compare VoT');
    expect(omzetService.getCell(14, 1).value).toBe('YTD Total');
    expect(omzetService.getCell(2, 1).value).toBe('Januari');
  });
});
