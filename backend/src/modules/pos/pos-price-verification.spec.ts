import { BadRequestException } from '@nestjs/common';
import { PosService } from './pos.service';

const BRANCH_ID = '11111111-1111-4111-8111-111111111111';
const WAREHOUSE_ID = '22222222-2222-4222-8222-222222222222';
const PRODUCT_ID = '33333333-3333-4333-8333-333333333333';
const CUSTOMER_ID = '44444444-4444-4444-8444-444444444444';

describe('PosService.createTransaction price verification', () => {
  const dto = (over: Record<string, any> = {}) => ({
    branchId: BRANCH_ID,
    warehouseId: WAREHOUSE_ID,
    customerId: CUSTOMER_ID,
    items: [
      {
        productId: PRODUCT_ID,
        quantity: 1,
        unitPrice: 90000,
      },
    ],
    taxPercentage: 0,
    payment: { method: 'cash', amount: 90000 },
    ...over,
  });

  const warehouse = {
    id: WAREHOUSE_ID,
    isActive: true,
    type: 'GOOD',
    outletId: BRANCH_ID,
    showOnPos: true,
  };

  const tierPrices = [
    {
      tierId: 'tier-user',
      price: 100000,
      tier: { level: 0, code: 'USER' },
    },
    {
      tierId: 'tier-gold',
      price: 90000,
      tier: { level: 2, code: 'GOLD' },
    },
  ];

  const product = {
    id: PRODUCT_ID,
    name: 'Produk A',
    sku: 'SKU-A',
    costPrice: 0,
    tierPrices,
    productStocks: [
      {
        id: 'stock-1',
        quantityAvailable: { toNumber: () => 10 },
        warehouseId: WAREHOUSE_ID,
        branchId: BRANCH_ID,
      },
    ],
  };

  const legacyProduct = {
    id: PRODUCT_ID,
    name: 'Produk Legacy',
    sku: 'SKU-LEGACY',
    costPrice: 0,
    productStocks: [
      {
        id: 'stock-1',
        quantityAvailable: { toNumber: () => 10 },
        warehouseId: WAREHOUSE_ID,
        branchId: BRANCH_ID,
      },
    ],
  };

  let service: PosService;
  let prisma: any;
  let tx: any;

  const paymentMethod = {
    code: 'cash',
    name: 'Tunai',
    isActive: true,
    showInPos: true,
  };

  const createdTransaction = (over: Record<string, any> = {}) => ({
    id: 'tx-1',
    transactionNumber: 'TRX-1',
    status: 'completed',
    paymentStatus: 'paid',
    isTransferOutlet: false,
    transactionType: 'pos',
    customerId: CUSTOMER_ID,
    subtotal: 90000,
    discountAmount: 0,
    taxAmount: 0,
    total: 90000,
    items: [],
    ...over,
  });

  beforeEach(() => {
    tx = {
      salesTransaction: {
        create: jest.fn().mockResolvedValue(createdTransaction()),
        findUnique: jest.fn(),
        update: jest.fn(),
      },
      branch: { findUnique: jest.fn() },
      warehouse: { findUnique: jest.fn() },
      product: { findMany: jest.fn() },
      productStock: { update: jest.fn().mockResolvedValue({}) },
      stockMovement: { create: jest.fn().mockResolvedValue({}) },
      payment: { create: jest.fn().mockResolvedValue({}) },
      paymentMethod: { findFirst: jest.fn().mockResolvedValue(paymentMethod) },
      stockOpname: { findFirst: jest.fn().mockResolvedValue(null) },
    };
    prisma = {
      salesTransaction: {
        findUnique: jest.fn().mockResolvedValue(null),
        findMany: jest.fn().mockResolvedValue([]),
      },
      warehouse: { findUnique: jest.fn().mockResolvedValue(warehouse) },
      product: { findMany: jest.fn().mockResolvedValue([product]) },
      customer: {
        findUnique: jest
          .fn()
          .mockResolvedValue({ tierId: 'tier-gold' }),
      },
      paymentMethod: { findFirst: jest.fn().mockResolvedValue(paymentMethod) },
      stockOpname: { findFirst: jest.fn().mockResolvedValue(null) },
      $transaction: jest.fn((fn: any) => fn(tx)),
    };
    service = new PosService(prisma);
  });

  it('accepts a non-manual item at the customer GOLD tier price and stores it', async () => {
    await service.createTransaction(
      dto({
        items: [
          { productId: PRODUCT_ID, quantity: 1, unitPrice: 90000 },
        ],
      }),
      'user-1',
    );

    expect(prisma.product.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        include: expect.objectContaining({
          tierPrices: expect.objectContaining({
            include: expect.objectContaining({
              tier: expect.any(Object),
            }),
          }),
        }),
      }),
    );
    expect(tx.salesTransaction.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          items: expect.objectContaining({
            create: expect.arrayContaining([
              expect.objectContaining({
                productId: PRODUCT_ID,
                unitPrice: 90000,
              }),
            ]),
          }),
        }),
      }),
    );
  });

  it('rejects a non-manual item priced at base T0 when the customer has GOLD tier price', async () => {
    let error: any;
    try {
      await service.createTransaction(
        dto({
          items: [
            { productId: PRODUCT_ID, quantity: 1, unitPrice: 100000 },
          ],
        }),
        'user-1',
      );
    } catch (e) {
      error = e;
    }

    expect(error).toBeInstanceOf(BadRequestException);
    expect(error.message).toMatch(/tidak sesuai/i);
    expect(tx.salesTransaction.create).not.toHaveBeenCalled();
  });

  it('accepts isManualPrice with an arbitrary unitPrice for a GOLD customer', async () => {
    await expect(
      service.createTransaction(
        dto({
          payment: { method: 'cash', amount: 50000 },
          items: [
            {
              productId: PRODUCT_ID,
              quantity: 1,
              unitPrice: 50000,
              isManualPrice: true,
            },
          ],
        }),
        'user-1',
      ),
    ).resolves.toBeDefined();

    expect(tx.salesTransaction.create).toHaveBeenCalled();
  });

  it('falls back to base T0 when customer tier has no pivot row (accepts base)', async () => {
    prisma.customer.findUnique.mockResolvedValue({ tierId: 'tier-silver' });

    await expect(
      service.createTransaction(
        dto({
          items: [
            { productId: PRODUCT_ID, quantity: 1, unitPrice: 100000 },
          ],
        }),
        'user-1',
      ),
    ).resolves.toBeDefined();

    expect(tx.salesTransaction.create).toHaveBeenCalled();
  });

  it('rejects non-base price when customer tier has no pivot row', async () => {
    prisma.customer.findUnique.mockResolvedValue({ tierId: 'tier-silver' });

    await expect(
      service.createTransaction(
        dto({
          items: [
            { productId: PRODUCT_ID, quantity: 1, unitPrice: 95000 },
          ],
        }),
        'user-1',
      ),
    ).rejects.toThrow(/tidak sesuai/i);
    expect(tx.salesTransaction.create).not.toHaveBeenCalled();
  });

  it('accepts base T0 price when no customer is selected', async () => {
    await expect(
      service.createTransaction(
        dto({
          customerId: undefined,
          items: [
            { productId: PRODUCT_ID, quantity: 1, unitPrice: 100000 },
          ],
        }),
        'user-1',
      ),
    ).resolves.toBeDefined();

    expect(tx.salesTransaction.create).toHaveBeenCalled();
  });

  it('rejects lower price when no customer is selected', async () => {
    await expect(
      service.createTransaction(
        dto({
          customerId: undefined,
          items: [
            { productId: PRODUCT_ID, quantity: 1, unitPrice: 95000 },
          ],
        }),
        'user-1',
      ),
    ).rejects.toThrow(/tidak sesuai/i);
    expect(tx.salesTransaction.create).not.toHaveBeenCalled();
  });

  it('skips validation for legacy products without tierPrices and sellingPrice', async () => {
    prisma.product.findMany.mockResolvedValue([legacyProduct]);

    await expect(
      service.createTransaction(
        dto({
          payment: { method: 'cash', amount: 50000 },
          items: [
            { productId: PRODUCT_ID, quantity: 1, unitPrice: 50000 },
          ],
        }),
        'user-1',
      ),
    ).resolves.toBeDefined();

    expect(tx.salesTransaction.create).toHaveBeenCalled();
  });

  it('stores the manual price marker in notes for a manual draft item', async () => {
    tx.salesTransaction.create.mockResolvedValue(
      createdTransaction({
        id: 'draft-1',
        transactionNumber: 'TRX-DRAFT',
        status: 'draft',
        paymentStatus: 'pending',
        total: 50000,
        subtotal: 50000,
      }),
    );

    await service.createTransaction(
      dto({
        status: 'draft',
        payment: undefined,
        items: [
          {
            productId: PRODUCT_ID,
            quantity: 1,
            unitPrice: 50000,
            isManualPrice: true,
          },
        ],
      }),
      'user-1',
    );

    expect(tx.salesTransaction.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          items: expect.objectContaining({
            create: expect.arrayContaining([
              expect.objectContaining({
                productId: PRODUCT_ID,
                notes: expect.stringContaining('__pos_manual_price__'),
              }),
            ]),
          }),
        }),
      }),
    );
  });

  it('ignores an inactive customer tier and falls back to base rank0 pricing', async () => {
    prisma.customer.findUnique.mockResolvedValue({
      tierId: 'tier-gold',
      tier: { isActive: false, deletedAt: null },
    });

    await expect(
      service.createTransaction(
        dto({
          payment: { method: 'cash', amount: 100000 },
          items: [
            { productId: PRODUCT_ID, quantity: 1, unitPrice: 100000 },
          ],
        }),
        'user-1',
      ),
    ).resolves.toBeDefined();
    expect(prisma.customer.findUnique).toHaveBeenCalledWith({
      where: { id: CUSTOMER_ID },
      select: {
        tierId: true,
        tier: { select: { isActive: true, deletedAt: true } },
      },
    });

    await expect(
      service.createTransaction(
        dto({
          items: [
            { productId: PRODUCT_ID, quantity: 1, unitPrice: 90000 },
          ],
        }),
        'user-1',
      ),
    ).rejects.toThrow(/tidak sesuai/i);
  });

  it('ignores a deleted customer tier and falls back to base rank0 pricing', async () => {
    prisma.customer.findUnique.mockResolvedValue({
      tierId: 'tier-gold',
      tier: { isActive: true, deletedAt: new Date('2026-12-01T00:00:00.000Z') },
    });

    await expect(
      service.createTransaction(
        dto({
          payment: { method: 'cash', amount: 100000 },
          items: [
            { productId: PRODUCT_ID, quantity: 1, unitPrice: 100000 },
          ],
        }),
        'user-1',
      ),
    ).resolves.toBeDefined();
    expect(tx.salesTransaction.create).toHaveBeenCalled();
  });
});

describe('PosService draft parity', () => {
  const draftTierPrices = [
    {
      tierId: 'tier-user',
      price: 100000,
      tier: { level: 0, code: 'USER' },
    },
    {
      tierId: 'tier-gold',
      price: 90000,
      tier: { level: 2, code: 'GOLD' },
    },
  ];
  const draftProduct = {
    id: PRODUCT_ID,
    name: 'Produk A',
    sku: 'SKU-A',
    barcode: '899',
    sellingPrice: 100000,
    tierPrices: draftTierPrices,
  };
  const customerWithTier = {
    id: CUSTOMER_ID,
    name: 'Budi Santoso',
    tierId: 'tier-gold',
    tier: { id: 'tier-gold', code: 'GOLD', name: 'Gold', level: 2 },
  };
  const draftItem = (over: Record<string, any> = {}) => ({
    id: 'item-1',
    productId: PRODUCT_ID,
    productName: 'Produk A',
    productSku: 'SKU-A',
    quantity: 1,
    unitPrice: 50000,
    discountAmount: 0,
    subtotal: 50000,
    notes: 'catatan\n__pos_manual_price__',
    product: { ...draftProduct },
    ...over,
  });
  const draftRow = (over: Record<string, any> = {}) => ({
    id: 'draft-1',
    status: 'draft',
    paymentTermId: null,
    items: [draftItem()],
    customer: customerWithTier,
    ...over,
  });

  const expectDraftParity = (result: any) => {
    expect(result.customer.tier).toEqual({
      id: 'tier-gold',
      code: 'GOLD',
      name: 'Gold',
      level: 2,
    });
    expect(result.items[0]).toMatchObject({
      basePrice: 100000,
      tierPrices: draftTierPrices,
      isManualPrice: true,
      notes: 'catatan',
    });
    expect(result.items[0].notes).not.toContain('__pos_manual_price__');
  };

  const expectDraftIncludes = (args: any) => {
    expect(args.include.customer).toEqual({
      include: {
        tier: {
          select: { id: true, code: true, name: true, level: true },
        },
      },
    });
    expect(args.include.items).toEqual({
      include: {
        product: {
          select: {
            id: true,
            name: true,
            sku: true,
            barcode: true,
            tierPrices: {
              include: { tier: { select: { level: true, code: true } } },
            },
          },
        },
      },
    });
  };

  it('listDrafts returns customer.tier and serialized items', async () => {
    const prisma: any = {
      salesTransaction: {
        findMany: jest.fn().mockResolvedValue([draftRow()]),
      },
      paymentTerm: { findMany: jest.fn().mockResolvedValue([]) },
    };
    const service = new PosService(prisma);

    const res: any = await service.listDrafts();

    expectDraftParity(res.data[0]);
    expectDraftIncludes(prisma.salesTransaction.findMany.mock.calls[0][0]);
  });

  it('getDraft returns customer.tier and serialized items', async () => {
    const prisma: any = {
      salesTransaction: {
        findUnique: jest.fn().mockResolvedValue(draftRow()),
      },
      paymentTerm: { findUnique: jest.fn().mockResolvedValue(null) },
    };
    const service = new PosService(prisma);

    const res: any = await service.getDraft('draft-1');

    expectDraftParity(res);
    expectDraftIncludes(prisma.salesTransaction.findUnique.mock.calls[0][0]);
  });

  it('updateDraft returns customer.tier and serialized items', async () => {
    const existing = {
      id: 'draft-1',
      status: 'draft',
      branchId: BRANCH_ID,
      customerId: CUSTOMER_ID,
      paymentTermId: null,
      warehouseId: WAREHOUSE_ID,
      isTransferOutlet: false,
      isManualNote: false,
      isShipped: false,
      shippingCost: 0,
      downPaymentAmount: 0,
      discountAmount: 0,
      taxPercentage: 0,
      items: [],
    };
    const tx: any = {
      salesTransaction: {
        findUnique: jest.fn().mockResolvedValue(existing),
        update: jest.fn().mockResolvedValue({
          ...existing,
          customer: customerWithTier,
          items: [draftItem()],
        }),
      },
      branch: {
        findUnique: jest.fn().mockResolvedValue({
          id: BRANCH_ID,
          isActive: true,
          type: 'SALES',
        }),
      },
      warehouse: {
        findUnique: jest.fn().mockResolvedValue({
          id: WAREHOUSE_ID,
          isActive: true,
          type: 'GOOD',
          outletId: BRANCH_ID,
        }),
      },
      product: { findMany: jest.fn().mockResolvedValue([draftProduct]) },
      customer: {
        findUnique: jest.fn().mockResolvedValue({
          tierId: 'tier-gold',
          tier: { isActive: true, deletedAt: null },
        }),
      },
      paymentTerm: { findUnique: jest.fn().mockResolvedValue(null) },
    };
    const prisma: any = {
      $transaction: jest.fn((fn: any) => fn(tx)),
    };
    const service = new PosService(prisma);

    const res: any = await service.updateDraft(
      'draft-1',
      {
        branchId: BRANCH_ID,
        warehouseId: WAREHOUSE_ID,
        customerId: CUSTOMER_ID,
        taxPercentage: 0,
        items: [
          {
            productId: PRODUCT_ID,
            quantity: 1,
            unitPrice: 50000,
            isManualPrice: true,
            notes: 'catatan',
          },
        ],
      } as any,
      'user-1',
      ['SUPERADMIN'],
    );

    expectDraftParity(res);
    expectDraftIncludes(tx.salesTransaction.update.mock.calls[0][0]);
    expect(res.items[0].notes).toBe('catatan');
  });
});
