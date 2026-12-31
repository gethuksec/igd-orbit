import { Test, TestingModule } from '@nestjs/testing';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../shared/services/prisma.service';
import { StockRequestsService } from './stock-requests.service';

describe('StockRequestsService', () => {
  let service: StockRequestsService;
  let prisma: any;

  const branch = { id: 'branch-1', code: 'JBR', name: 'Jember', isActive: true };
  const product = {
    id: 'prod-1',
    name: 'LCD + TS iPhone 11',
    categoryId: 'cat-1',
    isActive: true,
    deletedAt: null,
    category: { id: 'cat-1', name: 'LCD+TS' },
  };

  const existItem = (overrides: any = {}) => ({
    barcode: 'LCDIP11',
    listing: 'EXIST',
    productId: 'prod-1',
    quantity: 2,
    ...overrides,
  });
  const newItem = (overrides: any = {}) => ({
    barcode: '-',
    listing: 'NEW',
    productName: 'LCD + TS Oppo A58',
    categoryName: 'Perekat',
    quantity: 1,
    ...overrides,
  });
  const dto = (overrides: any = {}) => ({
    staffName: 'Aldi',
    requestType: 'LIMIT',
    customerType: 'USER',
    items: [existItem()],
    ...overrides,
  });

  beforeEach(async () => {
    prisma = {
      branch: { findUnique: jest.fn(), findFirst: jest.fn(), findMany: jest.fn(), update: jest.fn() },
      user: { findFirst: jest.fn(), findMany: jest.fn() },
      product: { findUnique: jest.fn(), findMany: jest.fn() },
      productStock: { aggregate: jest.fn() },
      category: { findUnique: jest.fn(), findFirst: jest.fn(), findMany: jest.fn() },
      district: { findFirst: jest.fn(), findMany: jest.fn() },
      customer: { findUnique: jest.fn(), findFirst: jest.fn(), findMany: jest.fn(), create: jest.fn() },
      customerTier: { findMany: jest.fn().mockResolvedValue([]) },
      stockRequest: {
        create: jest.fn(),
        findUnique: jest.fn(),
        findMany: jest.fn(),
        count: jest.fn(),
        update: jest.fn(),
      },
    };
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        StockRequestsService,
        { provide: PrismaService, useValue: prisma },
      ],
    }).compile();
    service = module.get<StockRequestsService>(StockRequestsService);
  });

  function mockBranchOk() {
    prisma.branch.findFirst.mockResolvedValue(branch);
  }

  describe('getIntakeContext', () => {
    it('uses showOnStockRequestPicker flag with outlet-scoped ASA/CS/CSO/SE fallback', async () => {
      mockBranchOk();
      prisma.user.findMany.mockResolvedValue([
        { id: 'u1', fullName: 'Rina CS', username: 'rina' },
        { id: 'u2', fullName: null, username: 'se-fallback' },
      ]);
      prisma.category.findMany.mockResolvedValue([]);

      const res = await service.getIntakeContext('tok');
      const where = prisma.user.findMany.mock.calls[0][0].where;

      expect(where.isActive).toBe(true);
      expect(where.deletedAt).toBeNull();
      expect(where.userBranches).toEqual({ some: { branchId: 'branch-1' } });
      expect(where.OR).toEqual(
        expect.arrayContaining([
          { employee: { position: { showOnStockRequestPicker: true } } },
          {
            OR: [
              { employee: null },
              { employee: { positionId: null } },
            ],
            userBranches: {
              some: {
                role: { code: { in: ['ASA', 'CS', 'CSO', 'SE'] }, isActive: true },
                branchId: 'branch-1',
              },
            },
          },
        ]),
      );
      expect(JSON.stringify(where)).toContain('showOnStockRequestPicker');
      expect(JSON.stringify(where)).not.toContain('showOnTechnicianPicker');
      expect(res.staff).toEqual([
        { id: 'u1', name: 'Rina CS' },
        { id: 'u2', name: 'se-fallback' },
      ]);
    });

    it('excludes employees with a positionId from the role fallback unless flagged', async () => {
      mockBranchOk();
      prisma.user.findMany.mockResolvedValue([]);
      prisma.category.findMany.mockResolvedValue([]);

      await service.getIntakeContext('tok');
      const where = prisma.user.findMany.mock.calls[0][0].where;
      const fallback = where.OR.find((branch: any) => branch.userBranches && !branch.employee);

      expect(fallback.OR).toEqual([
        { employee: null },
        { employee: { positionId: null } },
      ]);
      expect(JSON.stringify(fallback)).not.toContain('employee: { positionId: { not: null } }');
    });

    it('includes SE in the no-position fallback roles', async () => {
      mockBranchOk();
      prisma.user.findMany.mockResolvedValue([]);
      prisma.category.findMany.mockResolvedValue([]);

      await service.getIntakeContext('tok');
      const where = prisma.user.findMany.mock.calls[0][0].where;
      const fallback = where.OR.find((branch: any) => branch.userBranches && !branch.employee);
      const roleCodes = fallback.userBranches.some.role.code.in;

      expect(roleCodes).toContain('SE');
      expect(roleCodes).toEqual(expect.arrayContaining(['ASA', 'CS', 'CSO', 'SE']));
    });
  });

  describe('createIntake', () => {
    it('creates a SUBMITTED request with EXIST + NEW mix', async () => {
      mockBranchOk();
      prisma.user.findFirst.mockResolvedValue({ id: 'user-1' });
      prisma.product.findUnique.mockResolvedValue(product);
      prisma.category.findFirst.mockResolvedValue(null);
      prisma.stockRequest.findUnique.mockResolvedValue(null); // number free
      prisma.stockRequest.create.mockImplementation(async ({ data }: any) => ({
        id: 'req-1',
        ...data,
        items: data.items.create.map((r: any, i: number) => ({ id: `item-${i}`, ...r })),
      }));

      const res: any = await service.createIntake('tok', dto({ items: [existItem(), newItem()] }));

      expect(res.requestNumber).toMatch(/^REQ-\d{8}-\d{6}$/);
      expect(res.status).toBe('SUBMITTED');
      expect(res.staffUserId).toBe('user-1');
      expect(res.items).toHaveLength(2);
      expect(res.items[0]).toMatchObject({
        listing: 'EXIST',
        productId: 'prod-1',
        productName: 'LCD + TS iPhone 11',
        categoryId: 'cat-1',
        categoryName: 'LCD+TS',
        quantity: 2,
        sortOrder: 0,
      });
      expect(res.items[1]).toMatchObject({
        listing: 'NEW',
        productId: null,
        productName: 'LCD + TS Oppo A58',
        categoryName: 'Perekat',
        sortOrder: 1,
      });
      expect(res.outlet).toEqual({ id: 'branch-1', code: 'JBR', name: 'Jember' });
    });

    it('persists trimmed item note, null when absent', async () => {
      mockBranchOk();
      prisma.user.findFirst.mockResolvedValue({ id: 'user-1' });
      prisma.product.findUnique.mockResolvedValue(product);
      prisma.stockRequest.findUnique.mockResolvedValue(null);
      prisma.stockRequest.create.mockImplementation(async ({ data }: any) => ({
        id: 'req-1',
        ...data,
        items: data.items.create.map((r: any, i: number) => ({ id: `item-${i}`, ...r })),
      }));

      const res: any = await service.createIntake(
        'tok',
        dto({ items: [existItem({ note: '  warna hitam, minta 2 pcs  ' }), existItem({ productId: 'prod-1' })] }),
      );
      expect(res.items[0].note).toBe('warna hitam, minta 2 pcs');
      expect(res.items[1].note).toBeNull();
    });

    it('rejects unknown outlet token', async () => {
      prisma.branch.findFirst.mockResolvedValue(null);
      await expect(service.createIntake('bad', dto())).rejects.toThrow(NotFoundException);
    });

    it('rejects EXIST row without productId', async () => {
      mockBranchOk();
      prisma.user.findFirst.mockResolvedValue(null);
      await expect(
        service.createIntake('tok', dto({ items: [existItem({ productId: undefined })] })),
      ).rejects.toThrow(BadRequestException);
      expect(prisma.stockRequest.create).not.toHaveBeenCalled();
    });

    it('rejects EXIST row with unknown product', async () => {
      mockBranchOk();
      prisma.user.findFirst.mockResolvedValue(null);
      prisma.product.findUnique.mockResolvedValue(null);
      await expect(service.createIntake('tok', dto())).rejects.toThrow(
        /tidak ditemukan di master/,
      );
    });

    it('rejects NEW row without product name', async () => {
      mockBranchOk();
      prisma.user.findFirst.mockResolvedValue(null);
      await expect(
        service.createIntake('tok', dto({ items: [newItem({ productName: '  ' })] })),
      ).rejects.toThrow(/nama produk baru wajib/);
    });

    it('requires memberRef for MEMBER type', async () => {
      mockBranchOk();
      prisma.user.findFirst.mockResolvedValue(null);
      await expect(
        service.createIntake('tok', dto({ customerType: 'MEMBER' })),
      ).rejects.toThrow(/member wajib/);
    });

    it('resolves memberId on exact customerCode match', async () => {
      mockBranchOk();
      prisma.user.findFirst.mockResolvedValue(null);
      prisma.product.findUnique.mockResolvedValue(product);
      prisma.customer.findFirst.mockResolvedValue({ id: 'cust-1', isActive: true });
      prisma.stockRequest.findUnique.mockResolvedValue(null);
      prisma.stockRequest.create.mockImplementation(async ({ data }: any) => ({ id: 'r', ...data }));
      const res: any = await service.createIntake(
        'tok',
        dto({ customerType: 'MEMBER', memberRef: 'MBR-001' }),
      );
      expect(res.memberId).toBe('cust-1');
      expect(res.memberRef).toBe('MBR-001');
    });

    it('rejects missing requestType', async () => {
      mockBranchOk();
      await expect(
        service.createIntake('tok', dto({ requestType: undefined })),
      ).rejects.toThrow(/requestType must be EXIT or LIMIT/);
      expect(prisma.stockRequest.create).not.toHaveBeenCalled();
    });

    it('rejects invalid requestType', async () => {
      mockBranchOk();
      await expect(
        service.createIntake('tok', dto({ requestType: 'URGENT' })),
      ).rejects.toThrow(/requestType must be EXIT or LIMIT/);
      expect(prisma.stockRequest.create).not.toHaveBeenCalled();
    });

    it('persists requestType EXIT + free-text customerName without picker', async () => {
      mockBranchOk();
      prisma.user.findFirst.mockResolvedValue(null);
      prisma.product.findUnique.mockResolvedValue(product);
      prisma.stockRequest.findUnique.mockResolvedValue(null);
      prisma.stockRequest.create.mockImplementation(async ({ data }: any) => ({ id: 'r', ...data }));
      const res: any = await service.createIntake(
        'tok',
        dto({ requestType: 'EXIT', customerType: undefined, customerName: '  Budi  ' }),
      );
      expect(res.requestType).toBe('EXIT');
      expect(res.customerName).toBe('Budi');
      expect(res.memberRef).toBe('Budi');
      expect(res.memberId).toBeNull();
    });

    it('allows empty nama (non-mandatory) when no customer info given', async () => {
      mockBranchOk();
      prisma.user.findFirst.mockResolvedValue(null);
      prisma.product.findUnique.mockResolvedValue(product);
      prisma.stockRequest.findUnique.mockResolvedValue(null);
      prisma.stockRequest.create.mockImplementation(async ({ data }: any) => ({ id: 'r', ...data }));
      const res: any = await service.createIntake(
        'tok',
        dto({ customerType: undefined, memberRef: undefined, customerName: undefined }),
      );
      expect(res.requestType).toBe('LIMIT');
      expect(res.customerName).toBeNull();
      expect(res.memberId).toBeNull();
    });

    it('snapshots customerName from picker customer', async () => {
      mockBranchOk();
      prisma.user.findFirst.mockResolvedValue(null);
      prisma.product.findUnique.mockResolvedValue(product);
      prisma.customer.findUnique.mockResolvedValue({ id: 'cust-9', name: 'Siti', isActive: true });
      prisma.stockRequest.findUnique.mockResolvedValue(null);
      prisma.stockRequest.create.mockImplementation(async ({ data }: any) => ({ id: 'r', ...data }));
      const res: any = await service.createIntake(
        'tok',
        dto({ customerType: undefined, customerId: 'cust-9' }),
      );
      expect(res.requestType).toBe('LIMIT');
      expect(res.customerName).toBe('Siti');
      expect(res.memberId).toBe('cust-9');
    });
  });

  describe('updateStatus', () => {
    const stored = (status: string, extra: any = {}) => ({
      id: 'req-1',
      status,
      poNumber: null,
      ...extra,
    });

    beforeEach(() => {
      prisma.stockRequest.update.mockImplementation(async ({ data }: any) => ({
        id: 'req-1',
        ...data,
      }));
    });

    it('approves SUBMITTED → APPROVED with decidedBy', async () => {
      prisma.stockRequest.findUnique.mockResolvedValue(stored('SUBMITTED'));
      const res: any = await service.updateStatus('req-1', { status: 'APPROVED' } as any, 'sodo-1');
      expect(res.status).toBe('APPROVED');
      expect(res.decidedBy).toBe('sodo-1');
    });

    it('rejects without reason', async () => {
      prisma.stockRequest.findUnique.mockResolvedValue(stored('SUBMITTED'));
      await expect(
        service.updateStatus('req-1', { status: 'REJECTED' } as any, 'sodo-1'),
      ).rejects.toThrow(/wajib diisi/);
    });

    it('rejects with reason and stores cancelReason', async () => {
      prisma.stockRequest.findUnique.mockResolvedValue(stored('SUBMITTED'));
      const res: any = await service.updateStatus(
        'req-1',
        { status: 'REJECTED', reason: 'Qty tidak wajar' } as any,
        'sodo-1',
      );
      expect(res.status).toBe('REJECTED');
      expect(res.cancelReason).toBe('Qty tidak wajar');
    });

    it('rejects REJECTED from non-SUBMITTED', async () => {
      prisma.stockRequest.findUnique.mockResolvedValue(stored('APPROVED'));
      await expect(
        service.updateStatus('req-1', { status: 'REJECTED', reason: 'x' } as any),
      ).rejects.toThrow(/Hanya request Submitted/);
    });

    it('rejects backward transition APPROVED → SUBMITTED', async () => {
      prisma.stockRequest.findUnique.mockResolvedValue(stored('APPROVED'));
      await expect(
        service.updateStatus('req-1', { status: 'SUBMITTED' } as any),
      ).rejects.toThrow(/tidak diizinkan/);
    });

    it('requires poNumber before CHECKOUT', async () => {
      prisma.stockRequest.findUnique.mockResolvedValue(stored('WAITING_FOR_PO'));
      await expect(service.updateStatus('req-1', { status: 'CHECKOUT' } as any)).rejects.toThrow(
        /Nomor PO wajib/,
      );
      const res: any = await service.updateStatus(
        'req-1',
        { status: 'CHECKOUT', poNumber: 'PO-1' } as any,
      );
      expect(res.status).toBe('CHECKOUT');
      expect(res.poNumber).toBe('PO-1');
    });

    it('cancels from IN_TRANSIT with reason', async () => {
      prisma.stockRequest.findUnique.mockResolvedValue(stored('IN_TRANSIT'));
      const res: any = await service.updateStatus(
        'req-1',
        { status: 'CANCELLED', reason: 'Customer batal' } as any,
      );
      expect(res.status).toBe('CANCELLED');
      expect(res.cancelReason).toBe('Customer batal');
    });

    it('freezes terminal RECEIVED', async () => {
      prisma.stockRequest.findUnique.mockResolvedValue(stored('RECEIVED'));
      await expect(
        service.updateStatus('req-1', { status: 'CANCELLED', reason: 'x' } as any),
      ).rejects.toThrow(/tidak bisa diubah/);
    });

    it('404 on unknown id', async () => {
      prisma.stockRequest.findUnique.mockResolvedValue(null);
      await expect(service.updateStatus('nope', { status: 'APPROVED' } as any)).rejects.toThrow(
        NotFoundException,
      );
    });
  });

  describe('rotateIntakeToken', () => {
    it('issues a fresh unguessable token', async () => {
      prisma.branch.findUnique.mockResolvedValue({ ...branch, intakeSlug: 'jember-ab12' });
      prisma.branch.update.mockImplementation(async ({ data }: any) => ({ ...branch, ...data }));
      const res = await service.rotateIntakeToken('branch-1');
      expect(res.intakeToken).toMatch(/^[0-9a-f]{48}$/);
      expect(res.branchId).toBe('branch-1');
    });

    it('keeps the slug stable across rotations', async () => {
      prisma.branch.findUnique.mockResolvedValue({ ...branch, intakeSlug: 'jember-ab12' });
      prisma.branch.update.mockImplementation(async ({ data }: any) => ({ ...branch, ...data }));
      const res = await service.rotateIntakeToken('branch-1');
      expect(res.intakeSlug).toBe('jember-ab12');
      expect(res.intakePath).toBe('/r/jember-ab12');
      expect(prisma.branch.update).toHaveBeenCalledWith(
        expect.objectContaining({ where: { id: 'branch-1' } }),
      );
    });

    it('backfills a slug for legacy outlets missing one', async () => {
      prisma.branch.findUnique.mockResolvedValue({ ...branch, intakeSlug: null });
      prisma.branch.findFirst.mockResolvedValue(null); // no slug clash
      prisma.branch.update.mockImplementation(async ({ data }: any) => ({ ...branch, ...data }));
      const res = await service.rotateIntakeToken('branch-1');
      expect(res.intakeSlug).toMatch(/^jember-[0-9a-z]{4}$/);
      expect(res.intakePath).toBe(`/r/${res.intakeSlug}`);
    });

    it('404 on unknown branch', async () => {
      prisma.branch.findUnique.mockResolvedValue(null);
      await expect(service.rotateIntakeToken('nope')).rejects.toThrow(NotFoundException);
    });

    it('rejects rotating the token for a NON_SALES branch', async () => {
      prisma.branch.findUnique.mockResolvedValue({
        ...branch,
        intakeSlug: 'jember-ab12',
        type: 'NON_SALES',
      });
      await expect(service.rotateIntakeToken('branch-1')).rejects.toThrow(BadRequestException);
      expect(prisma.branch.update).not.toHaveBeenCalled();
    });
  });

  describe('listIntakeLinks', () => {
    it('returns only active outlets with their tokens', async () => {
      prisma.branch.findMany.mockResolvedValue([
        { id: 'b1', code: 'BR-001', name: 'Jember Pusat', intakeToken: 'tok1', intakeSlug: 'jember-pusat-x7k2' },
        { id: 'b2', code: 'BR-002', name: 'Kalisat', intakeToken: null, intakeSlug: null },
      ]);
      const res = await service.listIntakeLinks();
      expect(prisma.branch.findMany).toHaveBeenCalledWith(
        expect.objectContaining({ where: { isActive: true, type: 'SALES', deletedAt: null } }),
      );
      expect(res).toEqual([
        { branchId: 'b1', branchCode: 'BR-001', branchName: 'Jember Pusat', intakeToken: 'tok1', intakeSlug: 'jember-pusat-x7k2', intakePath: '/r/jember-pusat-x7k2' },
        { branchId: 'b2', branchCode: 'BR-002', branchName: 'Kalisat', intakeToken: null, intakeSlug: null, intakePath: null },
      ]);
    });
  });

  describe('searchIntakeCustomers', () => {
    it('returns [] on empty query without hitting customer table', async () => {
      mockBranchOk();
      const res = await service.searchIntakeCustomers('tok', '  ');
      expect(res).toEqual([]);
      expect(prisma.customer.findMany).not.toHaveBeenCalled();
    });

    it('rejects unknown outlet token', async () => {
      prisma.branch.findFirst.mockResolvedValue(null);
      await expect(service.searchIntakeCustomers('nope', 'budi')).rejects.toThrow(NotFoundException);
    });

    it('rejects an outlet token for a NON_SALES branch', async () => {
      prisma.branch.findFirst.mockResolvedValue({ ...branch, type: 'NON_SALES' });
      await expect(
        service.searchIntakeCustomers('tok', 'budi'),
      ).rejects.toThrow(NotFoundException);
    });

    it('searches by name/WA with PII-light select incl. city/province', async () => {
      mockBranchOk();
      prisma.customer.findMany.mockResolvedValue([
        {
          id: 'c1',
          name: 'Budi Santoso',
          phone: '081234567890',
          subdistrict: 'Kaliwates',
          city: 'Jember',
          province: 'Jawa Timur',
        },
      ]);
      const res = await service.searchIntakeCustomers('tok', 'budi');
      expect(prisma.customer.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          take: 15,
          select: expect.objectContaining({ city: true, province: true }),
        }),
      );
      expect(res).toEqual([
        {
          id: 'c1',
          name: 'Budi Santoso',
          phone: '081234567890',
          subdistrict: 'Kaliwates',
          city: 'Jember',
          province: 'Jawa Timur',
        },
      ]);
    });
  });

  describe('searchIntakeDistricts', () => {
    it('rejects unknown outlet token without querying districts', async () => {
      prisma.branch.findFirst.mockResolvedValue(null);
      await expect(
        service.searchIntakeDistricts('nope', 'jember patrang'),
      ).rejects.toThrow(NotFoundException);
      expect(prisma.district.findMany).not.toHaveBeenCalled();
    });

    it('matches per-word across district, regency, and province', async () => {
      mockBranchOk();
      prisma.district.findMany.mockResolvedValue([
        {
          code: '3509040',
          name: 'Patrang',
          regency: {
            code: '3509',
            name: 'Kabupaten Jember',
            province: { name: 'Jawa Timur' },
          },
        },
      ]);
      const res = await service.searchIntakeDistricts('tok', 'jember patrang', 10);
      const words = ['jember', 'patrang'];
      expect(prisma.district.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            AND: words.map((word) => ({
              OR: [
                { name: { contains: word, mode: 'insensitive' } },
                { regency: { name: { contains: word, mode: 'insensitive' } } },
                {
                  regency: {
                    province: { name: { contains: word, mode: 'insensitive' } },
                  },
                },
              ],
            })),
          },
          take: 10,
        }),
      );
      expect(res).toEqual([
        {
          code: '3509040',
          name: 'Patrang',
          regencyCode: '3509',
          regencyName: 'Kabupaten Jember',
          provinceName: 'Jawa Timur',
        },
      ]);
    });

    it('returns [] for short queries', async () => {
      mockBranchOk();
      await expect(service.searchIntakeDistricts('tok', 'a')).resolves.toEqual([]);
      expect(prisma.district.findMany).not.toHaveBeenCalled();
    });
  });

  describe('searchIntakeProducts', () => {
    const row = {
      id: 'prod-1',
      name: 'LCD + TS iPhone 11',
      sku: 'SKU-1',
      barcode: 'BC-1',
      categoryId: 'cat-1',
      category: { id: 'cat-1', name: 'LCD+TS' },
    };

    it('returns default top list on empty query (dropdown on focus)', async () => {
      mockBranchOk();
      prisma.product.findMany.mockResolvedValue([row]);
      prisma.productStock.aggregate.mockResolvedValue({ _sum: { quantityAvailable: 3 } });
      const res = await service.searchIntakeProducts('tok', '');
      expect(prisma.product.findMany).toHaveBeenCalledWith(
        expect.objectContaining({ where: { isActive: true, deletedAt: null } }),
      );
      expect(prisma.productStock.aggregate).toHaveBeenCalledWith({
        _sum: { quantityAvailable: true },
        where: { productId: 'prod-1', warehouse: { outletId: 'branch-1' } },
      });
      const stockWhere = prisma.productStock.aggregate.mock.calls[0][0].where;
      expect(stockWhere).not.toHaveProperty('branchId');
      expect(res).toEqual([
        { id: 'prod-1', name: 'LCD + TS iPhone 11', sku: 'SKU-1', barcode: 'BC-1', category: row.category, available: 3 },
      ]);
    });

    it('filters by name/sku/barcode on typed query', async () => {
      mockBranchOk();
      prisma.product.findMany.mockResolvedValue([]);
      const res = await service.searchIntakeProducts('tok', 'lcd');
      expect(prisma.product.findMany).toHaveBeenCalledWith(
        expect.objectContaining({ where: expect.objectContaining({ OR: expect.any(Array) }) }),
      );
      expect(res).toEqual([]);
    });
  });

  describe('quickAddIntakeCustomer', () => {
    it('creates a master row on valid input', async () => {
      mockBranchOk();
      prisma.district.findFirst.mockResolvedValue({ name: 'Sumbersari' });
      prisma.customer.findFirst.mockResolvedValue(null); // code free
      prisma.customer.create.mockImplementation(async ({ data }: any) => ({ id: 'c9', ...data }));
      const res = await service.quickAddIntakeCustomer('tok', {
        name: 'Ibu Rina',
        phone: '081234567890',
        subdistrict: 'Sumbersari',
      } as any);
      expect(res.id).toBe('c9');
      expect(prisma.customer.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ name: 'Ibu Rina' }),
        }),
      );
    });

    it('assigns the lowest active customer tier on create', async () => {
      mockBranchOk();
      prisma.district.findFirst.mockResolvedValue({ name: 'Sumbersari' });
      prisma.customer.findFirst.mockResolvedValue(null); // code free
      prisma.customerTier.findMany.mockResolvedValue([
        { id: 'tier-silver', code: 'SILVER', level: 1 },
        { id: 'tier-user', code: 'USER', level: 0 },
      ]);
      prisma.customer.create.mockImplementation(async ({ data }: any) => ({ id: 'c13', ...data }));
      const res = await service.quickAddIntakeCustomer('tok', {
        name: 'Ibu Rina',
        phone: '081234567890',
        subdistrict: 'Sumbersari',
      } as any);
      expect(res.id).toBe('c13');
      expect(prisma.customerTier.findMany).toHaveBeenCalledWith({
        where: { isActive: true, deletedAt: null },
        select: { id: true, code: true, level: true },
      });
      expect(prisma.customer.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ tierId: 'tier-user' }),
        }),
      );
    });

    it('accepts Indonesia-wide district and persists city/province', async () => {
      mockBranchOk();
      prisma.district.findFirst.mockResolvedValue({ name: 'Menteng' });
      prisma.customer.findFirst.mockResolvedValue(null);
      prisma.customer.create.mockImplementation(async ({ data }: any) => ({ id: 'c11', ...data }));
      const res = await service.quickAddIntakeCustomer('tok', {
        name: 'Ibu Sari',
        phone: '081234567890',
        subdistrict: 'menteng',
        city: 'Jakarta Pusat',
        province: 'DKI Jakarta',
      } as any);
      expect(res.id).toBe('c11');
      expect(prisma.customer.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            subdistrict: 'MENTENG',
            city: 'JAKARTA PUSAT',
            province: 'DKI JAKARTA',
          }),
        }),
      );
    });

    it('normalizes wilayah fields to uppercase and strips admin prefixes on save', async () => {
      mockBranchOk();
      prisma.district.findFirst.mockImplementation(async ({ where }: any) => {
        const row = { name: 'Patrang', regencyName: 'Kabupaten Jember' };
        const name = String(where?.name?.equals ?? '').toLowerCase();
        const cityTerm = String(where?.regency?.name?.contains ?? '').toLowerCase();
        return row.name.toLowerCase() === name &&
          (!cityTerm || row.regencyName.toLowerCase().includes(cityTerm))
          ? { name: row.name }
          : null;
      });
      prisma.customer.findFirst.mockResolvedValue(null);
      prisma.customer.create.mockImplementation(async ({ data }: any) => ({ id: 'c13', ...data }));

      const res = await service.quickAddIntakeCustomer('tok', {
        name: 'Ibu Patrang',
        phone: '081234567890',
        subdistrict: 'Kec. Patrang',
        city: 'Kabupaten Jember',
        province: 'Provinsi Jawa Timur',
      } as any);

      expect(prisma.district.findFirst).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            name: { equals: 'PATRANG', mode: 'insensitive' },
            regency: expect.objectContaining({
              name: { contains: 'JEMBER', mode: 'insensitive' },
              province: { name: { contains: 'JAWA TIMUR', mode: 'insensitive' } },
            }),
          }),
        }),
      );
      expect(prisma.customer.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            subdistrict: 'PATRANG',
            city: 'JEMBER',
            province: 'JAWA TIMUR',
          }),
        }),
      );
      expect(res).toMatchObject({
        subdistrict: 'PATRANG',
        city: 'JEMBER',
        province: 'JAWA TIMUR',
      });
    });

    it('matches normalized city JEMBER against DB regency Kabupaten Jember', async () => {
      mockBranchOk();
      prisma.district.findFirst.mockImplementation(async ({ where }: any) => {
        const rows = [{ name: 'Patrang', regency: 'Kabupaten Jember' }];
        const name = String(where?.name?.equals ?? '').toLowerCase();
        const city = String(where?.regency?.name?.contains ?? '').toLowerCase();
        const hit = rows.find(
          (r) =>
            r.name.toLowerCase() === name &&
            (!city || r.regency.toLowerCase().includes(city)),
        );
        return hit ? { name: hit.name } : null;
      });
      prisma.customer.findFirst.mockResolvedValue(null);
      prisma.customer.create.mockImplementation(async ({ data }: any) => ({ id: 'c14', ...data }));

      const res = await service.quickAddIntakeCustomer('tok', {
        name: 'Ibu Jember',
        phone: '081234567890',
        subdistrict: 'Patrang',
        city: 'JEMBER',
      } as any);

      expect(res).toMatchObject({
        subdistrict: 'PATRANG',
        city: 'JEMBER',
      });
      expect(prisma.customer.create).toHaveBeenCalled();
    });

    it('accepts Lain-lain without a district master match', async () => {
      mockBranchOk();
      prisma.customer.findFirst.mockResolvedValue(null);
      prisma.customer.create.mockImplementation(async ({ data }: any) => ({ id: 'c12', ...data }));
      const res = await service.quickAddIntakeCustomer('tok', {
        name: 'Ibu Luar',
        phone: '081234567890',
        subdistrict: 'lain lain',
      } as any);
      expect(res.id).toBe('c12');
      expect(prisma.district.findFirst).not.toHaveBeenCalled();
      expect(prisma.customer.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ subdistrict: 'LAIN-LAIN' }),
        }),
      );
    });

    it('rejects invalid WA', async () => {
      mockBranchOk();
      await expect(
        service.quickAddIntakeCustomer('tok', { name: 'X', phone: '123', subdistrict: 'Sumbersari' } as any),
      ).rejects.toThrow(BadRequestException);
    });

    it('accepts empty phone and stores null', async () => {
      mockBranchOk();
      prisma.district.findFirst.mockResolvedValue({ name: 'Sumbersari' });
      prisma.customer.findFirst.mockResolvedValue(null);
      prisma.customer.create.mockImplementation(async ({ data }: any) => ({ id: 'c10', ...data }));
      const res = await service.quickAddIntakeCustomer('tok', {
        name: 'Tanpa WA',
        phone: '',
        subdistrict: 'Sumbersari',
      } as any);
      expect(res.id).toBe('c10');
      expect(prisma.customer.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ name: 'Tanpa WA', phone: null }),
        }),
      );
    });

    it('rejects kecamatan not found in national district master', async () => {
      mockBranchOk();
      prisma.district.findFirst.mockResolvedValue(null);
      await expect(
        service.quickAddIntakeCustomer('tok', {
          name: 'X',
          phone: '081234567890',
          subdistrict: 'Antah Berantah',
        } as any),
      ).rejects.toThrow(BadRequestException);
      expect(prisma.customer.create).not.toHaveBeenCalled();
    });
  });

  describe('createIntake with customerId', () => {
    it('resolves picker-selected customer', async () => {
      mockBranchOk();
      prisma.customer.findUnique.mockResolvedValue({ id: 'cust-9', name: 'Budi', isActive: true });
      prisma.user.findFirst.mockResolvedValue(null);
      prisma.product.findUnique.mockResolvedValue(product);
      prisma.stockRequest.findUnique.mockResolvedValue(null);
      prisma.stockRequest.create.mockImplementation(async ({ data }: any) => ({
        id: 'req-9',
        ...data,
        items: data.items.create.map((r: any, i: number) => ({ id: `item-${i}`, ...r })),
      }));
      const res: any = await service.createIntake(
        'tok',
        dto({ customerId: 'cust-9', customerType: undefined, items: [existItem()] }),
      );
      expect(res.memberId).toBe('cust-9');
      expect(res.memberRef).toBe('Budi');
    });

    it('404s on unknown customerId', async () => {
      mockBranchOk();
      prisma.customer.findUnique.mockResolvedValue(null);
      await expect(
        service.createIntake('tok', dto({ customerId: 'missing', customerType: undefined })),
      ).rejects.toThrow(BadRequestException);
    });
  });

  describe('verifyIntakeMember', () => {
    it('404 on unknown member code', async () => {
      mockBranchOk();
      prisma.customer.findFirst.mockResolvedValue(null);
      await expect(service.verifyIntakeMember('tok', 'MBR-999')).rejects.toThrow(NotFoundException);
    });

    it('returns member on exact match', async () => {
      mockBranchOk();
      prisma.customer.findFirst.mockResolvedValue({
        id: 'c1',
        name: 'Budi',
        customerCode: 'MBR-001',
        isActive: true,
      });
      const res = await service.verifyIntakeMember('tok', 'MBR-001');
      expect(res).toEqual({ id: 'c1', name: 'Budi', customerCode: 'MBR-001' });
    });
  });
});
