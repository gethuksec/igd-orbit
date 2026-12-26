import { PosService } from './pos.service';

const BRANCH_ID = '11111111-1111-4111-8111-111111111111';
const WAREHOUSE_ID = '22222222-2222-4222-8222-222222222222';
const PRODUCT_ID = '33333333-3333-4333-8333-333333333333';
const CUSTOMER_ID = '44444444-4444-4444-8444-444444444444';

describe('PosService customer tier auto-upgrade', () => {
  const dto = (over: Record<string, any> = {}) => ({
    branchId: BRANCH_ID,
    warehouseId: WAREHOUSE_ID,
    customerId: CUSTOMER_ID,
    items: [{ productId: PRODUCT_ID, quantity: 2, unitPrice: 50000 }],
    taxPercentage: 0,
    payment: { method: 'cash', amount: 100000 },
    ...over,
  });

  const warehouse = {
    id: WAREHOUSE_ID,
    isActive: true,
    type: 'GOOD',
    outletId: BRANCH_ID,
    showOnPos: true,
  };

  const product = {
    id: PRODUCT_ID,
    name: 'Produk A',
    sku: 'SKU-A',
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
  let customersService: any;
  let transferOutlet: any;

  beforeEach(() => {
    tx = {
      salesTransaction: {
        create: jest.fn(),
        findUnique: jest.fn(),
        update: jest.fn(),
      },
      branch: { findUnique: jest.fn() },
      warehouse: { findUnique: jest.fn() },
      product: { findMany: jest.fn() },
      productStock: { update: jest.fn().mockResolvedValue({}) },
      stockMovement: { create: jest.fn().mockResolvedValue({}) },
      payment: { create: jest.fn().mockResolvedValue({}) },
      paymentMethod: {
        findFirst: jest.fn().mockResolvedValue({
          code: 'cash',
          name: 'Tunai',
          isActive: true,
          showInPos: true,
        }),
      },
      stockOpname: { findFirst: jest.fn().mockResolvedValue(null) },
    };
    prisma = {
      salesTransaction: { findUnique: jest.fn().mockResolvedValue(null) },
      warehouse: { findUnique: jest.fn().mockResolvedValue(warehouse) },
      product: { findMany: jest.fn().mockResolvedValue([product]) },
      paymentMethod: {
        findFirst: jest.fn().mockResolvedValue({
          code: 'cash',
          name: 'Tunai',
          isActive: true,
          showInPos: true,
        }),
      },
      stockOpname: { findFirst: jest.fn().mockResolvedValue(null) },
      $transaction: jest.fn((fn: any) => fn(tx)),
    };
    customersService = {
      checkAndUpgradeTier: jest.fn().mockResolvedValue(undefined),
    };
    transferOutlet = {
      validateTransferOutlet: jest.fn().mockResolvedValue({
        sellerBranch: { id: BRANCH_ID },
        targetBranch: { id: 'target-branch' },
        sellerSupplier: { id: 'supplier-1' },
        targetWarehouse: { id: 'target-warehouse' },
      }),
      executeOnFinalize: jest.fn().mockResolvedValue({}),
    };
    service = new PosService(
      prisma,
      undefined,
      undefined,
      undefined,
      undefined,
      transferOutlet,
      customersService,
    );
  });

  it('triggers checkAndUpgradeTier for a paid completed non-transfer sale', async () => {
    tx.salesTransaction.create.mockResolvedValue({
      id: 'tx-1',
      transactionNumber: 'TRX-1',
      status: 'completed',
      paymentStatus: 'paid',
      isTransferOutlet: false,
      transactionType: 'pos',
      customerId: CUSTOMER_ID,
      subtotal: 100000,
      discountAmount: 0,
      taxAmount: 0,
      shippingCost: 0,
    });

    await service.createTransaction(dto(), 'user-1');

    expect(customersService.checkAndUpgradeTier).toHaveBeenCalledWith(
      CUSTOMER_ID,
    );
  });

  it('does not trigger for an unpaid/pending sale', async () => {
    tx.salesTransaction.create.mockResolvedValue({
      id: 'tx-2',
      transactionNumber: 'TRX-2',
      status: 'pending',
      paymentStatus: 'pending',
      isTransferOutlet: false,
      transactionType: 'pos',
      customerId: CUSTOMER_ID,
      subtotal: 100000,
      discountAmount: 0,
      taxAmount: 0,
      shippingCost: 0,
    });

    await service.createTransaction(
      dto({ payment: undefined, status: 'pending' }),
      'user-1',
    );

    expect(customersService.checkAndUpgradeTier).not.toHaveBeenCalled();
  });

  it('does not trigger for a partially paid sale', async () => {
    tx.salesTransaction.create.mockResolvedValue({
      id: 'tx-3',
      transactionNumber: 'TRX-3',
      status: 'completed',
      paymentStatus: 'partial',
      isTransferOutlet: false,
      transactionType: 'pos',
      customerId: CUSTOMER_ID,
      subtotal: 100000,
      discountAmount: 0,
      taxAmount: 0,
      shippingCost: 0,
    });

    await service.createTransaction(dto({ status: 'completed' }), 'user-1');

    expect(customersService.checkAndUpgradeTier).not.toHaveBeenCalled();
  });

  it('does not trigger for a draft sale', async () => {
    tx.salesTransaction.create.mockResolvedValue({
      id: 'draft-1',
      transactionNumber: 'TRX-DRAFT',
      status: 'draft',
      paymentStatus: 'pending',
      isTransferOutlet: false,
      transactionType: 'pos',
      customerId: CUSTOMER_ID,
      subtotal: 100000,
      discountAmount: 0,
      taxAmount: 0,
      shippingCost: 0,
    });

    await service.createTransaction(dto({ status: 'draft' }), 'user-1');

    expect(customersService.checkAndUpgradeTier).not.toHaveBeenCalled();
  });

  it('does not trigger for a transfer-outlet sale', async () => {
    tx.salesTransaction.create.mockResolvedValue({
      id: 'tx-to-1',
      transactionNumber: 'TRX-TO',
      status: 'completed',
      paymentStatus: 'paid',
      isTransferOutlet: true,
      transactionType: 'pos',
      customerId: CUSTOMER_ID,
      subtotal: 100000,
      discountAmount: 0,
      taxAmount: 0,
      shippingCost: 0,
    });

    await service.createTransaction(
      dto({
        isTransferOutlet: true,
        targetWarehouseId: 'target-warehouse',
        payment: { method: 'cash', amount: 10000 },
      }),
      'user-1',
    );

    expect(customersService.checkAndUpgradeTier).not.toHaveBeenCalled();
  });

  it('triggers checkAndUpgradeTier when a draft is finalized as paid', async () => {
    const draft = {
      id: 'draft-2',
      status: 'draft',
      branchId: BRANCH_ID,
      customerId: CUSTOMER_ID,
      paymentTermId: null,
      warehouseId: WAREHOUSE_ID,
      transactionNumber: 'TRX-DRAFT-2',
      invoiceDate: new Date('2026-12-25T00:00:00.000Z'),
      subtotal: 100000,
      discountAmount: 0,
      taxAmount: 0,
      shippingCost: 0,
      total: 100000,
      paymentStatus: 'pending',
      isTransferOutlet: false,
      isManualNote: false,
      items: [
        {
          productId: PRODUCT_ID,
          quantity: 2,
          unitPrice: 50000,
          discountAmount: 0,
          subtotal: 100000,
        },
      ],
      payments: [],
    };
    const updated = {
      ...draft,
      status: 'completed',
      paymentStatus: 'paid',
      transactionType: 'pos',
    };
    tx.salesTransaction.findUnique.mockResolvedValue(draft);
    tx.salesTransaction.update.mockResolvedValue(updated);
    tx.branch.findUnique.mockResolvedValue({
      id: BRANCH_ID,
      isActive: true,
      type: 'SALES',
    });
    tx.warehouse.findUnique.mockResolvedValue(warehouse);
    tx.product.findMany.mockResolvedValue([product]);

    await service.finalizeDraft(
      'draft-2',
      { payment: { method: 'cash', amount: 100000 } },
      'user-1',
    );

    expect(customersService.checkAndUpgradeTier).toHaveBeenCalledWith(
      CUSTOMER_ID,
    );
  });

  it('catches tier-check errors and still resolves the committed sale', async () => {
    tx.salesTransaction.create.mockResolvedValue({
      id: 'tx-4',
      transactionNumber: 'TRX-4',
      status: 'completed',
      paymentStatus: 'paid',
      isTransferOutlet: false,
      transactionType: 'pos',
      customerId: CUSTOMER_ID,
      subtotal: 100000,
      discountAmount: 0,
      taxAmount: 0,
      shippingCost: 0,
    });
    customersService.checkAndUpgradeTier.mockRejectedValue(
      new Error('tier check boom'),
    );
    const warnSpy = jest
      .spyOn((service as any).logger, 'warn')
      .mockImplementation(() => undefined);

    await expect(
      service.createTransaction(dto(), 'user-1'),
    ).resolves.toEqual(expect.objectContaining({ id: 'tx-4' }));

    expect(customersService.checkAndUpgradeTier).toHaveBeenCalledWith(
      CUSTOMER_ID,
    );
    expect(warnSpy).toHaveBeenCalled();
  });
});
