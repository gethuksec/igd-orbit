import { PosService } from './pos.service';

const UUID = (s: string) => s;

/**
 * IGDERP-393 — submit-path guards for the client sales/CS spec:
 * PoS-disabled warehouses reject the sale; salesPersonId must belong to
 * the outlet and hold a PoS-picker-flagged jabatan.
 */
describe('PosService.createTransaction staff/warehouse guards (IGDERP-393)', () => {
  let service: PosService;
  let prisma: any;
  let tx: any;

  const dto = (over: Record<string, any> = {}) => ({
    branchId: UUID('11111111-1111-4111-8111-111111111111'),
    warehouseId: UUID('22222222-2222-4222-8222-222222222222'),
    items: [
      {
        productId: UUID('33333333-3333-4333-8333-333333333333'),
        quantity: 2,
        unitPrice: 50000,
      },
    ],
    taxPercentage: 0,
    payment: { method: 'cash', amount: 100000 },
    ...over,
  });

  const warehouse = {
    id: UUID('22222222-2222-4222-8222-222222222222'),
    isActive: true,
    type: 'GOOD',
    outletId: UUID('11111111-1111-4111-8111-111111111111'),
    showOnPos: true,
  };

  const product = {
    id: UUID('33333333-3333-4333-8333-333333333333'),
    name: 'Produk A',
    sku: 'SKU-A',
    productStocks: [
      {
        id: 'stock-1',
        quantityAvailable: { toNumber: () => 10 },
        warehouseId: warehouse.id,
        branchId: warehouse.outletId,
      },
    ],
  };

  beforeEach(() => {
    tx = {
      salesTransaction: { create: jest.fn() },
      productStock: { update: jest.fn() },
      stockMovement: { create: jest.fn() },
      payment: { create: jest.fn() },
    };
    prisma = {
      salesTransaction: { findUnique: jest.fn() },
      branch: { findUnique: jest.fn() },
      user: { findFirst: jest.fn() },
      warehouse: { findUnique: jest.fn(), findFirst: jest.fn() },
      product: { findMany: jest.fn() },
      stockOpname: { findFirst: jest.fn().mockResolvedValue(null) },
      paymentMethod: {
        findFirst: jest
          .fn()
          .mockResolvedValue({ code: 'cash', name: 'Tunai', isActive: true, showInPos: true }),
      },
      $transaction: jest.fn((fn: any) => fn(tx)),
    };
    service = new PosService(prisma);
    jest.clearAllMocks();
  });

  const readyTx = () => {
    prisma.salesTransaction.findUnique.mockResolvedValue(null);
    prisma.branch.findUnique.mockResolvedValue({
      id: dto().branchId,
      isActive: true,
      type: 'SALES',
    });
    prisma.warehouse.findUnique.mockResolvedValue(warehouse);
    prisma.product.findMany.mockResolvedValue([product]);
    tx.salesTransaction.create.mockResolvedValue({ id: 'tx-new', transactionNumber: 'TRX-X' });
    tx.productStock.update.mockResolvedValue({});
    tx.stockMovement.create.mockResolvedValue({});
    tx.payment.create.mockResolvedValue({});
  };

  it('rejects a NON_SALES branch', async () => {
    readyTx();
    prisma.branch.findUnique.mockResolvedValue({
      id: dto().branchId,
      isActive: true,
      type: 'NON_SALES',
    });

    await expect(service.createTransaction(dto(), 'user-1')).rejects.toThrow(
      'Cabang non-sales atau tidak aktif tidak dapat digunakan untuk transaksi POS',
    );
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('rejects an inactive branch', async () => {
    readyTx();
    prisma.branch.findUnique.mockResolvedValue({
      id: dto().branchId,
      isActive: false,
      type: 'SALES',
    });

    await expect(service.createTransaction(dto(), 'user-1')).rejects.toThrow(
      'Cabang non-sales atau tidak aktif tidak dapat digunakan untuk transaksi POS',
    );
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('rejects a warehouse disabled for PoS', async () => {
    prisma.salesTransaction.findUnique.mockResolvedValue(null);
    prisma.warehouse.findUnique.mockResolvedValue({ ...warehouse, showOnPos: false });

    await expect(service.createTransaction(dto(), 'user-1')).rejects.toThrow(
      'Gudang ini tidak aktif untuk PoS',
    );
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('rejects a salesPerson outside the outlet', async () => {
    readyTx();
    prisma.user.findFirst.mockResolvedValue(null);

    await expect(
      service.createTransaction(dto({ salesPersonId: 'user-outsider' }), 'user-1'),
    ).rejects.toThrow('Sales tidak valid untuk outlet ini');
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('rejects a salesPerson whose jabatan is not PoS-flagged', async () => {
    readyTx();
    prisma.user.findFirst.mockResolvedValue({
      id: 'user-se',
      employee: { position: { showOnPosPicker: false } },
      userBranches: [],
    });

    await expect(
      service.createTransaction(dto({ salesPersonId: 'user-se' }), 'user-1'),
    ).rejects.toThrow('Sales tidak valid untuk outlet ini');
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('accepts a flagged salesPerson of the outlet', async () => {
    readyTx();
    prisma.user.findFirst.mockResolvedValue({
      id: 'user-cs',
      employee: { position: { showOnPosPicker: true } },
      userBranches: [],
    });

    const out = await service.createTransaction(dto({ salesPersonId: 'user-cs' }), 'user-1');

    expect(out).toEqual({ id: 'tx-new', transactionNumber: 'TRX-X' });
    expect(tx.salesTransaction.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ salesPersonId: 'user-cs' }),
      }),
    );
  });
});
