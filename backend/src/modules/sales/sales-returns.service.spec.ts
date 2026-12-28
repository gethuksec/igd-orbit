import { Test, TestingModule } from '@nestjs/testing';
import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { Decimal } from '@prisma/client/runtime/library';
import { PrismaService } from '../../shared/services/prisma.service';
import { CoaResolverService } from '../finance/services/coa-resolver.service';
import { JournalEntriesService } from '../finance/services/journal-entries.service';
import { CostingService } from '../costing/costing.service';
import { StorageService } from '../../shared/services/storage.service';
import {
  SalesReturnsService,
  CENTRAL_BAD_WAREHOUSE_ID,
} from './sales-returns.service';
import { SalesReturnsController } from './sales-returns.controller';
import { SalesTransactionsService } from './sales-transactions.service';
import { CreateSalesReturnDto } from './dto';

describe('SalesReturnsService — redesigned workflow', () => {
  let service: SalesReturnsService;
  let prisma: any;
  let coaResolver: { resolve: jest.Mock; resolveSettlementAccount: jest.Mock };
  let journalEntriesService: { postAutoEntry: jest.Mock };
  let costingService: { createLot: jest.Mock };
  let storageService: { save: jest.Mock; remove: jest.Mock };

  const product = {
    id: 'prod-1',
    name: 'Barang Uji',
    sku: 'SKU-1',
    barcode: '1234567890',
    costPrice: new Decimal(300000),
    categoryId: 'cat-acc',
    grade: 'A',
    gradeId: null,
    unit: { name: 'PCS' },
  };

  const badWarehouse = {
    id: CENTRAL_BAD_WAREHOUSE_ID,
    code: 'CENTRAL-BAD',
    type: 'BAD',
    scope: 'SYSTEM',
    outletId: null,
    isActive: true,
    deletedAt: null,
  };

  const makeTransaction = (overrides: Record<string, any> = {}) => ({
    id: 'trx-1',
    transactionNumber: 'TRX-20261225-000001',
    status: 'completed',
    branchId: 'branch-1',
    customerId: 'cust-1',
    subtotal: new Decimal(1000000),
    discountAmount: new Decimal(0),
    taxAmount: new Decimal(0),
    total: new Decimal(1000000),
    paymentStatus: 'paid',
    createdAt: new Date('2026-12-20T10:00:00Z'),
    items: [
      {
        id: 'ti-1',
        productId: 'prod-1',
        productName: 'Barang Uji',
        productSku: 'SKU-1',
        quantity: new Decimal(2),
        unitPrice: new Decimal(500000),
        discountAmount: new Decimal(0),
        subtotal: new Decimal(1000000),
        batchNumber: null,
        serialNumber: null,
        product,
      },
    ],
    customer: { id: 'cust-1', name: 'Budi Santoso' },
    payments: [
      {
        id: 'pay-1',
        paymentMethod: 'cash',
        amount: new Decimal(1000000),
        status: 'completed',
      },
    ],
    ...overrides,
  });

  const makeCreatedRetur = (overrides: Record<string, any> = {}) => ({
    id: 'retur-1',
    returnNumber: 'RET-20261225-000001',
    transactionId: 'trx-1',
    branchId: 'branch-1',
    customerId: 'cust-1',
    mode: 'invoice',
    settlementType: 'cash',
    warehouseId: badWarehouse.id,
    refundAmount: new Decimal(1000000),
    creditReturnAmount: new Decimal(0),
    cashReturnAmount: new Decimal(1000000),
    ...overrides,
  });

  const attachRackMocks = (tx: any) => {
    const racks: any[] = [];
    const stocks: Record<string, any> = {};
    tx.rack = {
      findMany: jest
        .fn()
        .mockImplementation(async () =>
          [...racks].sort((a, b) => (a.code < b.code ? -1 : 1)),
        ),
      create: jest.fn().mockImplementation(async ({ data }: any) => {
        const row = { id: `r-${data.code}`, ...data };
        racks.push(row);
        return row;
      }),
      update: jest.fn().mockImplementation(async ({ where, data }: any) => {
        const row = racks.find((r) => r.id === where.id)!;
        row.quantity = data.quantity;
        return row;
      }),
    };
    tx.rackStock = {
      findUnique: jest.fn().mockResolvedValue(null),
      create: jest.fn().mockImplementation(async ({ data }: any) => {
        const row = { id: `rs-${data.rackId}`, ...data };
        stocks[`${data.rackId}:${data.productId}`] = row;
        return row;
      }),
      update: jest.fn(),
    };
    tx.category = {
      findUnique: jest
        .fn()
        .mockResolvedValue({ rackPrefix: 'ACC', name: 'Accessories' }),
    };
    tx.productGrade = {
      findUnique: jest.fn().mockResolvedValue({ name: 'A', code: 'A' }),
    };
    return { racks, stocks };
  };

  const makeTxMock = (options: {
    transaction?: any;
    createdRetur?: any;
    priorReturns?: any[];
    badWarehouse?: any;
    opnameSession?: any;
  } = {}) => {
    const transaction = options.transaction ?? makeTransaction();
    const createdRetur = options.createdRetur ?? makeCreatedRetur();
    const tx: any = {
      salesReturn: {
        create: jest.fn().mockResolvedValue(createdRetur),
        findMany: jest.fn().mockResolvedValue(options.priorReturns ?? []),
        findUniqueOrThrow: jest.fn().mockResolvedValue({
          ...createdRetur,
          items: [],
          transaction: { id: transaction.id, status: 'completed' },
          warehouse: options.badWarehouse ?? badWarehouse,
          customer: transaction.customer,
          coa: null,
          processedByUser: { id: 'user-1', fullName: 'Tester' },
        }),
      },
      salesTransaction: {
        findUnique: jest.fn().mockResolvedValue(transaction),
        update: jest.fn().mockResolvedValue({ id: transaction.id }),
      },
      payment: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
      customer: { update: jest.fn().mockResolvedValue({ id: transaction.customerId }) },
      customerDeposit: {
        create: jest.fn().mockResolvedValue({ id: 'cd-1' }),
        findMany: jest.fn().mockResolvedValue([]),
      },
      warehouse: {
        findFirst: jest
          .fn()
          .mockResolvedValue(options.badWarehouse ?? badWarehouse),
        findUnique: jest
          .fn()
          .mockResolvedValue(options.badWarehouse ?? badWarehouse),
      },
      stockOpname: {
        findFirst: jest.fn().mockResolvedValue(null),
        findMany: jest
          .fn()
          .mockResolvedValue(
            options.opnameSession === undefined
              ? [{ id: 'opname-open-1', warehouseId: badWarehouse.id }]
              : options.opnameSession
              ? [options.opnameSession]
              : [],
          ),
      },
      opnameMovement: { createMany: jest.fn().mockResolvedValue({ count: 1 }) },
      productStock: {
        findUnique: jest.fn().mockResolvedValue(null),
        upsert: jest.fn().mockResolvedValue({ id: 'ps-bad' }),
      },
      stockMovement: {
        create: jest.fn().mockResolvedValue({ id: 'sm-1' }),
        findFirst: jest
          .fn()
          .mockResolvedValue({ unitCost: new Decimal(300000) }),
        findMany: jest.fn().mockResolvedValue([]),
      },
      product: { findUnique: jest.fn().mockResolvedValue(product) },
      stockLot: { create: jest.fn().mockResolvedValue({ id: 'lot-1' }) },
      chartOfAccount: {
        findFirst: jest.fn().mockResolvedValue({
          id: 'coa-explicit',
          accountType: 'ASSET',
          isActive: true,
          isHeader: false,
        }),
      },
      aRPayment: { findMany: jest.fn().mockResolvedValue([]) },
    };
    attachRackMocks(tx);
    return tx;
  };

  const baseDto: CreateSalesReturnDto = {
    transactionId: 'trx-1',
    reason: 'barang cacat',
    settlementType: 'cash',
  };

  beforeEach(async () => {
    prisma = {
      salesTransaction: { findUnique: jest.fn() },
      paymentMethod: { findFirst: jest.fn() },
      salesReturn: {
        findMany: jest.fn().mockResolvedValue([]),
        findFirst: jest.fn().mockResolvedValue(null),
        findUnique: jest.fn().mockResolvedValue(null),
        findUniqueOrThrow: jest.fn().mockResolvedValue(null),
        count: jest.fn().mockResolvedValue(0),
        update: jest.fn(),
      },
      salesReturnItem: { findMany: jest.fn().mockResolvedValue([]) },
      stockMovement: { findFirst: jest.fn().mockResolvedValue(null), findMany: jest.fn().mockResolvedValue([]) },
      journalEntry: { findMany: jest.fn().mockResolvedValue([]) },
      customerDeposit: { findMany: jest.fn().mockResolvedValue([]) },
      aRPayment: { findMany: jest.fn().mockResolvedValue([]) },
      warehouse: { findFirst: jest.fn(), findUnique: jest.fn() },
      $transaction: jest.fn(),
    };

    coaResolver = {
      resolve: jest.fn(async (_tx: any, key: string, options?: any) => ({
        id: options?.explicitCoaId ?? `coa-${key}`,
      })),
      resolveSettlementAccount: jest.fn(async (_tx: any, opts: any) => ({
        id: `coa-settle-${opts.paymentMethod}`,
      })),
    };
    journalEntriesService = {
      postAutoEntry: jest.fn().mockResolvedValue({ id: 'je-1' }),
    };
    costingService = { createLot: jest.fn().mockResolvedValue({ id: 'lot-1' }) };
    storageService = {
      save: jest.fn().mockReturnValue('/uploads/sales-return-proofs/proof.pdf'),
      remove: jest.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        SalesReturnsService,
        { provide: PrismaService, useValue: prisma },
        { provide: CoaResolverService, useValue: coaResolver },
        { provide: JournalEntriesService, useValue: journalEntriesService },
        { provide: CostingService, useValue: costingService },
        { provide: StorageService, useValue: storageService },
      ],
    }).compile();

    service = module.get(SalesReturnsService);
  });

  afterEach(() => jest.clearAllMocks());

  describe('permissions & branch scoping (controller + service)', () => {
    const makeController = (serviceMock: any) =>
      new SalesReturnsController(serviceMock);

    it('rejects create without create permission (sales.retur.create / legacy)', async () => {
      const serviceMock = { create: jest.fn() };
      const controller = makeController(serviceMock);
      const req = {
        user: {
          id: 'u1',
          roles: ['CS'],
          permissions: ['sales.retur.view'],
          branchIds: ['branch-1'],
        },
      };
      await expect(controller.create(baseDto, req as any)).rejects.toThrow(
        ForbiddenException,
      );
      expect(serviceMock.create).not.toHaveBeenCalled();
    });

    it.each([
      'sales.retur.create',
      'sales.return.create',
      'sales.returns.create',
    ])('allows create with permission %s and passes branch filter', async (perm) => {
      const created = { id: 'retur-1', branchId: 'branch-1' };
      const serviceMock = { create: jest.fn().mockResolvedValue(created) };
      const controller = makeController(serviceMock);
      const req = {
        user: {
          id: 'u1',
          roles: ['CS'],
          permissions: [perm],
          branchIds: ['branch-1'],
        },
      };
      await expect(controller.create(baseDto, req as any)).resolves.toEqual(created);
      expect(serviceMock.create).toHaveBeenCalledWith(
        baseDto,
        'u1',
        expect.objectContaining({
          branchIds: ['branch-1'],
          all: false,
        }),
      );
    });

    it('requires sales.retur.view on all GET endpoints', async () => {
      const serviceMock = {
        findAll: jest.fn(),
        returnable: jest.fn(),
        findByTransaction: jest.fn(),
        findOne: jest.fn(),
      };
      const controller = makeController(serviceMock);
      const req = {
        user: { id: 'u1', roles: ['CS'], permissions: [], branchIds: ['branch-1'] },
      };
      await expect(controller.findAll(req as any)).rejects.toThrow(ForbiddenException);
      await expect(controller.returnable('trx-1', req as any)).rejects.toThrow(
        ForbiddenException,
      );
      await expect(
        controller.findByTransaction('trx-1', req as any),
      ).rejects.toThrow(ForbiddenException);
      await expect(controller.findOne('retur-1', req as any)).rejects.toThrow(
        ForbiddenException,
      );
    });

    it('applies branch filter on list and rejects unauthorized branch', async () => {
      const serviceMock = {
        findAll: jest.fn().mockResolvedValue({ data: [], meta: {} }),
      };
      const controller = makeController(serviceMock);
      const req = {
        user: {
          id: 'u1',
          roles: ['CS'],
          permissions: ['sales.retur.view'],
          branchIds: ['branch-1'],
        },
      };
      await controller.findAll(req as any);
      expect(serviceMock.findAll).toHaveBeenCalledWith(
        expect.objectContaining({
          branchFilter: expect.objectContaining({
            branchIds: ['branch-1'],
            all: false,
          }),
        }),
      );

      await expect(
        controller.findAll(req as any, undefined, undefined, undefined, undefined, 'branch-2'),
      ).rejects.toThrow(ForbiddenException);
    });

    it('verifies branch access on returnable, by-transaction, findOne and proof endpoints', async () => {
      const controller = makeController({
        findOne: jest.fn().mockResolvedValue({ id: 'retur-1', branchId: 'branch-2' }),
      });
      const req = {
        user: {
          id: 'u1',
          roles: ['CS'],
          permissions: ['sales.retur.view'],
          branchIds: ['branch-1'],
        },
      };
      await expect(controller.findOne('retur-1', req as any)).rejects.toThrow(
        ForbiddenException,
      );

      const proofController = makeController({
        uploadProof: jest.fn().mockResolvedValue({ id: 'retur-1', branchId: 'branch-2' }),
      });
      const createReq = {
        user: {
          id: 'u1',
          roles: ['CS'],
          permissions: ['sales.retur.create'],
          branchIds: ['branch-1'],
        },
      };
      await expect(
        proofController.uploadProof('retur-1', createReq as any, {
          originalname: 'a.pdf',
          mimetype: 'application/pdf',
          size: 10,
          buffer: Buffer.from('x'),
        }),
      ).rejects.toThrow(ForbiddenException);
    });

    it('service enforces branch filter on create and rejects cross-branch invoice', async () => {
      const tx = makeTxMock();
      prisma.$transaction.mockImplementation(async (cb: any) => cb(tx));
      await expect(
        service.create(baseDto, 'user-1', {
          branchIds: ['branch-2'],
          all: false,
        }),
      ).rejects.toThrow(ForbiddenException);
      expect(tx.salesReturn.create).not.toHaveBeenCalled();
    });

    it('service scopes findAll by branchFilter and supports filters', async () => {
      prisma.salesReturn.findMany.mockResolvedValue([{ id: 'retur-1' }]);
      prisma.salesReturn.count.mockResolvedValue(1);
      const result = await service.findAll({
        page: 1,
        limit: 20,
        search: 'cacat',
        branchFilter: { branchIds: ['branch-1'], all: false },
        mode: 'manual',
        settlementType: 'credit',
        startDate: '2026-12-01',
        endDate: '2026-12-31',
      });
      expect(result.meta).toEqual({ page: 1, limit: 20, total: 1, totalPages: 1 });
      expect(prisma.salesReturn.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            branchId: { in: ['branch-1'] },
            mode: 'manual',
            settlementType: 'credit',
            returnDate: expect.objectContaining({
              gte: expect.any(Date),
              lte: expect.any(Date),
            }),
            AND: expect.any(Object),
          }),
        }),
      );
    });

    it('service enforces branch filter on returnable and findOne', async () => {
      const tx = makeTransaction();
      prisma.salesTransaction.findUnique.mockResolvedValue(tx);
      await expect(
        service.returnable('trx-1', { branchIds: ['branch-2'], all: false }),
      ).rejects.toThrow(ForbiddenException);

      prisma.salesReturn.findUnique.mockResolvedValue(makeCreatedRetur());
      await expect(
        service.findOne('retur-1', { branchIds: ['branch-2'], all: false }),
      ).rejects.toThrow(ForbiddenException);
    });
  });

  describe('void-after-retur guard (SalesTransactionsService)', () => {
    const makeVoidService = (transaction: any, existingReturn: any) => {
      const mockPrisma: any = {
        salesTransaction: {
          findUnique: jest.fn().mockResolvedValue(transaction),
          update: jest.fn(),
        },
        salesReturn: {
          findFirst: jest.fn().mockResolvedValue(existingReturn),
        },
        $transaction: jest.fn(),
      };
      const svc = new SalesTransactionsService(
        mockPrisma,
        {} as any,
        {} as any,
      );
      return { svc, mockPrisma };
    };

    it('rejects void when transaction status is retur', async () => {
      const { svc, mockPrisma } = makeVoidService(
        makeTransaction({ status: 'retur', returns: [] }),
        null,
      );
      await expect(
        svc.void('trx-1', { reason: 'salah' } as any, 'user-1'),
      ).rejects.toThrow(BadRequestException);
      expect(mockPrisma.$transaction).not.toHaveBeenCalled();
    });

    it('rejects void when any SalesReturn record exists even if status completed', async () => {
      const { svc, mockPrisma } = makeVoidService(
        makeTransaction({ status: 'completed', returns: [] }),
        { id: 'retur-1' },
      );
      await expect(
        svc.void('trx-1', { reason: 'salah' } as any, 'user-1'),
      ).rejects.toThrow(BadRequestException);
      expect(mockPrisma.salesReturn.findFirst).toHaveBeenCalledWith({
        where: { transactionId: 'trx-1' },
        select: { id: true },
      });
      expect(mockPrisma.$transaction).not.toHaveBeenCalled();
    });
  });

  describe('create — invoice mode, stock, FIFO, journal', () => {
    it('creates full invoice return with dynamic Central BAD, FIFO lot, open opname and mirrored journal', async () => {
      const tx = makeTxMock();
      prisma.$transaction.mockImplementation(async (cb: any) => cb(tx));

      const result = await service.create(baseDto, 'user-1');

      expect(result.id).toBe('retur-1');
      expect(tx.warehouse.findFirst).toHaveBeenCalledWith({
        where: {
          type: 'BAD',
          scope: 'SYSTEM',
          isActive: true,
          deletedAt: null,
        },
      });
      expect(tx.warehouse.findUnique).not.toHaveBeenCalled();
      expect(tx.salesReturn.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          transactionId: 'trx-1',
          mode: 'invoice',
          warehouseId: badWarehouse.id,
          settlementType: 'cash',
          reason: 'barang cacat',
          refundAmount: new Decimal(1000000),
          creditReturnAmount: new Decimal(0),
          cashReturnAmount: new Decimal(1000000),
          items: {
            create: [
              expect.objectContaining({
                transactionItemId: 'ti-1',
                productId: 'prod-1',
                quantity: new Decimal(2),
                unitPrice: new Decimal(500000),
                subtotal: new Decimal(1000000),
                unitCost: new Decimal(300000),
              }),
            ],
          },
        }),
      });
      expect(tx.salesTransaction.update).toHaveBeenCalledWith({
        where: { id: 'trx-1' },
        data: expect.objectContaining({
          status: 'retur',
          paymentStatus: 'refunded',
        }),
      });
      expect(tx.payment.updateMany).toHaveBeenCalledWith({
        where: {
          transactionId: 'trx-1',
          status: { in: ['completed', 'paid'] },
        },
        data: { status: 'refunded' },
      });
      expect(tx.productStock.upsert).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            productId_warehouseId: {
              productId: 'prod-1',
              warehouseId: badWarehouse.id,
            },
          },
          create: expect.objectContaining({
            quantityAvailable: new Decimal(2),
          }),
        }),
      );
      expect(tx.stockMovement.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          productId: 'prod-1',
          warehouseId: badWarehouse.id,
          movementType: 'IN',
          referenceType: 'SALES_RETURN',
          referenceId: 'retur-1',
          quantityChange: new Decimal(2),
          unitCost: new Decimal(300000),
        }),
      });
      expect(costingService.createLot).toHaveBeenCalledWith(
        tx,
        expect.objectContaining({
          productId: 'prod-1',
          warehouseId: badWarehouse.id,
          sourceType: 'SALES_RETURN',
          sourceId: 'retur-1',
          unitCost: 300000,
          quantity: 2,
        }),
      );
      expect(tx.opnameMovement.createMany).toHaveBeenCalledWith({
        data: [
          expect.objectContaining({
            opnameId: 'opname-open-1',
            productId: 'prod-1',
            movementType: 'RETURN',
            quantityChange: 2,
            referenceType: 'SALES_RETURN',
            referenceId: 'retur-1',
          }),
        ],
      });

      const journal = journalEntriesService.postAutoEntry.mock.calls[0][1];
      expect(journal).toEqual(
        expect.objectContaining({
          referenceType: 'sales_return',
          referenceId: 'retur-1',
          createdBy: 'user-1',
        }),
      );
      expect(journal.lines).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            accountId: 'coa-SALES_RETURN_SPP',
            debitAmount: 1000000,
            creditAmount: 0,
          }),
          expect.objectContaining({
            accountId: 'coa-settle-cash',
            debitAmount: 0,
            creditAmount: 1000000,
          }),
          expect.objectContaining({
            accountId: 'coa-INVENTORY',
            debitAmount: 600000,
            creditAmount: 0,
          }),
          expect.objectContaining({
            accountId: 'coa-COGS',
            debitAmount: 0,
            creditAmount: 600000,
          }),
        ]),
      );
    });

    it('uses original SALE StockMovement unitCost before Product.costPrice', async () => {
      const tx = makeTxMock();
      tx.stockMovement.findFirst.mockResolvedValue({
        unitCost: new Decimal(275000),
      });
      prisma.$transaction.mockImplementation(async (cb: any) => cb(tx));

      await service.create(baseDto, 'user-1');

      expect(tx.stockMovement.findFirst).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            referenceId: 'trx-1',
            productId: 'prod-1',
            referenceType: 'SALE',
          }),
        }),
      );
      expect(costingService.createLot).toHaveBeenCalledWith(
        tx,
        expect.objectContaining({ unitCost: 275000 }),
      );
      expect(tx.stockMovement.create).toHaveBeenCalledWith({
        data: expect.objectContaining({ unitCost: new Decimal(275000) }),
      });
    });

    it('supports partial return and keeps transaction completed', async () => {
      const tx = makeTxMock();
      prisma.$transaction.mockImplementation(async (cb: any) => cb(tx));

      await service.create(
        {
          ...baseDto,
          items: [
            { transactionItemId: 'ti-1', productId: 'prod-1', quantity: 1 },
          ],
        },
        'user-1',
      );

      expect(tx.salesReturn.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          refundAmount: new Decimal(500000),
          cashReturnAmount: new Decimal(500000),
        }),
      });
      expect(tx.salesTransaction.update).toHaveBeenCalledWith({
        where: { id: 'trx-1' },
        data: expect.objectContaining({ status: 'completed' }),
      });
      expect(tx.payment.updateMany).not.toHaveBeenCalled();
    });

    it('caps second partial return by remaining qty and flips to retur on final return', async () => {
      const priorReturns = [
        {
          refundAmount: new Decimal(500000),
          items: [{ transactionItemId: 'ti-1', productId: 'prod-1', quantity: 1 }],
        },
      ];
      const cappedTx = makeTxMock({ priorReturns });
      prisma.$transaction.mockImplementation(async (cb: any) => cb(cappedTx));
      await expect(
        service.create(
          {
            ...baseDto,
            items: [
              { transactionItemId: 'ti-1', productId: 'prod-1', quantity: 2 },
            ],
          },
          'user-1',
        ),
      ).rejects.toThrow(BadRequestException);
      expect(cappedTx.salesReturn.create).not.toHaveBeenCalled();

      const finalTx = makeTxMock({ priorReturns });
      prisma.$transaction.mockImplementation(async (cb: any) => cb(finalTx));
      await service.create(
        {
          ...baseDto,
          items: [
            { transactionItemId: 'ti-1', productId: 'prod-1', quantity: 1 },
          ],
        },
        'user-1',
      );
      expect(finalTx.salesTransaction.update).toHaveBeenCalledWith({
        where: { id: 'trx-1' },
        data: expect.objectContaining({ status: 'retur' }),
      });
    });

    it('splits AR/Cash, decrements Customer.creditUsed, and only refunds captured payments', async () => {
      const transaction = makeTransaction({
        total: new Decimal(1000000),
        subtotal: new Decimal(1000000),
        payments: [
          {
            id: 'pay-cash',
            paymentMethod: 'cash',
            amount: new Decimal(400000),
            status: 'completed',
          },
          {
            id: 'pay-credit',
            paymentMethod: 'credit',
            amount: new Decimal(600000),
            status: 'pending',
          },
        ],
      });
      const tx = makeTxMock({
        transaction,
        createdRetur: makeCreatedRetur({
          refundAmount: new Decimal(1000000),
          creditReturnAmount: new Decimal(600000),
          cashReturnAmount: new Decimal(400000),
        }),
      });
      prisma.$transaction.mockImplementation(async (cb: any) => cb(tx));

      await service.create(baseDto, 'user-1');

      expect(tx.salesReturn.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          creditReturnAmount: new Decimal(600000),
          cashReturnAmount: new Decimal(400000),
          refundAmount: new Decimal(1000000),
        }),
      });
      expect(tx.customer.update).toHaveBeenCalledWith({
        where: { id: 'cust-1' },
        data: { creditUsed: { decrement: new Decimal(600000) } },
      });
      expect(tx.payment.updateMany).toHaveBeenCalledWith({
        where: {
          transactionId: 'trx-1',
          status: { in: ['completed', 'paid'] },
        },
        data: { status: 'refunded' },
      });
      const journal = journalEntriesService.postAutoEntry.mock.calls[0][1];
      expect(journal.lines).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            accountId: 'coa-AR',
            debitAmount: 0,
            creditAmount: 600000,
          }),
          expect.objectContaining({
            accountId: 'coa-settle-cash',
            debitAmount: 0,
            creditAmount: 400000,
          }),
        ]),
      );
    });

    it('credit-only partial return reduces AR and keeps cash at zero', async () => {
      const transaction = makeTransaction({
        total: new Decimal(1000000),
        payments: [
          {
            id: 'pay-credit',
            paymentMethod: 'credit',
            amount: new Decimal(1000000),
            status: 'pending',
          },
        ],
      });
      const tx = makeTxMock({
        transaction,
        createdRetur: makeCreatedRetur({
          refundAmount: new Decimal(500000),
          creditReturnAmount: new Decimal(500000),
          cashReturnAmount: new Decimal(0),
        }),
      });
      prisma.$transaction.mockImplementation(async (cb: any) => cb(tx));

      await service.create(
        {
          ...baseDto,
          items: [
            { transactionItemId: 'ti-1', productId: 'prod-1', quantity: 1 },
          ],
        },
        'user-1',
      );

      expect(tx.salesReturn.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          creditReturnAmount: new Decimal(500000),
          cashReturnAmount: new Decimal(0),
        }),
      });
      expect(tx.customer.update).toHaveBeenCalledWith({
        where: { id: 'cust-1' },
        data: { creditUsed: { decrement: new Decimal(500000) } },
      });
      expect(tx.payment.updateMany).not.toHaveBeenCalled();
      expect(tx.salesTransaction.update).toHaveBeenCalledWith({
        where: { id: 'trx-1' },
        data: expect.objectContaining({ status: 'completed' }),
      });
    });

    it('deposit refund requires customer and credits deposit subledger', async () => {
      const tx = makeTxMock();
      prisma.$transaction.mockImplementation(async (cb: any) => cb(tx));

      await service.create({ ...baseDto, settlementType: 'deposit' }, 'user-1');

      expect(tx.customerDeposit.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          customerId: 'cust-1',
          amount: new Decimal(1000000),
          type: 'return_credit',
          referenceId: 'retur-1',
        }),
      });
      expect(tx.customer.update).toHaveBeenCalledWith({
        where: { id: 'cust-1' },
        data: { depositBalance: { increment: new Decimal(1000000) } },
      });
      const journal = journalEntriesService.postAutoEntry.mock.calls[0][1];
      expect(journal.lines).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            accountId: 'coa-DEPOSIT_SPP',
            debitAmount: 0,
            creditAmount: 1000000,
          }),
        ]),
      );
      expect(coaResolver.resolveSettlementAccount).not.toHaveBeenCalled();

      const noCustomerTx = makeTxMock({
        transaction: makeTransaction({ customerId: null, customer: null }),
      });
      prisma.$transaction.mockImplementation(async (cb: any) => cb(noCustomerTx));
      await expect(
        service.create({ ...baseDto, settlementType: 'deposit' }, 'user-1'),
      ).rejects.toThrow(BadRequestException);
    });

    it('exchange Option A credits DEPOSIT_SPP and CustomerDeposit, never Cash', async () => {
      const tx = makeTxMock();
      prisma.$transaction.mockImplementation(async (cb: any) => cb(tx));

      await service.create({ ...baseDto, settlementType: 'exchange' }, 'user-1');

      expect(coaResolver.resolveSettlementAccount).not.toHaveBeenCalled();
      expect(tx.customerDeposit.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          customerId: 'cust-1',
          amount: new Decimal(1000000),
          type: 'return_credit',
          referenceId: 'retur-1',
        }),
      });
      expect(tx.customer.update).toHaveBeenCalledWith({
        where: { id: 'cust-1' },
        data: { depositBalance: { increment: new Decimal(1000000) } },
      });
      const journal = journalEntriesService.postAutoEntry.mock.calls[0][1];
      expect(journal.lines).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            accountId: 'coa-DEPOSIT_SPP',
            debitAmount: 0,
            creditAmount: 1000000,
          }),
        ]),
      );
      expect(journal.lines.some((l: any) => l.accountId === 'coa-settle-cash')).toBe(
        false,
      );
    });

    it('mirrors shipping refund, discount adjustment, proportional PPN and rounding balance', async () => {
      const transaction = makeTransaction({
        subtotal: new Decimal(1000000),
        taxAmount: new Decimal(100000),
        total: new Decimal(1100000),
        items: [
          {
            ...makeTransaction().items[0],
            quantity: new Decimal(1),
            unitPrice: new Decimal(1000000),
            subtotal: new Decimal(1000000),
          },
        ],
        payments: [
          {
            id: 'pay-1',
            paymentMethod: 'cash',
            amount: new Decimal(1100000),
            status: 'completed',
          },
        ],
      });
      const tx = makeTxMock({ transaction });
      prisma.$transaction.mockImplementation(async (cb: any) => cb(tx));

      await service.create(
        {
          ...baseDto,
          shippingRefund: 50000,
          discountAdjustment: 20000,
          roundingAdjustment: 100,
          items: [
            { transactionItemId: 'ti-1', productId: 'prod-1', quantity: 1 },
          ],
        },
        'user-1',
      );

      const journal = journalEntriesService.postAutoEntry.mock.calls[0][1];
      expect(journal.lines).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            accountId: 'coa-SALES_RETURN_SPP',
            debitAmount: 900100,
            creditAmount: 0,
          }),
          expect.objectContaining({
            accountId: 'coa-SALES_SHIPPING',
            debitAmount: 50000,
            creditAmount: 0,
          }),
          expect.objectContaining({
            accountId: 'coa-PPN_OUT',
            debitAmount: 100000,
            creditAmount: 0,
          }),
          expect.objectContaining({
            accountId: 'coa-SALES_DISCOUNT',
            debitAmount: 0,
            creditAmount: 20000,
          }),
          expect.objectContaining({
            accountId: 'coa-settle-cash',
            debitAmount: 0,
            creditAmount: 1030100,
          }),
        ]),
      );
      const debit = journal.lines.reduce(
        (sum: number, l: any) => sum + l.debitAmount,
        0,
      );
      const credit = journal.lines.reduce(
        (sum: number, l: any) => sum + l.creditAmount,
        0,
      );
      expect(debit).toBeCloseTo(credit, 2);
    });

    it('validates explicit coaId (active/non-header/allowed type) even at zero amount', async () => {
      const tx = makeTxMock();
      tx.chartOfAccount.findFirst.mockResolvedValue({
        id: 'coa-bad',
        accountType: 'EXPENSE',
        isActive: true,
        isHeader: false,
      });
      prisma.$transaction.mockImplementation(async (cb: any) => cb(tx));

      await expect(
        service.create(
          {
            mode: 'manual',
            branchId: 'branch-1',
            customerId: 'cust-1',
            reason: 'retur gratis',
            settlementType: 'cash',
            coaId: 'coa-bad',
            items: [{ productId: 'prod-1', quantity: 1, unitPrice: 0 }],
          },
          'user-1',
        ),
      ).rejects.toThrow(BadRequestException);
      expect(tx.salesReturn.create).not.toHaveBeenCalled();
    });

    it('posts restock COGS journal even when totalReturn is zero (manual)', async () => {
      const tx = makeTxMock();
      prisma.$transaction.mockImplementation(async (cb: any) => cb(tx));

      await service.create(
        {
          mode: 'manual',
          branchId: 'branch-1',
          customerId: 'cust-1',
          reason: 'retur gratis',
          settlementType: 'cash',
          items: [{ productId: 'prod-1', quantity: 2, unitPrice: 0 }],
        },
        'user-1',
      );

      expect(Number(tx.salesReturn.create.mock.calls[0][0].data.refundAmount)).toBe(0);
      expect(journalEntriesService.postAutoEntry).toHaveBeenCalledWith(
        tx,
        expect.objectContaining({
          referenceType: 'sales_return',
          lines: [
            expect.objectContaining({
              accountId: 'coa-INVENTORY',
              debitAmount: 600000,
            }),
            expect.objectContaining({
              accountId: 'coa-COGS',
              creditAmount: 600000,
            }),
          ],
        }),
      );
    });

    it('retries returnNumber on unique collision', async () => {
      const tx = makeTxMock();
      tx.salesReturn.create
        .mockRejectedValueOnce({ code: 'P2002' })
        .mockResolvedValueOnce(makeCreatedRetur());
      prisma.$transaction.mockImplementation(async (cb: any) => cb(tx));

      await service.create(baseDto, 'user-1');

      expect(tx.salesReturn.create).toHaveBeenCalledTimes(2);
    });

    it('validates and stores canonical cash refund method', async () => {
      prisma.paymentMethod.findFirst.mockResolvedValue({
        code: 'transfer',
        name: 'Transfer',
        isActive: true,
        showInSr: true,
      });
      const tx = makeTxMock();
      prisma.$transaction.mockImplementation(async (cb: any) => cb(tx));
      await service.create(
        { ...baseDto, settlementType: 'cash', refundMethod: 'Transfer' },
        'user-1',
      );
      expect(prisma.paymentMethod.findFirst).toHaveBeenCalledWith(
        expect.objectContaining({ where: { code: 'transfer', deletedAt: null } }),
      );
      expect(tx.salesReturn.create).toHaveBeenCalledWith({
        data: expect.objectContaining({ refundMethod: 'transfer' }),
      });

      prisma.paymentMethod.findFirst.mockResolvedValue({
        code: 'e-wallet',
        name: 'E-Wallet',
        isActive: true,
        showInSr: false,
      });
      await expect(
        service.create(
          { ...baseDto, settlementType: 'cash', refundMethod: 'e-wallet' },
          'user-1',
        ),
      ).rejects.toThrow(`'E-Wallet'`);
    });

    it('numbers linked returns sequentially from the source invoice (R3 after two returns)', async () => {
      const transaction = makeTransaction({
        transactionNumber: 'SP260626-001',
      });
      const tx = makeTxMock({
        transaction,
        priorReturns: [
          { returnNumber: 'SP260626-001-R1' },
          { returnNumber: 'SP260626-001-R2' },
        ],
      });
      prisma.$transaction.mockImplementation(async (cb: any) => cb(tx));

      await service.create(
        {
          ...baseDto,
          items: [
            { transactionItemId: 'ti-1', productId: 'prod-1', quantity: 1 },
          ],
        },
        'user-1',
      );

      expect(tx.salesReturn.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          returnNumber: 'SP260626-001-R3',
        }),
      });
    });
  });

  describe('create — manual / Tanpa Faktur + konsinyasi', () => {
    const manualDto: CreateSalesReturnDto = {
      mode: 'manual',
      branchId: 'branch-1',
      customerId: 'cust-1',
      reason: 'tanpa faktur',
      settlementType: 'cash',
      items: [{ productId: 'prod-1', quantity: 2, unitPrice: 100000 }],
    };

    it('creates manual return without source invoice and books stock', async () => {
      const tx = makeTxMock();
      prisma.$transaction.mockImplementation(async (cb: any) => cb(tx));

      await service.create(manualDto, 'user-1');

      expect(tx.salesReturn.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          returnNumber: expect.stringMatching(/^SP\d{6}-R001$/),
          mode: 'manual',
          transactionId: null,
          branchId: 'branch-1',
          customerId: 'cust-1',
          warehouseId: badWarehouse.id,
          refundAmount: new Decimal(200000),
          creditReturnAmount: new Decimal(0),
          cashReturnAmount: new Decimal(200000),
        }),
      });
      expect(tx.salesTransaction.update).not.toHaveBeenCalled();
      const journal = journalEntriesService.postAutoEntry.mock.calls[0][1];
      expect(journal.lines).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            accountId: 'coa-SALES_RETURN_SPP',
            debitAmount: 200000,
          }),
          expect.objectContaining({
            accountId: 'coa-settle-cash',
            creditAmount: 200000,
          }),
        ]),
      );
    });

    it('supports konsinyasi credit settlement (creditReturnAmount, no cash)', async () => {
      const tx = makeTxMock({
        createdRetur: makeCreatedRetur({
          mode: 'manual',
          transactionId: null,
          refundAmount: new Decimal(200000),
          creditReturnAmount: new Decimal(200000),
          cashReturnAmount: new Decimal(0),
        }),
      });
      prisma.$transaction.mockImplementation(async (cb: any) => cb(tx));

      await service.create(
        {
          ...manualDto,
          isConsignment: true,
          settlementType: 'credit',
        },
        'user-1',
      );

      expect(tx.salesReturn.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          isConsignment: true,
          settlementType: 'credit',
          creditReturnAmount: new Decimal(200000),
          cashReturnAmount: new Decimal(0),
        }),
      });
      const journal = journalEntriesService.postAutoEntry.mock.calls[0][1];
      expect(journal.lines).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            accountId: 'coa-AR',
            debitAmount: 0,
            creditAmount: 200000,
          }),
        ]),
      );
      expect(journal.lines.some((l: any) => l.accountId.startsWith('coa-settle'))).toBe(
        false,
      );
    });

    it('requires branchId, customerId and non-empty items for manual mode', async () => {
      await expect(
        service.create({ ...manualDto, branchId: undefined }, 'user-1'),
      ).rejects.toThrow(BadRequestException);
      await expect(
        service.create({ ...manualDto, customerId: undefined }, 'user-1'),
      ).rejects.toThrow(BadRequestException);
      await expect(
        service.create({ ...manualDto, items: [] }, 'user-1'),
      ).rejects.toThrow(BadRequestException);
      const tx = makeTxMock();
      prisma.$transaction.mockImplementation(async (cb: any) => cb(tx));
      await expect(
        service.create(
          {
            ...manualDto,
            items: [{ productId: 'prod-1', quantity: 0, unitPrice: 1000 }],
          },
          'user-1',
        ),
      ).rejects.toThrow(BadRequestException);
    });
  });

  describe('returnable endpoint', () => {
    it('computes remaining qty, maxReturnAmount, paid/unpaid, barcode/unit and FIFO unitCost', async () => {
      const transaction = makeTransaction();
      prisma.salesTransaction.findUnique.mockResolvedValue(transaction);
      prisma.salesReturn.findMany.mockResolvedValue([
        {
          refundAmount: new Decimal(500000),
          items: [
            { transactionItemId: 'ti-1', productId: 'prod-1', quantity: new Decimal(1) },
          ],
        },
      ]);
      prisma.stockMovement.findFirst.mockResolvedValue({
        unitCost: new Decimal(275000),
      });

      const result = await service.returnable('trx-1');

      expect(result.totalFaktur).toBe(1000000);
      expect(result.totalReturnedBefore).toBe(500000);
      expect(result.maxReturnAmount).toBe(500000);
      expect(result.paidAmount).toBe(1000000);
      expect(result.unpaidAmount).toBe(0);
      expect(result.items).toEqual([
        expect.objectContaining({
          transactionItemId: 'ti-1',
          productId: 'prod-1',
          productName: 'Barang Uji',
          productSku: 'SKU-1',
          barcode: '1234567890',
          unitName: 'PCS',
          quantitySold: 2,
          quantityReturned: 1,
          quantityRemaining: 1,
          unitPrice: 500000,
          discountAmount: 0,
          unitCost: 275000,
        }),
      ]);
    });
  });

  describe('findOne detail', () => {
    it('includes linked journal entries, stock movements and customer deposits', async () => {
      const retur = makeCreatedRetur();
      prisma.salesReturn.findUnique.mockResolvedValue(retur);
      prisma.journalEntry.findMany.mockResolvedValue([{ id: 'je-1' }]);
      prisma.stockMovement.findMany.mockResolvedValue([{ id: 'sm-1' }]);
      prisma.customerDeposit.findMany.mockResolvedValue([{ id: 'cd-1' }]);

      const result = await service.findOne('retur-1');

      expect(result).toEqual(
        expect.objectContaining({
          id: 'retur-1',
          journalEntries: [{ id: 'je-1' }],
          stockMovements: [{ id: 'sm-1' }],
          customerDeposits: [{ id: 'cd-1' }],
        }),
      );
      expect(prisma.salesReturn.findUnique).toHaveBeenCalledWith({
        where: { id: 'retur-1' },
        include: expect.objectContaining({
          items: true,
          transaction: expect.any(Object),
          warehouse: true,
          customer: true,
          coa: true,
          processedByUser: expect.any(Object),
        }),
      });
      expect(prisma.journalEntry.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { referenceType: 'sales_return', referenceId: 'retur-1' },
        }),
      );
      expect(prisma.stockMovement.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { referenceType: 'SALES_RETURN', referenceId: 'retur-1' },
        }),
      );
      expect(prisma.customerDeposit.findMany).toHaveBeenCalledWith(
        expect.objectContaining({ where: { referenceId: 'retur-1' } }),
      );
    });

    it('throws NotFound when missing', async () => {
      prisma.salesReturn.findUnique.mockResolvedValue(null);
      await expect(service.findOne('nope')).rejects.toThrow(NotFoundException);
    });
  });

  describe('findByTransaction', () => {
    it('returns all returns for the transaction in chronological order', async () => {
      prisma.salesReturn.findMany.mockResolvedValue([
        makeCreatedRetur(),
        makeCreatedRetur({ id: 'retur-2' }),
      ]);
      const result = await service.findByTransaction('trx-1');
      expect(result).toHaveLength(2);
      expect(prisma.salesReturn.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { transactionId: 'trx-1' },
          orderBy: { createdAt: 'asc' },
        }),
      );
    });

    it('checks transaction branch when branch filter is present', async () => {
      prisma.salesTransaction.findUnique.mockResolvedValue({
        id: 'trx-1',
        branchId: 'branch-2',
      });
      await expect(
        service.findByTransaction('trx-1', {
          branchIds: ['branch-1'],
          all: false,
        }),
      ).rejects.toThrow(ForbiddenException);
      expect(prisma.salesReturn.findMany).not.toHaveBeenCalled();
    });
  });

  describe('uploadProof', () => {
    it('saves pdf to sales-return-proofs and updates paymentProofPath', async () => {
      prisma.salesReturn.findUnique.mockResolvedValue({
        id: 'retur-1',
        branchId: 'branch-1',
        paymentProofPath: null,
      });
      prisma.salesReturn.update.mockResolvedValue({
        id: 'retur-1',
        paymentProofPath: '/uploads/sales-return-proofs/proof.pdf',
      });

      const result = await service.uploadProof(
        'retur-1',
        {
          originalname: 'bukti.pdf',
          mimetype: 'application/pdf',
          size: 2048,
          buffer: Buffer.from('pdf'),
        },
        'user-1',
      );

      expect(storageService.save).toHaveBeenCalledWith(
        'sales-return-proofs',
        expect.stringMatching(/^retur-1-.*\.pdf$/),
        expect.any(Buffer),
      );
      expect(prisma.salesReturn.update).toHaveBeenCalledWith({
        where: { id: 'retur-1' },
        data: { paymentProofPath: '/uploads/sales-return-proofs/proof.pdf' },
      });
      expect(result.paymentProofPath).toBe(
        '/uploads/sales-return-proofs/proof.pdf',
      );
    });

    it('rejects unsupported mime, oversize files, missing return and cross-branch', async () => {
      prisma.salesReturn.findUnique.mockResolvedValue({
        id: 'retur-1',
        branchId: 'branch-1',
      });
      await expect(
        service.uploadProof('retur-1', {
          originalname: 'a.txt',
          mimetype: 'text/plain',
          size: 10,
          buffer: Buffer.from('x'),
        }),
      ).rejects.toThrow(BadRequestException);
      await expect(
        service.uploadProof('retur-1', {
          originalname: 'a.pdf',
          mimetype: 'application/pdf',
          size: 11 * 1024 * 1024,
          buffer: Buffer.from('x'),
        }),
      ).rejects.toThrow(BadRequestException);
      await expect(
        service.uploadProof(
          'retur-1',
          {
            originalname: 'a.pdf',
            mimetype: 'application/pdf',
            size: 10,
            buffer: Buffer.from('x'),
          },
          'user-1',
          { branchIds: ['branch-2'], all: false },
        ),
      ).rejects.toThrow(ForbiddenException);

      prisma.salesReturn.findUnique.mockResolvedValue(null);
      await expect(
        service.uploadProof('missing', {
          originalname: 'a.pdf',
          mimetype: 'application/pdf',
          size: 10,
          buffer: Buffer.from('x'),
        }),
      ).rejects.toThrow(NotFoundException);
    });
  });
});
