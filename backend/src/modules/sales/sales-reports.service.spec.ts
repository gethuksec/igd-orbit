import { SalesReportsService } from './sales-reports.service';

const ExcelJS = require('exceljs');

describe('SalesReportsService', () => {
  let service: SalesReportsService;
  let prisma: any;

  const makeItem = (over: any = {}) => ({
    id: 'item-1',
    transactionId: 'tx-1',
    productId: 'p-1',
    productName: 'Produk A',
    productSku: 'SKU-A',
    quantity: 2,
    unitPrice: 300,
    subtotal: 600,
    batchNumber: 'BATCH-A',
    product: {
      id: 'p-1',
      name: 'Produk A',
      sku: 'SKU-A',
      barcode: '8990001',
      costPrice: 50,
      unit: { id: 'unit-1', name: 'pcs' },
    },
    ...over,
  });

  const makeTx = (over: any = {}) => ({
    id: 'tx-1',
    transactionNumber: 'TRX-001',
    transactionType: 'pos',
    branchId: 'br-1',
    warehouseId: 'wh-1',
    customerId: 'cust-1',
    customerTypeId: 'ct-1',
    cashierId: 'cash-1',
    paymentTermId: 'pt-1',
    salesPersonId: 'sp-1',
    status: 'completed',
    subtotal: 1000,
    discountAmount: 0,
    total: 1000,
    paymentStatus: 'paid',
    receiptNotes: 'Catatan struk',
    internalNotes: 'Catatan internal',
    invoiceDate: null,
    createdAt: new Date('2026-12-05T03:00:00.000Z'),
    branch: { id: 'br-1', name: 'Cabang Jember' },
    customer: { id: 'cust-1', name: 'Budi' },
    items: [makeItem()],
    ...over,
  });

  beforeEach(() => {
    prisma = {
      salesTransaction: { findMany: jest.fn().mockResolvedValue([]) },
      salesTransactionItem: { findMany: jest.fn().mockResolvedValue([]) },
      stockMovement: { findMany: jest.fn().mockResolvedValue([]) },
      paymentTerm: { findMany: jest.fn().mockResolvedValue([]) },
      user: { findMany: jest.fn().mockResolvedValue([]) },
      journalEntry: { findMany: jest.fn().mockResolvedValue([]) },
    };
    service = new SalesReportsService(prisma);
  });

  describe('cost & profit engine', () => {
    it('uses weighted StockMovement.unitCost and falls back to Product.costPrice', async () => {
      const tx = makeTx({
        subtotal: 1600,
        total: 1600,
        invoiceDate: new Date('2026-12-04T00:00:00.000Z'),
        items: [
          makeItem({
            id: 'item-1',
            productId: 'p-1',
            productName: 'Produk A',
            productSku: 'SKU-A',
            quantity: 4,
            subtotal: 1200,
            product: {
              id: 'p-1',
              name: 'Produk A',
              sku: 'SKU-A',
              barcode: '8990001',
              costPrice: 50,
              unit: { id: 'unit-1', name: 'pcs' },
            },
          }),
          makeItem({
            id: 'item-2',
            productId: 'p-2',
            productName: 'Produk B',
            productSku: 'SKU-B',
            quantity: 1,
            subtotal: 400,
            product: {
              id: 'p-2',
              name: 'Produk B',
              sku: 'SKU-B',
              barcode: '8990002',
              costPrice: 80,
              unit: { id: 'unit-2', name: 'box' },
            },
          }),
        ],
      });
      prisma.salesTransaction.findMany.mockResolvedValue([tx]);
      prisma.paymentTerm.findMany.mockResolvedValue([
        { id: 'pt-1', name: 'Tempo 30' },
      ]);
      prisma.user.findMany.mockResolvedValue([
        { id: 'sp-1', fullName: 'Siti Sales' },
      ]);
      prisma.stockMovement.findMany.mockResolvedValue([
        {
          referenceId: 'tx-1',
          productId: 'p-1',
          quantityChange: -3,
          unitCost: 100,
        },
        {
          referenceId: 'tx-1',
          productId: 'p-1',
          quantityChange: -1,
          unitCost: 200,
        },
      ]);

      const result = await service.getRecap(
        { branchId: 'br-1', all: false },
        {
          dateFrom: '2026-12-01',
          dateTo: '2026-12-31',
          detailProduk: 'true',
        },
      );

      expect(prisma.stockMovement.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            referenceType: 'SALE',
            movementType: 'OUT',
            referenceId: { in: ['tx-1'] },
          },
        }),
      );

      const row = result.data[0];
      expect(row.id).toBe('tx-1');
      expect(row.outletName).toBe('Cabang Jember');
      expect(row.branchId).toBe('br-1');
      expect(row.invoiceNumber).toBe('TRX-001');
      expect(row.date).toBe('2026-12-04T00:00:00.000Z');
      expect(row.paymentTermName).toBe('Tempo 30');
      expect(row.salesPersonName).toBe('Siti Sales');
      expect(row.customerName).toBe('Budi');
      expect(row.totalFaktur).toBe(1600);
      expect(row.totalHpp).toBe(580);
      expect(row.laba).toBe(1020);
      expect(row.markupPct).toBe(175.86);
      expect(result.summary).toEqual({
        totalPenjualan: 1600,
        totalLaba: 1020,
        totalTransaksi: 1,
      });

      expect(row.items).toHaveLength(2);
      expect(row.items![0]).toEqual(
        expect.objectContaining({
          productId: 'p-1',
          quantity: 4,
          unitCost: 125,
          hpp: 500,
          laba: 700,
          sku: 'SKU-A',
          barcode: '8990001',
          unitName: 'pcs',
          batchNumber: 'BATCH-A',
        }),
      );
      expect(row.items![1]).toEqual(
        expect.objectContaining({
          productId: 'p-2',
          quantity: 1,
          unitCost: 80,
          hpp: 80,
          laba: 320,
        }),
      );
    });

    it('uses explicit item unitCost over product.costPrice without StockMovement', async () => {
      const tx = makeTx({
        subtotal: 400000,
        total: 400000,
        items: [
          makeItem({
            unitCost: 98000,
            quantity: 2,
            subtotal: 400000,
            product: {
              id: 'p-1',
              name: 'Produk A',
              sku: 'SKU-A',
              barcode: '8990001',
              costPrice: 120000,
              unit: { id: 'unit-1', name: 'pcs' },
            },
          }),
        ],
      });
      prisma.salesTransaction.findMany.mockResolvedValue([tx]);

      const result = await service.getRecap(
        { all: true },
        {
          dateFrom: '2026-12-01',
          dateTo: '2026-12-31',
          detailProduk: 'true',
        },
      );

      expect(result.data[0].items![0]).toEqual(
        expect.objectContaining({
          unitCost: 98000,
          hpp: 196000,
          laba: 204000,
        }),
      );
      expect(result.data[0].totalHpp).toBe(196000);
    });

    it('respects explicit zero item unitCost without falling back to product.costPrice', async () => {
      const tx = makeTx({
        subtotal: 150000,
        total: 150000,
        items: [
          makeItem({
            unitCost: 0,
            quantity: 1,
            subtotal: 150000,
            product: {
              id: 'p-1',
              name: 'Produk A',
              sku: 'SKU-A',
              barcode: '8990001',
              costPrice: 120000,
              unit: { id: 'unit-1', name: 'pcs' },
            },
          }),
        ],
      });
      prisma.salesTransaction.findMany.mockResolvedValue([tx]);
      prisma.stockMovement.findMany.mockResolvedValue([
        {
          referenceId: 'tx-1',
          productId: 'p-1',
          quantityChange: -1,
          unitCost: 50000,
        },
      ]);

      const result = await service.getRecap(
        { all: true },
        {
          dateFrom: '2026-12-01',
          dateTo: '2026-12-31',
          detailProduk: 'true',
        },
      );

      expect(result.data[0].items![0]).toEqual(
        expect.objectContaining({
          unitCost: 0,
          hpp: 0,
          laba: 150000,
        }),
      );
      expect(result.data[0].totalHpp).toBe(0);
      expect(result.data[0].markupPct).toBeNull();
    });

    it('falls through when item unitCost is null: StockMovement first, then product.costPrice', async () => {
      const tx = makeTx({
        subtotal: 550000,
        total: 550000,
        items: [
          makeItem({
            id: 'item-1',
            productId: 'p-1',
            unitCost: null,
            quantity: 2,
            subtotal: 400000,
            product: {
              id: 'p-1',
              name: 'Produk A',
              sku: 'SKU-A',
              barcode: '8990001',
              costPrice: 120000,
              unit: { id: 'unit-1', name: 'pcs' },
            },
          }),
          makeItem({
            id: 'item-2',
            productId: 'p-2',
            unitCost: null,
            quantity: 1,
            subtotal: 150000,
            product: {
              id: 'p-2',
              name: 'Produk B',
              sku: 'SKU-B',
              barcode: '8990002',
              costPrice: 80000,
              unit: { id: 'unit-2', name: 'box' },
            },
          }),
        ],
      });
      prisma.salesTransaction.findMany.mockResolvedValue([tx]);
      prisma.stockMovement.findMany.mockResolvedValue([
        {
          referenceId: 'tx-1',
          productId: 'p-1',
          quantityChange: -2,
          unitCost: 95000,
        },
      ]);

      const result = await service.getRecap(
        { all: true },
        {
          dateFrom: '2026-12-01',
          dateTo: '2026-12-31',
          detailProduk: 'true',
        },
      );

      expect(result.data[0].items![0]).toEqual(
        expect.objectContaining({
          unitCost: 95000,
          hpp: 190000,
          laba: 210000,
        }),
      );
      expect(result.data[0].items![1]).toEqual(
        expect.objectContaining({
          unitCost: 80000,
          hpp: 80000,
          laba: 70000,
        }),
      );
    });

    it('returns null markupPct when total HPP is zero', async () => {
      const tx = makeTx({
        subtotal: 500,
        discountAmount: 100,
        total: 400,
        items: [
          makeItem({
            quantity: 1,
            subtotal: 500,
            product: {
              id: 'p-1',
              name: 'Produk A',
              sku: 'SKU-A',
              barcode: null,
              costPrice: 0,
              unit: { id: 'unit-1', name: 'pcs' },
            },
          }),
        ],
      });
      prisma.salesTransaction.findMany.mockResolvedValue([tx]);

      const result = await service.getRecap(
        { all: true },
        { dateFrom: '2026-12-01', dateTo: '2026-12-31' },
      );

      expect(result.data[0].totalHpp).toBe(0);
      expect(result.data[0].laba).toBe(400);
      expect(result.data[0].markupPct).toBeNull();
    });

    it('omits items from recap rows unless detailProduk is true', async () => {
      prisma.salesTransaction.findMany.mockResolvedValue([makeTx()]);

      const compact = await service.getRecap(
        { all: true },
        { dateFrom: '2026-12-01', dateTo: '2026-12-31' },
      );
      expect(compact.data[0]).not.toHaveProperty('items');

      const detailed = await service.getRecap(
        { all: true },
        {
          dateFrom: '2026-12-01',
          dateTo: '2026-12-31',
          detailProduk: 'true',
        },
      );
      expect(detailed.data[0].items).toHaveLength(1);
      expect(detailed.data[0].items![0].productName).toBe('Produk A');
    });
  });

  describe('branch scoping and date filter', () => {
    it('scopes by branchId, branchIds, and leaves global scope unrestricted', async () => {
      await service.getRecap(
        { branchId: 'br-1', all: false },
        { dateFrom: '2026-12-01', dateTo: '2026-12-31' },
      );
      await service.getRecap(
        { branchIds: ['br-1', 'br-2'], all: false },
        { dateFrom: '2026-12-01', dateTo: '2026-12-31' },
      );
      await service.getRecap(
        { all: true },
        { dateFrom: '2026-12-01', dateTo: '2026-12-31' },
      );

      const calls = prisma.salesTransaction.findMany.mock.calls;
      expect(calls[0][0].where.branchId).toBe('br-1');
      expect(calls[1][0].where.branchId).toEqual({ in: ['br-1', 'br-2'] });
      expect(calls[2][0].where.branchId).toBeUndefined();
    });

    it('uses UTC day bounds for invoiceDate and WIB day bounds for createdAt', async () => {
      await service.getRecap(
        { all: true },
        { dateFrom: '2026-12-01', dateTo: '2026-12-31' },
      );

      const where = prisma.salesTransaction.findMany.mock.calls[0][0].where;
      expect(where.AND).toContainEqual({
        OR: [
          {
            invoiceDate: {
              gte: new Date('2026-12-01T00:00:00.000Z'),
              lte: new Date('2026-12-31T23:59:59.999Z'),
            },
          },
          {
            invoiceDate: null,
            createdAt: {
              gte: new Date('2026-12-01T00:00:00.000+07:00'),
              lte: new Date('2026-12-31T23:59:59.999+07:00'),
            },
          },
        ],
      });
    });
  });

  describe('filter predicates', () => {
    it('applies arStatus and scalar filters', async () => {
      await service.getRecap(
        { all: true },
        {
          dateFrom: '2026-12-01',
          dateTo: '2026-12-31',
          warehouseId: 'wh-1',
          customerTypeId: 'ct-1',
          customerId: 'cust-1',
          paymentTermId: 'pt-1',
          cashierId: 'cash-1',
          salesPersonId: 'sp-1',
          transactionType: 'pos',
          status: 'completed',
          paymentMethod: 'cash',
          invoiceNumber: 'TRX-00',
          arStatus: 'unpaid',
        },
      );
      const where = prisma.salesTransaction.findMany.mock.calls[0][0].where;
      expect(where).toEqual(
        expect.objectContaining({
          warehouseId: 'wh-1',
          customerTypeId: 'ct-1',
          customerId: 'cust-1',
          paymentTermId: 'pt-1',
          cashierId: 'cash-1',
          salesPersonId: 'sp-1',
          transactionType: 'pos',
          status: 'completed',
          paymentStatus: { in: ['pending', 'partial'] },
          payments: { some: { paymentMethod: 'cash' } },
          transactionNumber: { contains: 'TRX-00', mode: 'insensitive' },
        }),
      );

      await service.getRecap(
        { all: true },
        {
          dateFrom: '2026-12-01',
          dateTo: '2026-12-31',
          arStatus: 'paid',
        },
      );
      expect(
        prisma.salesTransaction.findMany.mock.calls[1][0].where.paymentStatus,
      ).toBe('paid');
    });

    it('resolves cashAccountId through sales_transaction and pos_sale journal entries', async () => {
      prisma.journalEntry.findMany.mockImplementation(
        async ({ where }: any) => {
          const types = Array.isArray(where?.referenceType?.in)
            ? where.referenceType.in
            : [where?.referenceType];
          return [
            { referenceType: 'sales_transaction', referenceId: 'tx-1' },
            { referenceType: 'pos_sale', referenceId: 'tx-pos' },
          ].filter((entry) => types.includes(entry.referenceType));
        },
      );

      await service.getRecap(
        { all: true },
        {
          dateFrom: '2026-12-01',
          dateTo: '2026-12-31',
          cashAccountId: 'coa-cash',
        },
      );

      expect(prisma.journalEntry.findMany).toHaveBeenCalledWith({
        where: {
          referenceType: { in: ['sales_transaction', 'pos_sale'] },
          lines: { some: { accountId: 'coa-cash' } },
        },
        select: { referenceId: true },
      });
      expect(
        prisma.salesTransaction.findMany.mock.calls[0][0].where.id,
      ).toEqual({ in: ['tx-1', 'tx-pos'] });
    });

    it('defaults recap status to completed while honoring explicit status filter', async () => {
      const rows = [
        makeTx({ id: 'tx-completed', status: 'completed' }),
        makeTx({ id: 'tx-retur', status: 'retur' }),
        makeTx({ id: 'tx-void', status: 'void' }),
        makeTx({ id: 'tx-cancelled', status: 'cancelled' }),
        makeTx({ id: 'tx-held', status: 'held' }),
      ];
      prisma.salesTransaction.findMany.mockImplementation(
        async ({ where }: any) =>
          rows.filter((row) => !where.status || row.status === where.status),
      );

      const defaultRecap = await service.getRecap(
        { all: true },
        { dateFrom: '2026-12-01', dateTo: '2026-12-31' },
      );
      expect(
        prisma.salesTransaction.findMany.mock.calls[0][0].where.status,
      ).toBe('completed');
      expect(defaultRecap.data.map((row: any) => row.id)).toEqual([
        'tx-completed',
      ]);

      const returRecap = await service.getRecap(
        { all: true },
        {
          dateFrom: '2026-12-01',
          dateTo: '2026-12-31',
          status: 'retur',
        },
      );
      expect(
        prisma.salesTransaction.findMany.mock.calls[1][0].where.status,
      ).toBe('retur');
      expect(returRecap.data.map((row: any) => row.id)).toEqual(['tx-retur']);
    });

    it('applies supplier and batch filters against transaction items', async () => {
      await service.getRecap(
        { all: true },
        {
          dateFrom: '2026-12-01',
          dateTo: '2026-12-31',
          supplierId: 'sup-1',
          batchNumber: 'batch-a',
        },
      );

      const where = prisma.salesTransaction.findMany.mock.calls[0][0].where;
      expect(where.AND).toContainEqual({
        items: { some: { product: { supplierId: 'sup-1' } } },
      });
      expect(where.AND).toContainEqual({
        items: {
          some: {
            batchNumber: { contains: 'batch-a', mode: 'insensitive' },
          },
        },
      });
    });

    it('applies customer tier, location, notes and recap search filters', async () => {
      await service.getRecap(
        { all: true },
        {
          dateFrom: '2026-12-01',
          dateTo: '2026-12-31',
          customerTierId: 'tier-1',
          country: 'Indonesia',
          province: 'Jawa Timur',
          city: 'Jember',
          subdistrict: 'Sumbersari',
          notes: 'catatan',
          search: 'Budi',
        },
      );

      const where = prisma.salesTransaction.findMany.mock.calls[0][0].where;
      expect(where.customer).toEqual({
        tierId: 'tier-1',
        country: { contains: 'Indonesia', mode: 'insensitive' },
        province: { contains: 'Jawa Timur', mode: 'insensitive' },
        city: { contains: 'Jember', mode: 'insensitive' },
        subdistrict: { contains: 'Sumbersari', mode: 'insensitive' },
      });
      expect(where.AND).toContainEqual({
        OR: [
          { receiptNotes: { contains: 'catatan', mode: 'insensitive' } },
          { internalNotes: { contains: 'catatan', mode: 'insensitive' } },
        ],
      });
      expect(where.AND).toContainEqual({
        OR: [
          { transactionNumber: { contains: 'Budi', mode: 'insensitive' } },
          { customer: { name: { contains: 'Budi', mode: 'insensitive' } } },
          { branch: { name: { contains: 'Budi', mode: 'insensitive' } } },
        ],
      });
    });
  });

  describe('recap pagination & summary', () => {
    it('aggregates summary across all filtered transactions, not only current page', async () => {
      prisma.salesTransaction.findMany.mockResolvedValue([
        makeTx({
          id: 'tx-1',
          transactionNumber: 'TRX-001',
          subtotal: 1000,
          total: 1000,
          items: [makeItem({ quantity: 1, subtotal: 1000 })],
        }),
        makeTx({
          id: 'tx-2',
          transactionNumber: 'TRX-002',
          subtotal: 2000,
          total: 2000,
          items: [
            makeItem({
              id: 'item-2',
              transactionId: 'tx-2',
              quantity: 2,
              subtotal: 2000,
            }),
          ],
        }),
      ]);

      const result = await service.getRecap(
        { all: true },
        {
          dateFrom: '2026-12-01',
          dateTo: '2026-12-31',
          page: '1',
          limit: '1',
        },
      );

      expect(result.data).toHaveLength(1);
      expect(result.meta).toEqual({
        page: 1,
        limit: 1,
        total: 2,
        totalPages: 2,
      });
      expect(result.summary).toEqual({
        totalPenjualan: 3000,
        totalLaba: 2850,
        totalTransaksi: 2,
      });
    });
  });

  describe('product stats', () => {
    it('always forces completed status, aggregates, sorts, and paginates', async () => {
      const statItems = [
        {
          productId: 'p-1',
          quantity: 3,
          subtotal: 300,
          transactionStatus: 'completed',
          product: {
            id: 'p-1',
            barcode: '8991',
            sku: 'SKU-1',
            name: 'Alpha',
            unit: { id: 'u-1', name: 'pcs' },
          },
        },
        {
          productId: 'p-1',
          quantity: 2,
          subtotal: 200,
          transactionStatus: 'completed',
          product: {
            id: 'p-1',
            barcode: '8991',
            sku: 'SKU-1',
            name: 'Alpha',
            unit: { id: 'u-1', name: 'pcs' },
          },
        },
        {
          productId: 'p-2',
          quantity: 5,
          subtotal: 450,
          transactionStatus: 'completed',
          product: {
            id: 'p-2',
            barcode: '8992',
            sku: 'SKU-2',
            name: 'Beta',
            unit: { id: 'u-2', name: 'box' },
          },
        },
        {
          productId: 'p-3',
          quantity: 10,
          subtotal: 1000,
          transactionStatus: 'void',
          product: {
            id: 'p-3',
            barcode: '8993',
            sku: 'SKU-3',
            name: 'Void Product',
            unit: { id: 'u-3', name: 'pcs' },
          },
        },
      ];
      prisma.salesTransactionItem.findMany.mockImplementation(
        async ({ where }: any) => {
          if (where?.transaction?.status !== 'completed') return [];
          return statItems
            .filter((item) => item.transactionStatus === 'completed')
            .map((item) => ({
              productId: item.productId,
              quantity: item.quantity,
              subtotal: item.subtotal,
              product: item.product,
            }));
        },
      );

      const firstPage = await service.getProductStats(
        { branchId: 'br-1', all: false },
        {
          dateFrom: '2026-12-01',
          dateTo: '2026-12-31',
          status: 'void',
          page: '1',
          limit: '1',
        },
      );

      const call = prisma.salesTransactionItem.findMany.mock.calls[0][0];
      expect(call.where.transaction.status).toBe('completed');
      expect(call.where.transaction.branchId).toBe('br-1');
      expect(firstPage.period).toEqual({
        from: '2026-12-01',
        to: '2026-12-31',
      });
      expect(firstPage.meta).toEqual({
        page: 1,
        limit: 1,
        total: 2,
        totalPages: 2,
      });
      expect(firstPage.data).toEqual([
        {
          productId: 'p-1',
          barcode: '8991',
          sku: 'SKU-1',
          productName: 'Alpha',
          unitName: 'pcs',
          totalQuantity: 5,
          totalPenjualan: 500,
        },
      ]);

      const secondPage = await service.getProductStats(
        { branchId: 'br-1', all: false },
        {
          dateFrom: '2026-12-01',
          dateTo: '2026-12-31',
          status: 'void',
          page: '2',
          limit: '1',
        },
      );
      expect(secondPage.data[0]).toEqual(
        expect.objectContaining({
          productId: 'p-2',
          totalQuantity: 5,
          totalPenjualan: 450,
        }),
      );
    });

    it('filters product search by barcode, sku, or name and applies item filters', async () => {
      await service.getProductStats(
        { all: true },
        {
          dateFrom: '2026-12-01',
          dateTo: '2026-12-31',
          search: 'alpha',
          supplierId: 'sup-1',
          batchNumber: 'BATCH-A',
        },
      );

      const where = prisma.salesTransactionItem.findMany.mock.calls[0][0].where;
      expect(where.transaction.status).toBe('completed');
      expect(where.batchNumber).toEqual({
        contains: 'BATCH-A',
        mode: 'insensitive',
      });
      expect(where.product).toEqual({
        supplierId: 'sup-1',
        OR: [
          { barcode: { contains: 'alpha', mode: 'insensitive' } },
          { sku: { contains: 'alpha', mode: 'insensitive' } },
          { name: { contains: 'alpha', mode: 'insensitive' } },
        ],
      });
    });
  });

  describe('ExcelJS exports', () => {
    it('exports recap workbook buffer including item detail columns', async () => {
      prisma.salesTransaction.findMany.mockResolvedValue([makeTx()]);

      const result = await service.exportRecap(
        { all: true },
        {
          dateFrom: '2026-12-01',
          dateTo: '2026-12-31',
          detailProduk: 'true',
        },
      );

      expect(Buffer.isBuffer(result.buffer)).toBe(true);
      expect(result.buffer.length).toBeGreaterThan(0);
      expect(result.filename).toBe('sales-recap-2026-12-01-sd-2026-12-31.xlsx');

      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load(result.buffer);
      const headers = wb.worksheets[0].getRow(1).values as any[];
      expect(headers).toEqual(
        expect.arrayContaining(['Produk', 'Qty', 'Total HPP', 'Laba']),
      );
    });

    it('exports product stats workbook buffer', async () => {
      prisma.salesTransactionItem.findMany.mockResolvedValue([
        {
          productId: 'p-1',
          quantity: 2,
          subtotal: 600,
          product: {
            id: 'p-1',
            barcode: '8991',
            sku: 'SKU-1',
            name: 'Produk A',
            unit: { id: 'u-1', name: 'pcs' },
          },
        },
      ]);

      const result = await service.exportProductStats(
        { all: true },
        { dateFrom: '2026-12-01', dateTo: '2026-12-31' },
      );

      expect(Buffer.isBuffer(result.buffer)).toBe(true);
      expect(result.buffer.length).toBeGreaterThan(0);
      expect(result.filename).toBe(
        'product-stats-2026-12-01-sd-2026-12-31.xlsx',
      );

      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load(result.buffer);
      const headers = wb.worksheets[0].getRow(1).values as any[];
      expect(headers).toEqual(
        expect.arrayContaining(['Total Quantity', 'Total Penjualan']),
      );
    });
  });
});
