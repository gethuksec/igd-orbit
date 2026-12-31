import { Test, TestingModule } from '@nestjs/testing';
import {
  ForbiddenException,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { Decimal } from '@prisma/client/runtime/library';
import { PrismaService } from '../../shared/services/prisma.service';
import { SalesReportDetailService } from './sales-report-detail.service';

const d = (value: number) => new Decimal(value);

describe('SalesReportDetailService', () => {
  let service: SalesReportDetailService;
  let prisma: { [k: string]: any };

  const staffUser = { roles: ['CS'], branchIds: ['branch-1'] };
  const globalUser = { roles: ['SUPERADMIN'], branchIds: [] };

  const transactionFixture = (overrides: any = {}) => ({
    id: 'tx-1',
    transactionNumber: 'INV-001',
    transactionType: 'pos',
    branchId: 'branch-1',
    warehouseId: 'wh-1',
    status: 'completed',
    paymentStatus: 'partial',
    invoiceDate: new Date('2026-01-10T00:00:00.000Z'),
    dueDate: null,
    createdAt: new Date('2026-01-09T00:00:00.000Z'),
    receiptNotes: 'catatan penting',
    internalNotes: 'internal',
    subtotal: d(200000),
    discountAmount: d(10000),
    taxAmount: d(21000),
    total: d(211000),
    salesPersonId: 'sp-1',
    paymentTermId: 'pt-1',
    branch: {
      id: 'branch-1',
      name: 'Cabang Jember',
      phone: '0331-123',
      address: 'Jl. Merdeka',
    },
    customer: {
      id: 'cust-1',
      name: 'Budi Santoso',
      phone: '081234',
      address: 'Jl. Pelanggan',
    },
    cashier: { id: 'cashier-1', fullName: 'Rina Kasir' },
    items: [
      {
        id: 'item-1',
        productId: 'prod-1',
        productName: 'LCD iPhone',
        productSku: 'SKU-LCD',
        quantity: d(2),
        unitPrice: d(100000),
        discountAmount: d(5000),
        subtotal: d(195000),
        product: {
          id: 'prod-1',
          name: 'LCD iPhone',
          sku: 'SKU-LCD',
          barcode: '899123',
          costPrice: d(50000),
          unit: { name: 'PCS' },
        },
      },
    ],
    payments: [
      {
        id: 'pay-1',
        paymentMethod: 'cash',
        amount: d(100000),
        status: 'completed',
        paidAt: new Date('2026-01-10T01:00:00.000Z'),
      },
      {
        id: 'pay-pending',
        paymentMethod: 'credit',
        amount: d(111000),
        status: 'pending',
        paidAt: null,
      },
    ],
    ...overrides,
  });

  beforeEach(async () => {
    prisma = {
      salesTransaction: { findUnique: jest.fn() },
      aRPayment: {
        findMany: jest.fn().mockResolvedValue([]),
        findUnique: jest.fn(),
      },
      salesReturn: {
        findMany: jest.fn().mockResolvedValue([]),
        findUnique: jest.fn(),
      },
      user: { findUnique: jest.fn().mockResolvedValue(null) },
      paymentTerm: { findUnique: jest.fn().mockResolvedValue(null) },
      stockMovement: { findMany: jest.fn().mockResolvedValue([]) },
      expedition: {
        findUnique: jest.fn().mockResolvedValue(null),
        findFirst: jest.fn().mockResolvedValue(null),
      },
      journalEntry: {
        findUnique: jest.fn(),
        findMany: jest.fn().mockResolvedValue([]),
      },
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        SalesReportDetailService,
        { provide: PrismaService, useValue: prisma },
      ],
    }).compile();

    service = module.get(SalesReportDetailService);
  });

  afterEach(() => jest.clearAllMocks());

  describe('access guards', () => {
    it('assertInvoiceAccess throws NotFound when transaction is missing', async () => {
      prisma.salesTransaction.findUnique.mockResolvedValue(null);

      await expect(
        service.assertInvoiceAccess('missing', staffUser),
      ).rejects.toThrow(NotFoundException);
    });

    it('assertInvoiceAccess throws Forbidden for out-of-branch staff', async () => {
      prisma.salesTransaction.findUnique.mockResolvedValue({
        id: 'tx-1',
        branchId: 'branch-2',
      });

      await expect(
        service.assertInvoiceAccess('tx-1', staffUser),
      ).rejects.toThrow(ForbiddenException);
    });

    it('assertInvoiceAccess allows global roles and fails closed for users without branchIds scope', async () => {
      prisma.salesTransaction.findUnique.mockResolvedValue({
        id: 'tx-1',
        branchId: 'branch-2',
      });

      await expect(
        service.assertInvoiceAccess('tx-1', globalUser),
      ).resolves.toBeUndefined();

      await expect(
        service.assertInvoiceAccess('tx-1', { roles: ['CS'] }),
      ).rejects.toThrow(ForbiddenException);
    });

    it('assertJournalAccess throws Forbidden when linked invoice branch is outside scope', async () => {
      prisma.journalEntry.findUnique.mockResolvedValue({
        id: 'je-1',
        referenceType: 'sales_transaction',
        referenceId: 'tx-2',
        lines: [{ branchId: 'branch-1' }],
      });
      prisma.salesTransaction.findUnique.mockResolvedValue({
        id: 'tx-2',
        transactionNumber: 'INV-002',
        total: d(50000),
        branchId: 'branch-2',
        branch: { name: 'Cabang B' },
      });

      await expect(
        service.assertJournalAccess('je-1', staffUser),
      ).rejects.toThrow(ForbiddenException);
    });
  });

  describe('getInvoiceDetail', () => {
    it('returns invoice detail and aggregates completed Payment + ARPayment rows', async () => {
      prisma.salesTransaction.findUnique.mockResolvedValue(
        transactionFixture(),
      );
      prisma.user.findUnique.mockResolvedValue({ fullName: 'Andi Sales' });
      prisma.paymentTerm.findUnique.mockResolvedValue({ name: 'Tempo 30' });
      prisma.aRPayment.findMany.mockResolvedValue([
        {
          id: 'arp-1',
          invoiceId: 'tx-1',
          paymentMethod: 'transfer',
          amount: d(111000),
          paymentDate: new Date('2026-01-15T00:00:00.000Z'),
        },
      ]);

      const result = await service.getInvoiceDetail('tx-1', staffUser);

      expect(result).toMatchObject({
        id: 'tx-1',
        invoiceNumber: 'INV-001',
        date: '2026-01-10T00:00:00.000Z',
        dueDate: null,
        status: 'completed',
        paymentStatus: 'partial',
        transactionType: 'pos',
        branch: {
          id: 'branch-1',
          name: 'Cabang Jember',
          phone: '0331-123',
          address: 'Jl. Merdeka',
          printHeaderTitle: null,
          printHeaderSubtitle: null,
          printLogoContentUrl: null,
        },
        warehouseId: 'wh-1',
        customer: {
          id: 'cust-1',
          name: 'Budi Santoso',
          phone: '081234',
          address: 'Jl. Pelanggan',
        },
        salesPersonName: 'Andi Sales',
        cashierName: 'Rina Kasir',
        paymentTermName: 'Tempo 30',
        shippingBearer: null,
        notes: 'catatan penting',
        totalQty: 2,
        subtotal: 200000,
        discountAmount: 10000,
        taxAmount: 21000,
        totalFaktur: 211000,
        totalTerbayar: 211000,
      });

      expect(result.items).toEqual([
        {
          id: 'item-1',
          productId: 'prod-1',
          barcode: '899123',
          sku: 'SKU-LCD',
          productName: 'LCD iPhone',
          unitName: 'PCS',
          quantity: 2,
          unitPrice: 100000,
          discountAmount: 5000,
          subtotal: 195000,
        },
      ]);

      expect(result.payments).toEqual([
        {
          id: 'pay-1',
          label: 'Bayar Tunai',
          method: 'cash',
          amount: 100000,
          paidAt: '2026-01-10T01:00:00.000Z',
        },
        {
          id: 'arp-1',
          label: 'Pelunasan Piutang (Transfer)',
          method: 'transfer',
          amount: 111000,
          paidAt: '2026-01-15T00:00:00.000Z',
        },
      ]);

      expect(prisma.aRPayment.findMany).toHaveBeenCalledWith(
        expect.objectContaining({ where: { invoiceId: 'tx-1' } }),
      );
      expect(prisma.user.findUnique).toHaveBeenCalledWith({
        where: { id: 'sp-1' },
        select: { fullName: true },
      });
      expect(prisma.paymentTerm.findUnique).toHaveBeenCalledWith({
        where: { id: 'pt-1' },
        select: { name: true },
      });
    });

    it('serializes branch print branding and signed logo URL in invoice detail', async () => {
      prisma.salesTransaction.findUnique.mockResolvedValue(
        transactionFixture({
          branch: {
            id: 'branch-1',
            name: 'Cabang Jember',
            phone: '0331-123',
            address: 'Jl. Merdeka',
            printLogoPath: '/uploads/branch-logos/branch-1.png',
            printHeaderTitle: 'IGD Ponsel Jember',
            printHeaderSubtitle: 'by: IGD Service Center',
          },
        }),
      );

      const result = await service.getInvoiceDetail('tx-1', staffUser);

      expect(result.branch).toMatchObject({
        id: 'branch-1',
        name: 'Cabang Jember',
        phone: '0331-123',
        address: 'Jl. Merdeka',
        printHeaderTitle: 'IGD Ponsel Jember',
        printHeaderSubtitle: 'by: IGD Service Center',
        printLogoContentUrl: expect.stringMatching(
          /^\/api\/v1\/files\/branch-logo\/branch-1\?token=/,
        ),
      });
      expect(result.branch).not.toHaveProperty('printLogoPath');
      expect(prisma.salesTransaction.findUnique).toHaveBeenCalledWith(
        expect.objectContaining({
          include: expect.objectContaining({
            branch: expect.objectContaining({
              select: expect.objectContaining({
                printLogoPath: true,
                printHeaderTitle: true,
                printHeaderSubtitle: true,
              }),
            }),
          }),
        }),
      );
    });

    it('returns return-summary metadata when returns exist', async () => {
      prisma.salesTransaction.findUnique.mockResolvedValue(
        transactionFixture({ status: 'retur', paymentStatus: 'refunded' }),
      );
      prisma.salesReturn.findMany.mockResolvedValue([
        {
          id: 'ret-1',
          returnNumber: 'RET-20260115-000001',
          createdAt: new Date('2026-01-15T02:00:00.000Z'),
          refundAmount: d(211000),
          settlementType: 'cash',
        },
      ]);

      const result = await service.getInvoiceDetail('tx-1', staffUser);

      expect(prisma.salesReturn.findMany).toHaveBeenCalledWith({
        where: { transactionId: 'tx-1' },
        orderBy: { createdAt: 'asc' },
      });
      expect(result).toMatchObject({
        status: 'retur',
        returns: [
          {
            id: 'ret-1',
            returnNumber: 'RET-20260115-000001',
            createdAt: '2026-01-15T02:00:00.000Z',
            totalReturned: 211000,
            refundAmount: 211000,
            settlementType: 'cash',
          },
        ],
      });
    });

    it('formats Indonesian payment method labels cleanly', async () => {
      const methods = [
        'cash',
        'transfer',
        'card',
        'e-wallet',
        'deposit',
        'credit',
      ];
      prisma.salesTransaction.findUnique.mockResolvedValue(
        transactionFixture({
          payments: methods.map((method, index) => ({
            id: `pay-${index}`,
            paymentMethod: method,
            amount: d(1000),
            status: 'completed',
            paidAt: new Date('2026-01-10T01:00:00.000Z'),
          })),
        }),
      );

      const result = await service.getInvoiceDetail('tx-1', staffUser);

      expect(result.payments.map((payment: any) => payment.label)).toEqual([
        'Bayar Tunai',
        'Transfer',
        'Kartu',
        'E-Wallet',
        'Deposit',
        'Kredit',
      ]);
      expect(result.totalTerbayar).toBe(6000);
    });

    it('resolves and returns shipping fields when transaction is shipped', async () => {
      prisma.salesTransaction.findUnique.mockResolvedValue(
        transactionFixture({
          isShipped: true,
          expeditionId: 'exp-1',
          shippingCost: d(15000),
          trackingNumber: 'RESI-123',
          shippingAddress: 'Jl. Kirim No. 1',
          shippingBearer: 'BUYER',
        }),
      );
      prisma.expedition.findUnique.mockResolvedValue({
        id: 'exp-1',
        code: 'JNE',
        name: 'JNE Express',
      });

      const result = await service.getInvoiceDetail('tx-1', staffUser);

      expect(result).toMatchObject({
        isShipped: true,
        expeditionId: 'exp-1',
        expeditionCode: 'JNE',
        expeditionName: 'JNE Express',
        shippingCost: 15000,
        trackingNumber: 'RESI-123',
        shippingAddress: 'Jl. Kirim No. 1',
        shippingBearer: 'BUYER',
      });
      expect(prisma.expedition.findUnique).toHaveBeenCalledWith({
        where: { id: 'exp-1' },
        select: { id: true, code: true, name: true },
      });
    });
  });

  describe('exportInvoiceExcel', () => {
    it('builds an xlsx buffer with nota-penjualan filename and invoice content', async () => {
      prisma.salesTransaction.findUnique.mockResolvedValue(
        transactionFixture(),
      );
      prisma.user.findUnique.mockResolvedValue({ fullName: 'Andi Sales' });
      prisma.paymentTerm.findUnique.mockResolvedValue({ name: 'Tempo 30' });
      prisma.aRPayment.findMany.mockResolvedValue([
        {
          id: 'arp-1',
          invoiceId: 'tx-1',
          paymentMethod: 'transfer',
          amount: d(111000),
          paymentDate: new Date('2026-01-15T00:00:00.000Z'),
        },
      ]);

      const { buffer, filename } = await service.exportInvoiceExcel(
        'tx-1',
        staffUser,
      );

      expect(filename).toBe('nota-penjualan-INV-001.xlsx');
      expect(Buffer.isBuffer(buffer)).toBe(true);
      expect(buffer.length).toBeGreaterThan(0);
      expect(buffer[0]).toBe(0x50);
      expect(buffer[1]).toBe(0x4b);

      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const ExcelJS = require('exceljs');
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load(buffer);
      const ws = wb.getWorksheet('Nota Penjualan');
      expect(ws).toBeDefined();

      const values: any[] = [];
      ws.eachRow((row: any) => {
        row.eachCell((cell: any) => values.push(cell.value));
      });
      expect(values).toEqual(
        expect.arrayContaining([
          'NOTA PENJUALAN',
          'INV-001',
          'LCD iPhone',
          211000,
          'Bayar Tunai',
          'Pelunasan Piutang (Transfer)',
        ]),
      );
    });

    it('adds shipping metadata rows and Ongkir total row when shipped', async () => {
      prisma.salesTransaction.findUnique.mockResolvedValue(
        transactionFixture({
          isShipped: true,
          expeditionId: 'exp-1',
          shippingCost: d(15000),
          trackingNumber: 'RESI-123',
          shippingAddress: 'Jl. Kirim No. 1',
          shippingBearer: 'BUYER',
          total: d(226000),
        }),
      );
      prisma.user.findUnique.mockResolvedValue({ fullName: 'Andi Sales' });
      prisma.expedition.findUnique.mockResolvedValue({
        id: 'exp-1',
        code: 'JNE',
        name: 'JNE Express',
      });

      const { buffer } = await service.exportInvoiceExcel('tx-1', staffUser);

      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const ExcelJS = require('exceljs');
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load(buffer);
      const ws = wb.getWorksheet('Nota Penjualan');
      const values: any[] = [];
      ws.eachRow((row: any) => {
        row.eachCell((cell: any) => values.push(cell.value));
      });
      expect(values).toEqual(
        expect.arrayContaining([
          'Ekspedisi',
          'JNE Express',
          'Ongkir',
          'Ditanggung Pembeli',
          'No. Resi',
          'RESI-123',
          'Alamat Kirim',
          'Jl. Kirim No. 1',
          15000,
        ]),
      );
    });

    it('writes Tanpa Ongkir metadata row for shippingBearer NONE when cost is 0', async () => {
      prisma.salesTransaction.findUnique.mockResolvedValue(
        transactionFixture({
          isShipped: true,
          expeditionId: 'exp-1',
          shippingCost: d(0),
          shippingBearer: 'NONE',
          total: d(211000),
        }),
      );
      prisma.user.findUnique.mockResolvedValue({ fullName: 'Andi Sales' });
      prisma.expedition.findUnique.mockResolvedValue({
        id: 'exp-1',
        code: 'JNE',
        name: 'Ambil Sendiri',
      });

      const { buffer } = await service.exportInvoiceExcel('tx-1', staffUser);

      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const ExcelJS = require('exceljs');
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load(buffer);
      const ws = wb.getWorksheet('Nota Penjualan');
      const values: any[] = [];
      ws.eachRow((row: any) => {
        row.eachCell((cell: any) => values.push(cell.value));
      });
      expect(values).toEqual(
        expect.arrayContaining([
          'Ekspedisi',
          'Ambil Sendiri',
          'Ongkir',
          'Tanpa Ongkir',
        ]),
      );
    });
  });

  describe('exportInvoicePdf', () => {
    const originalFetch = global.fetch;
    const originalGotenbergUrl = process.env.GOTENBERG_URL;
    const pdfBuffer = Buffer.from('%PDF-1.7\nnota penjualan');

    beforeEach(() => {
      process.env.GOTENBERG_URL = 'http://gotenberg.test:3000';
      prisma.salesTransaction.findUnique.mockResolvedValue(
        transactionFixture(),
      );
      prisma.user.findUnique.mockResolvedValue({ fullName: 'Andi Sales' });
      prisma.paymentTerm.findUnique.mockResolvedValue({ name: 'Tempo 30' });
      prisma.aRPayment.findMany.mockResolvedValue([]);
    });

    afterEach(() => {
      (global as any).fetch = originalFetch;
      if (originalGotenbergUrl === undefined) {
        delete process.env.GOTENBERG_URL;
      } else {
        process.env.GOTENBERG_URL = originalGotenbergUrl;
      }
    });

    it('posts A5 landscape HTML to Gotenberg and returns PDF buffer + filename', async () => {
      const fetchMock = jest.fn().mockResolvedValue({
        ok: true,
        status: 200,
        arrayBuffer: async () => Uint8Array.from(pdfBuffer).buffer,
      });
      (global as any).fetch = fetchMock;

      const { buffer, filename } = await service.exportInvoicePdf(
        'tx-1',
        staffUser,
      );

      expect(filename).toBe('nota-penjualan-INV-001.pdf');
      expect(Buffer.isBuffer(buffer)).toBe(true);
      expect(buffer.equals(pdfBuffer)).toBe(true);
      expect(fetchMock).toHaveBeenCalledTimes(1);

      const [url, init] = fetchMock.mock.calls[0];
      expect(url).toBe(
        'http://gotenberg.test:3000/forms/chromium/convert/html',
      );
      expect(init.method).toBe('POST');

      const form = init.body as FormData;
      expect(form.get('paperWidth')).toBe('210mm');
      expect(form.get('paperHeight')).toBe('148mm');
      expect(form.get('marginTop')).toBe('8mm');
      expect(form.get('marginBottom')).toBe('8mm');
      expect(form.get('marginLeft')).toBe('8mm');
      expect(form.get('marginRight')).toBe('8mm');
      expect(form.get('printBackground')).toBe('true');
      expect(form.get('preferCssPageSize')).toBe('true');

      const file = form.get('files') as any;
      expect(file).toBeTruthy();
      expect(file.name).toBe('index.html');
      const html = await file.text();
      expect(html).toContain('@page { size: A5 landscape; margin: 8mm; }');
      expect(html).toContain('NOTA PENJUALAN');
      expect(html).toContain('INV-001');
    });

    it('throws ServiceUnavailableException when Gotenberg request fails', async () => {
      (global as any).fetch = jest
        .fn()
        .mockRejectedValue(new Error('connect ECONNREFUSED'));

      await expect(service.exportInvoicePdf('tx-1', staffUser)).rejects.toThrow(
        ServiceUnavailableException,
      );
    });

    it('throws ServiceUnavailableException when Gotenberg returns non-200', async () => {
      (global as any).fetch = jest.fn().mockResolvedValue({
        ok: false,
        status: 500,
        arrayBuffer: async () => new ArrayBuffer(0),
      });

      await expect(service.exportInvoicePdf('tx-1', staffUser)).rejects.toThrow(
        ServiceUnavailableException,
      );
    });
  });

  describe('getInvoiceProfit', () => {
    it('uses weighted FIFO movement cost with costPrice fallback and computes markupPct', async () => {
      prisma.salesTransaction.findUnique.mockResolvedValue(
        transactionFixture({
          subtotal: d(300000),
          discountAmount: d(5000),
          total: d(295000),
          items: [
            {
              id: 'item-1',
              productId: 'prod-1',
              productName: 'LCD iPhone',
              productSku: 'SKU-LCD',
              quantity: d(2),
              unitPrice: d(100000),
              discountAmount: d(5000),
              subtotal: d(195000),
              product: {
                id: 'prod-1',
                name: 'LCD iPhone',
                sku: 'SKU-LCD',
                barcode: '899123',
                costPrice: d(50000),
                unit: { name: 'PCS' },
              },
            },
            {
              id: 'item-2',
              productId: 'prod-2',
              productName: 'Baterai',
              productSku: 'SKU-BAT',
              quantity: d(1),
              unitPrice: d(100000),
              discountAmount: d(0),
              subtotal: d(100000),
              product: {
                id: 'prod-2',
                name: 'Baterai',
                sku: 'SKU-BAT',
                barcode: '899456',
                costPrice: d(40000),
                unit: { name: 'PCS' },
              },
            },
          ],
        }),
      );
      prisma.user.findUnique.mockResolvedValue({ fullName: 'Andi Sales' });
      prisma.paymentTerm.findUnique.mockResolvedValue({ name: 'Tempo 30' });
      prisma.stockMovement.findMany.mockResolvedValue([
        {
          productId: 'prod-1',
          quantityChange: d(-1),
          unitCost: d(30000),
        },
        {
          productId: 'prod-1',
          quantityChange: d(-1),
          unitCost: d(50000),
        },
        {
          productId: 'prod-2',
          quantityChange: d(-1),
          unitCost: null,
        },
      ]);

      const result = await service.getInvoiceProfit('tx-1', staffUser);

      expect(prisma.stockMovement.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            referenceType: 'SALE',
            movementType: 'OUT',
            referenceId: 'tx-1',
          },
        }),
      );

      expect(result.items).toEqual([
        {
          id: 'item-1',
          productId: 'prod-1',
          barcode: '899123',
          sku: 'SKU-LCD',
          productName: 'LCD iPhone',
          unitName: 'PCS',
          quantity: 2,
          unitPrice: 100000,
          discountAmount: 5000,
          subtotal: 195000,
          unitCost: 40000,
          hpp: 80000,
          subLaba: 115000,
          markupPct: 143.75,
        },
        {
          id: 'item-2',
          productId: 'prod-2',
          barcode: '899456',
          sku: 'SKU-BAT',
          productName: 'Baterai',
          unitName: 'PCS',
          quantity: 1,
          unitPrice: 100000,
          discountAmount: 0,
          subtotal: 100000,
          unitCost: 40000,
          hpp: 40000,
          subLaba: 60000,
          markupPct: 150,
        },
      ]);

      expect(result).toMatchObject({
        id: 'tx-1',
        invoiceNumber: 'INV-001',
        date: '2026-01-10T00:00:00.000Z',
        dueDate: null,
        branch: {
          id: 'branch-1',
          name: 'Cabang Jember',
          phone: '0331-123',
          address: 'Jl. Merdeka',
        },
        customer: {
          id: 'cust-1',
          name: 'Budi Santoso',
          phone: '081234',
        },
        salesPersonName: 'Andi Sales',
        paymentTermName: 'Tempo 30',
        subtotal: 300000,
        discountAmount: 5000,
        totalFaktur: 295000,
        totalHpp: 120000,
        totalLaba: 175000,
        totalMarkupPct: 145.83,
      });
    });

    it('uses explicit item unitCost, including zero, before StockMovement and product cost', async () => {
      prisma.salesTransaction.findUnique.mockResolvedValue(
        transactionFixture({
          subtotal: d(550000),
          discountAmount: d(0),
          total: d(550000),
          items: [
            {
              id: 'item-1',
              productId: 'prod-1',
              productName: 'Produk Historis',
              quantity: d(2),
              unitPrice: d(200000),
              discountAmount: d(0),
              subtotal: d(400000),
              unitCost: d(98000),
              product: {
                id: 'prod-1',
                name: 'Produk Historis',
                costPrice: d(120000),
                unit: { name: 'PCS' },
              },
            },
            {
              id: 'item-2',
              productId: 'prod-2',
              productName: 'Produk Gratis',
              quantity: d(1),
              unitPrice: d(150000),
              discountAmount: d(0),
              subtotal: d(150000),
              unitCost: d(0),
              product: {
                id: 'prod-2',
                name: 'Produk Gratis',
                costPrice: d(120000),
                unit: { name: 'PCS' },
              },
            },
          ],
        }),
      );
      prisma.stockMovement.findMany.mockResolvedValue([
        {
          productId: 'prod-1',
          quantityChange: d(-2),
          unitCost: d(50000),
        },
        {
          productId: 'prod-2',
          quantityChange: d(-1),
          unitCost: d(50000),
        },
      ]);

      const result = await service.getInvoiceProfit('tx-1', staffUser);

      expect(result.items[0]).toMatchObject({
        unitCost: 98000,
        hpp: 196000,
        subLaba: 204000,
      });
      expect(result.items[1]).toMatchObject({
        unitCost: 0,
        hpp: 0,
        subLaba: 150000,
        markupPct: null,
      });
    });

    it('falls through when item unitCost is null: StockMovement first, then product.costPrice', async () => {
      prisma.salesTransaction.findUnique.mockResolvedValue(
        transactionFixture({
          subtotal: d(550000),
          discountAmount: d(0),
          total: d(550000),
          items: [
            {
              id: 'item-1',
              productId: 'prod-1',
              productName: 'Produk Live',
              quantity: d(2),
              unitPrice: d(200000),
              discountAmount: d(0),
              subtotal: d(400000),
              unitCost: null,
              product: {
                id: 'prod-1',
                name: 'Produk Live',
                costPrice: d(120000),
                unit: { name: 'PCS' },
              },
            },
            {
              id: 'item-2',
              productId: 'prod-2',
              productName: 'Produk Fallback',
              quantity: d(1),
              unitPrice: d(150000),
              discountAmount: d(0),
              subtotal: d(150000),
              unitCost: null,
              product: {
                id: 'prod-2',
                name: 'Produk Fallback',
                costPrice: d(80000),
                unit: { name: 'PCS' },
              },
            },
          ],
        }),
      );
      prisma.stockMovement.findMany.mockResolvedValue([
        {
          productId: 'prod-1',
          quantityChange: d(-2),
          unitCost: d(95000),
        },
      ]);

      const result = await service.getInvoiceProfit('tx-1', staffUser);

      expect(result.items[0]).toMatchObject({
        unitCost: 95000,
        hpp: 190000,
        subLaba: 210000,
      });
      expect(result.items[1]).toMatchObject({
        unitCost: 80000,
        hpp: 80000,
        subLaba: 70000,
      });
    });

    it('returns null markupPct when HPP is zero', async () => {
      prisma.salesTransaction.findUnique.mockResolvedValue(
        transactionFixture({
          subtotal: d(50000),
          discountAmount: d(0),
          total: d(50000),
          items: [
            {
              id: 'item-1',
              productId: 'prod-1',
              productName: 'Jasa',
              productSku: 'SKU-JASA',
              quantity: d(1),
              unitPrice: d(50000),
              discountAmount: d(0),
              subtotal: d(50000),
              product: {
                id: 'prod-1',
                name: 'Jasa',
                sku: 'SKU-JASA',
                barcode: null,
                costPrice: d(0),
                unit: { name: 'PCS' },
              },
            },
          ],
        }),
      );

      const result = await service.getInvoiceProfit('tx-1', staffUser);

      expect(result.items[0]).toMatchObject({
        unitCost: 0,
        hpp: 0,
        subLaba: 50000,
        markupPct: null,
      });
      expect(result.totalHpp).toBe(0);
      expect(result.totalLaba).toBe(50000);
      expect(result.totalMarkupPct).toBeNull();
    });
  });

  describe('getInvoiceTransactions', () => {
    it('flattens linked sale, AR payment, and sales return journals chronologically', async () => {
      prisma.salesTransaction.findUnique.mockResolvedValue(
        transactionFixture({
          total: d(300000),
          payments: [
            {
              id: 'pay-1',
              paymentMethod: 'cash',
              amount: d(100000),
              status: 'completed',
              createdAt: new Date('2026-01-20T00:00:00.000Z'),
            },
            {
              id: 'pay-2',
              paymentMethod: 'credit',
              amount: d(200000),
              status: 'pending',
              createdAt: new Date('2026-01-20T00:01:00.000Z'),
            },
          ],
        }),
      );
      prisma.aRPayment.findMany.mockResolvedValue([
        {
          id: 'arp-1',
          invoiceId: 'tx-1',
          paymentMethod: 'transfer',
          amount: d(120000),
          paymentDate: new Date('2026-01-22T00:00:00.000Z'),
        },
      ]);
      prisma.salesReturn.findMany.mockResolvedValue([{ id: 'ret-1' }]);

      const saleEntry = {
        id: 'je-1',
        entryNumber: 'JE-001',
        entryDate: new Date('2026-01-20T00:00:00.000Z'),
        createdAt: new Date('2026-01-20T00:00:00.000Z'),
        description: 'Sale journal',
        referenceType: 'sales_transaction',
        referenceId: 'tx-1',
        lines: [
          {
            id: 'line-2',
            account: { code: '4100', name: 'Pendapatan Penjualan' },
            debitAmount: d(0),
            creditAmount: d(300000),
            lineDescription: 'Pendapatan penjualan',
            createdAt: new Date('2026-01-20T00:00:02.000Z'),
          },
          {
            id: 'line-1',
            account: { code: '1101', name: 'Kas' },
            debitAmount: d(100000),
            creditAmount: d(0),
            lineDescription: null,
            createdAt: new Date('2026-01-20T00:00:01.000Z'),
          },
        ],
      };
      const arEntry = {
        id: 'je-2',
        entryNumber: 'JE-002',
        entryDate: new Date('2026-01-22T00:00:00.000Z'),
        createdAt: new Date('2026-01-22T00:00:00.000Z'),
        description: 'AR Payment journal',
        referenceType: 'ar_payment',
        referenceId: 'arp-1',
        lines: [
          {
            id: 'line-3',
            account: { code: '1102', name: 'Bank' },
            debitAmount: d(120000),
            creditAmount: d(0),
            lineDescription: 'Pelunasan piutang',
            createdAt: new Date('2026-01-22T00:00:01.000Z'),
          },
        ],
      };
      const returnEntry = {
        id: 'je-3',
        entryNumber: 'JE-003',
        entryDate: new Date('2026-01-25T00:00:00.000Z'),
        createdAt: new Date('2026-01-25T00:00:00.000Z'),
        description: 'Sales return journal',
        referenceType: 'sales_return',
        referenceId: 'ret-1',
        lines: [
          {
            id: 'line-4',
            account: { code: '4100', name: 'Pendapatan Penjualan' },
            debitAmount: d(300000),
            creditAmount: d(0),
            lineDescription: 'Retur penjualan',
            createdAt: new Date('2026-01-25T00:00:01.000Z'),
          },
        ],
      };
      prisma.journalEntry.findMany.mockResolvedValue([
        returnEntry,
        saleEntry,
        arEntry,
      ]);

      const result = await service.getInvoiceTransactions('tx-1', staffUser);

      expect(result.id).toBe('tx-1');
      expect(result.invoiceNumber).toBe('INV-001');
      expect(result.totalFaktur).toBe(300000);
      expect(result.totalTerbayar).toBe(220000);

      expect(result.rows).toEqual([
        {
          no: 1,
          journalEntryId: 'je-1',
          voucherNumber: 'JE-001',
          invoiceId: 'tx-1',
          invoiceNumber: 'INV-001',
          date: '2026-01-20T00:00:00.000Z',
          accountCode: '1101',
          accountName: 'Kas',
          description: 'Sale journal',
          debit: 100000,
          credit: 0,
          paymentMethodLabel: 'Bayar Tunai',
        },
        {
          no: 2,
          journalEntryId: 'je-1',
          voucherNumber: 'JE-001',
          invoiceId: 'tx-1',
          invoiceNumber: 'INV-001',
          date: '2026-01-20T00:00:00.000Z',
          accountCode: '4100',
          accountName: 'Pendapatan Penjualan',
          description: 'Pendapatan penjualan',
          debit: 0,
          credit: 300000,
          paymentMethodLabel: 'Bayar Tunai',
        },
        {
          no: 3,
          journalEntryId: 'je-2',
          voucherNumber: 'JE-002',
          invoiceId: 'tx-1',
          invoiceNumber: 'INV-001',
          date: '2026-01-22T00:00:00.000Z',
          accountCode: '1102',
          accountName: 'Bank',
          description: 'Pelunasan piutang',
          debit: 120000,
          credit: 0,
          paymentMethodLabel: 'Transfer',
        },
        {
          no: 4,
          journalEntryId: 'je-3',
          voucherNumber: 'JE-003',
          invoiceId: 'tx-1',
          invoiceNumber: 'INV-001',
          date: '2026-01-25T00:00:00.000Z',
          accountCode: '4100',
          accountName: 'Pendapatan Penjualan',
          description: 'Retur penjualan',
          debit: 300000,
          credit: 0,
          paymentMethodLabel: 'Retur Penjualan',
        },
      ]);

      const findManyArg = prisma.journalEntry.findMany.mock.calls[0][0];
      expect(findManyArg.where.OR).toEqual(
        expect.arrayContaining([
          {
            referenceType: 'sales_transaction',
            referenceId: 'tx-1',
          },
          {
            referenceType: 'pos_sale',
            referenceId: 'tx-1',
          },
          {
            referenceType: 'ar_payment',
            referenceId: { in: ['arp-1'] },
          },
          {
            referenceType: 'sales_return',
            referenceId: { in: ['ret-1'] },
          },
        ]),
      );
    });
    it('includes POS sale journals linked via pos_sale reference', async () => {
      prisma.salesTransaction.findUnique.mockResolvedValue(
        transactionFixture({
          total: d(150000),
          payments: [
            {
              id: 'pay-1',
              paymentMethod: 'cash',
              amount: d(150000),
              status: 'completed',
              createdAt: new Date('2026-01-20T00:00:00.000Z'),
            },
          ],
        }),
      );
      prisma.journalEntry.findMany.mockResolvedValue([
        {
          id: 'je-pos',
          entryNumber: 'JE-POS-001',
          entryDate: new Date('2026-01-20T00:00:00.000Z'),
          createdAt: new Date('2026-01-20T00:00:00.000Z'),
          description: 'POS sale INV-001',
          referenceType: 'pos_sale',
          referenceId: 'tx-1',
          lines: [
            {
              id: 'line-pos-1',
              account: { code: '1101', name: 'Kas' },
              debitAmount: d(150000),
              creditAmount: d(0),
              lineDescription: 'Kas POS',
              createdAt: new Date('2026-01-20T00:00:01.000Z'),
            },
          ],
        },
      ]);

      const result = await service.getInvoiceTransactions('tx-1', staffUser);

      const findManyArg = prisma.journalEntry.findMany.mock.calls[0][0];
      expect(findManyArg.where.OR).toContainEqual({
        referenceType: 'pos_sale',
        referenceId: 'tx-1',
      });
      expect(result.rows).toEqual([
        expect.objectContaining({
          journalEntryId: 'je-pos',
          voucherNumber: 'JE-POS-001',
          accountCode: '1101',
          debit: 150000,
          paymentMethodLabel: 'Bayar Tunai',
        }),
      ]);
    });
  });

  describe('getJournalDetail', () => {
    const baseEntry = (overrides: any = {}) => ({
      id: 'je-1',
      entryNumber: 'JE-001',
      entryDate: new Date('2026-01-20T00:00:00.000Z'),
      status: 'posted',
      description: 'Sale journal',
      createdBy: 'user-op',
      postedBy: null,
      createdAt: new Date('2026-01-20T00:00:00.000Z'),
      updatedAt: new Date('2026-01-21T00:00:00.000Z'),
      referenceType: 'sales_transaction',
      referenceId: 'tx-1',
      lines: [
        {
          id: 'line-1',
          branchId: 'branch-1',
          branch: { name: 'Cabang Jember' },
          account: { code: '1101', name: 'Kas' },
          debitAmount: d(100000),
          creditAmount: d(0),
          lineDescription: 'Kas masuk',
          createdAt: new Date('2026-01-20T00:00:01.000Z'),
        },
        {
          id: 'line-2',
          branchId: 'branch-1',
          branch: { name: 'Cabang Jember' },
          account: { code: '4100', name: 'Pendapatan Penjualan' },
          debitAmount: d(0),
          creditAmount: d(100000),
          lineDescription: 'Pendapatan',
          createdAt: new Date('2026-01-20T00:00:02.000Z'),
        },
      ],
      ...overrides,
    });

    it('resolves linked sales invoice and maps journal lines', async () => {
      prisma.journalEntry.findUnique.mockResolvedValue(baseEntry());
      prisma.salesTransaction.findUnique.mockResolvedValue({
        id: 'tx-1',
        transactionNumber: 'INV-001',
        total: d(100000),
        branchId: 'branch-1',
        branch: { name: 'Cabang Jember' },
      });
      prisma.user.findUnique.mockResolvedValue({ fullName: 'Operator Satu' });

      const result = await service.getJournalDetail('je-1', staffUser);

      expect(result).toEqual({
        id: 'je-1',
        entryNumber: 'JE-001',
        branchName: 'Cabang Jember',
        entryDate: '2026-01-20T00:00:00.000Z',
        status: 'posted',
        operatorName: 'Operator Satu',
        description: 'Sale journal',
        createdAt: '2026-01-20T00:00:00.000Z',
        updatedAt: '2026-01-21T00:00:00.000Z',
        linkedInvoice: {
          id: 'tx-1',
          invoiceNumber: 'INV-001',
          totalFaktur: 100000,
        },
        lines: [
          {
            no: 1,
            accountCode: '1101',
            accountName: 'Kas',
            debit: 100000,
            credit: 0,
            description: 'Kas masuk',
          },
          {
            no: 2,
            accountCode: '4100',
            accountName: 'Pendapatan Penjualan',
            debit: 0,
            credit: 100000,
            description: 'Pendapatan',
          },
        ],
        totalDebit: 100000,
        totalCredit: 100000,
      });

      expect(prisma.user.findUnique).toHaveBeenCalledWith({
        where: { id: 'user-op' },
        select: { fullName: true },
      });
    });

    it('resolves linked invoice through ARPayment and falls back to postedBy operator', async () => {
      prisma.journalEntry.findUnique.mockResolvedValue(
        baseEntry({
          id: 'je-2',
          entryNumber: 'JE-002',
          referenceType: 'ar_payment',
          referenceId: 'arp-1',
          createdBy: null,
          postedBy: 'user-post',
          lines: [
            {
              id: 'line-3',
              branchId: 'branch-1',
              account: { code: '1102', name: 'Bank' },
              debitAmount: d(50000),
              creditAmount: d(0),
              lineDescription: 'Pelunasan piutang',
              createdAt: new Date('2026-01-22T00:00:01.000Z'),
            },
          ],
        }),
      );
      prisma.aRPayment.findUnique.mockResolvedValue({ invoiceId: 'tx-2' });
      prisma.salesTransaction.findUnique.mockResolvedValue({
        id: 'tx-2',
        transactionNumber: 'INV-002',
        total: d(50000),
        branchId: 'branch-1',
        branch: { name: 'Cabang AR' },
      });
      prisma.user.findUnique.mockResolvedValue({ fullName: 'Poster' });

      const result = await service.getJournalDetail('je-2', staffUser);

      expect(result.linkedInvoice).toEqual({
        id: 'tx-2',
        invoiceNumber: 'INV-002',
        totalFaktur: 50000,
      });
      expect(result.operatorName).toBe('Poster');
      expect(result.branchName).toBe('Cabang AR');
      expect(prisma.aRPayment.findUnique).toHaveBeenCalledWith({
        where: { id: 'arp-1' },
        select: { invoiceId: true },
      });
      expect(prisma.user.findUnique).toHaveBeenCalledWith({
        where: { id: 'user-post' },
        select: { fullName: true },
      });
    });

    it('resolves linked invoice through SalesReturn', async () => {
      prisma.journalEntry.findUnique.mockResolvedValue(
        baseEntry({
          id: 'je-3',
          entryNumber: 'JE-003',
          referenceType: 'sales_return',
          referenceId: 'ret-1',
          lines: [
            {
              id: 'line-4',
              branchId: 'branch-9',
              branch: { name: 'Cabang Sembilan' },
              account: { code: '4100', name: 'Pendapatan Penjualan' },
              debitAmount: d(75000),
              creditAmount: d(0),
              lineDescription: 'Retur penjualan',
              createdAt: new Date('2026-01-25T00:00:01.000Z'),
            },
          ],
        }),
      );
      prisma.salesReturn.findUnique.mockResolvedValue({
        transactionId: 'tx-9',
      });
      prisma.salesTransaction.findUnique.mockResolvedValue({
        id: 'tx-9',
        transactionNumber: 'INV-009',
        total: d(75000),
        branchId: 'branch-9',
        branch: { name: 'Cabang Sembilan' },
      });

      const result = await service.getJournalDetail('je-3', globalUser);

      expect(result.linkedInvoice).toEqual({
        id: 'tx-9',
        invoiceNumber: 'INV-009',
        totalFaktur: 75000,
      });
      expect(result.branchName).toBe('Cabang Sembilan');
      expect(prisma.salesReturn.findUnique).toHaveBeenCalledWith({
        where: { id: 'ret-1' },
        select: { transactionId: true },
      });
    });

    it('resolves linked invoice through POS sale journal reference', async () => {
      prisma.journalEntry.findUnique.mockResolvedValue(
        baseEntry({
          id: 'je-pos',
          entryNumber: 'JE-POS-001',
          referenceType: 'pos_sale',
          referenceId: 'tx-pos',
        }),
      );
      prisma.salesTransaction.findUnique.mockResolvedValue({
        id: 'tx-pos',
        transactionNumber: 'INV-POS-001',
        total: d(100000),
        branchId: 'branch-1',
        branch: { name: 'Cabang Jember' },
      });
      prisma.user.findUnique.mockResolvedValue({ fullName: 'Operator POS' });

      const result = await service.getJournalDetail('je-pos', staffUser);

      expect(result.linkedInvoice).toEqual({
        id: 'tx-pos',
        invoiceNumber: 'INV-POS-001',
        totalFaktur: 100000,
      });
    });

    it('throws NotFound when journal entry is missing', async () => {
      prisma.journalEntry.findUnique.mockResolvedValue(null);

      await expect(
        service.getJournalDetail('missing', globalUser),
      ).rejects.toThrow(NotFoundException);
    });
  });
});
