import { Test, TestingModule } from '@nestjs/testing';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../shared/services/prisma.service';
import { StorageService } from '../../shared/services/storage.service';
import { FileTokenService } from '../../shared/services/file-token.service';
import {
  BranchesService,
  slugifyBranchName,
  shortToken,
  generateIntakeToken,
} from './branches.service';

describe('BranchesService intake identity', () => {
  let service: BranchesService;
  let prisma: any;

  beforeEach(async () => {
    prisma = {
      branch: { findUnique: jest.fn(), findFirst: jest.fn(), create: jest.fn(), update: jest.fn(), findMany: jest.fn(), count: jest.fn() },
      user: { findUnique: jest.fn() },
      salesTransaction: { count: jest.fn() },
      serviceOrder: { count: jest.fn() },
      warehouse: { findMany: jest.fn(), count: jest.fn() },
      productStock: { count: jest.fn(), groupBy: jest.fn() },
      stockMovement: { count: jest.fn() },
      stockTransfer: { count: jest.fn() },
      stockOpname: { count: jest.fn() },
    };
    const module: TestingModule = await Test.createTestingModule({
      providers: [BranchesService, { provide: PrismaService, useValue: prisma }],
    }).compile();
    service = module.get<BranchesService>(BranchesService);
  });

  describe('slugifyBranchName', () => {
    it('slugifies outlet names', () => {
      expect(slugifyBranchName('Jember Pusat')).toBe('jember-pusat');
      expect(slugifyBranchName('  Kaliwates 2 ')).toBe('kaliwates-2');
    });

    it('falls back to outlet for empty names', () => {
      expect(slugifyBranchName('')).toBe('outlet');
      expect(slugifyBranchName('!!!')).toBe('outlet');
    });
  });

  describe('token helpers', () => {
    it('generates a 48-char hex intake token', () => {
      expect(generateIntakeToken()).toMatch(/^[0-9a-f]{48}$/);
    });

    it('generates a 4-char base36 short token', () => {
      expect(shortToken()).toMatch(/^[0-9a-z]{4}$/);
    });
  });

  describe('create', () => {
    it('auto-generates intakeToken + intakeSlug on new outlets', async () => {
      prisma.branch.findUnique.mockResolvedValue(null); // code + name + token/slug all free
      prisma.branch.findFirst.mockResolvedValue(null);
      prisma.branch.create.mockImplementation(async ({ data }: any) => ({ id: 'b-new', ...data }));
      const res: any = await service.create({ name: 'Jember Pusat' } as any);
      expect(res.intakeToken).toMatch(/^[0-9a-f]{48}$/);
      expect(res.intakeSlug).toMatch(/^jember-pusat-[0-9a-z]{4}$/);
      expect(res.intakePath).toBe(`/r/${res.intakeSlug}`);
      expect(prisma.branch.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ intakeToken: res.intakeToken, intakeSlug: res.intakeSlug }),
        }),
      );
    });

    it('creates NON_SALES branch without intake identity and persists GPS', async () => {
      prisma.branch.findUnique.mockResolvedValue(null);
      prisma.branch.findFirst.mockResolvedValue(null);
      prisma.branch.create.mockImplementation(async ({ data }: any) => ({ id: 'b-ns', ...data }));
      const res: any = await service.create({
        name: 'Gudang Pusat',
        type: 'NON_SALES',
        latitude: -8.17,
        longitude: 113.7,
        attendanceRadiusM: 250,
      } as any);
      expect(prisma.branch.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            type: 'NON_SALES',
            intakeToken: null,
            intakeSlug: null,
            latitude: -8.17,
            longitude: 113.7,
            attendanceRadiusM: 250,
          }),
        }),
      );
      expect(res.type).toBe('NON_SALES');
      expect(res.intakeToken).toBeNull();
      expect(res.intakeSlug).toBeNull();
      expect(res.intakePath).toBeNull();
      expect(res.latitude).toBe(-8.17);
      expect(res.longitude).toBe(113.7);
      expect(res.attendanceRadiusM).toBe(250);
    });
  });

  describe('findAll', () => {
    it('filters by branch type and ignores all/empty values', async () => {
      prisma.branch.findMany.mockResolvedValue([]);
      prisma.branch.count.mockResolvedValue(0);

      await service.findAll(1, 20, undefined, undefined, undefined, 'NON_SALES');
      expect(prisma.branch.findMany).toHaveBeenLastCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({ type: 'NON_SALES' }),
        }),
      );

      await service.findAll(1, 20, undefined, undefined, undefined, 'all');
      const allWhere = prisma.branch.findMany.mock.calls[prisma.branch.findMany.mock.calls.length - 1][0].where;
      expect(allWhere).not.toHaveProperty('type');

      await service.findAll(1, 20, undefined, undefined, undefined, '');
      const emptyWhere = prisma.branch.findMany.mock.calls[prisma.branch.findMany.mock.calls.length - 1][0].where;
      expect(emptyWhere).not.toHaveProperty('type');
    });

    it('inactive filter still excludes soft-deleted rows', async () => {
      prisma.branch.findMany.mockResolvedValue([]);
      prisma.branch.count.mockResolvedValue(0);

      await service.findAll(1, 20, undefined, undefined, 'inactive');

      expect(prisma.branch.findMany).toHaveBeenLastCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({ deletedAt: null, isActive: false }),
        }),
      );
    });

    it('counts productStocks via warehouse.outletId instead of branch._count.productStocks', async () => {
      prisma.branch.findMany.mockResolvedValue([
        {
          id: 'b1',
          code: 'BR-1',
          name: 'Outlet 1',
          isActive: true,
          type: 'SALES',
          createdAt: new Date(),
          updatedAt: new Date(),
          _count: { userBranches: 1, salesTransactions: 2, serviceOrders: 3, productStocks: 99 },
        },
        {
          id: 'b2',
          code: 'BR-2',
          name: 'Outlet 2',
          isActive: true,
          type: 'SALES',
          createdAt: new Date(),
          updatedAt: new Date(),
          _count: { userBranches: 4, salesTransactions: 5, serviceOrders: 6, productStocks: 88 },
        },
      ]);
      prisma.branch.count.mockResolvedValue(2);
      prisma.warehouse.findMany.mockResolvedValue([
        { id: 'w1', outletId: 'b1' },
        { id: 'w2', outletId: 'b1' },
        { id: 'w3', outletId: 'b2' },
      ]);
      prisma.productStock.groupBy.mockResolvedValue([
        { warehouseId: 'w1', _count: { _all: 2 } },
        { warehouseId: 'w2', _count: { _all: 3 } },
        { warehouseId: 'w3', _count: { _all: 1 } },
      ]);

      const res: any = await service.findAll(1, 20);

      const findManyArgs = prisma.branch.findMany.mock.calls[0][0];
      expect(findManyArgs.include._count.select).not.toHaveProperty('productStocks');
      expect(prisma.warehouse.findMany).toHaveBeenCalledWith({
        where: { outletId: { in: ['b1', 'b2'] } },
        select: { id: true, outletId: true },
      });
      expect(prisma.productStock.groupBy).toHaveBeenCalledWith({
        by: ['warehouseId'],
        where: { warehouseId: { in: ['w1', 'w2', 'w3'] } },
        _count: { _all: true },
      });
      expect(res.data.map((b: any) => [b.id, b.productStockCount])).toEqual([
        ['b1', 5],
        ['b2', 1],
      ]);
    });
  });

  describe('findById', () => {
    const branchRow = (counts: any = {}) => ({
      id: 'b1',
      code: 'BR-1',
      name: 'Outlet 1',
      isActive: true,
      type: 'SALES',
      createdAt: new Date(),
      updatedAt: new Date(),
      _count: {
        userBranches: 1,
        salesTransactions: 2,
        serviceOrders: 3,
        employees: 4,
        productStocks: 99,
        stockMovements: 99,
        stockTransfersFrom: 99,
        stockTransfersTo: 99,
        stockOpnames: 99,
        ...counts,
      },
    });

    it('counts stock and inventory relations via outlet warehouses instead of branch._count', async () => {
      prisma.branch.findFirst.mockResolvedValue(branchRow());
      prisma.warehouse.findMany.mockResolvedValue([{ id: 'w1' }, { id: 'w2' }]);
      prisma.productStock.count.mockResolvedValue(4);
      prisma.stockMovement.count.mockResolvedValue(5);
      prisma.stockTransfer.count.mockImplementation(async ({ where }: any) =>
        where.fromWarehouseId ? 6 : 7,
      );
      prisma.stockOpname.count.mockResolvedValue(8);

      const res: any = await service.findById('b1');

      const findFirstArgs = prisma.branch.findFirst.mock.calls[0][0];
      expect(findFirstArgs.where).toEqual({ id: 'b1', deletedAt: null });
      expect(findFirstArgs.include._count.select).not.toHaveProperty('productStocks');
      expect(findFirstArgs.include._count.select).not.toHaveProperty('stockMovements');
      expect(findFirstArgs.include._count.select).not.toHaveProperty('stockTransfersFrom');
      expect(findFirstArgs.include._count.select).not.toHaveProperty('stockTransfersTo');
      expect(findFirstArgs.include._count.select).not.toHaveProperty('stockOpnames');
      expect(prisma.warehouse.findMany).toHaveBeenCalledWith({
        where: { outletId: 'b1' },
        select: { id: true },
      });
      expect(prisma.productStock.count).toHaveBeenCalledWith({
        where: { warehouseId: { in: ['w1', 'w2'] } },
      });
      expect(prisma.stockMovement.count).toHaveBeenCalledWith({
        where: { warehouseId: { in: ['w1', 'w2'] } },
      });
      expect(prisma.stockTransfer.count).toHaveBeenCalledWith({
        where: { fromWarehouseId: { in: ['w1', 'w2'] } },
      });
      expect(prisma.stockTransfer.count).toHaveBeenCalledWith({
        where: { toWarehouseId: { in: ['w1', 'w2'] } },
      });
      expect(prisma.stockOpname.count).toHaveBeenCalledWith({
        where: { warehouseId: { in: ['w1', 'w2'] } },
      });
      expect(res).toEqual(
        expect.objectContaining({
          userCount: 1,
          productStockCount: 4,
          salesTransactionCount: 2,
          serviceOrderCount: 3,
          stockMovementCount: 5,
          stockTransferFromCount: 6,
          stockTransferToCount: 7,
          stockOpnameCount: 8,
          employeeCount: 4,
        }),
      );
    });

    it('returns zero inventory counts when the outlet has no warehouses', async () => {
      prisma.branch.findFirst.mockResolvedValue(branchRow());
      prisma.warehouse.findMany.mockResolvedValue([]);

      const res: any = await service.findById('b1');

      expect(res).toEqual(
        expect.objectContaining({
          productStockCount: 0,
          stockMovementCount: 0,
          stockTransferFromCount: 0,
          stockTransferToCount: 0,
          stockOpnameCount: 0,
        }),
      );
      expect(prisma.productStock.count).not.toHaveBeenCalled();
      expect(prisma.stockMovement.count).not.toHaveBeenCalled();
      expect(prisma.stockTransfer.count).not.toHaveBeenCalled();
      expect(prisma.stockOpname.count).not.toHaveBeenCalled();
    });

    it('throws 404 for soft-deleted branches', async () => {
      prisma.branch.findFirst.mockResolvedValue(null);

      await expect(service.findById('deleted')).rejects.toBeInstanceOf(NotFoundException);
      expect(prisma.branch.findFirst).toHaveBeenCalledWith(
        expect.objectContaining({ where: { id: 'deleted', deletedAt: null } }),
      );
    });
  });

  describe('delete', () => {
    it('blocks delete when outlet warehouse stock exists despite branch._count.productStocks', async () => {
      prisma.branch.findFirst.mockResolvedValue({
        id: 'b1',
        _count: { userBranches: 0, salesTransactions: 0, serviceOrders: 0, productStocks: 0 },
      });
      prisma.productStock.count.mockResolvedValue(1);

      await expect(service.delete('b1')).rejects.toThrow(/Cannot delete branch/);

      const findFirstArgs = prisma.branch.findFirst.mock.calls[0][0];
      expect(findFirstArgs.where).toEqual({ id: 'b1', deletedAt: null });
      expect(findFirstArgs.include._count.select).not.toHaveProperty('productStocks');
      expect(prisma.productStock.count).toHaveBeenCalledWith({
        where: { warehouse: { outletId: 'b1' } },
      });
      expect(prisma.branch.update).not.toHaveBeenCalled();
    });

    it('soft deletes when no related data and no outlet warehouse stock', async () => {
      prisma.branch.findFirst.mockResolvedValue({
        id: 'b1',
        _count: { userBranches: 0, salesTransactions: 0, serviceOrders: 0, productStocks: 99 },
      });
      prisma.productStock.count.mockResolvedValue(0);
      prisma.branch.update.mockResolvedValue({ id: 'b1', isActive: false });

      await service.delete('b1');

      expect(prisma.productStock.count).toHaveBeenCalledWith({
        where: { warehouse: { outletId: 'b1' } },
      });
      expect(prisma.branch.update).toHaveBeenCalledWith({
        where: { id: 'b1' },
        data: { isActive: false, deletedAt: expect.any(Date) },
      });
    });

    it('throws 404 when deleting an already soft-deleted branch', async () => {
      prisma.branch.findFirst.mockResolvedValue(null);

      await expect(service.delete('deleted')).rejects.toBeInstanceOf(NotFoundException);
      expect(prisma.branch.update).not.toHaveBeenCalled();
    });
  });

  describe('ensureIntakeIdentity', () => {
    it('generates both token and slug when both are null', async () => {
      prisma.branch.findUnique
        .mockResolvedValueOnce({
          id: 'b1',
          code: 'BR-1',
          name: 'Jember Pusat',
          type: 'SALES',
          deletedAt: null,
          intakeToken: null,
          intakeSlug: null,
        })
        .mockResolvedValue(null); // generated token/slug free
      prisma.branch.update.mockResolvedValue({});

      const res = await service.ensureIntakeIdentity('b1');

      expect(res.created).toBe(true);
      expect(res.branchId).toBe('b1');
      expect(res.branchCode).toBe('BR-1');
      expect(res.branchName).toBe('Jember Pusat');
      expect(res.intakeToken).toMatch(/^[0-9a-f]{48}$/);
      expect(res.intakeSlug).toMatch(/^jember-pusat-[0-9a-z]{4}$/);
      expect(res.intakePath).toBe(`/r/${res.intakeSlug}`);
      expect(prisma.branch.update).toHaveBeenCalledTimes(1);
      expect(prisma.branch.update).toHaveBeenCalledWith({
        where: { id: 'b1' },
        data: { intakeToken: res.intakeToken, intakeSlug: res.intakeSlug },
      });
    });

    it('fills only the missing field without rotating the existing one', async () => {
      prisma.branch.findUnique
        .mockResolvedValueOnce({
          id: 'b1',
          code: 'BR-1',
          name: 'Jember Pusat',
          type: 'SALES',
          deletedAt: null,
          intakeToken: 'tok-existing',
          intakeSlug: null,
        })
        .mockResolvedValue(null);
      prisma.branch.update.mockResolvedValue({});

      const res = await service.ensureIntakeIdentity('b1');

      expect(res.created).toBe(true);
      expect(res.intakeToken).toBe('tok-existing');
      expect(res.intakeSlug).toMatch(/^jember-pusat-[0-9a-z]{4}$/);
      expect(res.intakePath).toBe(`/r/${res.intakeSlug}`);
      expect(prisma.branch.update).toHaveBeenCalledTimes(1);
      expect(prisma.branch.update).toHaveBeenCalledWith({
        where: { id: 'b1' },
        data: { intakeSlug: res.intakeSlug },
      });
    });

    it('is idempotent when both token and slug already exist', async () => {
      prisma.branch.findUnique.mockResolvedValue({
        id: 'b1',
        code: 'BR-1',
        name: 'Jember Pusat',
        type: 'SALES',
        deletedAt: null,
        intakeToken: 'tok-existing',
        intakeSlug: 'jember-pusat-ab12',
      });

      const res = await service.ensureIntakeIdentity('b1');

      expect(res).toEqual({
        branchId: 'b1',
        branchCode: 'BR-1',
        branchName: 'Jember Pusat',
        intakeToken: 'tok-existing',
        intakeSlug: 'jember-pusat-ab12',
        intakePath: '/r/jember-pusat-ab12',
        created: false,
      });
      expect(prisma.branch.update).not.toHaveBeenCalled();
    });

    it('rejects NON_SALES branches', async () => {
      prisma.branch.findUnique.mockResolvedValue({
        id: 'b1',
        code: 'BR-1',
        name: 'Gudang Pusat',
        type: 'NON_SALES',
        deletedAt: null,
        intakeToken: null,
        intakeSlug: null,
      });

      await expect(service.ensureIntakeIdentity('b1')).rejects.toThrow(
        'Tautan request hanya dapat dibuat untuk cabang penjualan (sales).',
      );
      expect(prisma.branch.update).not.toHaveBeenCalled();
    });

    it('rejects missing or soft-deleted branches', async () => {
      prisma.branch.findUnique.mockResolvedValueOnce(null);
      await expect(service.ensureIntakeIdentity('missing')).rejects.toThrow(
        'Branch not found',
      );

      prisma.branch.findUnique.mockResolvedValueOnce({
        id: 'b1',
        code: 'BR-1',
        name: 'Jember Pusat',
        type: 'SALES',
        deletedAt: new Date('2026-01-01'),
        intakeToken: null,
        intakeSlug: null,
      });
      await expect(service.ensureIntakeIdentity('b1')).rejects.toThrow(
        'Branch not found',
      );
      expect(prisma.branch.update).not.toHaveBeenCalled();
    });
  });

  describe('update', () => {
    it('blocks SALES -> NON_SALES when sales transactions or service orders exist', async () => {
      prisma.branch.findFirst.mockResolvedValue({
        id: 'b1',
        code: 'BR-1',
        name: 'Jember',
        type: 'SALES',
        intakeToken: 'tok',
        intakeSlug: 'jember-ab12',
        isActive: true,
      });
      prisma.salesTransaction.count.mockResolvedValue(1);
      prisma.serviceOrder.count.mockResolvedValue(0);

      await expect(service.update('b1', { type: 'NON_SALES' } as any)).rejects.toThrow(
        'Cabang yang sudah memiliki transaksi penjualan/servis tidak dapat diubah ke Non-Sales',
      );
      expect(prisma.branch.update).not.toHaveBeenCalled();
    });

    it('blocks SALES -> NON_SALES when the branch still owns warehouses', async () => {
      prisma.branch.findFirst.mockResolvedValue({
        id: 'b1',
        code: 'BR-1',
        name: 'Jember',
        type: 'SALES',
        intakeToken: 'tok',
        intakeSlug: 'jember-ab12',
        isActive: true,
      });
      prisma.salesTransaction.count.mockResolvedValue(0);
      prisma.serviceOrder.count.mockResolvedValue(0);
      prisma.warehouse.count.mockResolvedValue(1);

      await expect(service.update('b1', { type: 'NON_SALES' } as any)).rejects.toThrow(
        'Cabang yang masih memiliki gudang tidak dapat diubah ke Non-Sales',
      );
      expect(prisma.warehouse.count).toHaveBeenCalledWith({ where: { outletId: 'b1' } });
      expect(prisma.branch.update).not.toHaveBeenCalled();
    });

    it('allows SALES -> NON_SALES when there are no transactions or warehouses', async () => {
      prisma.branch.findFirst.mockResolvedValue({
        id: 'b1',
        code: 'BR-1',
        name: 'Jember',
        type: 'SALES',
        intakeToken: 'tok',
        intakeSlug: 'jember-ab12',
        isActive: true,
      });
      prisma.salesTransaction.count.mockResolvedValue(0);
      prisma.serviceOrder.count.mockResolvedValue(0);
      prisma.warehouse.count.mockResolvedValue(0);
      prisma.branch.update.mockResolvedValue({
        id: 'b1',
        code: 'BR-1',
        name: 'Jember',
        type: 'NON_SALES',
        isActive: true,
      });

      const result = await service.update('b1', { type: 'NON_SALES' } as any);

      expect(prisma.branch.update).toHaveBeenCalledWith(
        expect.objectContaining({ data: expect.objectContaining({ type: 'NON_SALES' }) }),
      );
      expect(result.type).toBe('NON_SALES');
    });

    it('returns intake fields when switching NON_SALES -> SALES', async () => {
      prisma.branch.findFirst
        .mockResolvedValueOnce({
          id: 'b1',
          code: 'BR-1',
          name: 'Jember Pusat',
          type: 'NON_SALES',
          intakeToken: null,
          intakeSlug: null,
          isActive: true,
        })
        .mockResolvedValue(null); // generated token/slug free
      prisma.branch.update.mockImplementation(async ({ data }: any) => ({
        id: 'b1',
        code: 'BR-1',
        name: 'Jember Pusat',
        isActive: true,
        ...data,
      }));

      const res: any = await service.update('b1', { type: 'SALES' } as any);

      expect(res.type).toBe('SALES');
      expect(res.intakeToken).toMatch(/^[0-9a-f]{48}$/);
      expect(res.intakeSlug).toMatch(/^jember-pusat-[0-9a-z]{4}$/);
      expect(res.intakePath).toBe(`/r/${res.intakeSlug}`);
    });

    it('throws 404 when updating an already soft-deleted branch', async () => {
      prisma.branch.findFirst.mockResolvedValue(null);

      await expect(
        service.update('deleted', { name: 'Renamed' } as any),
      ).rejects.toBeInstanceOf(NotFoundException);
      expect(prisma.branch.update).not.toHaveBeenCalled();
    });
  });

  describe('linkInternalEntities — idempotent autoCreate', () => {
    let tx: any;
    let prismaWithTx: any;
    let branchService: BranchesService;

    beforeEach(async () => {
      tx = {
        customer: {
          findFirst: jest.fn(),
          findUnique: jest.fn(),
          create: jest.fn(),
          update: jest.fn(),
          updateMany: jest.fn(),
        },
        supplier: {
          findFirst: jest.fn(),
          findUnique: jest.fn(),
          create: jest.fn(),
          update: jest.fn(),
          updateMany: jest.fn(),
        },
      };
      prismaWithTx = {
        branch: { findUnique: jest.fn() },
        $transaction: jest.fn(async (cb: any) => cb(tx)),
      };
      const module: TestingModule = await Test.createTestingModule({
        providers: [BranchesService, { provide: PrismaService, useValue: prismaWithTx }],
      }).compile();
      branchService = module.get<BranchesService>(BranchesService);
    });

    it('autoCreateCustomer re-links & re-activates an existing unlinked customer', async () => {
      prismaWithTx.branch.findUnique.mockResolvedValue({
        id: 'br-004',
        code: 'BR-004',
        name: 'Outlet 4',
        phone: '08123',
        deletedAt: null,
      });
      const existing = {
        id: 'cust-1',
        customerCode: 'OUT-BR-004',
        name: 'Outlet 4',
        linkedBranchId: null,
        isActive: false,
        deletedAt: new Date('2026-01-01'),
      };
      tx.customer.findFirst.mockImplementation(async ({ where }: any) => {
        if (where?.customerCode === 'OUT-BR-004') return existing;
        if (where?.linkedBranchId === 'br-004') return null;
        return null;
      });
      tx.customer.findUnique.mockImplementation(async ({ where }: any) => {
        if (where?.customerCode === 'OUT-BR-004') return existing;
        if (where?.id === 'cust-1') return existing;
        return null;
      });
      tx.customer.update.mockResolvedValue({
        id: 'cust-1',
        customerCode: 'OUT-BR-004',
        name: 'Outlet 4',
      });

      await branchService.linkInternalEntities('br-004', { autoCreateCustomer: true } as any);

      expect(tx.customer.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            linkedBranchId: 'br-004',
            isActive: true,
            deletedAt: null,
          }),
        }),
      );
      expect(tx.customer.create).not.toHaveBeenCalled();
      expect(tx.customer.findFirst).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({ customerCode: 'OUT-BR-004', deletedAt: null }),
        }),
      );
    });

    it('autoCreateSupplier re-links & re-activates an existing unlinked supplier', async () => {
      prismaWithTx.branch.findUnique.mockResolvedValue({
        id: 'br-001',
        code: 'BR-001',
        name: 'Outlet 1',
        phone: '08123',
        deletedAt: null,
      });
      const existing = {
        id: 'sup-1',
        supplierCode: 'SUP-OUT-BR-001',
        name: 'Outlet 1',
        linkedBranchId: null,
        isActive: false,
        deletedAt: new Date('2026-01-01'),
      };
      tx.supplier.findFirst.mockImplementation(async ({ where }: any) => {
        if (where?.supplierCode === 'SUP-OUT-BR-001') return existing;
        if (where?.linkedBranchId === 'br-001') return null;
        return null;
      });
      tx.supplier.findUnique.mockImplementation(async ({ where }: any) => {
        if (where?.supplierCode === 'SUP-OUT-BR-001') return existing;
        if (where?.id === 'sup-1') return existing;
        return null;
      });
      tx.supplier.update.mockResolvedValue({
        id: 'sup-1',
        supplierCode: 'SUP-OUT-BR-001',
        name: 'Outlet 1',
      });

      await branchService.linkInternalEntities('br-001', { autoCreateSupplier: true } as any);

      expect(tx.supplier.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            linkedBranchId: 'br-001',
            isActive: true,
            deletedAt: null,
          }),
        }),
      );
      expect(tx.supplier.create).not.toHaveBeenCalled();
      expect(tx.supplier.findFirst).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({ supplierCode: 'SUP-OUT-BR-001', deletedAt: null }),
        }),
      );
    });

    it('autoCreateCustomer falls back to a suffixed code when OUT-BR-004 belongs to another branch', async () => {
      prismaWithTx.branch.findUnique.mockResolvedValue({
        id: 'abcdef123456',
        code: 'BR-004',
        name: 'Outlet 4',
        phone: '08123',
        deletedAt: null,
      });
      const ownedByAnotherBranch = {
        id: 'cust-other',
        customerCode: 'OUT-BR-004',
        name: 'Other Outlet',
        linkedBranchId: 'other-branch',
        isActive: true,
        deletedAt: null,
      };
      tx.customer.findFirst.mockImplementation(async ({ where }: any) => {
        if (where?.customerCode === 'OUT-BR-004') return ownedByAnotherBranch;
        if (where?.linkedBranchId === 'abcdef123456') return null;
        return null;
      });
      tx.customer.findUnique.mockImplementation(async ({ where }: any) => {
        if (where?.customerCode === 'OUT-BR-004') return ownedByAnotherBranch;
        if (where?.id === 'cust-other') return ownedByAnotherBranch;
        return null;
      });
      tx.customer.create.mockImplementation(async ({ data }: any) => ({
        id: 'cust-new',
        ...data,
      }));

      await branchService.linkInternalEntities('abcdef123456', { autoCreateCustomer: true } as any);

      expect(tx.customer.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            customerCode: 'OUT-BR-004-ABCDEF',
            linkedBranchId: 'abcdef123456',
            isActive: true,
          }),
        }),
      );
      expect(tx.customer.update).not.toHaveBeenCalled();
    });
  });

  describe('print branding', () => {
    let brandingService: BranchesService;
    let brandingPrisma: any;
    let storage: { save: jest.Mock; remove: jest.Mock };
    let fileTokens: { contentUrl: jest.Mock };

    const pngBuffer = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

    beforeEach(async () => {
      brandingPrisma = {
        branch: {
          findUnique: jest.fn(),
          findFirst: jest.fn(),
          update: jest.fn(),
        },
        warehouse: { findMany: jest.fn().mockResolvedValue([]) },
        user: { findUnique: jest.fn() },
        salesTransaction: { count: jest.fn() },
        serviceOrder: { count: jest.fn() },
      };
      storage = {
        save: jest.fn().mockReturnValue('/uploads/branch-logos/new-logo.png'),
        remove: jest.fn(),
      };
      fileTokens = {
        contentUrl: jest.fn(
          (kind: string, id: string) =>
            `/api/v1/files/${kind}/${id}?token=signed`,
        ),
      };
      const module: TestingModule = await Test.createTestingModule({
        providers: [
          BranchesService,
          { provide: PrismaService, useValue: brandingPrisma },
          { provide: StorageService, useValue: storage },
          { provide: FileTokenService, useValue: fileTokens },
        ],
      }).compile();
      brandingService = module.get<BranchesService>(BranchesService);
    });

    it('findById attaches signed printLogoContentUrl and header text', async () => {
      brandingPrisma.branch.findFirst.mockResolvedValue({
        id: 'b1',
        code: 'BR-1',
        name: 'Outlet 1',
        isActive: true,
        type: 'SALES',
        printLogoPath: '/uploads/branch-logos/b1.png',
        printHeaderTitle: 'IGD Ponsel Jember',
        printHeaderSubtitle: 'by: IGD Service Center',
        createdAt: new Date(),
        updatedAt: new Date(),
        _count: {
          userBranches: 0,
          salesTransactions: 0,
          serviceOrders: 0,
          employees: 0,
        },
      });

      const res: any = await brandingService.findById('b1');

      expect(res.printLogoContentUrl).toBe(
        '/api/v1/files/branch-logo/b1?token=signed',
      );
      expect(res.printHeaderTitle).toBe('IGD Ponsel Jember');
      expect(res.printHeaderSubtitle).toBe('by: IGD Service Center');
      expect(fileTokens.contentUrl).toHaveBeenCalledWith('branch-logo', 'b1');
    });

    it('update persists header text and never accepts raw printLogoPath', async () => {
      brandingPrisma.branch.findFirst.mockResolvedValue({
        id: 'b1',
        code: 'BR-1',
        name: 'Outlet 1',
        type: 'SALES',
        isActive: true,
      });
      brandingPrisma.branch.update.mockImplementation(async ({ data }: any) => ({
        id: 'b1',
        code: 'BR-1',
        name: 'Outlet 1',
        type: 'SALES',
        isActive: true,
        createdAt: new Date(),
        updatedAt: new Date(),
        ...data,
      }));

      const res: any = await brandingService.update('b1', {
        printHeaderTitle: 'Kop Baru',
        printHeaderSubtitle: 'Sub Baru',
        printLogoPath: '/uploads/branch-logos/hacked.png',
      } as any);

      const updateArgs = brandingPrisma.branch.update.mock.calls[0][0];
      expect(updateArgs.data.printHeaderTitle).toBe('Kop Baru');
      expect(updateArgs.data.printHeaderSubtitle).toBe('Sub Baru');
      expect(updateArgs.data).not.toHaveProperty('printLogoPath');
      expect(res.printHeaderTitle).toBe('Kop Baru');
      expect(res.printHeaderSubtitle).toBe('Sub Baru');
      expect(res.printLogoContentUrl).toBeNull();
    });

    it('uploadPrintLogo stores valid PNG, updates branch and removes old file', async () => {
      brandingPrisma.branch.findUnique.mockResolvedValue({
        id: 'b1',
        printLogoPath: '/uploads/branch-logos/old.png',
        printHeaderTitle: 'Kop',
        printHeaderSubtitle: 'Sub',
      });
      brandingPrisma.branch.update.mockResolvedValue({
        id: 'b1',
        printLogoPath: '/uploads/branch-logos/new-logo.png',
        printHeaderTitle: 'Kop',
        printHeaderSubtitle: 'Sub',
      });

      const res: any = await brandingService.uploadPrintLogo('b1', {
        originalname: 'logo.png',
        mimetype: 'image/png',
        size: pngBuffer.length,
        buffer: pngBuffer,
      });

      expect(storage.save).toHaveBeenCalledWith(
        'branch-logos',
        expect.stringMatching(/^b1-\d+-\d+\.png$/),
        pngBuffer,
      );
      expect(brandingPrisma.branch.update).toHaveBeenCalledWith({
        where: { id: 'b1' },
        data: { printLogoPath: '/uploads/branch-logos/new-logo.png' },
      });
      expect(storage.remove).toHaveBeenCalledWith(
        '/uploads/branch-logos/old.png',
      );
      expect(res.printLogoContentUrl).toBe(
        '/api/v1/files/branch-logo/b1?token=signed',
      );
    });

    it('uploadPrintLogo rejects unsupported mime and fake PNG bytes', async () => {
      brandingPrisma.branch.findUnique.mockResolvedValue({ id: 'b1' });

      await expect(
        brandingService.uploadPrintLogo('b1', {
          originalname: 'logo.gif',
          mimetype: 'image/gif',
          size: 10,
          buffer: Buffer.from('GIF89a'),
        }),
      ).rejects.toBeInstanceOf(BadRequestException);

      await expect(
        brandingService.uploadPrintLogo('b1', {
          originalname: 'fake.png',
          mimetype: 'image/png',
          size: 6,
          buffer: Buffer.from('notpng'),
        }),
      ).rejects.toBeInstanceOf(BadRequestException);

      expect(storage.save).not.toHaveBeenCalled();
      expect(brandingPrisma.branch.update).not.toHaveBeenCalled();
    });

    it('deletePrintLogo clears the path and removes the old file best-effort', async () => {
      brandingPrisma.branch.findUnique.mockResolvedValue({
        id: 'b1',
        printLogoPath: '/uploads/branch-logos/old.png',
        printHeaderTitle: 'Kop',
        printHeaderSubtitle: 'Sub',
      });
      brandingPrisma.branch.update.mockResolvedValue({
        id: 'b1',
        printLogoPath: null,
        printHeaderTitle: 'Kop',
        printHeaderSubtitle: 'Sub',
      });

      const res: any = await brandingService.deletePrintLogo('b1');

      expect(brandingPrisma.branch.update).toHaveBeenCalledWith({
        where: { id: 'b1' },
        data: { printLogoPath: null },
      });
      expect(storage.remove).toHaveBeenCalledWith(
        '/uploads/branch-logos/old.png',
      );
      expect(res.printLogoContentUrl).toBeNull();
    });
  });

  describe('backfillIntakeIdentities', () => {
    it('fills only null fields and never rotates existing values', async () => {
      prisma.branch.findMany.mockResolvedValue([
        { id: 'b1', name: 'Jember Pusat', intakeToken: null, intakeSlug: null },
        { id: 'b2', name: 'Kalisat', intakeToken: 'tok-existing', intakeSlug: 'kalisat-ab12' },
      ]);
      prisma.branch.findFirst.mockResolvedValue(null); // generated values free
      prisma.branch.update.mockImplementation(async () => ({}));
      const res = await service.backfillIntakeIdentities();
      expect(res).toEqual({ processed: 2, backfilled: 1 });
      expect(prisma.branch.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({ type: 'SALES' }),
        }),
      );
      expect(prisma.branch.update).toHaveBeenCalledTimes(1);
      expect(prisma.branch.update).toHaveBeenCalledWith(
        expect.objectContaining({ where: { id: 'b1' } }),
      );
    });

    it('scopes backfill query to SALES branches so NON_SALES are skipped', async () => {
      prisma.branch.findMany.mockResolvedValue([]);
      await service.backfillIntakeIdentities();
      expect(prisma.branch.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            type: 'SALES',
            deletedAt: null,
            OR: [{ intakeToken: null }, { intakeSlug: null }],
          },
        }),
      );
    });
  });
});
