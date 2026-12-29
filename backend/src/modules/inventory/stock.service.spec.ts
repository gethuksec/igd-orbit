import { BadRequestException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { PrismaService } from '../../shared/services/prisma.service';
import { StockService } from './stock.service';

describe('StockService — I3 list view (IGDERP-88/90/91/106)', () => {
  let service: StockService;
  let prisma: {
    product: { findUnique: jest.Mock };
    productStock: { findMany: jest.Mock; count: jest.Mock };
    customerTier: { findMany: jest.Mock };
    stockMovement: { findMany: jest.Mock; count: jest.Mock; groupBy: jest.Mock };
    warehouse: { count: jest.Mock };
    goodsReceiptItem: { findMany: jest.Mock };
    salesTransaction: { findMany: jest.Mock };
    goodsReceipt: { findMany: jest.Mock };
    purchaseReturn: { findMany: jest.Mock };
    salesReturn: { findMany: jest.Mock };
    serviceOrder: { findMany: jest.Mock };
    serviceReturn: { findMany: jest.Mock };
    stockIn: { findMany: jest.Mock };
    stockOut: { findMany: jest.Mock };
    stockTransfer: { findMany: jest.Mock };
    stockOpname: { findMany: jest.Mock };
    $queryRaw: jest.Mock;
  };

  const stockRow = (over: any = {}) => {
    const { minStock = 3, product, warehouse, ...rest } = over;
    return {
      id: 'stock-1',
      productId: 'prod-1',
      warehouseId: 'wh-1',
      quantityAvailable: 5,
      product: {
        id: 'prod-1',
        name: 'P',
        sku: 'SKU',
        barcode: 'BC',
        sellingPrice: 100000,
        costPrice: 80000,
        minStock,
        ...(product ?? {}),
      },
      warehouse: warehouse
        ? { outlet: null, ...warehouse }
        : {
            id: 'wh-1',
            name: 'Gudang',
            outletId: 'branch-1',
            outlet: { id: 'branch-1', name: 'Cabang' },
          },
      ...rest,
    };
  };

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
      product: { findUnique: jest.fn() },
      productStock: { findMany: jest.fn(), count: jest.fn() },
      customerTier: { findMany: jest.fn() },
      stockMovement: { findMany: jest.fn(), count: jest.fn(), groupBy: jest.fn() },
      warehouse: { count: jest.fn().mockResolvedValue(1) },
      goodsReceiptItem: { findMany: jest.fn().mockResolvedValue([]) },
      salesTransaction: { findMany: jest.fn().mockResolvedValue([]) },
      goodsReceipt: { findMany: jest.fn().mockResolvedValue([]) },
      purchaseReturn: { findMany: jest.fn().mockResolvedValue([]) },
      salesReturn: { findMany: jest.fn().mockResolvedValue([]) },
      serviceOrder: { findMany: jest.fn().mockResolvedValue([]) },
      serviceReturn: { findMany: jest.fn().mockResolvedValue([]) },
      stockIn: { findMany: jest.fn().mockResolvedValue([]) },
      stockOut: { findMany: jest.fn().mockResolvedValue([]) },
      stockTransfer: { findMany: jest.fn().mockResolvedValue([]) },
      stockOpname: { findMany: jest.fn().mockResolvedValue([]) },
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

  it('branchId filter scopes strictly via warehouse.outletId', async () => {
    await service.getStockSummary({ branchId: 'branch-1' } as any);
    expect(prisma.productStock.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          warehouse: { outletId: 'branch-1' },
        }),
      }),
    );
    expect(prisma.productStock.findMany).not.toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ OR: expect.anything() }),
      }),
    );
  });

  it('branchIds filter scopes strictly via warehouse.outletId in', async () => {
    await service.getStockSummary({ branchIds: ['branch-1', 'branch-2'] } as any);
    expect(prisma.productStock.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          warehouse: { outletId: { in: ['branch-1', 'branch-2'] } },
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

  it('attaches ageDays from first positive movement grouped by warehouseId, null without history (91)', async () => {
    const tenDaysAgo = new Date(Date.now() - 10 * 86400000).toISOString();
    prisma.stockMovement.groupBy.mockResolvedValue([
      { productId: 'prod-1', warehouseId: 'wh-1', _min: { createdAt: tenDaysAgo } },
    ]);
    const res: any = await service.getStockSummary({});
    expect(res.data[0].ageDays).toBe(10);
    expect(prisma.stockMovement.groupBy).toHaveBeenCalledWith(
      expect.objectContaining({
        by: ['productId', 'warehouseId'],
        where: expect.objectContaining({
          warehouseId: { in: ['wh-1'] },
        }),
      }),
    );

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

  it('queries age lookup by warehouseId so null-branch central rows get ageDays', async () => {
    prisma.productStock.findMany.mockResolvedValue([
      stockRow(),
      stockRow({
        id: 's-sys',
        productId: 'prod-sys',
        warehouseId: 'wh-sys',
        warehouse: { id: 'wh-sys', name: 'Gudang Sistem', outletId: null, outlet: null },
      }),
    ]);
    const fiveDaysAgo = new Date(Date.now() - 5 * 86400000).toISOString();
    prisma.stockMovement.groupBy.mockResolvedValue([
      { productId: 'prod-sys', warehouseId: 'wh-sys', _min: { createdAt: fiveDaysAgo } },
    ]);
    const res: any = await service.getStockSummary({});
    expect(prisma.stockMovement.groupBy).toHaveBeenCalledTimes(2);
    const ageCall = prisma.stockMovement.groupBy.mock.calls.find((call) =>
      Array.isArray(call[0]?.by) ? call[0].by.includes('warehouseId') : false,
    );
    expect(ageCall).toBeTruthy();
    const groupByWhere = ageCall![0].where;
    expect(groupByWhere.warehouseId.in).toEqual(expect.arrayContaining(['wh-1', 'wh-sys']));
    expect(groupByWhere.warehouseId.in).not.toContain(null);
    expect(res.data[1].ageDays).toBe(5);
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

  describe('warehouse-outlet scoping, pre-pagination status, and lowStockCount', () => {
    const summaryRow = (over: any = {}) => {
      const { minStock = 10, product, warehouse, ...rest } = over;
      return {
        id: 'stock-1',
        productId: 'prod-1',
        warehouseId: 'wh-1',
        quantityAvailable: 5,
        product: { minStock, ...(product ?? {}) },
        warehouse: { outletId: 'branch-1', ...(warehouse ?? {}) },
        ...rest,
      };
    };

    it('stockStatus=low filters before pagination and returns matches beyond raw page 1', async () => {
      prisma.productStock.findMany
        .mockResolvedValueOnce([
          summaryRow({ id: 's-avail', productId: 'prod-avail', quantityAvailable: 50, minStock: 10 }),
          summaryRow({ id: 's-low-1', productId: 'prod-low-1', quantityAvailable: 5, minStock: 10 }),
          summaryRow({ id: 's-low-2', productId: 'prod-low-2', quantityAvailable: 2, minStock: 10 }),
        ])
        .mockResolvedValueOnce([
          stockRow({ id: 's-low-1', productId: 'prod-low-1', quantityAvailable: 5, minStock: 10 }),
        ]);

      const res: any = await service.getStockSummary({ stockStatus: 'low', page: 1, limit: 1 } as any);

      expect(res.data).toHaveLength(1);
      expect(res.data[0].id).toBe('s-low-1');
      expect(res.meta.total).toBe(2);
      expect(res.meta.totalPages).toBe(2);
      expect(res.meta.summary.lowStockCount).toBe(2);
      expect(prisma.productStock.findMany.mock.calls[1][0]).toEqual(
        expect.objectContaining({
          where: { id: { in: ['s-low-1'] } },
          include: expect.objectContaining({ warehouse: { include: { outlet: true } } }),
        }),
      );
    });

    it('stockStatus=out filters before pagination and returns out rows beyond raw page 1', async () => {
      prisma.productStock.findMany
        .mockResolvedValueOnce([
          summaryRow({ id: 's-avail', productId: 'prod-avail', quantityAvailable: 50, minStock: 10 }),
          summaryRow({ id: 's-out-1', productId: 'prod-out-1', quantityAvailable: 0, minStock: 0 }),
          summaryRow({ id: 's-out-2', productId: 'prod-out-2', quantityAvailable: 0, minStock: 5 }),
        ])
        .mockResolvedValueOnce([
          stockRow({ id: 's-out-1', productId: 'prod-out-1', quantityAvailable: 0, minStock: 0 }),
        ]);

      const res: any = await service.getStockSummary({ stockStatus: 'out', page: 1, limit: 1 } as any);

      expect(res.data).toHaveLength(1);
      expect(res.data[0].id).toBe('s-out-1');
      expect(res.meta.total).toBe(2);
      expect(res.meta.totalPages).toBe(2);
      expect(res.meta.summary.lowStockCount).toBe(0);
      const summaryCall = prisma.productStock.findMany.mock.calls[0][0];
      expect(summaryCall.where.AND).toEqual(
        expect.arrayContaining([{ quantityAvailable: { equals: 0 } }]),
      );
    });

    it('stockStatus=available filters before pagination and returns available rows beyond raw page 1', async () => {
      prisma.productStock.findMany
        .mockResolvedValueOnce([
          summaryRow({ id: 's-out', productId: 'prod-out', quantityAvailable: 0, minStock: 5 }),
          summaryRow({ id: 's-avail-1', productId: 'prod-avail-1', quantityAvailable: 50, minStock: 10 }),
          summaryRow({ id: 's-avail-2', productId: 'prod-avail-2', quantityAvailable: 20, minStock: 10 }),
        ])
        .mockResolvedValueOnce([
          stockRow({ id: 's-avail-1', productId: 'prod-avail-1', quantityAvailable: 50, minStock: 10 }),
        ]);

      const res: any = await service.getStockSummary({ stockStatus: 'available', page: 1, limit: 1 } as any);

      expect(res.data).toHaveLength(1);
      expect(res.data[0].id).toBe('s-avail-1');
      expect(res.meta.total).toBe(2);
      expect(res.meta.totalPages).toBe(2);
    });

    it('hideZero=true with stockStatus=out returns empty data and total=0', async () => {
      prisma.productStock.findMany.mockResolvedValueOnce([]);

      const res: any = await service.getStockSummary({ hideZero: true, stockStatus: 'out' } as any);

      expect(res.data).toEqual([]);
      expect(res.meta.total).toBe(0);
      expect(res.meta.totalPages).toBe(0);
      expect(res.meta.summary.lowStockCount).toBe(0);
      expect(prisma.productStock.findMany).toHaveBeenCalledTimes(1);
      expect(prisma.productStock.count).not.toHaveBeenCalled();
      const summaryCall = prisma.productStock.findMany.mock.calls[0][0];
      expect(summaryCall.where.quantityAvailable).toEqual({ gt: 0 });
      expect(summaryCall.where.AND).toEqual(
        expect.arrayContaining([{ quantityAvailable: { equals: 0 } }]),
      );
    });

    it('meta.summary.lowStockCount reflects full filtered dataset, not only current page, using minStock', async () => {
      prisma.productStock.findMany
        .mockResolvedValueOnce([
          summaryRow({ id: 's-low-1', productId: 'prod-low-1', quantityAvailable: 1, minStock: 10 }),
          summaryRow({ id: 's-low-2', productId: 'prod-low-2', quantityAvailable: 2, minStock: 10 }),
          summaryRow({ id: 's-low-3', productId: 'prod-low-3', quantityAvailable: 3, minStock: 10 }),
          summaryRow({ id: 's-avail', productId: 'prod-avail', quantityAvailable: 20, minStock: 10 }),
        ])
        .mockResolvedValueOnce([
          stockRow({ id: 's-low-1', productId: 'prod-low-1', quantityAvailable: 1, minStock: 10 }),
        ]);
      prisma.productStock.count.mockResolvedValue(4);

      const res: any = await service.getStockSummary({ page: 1, limit: 1 } as any);

      expect(res.data).toHaveLength(1);
      expect(res.meta.total).toBe(4);
      expect(res.meta.totalPages).toBe(4);
      expect(res.meta.summary.lowStockCount).toBe(3);
    });

    it('hydrates branch and branchId from warehouse.outlet in getStockSummary', async () => {
      prisma.productStock.findMany.mockResolvedValue([
        stockRow({
          id: 's-outlet',
          warehouseId: 'wh-out',
          warehouse: {
            id: 'wh-out',
            name: 'Outlet WH',
            outletId: 'branch-1',
            outlet: { id: 'branch-1', name: 'Outlet 1' },
          },
        }),
      ]);

      const res: any = await service.getStockSummary({});

      expect(res.data[0].branch).toEqual({ id: 'branch-1', name: 'Outlet 1' });
      expect(res.data[0].branchId).toBe('branch-1');
    });

    it('getProductStock hydrates branch from warehouse.outlet and reads global product.minStock', async () => {
      prisma.product.findUnique.mockResolvedValue({ id: 'prod-1', name: 'P', minStock: 7 });
      prisma.productStock.findMany.mockResolvedValue([
        stockRow({
          warehouseId: 'wh-out',
          product: { id: 'prod-1', name: 'P', minStock: 7 },
          warehouse: {
            id: 'wh-out',
            name: 'Outlet WH',
            outletId: 'branch-1',
            outlet: { id: 'branch-1', name: 'Outlet 1' },
          },
        }),
      ]);

      const res: any = await service.getProductStock('prod-1');

      expect(prisma.productStock.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          include: expect.objectContaining({
            warehouse: { include: { outlet: true } },
          }),
        }),
      );
      expect(res.stocks[0].branch).toEqual({ id: 'branch-1', name: 'Outlet 1' });
      expect(res.stocks[0].branchId).toBe('branch-1');
      expect(res.stocks[0].minStock).toBe(7);
      expect(prisma.productStock.findMany.mock.calls[0][0].include).not.toHaveProperty('branch');
    });

    it('getLowStockAlerts scopes by warehouse.outletId, uses product minStock, and hydrates branch', async () => {
      prisma.productStock.findMany.mockResolvedValue([
        stockRow({
          id: 's-low',
          warehouseId: 'wh-out',
          quantityAvailable: 3,
          minStock: 5,
          product: { id: 'prod-1', name: 'P', costPrice: 1000 },
          warehouse: {
            id: 'wh-out',
            name: 'Outlet WH',
            outletId: 'branch-1',
            outlet: { id: 'branch-1', name: 'Outlet 1' },
          },
        }),
      ]);

      const res: any = await service.getLowStockAlerts('branch-1');

      expect(prisma.productStock.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            warehouse: { outletId: 'branch-1' },
            product: expect.objectContaining({
              minStock: { gt: 0 },
            }),
          }),
          include: expect.objectContaining({
            warehouse: { include: { outlet: true } },
          }),
        }),
      );
      expect(prisma.productStock.findMany.mock.calls[0][0].where).not.toHaveProperty('minStock');
      expect(res.items[0]).toMatchObject({
        branch: { id: 'branch-1', name: 'Outlet 1' },
        branchId: 'branch-1',
        minStock: 5,
        isLowStock: true,
        suggestedOrderQuantity: 7,
        estimatedCost: 7000,
      });

      await service.getLowStockAlerts(undefined, ['branch-1', 'branch-2']);
      expect(prisma.productStock.findMany).toHaveBeenLastCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            warehouse: { outletId: { in: ['branch-1', 'branch-2'] } },
          }),
        }),
      );
    });

    it('getStockMovementHistory scopes by warehouse.outletId and hydrates branch from outlet', async () => {
      prisma.stockMovement.findMany.mockResolvedValue([
        {
          id: 'm1',
          productId: 'prod-1',
          warehouseId: 'wh-out',
          quantityChange: 5,
          quantityBefore: 0,
          quantityAfter: 5,
          product: { id: 'prod-1', name: 'P' },
          warehouse: {
            id: 'wh-out',
            name: 'Outlet WH',
            outletId: 'branch-1',
            outlet: { id: 'branch-1', name: 'Outlet 1' },
          },
        },
      ]);

      const res: any = await service.getStockMovementHistory({ branchId: 'branch-1' } as any);

      expect(prisma.stockMovement.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({ warehouse: { outletId: 'branch-1' } }),
          include: expect.objectContaining({
            warehouse: { include: { outlet: true } },
          }),
        }),
      );
      expect(prisma.stockMovement.findMany.mock.calls[0][0].include).not.toHaveProperty('branch');
      expect(res.data[0]).toMatchObject({
        branch: { id: 'branch-1', name: 'Outlet 1' },
        branchId: 'branch-1',
      });

      await service.getStockMovementHistory({ branchIds: ['branch-1', 'branch-2'] } as any);
      expect(prisma.stockMovement.findMany).toHaveBeenLastCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            warehouse: { outletId: { in: ['branch-1', 'branch-2'] } },
          }),
        }),
      );
    });

    it('CSV branch column falls back to warehouse name for SYSTEM rows', async () => {
      prisma.productStock.findMany.mockResolvedValue([
        stockRow({
          id: 's-sys',
          warehouseId: 'wh-sys',
          warehouse: { id: 'wh-sys', name: 'Gudang Pusat', outletId: null, outlet: null },
        }),
      ]);

      const csv = await service.exportStockCsv({} as any, 'branch');
      const [header, body] = csv.split('\n');

      expect(header).toBe('Cabang');
      expect(body).toBe('Gudang Pusat');
    });
  });

  describe('net total sold', () => {
    it('attaches per-row net soldQty and soldAmount (gross minus returns, zero when no sales)', async () => {
      prisma.productStock.findMany.mockResolvedValue([
        stockRow({ id: 's1', productId: 'prod-1' }),
        stockRow({ id: 's2', productId: 'prod-2' }),
        stockRow({ id: 's3', productId: 'prod-3' }),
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
      expect(res.meta.summary).toEqual({ totalProducts: 3, totalSku: 3, activeCount: 3, totalSoldQty: 3, totalSoldAmount: 300000, lowStockCount: 0 });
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
        stockRow({
          id: 's2',
          warehouseId: 'wh-2',
          warehouse: { id: 'wh-2', name: 'Gudang 2', outletId: 'branch-1' },
        }),
      ]);
      mockRawSales(
        [soldRow('prod-1', 'branch-1', 5, 500000)],
        [soldRow('prod-1', 'branch-1', 1, 100000)],
      );

      const res: any = await service.getStockSummary({});

      expect(res.data).toHaveLength(2);
      expect(res.data[0]).toMatchObject({ soldQty: 4, soldAmount: 400000 });
      expect(res.data[1]).toMatchObject({ soldQty: 4, soldAmount: 400000 });
      expect(res.meta.summary).toEqual({ totalProducts: 1, totalSku: 1, activeCount: 1, totalSoldQty: 4, totalSoldAmount: 400000, lowStockCount: 0 });
    });

    it('meta.summary only includes pairs matching stockStatus filter', async () => {
      prisma.productStock.findMany.mockResolvedValue([
        stockRow({ id: 's-low', productId: 'prod-low', quantityAvailable: 5, minStock: 10 }),
        stockRow({ id: 's-ok', productId: 'prod-ok', quantityAvailable: 50, minStock: 10 }),
      ]);
      mockRawSales(
        [soldRow('prod-low', 'branch-1', 5, 500), soldRow('prod-ok', 'branch-1', 7, 700)],
        [soldRow('prod-low', 'branch-1', 1, 100)],
      );

      const res: any = await service.getStockSummary({ stockStatus: 'low' } as any);

      expect(res.data).toHaveLength(1);
      expect(res.data[0]).toMatchObject({ productId: 'prod-low', soldQty: 4, soldAmount: 400 });
      expect(res.meta.summary).toEqual({ totalProducts: 1, totalSku: 1, activeCount: 1, totalSoldQty: 4, totalSoldAmount: 400, lowStockCount: 1 });
    });

    it('resolves sold totals and meta.summary from warehouse.outletId when stock branchId is null', async () => {
      prisma.productStock.findMany.mockResolvedValue([
        stockRow({
          id: 's-outlet',
          warehouseId: 'wh-1',
          warehouse: { id: 'wh-1', name: 'Outlet Good', outletId: 'branch-1' },
        }),
        stockRow({
          id: 's-branch',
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
      expect(res.meta.summary).toEqual({ totalProducts: 1, totalSku: 1, activeCount: 1, totalSoldQty: 3, totalSoldAmount: 300000, lowStockCount: 0 });
    });

    it('gives branchId null central rows zero sold totals and never passes null branch params to SQL', async () => {
      prisma.productStock.findMany.mockResolvedValue([
        stockRow(),
        stockRow({
          id: 's-sys',
          productId: 'prod-sys',
          warehouseId: 'wh-sys',
          warehouse: { id: 'wh-sys', name: 'Gudang', outletId: null, outlet: null },
        }),
      ]);
      mockRawSales([soldRow('prod-1', 'branch-1', 2, 200)], []);

      const res: any = await service.getStockSummary({});

      expect(res.data[0]).toMatchObject({ soldQty: 2, soldAmount: 200 });
      expect(res.data[1]).toMatchObject({ soldQty: 0, soldAmount: 0 });
      for (const arr of collectLeafArrays(prisma.$queryRaw.mock.calls)) {
        expect(arr).not.toContain(null);
      }
      expect(res.meta.summary).toEqual({ totalProducts: 2, totalSku: 2, activeCount: 2, totalSoldQty: 2, totalSoldAmount: 200, lowStockCount: 0 });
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

  describe('Stok feedback: relations, age annotations, summary, breakdown, movement hydration', () => {
    it('hydrates product relations + umurHari/usiaHari, summary counts, accessibleWarehouseCount, and warehouseBreakdown', async () => {
      const now = Date.now();
      const productCreatedAt = new Date(now - 500 * 86400000);
      const summaryRows = [
        { id: 's1', productId: 'prod-1', warehouseId: 'wh-1', quantityAvailable: 5, product: { minStock: 2 }, warehouse: { outletId: 'branch-1' } },
        { id: 's2', productId: 'prod-1', warehouseId: 'wh-2', quantityAvailable: 0, product: { minStock: 2 }, warehouse: { outletId: 'branch-2' } },
        { id: 's3', productId: 'prod-2', warehouseId: 'wh-1', quantityAvailable: 0, product: { minStock: 2 }, warehouse: { outletId: 'branch-1' } },
      ];
      const pageRows = [
        stockRow({
          id: 's1',
          productId: 'prod-1',
          warehouseId: 'wh-1',
          product: {
            id: 'prod-1',
            name: 'P1',
            sku: 'SKU1',
            barcode: 'BC1',
            createdAt: productCreatedAt,
            category: { id: 'cat1', name: 'Kat' },
            brand: { id: 'b1', name: 'Merek' },
            productGrade: { id: 'g1', name: 'Grade A' },
            color: { id: 'col1', name: 'Merah' },
            unit: { id: 'unit1', name: 'Pcs' },
          },
        }),
      ];
      const breakdownRows = [
        { productId: 'prod-1', warehouseId: 'wh-1', quantityAvailable: 5, warehouse: { id: 'wh-1', name: 'Gudang 1', outlet: { name: 'Cabang 1' } } },
        { productId: 'prod-1', warehouseId: 'wh-2', quantityAvailable: 2, warehouse: { id: 'wh-2', name: 'Gudang 2', outlet: { name: 'Cabang 2' } } },
      ];
      prisma.productStock.findMany
        .mockResolvedValueOnce(summaryRows)
        .mockResolvedValueOnce(pageRows)
        .mockResolvedValueOnce(breakdownRows);
      prisma.productStock.count.mockResolvedValue(3);
      prisma.warehouse.count.mockResolvedValue(2);
      prisma.goodsReceiptItem.findMany.mockResolvedValue([
        { productId: 'prod-1', goodsReceipt: { receiptDate: new Date(now - 3 * 86400000) } },
      ]);
      prisma.stockMovement.groupBy.mockImplementation(async (args: any) => {
        if (Array.isArray(args?.by) && args.by.includes('warehouseId')) {
          return [{ productId: 'prod-1', warehouseId: 'wh-1', _min: { createdAt: new Date(now - 10 * 86400000) } }];
        }
        return [{
          productId: 'prod-1',
          _max: { createdAt: new Date(now - 2 * 86400000) },
          _min: { createdAt: new Date(now - 200 * 86400000) },
        }];
      });

      const res: any = await service.getStockSummary({});

      const include = prisma.productStock.findMany.mock.calls.find((c) => c[0]?.include)?.[0].include;
      expect(include.product.include).toEqual(
        expect.objectContaining({
          category: true,
          brand: true,
          productGrade: true,
          color: true,
          unit: true,
        }),
      );
      expect(res.meta.accessibleWarehouseCount).toBe(2);
      expect(res.meta.summary).toEqual(
        expect.objectContaining({ totalProducts: 2, totalSku: 2, activeCount: 1 }),
      );
      expect(res.data[0].product.productGrade.name).toBe('Grade A');
      expect(res.data[0].product.color.name).toBe('Merah');
      expect(res.data[0].product.unit.name).toBe('Pcs');
      expect(res.data[0].product.umurHari).toBe(3);
      expect(res.data[0].product.usiaHari).toBe(200);
      expect(res.data[0].product).not.toHaveProperty('modalTerakhir');
      expect(res.data[0].product).not.toHaveProperty('modalPurata');
      expect(res.data[0].warehouseBreakdown).toEqual([
        { warehouseId: 'wh-1', warehouseName: 'Gudang 1', branchName: 'Cabang 1', available: 5 },
        { warehouseId: 'wh-2', warehouseName: 'Gudang 2', branchName: 'Cabang 2', available: 2 },
      ]);
    });

    it('batch-hydrates referenceNumber/referenceSubType and resolves legacy SERVICE note IDs', async () => {
      const legacyServiceId = '11111111-1111-4111-8111-111111111111';
      const movement = (over: any) => ({
        id: over.id,
        referenceType: over.referenceType,
        referenceId: over.referenceId ?? null,
        notes: over.notes ?? null,
        quantityChange: 1,
        quantityBefore: 0,
        quantityAfter: 1,
        product: { id: 'prod-1', name: 'P' },
        warehouse: { id: 'wh-1', name: 'WH', outletId: 'branch-1', outlet: { id: 'branch-1', name: 'Cabang' } },
      });
      prisma.stockMovement.findMany.mockResolvedValue([
        movement({ id: 'm-sale', referenceType: 'SALE', referenceId: 'tx1' }),
        movement({ id: 'm-purchase', referenceType: 'PURCHASE', referenceId: 'gr1' }),
        movement({ id: 'm-purchase-return', referenceType: 'PURCHASE_RETURN', referenceId: 'pr1' }),
        movement({ id: 'm-sales-return', referenceType: 'SALES_RETURN', referenceId: 'sr1' }),
        movement({
          id: 'm-service-legacy',
          referenceType: 'SERVICE',
          referenceId: null,
          notes: `Parts used for service SRV-OLD (ID: ${legacyServiceId}) - Internal`,
        }),
        movement({ id: 'm-service-return', referenceType: 'SERVICE_RETURN', referenceId: 'svr1' }),
        movement({ id: 'm-stock-in', referenceType: 'STOCK_IN', referenceId: 'sin1' }),
        movement({ id: 'm-stock-out', referenceType: 'STOCK_OUT', referenceId: 'sout1' }),
        movement({ id: 'm-mutasi', referenceType: 'TRANSFER', referenceId: 'tr-mut' }),
        movement({ id: 'm-transfer', referenceType: 'TRANSFER', referenceId: 'tr-reg' }),
        movement({ id: 'm-opname', referenceType: 'OPNAME', referenceId: 'op1' }),
      ]);
      prisma.salesTransaction.findMany.mockResolvedValue([{ id: 'tx1', transactionNumber: 'TRX-001' }]);
      prisma.goodsReceipt.findMany.mockResolvedValue([{ id: 'gr1', grNumber: 'GR-001' }]);
      prisma.purchaseReturn.findMany.mockResolvedValue([{ id: 'pr1', returnNumber: 'RTP-001' }]);
      prisma.salesReturn.findMany.mockResolvedValue([{ id: 'sr1', returnNumber: 'RET-001' }]);
      prisma.serviceOrder.findMany.mockResolvedValue([
        { id: legacyServiceId, serviceNumber: 'SRV-OLD' },
      ]);
      prisma.serviceReturn.findMany.mockResolvedValue([{ id: 'svr1', returnNumber: 'RET-SRV-001' }]);
      prisma.stockIn.findMany.mockResolvedValue([{ id: 'sin1', documentNumber: 'SIN-001' }]);
      prisma.stockOut.findMany.mockResolvedValue([{ id: 'sout1', documentNumber: 'SOUT-001' }]);
      prisma.stockTransfer.findMany.mockResolvedValue([
        { id: 'tr-mut', transferNumber: 'TRF-MUT', transferType: 'mutasi' },
        { id: 'tr-reg', transferNumber: 'TRF-REG', transferType: 'transfer' },
      ]);
      prisma.stockOpname.findMany.mockResolvedValue([{ id: 'op1', opnameNumber: 'OP-001' }]);

      const res: any = await service.getStockMovementHistory({} as any);
      const byId = new Map(res.data.map((row: any) => [row.id, row]));

      expect(byId.get('m-sale')).toMatchObject({ referenceNumber: 'TRX-001', referenceSubType: null });
      expect(byId.get('m-purchase')).toMatchObject({ referenceNumber: 'GR-001' });
      expect(byId.get('m-purchase-return')).toMatchObject({ referenceNumber: 'RTP-001' });
      expect(byId.get('m-sales-return')).toMatchObject({ referenceNumber: 'RET-001' });
      expect(byId.get('m-service-legacy')).toMatchObject({
        referenceId: legacyServiceId,
        referenceNumber: 'SRV-OLD',
      });
      expect(byId.get('m-service-return')).toMatchObject({ referenceNumber: 'RET-SRV-001' });
      expect(byId.get('m-stock-in')).toMatchObject({ referenceNumber: 'SIN-001' });
      expect(byId.get('m-stock-out')).toMatchObject({ referenceNumber: 'SOUT-001' });
      expect(byId.get('m-mutasi')).toMatchObject({
        referenceNumber: 'TRF-MUT',
        referenceSubType: 'MUTASI',
      });
      expect(byId.get('m-transfer')).toMatchObject({
        referenceNumber: 'TRF-REG',
        referenceSubType: 'TRANSFER',
      });
      expect(byId.get('m-opname')).toMatchObject({ referenceNumber: 'OP-001' });

      expect(prisma.salesTransaction.findMany).toHaveBeenCalledTimes(1);
      expect(prisma.stockTransfer.findMany).toHaveBeenCalledTimes(1);
      expect(prisma.stockTransfer.findMany).toHaveBeenCalledWith(
        expect.objectContaining({ where: { id: { in: expect.arrayContaining(['tr-mut', 'tr-reg']) } } }),
      );
      expect(prisma.serviceOrder.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: { in: [legacyServiceId] } },
        }),
      );
    });
  });
});
