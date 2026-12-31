import { Test, TestingModule } from '@nestjs/testing';
import {
  NotFoundException,
  ConflictException,
  BadRequestException,
} from '@nestjs/common';
import { SuppliersService } from './suppliers.service';

jest.mock('exceljs', () => ({}), { virtual: true });

/**
 * IGDERP-381 — SuppliersService owns the suppliers table.
 * - findAll reads suppliers only (never customers), paginates, and enriches
 *   each row with live debt aggregates (hutang/piutang/stok-terhutang).
 * - create writes zero rows to customers and owns its code sequence.
 * - softDelete is blocked while buy-side history references the supplier.
 */
describe('SuppliersService (IGDERP-381)', () => {
  let service: SuppliersService;
  let prisma: {
    supplier: {
      findUnique: jest.Mock;
      findFirst: jest.Mock;
      findMany: jest.Mock;
      count: jest.Mock;
      create: jest.Mock;
      update: jest.Mock;
    };
    purchaseOrder: { groupBy: jest.Mock; count: jest.Mock };
    purchaseReturn: { groupBy: jest.Mock; count: jest.Mock };
    purchaseOrderItem: { findMany: jest.Mock };
    product: { count: jest.Mock };
  };

  const supplierRow = (over: Record<string, unknown> = {}) => ({
    id: 'sup-1',
    supplierCode: 'ABC1234567',
    legacyCustomerId: null,
    name: 'PT Sumber Jaya',
    contactPerson: null,
    phone: '0812000111222',
    alternatePhone: null,
    email: null,
    address: null,
    subdistrict: null,
    city: null,
    province: null,
    postalCode: null,
    country: 'Indonesia',
    idType: null,
    idNumber: null,
    taxId: null,
    taxName: null,
    taxIdType: null,
    taxAddress: null,
    idTKU: null,
    taxTransactionDetail: null,
    notes: null,
    isActive: true,
    createdAt: new Date(),
    updatedAt: new Date(),
    deletedAt: null,
    ...over,
  });

  beforeEach(async () => {
    prisma = {
      supplier: {
        findUnique: jest.fn(),
        findFirst: jest.fn(),
        findMany: jest.fn(),
        count: jest.fn(),
        create: jest.fn(),
        update: jest.fn(),
      },
      purchaseOrder: { groupBy: jest.fn().mockResolvedValue([]), count: jest.fn().mockResolvedValue(0) },
      purchaseReturn: { groupBy: jest.fn().mockResolvedValue([]), count: jest.fn().mockResolvedValue(0) },
      purchaseOrderItem: { findMany: jest.fn().mockResolvedValue([]) },
      product: { count: jest.fn().mockResolvedValue(0) },
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        {
          provide: SuppliersService,
          useFactory: () => new SuppliersService(prisma as any),
        },
      ],
    }).compile();

    service = module.get<SuppliersService>(SuppliersService);
  });

  describe('findAll', () => {
    it('queries suppliers with active scope and pagination meta', async () => {
      prisma.supplier.findMany.mockResolvedValue([supplierRow()]);
      prisma.supplier.count.mockResolvedValue(1);

      const result = await service.findAll({} as any);

      expect(prisma.supplier.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({ deletedAt: null }),
          skip: 0,
          take: 20,
        }),
      );
      expect(result.meta).toEqual({ total: 1, page: 1, limit: 20, totalPages: 1 });
      expect(result.data).toHaveLength(1);
    });

    it('never reads the customers table', async () => {
      prisma.supplier.findMany.mockResolvedValue([]);
      prisma.supplier.count.mockResolvedValue(0);

      await service.findAll({} as any);

      expect((prisma as any).customer).toBeUndefined();
      expect(prisma.supplier.findMany).toHaveBeenCalled();
    });

    it('attaches hutang/piutang/stok aggregates per supplier', async () => {
      prisma.supplier.findMany.mockResolvedValue([supplierRow({ id: 's1' }), supplierRow({ id: 's2' })]);
      prisma.supplier.count.mockResolvedValue(2);
      prisma.purchaseOrder.groupBy.mockResolvedValue([
        { supplierId: 's1', _sum: { totalAmount: 1500000 } },
      ]);
      prisma.purchaseReturn.groupBy.mockResolvedValue([
        { supplierId: 's2', _sum: { totalValue: 250000 } },
      ]);
      prisma.purchaseOrderItem.findMany.mockResolvedValue([
        { quantityOrdered: 10, quantityReceived: 4, purchaseOrder: { supplierId: 's1' } },
        { quantityOrdered: 5, quantityReceived: 5, purchaseOrder: { supplierId: 's1' } },
      ]);

      const result = await service.findAll({} as any);

      expect(result.data).toEqual([
        expect.objectContaining({ id: 's1', totalHutang: 1500000, totalPiutang: 0, stokTerhutang: 6 }),
        expect.objectContaining({ id: 's2', totalHutang: 0, totalPiutang: 250000, stokTerhutang: 0 }),
      ]);
    });

    it('skips aggregation queries on an empty page', async () => {
      prisma.supplier.findMany.mockResolvedValue([]);
      prisma.supplier.count.mockResolvedValue(0);

      const result = await service.findAll({} as any);

      expect(result.data).toEqual([]);
      expect(prisma.purchaseOrder.groupBy).not.toHaveBeenCalled();
      expect(prisma.purchaseReturn.groupBy).not.toHaveBeenCalled();
      expect(prisma.purchaseOrderItem.findMany).not.toHaveBeenCalled();
    });

    it('ignores over-received items when summing stok terhutang', async () => {
      prisma.supplier.findMany.mockResolvedValue([supplierRow({ id: 's1' })]);
      prisma.supplier.count.mockResolvedValue(1);
      prisma.purchaseOrderItem.findMany.mockResolvedValue([
        { quantityOrdered: 3, quantityReceived: 5, purchaseOrder: { supplierId: 's1' } },
      ]);

      const result = await service.findAll({} as any);

      expect((result.data[0] as any).stokTerhutang).toBe(0);
    });

    it("filter[status]=inactive enforces deletedAt null and isActive false", async () => {
      prisma.supplier.findMany.mockResolvedValue([]);
      prisma.supplier.count.mockResolvedValue(0);

      await service.findAll({ 'filter[status]': 'inactive' } as any);

      expect(prisma.supplier.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({ deletedAt: null, isActive: false }),
        }),
      );
    });

    it("filter[status]=all enforces deletedAt null without isActive", async () => {
      prisma.supplier.findMany.mockResolvedValue([]);
      prisma.supplier.count.mockResolvedValue(0);

      await service.findAll({ 'filter[status]': 'all' } as any);

      const where = prisma.supplier.findMany.mock.calls[0][0].where;
      expect(where.deletedAt).toBeNull();
      expect(where.isActive).toBeUndefined();
    });
  });

  describe('findById', () => {
    it('throws for missing or soft-deleted suppliers', async () => {
      prisma.supplier.findUnique.mockResolvedValue(null);
      await expect(service.findById('nope')).rejects.toThrow(NotFoundException);

      prisma.supplier.findUnique.mockResolvedValue(supplierRow({ deletedAt: new Date() }));
      await expect(service.findById('sup-1')).rejects.toThrow(NotFoundException);
    });
  });

  describe('create', () => {
    const dto = { name: 'PT Baru', phone: '0812000111333' } as any;

    beforeEach(() => {
      prisma.supplier.findFirst.mockResolvedValue(null);
      prisma.supplier.create.mockImplementation((args: any) =>
        Promise.resolve(supplierRow({ ...args.data, id: 'sup-new' })),
      );
    });

    it('auto-generates a 10-char code when none is provided', async () => {
      prisma.supplier.findFirst.mockResolvedValue(null);

      await service.create(dto, 'user-1');

      const code = prisma.supplier.create.mock.calls[0][0].data.supplierCode;
      expect(code).toMatch(/^[A-Z0-9]{10}$/);
    });

    it('rejects duplicate supplier codes', async () => {
      prisma.supplier.findFirst.mockResolvedValue(supplierRow());

      await expect(
        service.create({ ...dto, supplierCode: 'ABC1234567' } as any, 'user-1'),
      ).rejects.toThrow(ConflictException);
      // uniqueness probe only — no write attempted
      expect(prisma.supplier.findFirst).toHaveBeenCalledWith({
        where: { supplierCode: 'ABC1234567', deletedAt: null },
      });
      expect(prisma.supplier.create).not.toHaveBeenCalled();
    });

    it('rejects duplicate email and phone', async () => {
      prisma.supplier.findFirst
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce(supplierRow());

      await expect(
        service.create({ ...dto, email: 'a@b.co' } as any, 'user-1'),
      ).rejects.toThrow(ConflictException);

      prisma.supplier.findFirst.mockReset();
      prisma.supplier.findFirst
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce(supplierRow());
      await expect(service.create(dto, 'user-1')).rejects.toThrow(ConflictException);
    });

    it('writes to the suppliers delegate only', async () => {
      prisma.supplier.findFirst.mockResolvedValue(null);

      await service.create(dto, 'user-1');

      expect(prisma.supplier.create).toHaveBeenCalledWith(
        expect.objectContaining({ data: expect.objectContaining({ name: 'PT Baru' }) }),
      );
      expect((prisma as any).customer).toBeUndefined();
    });
  });

  describe('update', () => {
    it('throws for missing suppliers', async () => {
      prisma.supplier.findUnique.mockResolvedValue(null);
      await expect(service.update('nope', { name: 'X' } as any, 'u')).rejects.toThrow(
        NotFoundException,
      );
    });

    it('rejects email/phone collisions with other suppliers', async () => {
      prisma.supplier.findUnique.mockResolvedValue(supplierRow());
      prisma.supplier.findFirst.mockResolvedValue(supplierRow({ id: 'other' }));

      await expect(
        service.update('sup-1', { email: 'taken@x.co' } as any, 'u'),
      ).rejects.toThrow(ConflictException);
    });

    it('updates fields without touching the code', async () => {
      prisma.supplier.findUnique.mockResolvedValue(supplierRow());
      prisma.supplier.findFirst.mockResolvedValue(null);
      prisma.supplier.update.mockImplementation((args: any) =>
        Promise.resolve(supplierRow({ ...args.data })),
      );

      const updated = await service.update('sup-1', { name: 'PT Ganti', phone: '0812000999888' } as any, 'u');

      expect(prisma.supplier.update).toHaveBeenCalledWith({
        where: { id: 'sup-1' },
        data: expect.objectContaining({ name: 'PT Ganti' }),
      });
      expect((updated as any).supplierCode).toBe('ABC1234567');
    });
  });

  describe('softDelete', () => {
    it('throws for missing suppliers', async () => {
      prisma.supplier.findUnique.mockResolvedValue(null);
      await expect(service.softDelete('nope', 'u')).rejects.toThrow(NotFoundException);
    });

    it('blocks deletion while products, POs or returns reference the supplier', async () => {
      prisma.supplier.findUnique.mockResolvedValue(supplierRow());
      prisma.product.count.mockResolvedValue(2);

      await expect(service.softDelete('sup-1', 'u')).rejects.toThrow(BadRequestException);
      expect(prisma.supplier.update).not.toHaveBeenCalled();

      prisma.product.count.mockResolvedValue(0);
      prisma.purchaseOrder.count.mockResolvedValue(1);
      await expect(service.softDelete('sup-1', 'u')).rejects.toThrow(BadRequestException);

      prisma.purchaseOrder.count.mockResolvedValue(0);
      prisma.purchaseReturn.count.mockResolvedValue(1);
      await expect(service.softDelete('sup-1', 'u')).rejects.toThrow(BadRequestException);
    });

    it('soft-deletes clean suppliers', async () => {
      prisma.supplier.findUnique.mockResolvedValue(supplierRow());

      await service.softDelete('sup-1', 'u');

      expect(prisma.supplier.update).toHaveBeenCalledWith({
        where: { id: 'sup-1' },
        data: { deletedAt: expect.any(Date), isActive: false },
      });
    });
  });

  describe('generateSupplierCode', () => {
    it('retries past collisions', async () => {
      prisma.supplier.findFirst
        .mockResolvedValueOnce(supplierRow())
        .mockResolvedValueOnce(null);

      const code = await service.generateSupplierCode();

      expect(code).toMatch(/^[A-Z0-9]{10}$/);
      expect(prisma.supplier.findFirst).toHaveBeenCalledTimes(2);
    });
  });
});
