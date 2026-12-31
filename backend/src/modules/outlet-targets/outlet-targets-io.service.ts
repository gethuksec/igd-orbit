import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../../shared/services/prisma.service';
import {
  INDONESIAN_MONTHS,
  OutletTargetReportResponse,
} from './outlet-targets-calc.util';
import {
  ImportConfirmDto,
  OutletTargetConfigInputDto,
  OutletTargetMetric,
  OutletTargetStream,
  UpsertOutletTargetsDto,
} from './dto/outlet-targets.dto';

const TARGET_COMBINATIONS: ReadonlyArray<{
  stream: OutletTargetStream;
  metric: OutletTargetMetric;
}> = [
  { stream: 'SERVICE', metric: 'OMZET' },
  { stream: 'SERVICE', metric: 'TRANSAKSI' },
  { stream: 'SERVICE', metric: 'CUSTOMER' },
  { stream: 'SPAREPART', metric: 'OMZET' },
  { stream: 'SPAREPART', metric: 'TRANSAKSI' },
];

const CONFIG_FIELDS = [
  'shiftCount',
  'daysPerMonth',
  'csOmzetFactor',
  'csTrxFactor',
  'csRatingFactor',
  'seOmzetFactor',
  'seTrxFactor',
  'tcDoneFactor',
  'expectedSrvPct',
  'expectedSlsPct',
] as const;

const MONTH_NAME_TO_NUMBER = new Map<string, number>(
  INDONESIAN_MONTHS.map((name, index) => [name.toLowerCase(), index + 1]),
);

const MONTH_NAMES_LOWER = new Set(
  INDONESIAN_MONTHS.map((name) => name.toLowerCase()),
);

export interface ImportPreviewError {
  rowNumber: number;
  field?: string;
  message: string;
}

export interface ImportPreviewRow {
  rowNumber: number;
  stream: OutletTargetStream | null;
  metric: OutletTargetMetric | null;
  month: number | null;
  target: number | null;
  kontribusi: number | null;
  valid: boolean;
  errors: string[];
}

export interface ImportPreviewResult {
  detectedFormat: 'ORBIT_TEMPLATE' | 'GOOGLE_SHEET';
  branchId: string;
  year: number;
  totalRows: number;
  validCount: number;
  errorCount: number;
  rows: ImportPreviewRow[];
  errors: ImportPreviewError[];
}

interface ParsedRowsResult {
  rows: ImportPreviewRow[];
  errors: ImportPreviewError[];
}

interface GoogleSection {
  targetRow?: number;
  targetValues?: any[];
  kontribusiRow?: number;
  kontribusiValues?: any[];
}

function toNumber(value: any): number {
  if (value === null || value === undefined) return 0;
  if (typeof value === 'number') return Number.isFinite(value) ? value : 0;
  if (typeof value?.toNumber === 'function') {
    const parsed = value.toNumber();
    return Number.isFinite(parsed) ? parsed : 0;
  }
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function unwrapCellValue(value: any): any {
  if (value === null || value === undefined) return null;
  if (typeof value === 'object') {
    if (value.result !== undefined && value.result !== null) {
      return unwrapCellValue(value.result);
    }
    if (Array.isArray(value.richText)) {
      return value.richText.map((part: any) => part?.text ?? '').join('');
    }
    if (typeof value.text === 'string') return value.text;
  }
  return value;
}

function toStringValue(value: any): string {
  const raw = unwrapCellValue(value);
  if (raw === null || raw === undefined) return '';
  if (raw instanceof Date) return raw.toISOString();
  return String(raw).trim();
}

function normalizeLabel(value: any): string {
  return toStringValue(value).replace(/\s+/g, ' ').trim().toLowerCase();
}

function normalizeHeader(value: any): string {
  return normalizeLabel(value)
    .replace(/\(%\)/g, '')
    .replace(/%/g, '')
    .trim();
}

function parseNumberString(input: string): number | null {
  let text = input.replace(/\u00a0/g, ' ').trim();
  if (!text) return null;

  text = text.replace(/rp\.?/gi, '').replace(/%/g, '').trim();
  if (!text) return null;

  let negative = false;
  if (/^\(.*\)$/.test(text)) {
    negative = true;
    text = text.slice(1, -1).trim();
  }

  text = text.replace(/\s+/g, '');
  if (!text || !/[0-9]/.test(text)) return null;

  const hasComma = text.includes(',');
  const hasDot = text.includes('.');

  if (hasComma && hasDot) {
    const lastComma = text.lastIndexOf(',');
    const lastDot = text.lastIndexOf('.');
    if (lastComma > lastDot) {
      text = text.replace(/\./g, '').replace(',', '.');
    } else {
      text = text.replace(/,/g, '');
    }
  } else if (hasComma) {
    const parts = text.split(',');
    const looksLikeThousands =
      parts.length > 2 ||
      (parts.length === 2 &&
        parts[1].length === 3 &&
        parts[0].replace(/^[-+]/, '').length <= 3);
    text = looksLikeThousands
      ? text.replace(/,/g, '')
      : text.replace(',', '.');
  } else if (hasDot) {
    const parts = text.split('.');
    const looksLikeThousands =
      parts.length > 2 ||
      (parts.length === 2 &&
        parts[1].length === 3 &&
        parts[0].replace(/^[-+]/, '').length <= 3);
    if (looksLikeThousands) text = text.replace(/\./g, '');
  }

  const parsed = Number(text);
  if (!Number.isFinite(parsed)) return null;
  return negative ? -parsed : parsed;
}

function parseTargetValue(value: any): number | null {
  const raw = unwrapCellValue(value);
  if (raw === null || raw === undefined || raw === '') return null;
  if (typeof raw === 'number') {
    return Number.isFinite(raw) ? raw : null;
  }
  if (typeof raw === 'boolean') return null;
  const text = toStringValue(raw);
  if (!text) return null;
  return parseNumberString(text);
}

function parseKontribusiOrbitValue(value: any): number | null {
  const raw = unwrapCellValue(value);
  if (raw === null || raw === undefined || raw === '') return null;
  if (typeof raw === 'number') {
    return Number.isFinite(raw) ? raw : null;
  }
  if (typeof raw === 'boolean') return null;
  const text = toStringValue(raw);
  if (!text) return null;
  return parseNumberString(text);
}

function parseKontribusiGoogleValue(value: any): number | null {
  const raw = unwrapCellValue(value);
  if (raw === null || raw === undefined || raw === '') return null;
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw)) return null;
    if (raw >= 0 && raw <= 1) {
      return Math.round(raw * 100 * 1e6) / 1e6;
    }
    return raw;
  }
  if (typeof raw === 'boolean') return null;
  const text = toStringValue(raw);
  if (!text) return null;
  const hasPercent = text.includes('%');
  const parsed = parseNumberString(text);
  if (parsed === null) return null;
  if (!hasPercent) {
    const compact = text.replace(/\s+/g, '');
    if (/^[-+]?0[.,]\d+$/.test(compact)) {
      return Math.round(parsed * 100 * 1e6) / 1e6;
    }
  }
  return parsed;
}

function parseMonthValue(value: any): number | null {
  const raw = unwrapCellValue(value);
  if (raw === null || raw === undefined || raw === '') return null;
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    if (!Number.isInteger(raw) || raw < 1 || raw > 12) return null;
    return raw;
  }
  const text = toStringValue(raw);
  if (!text) return null;
  if (/^\d+$/.test(text)) {
    const month = Number(text);
    return month >= 1 && month <= 12 ? month : null;
  }
  const normalized = text.toLowerCase().replace(/\./g, '').trim();
  if (!MONTH_NAMES_LOWER.has(normalized)) return null;
  return MONTH_NAME_TO_NUMBER.get(normalized) ?? null;
}

function metricFromLabel(label: string): OutletTargetMetric | null {
  if (label === 'omzet') return 'OMZET';
  if (label === 'transaksi') return 'TRANSAKSI';
  if (label === 'customer') return 'CUSTOMER';
  return null;
}

function metricFromSlsLabel(
  label: string,
): 'OMZET' | 'TRANSAKSI' | null {
  if (label === 'omzet') return 'OMZET';
  if (label === 'transaksi') return 'TRANSAKSI';
  return null;
}

@Injectable()
export class OutletTargetsIoService {
  constructor(private readonly prisma: PrismaService) {}

  async upsertTargets(
    dto: UpsertOutletTargetsDto,
    userId?: string,
  ): Promise<{ savedCount: number; branchId: string; year: number }> {
    const branch = await this.prisma.branch.findUnique({
      where: { id: dto.branchId, deletedAt: null },
      select: { id: true },
    });
    if (!branch) {
      throw new NotFoundException('Cabang tidak ditemukan');
    }

    const targets = Array.isArray(dto.targets) ? dto.targets : [];
    const configValues = this.pickConfigValues(dto.config);

    await this.prisma.$transaction(async (tx: any) => {
      for (const item of targets) {
        await tx.outletTarget.upsert({
          where: {
            branchId_year_month_stream_metric: {
              branchId: dto.branchId,
              year: dto.year,
              month: item.month,
              stream: item.stream,
              metric: item.metric,
            },
          },
          create: {
            branchId: dto.branchId,
            year: dto.year,
            month: item.month,
            stream: item.stream,
            metric: item.metric,
            target: item.target,
            kontribusi: item.kontribusi,
            updatedBy: userId ?? null,
          },
          update: {
            target: item.target,
            kontribusi: item.kontribusi,
            updatedBy: userId ?? null,
          },
        });
      }

      if (dto.config) {
        await tx.outletTargetConfig.upsert({
          where: {
            branchId_year: {
              branchId: dto.branchId,
              year: dto.year,
            },
          },
          create: {
            branchId: dto.branchId,
            year: dto.year,
            updatedBy: userId ?? null,
            ...configValues,
          },
          update: {
            updatedBy: userId ?? null,
            ...configValues,
          },
        });
      }
    });

    return {
      savedCount: targets.length,
      branchId: dto.branchId,
      year: dto.year,
    };
  }

  async generateTemplate(
    branchId: string,
    year: number,
  ): Promise<{ buffer: Buffer; filename: string }> {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const ExcelJS = require('exceljs');

    let branch: any = null;
    try {
      if (this.prisma.branch?.findUnique) {
        branch = await this.prisma.branch.findUnique({
          where: { id: branchId },
          select: { id: true, code: true, name: true },
        });
      }
    } catch {
      branch = null;
    }

    let existingRows: any[] = [];
    try {
      if (this.prisma.outletTarget?.findMany) {
        existingRows = await this.prisma.outletTarget.findMany({
          where: { branchId, year },
        });
      }
    } catch {
      existingRows = [];
    }

    const existingMap = new Map<string, { target: number; kontribusi: number }>();
    for (const row of existingRows ?? []) {
      const key = `${String(row?.stream ?? '').toUpperCase()}:${String(
        row?.metric ?? '',
      ).toUpperCase()}:${Number(row?.month)}`;
      existingMap.set(key, {
        target: toNumber(row?.target),
        kontribusi: toNumber(row?.kontribusi),
      });
    }

    const wb = new ExcelJS.Workbook();
    wb.creator = 'ORBIT';

    const ws = wb.addWorksheet('Target & Kontribusi');
    ws.columns = [
      { header: 'Stream', key: 'stream', width: 14 },
      { header: 'Metrik', key: 'metric', width: 14 },
      { header: 'Bulan', key: 'bulan', width: 16 },
      { header: 'Target', key: 'target', width: 20 },
      { header: 'Kontribusi (%)', key: 'kontribusi', width: 16 },
    ];
    ws.getRow(1).font = { bold: true };

    for (const combo of TARGET_COMBINATIONS) {
      for (let month = 1; month <= 12; month += 1) {
        const existing = existingMap.get(
          `${combo.stream}:${combo.metric}:${month}`,
        );
        ws.addRow({
          stream: combo.stream,
          metric: combo.metric,
          bulan: INDONESIAN_MONTHS[month - 1],
          target: existing?.target ?? 0,
          kontribusi: existing?.kontribusi ?? 0,
        });
      }
    }

    const branchName = branch?.name || branchId;
    const branchCode = branch?.code || branchId;
    const guide = wb.addWorksheet('Panduan');
    guide.getColumn(1).width = 110;

    const titleRow = guide.addRow(['Panduan Import Target Outlet']);
    titleRow.font = { bold: true, size: 14 };
    guide.addRow([]);
    guide.addRow(['Nama Cabang', branchName]);
    guide.addRow(['Kode Cabang', branchCode]);
    guide.addRow(['Tahun', year]);
    guide.addRow([]);
    const stepHeader = guide.addRow(['Langkah Pengisian:']);
    stepHeader.font = { bold: true };
    guide.addRow([
      '1. Isi sheet "Target & Kontribusi". Jangan ubah nama kolom maupun urutan header.',
    ]);
    guide.addRow([
      '2. Stream: SERVICE atau SPAREPART. Metrik: OMZET, TRANSAKSI, atau CUSTOMER (CUSTOMER hanya untuk SERVICE).',
    ]);
    guide.addRow([
      '3. Bulan: angka 1-12 atau nama bulan Indonesia (Januari s.d. Desember).',
    ]);
    guide.addRow([
      '4. Target: angka >= 0 (format Rp dan pemisah ribuan diperbolehkan).',
    ]);
    guide.addRow([
      '5. Kontribusi (%): angka 0-100 (tanda % diperbolehkan).',
    ]);
    guide.addRow([
      '6. File juga dapat berupa export Google Sheet "Target Store" yang memuat baris Target dan Kontribusi untuk tahun yang dipilih.',
    ]);
    guide.addRow([
      '7. Unggah file pada menu Import Target Outlet untuk memvalidasi seluruh baris sebelum disimpan.',
    ]);

    const buffer = Buffer.from(await wb.xlsx.writeBuffer());
    const slug = this.slugify(String(branchCode));
    return {
      buffer,
      filename: `template-target-outlet-${slug}-${year}.xlsx`,
    };
  }

  async previewImport(
    fileBuffer: Buffer,
    branchId: string,
    year: number,
  ): Promise<ImportPreviewResult> {
    if (!fileBuffer || !Buffer.isBuffer(fileBuffer) || fileBuffer.length === 0) {
      throw new BadRequestException('File Excel tidak valid');
    }

    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const ExcelJS = require('exceljs');
    const wb = new ExcelJS.Workbook();
    try {
      await wb.xlsx.load(fileBuffer);
    } catch {
      throw new BadRequestException('File Excel tidak dapat dibaca');
    }

    let detectedFormat: 'ORBIT_TEMPLATE' | 'GOOGLE_SHEET';
    let parsed: ParsedRowsResult;

    const orbitSheet = this.findOrbitSheet(wb);
    if (orbitSheet) {
      detectedFormat = 'ORBIT_TEMPLATE';
      parsed = this.parseOrbitSheet(
        orbitSheet.worksheet,
        orbitSheet.headerRow,
        orbitSheet.columns,
      );
    } else {
      const googleSheet = this.findGoogleSheet(wb);
      if (!googleSheet) {
        throw new BadRequestException(
          'Format file tidak dikenali. Gunakan template ORBIT atau export Google Sheet "Target Store".',
        );
      }
      detectedFormat = 'GOOGLE_SHEET';
      parsed = this.parseGoogleSheet(googleSheet, year);
    }

    const totalRows = parsed.rows.length;
    const validCount = parsed.rows.filter((row) => row.valid).length;
    const errorCount = totalRows - validCount;

    return {
      detectedFormat,
      branchId,
      year,
      totalRows,
      validCount,
      errorCount,
      rows: parsed.rows,
      errors: parsed.errors,
    };
  }

  async confirmImport(
    dto: ImportConfirmDto,
    userId?: string,
  ): Promise<{ savedCount: number; branchId: string; year: number }> {
    const rows = Array.isArray(dto.rows) ? dto.rows : [];
    if (rows.length === 0) {
      throw new BadRequestException('Tidak ada baris target untuk diimport');
    }

    const targets: Array<{
      month: number;
      stream: OutletTargetStream;
      metric: OutletTargetMetric;
      target: number;
      kontribusi: number;
    }> = [];
    const errorMessages: string[] = [];

    rows.forEach((row: any, index: number) => {
      const evaluated = this.evaluateFields({
        rowNumber: index + 1,
        streamRaw: row?.stream,
        metricRaw: row?.metric,
        month: parseMonthValue(row?.month),
        target: parseTargetValue(row?.target),
        kontribusi: parseKontribusiOrbitValue(row?.kontribusi),
      });
      if (!evaluated.row.valid) {
        for (const error of evaluated.errors) {
          errorMessages.push(`Baris ${error.rowNumber}: ${error.message}`);
        }
        return;
      }
      targets.push({
        month: evaluated.row.month as number,
        stream: evaluated.row.stream as OutletTargetStream,
        metric: evaluated.row.metric as OutletTargetMetric,
        target: evaluated.row.target as number,
        kontribusi: evaluated.row.kontribusi as number,
      });
    });

    if (errorMessages.length > 0) {
      throw new BadRequestException(
        `Import dibatalkan karena data tidak valid: ${errorMessages.join('; ')}`,
      );
    }

    return this.upsertTargets(
      {
        branchId: dto.branchId,
        year: dto.year,
        targets,
      },
      userId,
    );
  }

  async exportReport(
    report: OutletTargetReportResponse,
  ): Promise<{ buffer: Buffer; filename: string }> {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const ExcelJS = require('exceljs');
    const wb = new ExcelJS.Workbook();
    wb.creator = 'ORBIT';

    const reportAny = report as any;
    const year = Number(reportAny?.year) || new Date().getFullYear();
    const service = reportAny?.service ?? {};
    const sparepart = reportAny?.sparepart ?? {};
    const shift = reportAny?.shift ?? {};
    const expected = reportAny?.expected ?? {};

    // 1) Omzet Service
    const omzetSrv = wb.addWorksheet('Omzet Service');
    const dsSrvOmzet = service.omzet;
    const omzetHeaders = this.metricHeaders('omzet', year, 'Omzet');
    let nextRow = this.appendTable(
      omzetSrv,
      1,
      1,
      omzetHeaders,
      this.buildMetricRows(dsSrvOmzet, 'omzet'),
      this.buildMetricTotalRow(dsSrvOmzet, 'omzet'),
    );
    nextRow += 1;
    const kpiTitle = omzetSrv.getCell(nextRow, 1);
    kpiTitle.value = 'Ringkasan KPI';
    kpiTitle.font = { bold: true };
    nextRow += 1;
    const srvYtd = dsSrvOmzet?.ytd ?? {};
    const srvMom = dsSrvOmzet?.momMtd ?? {};
    const srvRun = dsSrvOmzet?.runRate ?? {};
    nextRow = this.appendKeyValueRow(omzetSrv, nextRow, 1, [
      'YTD',
      'Prev',
      srvYtd.prev ?? 0,
      'Kontribusi',
      srvRun.kontribusiTotal ?? 0,
      'Target',
      srvYtd.target ?? 0,
      'Realisasi',
      srvYtd.realisasi ?? 0,
      'Pencapaian',
      srvYtd.pencapaian ?? null,
      'Grow',
      srvYtd.grow ?? null,
    ]);
    nextRow = this.appendKeyValueRow(omzetSrv, nextRow, 1, [
      'MoM & MTD',
      'MoM %',
      srvMom.momPct ?? null,
      'MoM Prev',
      srvMom.momPrev ?? null,
      'MoM Curr',
      srvMom.momCurr ?? 0,
      'Difference',
      srvMom.difference ?? 0,
      'MTD %',
      srvMom.mtd ?? null,
      'MTD Value',
      srvMom.mtdValue ?? null,
    ]);
    this.appendKeyValueRow(omzetSrv, nextRow, 1, [
      'Anual · Month · Daily',
      'Anual Prev',
      srvRun.anualPrev ?? 0,
      'Anual Target',
      srvRun.anualTarget ?? 0,
      'Month Prev',
      srvRun.monthPrev ?? 0,
      'Month Target',
      srvRun.monthTarget ?? 0,
      'Daily Prev',
      srvRun.dailyPrev ?? 0,
      'Daily Target',
      srvRun.dailyTarget ?? 0,
      'Forecast',
      srvRun.forecast ?? null,
      'Daily Avg',
      srvRun.dailyAvg ?? null,
      'Trx Avg',
      srvRun.trxAvg ?? null,
    ]);

    // 2) Omzet Sparepart
    const omzetSls = wb.addWorksheet('Omzet Sparepart');
    const dsSlsOmzet = sparepart.omzet;
    this.appendTable(
      omzetSls,
      1,
      1,
      omzetHeaders,
      this.buildMetricRows(dsSlsOmzet, 'omzet'),
      this.buildMetricTotalRow(dsSlsOmzet, 'omzet'),
    );

    // 3) Transaksi (Service + Sparepart 7-col blocks)
    const transaksiWs = wb.addWorksheet('Transaksi');
    const transaksiHeaders = this.metricHeaders('count', year, 'Transaksi');
    const transaksiTitleSrv = transaksiWs.getCell(1, 1);
    transaksiTitleSrv.value = 'Service (SRV)';
    transaksiTitleSrv.font = { bold: true };
    const transaksiTitleSls = transaksiWs.getCell(1, 9);
    transaksiTitleSls.value = 'Sparepart (SLS)';
    transaksiTitleSls.font = { bold: true };
    this.appendTable(
      transaksiWs,
      2,
      1,
      transaksiHeaders,
      this.buildMetricRows(service.transaksi, 'count'),
      this.buildMetricTotalRow(service.transaksi, 'count'),
    );
    this.appendTable(
      transaksiWs,
      2,
      9,
      transaksiHeaders,
      this.buildMetricRows(sparepart.transaksi, 'count'),
      this.buildMetricTotalRow(sparepart.transaksi, 'count'),
    );

    // 4) Customer (Service 7-col block)
    const customerWs = wb.addWorksheet('Customer');
    const customerHeaders = this.metricHeaders('count', year, 'Customer');
    this.appendTable(
      customerWs,
      1,
      1,
      customerHeaders,
      this.buildMetricRows(service.customer, 'count'),
      this.buildMetricTotalRow(service.customer, 'count'),
    );

    // 5) Shift & Teknisi
    const shiftWs = wb.addWorksheet('Shift & Teknisi');
    let shiftRow = 1;
    const shiftTitle = shiftWs.getCell(shiftRow, 1);
    shiftTitle.value = `Target Shift & Teknisi — ${
      shift?.monthName ?? ''
    } ${year}`.replace(/\s+/g, ' ').trim();
    shiftTitle.font = { bold: true, size: 12 };
    shiftRow += 2;

    const shiftCards = [shift?.cs, shift?.se, shift?.tc].filter(Boolean);
    for (const card of shiftCards) {
      const cardTitle = shiftWs.getCell(shiftRow, 1);
      cardTitle.value = `${card.label ?? ''}${
        card.scope ? ` (${card.scope})` : ''
      }`.trim();
      cardTitle.font = { bold: true };
      shiftRow += 1;
      const cardRows = (card.rows ?? []).map((item: any) => [
        item?.label ?? '',
        item?.monthly ?? 0,
        item?.daily ?? 0,
      ]);
      shiftRow =
        this.appendTable(
          shiftWs,
          shiftRow,
          1,
          ['Komponen', 'Monthly', 'Daily'],
          cardRows,
        ) + 1;
    }

    const achTitle = shiftWs.getCell(shiftRow, 1);
    achTitle.value = 'Pencapaian Teknisi (Ach Teknisi)';
    achTitle.font = { bold: true };
    shiftRow += 1;
    const achRows = (shift?.achTeknisi ?? []).map((row: any) => [
      row?.monthName ??
        INDONESIAN_MONTHS[(Number(row?.month) || 1) - 1] ??
        '',
      row?.doneReady ?? 0,
      row?.target ?? 0,
      row?.capaian ?? null,
    ]);
    const achTotals = shift?.achTeknisiTotals ?? {};
    this.appendTable(
      shiftWs,
      shiftRow,
      1,
      ['Bulan', 'Done + Ready', 'Target', 'Capaian'],
      achRows,
      [
        'Total / Avg',
        achTotals.doneReady ?? 0,
        achTotals.target ?? 0,
        achTotals.capaian ?? null,
      ],
    );

    // 6) Expected
    const expectedWs = wb.addWorksheet('Expected');
    let expectedRow = 1;
    const expectedTitle = expectedWs.getCell(expectedRow, 1);
    expectedTitle.value = `Expected ${year} — ${reportAny?.branchName ?? ''}`.trim();
    expectedTitle.font = { bold: true, size: 12 };
    expectedRow += 2;

    const expectedRows = (expected?.rows ?? []).map((row: any) => [
      row?.monthName ??
        INDONESIAN_MONTHS[(Number(row?.month) || 1) - 1] ??
        '',
      row?.srvOmzet ?? 0,
      row?.srvKontribusi ?? 0,
      row?.slsOmzet ?? 0,
      row?.slsKontribusi ?? 0,
      row?.totalOmzet ?? 0,
    ]);
    const expectedKontribusiSrvTotal = (expected?.rows ?? []).reduce(
      (total: number, row: any) => total + toNumber(row?.srvKontribusi),
      0,
    );
    const expectedKontribusiSlsTotal = (expected?.rows ?? []).reduce(
      (total: number, row: any) => total + toNumber(row?.slsKontribusi),
      0,
    );
    expectedRow = this.appendTable(
      expectedWs,
      expectedRow,
      1,
      [
        'Bulan',
        'Expected Service',
        'Kontribusi SRV',
        'Expected Spare Part',
        'Kontribusi SLS',
        'Total Expected',
      ],
      expectedRows,
      [
        'Total',
        expected?.totalSrvOmzet ?? 0,
        expectedKontribusiSrvTotal,
        expected?.totalSlsOmzet ?? 0,
        expectedKontribusiSlsTotal,
        expected?.totalOmzet ?? 0,
      ],
    );
    expectedRow += 1;
    expectedRow = this.appendKeyValueRow(expectedWs, expectedRow, 1, [
      'Expected Service',
      expected?.totalSrvOmzet ?? 0,
      'Grow',
      expected?.srvGrowPct ?? null,
    ]);
    expectedRow = this.appendKeyValueRow(expectedWs, expectedRow, 1, [
      'Expected Spare Part',
      expected?.totalSlsOmzet ?? 0,
      'Grow',
      expected?.slsGrowPct ?? null,
    ]);
    expectedRow = this.appendKeyValueRow(expectedWs, expectedRow, 1, [
      'Total Expected Combined',
      expected?.totalOmzet ?? 0,
      'Grow',
      expected?.totalGrowPct ?? null,
    ]);
    expectedRow += 1;

    const isGroup =
      Boolean(reportAny?.meta?.isGroup) ||
      (Array.isArray(reportAny?.groupShares) &&
        reportAny.groupShares.length > 0);
    if (isGroup) {
      const porsiTitle = expectedWs.getCell(expectedRow, 1);
      porsiTitle.value = 'Porsi Outlet';
      porsiTitle.font = { bold: true };
      expectedRow += 1;
      const shares = Array.isArray(reportAny?.groupShares)
        ? reportAny.groupShares
        : [];
      const shareRows = shares.map((share: any) => [
        `${share?.branchName ?? share?.branchId ?? ''}${
          share?.branchCode ? ` (${share.branchCode})` : ''
        }`.trim(),
        share?.srvTarget ?? 0,
        share?.slsTarget ?? 0,
        share?.totalTarget ?? 0,
        share?.srvRealisasi ?? 0,
        share?.slsRealisasi ?? 0,
        share?.totalRealisasi ?? 0,
        share?.porsiPct ?? null,
        share?.pencapaian ?? null,
      ]);
      this.appendTable(
        expectedWs,
        expectedRow,
        1,
        [
          'Cabang',
          'Target SRV',
          'Target SLS',
          'Total Target',
          'Realisasi SRV',
          'Realisasi SLS',
          'Total Realisasi',
          'Porsi %',
          'Capaian %',
        ],
        shareRows,
      );
    }

    const buffer = Buffer.from(await wb.xlsx.writeBuffer());
    const slugSource =
      reportAny?.branchCode || reportAny?.branchId || reportAny?.branchName || 'outlet';
    const filename = `target-outlet-${this.slugify(String(slugSource))}-${year}.xlsx`;
    return { buffer, filename };
  }

  private pickConfigValues(
    config?: OutletTargetConfigInputDto | null,
  ): Partial<Record<(typeof CONFIG_FIELDS)[number], number>> {
    const values: Partial<Record<(typeof CONFIG_FIELDS)[number], number>> = {};
    if (!config) return values;
    for (const field of CONFIG_FIELDS) {
      const raw = (config as any)[field];
      if (raw === undefined || raw === null || raw === '') continue;
      const parsed = typeof raw === 'number' ? raw : Number(raw);
      if (Number.isFinite(parsed)) values[field] = parsed;
    }
    return values;
  }

  private evaluateFields(params: {
    rowNumber: number;
    streamRaw: any;
    metricRaw: any;
    month: number | null;
    target: number | null;
    kontribusi: number | null;
  }): { row: ImportPreviewRow; errors: ImportPreviewError[] } {
    const errors: Array<{ field: string; message: string }> = [];
    const streamText = toStringValue(params.streamRaw).toUpperCase();
    const metricText = toStringValue(params.metricRaw).toUpperCase();
    const streamValid =
      streamText === 'SERVICE' || streamText === 'SPAREPART';
    const metricValid =
      metricText === 'OMZET' ||
      metricText === 'TRANSAKSI' ||
      metricText === 'CUSTOMER';

    if (!streamValid) {
      errors.push({
        field: 'stream',
        message: 'Stream harus SERVICE atau SPAREPART',
      });
    }
    if (!metricValid) {
      errors.push({
        field: 'metric',
        message: 'Metrik harus OMZET, TRANSAKSI, atau CUSTOMER',
      });
    }
    if (
      streamValid &&
      metricValid &&
      streamText === 'SPAREPART' &&
      metricText === 'CUSTOMER'
    ) {
      errors.push({
        field: 'metric',
        message: 'Kombinasi SPAREPART + CUSTOMER tidak didukung',
      });
    }
    if (params.month === null || params.month === undefined) {
      errors.push({
        field: 'month',
        message:
          'Bulan harus 1-12 atau nama bulan Indonesia (Januari-Desember)',
      });
    }
    if (params.target === null || params.target === undefined) {
      errors.push({
        field: 'target',
        message: 'Target harus berupa angka >= 0',
      });
    } else if (params.target < 0) {
      errors.push({
        field: 'target',
        message: 'Target harus berupa angka >= 0',
      });
    }
    if (params.kontribusi === null || params.kontribusi === undefined) {
      errors.push({
        field: 'kontribusi',
        message: 'Kontribusi harus berupa angka 0-100',
      });
    } else if (params.kontribusi < 0 || params.kontribusi > 100) {
      errors.push({
        field: 'kontribusi',
        message: 'Kontribusi harus berada di antara 0 dan 100',
      });
    }

    const row: ImportPreviewRow = {
      rowNumber: params.rowNumber,
      stream: streamValid ? (streamText as OutletTargetStream) : null,
      metric: metricValid ? (metricText as OutletTargetMetric) : null,
      month: params.month,
      target: params.target,
      kontribusi: params.kontribusi,
      valid: errors.length === 0,
      errors: errors.map((error) => error.message),
    };

    return {
      row,
      errors: errors.map((error) => ({
        rowNumber: params.rowNumber,
        field: error.field,
        message: error.message,
      })),
    };
  }

  private findOrbitHeader(ws: any): {
    headerRow: number;
    columns: {
      stream: number;
      metric: number;
      month: number;
      target: number;
      kontribusi: number;
    };
  } | null {
    const maxRow = Math.min(Number(ws?.rowCount) || 0, 20);
    const maxCol = Math.max(Number(ws?.columnCount) || 0, 15);

    for (let row = 1; row <= maxRow; row += 1) {
      let stream: number | undefined;
      let metric: number | undefined;
      let month: number | undefined;
      let target: number | undefined;
      let kontribusi: number | undefined;

      for (let col = 1; col <= maxCol; col += 1) {
        const header = normalizeHeader(ws.getCell(row, col).value);
        if (!header) continue;
        if (header === 'stream' && stream === undefined) stream = col;
        else if (
          (header === 'metrik' || header === 'metric') &&
          metric === undefined
        ) {
          metric = col;
        } else if (
          (header === 'bulan' || header === 'month') &&
          month === undefined
        ) {
          month = col;
        } else if (header === 'target' && target === undefined) {
          target = col;
        } else if (header.includes('kontribusi') && kontribusi === undefined) {
          kontribusi = col;
        }
      }

      if (
        stream !== undefined &&
        metric !== undefined &&
        month !== undefined &&
        target !== undefined &&
        kontribusi !== undefined
      ) {
        return {
          headerRow: row,
          columns: { stream, metric, month, target, kontribusi },
        };
      }
    }
    return null;
  }

  private findOrbitSheet(wb: any): {
    worksheet: any;
    headerRow: number;
    columns: {
      stream: number;
      metric: number;
      month: number;
      target: number;
      kontribusi: number;
    };
  } | null {
    const named = wb.getWorksheet('Target & Kontribusi');
    if (named) {
      const header = this.findOrbitHeader(named);
      if (header) return { worksheet: named, ...header };
    }
    for (const ws of wb.worksheets ?? []) {
      const header = this.findOrbitHeader(ws);
      if (header) return { worksheet: ws, ...header };
    }
    return null;
  }

  private findGoogleSheet(wb: any): any | null {
    for (const ws of wb.worksheets ?? []) {
      const maxRow = Number(ws?.rowCount) || 0;
      let sawOmzetHeader = false;
      for (let row = 1; row <= maxRow; row += 1) {
        const labels = [
          normalizeLabel(ws.getCell(row, 1).value),
          normalizeLabel(ws.getCell(row, 21).value),
        ];
        for (const label of labels) {
          if (/^target\s+\d{4}$/.test(label)) return ws;
          if (label === 'omzet') sawOmzetHeader = true;
        }
        if (
          sawOmzetHeader &&
          normalizeLabel(ws.getCell(row, 2).value) === 'januari'
        ) {
          return ws;
        }
      }
    }
    return null;
  }

  private parseOrbitSheet(
    ws: any,
    headerRow: number,
    columns: {
      stream: number;
      metric: number;
      month: number;
      target: number;
      kontribusi: number;
    },
  ): ParsedRowsResult {
    const result: ParsedRowsResult = { rows: [], errors: [] };
    const maxRow = Number(ws?.rowCount) || 0;

    for (let row = headerRow + 1; row <= maxRow; row += 1) {
      const streamCell = ws.getCell(row, columns.stream).value;
      const metricCell = ws.getCell(row, columns.metric).value;
      const monthCell = ws.getCell(row, columns.month).value;
      const targetCell = ws.getCell(row, columns.target).value;
      const kontribusiCell = ws.getCell(row, columns.kontribusi).value;

      if (
        !toStringValue(streamCell) &&
        !toStringValue(metricCell) &&
        !toStringValue(monthCell) &&
        !toStringValue(targetCell) &&
        !toStringValue(kontribusiCell)
      ) {
        continue;
      }

      const evaluated = this.evaluateFields({
        rowNumber: row,
        streamRaw: streamCell,
        metricRaw: metricCell,
        month: parseMonthValue(monthCell),
        target: parseTargetValue(targetCell),
        kontribusi: parseKontribusiOrbitValue(kontribusiCell),
      });
      result.rows.push(evaluated.row);
      result.errors.push(...evaluated.errors);
    }

    return result;
  }

  private readGoogleMonthCells(
    ws: any,
    row: number,
    startCol: number,
  ): any[] {
    return Array.from({ length: 12 }, (_, index) =>
      ws.getCell(row, startCol + index).value,
    );
  }

  private parseGoogleSheet(ws: any, year: number): ParsedRowsResult {
    const srvSections: Partial<Record<OutletTargetMetric, GoogleSection>> = {};
    const slsSections: Partial<Record<'OMZET' | 'TRANSAKSI', GoogleSection>> =
      {};
    let currentSrvMetric: OutletTargetMetric | null = null;
    let currentSlsMetric: 'OMZET' | 'TRANSAKSI' | null = null;

    const ensureSrv = (metric: OutletTargetMetric): GoogleSection => {
      const existing = srvSections[metric];
      if (existing) return existing;
      const created: GoogleSection = {};
      srvSections[metric] = created;
      return created;
    };

    const ensureSls = (
      metric: 'OMZET' | 'TRANSAKSI',
    ): GoogleSection => {
      const existing = slsSections[metric];
      if (existing) return existing;
      const created: GoogleSection = {};
      slsSections[metric] = created;
      return created;
    };

    const maxRow = Number(ws?.rowCount) || 0;
    for (let row = 1; row <= maxRow; row += 1) {
      const srvLabel = normalizeLabel(ws.getCell(row, 1).value);
      const srvMetric = metricFromLabel(srvLabel);
      if (srvMetric) {
        currentSrvMetric = srvMetric;
      } else if (srvLabel === 'kontribusi' && currentSrvMetric) {
        const section = ensureSrv(currentSrvMetric);
        if (!section.kontribusiValues) {
          section.kontribusiRow = row;
          section.kontribusiValues = this.readGoogleMonthCells(ws, row, 2);
        }
      } else {
        const targetMatch = /^target\s+(\d{4})$/.exec(srvLabel);
        if (
          targetMatch &&
          currentSrvMetric &&
          Number(targetMatch[1]) === year
        ) {
          const section = ensureSrv(currentSrvMetric);
          if (!section.targetValues) {
            section.targetRow = row;
            section.targetValues = this.readGoogleMonthCells(ws, row, 2);
          }
        }
      }

      const slsLabel = normalizeLabel(ws.getCell(row, 21).value);
      const slsMetric = metricFromSlsLabel(slsLabel);
      if (slsMetric) {
        currentSlsMetric = slsMetric;
      } else if (slsLabel === 'kontribusi' && currentSlsMetric) {
        const section = ensureSls(currentSlsMetric);
        if (!section.kontribusiValues) {
          section.kontribusiRow = row;
          section.kontribusiValues = this.readGoogleMonthCells(ws, row, 22);
        }
      } else {
        const targetMatch = /^target\s+(\d{4})$/.exec(slsLabel);
        if (
          targetMatch &&
          currentSlsMetric &&
          Number(targetMatch[1]) === year
        ) {
          const section = ensureSls(currentSlsMetric);
          if (!section.targetValues) {
            section.targetRow = row;
            section.targetValues = this.readGoogleMonthCells(ws, row, 22);
          }
        }
      }
    }

    const result: ParsedRowsResult = { rows: [], errors: [] };

    const appendSection = (
      stream: OutletTargetStream,
      metric: OutletTargetMetric,
      section: GoogleSection,
    ): void => {
      const rowNumber = section.targetRow ?? section.kontribusiRow ?? 1;
      for (let index = 0; index < 12; index += 1) {
        const evaluated = this.evaluateFields({
          rowNumber,
          streamRaw: stream,
          metricRaw: metric,
          month: index + 1,
          target: parseTargetValue(section.targetValues?.[index]),
          kontribusi: parseKontribusiGoogleValue(
            section.kontribusiValues?.[index],
          ),
        });
        result.rows.push(evaluated.row);
        result.errors.push(...evaluated.errors);
      }
    };

    const srvOrder: OutletTargetMetric[] = [
      'OMZET',
      'TRANSAKSI',
      'CUSTOMER',
    ];
    for (const metric of srvOrder) {
      const section = srvSections[metric];
      if (section) appendSection('SERVICE', metric, section);
    }

    const slsOrder: Array<'OMZET' | 'TRANSAKSI'> = ['OMZET', 'TRANSAKSI'];
    for (const metric of slsOrder) {
      const section = slsSections[metric];
      if (section) appendSection('SPAREPART', metric, section);
    }

    if (result.rows.length === 0) {
      throw new BadRequestException(
        `Tidak ditemukan baris Target ${year} dan Kontribusi pada file Google Sheet`,
      );
    }

    return result;
  }

  private metricHeaders(
    kind: 'omzet' | 'count',
    year: number,
    label: string,
  ): string[] {
    if (kind === 'omzet') {
      return [
        'Bulan',
        `${label} ${year - 1}`,
        'Kontribusi',
        `Target ${year}`,
        'Realisasi',
        'Pencapaian',
        'Grow',
        'VoT',
        '% VoT',
        'Compare VoT',
      ];
    }
    return [
      'Bulan',
      `${label} ${year - 1}`,
      'Kontribusi',
      `Target ${year}`,
      'Realisasi',
      'Pencapaian',
      'Grow',
    ];
  }

  private buildMetricRows(
    dataset: any,
    kind: 'omzet' | 'count',
  ): any[][] {
    const months = Array.isArray(dataset?.months) ? dataset.months : [];
    return months.map((month: any) => {
      const monthName =
        month?.monthName ??
        INDONESIAN_MONTHS[(Number(month?.month) || 1) - 1] ??
        '';
      if (kind === 'omzet') {
        return [
          monthName,
          month?.prev ?? 0,
          month?.kontribusi ?? 0,
          month?.target ?? 0,
          month?.realisasi ?? 0,
          month?.pencapaian ?? null,
          month?.grow ?? null,
          month?.vot ?? null,
          month?.pctVot ?? null,
          month?.compareVot ?? null,
        ];
      }
      return [
        monthName,
        month?.prev ?? 0,
        month?.kontribusi ?? 0,
        month?.target ?? 0,
        month?.realisasi ?? 0,
        month?.pencapaian ?? null,
        month?.grow ?? null,
      ];
    });
  }

  private buildMetricTotalRow(
    dataset: any,
    kind: 'omzet' | 'count',
  ): any[] {
    const ytd = dataset?.ytd ?? {};
    const months = Array.isArray(dataset?.months) ? dataset.months : [];
    const kontribusiTotal =
      dataset?.runRate?.kontribusiTotal ??
      months.reduce(
        (total: number, month: any) => total + toNumber(month?.kontribusi),
        0,
      );
    if (kind === 'omzet') {
      return [
        'YTD Total',
        ytd.prev ?? 0,
        kontribusiTotal,
        ytd.target ?? 0,
        ytd.realisasi ?? 0,
        ytd.pencapaian ?? null,
        ytd.grow ?? null,
        '-',
        '-',
        '-',
      ];
    }
    return [
      'YTD Total',
      ytd.prev ?? 0,
      kontribusiTotal,
      ytd.target ?? 0,
      ytd.realisasi ?? 0,
      ytd.pencapaian ?? null,
      ytd.grow ?? null,
    ];
  }

  private cellDisplay(value: any): any {
    if (value === null || value === undefined) return '-';
    if (typeof value === 'number' && !Number.isFinite(value)) return '-';
    return value;
  }

  private appendTable(
    ws: any,
    startRow: number,
    startCol: number,
    headers: string[],
    rows: any[][],
    totalRow?: any[],
  ): number {
    headers.forEach((header, index) => {
      const cell = ws.getCell(startRow, startCol + index);
      cell.value = header;
      cell.font = { bold: true };
    });

    rows.forEach((row, rowIndex) => {
      row.forEach((value, colIndex) => {
        ws.getCell(startRow + 1 + rowIndex, startCol + colIndex).value =
          this.cellDisplay(value);
      });
    });

    let nextRow = startRow + 1 + rows.length;
    if (totalRow) {
      totalRow.forEach((value, colIndex) => {
        const cell = ws.getCell(nextRow, startCol + colIndex);
        cell.value = this.cellDisplay(value);
        cell.font = { bold: true };
      });
      nextRow += 1;
    }
    return nextRow;
  }

  private appendKeyValueRow(
    ws: any,
    row: number,
    startCol: number,
    values: any[],
  ): number {
    values.forEach((value, index) => {
      const cell = ws.getCell(row, startCol + index);
      cell.value = this.cellDisplay(value);
      if (index === 0) cell.font = { bold: true };
    });
    return row + 1;
  }

  private slugify(value: string): string {
    const slug = value
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '');
    return slug || 'outlet';
  }
}
