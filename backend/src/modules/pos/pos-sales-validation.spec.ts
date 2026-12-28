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

  const expeditionId = UUID('44444444-4444-4444-8444-444444444444');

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
      expedition: { findMany: jest.fn(), findFirst: jest.fn() },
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
      userBranches: [
        { branchId: dto().branchId, role: { code: 'SE', showOnPos: false } },
      ],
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
      userBranches: [
        { branchId: dto().branchId, role: { code: 'CS', showOnPos: false } },
      ],
    });

    const out = await service.createTransaction(dto({ salesPersonId: 'user-cs' }), 'user-1');

    expect(out).toEqual({ id: 'tx-new', transactionNumber: 'TRX-X' });
    expect(tx.salesTransaction.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ salesPersonId: 'user-cs' }),
      }),
    );
  });

  it('accepts a global-role salesPerson for an outlet without a UserBranch row', async () => {
    readyTx();
    prisma.user.findFirst.mockResolvedValue({
      id: 'user-owner',
      employee: { position: { showOnPosPicker: true } },
      userBranches: [
        { branchId: 'other-branch', role: { code: 'OWNER', showOnPos: false } },
      ],
    });

    const out = await service.createTransaction(
      dto({ salesPersonId: 'user-owner' }),
      'user-1',
    );

    expect(out).toEqual({ id: 'tx-new', transactionNumber: 'TRX-X' });
    expect(tx.salesTransaction.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ salesPersonId: 'user-owner' }),
      }),
    );
  });

  it('listExpeditions returns active non-deleted expeditions', async () => {
    const rows = [{ id: expeditionId, code: 'JNE', name: 'JNE' }];
    prisma.expedition.findMany.mockResolvedValue(rows);

    const out = await service.listExpeditions();

    expect(out).toEqual(rows);
    expect(prisma.expedition.findMany).toHaveBeenCalledWith({
      where: { isActive: true, deletedAt: null },
      select: { id: true, code: true, name: true },
      orderBy: { name: 'asc' },
    });
  });

  const shippingFieldCases: Array<[string, Record<string, any>]> = [
    ['expeditionId', { expeditionId }],
    ['shippingBearer', { shippingBearer: 'BUYER' }],
    ['shippingCost', { shippingCost: 10000 }],
    ['trackingNumber', { trackingNumber: 'RESI-1' }],
    ['shippingAddress', { shippingAddress: 'Jl. Contoh' }],
  ];
  it.each(shippingFieldCases)(
    'rejects %s when isShipped is false',
    async (_field, over) => {
      readyTx();

      await expect(
        service.createTransaction(dto(over), 'user-1'),
      ).rejects.toThrow('Aktifkan Barang Dikirim untuk mengisi data pengiriman');
      expect(prisma.$transaction).not.toHaveBeenCalled();
    },
  );

  it('requires expeditionId when isShipped is true', async () => {
    readyTx();

    await expect(
      service.createTransaction(dto({ isShipped: true }), 'user-1'),
    ).rejects.toThrow('Ekspedisi wajib dipilih jika barang dikirim');
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('rejects a missing or inactive expedition when isShipped is true', async () => {
    readyTx();
    prisma.expedition.findFirst.mockResolvedValue(null);

    await expect(
      service.createTransaction(
        dto({ isShipped: true, expeditionId, shippingBearer: 'BUYER' }),
        'user-1',
      ),
    ).rejects.toThrow('Ekspedisi tidak ditemukan atau tidak aktif');
    expect(prisma.expedition.findFirst).toHaveBeenCalledWith({
      where: { id: expeditionId, isActive: true, deletedAt: null },
      select: { id: true },
    });
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('accepts an active expedition and adds non-taxable ongkir to total', async () => {
    readyTx();
    prisma.expedition.findFirst.mockResolvedValue({ id: expeditionId });

    const out = await service.createTransaction(
      dto({
        isShipped: true,
        expeditionId,
        shippingBearer: 'BUYER',
        shippingCost: 12000,
        trackingNumber: '  RESI-123  ',
        shippingAddress: '  Jl. Contoh 1  ',
        taxPercentage: 11,
      }),
      'user-1',
    );

    expect(out).toEqual({ id: 'tx-new', transactionNumber: 'TRX-X' });
    expect(prisma.expedition.findFirst).toHaveBeenCalledWith({
      where: { id: expeditionId, isActive: true, deletedAt: null },
      select: { id: true },
    });
    expect(tx.salesTransaction.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          isShipped: true,
          expeditionId,
          shippingBearer: 'BUYER',
          shippingCost: 12000,
          trackingNumber: 'RESI-123',
          shippingAddress: 'Jl. Contoh 1',
          subtotal: 100000,
          taxAmount: 11000,
          total: 123000,
        }),
      }),
    );
  });

  it('rejects missing shippingBearer when isShipped is true', async () => {
    readyTx();
    prisma.expedition.findFirst.mockResolvedValue({ id: expeditionId });

    await expect(
      service.createTransaction(
        dto({ isShipped: true, expeditionId }),
        'user-1',
      ),
    ).rejects.toThrow('Ongkir wajib dipilih jika barang dikirim');
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('rejects shippingCost > 0 when shippingBearer is NONE', async () => {
    readyTx();
    prisma.expedition.findFirst.mockResolvedValue({ id: expeditionId });

    await expect(
      service.createTransaction(
        dto({
          isShipped: true,
          expeditionId,
          shippingBearer: 'NONE',
          shippingCost: 12000,
        }),
        'user-1',
      ),
    ).rejects.toThrow('Nominal ongkir harus 0 jika Tanpa Ongkir');
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('accepts shippingBearer NONE with shippingCost 0', async () => {
    readyTx();
    prisma.expedition.findFirst.mockResolvedValue({ id: expeditionId });

    const out = await service.createTransaction(
      dto({
        isShipped: true,
        expeditionId,
        shippingBearer: 'NONE',
        shippingCost: 0,
      }),
      'user-1',
    );

    expect(out).toEqual({ id: 'tx-new', transactionNumber: 'TRX-X' });
    expect(tx.salesTransaction.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          isShipped: true,
          expeditionId,
          shippingBearer: 'NONE',
          shippingCost: 0,
        }),
      }),
    );
  });

  it('accepts shippingBearer BUYER with shippingCost 0 (COD to courier)', async () => {
    readyTx();
    prisma.expedition.findFirst.mockResolvedValue({ id: expeditionId });

    const out = await service.createTransaction(
      dto({
        isShipped: true,
        expeditionId,
        shippingBearer: 'BUYER',
        shippingCost: 0,
      }),
      'user-1',
    );

    expect(out).toEqual({ id: 'tx-new', transactionNumber: 'TRX-X' });
    expect(tx.salesTransaction.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          isShipped: true,
          expeditionId,
          shippingBearer: 'BUYER',
          shippingCost: 0,
        }),
      }),
    );
  });
});
