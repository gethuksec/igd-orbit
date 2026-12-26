import { BadRequestException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { PrismaService } from '../../shared/services/prisma.service';
import { StockService } from './stock.service';

describe('StockService — I3 list view (IGDERP-88/90/91/106)', () => {
  let service: StockService;
  let prisma: {
    productStock: { findMany: jest.Mock; count: jest.Mock };
    customerTier: { findMany: jest.Mock };
    stockMovement: { findMany: jest.Mock; count: jest.Mock; groupBy: jest.Mock };
    $queryRaw: jest.Mock;
  };

  const stockRow = (over: any = {}) => ({
    id: 'stock-1',
    productId: 'prod-1',
    branchId: 'branch-1',
    warehouseId: 'wh-1',
    quantityAvailable: 5,
    reorderPoint: 10,
    minStock: 3,
    product: { id: 'prod-1', name: 'P', sku: 'SKU', barcode: 'BC', sellingPrice: 100000, costPrice: 80000 },
    branch: { id: 'branch-1', name: 'Cabang' },
    warehouse: { id: 'wh-1', name: 'Gudang' },
    ...over,
  });

  // Raw aggregate rows can be aliased in either camelCase or snake_case by the SQL.
  const soldRow = (productId: string, branchId: string, qty: number, amount: number) => ({
    productId,
    product_id: productId,
    branchId,
    branch_id: branchId,
    qty,
    quantity: qty,
    totalQty: qty,
    total_qty: qty,
    totalQuantity: qty,
    total_quantity: qty,
    soldQty: qty,
    sold_qty: qty,
    returnQty: qty,
    return_qty: qty,
    amount,
    totalAmount: amount,
    total_amount: amount,
    totalValue: amount,
    total_value: amount,
    totalRevenue: amount,
    total_revenue: amount,
    revenue: amount,
    soldAmount: amount,
    sold_amount: amount,
    returnAmount: amount,
    return_amount: amount,
  });

  const rawCallText = (args: any[]): string =>
    (args ?? [])
      .map((arg) => {
        if (typeof arg === 'string') return arg;
        if (arg instanceof Date) return arg.toISOString();
        if (Array.isArray(arg)) {
          return arg.map((v) => (v instanceof Date ? v.toISOString() : String(v))).join(' ');
        }
        if (arg && typeof arg === 'object') {
          if (typeof arg.sql === 'string') return `${arg.sql} ${JSON.stringify(arg.values ?? '')}`;
          if (Array.isArray(arg.strings)) return `${arg.strings.join(' ')} ${JSON.stringify(arg.values ?? '')}`;
          try {
            return JSON.stringify(arg);
          } catch {
            return String(arg);
          }
        }
        return String(arg);
      })
      .join(' ');

  const allRawText = () => prisma.$queryRaw.mock.calls.map((call) => rawCallText(call)).join('\n');

  const mockRawSales = (gross: any[] = [], returns: any[] = []) => {
    prisma.$queryRaw.mockReset();
    prisma.$queryRaw.mockResolvedValueOnce(gross).mockResolvedValueOnce(returns);
  };

  const collectLeafArrays = (value: any, out: any[][] = []): any[][] => {
    if (Array.isArray(value)) {
      const hasNested = value.some(
        (item) => Array.isArray(item) || (item && typeof item === 'object' && !(item instanceof Date)),
      );
      if (!hasNested) out.push(value);
      value.forEach((item) => collectLeafArrays(item, out));
    } else if (value && typeof value === 'object') {
      Object.values(value).forEach((item) => collectLeafArrays(item, out));
    }
    return out;
  };

  beforeEach(async () => {
    prisma = {
      productStock: { findMany: jest.fn(), count: jest.fn() },
      customerTier: { findMany: jest.fn() },
      stockMovement: { findMany: jest.fn(), count: jest.fn(), groupBy: jest.fn() },
      $queryRaw: jest.fn().mockResolvedValue([]),
    };
    prisma.productStock.findMany.mockResolvedValue([stockRow()]);
    prisma.productStock.count.mockResolvedValue(1);
    prisma.customerTier.findMany.mockResolvedValue([
      { id: 't1', code: 'REGULAR', name: 'Regular', discountPercentage: 0 },
      { id: 't2', code: 'GOLD', name: 'Gold', discountPercentage: 10 },
    ]);
    prisma.stockMovement.groupBy.mockResolvedValue([]);
    prisma.stockMovement.findMany.mockResolvedValue([]);
    prisma.stockMovement.count.mockResolvedValue(0);

    const module: TestingModule = await Test.createTestingModule({
      providers: [StockService, { provide: PrismaService, useValue: prisma }],
    }).compile();
    service = module.get<StockService>(StockService);
  });

  it('hideZero filters out zero-stock rows at the query level', async () => {
    await service.getStockSummary({ hideZero: true } as any);
    expect(prisma.productStock.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ quantityAvailable: { gt: 0 } }) }),
    );
    await service.getStockSummary({});
    expect(prisma.productStock.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.not.objectContaining({ quantityAvailable: expect.anything() }) }),
    );
  });

  it('branchId filter matches both ProductStock.branchId and warehouse outletId', async () => {
    await service.getStockSummary({ branchId: 'branch-1' } as any);
    expect(prisma.productStock.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          OR: [
            { branchId: 'branch-1' },
            { warehouse: { outletId: 'branch-1' } },
          ],
        }),
      }),
    );
  });

  it('exposes active tiers with numeric discounts in meta (88 tier pricing)', async () => {
    const res: any = await service.getStockSummary({});
    expect(res.meta.tiers).toEqual([
      { id: 't1', code: 'REGULAR', name: 'Regular', discountPercentage: 0 },
      { id: 't2', code: 'GOLD', name: 'Gold', discountPercentage: 10 },
    ]);
  });

  it('attaches ageDays from first positive movement, null without history (91)', async () => {
    const tenDaysAgo = new Date(Date.now() - 10 * 86400000).toISOString();
    prisma.stockMovement.groupBy.mockResolvedValue([
      { productId: 'prod-1', branchId: 'branch-1', _min: { createdAt: tenDaysAgo } },
    ]);
    const res: any = await service.getStockSummary({});
    expect(res.data[0].ageDays).toBe(10);

    prisma.stockMovement.groupBy.mockResolvedValue([]);
    const res2: any = await service.getStockSummary({});
    expect(res2.data[0].ageDays).toBeNull();
  });

  it('movement search filters on product name/sku/barcode (90 detail mode)', async () => {
    await service.getStockMovementHistory({ search: 'ABC' } as any);
    expect(prisma.stockMovement.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          product: {
            OR: [
              { name: { contains: 'ABC', mode: 'insensitive' } },
              { sku: { contains: 'ABC', mode: 'insensitive' } },
              { barcode: { contains: 'ABC', mode: 'insensitive' } },
            ],
          },
        }),
      }),
    );
  });

  it('null branchId rows are excluded from the age lookup (central stock)', async () => {
    prisma.productStock.findMany.mockResolvedValue([
      stockRow(),
      stockRow({ id: 's-sys', productId: 'prod-sys', branchId: null, branch: null }),
    ]);
    const res: any = await service.getStockSummary({});
    expect(prisma.stockMovement.groupBy).toHaveBeenCalledTimes(1);
    const groupByWhere = prisma.stockMovement.groupBy.mock.calls[0][0].where;
    expect(groupByWhere.branchId.in).not.toContain(null);
    expect(res.data[1].ageDays).toBeNull();
  });

  it('export honors column subset and drops unknown keys (106)', async () => {
    const csv = await service.exportStockCsv({} as any, 'sku,available,bogus');
    const [header, body] = csv.split('\n');
    expect(header).toBe('SKU,Stok Tersedia');
    expect(body).toContain('SKU');
  });

  it('export defaults to all columns and escapes commas', async () => {
    prisma.productStock.findMany.mockResolvedValue([stockRow({ product: { name: 'A, B', sku: 'S', sellingPrice: 100, costPrice: 50 } })]);
    const csv = await service.exportStockCsv({} as any);
    expect(csv.split('\n')[0].split(',').length).toBe(Object.keys(StockService.EXPORT_COLUMNS).length);
    expect(csv).toContain('"A, B"');
  });

  describe('net total sold', () => {
    it('attaches per-row net soldQty and soldAmount (gross minus returns, zero when no sales)', async () => {
      prisma.productStock.findMany.mockResolvedValue([
        stockRow({ id: 's1', productId: 'prod-1', branchId: 'branch-1' }),
        stockRow({ id: 's2', productId: 'prod-2', branchId: 'branch-1' }),
        stockRow({ id: 's3', productId: 'prod-3', branchId: 'branch-1' }),
      ]);
      mockRawSales(
        [
          soldRow('prod-1', 'branch-1', 5, 500000),
          soldRow('prod-3', 'branch-1', 2, 200000),
        ],
        [
          soldRow('prod-1', 'branch-1', 2, 200000),
          soldRow('prod-3', 'branch-1', 2, 200000),
        ],
      );

      const res: any = await service.getStockSummary({});

      expect(res.data[0]).toMatchObject({ soldQty: 3, soldAmount: 300000 });
      expect(res.data[1]).toMatchObject({ soldQty: 0, soldAmount: 0 });
      expect(res.data[2]).toMatchObject({ soldQty: 0, soldAmount: 0 }); // fully returned
      expect(res.meta.summary).toEqual({ totalSoldQty: 3, totalSoldAmount: 300000 });
    });

    it('queries gross completed/retur non-transfer sales and returns joined to transactions', async () => {
      mockRawSales([], []);

      await service.getStockSummary({});

      expect(prisma.$queryRaw).toHaveBeenCalledTimes(2);
      const text = allRawText();
      expect(text).toMatch(/sales_transaction_items/i);
      expect(text).toMatch(/completed/i);
      expect(text).toMatch(/retur/i);
      expect(text).toMatch(/is_transfer_outlet\s*=\s*false/i);
      expect(text).toMatch(/sales_return_items/i);
      expect(text).toMatch(/sales_returns/i);
      expect(text).toMatch(/JOIN\s+sales_transactions/i);
    });

    it('attaches pair totals to both warehouse rows but deduplicates meta.summary', async () => {
      prisma.productStock.findMany.mockResolvedValue([
        stockRow({ id: 's1', warehouseId: 'wh-1' }),
        stockRow({ id: 's2', warehouseId: 'wh-2', warehouse: { id: 'wh-2', name: 'Gudang 2' } }),
      ]);
      mockRawSales(
        [soldRow('prod-1', 'branch-1', 5, 500000)],
        [soldRow('prod-1', 'branch-1', 1, 100000)],
      );

      const res: any = await service.getStockSummary({});

      expect(res.data).toHaveLength(2);
      expect(res.data[0]).toMatchObject({ soldQty: 4, soldAmount: 400000 });
      expect(res.data[1]).toMatchObject({ soldQty: 4, soldAmount: 400000 });
      expect(res.meta.summary).toEqual({ totalSoldQty: 4, totalSoldAmount: 400000 });
    });

    it('meta.summary only includes pairs matching stockStatus filter', async () => {
      prisma.productStock.findMany.mockResolvedValue([
        stockRow({ id: 's-low', productId: 'prod-low', branchId: 'branch-1', quantityAvailable: 5, reorderPoint: 10 }),
        stockRow({ id: 's-ok', productId: 'prod-ok', branchId: 'branch-1', quantityAvailable: 50, reorderPoint: 10 }),
      ]);
      mockRawSales(
        [soldRow('prod-low', 'branch-1', 5, 500), soldRow('prod-ok', 'branch-1', 7, 700)],
        [soldRow('prod-low', 'branch-1', 1, 100)],
      );

      const res: any = await service.getStockSummary({ stockStatus: 'low' } as any);

      expect(res.data).toHaveLength(1);
      expect(res.data[0]).toMatchObject({ productId: 'prod-low', soldQty: 4, soldAmount: 400 });
      expect(res.meta.summary).toEqual({ totalSoldQty: 4, totalSoldAmount: 400 });
    });

    it('resolves sold totals and meta.summary from warehouse.outletId when stock branchId is null', async () => {
      prisma.productStock.findMany.mockResolvedValue([
        stockRow({
          id: 's-outlet',
          branchId: null,
          branch: null,
          warehouseId: 'wh-1',
          warehouse: { id: 'wh-1', name: 'Outlet Good', outletId: 'branch-1' },
        }),
        stockRow({
          id: 's-branch',
          branchId: 'branch-1',
          warehouseId: 'wh-2',
          warehouse: { id: 'wh-2', name: 'Gudang 2', outletId: 'branch-1' },
        }),
      ]);
      mockRawSales(
        [soldRow('prod-1', 'branch-1', 5, 500000)],
        [soldRow('prod-1', 'branch-1', 2, 200000)],
      );

      const res: any = await service.getStockSummary({});

      expect(res.data).toHaveLength(2);
      expect(res.data[0]).toMatchObject({ soldQty: 3, soldAmount: 300000 });
      expect(res.data[1]).toMatchObject({ soldQty: 3, soldAmount: 300000 });
      expect(res.meta.summary).toEqual({ totalSoldQty: 3, totalSoldAmount: 300000 });
    });

    it('gives branchId null central rows zero sold totals and never passes null branch params to SQL', async () => {
      prisma.productStock.findMany.mockResolvedValue([
        stockRow(),
        stockRow({
          id: 's-sys',
          productId: 'prod-sys',
          branchId: null,
          branch: null,
          warehouseId: 'wh-sys',
          warehouse: { id: 'wh-sys', name: 'Gudang' },
        }),
      ]);
      mockRawSales([soldRow('prod-1', 'branch-1', 2, 200)], []);

      const res: any = await service.getStockSummary({});

      expect(res.data[0]).toMatchObject({ soldQty: 2, soldAmount: 200 });
      expect(res.data[1]).toMatchObject({ soldQty: 0, soldAmount: 0 });
      for (const arr of collectLeafArrays(prisma.$queryRaw.mock.calls)) {
        expect(arr).not.toContain(null);
      }
      expect(res.meta.summary).toEqual({ totalSoldQty: 2, totalSoldAmount: 200 });
    });

    it('passes dateFrom/dateTo bounds through to the sales queries', async () => {
      mockRawSales([], []);

      await service.getStockSummary({ dateFrom: '2026-01-01', dateTo: '2026-01-31' } as any);

      const text = allRawText();
      expect(text).toContain('2026-01-01');
      expect(text).toContain('2026-01-31');
    });

    it('rejects invalid dates and inverted date ranges with BadRequestException', async () => {
      await expect(service.getStockSummary({ dateFrom: '2026/01/01' } as any)).rejects.toThrow(BadRequestException);
      await expect(service.getStockSummary({ dateFrom: '2026-02-31' } as any)).rejects.toThrow(BadRequestException);
      await expect(
        service.getStockSummary({ dateFrom: '2026-02-01', dateTo: '2026-01-31' } as any),
      ).rejects.toThrow(BadRequestException);
    });

    it('exports Total Terjual columns and honors soldQty,soldAmount subset', async () => {
      mockRawSales(
        [soldRow('prod-1', 'branch-1', 5, 500000)],
        [soldRow('prod-1', 'branch-1', 2, 200000)],
      );

      const csv = await service.exportStockCsv({} as any, 'sku,soldQty,soldAmount');
      const [header, body] = csv.split('\n');

      expect(header).toBe('SKU,Total Terjual (Unit),Total Terjual (Rp)');
      expect(body.split(',')).toHaveLength(3);
      expect(body).toContain('SKU');
      expect(body).toContain('3');
      expect(body).toContain('300000');
    });

    it('export passes dateFrom/dateTo through to getStockSummary', async () => {
      mockRawSales([], []);

      await service.exportStockCsv({ dateFrom: '2026-01-01', dateTo: '2026-01-31' } as any, 'sku');

      const text = allRawText();
      expect(text).toContain('2026-01-01');
      expect(text).toContain('2026-01-31');
    });
  });

  describe('tier-price projection and ranked CSV export', () => {
    const unorderedTierPrices = [
      {
        tierId: 't-silver',
        price: 6000,
        warrantyDays: 60,
        tier: { id: 't-silver', code: 'SILVER', level: 1 },
      },
      {
        tierId: 't-gold',
        price: 7000,
        warrantyDays: null,
        tier: { id: 't-gold', code: 'GOLD', level: 2 },
      },
      {
        tierId: 't-user',
        price: 15000,
        warrantyDays: 30,
        tier: { id: 't-user', code: 'USER', level: 0 },
      },
    ];

    it('requests tierPrices with warrantyDays and tier rank fields in getStockSummary', async () => {
      await service.getStockSummary({} as any);

      expect(prisma.productStock.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          include: expect.objectContaining({
            product: expect.objectContaining({
              include: expect.objectContaining({
                tierPrices: {
                  select: {
                    tierId: true,
                    price: true,
                    warrantyDays: true,
                    tier: { select: { id: true, code: true, level: true } },
                  },
                },
              }),
            }),
          }),
        }),
      );
    });

    it('projects unordered tierPrices into product price view, memberPricing, and warrantyByTier', async () => {
      prisma.productStock.findMany.mockResolvedValue([
        stockRow({
          product: {
            id: 'prod-1',
            name: 'P',
            sku: 'SKU',
            barcode: 'BC',
            sellingPrice: 999,
            minSellingPrice: 111,
            tierPrices: unorderedTierPrices,
          },
        }),
      ]);

      const res: any = await service.getStockSummary({} as any);

      expect(res.data[0].product.sellingPrice).toBe(15000);
      expect(res.data[0].product.minSellingPrice).toBe(6000);
      expect(res.data[0].product.memberPricing).toEqual({
        't-user': { price: 15000 },
        't-silver': { price: 6000 },
        't-gold': { price: 7000 },
      });
      expect(res.data[0].product.warrantyByTier).toEqual({
        't-user': 30,
        't-silver': 60,
      });
    });

    it('preserves legacy scalar sellingPrice when product has no tierPrices', async () => {
      const res: any = await service.getStockSummary({} as any);

      expect(res.data[0].product.sellingPrice).toBe(100000);
    });

    it('exports ranked regular and member prices even when tierPrices rows arrive out of rank order', async () => {
      prisma.customerTier.findMany.mockResolvedValue([
        { id: 't-user', code: 'USER', name: 'User', level: 0, isActive: true },
        { id: 't-silver', code: 'SILVER', name: 'Silver', level: 1, isActive: true },
      ]);
      prisma.productStock.findMany.mockResolvedValue([
        stockRow({
          product: {
            id: 'prod-1',
            name: 'P',
            sku: 'SKU',
            barcode: 'BC',
            sellingPrice: 100000,
            minSellingPrice: 100000,
            tierPrices: [
              {
                tierId: 't-silver',
                price: 6000,
                tier: { id: 't-silver', code: 'SILVER', level: 1 },
              },
              {
                tierId: 't-user',
                price: 15000,
                tier: { id: 't-user', code: 'USER', level: 0 },
              },
            ],
          },
        }),
      ]);

      const csv = await service.exportStockCsv({} as any, 'sku,regularPrice,memberPrice');
      const [header, body] = csv.split('\n');

      expect(header).toBe('SKU,Harga Reguler,Harga Member (rank 1)');
      expect(body).toBe('SKU,15000,6000');
    });
  });
});
