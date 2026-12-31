import { Test, TestingModule } from '@nestjs/testing';
import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { Decimal } from '@prisma/client/runtime/library';
import { PrismaService } from '../../shared/services/prisma.service';
import { StockOpnameService } from './stock-opname.service';
import { assertNoFreezeOpname } from './opname-freeze.guard';

describe('StockOpnameService', () => {
  let service: StockOpnameService;
  let prisma: any;
  let tx: any;

  const outlet = { id: 'branch-1', name: 'Cabang 1', code: 'BR-1' };

  const warehouse = {
    id: 'wh-outlet-1',
    outletId: 'branch-1',
    outlet,
    type: 'GOOD',
    scope: 'OUTLET',
    isActive: true,
    createdAt: new Date(),
  };

  const product = {
    id: 'prod-1',
    name: 'Indomie Goreng',
    sku: 'SKU-0001',
    barcode: '8991002101234',
    costPrice: new Decimal(2500),
    isActive: true,
    deletedAt: null,
  };

  const opname = (overrides: any = {}) => ({
    id: 'op-1',
    opnameNumber: 'OP-20260821-123456',
    warehouseId: 'wh-outlet-1',
    warehouse: { outletId: 'branch-1', outlet },
    status: 'counting',
    startedBy: 'user-1',
    ...overrides,
  });

  beforeEach(async () => {
    tx = {
      stockOpname: {
        create: jest.fn(),
        update: jest.fn(),
        findUnique: jest.fn(),
      },
      stockOpnameItem: {
        update: jest.fn(),
        create: jest.fn(),
        delete: jest.fn(),
      },
      productStock: {
        findUnique: jest.fn(),
        create: jest.fn(),
        update: jest.fn(),
      },
      stockMovement: {
        create: jest.fn(),
      },
      // IGDERP-234 (OP2): scan log inside recordCount tx
      opnameScan: {
        findFirst: jest.fn().mockResolvedValue(null),
        create: jest.fn(),
      },
      // IGDERP-236 (OP4): correction + approval rows inside tx
      opnameCorrection: {
        create: jest.fn(),
      },
      opnameApproval: {
        create: jest.fn(),
      },
      // IGDERP-260: initial members inside the start tx
      opnameAssignment: {
        create: jest.fn(),
      },
    };

    prisma = {
      warehouse: { findUnique: jest.fn(), findFirst: jest.fn() },
      stockOpname: {
        findFirst: jest.fn(),
        findUnique: jest.fn(),
        findMany: jest.fn().mockResolvedValue([]),
        create: jest.fn(),
        update: jest.fn(),
      },
      productStock: {
        findMany: jest.fn().mockResolvedValue([]),
        findUnique: jest.fn(),
        create: jest.fn(),
        update: jest.fn(),
      },
      product: { findFirst: jest.fn() },
      stockOpnameItem: {
        findFirst: jest.fn(),
        findMany: jest.fn().mockResolvedValue([]),
        create: jest.fn(),
        delete: jest.fn(),
        update: jest.fn(),
      },
      stockMovement: { create: jest.fn() },
      // IGDERP-234 (OP2): blind-count delegates (empty by default)
      opnameAssignment: {
        findMany: jest.fn().mockResolvedValue([]),
        findFirst: jest.fn().mockResolvedValue(null),
        create: jest.fn(),
        delete: jest.fn(),
        deleteMany: jest.fn(),
      },
      opnameScan: {
        findMany: jest.fn().mockResolvedValue([]),
      },
      opnameException: {
        create: jest.fn(),
        findMany: jest.fn().mockResolvedValue([]),
        count: jest.fn().mockResolvedValue(0),
      },
      category: { findMany: jest.fn().mockResolvedValue([]) },
      user: { findMany: jest.fn().mockResolvedValue([]) },
      role: { findFirst: jest.fn().mockResolvedValue(null) },
      // IGDERP-236 (OP4): approver setting + outlet role holders
      opnameApproverSetting: {
        findFirst: jest.fn().mockResolvedValue(null),
        findUnique: jest.fn().mockResolvedValue(null),
        findMany: jest.fn().mockResolvedValue([]),
        create: jest.fn(),
        update: jest.fn(),
        delete: jest.fn(),
      },
      userBranch: {
        findMany: jest.fn().mockResolvedValue([]),
      },
      opnameApproval: {
        findMany: jest.fn().mockResolvedValue([]),
      },
      opnameCorrection: {
        findMany: jest.fn().mockResolvedValue([]),
      },
      $transaction: jest.fn(async (callback: any) => callback(tx)),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        StockOpnameService,
        { provide: PrismaService, useValue: prisma },
      ],
    }).compile();

    service = module.get<StockOpnameService>(StockOpnameService);
  });

  describe('startOpname', () => {
    it('resolves warehouse from warehouseId and snapshots products with stock', async () => {
      prisma.warehouse.findUnique.mockResolvedValue(warehouse);
      prisma.stockOpname.findMany.mockResolvedValue([]);
      prisma.productStock.findMany.mockResolvedValue([
        { productId: 'prod-1', quantityAvailable: new Decimal(10) },
        { productId: 'prod-2', quantityAvailable: new Decimal(5) },
      ]);
      tx.stockOpname.create.mockResolvedValue({ id: 'op-1' });
      tx.stockOpname.update.mockResolvedValue({
        id: 'op-1',
        status: 'counting',
        warehouse: { outletId: 'branch-1', outlet },
      });

      const result: any = await service.startOpname(
        { warehouseId: 'wh-outlet-1', opnameDate: '2026-08-21' },
        'user-1',
      );

      expect(prisma.stockOpname.findMany).toHaveBeenCalledWith({
        where: {
          warehouseId: 'wh-outlet-1',
          status: { in: ['draft', 'counting', 'completed'] },
        },
        include: expect.anything(),
      });
      const createArgs = tx.stockOpname.create.mock.calls[0][0];
      const createData = createArgs.data;
      expect(createData).not.toHaveProperty('branchId');
      expect(createData.items.create).toHaveLength(2);
      expect(createData.items.create[0].systemQuantity.toString()).toBe('10');
      expect(createData.items.create[0].physicalQuantity).toBeNull();
      expect(createData.status).toBe('draft');
      expect(createArgs.include).not.toHaveProperty('branch');
      expect(createArgs.include.warehouse).toEqual({ include: { outlet: true } });
      expect(tx.stockOpname.update).toHaveBeenCalledWith(
        expect.objectContaining({ data: { status: 'counting' } }),
      );
      expect(result.branchId).toBe('branch-1');
      expect(result.branch).toEqual(outlet);
    });

    it('resolves the GOOD OUTLET warehouse from a legacy branchId', async () => {
      prisma.warehouse.findFirst.mockResolvedValue(warehouse);
      prisma.stockOpname.findMany.mockResolvedValue([]);
      prisma.productStock.findMany.mockResolvedValue([]);
      tx.stockOpname.create.mockResolvedValue({ id: 'op-1' });
      tx.stockOpname.update.mockResolvedValue({});

      await service.startOpname(
        { branchId: 'branch-1', opnameDate: '2026-08-21' },
        'user-1',
      );

      expect(prisma.warehouse.findFirst).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({ outletId: 'branch-1', type: 'GOOD' }),
        }),
      );
    });

    it('rejects when an active opname exists for the warehouse', async () => {
      prisma.warehouse.findUnique.mockResolvedValue(warehouse);
      prisma.stockOpname.findMany.mockResolvedValue([
        opname({ items: [{ product: { categoryId: 'cat-1' } }] }),
      ]);

      await expect(
        service.startOpname(
          { warehouseId: 'wh-outlet-1', opnameDate: '2026-08-21' },
          'user-1',
        ),
      ).rejects.toThrow(BadRequestException);
    });

    it('rejects when a completed (unapproved) opname exists for the warehouse', async () => {
      prisma.warehouse.findUnique.mockResolvedValue(warehouse);
      prisma.stockOpname.findMany.mockResolvedValue([
        opname({ status: 'completed', items: [{ product: { categoryId: 'cat-1' } }] }),
      ]);

      await expect(
        service.startOpname(
          { warehouseId: 'wh-outlet-1', opnameDate: '2026-08-21' },
          'user-1',
        ),
      ).rejects.toThrow(BadRequestException);
      expect(prisma.stockOpname.findMany.mock.calls[0][0].where.status.in).toContain('completed');
    });

    it('rejects an inactive warehouse', async () => {
      prisma.warehouse.findUnique.mockResolvedValue({ ...warehouse, isActive: false });

      await expect(
        service.startOpname(
          { warehouseId: 'wh-outlet-1', opnameDate: '2026-08-21' },
          'user-1',
        ),
      ).rejects.toThrow(BadRequestException);
    });

    it('allows the same warehouse with disjoint categories (IGDERP-260)', async () => {
      prisma.warehouse.findUnique.mockResolvedValue(warehouse);
      prisma.stockOpname.findMany.mockResolvedValue([
        opname({ items: [{ product: { categoryId: 'cat-1' } }] }),
      ]);
      prisma.productStock.findMany.mockResolvedValue([]);
      tx.stockOpname.create.mockResolvedValue({ id: 'op-1' });
      tx.stockOpname.update.mockResolvedValue({});

      await service.startOpname(
        { warehouseId: 'wh-outlet-1', opnameDate: '2026-08-21', categoryIds: ['cat-2'] },
        'user-1',
      );

      expect(tx.stockOpname.create).toHaveBeenCalledTimes(1);
    });

    it('rejects the same warehouse with overlapping categories (IGDERP-260)', async () => {
      prisma.warehouse.findUnique.mockResolvedValue(warehouse);
      prisma.stockOpname.findMany.mockResolvedValue([
        opname({ items: [{ product: { categoryId: 'cat-1' } }, { product: { categoryId: 'cat-2' } }] }),
      ]);

      await expect(
        service.startOpname(
          { warehouseId: 'wh-outlet-1', opnameDate: '2026-08-21', categoryIds: ['cat-2', 'cat-3'] },
          'user-1',
        ),
      ).rejects.toThrow(BadRequestException);
    });

    it('blocks a full-warehouse start while a scoped session is active (IGDERP-260)', async () => {
      prisma.warehouse.findUnique.mockResolvedValue(warehouse);
      prisma.stockOpname.findMany.mockResolvedValue([
        opname({ items: [{ product: { categoryId: 'cat-1' } }] }),
      ]);

      await expect(
        service.startOpname(
          { warehouseId: 'wh-outlet-1', opnameDate: '2026-08-21' },
          'user-1',
        ),
      ).rejects.toThrow(BadRequestException);
    });

    it('creates initial members with the session (IGDERP-260)', async () => {
      prisma.warehouse.findUnique.mockResolvedValue(warehouse);
      prisma.stockOpname.findMany.mockResolvedValue([]);
      prisma.productStock.findMany.mockResolvedValue([]);
      prisma.user.findMany.mockResolvedValue([{ id: 'user-2' }]);
      prisma.category.findMany.mockResolvedValue([{ id: 'cat-1' }]);
      tx.stockOpname.create.mockResolvedValue({ id: 'op-1' });
      tx.stockOpname.update.mockResolvedValue({});

      await service.startOpname(
        {
          warehouseId: 'wh-outlet-1',
          opnameDate: '2026-08-21',
          categoryIds: ['cat-1'],
          assignments: [{ userId: 'user-2', categoryIds: ['cat-1'] }],
        },
        'user-1',
      );

      expect(tx.opnameAssignment.create).toHaveBeenCalledWith({
        data: { opnameId: 'op-1', userId: 'user-2', categoryId: 'cat-1' },
      });
    });

    it('rejects initial members outside the snapshot scope (IGDERP-260)', async () => {
      prisma.warehouse.findUnique.mockResolvedValue(warehouse);
      prisma.stockOpname.findMany.mockResolvedValue([]);
      prisma.productStock.findMany.mockResolvedValue([]);
      prisma.user.findMany.mockResolvedValue([{ id: 'user-2' }]);
      prisma.category.findMany.mockResolvedValue([{ id: 'cat-9' }]);

      await expect(
        service.startOpname(
          {
            warehouseId: 'wh-outlet-1',
            opnameDate: '2026-08-21',
            categoryIds: ['cat-1'],
            assignments: [{ userId: 'user-2', categoryIds: ['cat-9'] }],
          },
          'user-1',
        ),
      ).rejects.toThrow(BadRequestException);
    });
  });

  describe('removeAssignment (IGDERP-260)', () => {
    it('removes one member row and keeps count history', async () => {
      prisma.stockOpname.findUnique.mockResolvedValue(opname());
      prisma.opnameAssignment.findFirst.mockResolvedValue({ id: 'assign-1' });
      prisma.opnameAssignment.findMany.mockResolvedValue([]);

      await service.removeAssignment('op-1', 'user-2', 'cat-1');

      expect(prisma.opnameAssignment.delete).toHaveBeenCalledWith({ where: { id: 'assign-1' } });
      expect(prisma.opnameAssignment.findMany).toHaveBeenCalledWith(
        expect.objectContaining({ where: { opnameId: 'op-1' } }),
      );
    });

    it('removes the whole member when no category given (IGDERP-260)', async () => {
      prisma.stockOpname.findUnique.mockResolvedValue(opname());
      prisma.opnameAssignment.findMany.mockResolvedValue([]);

      await service.removeAssignment('op-1', 'user-2');

      expect(prisma.opnameAssignment.deleteMany).toHaveBeenCalledWith({
        where: { opnameId: 'op-1', userId: 'user-2' },
      });
    });

    it('throws when the assignment does not exist', async () => {
      prisma.stockOpname.findUnique.mockResolvedValue(opname());
      prisma.opnameAssignment.findFirst.mockResolvedValue(null);

      await expect(service.removeAssignment('op-1', 'user-2', 'cat-9')).rejects.toThrow(NotFoundException);
    });

    it('rejects removal on a non-active opname', async () => {
      prisma.stockOpname.findUnique.mockResolvedValue(opname({ status: 'approved' }));

      await expect(service.removeAssignment('op-1', 'user-2', 'cat-1')).rejects.toThrow(BadRequestException);
    });
  });

  describe('addAssignments without categories (IGDERP-260)', () => {
    it('joins the member to the whole session scope', async () => {
      prisma.stockOpname.findUnique.mockResolvedValue(opname());
      prisma.stockOpnameItem.findMany.mockResolvedValue([
        { product: { categoryId: 'cat-1' } },
        { product: { categoryId: 'cat-2' } },
      ]);
      prisma.category.findMany.mockResolvedValue([{ id: 'cat-1' }, { id: 'cat-2' }]);
      prisma.opnameAssignment.findFirst.mockResolvedValue(null);
      prisma.opnameAssignment.findMany.mockResolvedValue([]);

      await service.addAssignments('op-1', { userId: 'user-2' } as any);

      expect(prisma.opnameAssignment.create).toHaveBeenCalledWith({
        data: { opnameId: 'op-1', userId: 'user-2', categoryId: 'cat-1' },
      });
      expect(prisma.opnameAssignment.create).toHaveBeenCalledWith({
        data: { opnameId: 'op-1', userId: 'user-2', categoryId: 'cat-2' },
      });
    });
  });

  describe('addItem (draft model)', () => {
    it('adds a product using live stock as system quantity', async () => {
      prisma.stockOpname.findUnique.mockResolvedValue(opname());
      prisma.product.findFirst.mockResolvedValue(product);
      prisma.stockOpnameItem.findFirst.mockResolvedValue(null);
      prisma.productStock.findUnique.mockResolvedValue({
        quantityAvailable: new Decimal(7),
      });
      prisma.stockOpnameItem.create.mockResolvedValue({ id: 'item-new' });
      // findById follow-up
      prisma.stockOpname.findUnique.mockResolvedValueOnce(opname());
      prisma.productStock.findMany.mockResolvedValue([]);

      await service.addItem('op-1', 'prod-1', { id: 'user-1' });

      const createData = prisma.stockOpnameItem.create.mock.calls[0][0].data;
      expect(createData.productId).toBe('prod-1');
      expect(createData.systemQuantity.toString()).toBe('7');
      expect(createData.physicalQuantity).toBeNull();
    });

    it('uses 0 as system quantity when no stock row exists', async () => {
      prisma.stockOpname.findUnique.mockResolvedValue(opname());
      prisma.product.findFirst.mockResolvedValue(product);
      prisma.stockOpnameItem.findFirst.mockResolvedValue(null);
      prisma.productStock.findUnique.mockResolvedValue(null);
      prisma.stockOpnameItem.create.mockResolvedValue({ id: 'item-new' });
      prisma.productStock.findMany.mockResolvedValue([]);

      await service.addItem('op-1', 'prod-1', { id: 'user-1' });

      expect(prisma.stockOpnameItem.create.mock.calls[0][0].data.systemQuantity.toString()).toBe('0');
    });

    it('rejects duplicate products', async () => {
      prisma.stockOpname.findUnique.mockResolvedValue(opname());
      prisma.product.findFirst.mockResolvedValue(product);
      prisma.stockOpnameItem.findFirst.mockResolvedValue({ id: 'item-1' });

      await expect(service.addItem('op-1', 'prod-1', { id: 'user-1' })).rejects.toThrow(
        BadRequestException,
      );
    });

    it('rejects adding to a non-active opname', async () => {
      prisma.stockOpname.findUnique.mockResolvedValue(opname({ status: 'approved' }));

      await expect(service.addItem('op-1', 'prod-1', { id: 'user-1' })).rejects.toThrow(
        BadRequestException,
      );
    });

    it('rejects unknown/inactive products', async () => {
      prisma.stockOpname.findUnique.mockResolvedValue(opname());
      prisma.product.findFirst.mockResolvedValue(null);

      await expect(service.addItem('op-1', 'prod-1', { id: 'user-1' })).rejects.toThrow(
        NotFoundException,
      );
    });
  });

  describe('removeItem (draft model)', () => {
    it('removes an existing uncounted item via soft delete', async () => {
      prisma.stockOpname.findUnique.mockResolvedValue(opname());
      prisma.stockOpnameItem.findFirst.mockResolvedValue({ id: 'item-1', physicalQuantity: null });
      prisma.productStock.findMany.mockResolvedValue([]);

      await service.removeItem('op-1', 'prod-1');

      expect(prisma.stockOpnameItem.update).toHaveBeenCalledWith({
        where: { id: 'item-1' },
        data: { deletedAt: expect.any(Date) },
      });
      expect(prisma.stockOpnameItem.delete).not.toHaveBeenCalled();
    });

    it('rejects removal of a product not in the opname', async () => {
      prisma.stockOpname.findUnique.mockResolvedValue(opname());
      prisma.stockOpnameItem.findFirst.mockResolvedValue(null);

      await expect(service.removeItem('op-1', 'prod-1')).rejects.toThrow(
        NotFoundException,
      );
    });

    it('rejects removal after the opname is completed', async () => {
      prisma.stockOpname.findUnique.mockResolvedValue(opname({ status: 'completed' }));

      await expect(service.removeItem('op-1', 'prod-1')).rejects.toThrow(
        BadRequestException,
      );
    });
  });

  describe('cancelOpname', () => {
    it('cancels an active opname with user + timestamp', async () => {
      prisma.stockOpname.findUnique.mockResolvedValue(opname());
      prisma.stockOpname.update.mockResolvedValue({
        id: 'op-1',
        status: 'cancelled',
        warehouse: { outletId: 'branch-1', outlet },
      });

      const result: any = await service.cancelOpname('op-1', 'user-2');

      const data = prisma.stockOpname.update.mock.calls[0][0].data;
      expect(data.status).toBe('cancelled');
      expect(data.cancelledBy).toBe('user-2');
      expect(data.cancelledAt).toBeInstanceOf(Date);
      expect(result.branchId).toBe('branch-1');
      expect(result.branch).toEqual(outlet);
    });

    it('rejects cancelling an approved opname', async () => {
      prisma.stockOpname.findUnique.mockResolvedValue(opname({ status: 'approved' }));

      await expect(service.cancelOpname('op-1', 'user-2')).rejects.toThrow(
        BadRequestException,
      );
    });

    it('cancels a completed (unapproved) opname, freeing the outlet', async () => {
      prisma.stockOpname.findUnique.mockResolvedValue(opname({ status: 'completed' }));
      prisma.stockOpname.update.mockResolvedValue({ id: 'op-1', status: 'cancelled' });

      await service.cancelOpname('op-1', 'user-2');

      expect(prisma.stockOpname.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'op-1' },
          data: expect.objectContaining({ status: 'cancelled', cancelledBy: 'user-2' }),
        }),
      );
    });
  });

  describe('recordCount', () => {
    const countingOpname = () =>
      opname({
        items: [
          {
            id: 'item-1',
            productId: 'prod-1',
            systemQuantity: new Decimal(10),
            product: { costPrice: new Decimal(2500) },
          },
        ],
      });

    it('captures LIVE stock at count time and computes discrepancy', async () => {
      prisma.stockOpname.findUnique.mockResolvedValue(countingOpname());
      tx.productStock.findUnique.mockResolvedValue({
        quantityAvailable: new Decimal(8),
      });
      tx.stockOpnameItem.update.mockResolvedValue({});
      tx.stockOpname.findUnique.mockResolvedValue({ id: 'op-1' });

      await service.recordCount(
        'op-1',
        { items: [{ productId: 'prod-1', physicalQuantity: 9 }] },
        'user-1',
      );

      const data = tx.stockOpnameItem.update.mock.calls[0][0].data;
      expect(data.physicalQuantity.toString()).toBe('9');
      // discrepancy = physical(9) - snapshot(10)
      expect(data.discrepancy.toString()).toBe('-1');
      expect(data.discrepancyValue.toString()).toBe('-2500');
      // live at count = 8 (2 already sold during the opname)
      expect(data.systemQuantityAtCount.toString()).toBe('8');
      expect(data.countedBy).toBe('user-1');
    });

    it('records 0 as live-at-count when no stock row exists', async () => {
      prisma.stockOpname.findUnique.mockResolvedValue(countingOpname());
      tx.productStock.findUnique.mockResolvedValue(null);
      tx.stockOpnameItem.update.mockResolvedValue({});
      tx.stockOpname.findUnique.mockResolvedValue({ id: 'op-1' });

      await service.recordCount(
        'op-1',
        { items: [{ productId: 'prod-1', physicalQuantity: 5 }] },
        'user-1',
      );

      expect(
        tx.stockOpnameItem.update.mock.calls[0][0].data.systemQuantityAtCount.toString(),
      ).toBe('0');
    });

    it('rejects recording counts when not counting', async () => {
      prisma.stockOpname.findUnique.mockResolvedValue(opname({ status: 'approved' }));

      await expect(
        service.recordCount(
          'op-1',
          { items: [{ productId: 'prod-1', physicalQuantity: 9 }] },
          'user-1',
        ),
      ).rejects.toThrow(BadRequestException);
    });
  });

  describe('recordCount per-condition rows (IGDERP-175)', () => {
    const row = (overrides: any = {}) => ({
      id: 'item-1',
      productId: 'prod-1',
      systemQuantity: new Decimal(10),
      physicalQuantity: null,
      condition: null,
      product: { costPrice: new Decimal(2500) },
      ...overrides,
    });

    it('claims the uncounted snapshot row on the first condition scan (no duplicate)', async () => {
      prisma.stockOpname.findUnique.mockResolvedValue(
        opname({ items: [row({ id: 'item-1', physicalQuantity: null, condition: null })] }),
      );
      tx.productStock.findUnique.mockResolvedValue({ quantityAvailable: new Decimal(10) });
      tx.stockOpnameItem.update.mockResolvedValue({});
      tx.stockOpname.findUnique.mockResolvedValue({ id: 'op-1' });

      await service.recordCount(
        'op-1',
        { items: [{ productId: 'prod-1', physicalQuantity: 7, condition: 'good' }] },
        'user-1',
      );

      expect(tx.stockOpnameItem.create).not.toHaveBeenCalled();
      expect(tx.stockOpnameItem.update).toHaveBeenCalledTimes(1);
      expect(tx.stockOpnameItem.update.mock.calls[0][0].where.id).toBe('item-1');
      expect(tx.stockOpnameItem.update.mock.calls[0][0].data.condition).toBe('good');
    });

    it('creates a second row when the condition is new', async () => {
      prisma.stockOpname.findUnique.mockResolvedValue(
        opname({ items: [row({ id: 'item-1', physicalQuantity: new Decimal(10), condition: 'good' })] }),
      );
      tx.productStock.findUnique.mockResolvedValue({ quantityAvailable: new Decimal(10) });
      tx.stockOpnameItem.create.mockResolvedValue({ id: 'item-2' });
      tx.stockOpnameItem.update.mockResolvedValue({});
      tx.stockOpname.findUnique.mockResolvedValue({ id: 'op-1' });

      await service.recordCount(
        'op-1',
        { items: [{ productId: 'prod-1', physicalQuantity: 2, condition: 'damaged' }] },
        'user-1',
      );

      expect(tx.stockOpnameItem.create).toHaveBeenCalledTimes(1);
      expect(tx.stockOpnameItem.create.mock.calls[0][0].data.condition).toBe('damaged');
      expect(tx.stockOpnameItem.update).toHaveBeenCalledTimes(1);
    });

    it('409s on same-condition re-scan without force', async () => {
      prisma.stockOpname.findUnique.mockResolvedValue(
        opname({ items: [row({ physicalQuantity: new Decimal(10), condition: 'good' })] }),
      );

      await expect(
        service.recordCount(
          'op-1',
          { items: [{ productId: 'prod-1', physicalQuantity: 10, condition: 'good' }] },
          'user-1',
        ),
      ).rejects.toThrow(ConflictException);
      expect(tx.stockOpnameItem.update).not.toHaveBeenCalled();
    });

    it('overwrites a counted row when force:true (explicit correction)', async () => {
      prisma.stockOpname.findUnique.mockResolvedValue(
        opname({ items: [row({ physicalQuantity: new Decimal(10), condition: 'good' })] }),
      );
      tx.productStock.findUnique.mockResolvedValue({ quantityAvailable: new Decimal(10) });
      tx.stockOpnameItem.update.mockResolvedValue({});
      tx.stockOpname.findUnique.mockResolvedValue({ id: 'op-1' });

      await service.recordCount(
        'op-1',
        { items: [{ productId: 'prod-1', physicalQuantity: 11, condition: 'good', force: true, correctionReason: 'salah baca label' }] },
        'user-2',
      );

      const data = tx.stockOpnameItem.update.mock.calls[0][0].data;
      expect(data.physicalQuantity.toString()).toBe('11');
      expect(data.countedBy).toBe('user-2');
    });

    it('requires condition when the product already has multiple rows', async () => {
      prisma.stockOpname.findUnique.mockResolvedValue(
        opname({
          items: [
            row({ id: 'item-1', condition: 'good' }),
            row({ id: 'item-2', condition: 'damaged' }),
          ],
        }),
      );

      await expect(
        service.recordCount('op-1', { items: [{ productId: 'prod-1', physicalQuantity: 1 }] }, 'user-1'),
      ).rejects.toThrow(BadRequestException);
    });
  });

  describe('completeOpname', () => {
    it('notifies approvers with branchId derived from warehouse.outletId', async () => {
      const notifications = { dispatch: jest.fn().mockResolvedValue(undefined) };
      const recipientResolver = {
        resolveOpnameApprovers: jest.fn().mockResolvedValue(['spv-1']),
      };
      const svc = new StockOpnameService(
        prisma,
        undefined,
        undefined,
        undefined,
        notifications as any,
        recipientResolver as any,
      );
      prisma.stockOpname.findUnique.mockResolvedValue(
        opname({
          status: 'counting',
          items: [
            { physicalQuantity: new Decimal(1), discrepancyValue: new Decimal(0) },
          ],
        }),
      );
      prisma.stockOpname.update.mockResolvedValue({
        id: 'op-1',
        status: 'completed',
        warehouse: { outletId: 'branch-1', outlet },
      });

      await svc.completeOpname('op-1', 'user-1');
      await new Promise((resolve) => setImmediate(resolve));

      expect(recipientResolver.resolveOpnameApprovers).toHaveBeenCalledWith('branch-1');
      expect(notifications.dispatch).toHaveBeenCalledWith(
        expect.objectContaining({
          eventType: 'inventory.opname.completed',
          branchId: 'branch-1',
        }),
      );
    });

    it('rejects when items remain uncounted', async () => {
      prisma.stockOpname.findUnique.mockResolvedValue(
        opname({
          items: [
            { id: 'i1', physicalQuantity: new Decimal(5), discrepancyValue: new Decimal(0) },
            { id: 'i2', physicalQuantity: null, discrepancyValue: null },
          ],
        }),
      );

      await expect(service.completeOpname('op-1', 'user-1')).rejects.toThrow(
        BadRequestException,
      );
    });

    it('completes with total discrepancy value', async () => {
      prisma.stockOpname.findUnique.mockResolvedValue(
        opname({
          items: [
            { id: 'i1', physicalQuantity: new Decimal(5), discrepancyValue: new Decimal(-2500) },
            { id: 'i2', physicalQuantity: new Decimal(3), discrepancyValue: new Decimal(5000) },
          ],
        }),
      );
      prisma.stockOpname.update.mockResolvedValue({
        id: 'op-1',
        status: 'completed',
        warehouse: { outletId: 'branch-1', outlet },
      });

      const result: any = await service.completeOpname('op-1', 'user-1');

      const data = prisma.stockOpname.update.mock.calls[0][0].data;
      expect(data.status).toBe('completed');
      expect(data.totalDiscrepancyValue.toString()).toBe('2500');
      expect(data.completedBy).toBe('user-1');
      expect(result.branchId).toBe('branch-1');
      expect(result.branch).toEqual(outlet);
    });
  });

  describe('approveOpname (sale-safe reconciliation)', () => {
    const completedOpname = (items: any[]) =>
      opname({
        status: 'completed',
        items: items.map((i) => ({ product: { costPrice: new Decimal(1000) }, ...i })),
      });

    it('preserves sales that happened during the opname (counted 2, sold 1 → 1)', async () => {
      prisma.stockOpname.findUnique.mockResolvedValue(
        completedOpname([
          {
            id: 'i1',
            productId: 'prod-1',
            systemQuantity: new Decimal(2),
            systemQuantityAtCount: new Decimal(2),
            physicalQuantity: new Decimal(2),
            discrepancy: new Decimal(0),
            condition: 'good',
          },
        ]),
      );
      tx.productStock.findUnique.mockResolvedValue({
        quantityAvailable: new Decimal(1), // 1 sold after the count
        quantityDamaged: new Decimal(0),
      });
      tx.productStock.update.mockResolvedValue({});
      tx.stockOpname.update.mockResolvedValue({ id: 'op-1', status: 'approved' });

      await service.approveOpname('op-1', 'spv-1');

      const updateData = tx.productStock.update.mock.calls[0][0].data;
      // final = physical(2) + live(1) - liveAtCount(2) = 1
      expect(updateData.quantityAvailable.toString()).toBe('1');
      // change vs live = 0 → no adjustment movement needed (the POS sale already moved stock)
      expect(tx.stockMovement.create).not.toHaveBeenCalled();
    });

    it('applies the physical discrepancy when no sales happened (10 → counted 7)', async () => {
      prisma.stockOpname.findUnique.mockResolvedValue(
        completedOpname([
          {
            id: 'i1',
            productId: 'prod-1',
            systemQuantity: new Decimal(10),
            systemQuantityAtCount: new Decimal(10),
            physicalQuantity: new Decimal(7),
            discrepancy: new Decimal(-3),
            condition: 'good',
          },
        ]),
      );
      tx.productStock.findUnique.mockResolvedValue({
        quantityAvailable: new Decimal(10),
        quantityDamaged: new Decimal(0),
      });
      tx.productStock.update.mockResolvedValue({});
      tx.stockOpname.update.mockResolvedValue({});

      await service.approveOpname('op-1', 'spv-1');

      const updateData = tx.productStock.update.mock.calls[0][0].data;
      expect(updateData.quantityAvailable.toString()).toBe('7');
      const movement = tx.stockMovement.create.mock.calls[0][0].data;
      expect(movement.quantityChange.toString()).toBe('-3');
      expect(movement).not.toHaveProperty('branchId');
      expect(movement.warehouseId).toBe('wh-outlet-1');
    });

    it('falls back to physical when systemQuantityAtCount is null (legacy data)', async () => {
      prisma.stockOpname.findUnique.mockResolvedValue(
        completedOpname([
          {
            id: 'i1',
            productId: 'prod-1',
            systemQuantity: new Decimal(10),
            systemQuantityAtCount: null,
            physicalQuantity: new Decimal(12),
            discrepancy: new Decimal(2),
            condition: 'good',
          },
        ]),
      );
      tx.productStock.findUnique.mockResolvedValue({
        quantityAvailable: new Decimal(10),
        quantityDamaged: new Decimal(0),
      });
      tx.productStock.update.mockResolvedValue({});
      tx.stockOpname.update.mockResolvedValue({});

      await service.approveOpname('op-1', 'spv-1');

      expect(tx.productStock.update.mock.calls[0][0].data.quantityAvailable.toString()).toBe('12');
    });

    it('reclassifies damaged units even with zero discrepancy (10 counted, all damaged)', async () => {
      prisma.stockOpname.findUnique.mockResolvedValue(
        completedOpname([
          {
            id: 'i1',
            productId: 'prod-1',
            systemQuantity: new Decimal(10),
            systemQuantityAtCount: new Decimal(10),
            physicalQuantity: new Decimal(10),
            discrepancy: new Decimal(0),
            condition: 'damaged',
          },
        ]),
      );
      tx.productStock.findUnique.mockResolvedValue({
        quantityAvailable: new Decimal(10),
        quantityDamaged: new Decimal(0),
      });
      tx.productStock.update.mockResolvedValue({});
      tx.stockOpname.update.mockResolvedValue({});

      await service.approveOpname('op-1', 'spv-1');

      const updateData = tx.productStock.update.mock.calls[0][0].data;
      // available = final(10) - physical(10) = 0; damaged = 0 + 10 = 10
      expect(updateData.quantityAvailable.toString()).toBe('0');
      expect(updateData.quantityDamaged.toString()).toBe('10');
      // movement still created for the reclassification
      expect(tx.stockMovement.create).toHaveBeenCalled();
      const movement = tx.stockMovement.create.mock.calls[0][0].data;
      expect(movement.notes).toContain('damaged');
    });

    it('creates a zero stock row when the product has none', async () => {
      prisma.stockOpname.findUnique.mockResolvedValue(
        completedOpname([
          {
            id: 'i1',
            productId: 'prod-new',
            systemQuantity: new Decimal(0),
            systemQuantityAtCount: new Decimal(0),
            physicalQuantity: new Decimal(4),
            discrepancy: new Decimal(4),
            condition: 'good',
          },
        ]),
      );
      tx.productStock.findUnique.mockResolvedValue(null);
      tx.productStock.create.mockResolvedValue({
        quantityAvailable: new Decimal(0),
        quantityDamaged: new Decimal(0),
      });
      tx.productStock.update.mockResolvedValue({});
      tx.stockOpname.update.mockResolvedValue({});

      await service.approveOpname('op-1', 'spv-1');

      expect(tx.productStock.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ productId: 'prod-new' }),
        }),
      );
      expect(tx.productStock.create.mock.calls[0][0].data).not.toHaveProperty('branchId');
      expect(tx.productStock.update.mock.calls[0][0].data.quantityAvailable.toString()).toBe('4');
    });

    it('rejects approval when not completed', async () => {
      prisma.stockOpname.findUnique.mockResolvedValue(opname({ status: 'counting' }));

      await expect(service.approveOpname('op-1', 'spv-1')).rejects.toThrow(
        BadRequestException,
      );
    });
  });

  describe('findById', () => {
    it('attaches live quantities from product_stock', async () => {
      prisma.stockOpname.findUnique.mockResolvedValue(
        opname({
          items: [
            {
              id: 'i1',
              productId: 'prod-1',
              product: { name: 'X' },
            },
            {
              id: 'i2',
              productId: 'prod-2',
              product: { name: 'Y' },
            },
          ],
        }),
      );
      prisma.productStock.findMany.mockResolvedValue([
        { productId: 'prod-1', quantityAvailable: new Decimal(3) },
      ]);

      const result: any = await service.findById('op-1');

      expect(result.items[0].liveQuantity.toString()).toBe('3');
      expect(result.items[1].liveQuantity.toString()).toBe('0');
      expect(result.branchId).toBe('branch-1');
      expect(result.branch).toEqual(outlet);
    });

    it('throws when not found', async () => {
      prisma.stockOpname.findUnique.mockResolvedValue(null);

      await expect(service.findById('op-1')).rejects.toThrow(NotFoundException);
    });
  });

  describe('startOpname type/code/approver (IGDERP-233)', () => {
    it('stores FREEZE type, join code and approver by default', async () => {
      prisma.warehouse.findUnique.mockResolvedValue(warehouse);
      prisma.stockOpname.findMany.mockResolvedValue([]);
      prisma.productStock.findMany.mockResolvedValue([]);
      tx.stockOpname.create.mockResolvedValue({ id: 'op-1' });
      tx.stockOpname.update.mockResolvedValue({});

      await service.startOpname(
        { warehouseId: 'wh-outlet-1', opnameDate: '2026-10-28', approverId: 'mgr-1' },
        'user-1',
      );

      const data = tx.stockOpname.create.mock.calls[0][0].data;
      expect(data.opnameType).toBe('FREEZE');
      expect(data.code).toMatch(/^OPN-[A-Z2-9]{5}$/);
      expect(data.approverId).toBe('mgr-1');
    });

    it('stores OPEN type when requested', async () => {
      prisma.warehouse.findUnique.mockResolvedValue(warehouse);
      prisma.stockOpname.findMany.mockResolvedValue([]);
      prisma.productStock.findMany.mockResolvedValue([]);
      tx.stockOpname.create.mockResolvedValue({ id: 'op-1' });
      tx.stockOpname.update.mockResolvedValue({});

      await service.startOpname(
        { warehouseId: 'wh-outlet-1', opnameDate: '2026-10-28', opnameType: 'OPEN' },
        'user-1',
      );

      const data = tx.stockOpname.create.mock.calls[0][0].data;
      expect(data.opnameType).toBe('OPEN');
      expect(data.approverId).toBeNull();
    });

    it('scopes the snapshot to the selected categories', async () => {
      prisma.warehouse.findUnique.mockResolvedValue(warehouse);
      prisma.stockOpname.findMany.mockResolvedValue([]);
      prisma.productStock.findMany.mockResolvedValue([]);
      tx.stockOpname.create.mockResolvedValue({ id: 'op-1' });
      tx.stockOpname.update.mockResolvedValue({});

      await service.startOpname(
        { warehouseId: 'wh-outlet-1', opnameDate: '2026-10-28', categoryIds: ['cat-1', 'cat-2'] },
        'user-1',
      );

      expect(prisma.productStock.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            product: expect.objectContaining({ categoryId: { in: ['cat-1', 'cat-2'] } }),
          }),
        }),
      );
    });

    it('retries code generation on collision', async () => {
      prisma.warehouse.findUnique.mockResolvedValue(warehouse);
      prisma.stockOpname.findMany.mockResolvedValue([]); // no active session
      prisma.stockOpname.findFirst
        .mockResolvedValueOnce({ id: 'other' }) // code collision
        .mockResolvedValue(null); // retry is unique
      prisma.productStock.findMany.mockResolvedValue([]);
      tx.stockOpname.create.mockResolvedValue({ id: 'op-1' });
      tx.stockOpname.update.mockResolvedValue({});

      await service.startOpname(
        { warehouseId: 'wh-outlet-1', opnameDate: '2026-10-28' },
        'user-1',
      );

      expect(prisma.stockOpname.findMany).toHaveBeenCalledTimes(1);
      expect(prisma.stockOpname.findFirst).toHaveBeenCalledTimes(2);
      expect(tx.stockOpname.create).toHaveBeenCalledTimes(1);
    });
  });

  describe('findByCode (IGDERP-233)', () => {
    it('normalizes the code and delegates to findById', async () => {
      prisma.stockOpname.findFirst.mockResolvedValue({ id: 'op-1' });
      prisma.stockOpname.findUnique.mockResolvedValue(opname({ items: [] }));
      prisma.productStock.findMany.mockResolvedValue([]);

      await service.findByCode('opn-abc12');

      expect(prisma.stockOpname.findFirst).toHaveBeenCalledWith({
        where: { code: 'OPN-ABC12' },
        select: { id: true },
      });
    });

    it('throws when the code is unknown', async () => {
      prisma.stockOpname.findFirst.mockResolvedValue(null);

      await expect(service.findByCode('OPN-NOPE1')).rejects.toThrow(NotFoundException);
    });
  });

  describe('assertNoFreezeOpname (IGDERP-233/259)', () => {
    it('throws when a FREEZE session covers the warehouse', async () => {
      prisma.stockOpname.findFirst.mockResolvedValue({
        opnameNumber: 'OP-20261028-000001',
        code: 'OPN-AAAAA',
      });

      await expect(
        assertNoFreezeOpname(prisma, 'wh-outlet-1', 'complete a sale'),
      ).rejects.toThrow(BadRequestException);
      expect(prisma.stockOpname.findFirst).toHaveBeenCalledWith({
        where: {
          warehouseId: 'wh-outlet-1',
          opnameType: 'FREEZE',
          status: { in: ['draft', 'counting', 'completed'] },
        },
      });
    });

    it('also freezes central SYSTEM warehouses (IGDERP-259)', async () => {
      prisma.stockOpname.findFirst.mockResolvedValue({
        opnameNumber: 'OP-20261028-000002',
        code: 'OPN-BBBBB',
      });

      await expect(
        assertNoFreezeOpname(prisma, 'wh-central-good', 'receive stock'),
      ).rejects.toThrow(/OP-20261028-000002/);
      expect(prisma.stockOpname.findFirst).toHaveBeenCalledWith({
        where: {
          warehouseId: 'wh-central-good',
          opnameType: 'FREEZE',
          status: { in: ['draft', 'counting', 'completed'] },
        },
      });
    });

    it('passes when no FREEZE session exists', async () => {
      prisma.stockOpname.findFirst.mockResolvedValue(null);

      await expect(
        assertNoFreezeOpname(prisma, 'wh-outlet-1', 'complete a sale'),
      ).resolves.toBeUndefined();
    });

    it('skips the check when warehouseId is missing', async () => {
      await expect(assertNoFreezeOpname(prisma, null, 'x')).resolves.toBeUndefined();
      await expect(assertNoFreezeOpname(prisma, undefined, 'x')).resolves.toBeUndefined();
      expect(prisma.stockOpname.findFirst).not.toHaveBeenCalled();
    });
  });

  describe('blind count (IGDERP-234)', () => {
    const blindItem = (overrides: any = {}) => ({
      id: 'item-1',
      productId: 'prod-1',
      systemQuantity: new Decimal(10),
      systemQuantityAtCount: new Decimal(9),
      physicalQuantity: new Decimal(9),
      discrepancy: new Decimal(-1),
      discrepancyValue: new Decimal(-2500),
      condition: 'good',
      countedBy: 'user-1',
      liveQuantity: new Decimal(8),
      product: {
        id: 'prod-1',
        name: 'Indomie Goreng',
        sku: 'SKU-0001',
        barcode: '8991002101234',
        categoryId: 'cat-1',
        costPrice: new Decimal(2500),
        category: { id: 'cat-1', name: 'Mie' },
      },
      ...overrides,
    });

    it('strips system/variance/live/cost for counter roles', async () => {
      prisma.stockOpname.findUnique.mockResolvedValue(opname({ items: [blindItem()] }));
      prisma.productStock.findMany.mockResolvedValue([]);

      const result: any = await service.findById('op-1', { roles: ['SODO'] });

      expect(result.items[0].systemQuantity).toBeUndefined();
      expect(result.items[0].systemQuantityAtCount).toBeUndefined();
      expect(result.items[0].discrepancy).toBeUndefined();
      expect(result.items[0].discrepancyValue).toBeUndefined();
      expect(result.items[0].liveQuantity).toBeUndefined();
      expect(result.items[0].product.costPrice).toBeUndefined();
      // header-level variance also stripped
      expect(result.totalDiscrepancyValue).toBeUndefined();
      // identity + own count stay visible
      expect(result.items[0].physicalQuantity.toString()).toBe('9');
      expect(result.items[0].product.barcode).toBe('8991002101234');
    });

    it('keeps the full view for OWNER/SUPERADMIN', async () => {
      prisma.stockOpname.findUnique.mockResolvedValue(opname({ items: [blindItem()] }));
      prisma.productStock.findMany.mockResolvedValue([]);

      for (const role of ['OWNER', 'SUPERADMIN']) {
        const result: any = await service.findById('op-1', { roles: [role] });

        expect(result.items[0].systemQuantity.toString()).toBe('10');
        expect(result.items[0].product.costPrice.toString()).toBe('2500');
      }
    });

    it('keeps the full view with inventory.opname.approve permission', async () => {
      prisma.stockOpname.findUnique.mockResolvedValue(opname({ items: [blindItem()] }));
      prisma.productStock.findMany.mockResolvedValue([]);

      const result: any = await service.findById('op-1', {
        roles: ['HS'],
        permissions: ['inventory.opname.approve'],
      });

      expect(result.items[0].systemQuantity.toString()).toBe('10');
      expect(result.items[0].product.costPrice.toString()).toBe('2500');
    });

    it('scopes the count view to assigned categories, unassigned users see all', async () => {
      const items = [
        blindItem({ id: 'i1', productId: 'prod-1' }),
        blindItem({
          id: 'i2',
          productId: 'prod-2',
          product: {
            id: 'prod-2', name: 'Aqua', sku: 'SKU-2', barcode: '8992',
            categoryId: 'cat-2', category: { id: 'cat-2', name: 'Minum' },
          },
        }),
      ];
      prisma.stockOpname.findUnique.mockResolvedValue(opname({ items }));
      prisma.productStock.findMany.mockResolvedValue([]);
      prisma.opnameAssignment.findMany.mockResolvedValue([
        { opnameId: 'op-1', userId: 'counter-1', categoryId: 'cat-1' },
      ]);

      const scoped: any = await service.getCountView('op-1', { id: 'counter-1', roles: ['SODO'] });
      expect(scoped.items.map((i: any) => i.productId)).toEqual(['prod-1']);
      expect(scoped.myCategoryIds).toEqual(['cat-1']);

      const open: any = await service.getCountView('op-1', { id: 'counter-9', roles: ['SODO'] });
      expect(open.items.map((i: any) => i.productId).sort()).toEqual(['prod-1', 'prod-2']);
      expect(open.myCategoryIds).toBeNull();
    });

    it('resolveBarcode: unknown barcode is a 404 and creates no line', async () => {
      prisma.stockOpname.findUnique.mockResolvedValue(
        opname({ status: 'counting', items: [blindItem()] }),
      );

      await expect(service.resolveBarcode('op-1', '000-UNKNOWN', { id: 'u1' })).rejects.toThrow(
        'UNKNOWN_BARCODE',
      );
      expect(prisma.stockOpnameItem.create).not.toHaveBeenCalled();
    });

    it('resolveBarcode: out-of-scope product is a 403', async () => {
      prisma.stockOpname.findUnique.mockResolvedValue(
        opname({ status: 'counting', items: [blindItem()] }),
      );
      prisma.opnameAssignment.findMany.mockResolvedValue([
        { opnameId: 'op-1', userId: 'counter-1', categoryId: 'cat-9' },
      ]);

      await expect(
        service.resolveBarcode('op-1', '8991002101234', { id: 'counter-1' }),
      ).rejects.toThrow('OUT_OF_SCOPE');
    });

    it('resolveBarcode: in-scope product returns identity without system stock', async () => {
      prisma.stockOpname.findUnique.mockResolvedValue(
        opname({ status: 'counting', items: [blindItem()] }),
      );

      const result: any = await service.resolveBarcode('op-1', '8991002101234', { id: 'u1' });

      expect(result.product.sku).toBe('SKU-0001');
      expect(result.product).not.toHaveProperty('costPrice');
      expect(result).not.toHaveProperty('systemQuantity');
      expect(result.lines[0].condition).toBe('good');
    });

    it('recordCount fans a GOOD/RUSAK/KADALUARSA scan out to rows + one scan event', async () => {
      prisma.stockOpname.findUnique.mockResolvedValue(
        opname({
          items: [
            {
              id: 'item-1',
              productId: 'prod-1',
              systemQuantity: new Decimal(10),
              physicalQuantity: null,
              condition: null,
              product: { costPrice: new Decimal(2500) },
            },
          ],
        }),
      );
      tx.productStock.findUnique.mockResolvedValue({ quantityAvailable: new Decimal(10) });
      tx.stockOpnameItem.update.mockResolvedValue({});
      tx.stockOpnameItem.create.mockResolvedValue({ id: 'item-2' });
      tx.opnameScan.create.mockResolvedValue({ id: 'scan-1' });

      await service.recordCount(
        'op-1',
        { items: [{ productId: 'prod-1', goodQuantity: 7, damagedQuantity: 2 }] },
        'counter-1',
      );

      // good claims the snapshot row, damaged creates a second row
      expect(tx.stockOpnameItem.create).toHaveBeenCalledTimes(1);
      expect(tx.stockOpnameItem.update).toHaveBeenCalledTimes(2);
      const scanData = tx.opnameScan.create.mock.calls[0][0].data;
      expect(scanData.goodQuantity.toString()).toBe('7');
      expect(scanData.damagedQuantity.toString()).toBe('2');
      expect(scanData.expiredQuantity.toString()).toBe('0');
      expect(scanData.scannedBy).toBe('counter-1');
      expect(scanData.revision).toBe(1);
    });

    it('recordCount increments scan revision on recount', async () => {
      prisma.stockOpname.findUnique.mockResolvedValue(
        opname({
          items: [
            {
              id: 'item-1',
              productId: 'prod-1',
              systemQuantity: new Decimal(10),
              physicalQuantity: new Decimal(9),
              condition: 'good',
              product: { costPrice: new Decimal(2500) },
            },
          ],
        }),
      );
      tx.productStock.findUnique.mockResolvedValue({ quantityAvailable: new Decimal(10) });
      tx.stockOpnameItem.update.mockResolvedValue({});
      tx.opnameScan.findFirst.mockResolvedValue({ revision: 2 });
      tx.opnameScan.create.mockResolvedValue({ id: 'scan-3' });

      await service.recordCount(
        'op-1',
        { items: [{ productId: 'prod-1', physicalQuantity: 8, condition: 'good', force: true, correctionReason: 'hitung ulang' }] },
        'counter-1',
      );

      expect(tx.opnameScan.create.mock.calls[0][0].data.revision).toBe(3);
    });

    it('recordCount rejects a payload with no quantity at all', async () => {
      prisma.stockOpname.findUnique.mockResolvedValue(
        opname({ items: [{ id: 'item-1', productId: 'prod-1', product: {} }] }),
      );

      await expect(
        service.recordCount('op-1', { items: [{ productId: 'prod-1' }] }, 'counter-1'),
      ).rejects.toThrow(BadRequestException);
    });

    it('assignments are addable mid-session and idempotent', async () => {
      prisma.stockOpname.findUnique.mockResolvedValue(opname({ status: 'counting' }));
      prisma.category.findMany.mockResolvedValue([{ id: 'cat-1' }]);
      prisma.opnameAssignment.findFirst.mockResolvedValue(null);
      prisma.opnameAssignment.create.mockResolvedValue({ id: 'a-1' });
      prisma.opnameAssignment.findMany.mockResolvedValue([
        { id: 'a-1', userId: 'counter-1', categoryId: 'cat-1' },
      ]);

      const roster = await service.addAssignments('op-1', { userId: 'counter-1', categoryIds: ['cat-1'] });

      expect(prisma.opnameAssignment.create).toHaveBeenCalledTimes(1);
      expect(roster).toHaveLength(1);

      // second add skips the existing row
      prisma.opnameAssignment.findFirst.mockResolvedValue({ id: 'a-1' });
      await service.addAssignments('op-1', { userId: 'counter-1', categoryIds: ['cat-1'] });
      expect(prisma.opnameAssignment.create).toHaveBeenCalledTimes(1);
    });

    it('assignments reject unknown categories', async () => {
      prisma.stockOpname.findUnique.mockResolvedValue(opname({ status: 'counting' }));
      prisma.category.findMany.mockResolvedValue([{ id: 'cat-1' }]);

      await expect(
        service.addAssignments('op-1', { userId: 'counter-1', categoryIds: ['cat-1', 'cat-nope'] }),
      ).rejects.toThrow(BadRequestException);
    });

    it('exceptions are logged without creating count lines', async () => {
      prisma.stockOpname.findUnique.mockResolvedValue(opname({ status: 'counting' }));
      prisma.opnameException.create.mockResolvedValue({ id: 'ex-1' });

      await service.logException('op-1', ' 000-UNKNOWN ', 'counter-1');

      expect(prisma.opnameException.create).toHaveBeenCalledWith({
        data: { opnameId: 'op-1', barcode: '000-UNKNOWN', scannedBy: 'counter-1' },
      });
      expect(prisma.stockOpnameItem.create).not.toHaveBeenCalled();
      expect(tx.stockOpnameItem.create).not.toHaveBeenCalled();
    });

    it('progress reports totals plus per-counter breakdown', async () => {
      prisma.stockOpname.findUnique.mockResolvedValue(
        opname({
          items: [
            { productId: 'prod-1', physicalQuantity: new Decimal(9), condition: 'good', countedBy: 'counter-1' },
            { productId: 'prod-1', physicalQuantity: new Decimal(2), condition: 'damaged', countedBy: 'counter-1' },
            { productId: 'prod-2', physicalQuantity: null, condition: null, countedBy: null },
          ],
        }),
      );
      prisma.opnameScan.findMany.mockResolvedValue([
        { scannedBy: 'counter-1', createdAt: new Date('2026-11-06T10:00:00Z') },
      ]);
      prisma.user.findMany.mockResolvedValue([{ id: 'counter-1', fullName: 'Andi', username: 'andi' }]);

      const progress: any = await service.getProgress('op-1');

      expect(progress.totals).toMatchObject({ rows: 3, countedRows: 2, remainingRows: 1, countedProducts: 1 });
      expect(progress.byUser).toHaveLength(1);
      expect(progress.byUser[0]).toMatchObject({
        userId: 'counter-1',
        displayName: 'Andi',
        rows: 2,
        products: 1,
        quantity: 11,
      });
    });
  });

  describe('variance review (IGDERP-235)', () => {
    const reviewRow = (overrides: any = {}) => ({
      id: 'item-1',
      productId: 'prod-1',
      systemQuantity: new Decimal(10),
      physicalQuantity: new Decimal(8),
      condition: 'good',
      countedBy: 'counter-1',
      createdAt: new Date('2026-11-06T08:00:00Z'),
      product: { id: 'prod-1', name: 'Indomie', sku: 'SKU-1', barcode: 'B1', costPrice: new Decimal(2500) },
      ...overrides,
    });
    const reviewOpname = (overrides: any = {}) => opname({
      opnameType: 'FREEZE',
      items: [],
      movements: [],
      ...overrides,
    });

    it('FREEZE: variance = physical − snapshot, value = variance × cost', async () => {
      prisma.stockOpname.findUnique.mockResolvedValue(reviewOpname({ items: [reviewRow()] }));

      const review: any = await service.getReview('op-1', { roles: ['OWNER'] });

      expect(review.selisih).toHaveLength(1);
      expect(review.selisih[0]).toMatchObject({
        productId: 'prod-1',
        snapshot: 10,
        expected: 10,
        physical: 8,
        variance: -2,
        varianceValue: -5000,
      });
      expect(review.summary).toMatchObject({ products: 1, selisih: 1, cocok: 0, belumDihitung: 0 });
    });

    it('OPEN: a SOLD movement shifts expected so the sale is not variance', async () => {
      prisma.stockOpname.findUnique.mockResolvedValue(
        reviewOpname({
          opnameType: 'OPEN',
          items: [reviewRow()],
          movements: [
            {
              id: 'm-1',
              productId: 'prod-1',
              movementType: 'SOLD',
              quantityChange: new Decimal(-2),
              createdAt: new Date('2026-11-06T09:00:00Z'),
            },
          ],
        }),
      );

      const review: any = await service.getReview('op-1', { roles: ['SUPERADMIN'] });

      // snapshot 10, sold 2 → expected 8, counted 8 → cocok
      expect(review.cocok).toHaveLength(1);
      expect(review.selisih).toHaveLength(0);
      expect(review.cocok[0]).toMatchObject({ expected: 8, physical: 8, variance: 0, movementTotal: -2 });
    });

    it('OPEN: movements before the product baseline are ignored', async () => {
      prisma.stockOpname.findUnique.mockResolvedValue(
        reviewOpname({
          opnameType: 'OPEN',
          items: [reviewRow()],
          movements: [
            {
              id: 'm-0',
              productId: 'prod-1',
              movementType: 'SOLD',
              quantityChange: new Decimal(-5),
              createdAt: new Date('2026-11-06T07:00:00Z'),
            },
          ],
        }),
      );

      const review: any = await service.getReview('op-1', {
        roles: ['HS'],
        permissions: ['inventory.opname.approve'],
      });

      expect(review.selisih[0]).toMatchObject({ expected: 10, variance: -2, movementTotal: 0 });
    });

    it('aggregates condition rows with a good/damaged/expired breakdown', async () => {
      prisma.stockOpname.findUnique.mockResolvedValue(
        reviewOpname({
          items: [
            reviewRow({ id: 'i-1', physicalQuantity: new Decimal(7), condition: 'good' }),
            reviewRow({ id: 'i-2', physicalQuantity: new Decimal(2), condition: 'damaged' }),
            reviewRow({ id: 'i-3', physicalQuantity: null, condition: null }),
          ],
        }),
      );

      const review: any = await service.getReview('op-1', { roles: ['OWNER'] });

      expect(review.selisih[0]).toMatchObject({
        physical: 9,
        variance: -1,
        breakdown: { good: 7, damaged: 2, expired: 0 },
      });
    });

    it('groups uncounted products as belumDihitung and strips variance for counters', async () => {
      prisma.stockOpname.findUnique.mockResolvedValue(
        reviewOpname({
          items: [
            reviewRow({ id: 'i-1', productId: 'prod-1', physicalQuantity: new Decimal(10) }),
            reviewRow({ id: 'i-2', productId: 'prod-2', physicalQuantity: null, condition: null }),
          ],
        }),
      );

      const full: any = await service.getReview('op-1', { roles: ['OWNER'] });
      expect(full.cocok).toHaveLength(1);
      expect(full.belumDihitung).toHaveLength(1);

      const blind: any = await service.getReview('op-1', { roles: ['SODO'] });
      expect(blind.cocok[0].variance).toBeUndefined();
      expect(blind.cocok[0].snapshot).toBeUndefined();
      expect(blind.cocok[0].expected).toBeUndefined();
      expect(blind.cocok[0].movements).toBeUndefined();
      expect(blind.cocok[0].physical).toBe(10);
      expect(blind.summary.totalVarianceValue).toBeUndefined();
    });
  });

  describe('approval + corrections + soft delete (IGDERP-236)', () => {
    const completedOpname = (overrides: any = {}) => opname({
      status: 'completed',
      approverId: 'spv-1',
      items: [
        {
          id: 'item-1',
          productId: 'prod-1',
          systemQuantity: new Decimal(10),
          physicalQuantity: new Decimal(8),
          systemQuantityAtCount: new Decimal(10),
          condition: 'good',
          product: { costPrice: new Decimal(2500) },
        },
      ],
      ...overrides,
    });

    beforeEach(() => {
      tx.productStock.findUnique.mockResolvedValue({
        quantityAvailable: new Decimal(10),
        quantityDamaged: new Decimal(0),
      });
      tx.productStock.update.mockResolvedValue({});
      tx.stockMovement.create.mockResolvedValue({});
      tx.stockOpname.update.mockResolvedValue({
        id: 'op-1',
        status: 'approved',
        warehouse: { outletId: 'branch-1', outlet },
      });
    });

    it('assigned approver approves and writes the approval log', async () => {
      prisma.stockOpname.findUnique.mockResolvedValue(completedOpname());

      const result: any = await service.approveOpname('op-1', 'spv-1', ['SPV']);

      expect(tx.opnameApproval.create).toHaveBeenCalledWith({
        data: { opnameId: 'op-1', approverId: 'spv-1', decision: 'APPROVED', note: null },
      });
      expect(tx.stockOpname.update).toHaveBeenCalledWith(
        expect.objectContaining({ where: { id: 'op-1' } }),
      );
      expect(result.branchId).toBe('branch-1');
      expect(result.branch).toEqual(outlet);
    });

    it('non-approver approve is a 403 and posts nothing', async () => {
      prisma.stockOpname.findUnique.mockResolvedValue(completedOpname());

      await expect(service.approveOpname('op-1', 'spv-2', ['SPV'])).rejects.toThrow(
        'Hanya approver yang ditetapkan',
      );
      expect(tx.productStock.update).not.toHaveBeenCalled();
      expect(tx.opnameApproval.create).not.toHaveBeenCalled();
    });

    it('OWNER bypasses the assignment and approves', async () => {
      prisma.stockOpname.findUnique.mockResolvedValue(completedOpname());

      await service.approveOpname('op-1', 'owner-1', ['OWNER']);

      expect(tx.opnameApproval.create).toHaveBeenCalled();
    });

    it('legacy session without approver keeps the role gate (SPV passes)', async () => {
      prisma.stockOpname.findUnique.mockResolvedValue(completedOpname({ approverId: null }));

      await service.approveOpname('op-1', 'spv-9', ['SPV']);

      expect(tx.opnameApproval.create).toHaveBeenCalled();
    });

    it('force without a reason on a counted row is a 400 and writes no correction', async () => {
      prisma.stockOpname.findUnique.mockResolvedValue(
        opname({
          items: [
            {
              id: 'item-1',
              productId: 'prod-1',
              systemQuantity: new Decimal(10),
              physicalQuantity: new Decimal(8),
              condition: 'good',
              product: { costPrice: new Decimal(100) },
            },
          ],
        }),
      );

      await expect(
        service.recordCount(
          'op-1',
          { items: [{ productId: 'prod-1', physicalQuantity: 9, condition: 'good', force: true }] },
          'counter-1',
        ),
      ).rejects.toThrow('correction reason is required');
      expect(tx.opnameCorrection.create).not.toHaveBeenCalled();
    });

    it('force with a reason writes a correction with old/new values', async () => {
      prisma.stockOpname.findUnique.mockResolvedValue(
        opname({
          items: [
            {
              id: 'item-1',
              productId: 'prod-1',
              systemQuantity: new Decimal(10),
              physicalQuantity: new Decimal(8),
              condition: 'good',
              product: { costPrice: new Decimal(100) },
            },
          ],
        }),
      );
      tx.productStock.findUnique.mockResolvedValue({ quantityAvailable: new Decimal(10) });
      tx.stockOpnameItem.update.mockResolvedValue({});

      await service.recordCount(
        'op-1',
        {
          items: [
            {
              productId: 'prod-1',
              physicalQuantity: 9,
              condition: 'good',
              force: true,
              correctionReason: 'salah hitung baris 2',
            },
          ],
        },
        'counter-1',
      );

      expect(tx.opnameCorrection.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          opnameId: 'op-1',
          productId: 'prod-1',
          condition: 'good',
          reason: 'salah hitung baris 2',
          correctedBy: 'counter-1',
        }),
      });
      const data = tx.opnameCorrection.create.mock.calls[0][0].data;
      expect(data.oldQuantity.toString()).toBe('8');
      expect(data.newQuantity.toString()).toBe('9');
    });

    it('removing a counted row is rejected (no hard delete)', async () => {
      prisma.stockOpname.findUnique.mockResolvedValue(opname());
      prisma.stockOpnameItem.findFirst.mockResolvedValue({
        id: 'item-1',
        physicalQuantity: new Decimal(5),
      });

      await expect(service.removeItem('op-1', 'item-1')).rejects.toThrow(
        'tidak bisa dihapus',
      );
      expect(prisma.stockOpnameItem.update).not.toHaveBeenCalled();
    });

    it('approver setting: override wins over the default role', async () => {
      prisma.opnameApproverSetting.findUnique.mockResolvedValue({ outletId: 'b-1', userId: 'spv-override' });

      await expect(service.resolveOutletApprover('b-1')).resolves.toBe('spv-override');
      expect(prisma.userBranch.findMany).not.toHaveBeenCalled();
    });

    it('approver setting: falls back to the first holder of the default role', async () => {
      prisma.opnameApproverSetting.findUnique.mockResolvedValue(null);
      prisma.opnameApproverSetting.findFirst.mockResolvedValue({ outletId: null, role: 'SPV' });
      prisma.opnameApproverSetting.findMany.mockResolvedValue([]);
      prisma.role.findFirst.mockResolvedValue({ code: 'SPV' });
      prisma.userBranch.findMany.mockResolvedValue([
        { userId: 'spv-a', user: { id: 'spv-a' } },
      ]);

      await expect(service.resolveOutletApprover('b-1')).resolves.toBe('spv-a');
    });

    it('approver setting: no row defaults to HS (live Headstore code)', async () => {
      prisma.opnameApproverSetting.findFirst.mockResolvedValue(null);
      prisma.opnameApproverSetting.findMany.mockResolvedValue([]);

      await expect(service.getApproverSetting()).resolves.toMatchObject({ defaultRole: 'HS' });
      expect(prisma.role.findFirst).not.toHaveBeenCalled();
    });

    it('approver setting: fossil saved role (MGR) heals to HS', async () => {
      prisma.opnameApproverSetting.findFirst.mockResolvedValue({ outletId: null, role: 'MGR' });
      prisma.opnameApproverSetting.findMany.mockResolvedValue([]);
      prisma.role.findFirst.mockResolvedValue(null);

      await expect(service.getApproverSetting()).resolves.toMatchObject({ defaultRole: 'HS' });
      expect(prisma.role.findFirst).toHaveBeenCalledWith(
        expect.objectContaining({ where: { code: 'MGR', deletedAt: null } }),
      );
    });

    it('startOpname pre-fills the approver from the setting when omitted', async () => {
      prisma.warehouse.findUnique.mockResolvedValue(warehouse);
      prisma.stockOpname.findFirst.mockResolvedValue(null);
      prisma.opnameApproverSetting.findUnique.mockResolvedValue({ outletId: 'branch-1', userId: 'spv-prefill' });
      prisma.productStock.findMany.mockResolvedValue([]);
      tx.stockOpname.create.mockResolvedValue({ id: 'op-1' });
      tx.stockOpname.update.mockResolvedValue({ id: 'op-1', status: 'counting' });

      await service.startOpname({ warehouseId: 'wh-outlet-1', opnameDate: '2026-11-06' }, 'user-1');

      expect(tx.stockOpname.create.mock.calls[0][0].data.approverId).toBe('spv-prefill');
    });

    it('findAll filters by warehouse outlet and hydrates branch fields', async () => {
      prisma.stockOpname.findMany.mockResolvedValue([
        opname({ items: [], warehouse: { outletId: 'branch-1', outlet } }),
      ]);

      const result: any = await service.findAll(
        'branch-1',
        undefined,
        undefined,
        { roles: ['OWNER'] },
      );

      const args = prisma.stockOpname.findMany.mock.calls[0][0];
      expect(args.where).toEqual({ warehouse: { outletId: 'branch-1' } });
      expect(args.include).not.toHaveProperty('branch');
      expect(args.include.warehouse).toEqual({ include: { outlet: true } });
      expect(result[0].branchId).toBe('branch-1');
      expect(result[0].branch).toEqual(outlet);

      await service.findAll(undefined, undefined, ['branch-1', 'branch-2'], {
        roles: ['OWNER'],
      });
      expect(prisma.stockOpname.findMany.mock.calls[1][0].where).toEqual({
        warehouse: { outletId: { in: ['branch-1', 'branch-2'] } },
      });
    });

    it('findAll filters by opname-date range (inclusive full days)', async () => {
      prisma.stockOpname.findMany.mockResolvedValue([]);

      await service.findAll(undefined, undefined, [], { roles: ['OWNER'] }, '2026-11-01', '2026-11-07');

      const where = prisma.stockOpname.findMany.mock.calls[0][0].where;
      expect(where.opnameDate.gte).toEqual(new Date('2026-11-01T00:00:00'));
      expect(where.opnameDate.lte).toEqual(new Date('2026-11-07T23:59:59.999'));
    });

    it('findAll omits the date clause when no range is given', async () => {
      prisma.stockOpname.findMany.mockResolvedValue([]);

      await service.findAll(undefined, undefined, [], { roles: ['OWNER'] });

      expect(prisma.stockOpname.findMany.mock.calls[0][0].where.opnameDate).toBeUndefined();
    });

    it('startOpname keeps an explicit approver over the setting', async () => {
      prisma.warehouse.findUnique.mockResolvedValue(warehouse);
      prisma.stockOpname.findFirst.mockResolvedValue(null);
      prisma.productStock.findMany.mockResolvedValue([]);
      tx.stockOpname.create.mockResolvedValue({ id: 'op-1' });
      tx.stockOpname.update.mockResolvedValue({ id: 'op-1', status: 'counting' });

      await service.startOpname(
        { warehouseId: 'wh-outlet-1', opnameDate: '2026-11-06', approverId: 'mgr-explicit' },
        'user-1',
      );

      expect(tx.stockOpname.create.mock.calls[0][0].data.approverId).toBe('mgr-explicit');
      expect(prisma.opnameApproverSetting.findUnique).not.toHaveBeenCalled();
    });
  });
});
