import { PosTransferOutletService } from './pos-transfer-outlet.service';
import { PosService } from './pos.service';

const SELLER_BRANCH_ID = '11111111-1111-4111-8111-111111111111';
const TARGET_BRANCH_ID = '22222222-2222-4222-8222-222222222222';
const SOURCE_WAREHOUSE_ID = '33333333-3333-4333-8333-333333333333';
const TARGET_WAREHOUSE_ID = '44444444-4444-4444-8444-444444444444';
const PRODUCT_ID = '55555555-5555-4555-8555-555555555555';
const CUSTOMER_ID = '66666666-6666-4666-8666-666666666666';
const TERM_ID = '77777777-7777-4777-8777-777777777777';
const SUPPLIER_ID = '88888888-8888-4888-8888-888888888888';

const SELLER_BRANCH = {
  id: SELLER_BRANCH_ID,
  name: 'Outlet Penjual',
  isActive: true,
  type: 'SALES',
  outletLevel: 1,
};
const TARGET_BRANCH = {
  id: TARGET_BRANCH_ID,
  name: 'Outlet Tujuan',
  isActive: true,
  type: 'SALES',
  outletLevel: 1,
};
const SELLER_SUPPLIER = {
  id: SUPPLIER_ID,
  name: 'PT Outlet Penjual',
  linkedBranchId: SELLER_BRANCH_ID,
  isActive: true,
};
const TARGET_WAREHOUSE = {
  id: TARGET_WAREHOUSE_ID,
  name: 'Gudang Tujuan',
  isActive: true,
  type: 'GOOD',
  scope: 'OUTLET',
  outletId: TARGET_BRANCH_ID,
};
const SOURCE_WAREHOUSE = {
  id: SOURCE_WAREHOUSE_ID,
  name: 'Gudang Penjual',
  isActive: true,
  type: 'GOOD',
  scope: 'OUTLET',
  outletId: SELLER_BRANCH_ID,
  showOnPos: true,
};
const PRODUCT = {
  id: PRODUCT_ID,
  name: 'Produk A',
  sku: 'SKU-A',
  costPrice: 0,
  productStocks: [],
};
const CREDIT_TERM = {
  id: TERM_ID,
  code: 'NET30',
  name: '30 Hari',
  days: 30,
  isSystem: false,
};

describe('PosTransferOutletService.validateTransferOutlet', () => {
  let service: PosTransferOutletService;
  let tx: any;

  const input = (over: Record<string, any> = {}) => ({
    branchId: SELLER_BRANCH_ID,
    customerId: CUSTOMER_ID,
    paymentTermId: TERM_ID,
    isManualNote: false,
    targetWarehouseId: TARGET_WAREHOUSE_ID,
    dpAmount: 0,
    grandTotal: 100000,
    items: [{ productId: PRODUCT_ID, quantity: 2, unitPrice: 50000 }],
    products: [{ ...PRODUCT }],
    requireStock: false,
    sourceWarehouseId: SOURCE_WAREHOUSE_ID,
    ...over,
  });

  beforeEach(() => {
    tx = {
      companySetting: { findUnique: jest.fn().mockResolvedValue(null) },
      branch: {
        findUnique: jest.fn(async ({ where }: any) => {
          if (where.id === SELLER_BRANCH_ID) return { ...SELLER_BRANCH };
          if (where.id === TARGET_BRANCH_ID) return { ...TARGET_BRANCH };
          return null;
        }),
      },
      paymentTerm: { findUnique: jest.fn().mockResolvedValue({ ...CREDIT_TERM }) },
      customer: {
        findUnique: jest.fn().mockResolvedValue({
          id: CUSTOMER_ID,
          linkedBranchId: TARGET_BRANCH_ID,
        }),
      },
      supplier: { findFirst: jest.fn().mockResolvedValue({ ...SELLER_SUPPLIER }) },
      warehouse: { findUnique: jest.fn().mockResolvedValue({ ...TARGET_WAREHOUSE }) },
      stockOpname: { findFirst: jest.fn().mockResolvedValue(null) },
      product: { findMany: jest.fn().mockResolvedValue([{ ...PRODUCT }]) },
      productStock: {
        findUnique: jest.fn().mockResolvedValue({ quantityAvailable: 100 }),
      },
    };
    service = new PosTransferOutletService();
  });

  it('returns the resolved seller/target outlet data on a valid request', async () => {
    const result = await service.validateTransferOutlet(tx, input());

    expect(result.sellerBranch).toMatchObject({ id: SELLER_BRANCH_ID });
    expect(result.targetBranch).toMatchObject({ id: TARGET_BRANCH_ID });
    expect(result.sellerSupplier).toMatchObject({ id: SUPPLIER_ID });
    expect(result.targetWarehouse).toMatchObject({ id: TARGET_WAREHOUSE_ID });
  });

  it('rejects when the company option is disabled', async () => {
    tx.companySetting.findUnique.mockResolvedValue({
      key: 'pos_transfer_outlet_enabled',
      value: false,
    });

    await expect(service.validateTransferOutlet(tx, input())).rejects.toThrow(
      'Fitur Penjualan Transfer Antar Outlet belum diaktifkan di Pengaturan Umum',
    );
  });

  it('rejects when the company option object is disabled', async () => {
    tx.companySetting.findUnique.mockResolvedValue({
      key: 'pos_transfer_outlet_enabled',
      value: { enabled: false },
    });

    await expect(service.validateTransferOutlet(tx, input())).rejects.toThrow(
      'Fitur Penjualan Transfer Antar Outlet belum diaktifkan di Pengaturan Umum',
    );
  });

  it('rejects a seller outlet whose level is not 1', async () => {
    tx.branch.findUnique.mockResolvedValueOnce({
      ...SELLER_BRANCH,
      outletLevel: 2,
    });

    await expect(service.validateTransferOutlet(tx, input())).rejects.toThrow(
      'Transfer Outlet hanya dapat dilakukan oleh outlet Level 1',
    );
  });

  it('rejects a system Tunai payment term', async () => {
    tx.paymentTerm.findUnique.mockResolvedValue({
      ...CREDIT_TERM,
      name: 'Tunai',
      days: 0,
      isSystem: true,
    });

    await expect(service.validateTransferOutlet(tx, input())).rejects.toThrow(
      'Transfer Outlet wajib menggunakan termin Kredit',
    );
  });

  it('rejects manual note', async () => {
    await expect(
      service.validateTransferOutlet(tx, input({ isManualNote: true })),
    ).rejects.toThrow('Transfer Outlet tidak dapat digunakan bersama Nota Manual');
  });

  it('rejects a customer without a linked target outlet', async () => {
    tx.customer.findUnique.mockResolvedValue({
      id: CUSTOMER_ID,
      linkedBranchId: null,
    });

    await expect(service.validateTransferOutlet(tx, input())).rejects.toThrow(
      'Pelanggan yang dipilih bukan outlet tujuan yang valid untuk Transfer Outlet',
    );
  });

  it('rejects self-transfer (target outlet equals seller outlet)', async () => {
    tx.customer.findUnique.mockResolvedValue({
      id: CUSTOMER_ID,
      linkedBranchId: SELLER_BRANCH_ID,
    });

    await expect(service.validateTransferOutlet(tx, input())).rejects.toThrow(
      'Pelanggan yang dipilih bukan outlet tujuan yang valid untuk Transfer Outlet',
    );
  });

  it('rejects a seller outlet without an active linked supplier', async () => {
    tx.supplier.findFirst.mockResolvedValue(null);

    await expect(service.validateTransferOutlet(tx, input())).rejects.toThrow(
      'Outlet penjual belum terhubung ke data Supplier internal; atur di detail cabang',
    );
  });

  it('rejects a target warehouse belonging to another outlet', async () => {
    tx.warehouse.findUnique.mockResolvedValue({
      ...TARGET_WAREHOUSE,
      outletId: SELLER_BRANCH_ID,
    });

    await expect(service.validateTransferOutlet(tx, input())).rejects.toThrow(
      'Gudang Tujuan tidak valid atau bukan milik outlet tujuan',
    );
  });

  it('rejects a frozen target warehouse', async () => {
    tx.stockOpname.findFirst.mockResolvedValue({
      opnameNumber: 'SO-FREEZE-001',
      warehouseId: TARGET_WAREHOUSE_ID,
    });

    await expect(service.validateTransferOutlet(tx, input())).rejects.toThrow(
      /frozen|dibekukan/i,
    );
  });

  it('rejects package products', async () => {
    await expect(
      service.validateTransferOutlet(
        tx,
        input({ products: [{ ...PRODUCT, productType: 'PACKAGE' }] }),
      ),
    ).rejects.toThrow(
      'Produk paket tidak dapat diproses dengan Modul Transfer Outlet',
    );

    await expect(
      service.validateTransferOutlet(
        tx,
        input({ products: [{ ...PRODUCT, isPackage: true }] }),
      ),
    ).rejects.toThrow(
      'Produk paket tidak dapat diproses dengan Modul Transfer Outlet',
    );
  });

  it('rejects insufficient seller stock on finalize', async () => {
    await expect(
      service.validateTransferOutlet(
        tx,
        input({
          requireStock: true,
          items: [{ productId: PRODUCT_ID, quantity: 2, unitPrice: 50000 }],
          products: [
            {
              ...PRODUCT,
              productStocks: [
                { warehouseId: SOURCE_WAREHOUSE_ID, quantityAvailable: 1 },
              ],
            },
          ],
        }),
      ),
    ).rejects.toThrow(
      'Stok di gudang asal tidak mencukupi untuk Transfer Outlet',
    );
  });

  it('rejects DP equal to or greater than the grand total', async () => {
    await expect(
      service.validateTransferOutlet(
        tx,
        input({ dpAmount: 100000, grandTotal: 100000 }),
      ),
    ).rejects.toThrow(
      'Uang muka (DP) untuk Transfer Outlet Kredit harus lebih kecil dari total transaksi',
    );

    await expect(
      service.validateTransferOutlet(
        tx,
        input({ dpAmount: -1, grandTotal: 100000 }),
      ),
    ).rejects.toThrow(
      'Uang muka (DP) untuk Transfer Outlet Kredit harus lebih kecil dari total transaksi',
    );
  });
});

describe('PosTransferOutletService.executeOnFinalize', () => {
  let service: PosTransferOutletService;
  let tx: any;
  let costing: any;
  let coaResolver: any;
  let journalEntries: any;

  const sale = {
    id: 'sale-1',
    transactionNumber: 'TRX-1',
    invoiceDate: new Date('2026-12-25T00:00:00.000Z'),
    dueDate: new Date('2027-01-24T00:00:00.000Z'),
  };

  const context = (over: Record<string, any> = {}) => ({
    sale,
    sellerBranch: { ...SELLER_BRANCH },
    targetBranch: { ...TARGET_BRANCH },
    sellerSupplier: { ...SELLER_SUPPLIER },
    targetWarehouse: { ...TARGET_WAREHOUSE },
    paymentTerm: { name: '30 Hari', days: 30 },
    items: [
      {
        productId: PRODUCT_ID,
        quantity: 2,
        unitPrice: 50000,
        discountAmount: 0,
        subtotal: 100000,
        batchNumber: 'BATCH-1',
        serialNumber: 'SN-1',
      },
    ],
    subtotal: 100000,
    discountAmount: 0,
    taxAmount: 11000,
    shippingCost: 0,
    totalAmount: 111000,
    dpAmount: 0,
    dpMethod: null,
    userId: 'user-1',
    ...over,
  });

  beforeEach(() => {
    tx = {
      productStock: {
        upsert: jest.fn().mockResolvedValue({ quantityAvailable: 10 }),
      },
      stockMovement: { create: jest.fn().mockResolvedValue({}) },
      purchaseOrder: {
        create: jest.fn().mockResolvedValue({
          id: 'po-1',
          items: [{ id: 'poi-1', productId: PRODUCT_ID }],
        }),
        update: jest.fn().mockResolvedValue({}),
      },
      goodsReceipt: {
        create: jest.fn().mockResolvedValue({ id: 'gr-1', items: [] }),
      },
    };
    costing = { createLot: jest.fn().mockResolvedValue({}) };
    coaResolver = {
      resolve: jest.fn(async (_tx: any, key: string) => ({ id: `coa-${key}` })),
    };
    journalEntries = {
      postAutoEntry: jest.fn(async (_tx: any, input: any) => ({
        id: input.referenceType === 'goods_receipt' ? 'je-gr' : 'je-dp',
      })),
    };
    service = new PosTransferOutletService(
      costing as any,
      coaResolver as any,
      journalEntries as any,
    );
  });

  it('moves stock, creates PO/GR, and posts Buyer GL with DP = 0', async () => {
    const result = await service.executeOnFinalize(tx, context());

    expect(tx.productStock.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          productId_warehouseId: {
            productId: PRODUCT_ID,
            warehouseId: TARGET_WAREHOUSE_ID,
          },
        },
        update: expect.objectContaining({
          branchId: TARGET_BRANCH_ID,
          quantityAvailable: { increment: 2 },
        }),
        create: expect.objectContaining({
          productId: PRODUCT_ID,
          warehouseId: TARGET_WAREHOUSE_ID,
          branchId: TARGET_BRANCH_ID,
          quantityAvailable: 2,
        }),
      }),
    );
    expect(tx.stockMovement.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          productId: PRODUCT_ID,
          warehouseId: TARGET_WAREHOUSE_ID,
          branchId: TARGET_BRANCH_ID,
          movementType: 'IN',
          referenceType: 'TRANSFER_OUTLET',
          referenceId: sale.id,
          quantityChange: 2,
          unitCost: 50000,
          batchNumber: 'BATCH-1',
          serialNumber: 'SN-1',
          notes: 'Transfer Outlet dari Outlet Penjual',
        }),
      }),
    );
    expect(costing.createLot).toHaveBeenCalledWith(
      tx,
      expect.objectContaining({
        productId: PRODUCT_ID,
        warehouseId: TARGET_WAREHOUSE_ID,
        sourceType: 'TRANSFER_OUTLET',
        sourceId: sale.id,
        sourceNumber: 'TRX-1',
        supplierId: SUPPLIER_ID,
        unitCost: 50000,
        quantity: 2,
        receivedAt: sale.invoiceDate,
      }),
    );

    const poCall = tx.purchaseOrder.create.mock.calls[0][0].data;
    expect(poCall).toEqual(
      expect.objectContaining({
        poNumber: expect.stringMatching(/^PO-TO-\d{8}-[A-F0-9]{6}$/),
        invoiceNumber: 'TRX-1',
        invoiceDate: sale.invoiceDate,
        orderDate: sale.invoiceDate,
        dueDate: sale.dueDate,
        supplierId: SUPPLIER_ID,
        branchId: TARGET_BRANCH_ID,
        targetWarehouseId: TARGET_WAREHOUSE_ID,
        isTransferOutlet: true,
        sourceSalesTransactionId: sale.id,
        paymentTerms: '30 Hari',
        paymentTermDays: 30,
        subtotal: 100000,
        discountAmount: 0,
        taxAmount: 11000,
        shippingCost: 0,
        totalAmount: 111000,
        status: 'received',
        createdBy: 'user-1',
        approvedBy: 'user-1',
        notes: 'Transfer Outlet dari Outlet Penjual (TRX-1)',
      }),
    );
    expect(poCall.items.create).toEqual([
      expect.objectContaining({
        productId: PRODUCT_ID,
        quantityOrdered: 2,
        quantityReceived: 2,
        unitPrice: 50000,
        discountAmount: 0,
        subtotal: 100000,
      }),
    ]);

    const grCall = tx.goodsReceipt.create.mock.calls[0][0].data;
    expect(grCall).toEqual(
      expect.objectContaining({
        grNumber: expect.stringMatching(/^GR-TO-\d{8}-[A-F0-9]{6}$/),
        purchaseOrderId: 'po-1',
        branchId: TARGET_BRANCH_ID,
        warehouseId: TARGET_WAREHOUSE_ID,
        isTransferOutlet: true,
        receiptDate: sale.invoiceDate,
        status: 'approved',
        inspectionStatus: 'passed',
        receivedBy: 'user-1',
        approvedBy: 'user-1',
        notes: 'Penerimaan otomatis Transfer Outlet TRX-1',
      }),
    );
    expect(grCall.items.create[0]).toEqual(
      expect.objectContaining({
        purchaseOrderItemId: 'poi-1',
        productId: PRODUCT_ID,
        quantityReceived: 2,
        quantityAccepted: 2,
        quantityRejected: 0,
        unitPrice: 50000,
        batchNumber: 'BATCH-1',
        serialNumber: 'SN-1',
      }),
    );

    expect(journalEntries.postAutoEntry).toHaveBeenCalledTimes(1);
    const journalInput = journalEntries.postAutoEntry.mock.calls[0][1];
    expect(journalInput).toEqual(
      expect.objectContaining({
        referenceType: 'goods_receipt',
        referenceId: 'gr-1',
        description: 'Penerimaan Transfer Outlet TRX-1',
        createdBy: 'user-1',
      }),
    );
    expect(journalInput.lines).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          accountId: 'coa-INVENTORY',
          debitAmount: 100000,
          creditAmount: 0,
          branchId: TARGET_BRANCH_ID,
        }),
        expect.objectContaining({
          accountId: 'coa-PPN_IN',
          debitAmount: 11000,
          creditAmount: 0,
          branchId: TARGET_BRANCH_ID,
        }),
        expect.objectContaining({
          accountId: 'coa-AP',
          debitAmount: 0,
          creditAmount: 111000,
          branchId: TARGET_BRANCH_ID,
        }),
      ]),
    );
    expect(journalInput.lines).toHaveLength(3);
    expect(tx.purchaseOrder.update).toHaveBeenCalledWith({
      where: { id: 'po-1' },
      data: { journalEntryId: 'je-gr' },
    });
    expect(result.purchaseOrder.id).toBe('po-1');
    expect(result.goodsReceipt.id).toBe('gr-1');
  });

  it('also posts Buyer DP GL when DP > 0', async () => {
    await service.executeOnFinalize(
      tx,
      context({ dpAmount: 40000, dpMethod: 'cash' }),
    );

    expect(journalEntries.postAutoEntry).toHaveBeenCalledTimes(2);
    const goodsCall = journalEntries.postAutoEntry.mock.calls.find(
      (call: any[]) => call[1].referenceType === 'goods_receipt',
    );
    const dpCall = journalEntries.postAutoEntry.mock.calls.find(
      (call: any[]) => call[1].referenceType === 'ap_payment',
    );
    expect(goodsCall).toBeTruthy();
    expect(dpCall).toBeTruthy();
    expect(dpCall[1]).toEqual(
      expect.objectContaining({
        referenceType: 'ap_payment',
        referenceId: 'po-1:dp',
        description: 'Uang Muka Transfer Outlet TRX-1',
        createdBy: 'user-1',
      }),
    );
    expect(dpCall[1].lines).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          accountId: 'coa-AP',
          debitAmount: 40000,
          creditAmount: 0,
          branchId: TARGET_BRANCH_ID,
        }),
        expect.objectContaining({
          accountId: 'coa-CASH_SPP',
          debitAmount: 0,
          creditAmount: 40000,
          branchId: TARGET_BRANCH_ID,
        }),
      ]),
    );
    expect(dpCall[1].lines).toHaveLength(2);
  });
});

describe('PosService Transfer Outlet drafts', () => {
  const draftDto = (over: Record<string, any> = {}) => ({
    branchId: SELLER_BRANCH_ID,
    warehouseId: SOURCE_WAREHOUSE_ID,
    customerId: CUSTOMER_ID,
    paymentTermId: TERM_ID,
    isTransferOutlet: true,
    targetWarehouseId: TARGET_WAREHOUSE_ID,
    isManualNote: false,
    status: 'draft',
    invoiceDate: '2026-12-25',
    taxPercentage: 0,
    items: [
      {
        productId: PRODUCT_ID,
        quantity: 2,
        unitPrice: 50000,
        batchNumber: 'BATCH-1',
        serialNumber: 'SN-1',
      },
    ],
    payment: { method: 'cash', amount: 10000 },
    ...over,
  });

  const productWithStock = () => ({
    ...PRODUCT,
    productStocks: [
      {
        id: 'stock-1',
        quantityAvailable: { toNumber: () => 10 },
        warehouseId: SOURCE_WAREHOUSE_ID,
        branchId: SELLER_BRANCH_ID,
      },
    ],
  });

  it('persists a draft header + items only (zero stock/GL/PO side effects)', async () => {
    const tx: any = {
      salesTransaction: {
        create: jest.fn(async ({ data }: any) => ({
          id: 'draft-1',
          ...data,
        })),
      },
      productStock: { update: jest.fn(), upsert: jest.fn() },
      stockMovement: { create: jest.fn() },
      payment: { create: jest.fn() },
      purchaseOrder: { create: jest.fn() },
      goodsReceipt: { create: jest.fn() },
    };
    const prisma: any = {
      salesTransaction: { findUnique: jest.fn().mockResolvedValue(null) },
      branch: { findUnique: jest.fn().mockResolvedValue({ ...SELLER_BRANCH }) },
      paymentMethod: {
        findFirst: jest.fn().mockResolvedValue({
          code: 'cash',
          name: 'Tunai',
          isActive: true,
          showInPos: true,
        }),
      },
      warehouse: {
        findUnique: jest.fn().mockResolvedValue({ ...SOURCE_WAREHOUSE }),
        findFirst: jest.fn(),
      },
      product: {
        findMany: jest.fn().mockResolvedValue([productWithStock()]),
      },
      stockOpname: { findFirst: jest.fn().mockResolvedValue(null) },
      $transaction: jest.fn((fn: any) => fn(tx)),
    };
    const mandatoryRules: any = {
      resolveForRequest: jest.fn().mockResolvedValue({
        configured: true,
        legacy: false,
        caps: { transfer_outlet: true },
      }),
      assertPosCapabilities: jest.fn(),
      assertTermChoice: jest.fn().mockResolvedValue({ ...CREDIT_TERM }),
    };
    const transferOutlet: any = {
      validateTransferOutlet: jest.fn().mockResolvedValue({
        sellerBranch: { ...SELLER_BRANCH },
        targetBranch: { ...TARGET_BRANCH },
        sellerSupplier: { ...SELLER_SUPPLIER },
        targetWarehouse: { ...TARGET_WAREHOUSE },
      }),
      executeOnFinalize: jest.fn(),
    };
    const service = new PosService(
      prisma as any,
      mandatoryRules,
      undefined,
      undefined,
      undefined,
      transferOutlet,
    );

    const result = await service.createTransaction(
      draftDto() as any,
      'user-1',
      ['CASHIER'],
    );

    expect(mandatoryRules.assertPosCapabilities).toHaveBeenCalled();
    expect(transferOutlet.validateTransferOutlet).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        requireStock: false,
        dpAmount: 10000,
        grandTotal: 100000,
        targetWarehouseId: TARGET_WAREHOUSE_ID,
        isManualNote: false,
        sourceWarehouseId: SOURCE_WAREHOUSE_ID,
      }),
    );
    expect(tx.salesTransaction.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          status: 'draft',
          paymentStatus: 'pending',
          isTransferOutlet: true,
          targetBranchId: TARGET_BRANCH_ID,
          targetWarehouseId: TARGET_WAREHOUSE_ID,
          isManualNote: false,
          downPaymentAmount: 10000,
          items: {
            create: [
              expect.objectContaining({
                productId: PRODUCT_ID,
                batchNumber: 'BATCH-1',
                serialNumber: 'SN-1',
              }),
            ],
          },
        }),
      }),
    );
    expect(tx.productStock.update).not.toHaveBeenCalled();
    expect(tx.productStock.upsert).not.toHaveBeenCalled();
    expect(tx.stockMovement.create).not.toHaveBeenCalled();
    expect(tx.payment.create).not.toHaveBeenCalled();
    expect(tx.purchaseOrder.create).not.toHaveBeenCalled();
    expect(tx.goodsReceipt.create).not.toHaveBeenCalled();
    expect(transferOutlet.executeOnFinalize).not.toHaveBeenCalled();
    expect(result).toEqual(expect.objectContaining({ id: 'draft-1', status: 'draft' }));
  });

  it('executes Buyer flow on direct completed Transfer Outlet POST in the same tx', async () => {
    const tx: any = {
      salesTransaction: {
        create: jest.fn().mockResolvedValue({
          id: 'sale-direct-1',
          transactionNumber: 'TRX-DIRECT',
          subtotal: 100000,
          discountAmount: 0,
          taxAmount: 0,
          shippingCost: 0,
        }),
      },
      productStock: { update: jest.fn().mockResolvedValue({}) },
      stockMovement: { create: jest.fn().mockResolvedValue({}) },
      payment: { create: jest.fn().mockResolvedValue({}) },
    };
    const prisma: any = {
      salesTransaction: { findUnique: jest.fn().mockResolvedValue(null) },
      branch: { findUnique: jest.fn().mockResolvedValue({ ...SELLER_BRANCH }) },
      warehouse: {
        findUnique: jest.fn().mockResolvedValue({ ...SOURCE_WAREHOUSE }),
        findFirst: jest.fn(),
      },
      product: {
        findMany: jest.fn().mockResolvedValue([productWithStock()]),
      },
      stockOpname: { findFirst: jest.fn().mockResolvedValue(null) },
      $transaction: jest.fn((fn: any) => fn(tx)),
    };
    const mandatoryRules: any = {
      resolveForRequest: jest.fn(),
      assertPosCapabilities: jest.fn(),
      assertTermChoice: jest.fn().mockResolvedValue({ ...CREDIT_TERM }),
    };
    const transferOutlet: any = {
      validateTransferOutlet: jest.fn().mockResolvedValue({
        sellerBranch: { ...SELLER_BRANCH },
        targetBranch: { ...TARGET_BRANCH },
        sellerSupplier: { ...SELLER_SUPPLIER },
        targetWarehouse: { ...TARGET_WAREHOUSE },
      }),
      executeOnFinalize: jest.fn().mockResolvedValue({}),
    };
    const service = new PosService(
      prisma as any,
      mandatoryRules,
      undefined,
      undefined,
      undefined,
      transferOutlet,
    );

    const result = await service.createTransaction(
      draftDto({ status: 'completed', payment: undefined }) as any,
      'user-1',
      ['SUPERADMIN'],
    );

    expect(transferOutlet.validateTransferOutlet).toHaveBeenCalledWith(
      tx,
      expect.objectContaining({
        requireStock: true,
        dpAmount: 0,
        grandTotal: 100000,
      }),
    );
    expect(tx.productStock.update).toHaveBeenCalledWith({
      where: { id: 'stock-1' },
      data: { quantityAvailable: 8 },
    });
    expect(tx.stockMovement.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          movementType: 'OUT',
          referenceType: 'SALE',
          referenceId: 'sale-direct-1',
          quantityChange: -2,
        }),
      }),
    );
    expect(transferOutlet.executeOnFinalize).toHaveBeenCalledTimes(1);
    expect(transferOutlet.executeOnFinalize.mock.calls[0][0]).toBe(tx);
    expect(result).toEqual(
      expect.objectContaining({ id: 'sale-direct-1' }),
    );
  });

  it('rejects payment term changes while a draft uses Transfer Outlet', async () => {
    const tx: any = {
      salesTransaction: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'draft-1',
          status: 'draft',
          isTransferOutlet: true,
          paymentTermId: TERM_ID,
        }),
        update: jest.fn(),
      },
    };
    const prisma: any = {
      $transaction: jest.fn((fn: any) => fn(tx)),
    };
    const service = new PosService(prisma as any);

    await expect(
      service.updateDraft(
        'draft-1',
        { ...draftDto({ paymentTermId: 'other-term' }) } as any,
        'user-1',
      ),
    ).rejects.toThrow(
      'Termin tidak boleh diganti setelah transaksi memakai Transfer Outlet',
    );
    expect(tx.salesTransaction.update).not.toHaveBeenCalled();
  });

  it('strictly gates transfer_outlet opt-in for unconfigured non-SUPERADMIN roles', async () => {
    const mandatoryRules: any = {
      resolveForRequest: jest.fn().mockResolvedValue({
        configured: false,
        legacy: false,
        caps: { transfer_outlet: false },
      }),
      assertPosCapabilities: jest.fn(),
      assertTermChoice: jest.fn(),
    };

    const createService = new PosService({} as any, mandatoryRules);
    await expect(
      createService.createTransaction(
        {
          items: [{ productId: PRODUCT_ID, quantity: 1, unitPrice: 1000 }],
          isTransferOutlet: true,
          targetWarehouseId: TARGET_WAREHOUSE_ID,
        } as any,
        'user-1',
        ['CASHIER'],
      ),
    ).rejects.toThrow('Transfer Outlet tidak diizinkan untuk peran ini');

    const updateTx: any = {
      salesTransaction: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'draft-1',
          status: 'draft',
          isTransferOutlet: false,
          targetWarehouseId: null,
          paymentTermId: TERM_ID,
        }),
        update: jest.fn(),
      },
    };
    const updateService = new PosService(
      { $transaction: jest.fn((fn: any) => fn(updateTx)) } as any,
      mandatoryRules,
    );
    await expect(
      updateService.updateDraft(
        'draft-1',
        {
          isTransferOutlet: true,
          targetWarehouseId: TARGET_WAREHOUSE_ID,
        } as any,
        'user-1',
        ['CASHIER'],
      ),
    ).rejects.toThrow('Transfer Outlet tidak diizinkan untuk peran ini');

    const finalizeTx: any = {
      salesTransaction: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'draft-1',
          status: 'draft',
          isTransferOutlet: true,
          targetWarehouseId: TARGET_WAREHOUSE_ID,
          items: [],
        }),
      },
    };
    const finalizeService = new PosService(
      { $transaction: jest.fn((fn: any) => fn(finalizeTx)) } as any,
      mandatoryRules,
    );
    await expect(
      finalizeService.finalizeDraft('draft-1', {}, 'user-1', ['CASHIER']),
    ).rejects.toThrow('Transfer Outlet tidak diizinkan untuk peran ini');
  });

  it('allows a role with caps.transfer_outlet=true to update a Transfer Outlet draft', async () => {
    const existing = {
      id: 'draft-1',
      status: 'draft',
      branchId: SELLER_BRANCH_ID,
      customerId: CUSTOMER_ID,
      paymentTermId: TERM_ID,
      warehouseId: SOURCE_WAREHOUSE_ID,
      isTransferOutlet: true,
      targetWarehouseId: TARGET_WAREHOUSE_ID,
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
          subtotal: 100000,
          total: 100000,
          items: [],
        }),
      },
      branch: { findUnique: jest.fn().mockResolvedValue({ ...SELLER_BRANCH }) },
      warehouse: {
        findUnique: jest.fn().mockResolvedValue({ ...SOURCE_WAREHOUSE }),
      },
      product: { findMany: jest.fn().mockResolvedValue([{ ...PRODUCT }]) },
      paymentTerm: {
        findUnique: jest.fn().mockResolvedValue({ ...CREDIT_TERM }),
      },
    };
    const mandatoryRules: any = {
      resolveForRequest: jest.fn().mockResolvedValue({
        configured: false,
        legacy: false,
        caps: { transfer_outlet: true },
      }),
      assertPosCapabilities: jest.fn(),
      assertTermChoice: jest.fn().mockResolvedValue({ ...CREDIT_TERM }),
    };
    const transferOutlet: any = {
      validateTransferOutlet: jest.fn().mockResolvedValue({
        sellerBranch: { ...SELLER_BRANCH },
        targetBranch: { ...TARGET_BRANCH },
        sellerSupplier: { ...SELLER_SUPPLIER },
        targetWarehouse: { ...TARGET_WAREHOUSE },
      }),
    };
    const service = new PosService(
      { $transaction: jest.fn((fn: any) => fn(tx)) } as any,
      mandatoryRules,
      undefined,
      undefined,
      undefined,
      transferOutlet,
    );

    const result = await service.updateDraft(
      'draft-1',
      {
        branchId: SELLER_BRANCH_ID,
        warehouseId: SOURCE_WAREHOUSE_ID,
        customerId: CUSTOMER_ID,
        paymentTermId: TERM_ID,
        isTransferOutlet: true,
        targetWarehouseId: TARGET_WAREHOUSE_ID,
        taxPercentage: 0,
        items: [{ productId: PRODUCT_ID, quantity: 2, unitPrice: 50000 }],
      } as any,
      'user-1',
      ['CASHIER'],
    );

    expect(transferOutlet.validateTransferOutlet).toHaveBeenCalled();
    expect(tx.salesTransaction.update).toHaveBeenCalled();
    expect(result).toEqual(expect.objectContaining({ id: 'draft-1' }));
  });

  it('finalizes a draft inside one tx with stock, payment, seller GL and buyer execution', async () => {
    const draft = {
      id: 'draft-1',
      status: 'draft',
      branchId: SELLER_BRANCH_ID,
      customerId: CUSTOMER_ID,
      paymentTermId: TERM_ID,
      warehouseId: SOURCE_WAREHOUSE_ID,
      transactionNumber: 'TRX-DRAFT-1',
      invoiceDate: new Date('2026-12-25T00:00:00.000Z'),
      dueDate: new Date('2027-01-24T00:00:00.000Z'),
      subtotal: 100000,
      discountAmount: 0,
      taxAmount: 0,
      shippingCost: 0,
      total: 100000,
      paymentStatus: 'pending',
      isTransferOutlet: true,
      targetBranchId: TARGET_BRANCH_ID,
      targetWarehouseId: TARGET_WAREHOUSE_ID,
      isManualNote: false,
      downPaymentAmount: 10000,
      items: [
        {
          productId: PRODUCT_ID,
          quantity: 2,
          unitPrice: 50000,
          discountAmount: 0,
          subtotal: 100000,
          batchNumber: 'BATCH-1',
          serialNumber: 'SN-1',
        },
      ],
      payments: [],
    };
    const updatedTx = {
      ...draft,
      status: 'completed',
      paymentStatus: 'partial',
      downPaymentAmount: 10000,
      transactionDate: new Date('2026-12-25T00:00:00.000Z'),
    };
    const tx: any = {
      salesTransaction: {
        findUnique: jest.fn().mockResolvedValue(draft),
        update: jest.fn().mockResolvedValue(updatedTx),
      },
      branch: { findUnique: jest.fn().mockResolvedValue({ ...SELLER_BRANCH }) },
      warehouse: {
        findUnique: jest.fn().mockResolvedValue({ ...SOURCE_WAREHOUSE }),
      },
      stockOpname: {
        findFirst: jest.fn().mockResolvedValue(null),
        findMany: jest.fn().mockResolvedValue([]),
      },
      opnameMovement: { createMany: jest.fn() },
      product: {
        findMany: jest.fn().mockResolvedValue([productWithStock()]),
      },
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
    };
    const prisma: any = {
      $transaction: jest.fn((fn: any) => fn(tx)),
    };
    const mandatoryRules: any = {
      resolveForRequest: jest.fn(),
      assertPosCapabilities: jest.fn(),
      assertTermChoice: jest.fn().mockResolvedValue({ ...CREDIT_TERM }),
    };
    const coaResolver: any = {
      resolve: jest.fn(async (_tx: any, key: string) => ({
        id: `coa-${key}`,
      })),
      resolveSettlementAccount: jest.fn(async (_tx: any, opts: any) => ({
        id: opts.isCreditTerm
          ? 'coa-AR'
          : `coa-${String(opts.paymentMethod).toUpperCase()}_SPP`,
      })),
    };
    const journalEntries: any = {
      postAutoEntry: jest.fn().mockResolvedValue({ id: 'je-seller' }),
    };
    const costing: any = {
      consumeFifo: jest.fn().mockResolvedValue({
        unitCost: 30000,
        portions: [],
        shortfall: 0,
        fromFallback: false,
      }),
    };
    const transferOutlet: any = {
      validateTransferOutlet: jest.fn().mockResolvedValue({
        sellerBranch: { ...SELLER_BRANCH },
        targetBranch: { ...TARGET_BRANCH },
        sellerSupplier: { ...SELLER_SUPPLIER },
        targetWarehouse: { ...TARGET_WAREHOUSE },
      }),
      executeOnFinalize: jest.fn().mockResolvedValue({
        purchaseOrder: { id: 'po-1' },
        goodsReceipt: { id: 'gr-1' },
      }),
    };
    const service = new PosService(
      prisma as any,
      mandatoryRules,
      coaResolver,
      journalEntries,
      costing,
      transferOutlet,
    );

    const result = await service.finalizeDraft(
      'draft-1',
      { payment: { method: 'cash', amount: 10000 } },
      'user-1',
      ['SUPERADMIN'],
    );

    expect(transferOutlet.validateTransferOutlet).toHaveBeenCalledWith(
      tx,
      expect.objectContaining({
        requireStock: true,
        dpAmount: 10000,
        grandTotal: 100000,
        sourceWarehouseId: SOURCE_WAREHOUSE_ID,
        targetWarehouseId: TARGET_WAREHOUSE_ID,
      }),
    );
    expect(tx.salesTransaction.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'draft-1' },
        data: expect.objectContaining({
          status: 'completed',
          paymentStatus: 'partial',
          downPaymentAmount: 10000,
        }),
      }),
    );
    expect(tx.productStock.update).toHaveBeenCalledWith({
      where: { id: 'stock-1' },
      data: { quantityAvailable: 8 },
    });
    expect(tx.stockMovement.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          productId: PRODUCT_ID,
          movementType: 'OUT',
          referenceType: 'SALE',
          referenceId: 'draft-1',
          quantityChange: -2,
          batchNumber: 'BATCH-1',
          serialNumber: 'SN-1',
        }),
      }),
    );
    expect(tx.payment.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          transactionId: 'draft-1',
          paymentMethod: 'cash',
          amount: 10000,
          status: 'completed',
        }),
      }),
    );

    expect(journalEntries.postAutoEntry).toHaveBeenCalledTimes(1);
    const sellerGl = journalEntries.postAutoEntry.mock.calls[0][1];
    expect(sellerGl).toEqual(
      expect.objectContaining({
        referenceType: 'pos_sale',
        referenceId: 'draft-1',
        description: 'POS sale TRX-DRAFT-1',
      }),
    );
    expect(sellerGl.lines).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          accountId: 'coa-CASH_SPP',
          debitAmount: 10000,
          creditAmount: 0,
        }),
        expect.objectContaining({
          accountId: 'coa-AR',
          debitAmount: 90000,
          creditAmount: 0,
        }),
        expect.objectContaining({
          accountId: 'coa-SALES_REVENUE_SPP',
          debitAmount: 0,
          creditAmount: 100000,
        }),
      ]),
    );
    const totalDebit = sellerGl.lines.reduce(
      (sum: number, line: any) => sum + Number(line.debitAmount),
      0,
    );
    const totalCredit = sellerGl.lines.reduce(
      (sum: number, line: any) => sum + Number(line.creditAmount),
      0,
    );
    expect(totalDebit).toBe(totalCredit);

    expect(transferOutlet.executeOnFinalize).toHaveBeenCalledTimes(1);
    expect(transferOutlet.executeOnFinalize.mock.calls[0][0]).toBe(tx);
    const execCtx = transferOutlet.executeOnFinalize.mock.calls[0][1];
    expect(execCtx).toEqual(
      expect.objectContaining({
        sellerBranch: expect.objectContaining({ id: SELLER_BRANCH_ID }),
        targetBranch: expect.objectContaining({ id: TARGET_BRANCH_ID }),
        sellerSupplier: expect.objectContaining({ id: SUPPLIER_ID }),
        targetWarehouse: expect.objectContaining({ id: TARGET_WAREHOUSE_ID }),
        dpAmount: 10000,
        dpMethod: 'cash',
        subtotal: 100000,
        totalAmount: 100000,
        taxAmount: 0,
        shippingCost: 0,
      }),
    );
    expect(execCtx.items[0]).toMatchObject({
      productId: PRODUCT_ID,
      quantity: 2,
      itemNetUnitPrice: 50000,
      batchNumber: 'BATCH-1',
      serialNumber: 'SN-1',
    });
    expect(result).toEqual(
      expect.objectContaining({ id: 'draft-1', status: 'completed' }),
    );
  });
});
