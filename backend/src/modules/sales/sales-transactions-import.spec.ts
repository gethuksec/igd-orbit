/**
 * Transaction import specs (IGDERP transaction import v2):
 * - util: mrg strip, date parse, payment map, reference-file parse + grouping keys
 * - template: visible Master Data sheet (Outlet/Gudang/CoA), no CATATAN
 * - preview: multi-line grouping, retur/service skip, strict barcode/customer,
 *   CoA resolve (code + "CODE - Name", blank ok, unknown errors)
 * - confirm: detail-required, duplicate skip, deposit bypass + CoA journal override
 */
import { SalesTransactionsService } from './sales-transactions.service';
import {
  stripMrg,
  parseImportDate,
  mapPaymentMethod,
  parseTransactionImportBuffer,
  buildTransactionImportTemplate,
} from '../../shared/utils/transaction-import-template';

const ExcelJS = require('exceljs');

async function xlsx(headers: string[], rows: any[][]): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Rekap Penjualan');
  ws.addRow(headers);
  for (const r of rows) ws.addRow(r);
  return (await wb.xlsx.writeBuffer()) as Buffer;
}

const H = [
  'Outlet', 'Gudang', 'No Faktur', 'Tanggal Faktur', 'Kode Pelanggan', 'Barcode',
  'Jumlah', '@Harga', 'Jenis Pembayaran 1', 'Kas/Bank Pembayaran 1', 'Nominal Pembayaran 1',
  'Jenis Pembayaran 2', 'Nominal Pembayaran 2', 'Kode CoA', 'Tipe Penjualan', 'Status', 'Total Faktur Retur', 'Sales',
];

describe('transaction-import-template util', () => {
  it('strips mrg prefixes', () => {
    expect(stripMrg('mrg 114000.0')).toBe(114000);
    expect(stripMrg('mrg 0.0')).toBe(0);
    expect(stripMrg(114000)).toBe(114000);
    expect(stripMrg(null)).toBeNull();
  });

  it('parses 05-Dec-2026 dates', () => {
    expect(parseImportDate('05-Dec-2026')).toBe('2026-12-05');
    expect(parseImportDate('bogus')).toBeNull();
  });

  it('maps payment methods', () => {
    expect(mapPaymentMethod('Bayar Tunai')).toBe('cash');
    expect(mapPaymentMethod('Deposit Pelanggan')).toBe('deposit');
    expect(mapPaymentMethod('QRIS')).toBe('e-wallet');
    expect(mapPaymentMethod('Bank Transfer')).toBe('transfer');
  });

  it('parses the reference layout (lenient, ignores extras)', async () => {
    const buf = await xlsx(
      [...H, 'Ekspedisi', 'Keterangan'],
      [['IGD Kalisat - Spare Part', 'IGD Kalisat - Spare Part', 'J1226-0933', '05-Dec-2026', 'B6ZFLW483', '1759115867052', 1, 100000, 'Deposit Pelanggan', null, 114000, null, 0, '', 'Member', 'Ditutup', 0, 'SISKA', null, null]],
    );
    const rows = await parseTransactionImportBuffer(buf);
    expect(rows).toHaveLength(1);
    expect(rows[0].values.noFaktur).toBe('J1226-0933');
    expect(rows[0].values.barcode).toBe('1759115867052');
  });

  it('builds a template with visible Master Data + no CATATAN (v2)', async () => {
    const buf = await buildTransactionImportTemplate({ outlets: ['O1'], warehouses: ['W1'], coas: ['1101-001 - Kas Toko'] });
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buf as any);
    const names = wb.worksheets.map((w: any) => w.name);
    expect(names).toEqual(expect.arrayContaining(['Data Transaksi', 'Master Data']));
    expect(names).not.toContain('CATATAN');
    expect(names).not.toContain('_OUTLET');
    const md = wb.worksheets.find((w: any) => w.name === 'Master Data');
    const head = md.getRow(1).values as any[];
    expect(head.join(' ')).toMatch(/COA/);
  });
});

describe('SalesTransactionsService.previewTransactionImport', () => {
  const branch = { id: 'b1', name: 'IGD Kalisat - Spare Part' };
  const warehouse = { id: 'w1', name: 'IGD Kalisat - Spare Part', outletId: 'b1' };
  const customer = { id: 'c1', customerCode: 'B6ZFLW483', name: 'WALI CELL' };
  const product = { id: 'p1', barcode: '1759115867052', name: 'LCD', sku: 'SKU1' };

  const makeService = (over: Record<string, any> = {}) => {
    const coa = { id: 'coa-1', code: '1101-001', name: 'Kas Toko' };
    const prisma: any = {
      customer: { findMany: jest.fn().mockResolvedValue(over.customers ?? [customer]) },
      product: { findMany: jest.fn().mockResolvedValue(over.products ?? [product]) },
      branch: { findMany: jest.fn().mockResolvedValue([branch]) },
      warehouse: { findMany: jest.fn().mockResolvedValue([warehouse]) },
      chartOfAccount: { findMany: jest.fn().mockResolvedValue(over.coas ?? [coa]) },
      salesTransaction: { findMany: jest.fn().mockResolvedValue(over.existing ?? []), findUnique: jest.fn().mockResolvedValue(null) },
    };
    return new SalesTransactionsService(prisma, {} as any, {} as any);
  };

  it('groups multi-line invoices (mrg second row) into one transaction', async () => {
    const buf = await xlsx(H, [
      ['IGD Kalisat - Spare Part', 'IGD Kalisat - Spare Part', 'J1226-0933', '05-Dec-2026', 'B6ZFLW483', '1759115867052', 1, 100000, 'Deposit Pelanggan', null, 114000, null, 0, '', 'Member', 'Ditutup', 0, 'SISKA'],
      ['IGD Kalisat - Spare Part', 'IGD Kalisat - Spare Part', 'J1226-0933', '05-Dec-2026', 'B6ZFLW483', '1759115867052', 1, 14000, 'mrg Deposit Pelanggan', null, 'mrg 114000.0', null, 'mrg 0.0', '', 'Member', 'Ditutup', 'mrg 0', 'SISKA'],
    ]);
    const service = makeService();
    const res = await service.previewTransactionImport(buf);
    expect(res.rows).toHaveLength(1);
    expect(res.validCount).toBe(1);
    expect(res.rows[0].preview.itemCount).toBe(2);
    expect(res.rows[0].preview.paymentMethod).toBe('deposit');
  });

  it('skips retur + service as skipped (never errors)', async () => {
    const buf = await xlsx(H, [
      ['IGD Kalisat - Spare Part', 'IGD Kalisat - Spare Part', 'J1226-1056', '05-Dec-2026', 'B6ZFLW483', '1759115867052', 1, 95000, 'Bayar Tunai', 'Meilanie', 350000, null, 0, '', 'Member', 'Retur Sebagian', 122000, 'SISKA'],
      ['IGD Kalisat - Spare Part', 'IGD Kalisat - Spare Part', 'J1226-0963', '05-Dec-2026', 'B6ZFLW483', '1759115867052', 1, 12000, 'Bayar Tunai', 'Siska', 17000, null, 0, '', 'Service', 'Ditutup', 0, 'SISKA'],
    ]);
    const service = makeService();
    const res = await service.previewTransactionImport(buf);
    expect(res.skippedRetur).toBe(1);
    expect(res.skippedService).toBe(1);
    expect(res.validCount).toBe(0);
    expect(res.errorCount).toBe(0);
  });

  it('flags unknown barcode + unknown customer strictly', async () => {
    const buf = await xlsx(H, [
      ['IGD Kalisat - Spare Part', 'IGD Kalisat - Spare Part', 'J1', '05-Dec-2026', 'NOPE', '1759115867052', 1, 1000, 'Bayar Tunai', 'Siska', 1000, null, 0, '', 'Member', 'Ditutup', 0, 'SISKA'],
      ['IGD Kalisat - Spare Part', 'IGD Kalisat - Spare Part', 'J2', '05-Dec-2026', 'B6ZFLW483', 'NOPE-BARCODE', 1, 1000, 'Bayar Tunai', 'Siska', 1000, null, 0, '', 'Member', 'Ditutup', 0, 'SISKA'],
    ]);
    const service = makeService();
    const res = await service.previewTransactionImport(buf);
    expect(res.errorCount).toBe(2);
    expect(res.rows[0].errors.join(' ')).toMatch(/Kode Pelanggan/);
    expect(res.rows[1].errors.join(' ')).toMatch(/Barcode/);
  });

  it('resolves Kode CoA by code and display format, blank ok, unknown errors', async () => {
    const buf = await xlsx(H, [
      ['IGD Kalisat - Spare Part', 'IGD Kalisat - Spare Part', 'J10', '05-Dec-2026', 'B6ZFLW483', '1759115867052', 1, 1000, 'Bayar Tunai', 'Siska', 1000, null, 0, '1101-001', 'Member', 'Ditutup', 0, 'SISKA'],
      ['IGD Kalisat - Spare Part', 'IGD Kalisat - Spare Part', 'J11', '05-Dec-2026', 'B6ZFLW483', '1759115867052', 1, 1000, 'Bayar Tunai', 'Siska', 1000, null, 0, '1101-001 - Kas Toko', 'Member', 'Ditutup', 0, 'SISKA'],
      ['IGD Kalisat - Spare Part', 'IGD Kalisat - Spare Part', 'J12', '05-Dec-2026', 'B6ZFLW483', '1759115867052', 1, 1000, 'Bayar Tunai', 'Siska', 1000, null, 0, '', 'Member', 'Ditutup', 0, 'SISKA'],
      ['IGD Kalisat - Spare Part', 'IGD Kalisat - Spare Part', 'J13', '05-Dec-2026', 'B6ZFLW483', '1759115867052', 1, 1000, 'Bayar Tunai', 'Siska', 1000, null, 0, '9999', 'Member', 'Ditutup', 0, 'SISKA'],
    ]);
    const service = makeService();
    const res = await service.previewTransactionImport(buf);
    const byNo: any = Object.fromEntries(res.rows.map((r: any) => [r.transactionNumber, r]));
    expect(byNo.J10.errors).toHaveLength(0);
    expect(byNo.J10.preview.coaId).toBe('coa-1');
    expect(byNo.J11.errors).toHaveLength(0);
    expect(byNo.J11.preview.coaId).toBe('coa-1');
    expect(byNo.J12.errors).toHaveLength(0);
    expect(byNo.J12.preview.coaId).toBeNull();
    expect(byNo.J13.errors.join(' ')).toMatch(/Kode CoA/);
  });
});

describe('SalesTransactionsService.confirmTransactionImport', () => {
  it('skips identity-only rows, delegates detail rows to create() with bypass flags', async () => {
    const prisma: any = {
      salesTransaction: { findUnique: jest.fn().mockResolvedValue(null) },
    };
    const service = new SalesTransactionsService(prisma, {} as any, {} as any);
    const spy = jest.spyOn(service, 'create').mockResolvedValue({ id: 't1' } as any);

    const res = await service.confirmTransactionImport(
      {
        fileName: 'rekap.xlsx',
        rows: [
          { rowNumbers: [2], transactionNumber: 'J-LEGACY' } as any,
          {
            rowNumbers: [3, 4], transactionNumber: 'J1226-0933',
            detail: {
              branchId: 'b1', warehouseId: 'w1', customerId: 'c1', invoiceDate: '2026-12-05',
              paymentMethod: 'deposit', nominal1: 114000, kas1: null, coaId: 'coa-1', coaCode: '1101-001',
              items: [{ productId: 'p1', quantity: 1, unitPrice: 100000 }],
            },
          } as any,
        ],
        duplicateMode: 'skip',
        bypassDepositBalance: true,
      },
      'user-1',
      ['SUPERADMIN'],
    );
    expect(res.skipped).toBe(1);
    expect(res.created).toBe(1);
    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy.mock.calls[0][4]).toEqual(expect.objectContaining({
      bypassDepositBalance: true,
      bypassStockCheck: true,
      transactionNumberOverride: 'J1226-0933',
      paymentAccountId: 'coa-1',
    }));
  });

  it('duplicate No Faktur is skipped in skip mode', async () => {
    const prisma: any = {
      salesTransaction: { findUnique: jest.fn().mockResolvedValue({ id: 'old' }) },
    };
    const service = new SalesTransactionsService(prisma, {} as any, {} as any);
    const spy = jest.spyOn(service, 'create').mockResolvedValue({ id: 't1' } as any);
    const res = await service.confirmTransactionImport(
      {
        fileName: 'rekap.xlsx',
        rows: [{ rowNumbers: [2], transactionNumber: 'J-DUP', detail: { branchId: 'b1', customerId: 'c1', items: [{ productId: 'p1', quantity: 1, unitPrice: 1 }] } } as any],
        duplicateMode: 'skip',
      },
      'user-1',
      [],
    );
    expect(res.skipped).toBe(1);
    expect(spy).not.toHaveBeenCalled();
  });
});
