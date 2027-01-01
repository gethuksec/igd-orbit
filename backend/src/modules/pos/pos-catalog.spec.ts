import { PosService } from './pos.service';

describe('PosService.getCatalog (IGDERP-244)', () => {
  let service: PosService;
  let prisma: any;

  const productRows = [
    {
      id: 'p1',
      name: 'Laptop Fan ASUS',
      sku: 'SPR-007',
      barcode: '8999999014001',
      sellingPrice: { toNumber: () => 450000 },
      tierPrices: [
        { tierId: 't-user', price: 450000, tier: { level: 0, code: 'USER' } },
        { tierId: 't-silver', price: 400000, tier: { level: 1, code: 'SILVER' } },
      ],
      unitId: 'u1',
      productStocks: [{ quantityAvailable: { toNumber: () => 14, valueOf: () => 14 } }],
    },
    {
      id: 'p2',
      name: 'Baterai Tanam',
      sku: 'BAT-001',
      barcode: null,
      sellingPrice: { toNumber: () => 120000 },
      tierPrices: [],
      unitId: 'u1',
      productStocks: [],
    },
  ];
  const customerRows = [
    {
      id: 'c1',
      customerCode: 'C-001',
      name: 'Budi Santoso',
      phone: '0811',
      alternatePhone: '0822',
      email: null,
      subdistrict: 'Kalisat',
      city: 'Jember',
      province: 'Jawa Timur',
      tierId: 't-silver',
      depositBalance: { toNumber: () => 150000 },
      tier: { id: 't-silver', code: 'SILVER', name: 'Silver' },
    },
  ];

  beforeEach(() => {
    prisma = {
      product: { findMany: jest.fn().mockResolvedValue(productRows) },
      customer: { findMany: jest.fn().mockResolvedValue(customerRows) },
      customerTier: { findUnique: jest.fn() },
    };
    service = new PosService(prisma);
  });

  it('returns drop-in search shapes with warehouse-scoped available', async () => {
    const res: any = await service.getCatalog('wh-1');
    expect(res.products).toHaveLength(2);
    expect(res.products[0]).toMatchObject({
      id: 'p1',
      name: 'Laptop Fan ASUS',
      sku: 'SPR-007',
      barcode: '8999999014001',
      available: 14,
    });
    expect(res.products[0].productStocks).toBeUndefined();
    // D1: catalog ships T0 + raw pivot rows (T1 resolved client-side)
    expect(res.products[0].t0).toBe(450000);
    expect(res.products[0].tierPrices).toEqual([
      { tierId: 't-user', price: 450000, tier: { level: 0, code: 'USER' } },
      { tierId: 't-silver', price: 400000, tier: { level: 1, code: 'SILVER' } },
    ]);
    // no stock row for this warehouse → null (same as searchProducts)
    expect(res.products[1].available).toBeNull();
    // D2/D3: tier name (DB name) + kontak fallback + deposit number
    expect(res.customers[0]).toMatchObject({
      id: 'c1',
      city: 'Jember',
      province: 'Jawa Timur',
      tierName: 'Silver',
      kontak: '0811',
      deposit: 150000,
    });
    expect(res.warehouseId).toBe('wh-1');
    expect(typeof res.cachedAt).toBe('string');
    // drop-in for addProductToRow: price resolves from sellingPrice
    expect(Number(res.products[0].sellingPrice.toNumber())).toBe(450000);
  });

  it('kontak falls back to alternatePhone when phone is null', async () => {
    prisma.customer.findMany.mockResolvedValueOnce([
      {
        ...customerRows[0],
        phone: null,
        tier: { id: 't-silver', code: 'SILVER', name: 'Silver' },
      },
    ]);
    const res: any = await service.getCatalog('wh-1');
    expect(res.customers[0].kontak).toBe('0822');
  });

  it('without warehouseId omits the stock join and maps available to null', async () => {
    const res: any = await service.getCatalog(undefined);
    expect(
      prisma.product.findMany.mock.calls[0][0].select.productStocks,
    ).toBe(false);
    expect(res.products[0].available).toBeNull();
    expect(res.warehouseId).toBeNull();
  });

  it('only pulls active rows with a safety cap', async () => {
    await service.getCatalog('wh-1');
    const pArgs = prisma.product.findMany.mock.calls[0][0];
    const cArgs = prisma.customer.findMany.mock.calls[0][0];
    expect(pArgs.where).toEqual({ isActive: true });
    expect(cArgs.where).toEqual({ isActive: true });
    expect(cArgs.select).toEqual(
      expect.objectContaining({ city: true, province: true }),
    );
    expect(pArgs.take).toBe(5000);
    expect(cArgs.take).toBe(5000);
  });

  it('exposes tier.level plus tierCode and tierLevel', async () => {
    prisma.customer.findMany.mockResolvedValueOnce([
      {
        ...customerRows[0],
        tier: { id: 't-gold', code: 'GOLD', name: 'Gold', level: 2 },
      },
    ]);
    const res: any = await service.getCatalog('wh-1');
    expect(res.customers[0]).toMatchObject({
      tier: { id: 't-gold', code: 'GOLD', name: 'Gold', level: 2 },
      tierName: 'Gold',
      tierCode: 'GOLD',
      tierLevel: 2,
    });
    const cArgs = prisma.customer.findMany.mock.calls[0][0];
    expect(cArgs.select.tier).toEqual({
      select: { id: true, code: true, name: true, level: true },
    });
  });
});

describe('PosService.searchProducts tier pricing (D1, pivot)', () => {
  it('resolves T1 from the product_tier_prices row for the tier', async () => {
    const product = {
      id: 'p1',
      name: 'Charger 25W',
      sku: 'ACC-003',
      barcode: '8999999014003',
      sellingPrice: { toNumber: () => 150000 },
      tierPrices: [
        { tierId: 'tier-user-id', price: 150000, tier: { level: 0, code: 'USER' } },
        { tierId: 'tier-silver-id', price: 135000, tier: { level: 1, code: 'SILVER' } },
      ],
      unitId: 'u1',
      productStocks: [{ quantityAvailable: 24 }],
    };
    const prisma: any = {
      product: { findMany: jest.fn().mockResolvedValue([product]) },
    };
    const service = new PosService(prisma);
    const res: any = await service.searchProducts('charger', 20, 'wh-1', 'tier-silver-id');
    // full pivot rows ship so the client can reprice when the customer tier changes
    expect(prisma.product.findMany.mock.calls[0][0].select.tierPrices).toEqual({
      include: { tier: { select: { level: true, code: true } } },
    });
    expect(res[0].t0).toBe(150000);
    expect(res[0].t1).toBe(135000);
    expect(res[0].available).toBe(24);
  });

  it('returns t1 null without a tier and selects all pivot rows', async () => {
    const product = {
      id: 'p1',
      name: 'Charger 25W',
      sku: 'ACC-003',
      barcode: '8999999014003',
      sellingPrice: { toNumber: () => 150000 },
      tierPrices: [
        { tierId: 'tier-user-id', price: 150000, tier: { level: 0, code: 'USER' } },
        { tierId: 'tier-silver-id', price: 135000, tier: { level: 1, code: 'SILVER' } },
      ],
      unitId: 'u1',
      productStocks: [{ quantityAvailable: 24 }],
    };
    const prisma: any = {
      product: { findMany: jest.fn().mockResolvedValue([product]) },
      customerTier: { findUnique: jest.fn() },
    };
    const service = new PosService(prisma);
    const res: any = await service.searchProducts('charger', 20, 'wh-1');
    expect(prisma.customerTier.findUnique).not.toHaveBeenCalled();
    expect(res[0].t0).toBe(150000);
    expect(res[0].t1).toBeNull();
  });

  it('ignores zero/negative pivot prices (sparse-row fallback to T0)', async () => {
    const product = {
      id: 'p1',
      name: 'Charger 25W',
      sku: 'ACC-003',
      barcode: '8999999014003',
      sellingPrice: { toNumber: () => 150000 },
      tierPrices: [{ tierId: 'tier-silver-id', price: 0 }],
      unitId: 'u1',
      productStocks: [],
    };
    const prisma: any = {
      product: { findMany: jest.fn().mockResolvedValue([product]) },
    };
    const service = new PosService(prisma);
    const res: any = await service.searchProducts('charger', 20, 'wh-1', 'tier-silver-id');
    expect(res[0].t1).toBeNull();
  });
});

describe('PosService.searchCustomers (D2/D3)', () => {
  it('returns tier name, kontak fallback, and numeric deposit', async () => {
    const row = {
      id: 'c1',
      customerCode: 'C-001',
      name: 'Budi Santoso',
      phone: null,
      alternatePhone: '0822',
      email: null,
      subdistrict: 'Kalisat',
      city: 'Jember',
      province: 'Jawa Timur',
      tierId: 't-gold',
      depositBalance: { toNumber: () => 1250000 },
      tier: { id: 't-gold', code: 'GOLD', name: 'Gold' },
    };
    const prisma: any = {
      customer: { findMany: jest.fn().mockResolvedValue([row]) },
    };
    const service = new PosService(prisma);
    const res: any = await service.searchCustomers('budi');
    expect(res[0]).toMatchObject({
      city: 'Jember',
      province: 'Jawa Timur',
      tierName: 'Gold',
      kontak: '0822',
      deposit: 1250000,
    });
    // alternatePhone is searchable (IGDERP-392 token-AND shape)
    const args = prisma.customer.findMany.mock.calls[0][0];
    expect(args.select).toEqual(
      expect.objectContaining({ city: true, province: true }),
    );
    expect(args.where.OR).toContainEqual({
      alternatePhone: { contains: 'budi', mode: 'insensitive' },
    });
  });

  it('returns tier.level, tierCode, and tierLevel', async () => {
    const row = {
      id: 'c1',
      customerCode: 'C-001',
      name: 'Budi Santoso',
      phone: '0811',
      alternatePhone: null,
      email: null,
      subdistrict: 'Kalisat',
      city: 'Jember',
      province: 'Jawa Timur',
      tierId: 't-gold',
      depositBalance: { toNumber: () => 1250000 },
      tier: { id: 't-gold', code: 'GOLD', name: 'Gold', level: 2 },
    };
    const prisma: any = {
      customer: { findMany: jest.fn().mockResolvedValue([row]) },
    };
    const service = new PosService(prisma);
    const res: any = await service.searchCustomers('budi');
    expect(res[0]).toMatchObject({
      tier: { id: 't-gold', code: 'GOLD', name: 'Gold', level: 2 },
      tierName: 'Gold',
      tierCode: 'GOLD',
      tierLevel: 2,
    });
    const args = prisma.customer.findMany.mock.calls[0][0];
    expect(args.select.tier).toEqual({
      select: { id: true, code: true, name: true, level: true },
    });
  });
});
