import { Test, TestingModule } from '@nestjs/testing';
import { NotFoundException, ValidationPipe } from '@nestjs/common';
import { PrismaService } from '../../shared/services/prisma.service';
import { CustomersService } from './customers.service';
import { CreateCustomerDto } from './dto/create-customer.dto';
import { UpdateCustomerDto } from './dto/update-customer.dto';

/**
 * IGDERP-68 — customer tier (tierCode) ignored on create + update.
 * Root cause: CreateCustomerDto had no `tierCode` property, so the global
 * ValidationPipe (whitelist:true) stripped it before the service ever saw it.
 * The service-side `(dto as any).tierCode` branches were dead code.
 */
describe('CustomersService tier handling (IGDERP-68)', () => {
  let service: CustomersService;
  let prisma: {
    customer: {
      findUnique: jest.Mock;
      findFirst: jest.Mock;
      create: jest.Mock;
      update: jest.Mock;
    };
    customerTier: { findUnique: jest.Mock; findFirst: jest.Mock; findMany: jest.Mock };
    supplier: { findMany: jest.Mock; findFirst: jest.Mock };
    branch: { findUnique: jest.Mock };
  };

  const GOLD_TIER = { id: 'tier-gold-id', code: 'GOLD', name: 'Gold' };

  beforeEach(async () => {
    prisma = {
      customer: {
        findUnique: jest.fn(),
        findFirst: jest.fn(),
        create: jest.fn(),
        update: jest.fn(),
      },
      customerTier: {
        findUnique: jest.fn(),
        findFirst: jest.fn(),
        findMany: jest.fn().mockResolvedValue([]),
      },
      // IGDERP-381: Pelanggan exclusion probes the suppliers table
      supplier: {
        findMany: jest.fn().mockResolvedValue([]),
        findFirst: jest.fn().mockResolvedValue(null),
      },
      branch: { findUnique: jest.fn() },
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        CustomersService,
        { provide: PrismaService, useValue: prisma },
      ],
    }).compile();

    service = module.get<CustomersService>(CustomersService);
  });

  describe('create', () => {
    const baseDto = {
      customerCode: 'CUST-TEST-001',
      name: 'Test Pelanggan',
      phone: '0812999888777',
    };

    beforeEach(() => {
      // No code/email/phone collisions
      prisma.customer.findUnique.mockResolvedValue(null);
      prisma.customer.findFirst.mockResolvedValue(null);
      prisma.customer.create.mockImplementation(async ({ data }: any) => ({
        id: 'cust-1',
        ...data,
        tier: data.tierId ? GOLD_TIER : null,
        preferredBranch: null,
        creditLimit: { toNumber: () => data.creditLimit ?? 0 },
        creditUsed: { toNumber: () => 0 },
        createdAt: new Date(),
      }));
    });

    it('resolves tierCode GOLD (uppercase) to tierId on create', async () => {
      prisma.customerTier.findFirst.mockResolvedValue(GOLD_TIER);

      const result = await service.create(
        { ...baseDto, tierCode: 'GOLD' } as CreateCustomerDto,
        'user-1',
      );

      expect(prisma.customerTier.findFirst).toHaveBeenCalledWith({
        where: { code: 'GOLD', deletedAt: null },
      });
      expect(prisma.customer.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ tierId: 'tier-gold-id' }),
        }),
      );
      expect(result.tier).toMatchObject({ code: 'GOLD' });
    });

    it('resolves lowercase tierCode (case-insensitive) on create', async () => {
      prisma.customerTier.findFirst.mockResolvedValue(GOLD_TIER);

      await service.create(
        { ...baseDto, tierCode: 'gold' } as CreateCustomerDto,
        'user-1',
      );

      expect(prisma.customerTier.findFirst).toHaveBeenCalledWith({
        where: { code: 'GOLD', deletedAt: null },
      });
    });

    it('leaves tier null for unknown tierCode on create (no throw)', async () => {
      prisma.customerTier.findFirst.mockResolvedValue(null);

      const result = await service.create(
        { ...baseDto, tierCode: 'NOPE' } as CreateCustomerDto,
        'user-1',
      );

      expect(result.tier).toBeNull();
      expect(prisma.customer.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.not.objectContaining({ tierId: expect.anything() }),
        }),
      );
    });

    it('assigns the lowest active tier when both tierId and tierCode are omitted', async () => {
      const activeTiers = [
        { id: 'tier-gold-id', code: 'GOLD', name: 'Gold', level: 2 },
        { id: 'tier-user-id', code: 'USER', name: 'User', level: 0 },
        { id: 'tier-silver-id', code: 'SILVER', name: 'Silver', level: 1 },
      ];
      prisma.customerTier.findMany.mockResolvedValue(activeTiers);
      prisma.customer.create.mockImplementation(async ({ data }: any) => ({
        id: 'cust-1',
        ...data,
        tier: activeTiers.find((t) => t.id === data.tierId) ?? null,
        preferredBranch: null,
        creditLimit: { toNumber: () => data.creditLimit ?? 0 },
        creditUsed: { toNumber: () => 0 },
        createdAt: new Date(),
      }));

      const result = await service.create({ ...baseDto } as CreateCustomerDto, 'user-1');

      expect(prisma.customerTier.findMany).toHaveBeenCalledWith({
        where: { isActive: true, deletedAt: null },
        select: { id: true, code: true, level: true },
      });
      expect(prisma.customer.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ tierId: 'tier-user-id' }),
        }),
      );
      expect(result.tierId).toBe('tier-user-id');
      expect(result.tier).toMatchObject({ id: 'tier-user-id', code: 'USER' });
    });

    it('creates customer with no tier when no active tiers exist', async () => {
      prisma.customerTier.findMany.mockResolvedValue([]);

      const result = await service.create({ ...baseDto } as CreateCustomerDto, 'user-1');

      expect(result.tierId).toBeNull();
      expect(result.tier).toBeNull();
      expect(prisma.customer.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.not.objectContaining({ tierId: expect.anything() }),
        }),
      );
    });

    it('returns location and contact fields on create when provided', async () => {
      prisma.customerTier.findFirst.mockResolvedValue(GOLD_TIER);

      const result = await service.create(
        {
          ...baseDto,
          greeting: 'ibu',
          subdistrict: 'Kebayoran Baru',
          city: 'Jakarta Selatan',
          province: 'DKI Jakarta',
          tierId: GOLD_TIER.id,
        } as CreateCustomerDto,
        'user-1',
      );

      expect(result).toMatchObject({
        subdistrict: 'KEBAYORAN BARU',
        city: 'JAKARTA SELATAN',
        province: 'DKI JAKARTA',
        greeting: 'ibu',
        tierId: GOLD_TIER.id,
        kontak: baseDto.phone,
      });
    });

    it('normalizes wilayah fields to uppercase and strips admin prefixes on create', async () => {
      const result = await service.create(
        {
          ...baseDto,
          subdistrict: 'Kec. Patrang',
          city: 'Kabupaten Jember',
          province: 'Provinsi Jawa Timur',
        } as CreateCustomerDto,
        'user-1',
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
      expect(result).toMatchObject({
        subdistrict: 'PATRANG',
        city: 'JEMBER',
        province: 'JAWA TIMUR',
      });

      const kotaResult = await service.create(
        { ...baseDto, city: 'Kota Surabaya' } as CreateCustomerDto,
        'user-1',
      );
      expect(kotaResult).toMatchObject({ city: 'KOTA SURABAYA' });
    });

    it('rejects a NON_SALES preferred branch on create', async () => {
      prisma.branch.findUnique.mockResolvedValue({
        id: 'br-ns',
        isActive: true,
        type: 'NON_SALES',
      });

      await expect(
        service.create(
          { ...baseDto, preferredBranchId: 'br-ns' } as CreateCustomerDto,
          'user-1',
        ),
      ).rejects.toThrow(
        'Cabang pilihan harus berupa cabang penjualan (sales) yang aktif',
      );
      expect(prisma.customer.create).not.toHaveBeenCalled();
    });

    it('rejects an inactive preferred branch on create', async () => {
      prisma.branch.findUnique.mockResolvedValue({
        id: 'br-off',
        isActive: false,
        type: 'SALES',
      });

      await expect(
        service.create(
          { ...baseDto, preferredBranchId: 'br-off' } as CreateCustomerDto,
          'user-1',
        ),
      ).rejects.toThrow(
        'Cabang pilihan harus berupa cabang penjualan (sales) yang aktif',
      );
      expect(prisma.customer.create).not.toHaveBeenCalled();
    });
  });

  describe('update', () => {
    beforeEach(() => {
      prisma.customer.findFirst.mockImplementation(async ({ where }: any) => {
        if (where?.id === 'cust-1') {
          return {
            id: 'cust-1',
            email: 'old@test.com',
            phone: '0811111111111',
          };
        }
        return null;
      });
      prisma.customer.update.mockImplementation(async ({ data }: any) => ({
        id: 'cust-1',
        customerCode: 'CUST-TEST-001',
        name: 'Test Pelanggan',
        email: 'e2e-test@test.com',
        phone: '0812999888777',
        tier: data.tierId ? GOLD_TIER : null,
        isBlacklisted: false,
        isActive: true,
        creditLimit: { toNumber: () => 0 },
        creditUsed: { toNumber: () => 0 },
        updatedAt: new Date(),
      }));
    });

    it('applies tierCode GOLD on update (IGDERP-68 repro: PUT tierCode:GOLD)', async () => {
      prisma.customerTier.findFirst.mockResolvedValue(GOLD_TIER);

      const result = await service.update(
        'cust-1',
        { name: 'Test Pelanggan', tierCode: 'GOLD' } as UpdateCustomerDto,
        'user-1',
      );

      expect(prisma.customer.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ tierId: 'tier-gold-id' }),
        }),
      );
      expect(result.tier).toMatchObject({ code: 'GOLD' });
    });

    it('clears tier when tierCode is empty string on update', async () => {
      const result = await service.update(
        'cust-1',
        { tierCode: '' } as UpdateCustomerDto,
        'user-1',
      );

      expect(prisma.customer.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ tierId: null }),
        }),
      );
      expect(result.tier).toBeNull();
    });

    it('tierId still takes precedence over tierCode on update', async () => {
      prisma.customerTier.findFirst.mockResolvedValue({
        id: 'tier-direct-id',
        code: 'SILVER',
        name: 'Silver',
      });

      await service.update(
        'cust-1',
        { tierId: 'tier-direct-id', tierCode: 'GOLD' } as UpdateCustomerDto,
        'user-1',
      );

      // tierId path validates via findFirst on the id — the tierCode
      // code-lookup must NOT run when tierId is set
      expect(prisma.customerTier.findFirst).not.toHaveBeenCalledWith({
        where: { code: 'GOLD', deletedAt: null },
      });
      expect(prisma.customer.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ tierId: 'tier-direct-id' }),
        }),
      );
    });

    it('persists isActive=false on update (supplier status toggle)', async () => {
      await service.update(
        'cust-1',
        { isActive: false } as UpdateCustomerDto,
        'user-1',
      );

      expect(prisma.customer.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ isActive: false }),
        }),
      );
    });

    it('persists isActive=true on update (reactivate supplier)', async () => {
      await service.update(
        'cust-1',
        { isActive: true } as UpdateCustomerDto,
        'user-1',
      );

      expect(prisma.customer.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ isActive: true }),
        }),
      );
    });

    it('rejects a NON_SALES preferred branch on update', async () => {
      prisma.branch.findUnique.mockResolvedValue({
        id: 'br-ns',
        isActive: true,
        type: 'NON_SALES',
      });

      await expect(
        service.update(
          'cust-1',
          { preferredBranchId: 'br-ns' } as UpdateCustomerDto,
          'user-1',
        ),
      ).rejects.toThrow(
        'Cabang pilihan harus berupa cabang penjualan (sales) yang aktif',
      );
      expect(prisma.customer.update).not.toHaveBeenCalled();
    });

    it('rejects an inactive preferred branch on update', async () => {
      prisma.branch.findUnique.mockResolvedValue({
        id: 'br-off',
        isActive: false,
        type: 'SALES',
      });

      await expect(
        service.update(
          'cust-1',
          { preferredBranchId: 'br-off' } as UpdateCustomerDto,
          'user-1',
        ),
      ).rejects.toThrow(
        'Cabang pilihan harus berupa cabang penjualan (sales) yang aktif',
      );
      expect(prisma.customer.update).not.toHaveBeenCalled();
    });

    it('normalizes wilayah fields on update and keeps Kota prefix', async () => {
      await service.update(
        'cust-1',
        {
          subdistrict: 'Kec. Patrang',
          city: 'Kabupaten Jember',
          province: 'Provinsi Jawa Timur',
        } as UpdateCustomerDto,
        'user-1',
      );
      expect(prisma.customer.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            subdistrict: 'PATRANG',
            city: 'JEMBER',
            province: 'JAWA TIMUR',
          }),
        }),
      );

      await service.update(
        'cust-1',
        { city: 'Kota Surabaya' } as UpdateCustomerDto,
        'user-1',
      );
      expect(prisma.customer.update).toHaveBeenLastCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ city: 'KOTA SURABAYA' }),
        }),
      );
    });
  });

  describe('ValidationPipe whitelist (regression: field must survive)', () => {
    // Same options as backend/src/main.ts global pipe
    const pipe = new ValidationPipe({
      transform: true,
      transformOptions: { enableImplicitConversion: true },
      whitelist: true,
      forbidNonWhitelisted: false,
    });

    it('tierCode survives whitelist on CreateCustomerDto', async () => {
      const out = (await pipe.transform(
        {
          name: 'Test Pelanggan',
          phone: '0812999888777',
          tierCode: 'GOLD',
        },
        { type: 'body', metatype: CreateCustomerDto },
      )) as CreateCustomerDto;

      expect(out.tierCode).toBe('GOLD');
    });

    it('tierCode survives whitelist on UpdateCustomerDto', async () => {
      const out = (await pipe.transform(
        { name: 'Test Pelanggan', tierCode: 'GOLD' },
        { type: 'body', metatype: UpdateCustomerDto },
      )) as UpdateCustomerDto;

      expect((out as any).tierCode).toBe('GOLD');
    });

    it('isActive survives whitelist on UpdateCustomerDto (supplier status toggle)', async () => {
      const out = (await pipe.transform(
        { name: 'Test Pemasok', isActive: false },
        { type: 'body', metatype: UpdateCustomerDto },
      )) as UpdateCustomerDto;

      expect((out as any).isActive).toBe(false);
    });
  });

  describe('softDelete guards (IGDERP-72 + IGDERP-381)', () => {
    const setup = async (customer: any, counts: any = {}) => {
      const mockPrisma: any = {
        customer: {
          findFirst: jest.fn().mockResolvedValue(customer),
          update: jest.fn().mockResolvedValue({}),
        },
        salesTransaction: { count: jest.fn().mockResolvedValue(counts.txs ?? 0) },
        serviceOrder: { count: jest.fn().mockResolvedValue(counts.sos ?? 0) },
      };
      const module: TestingModule = await Test.createTestingModule({
        providers: [CustomersService, { provide: PrismaService, useValue: mockPrisma }],
      }).compile();
      return { service: module.get<CustomersService>(CustomersService), mockPrisma };
    };

    it('no longer blocks wholesale delete on buy-side references (IGDERP-381: guard moved to SuppliersService)', async () => {
      const { service, mockPrisma } = await setup(
        { id: 'sup-1', creditUsed: { toNumber: () => 0 } },
        {},
      );
      await service.softDelete('sup-1', 'u-1');
      expect(mockPrisma.customer.update).toHaveBeenCalledWith({
        where: { id: 'sup-1' },
        data: { deletedAt: expect.any(Date), isActive: false },
      });
    });

    it('blocks customer delete with sales history', async () => {
      const { service } = await setup(
        { id: 'c-1', creditUsed: { toNumber: () => 0 } },
        { txs: 2 },
      );
      await expect(service.softDelete('c-1', 'u-1')).rejects.toThrow(/tidak bisa dihapus/);
    });

    it('soft-deletes a clean supplier', async () => {
      const { service, mockPrisma } = await setup(
        { id: 'sup-1', creditUsed: { toNumber: () => 0 } },
        {},
      );
      await service.softDelete('sup-1', 'u-1');
      expect(mockPrisma.customer.update).toHaveBeenCalledWith({
        where: { id: 'sup-1' },
        data: { deletedAt: expect.any(Date), isActive: false },
      });
    });
  });

  describe('soft-delete read/update guards', () => {
    const setup = async (customer: any) => {
      const mockPrisma: any = {
        customer: {
          findFirst: jest.fn().mockResolvedValue(customer),
          findMany: jest.fn().mockResolvedValue([]),
          count: jest.fn().mockResolvedValue(0),
          update: jest.fn().mockResolvedValue({}),
        },
        supplier: {
          findMany: jest.fn().mockResolvedValue([]),
          findFirst: jest.fn().mockResolvedValue(null),
        },
      };
      const module: TestingModule = await Test.createTestingModule({
        providers: [CustomersService, { provide: PrismaService, useValue: mockPrisma }],
      }).compile();
      return { service: module.get<CustomersService>(CustomersService), mockPrisma };
    };

    it("findAll status='inactive' enforces deletedAt null and isActive false", async () => {
      const { service, mockPrisma } = await setup(null);

      await service.findAll({ 'filter[status]': 'inactive' } as any);

      expect(mockPrisma.customer.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({ deletedAt: null, isActive: false }),
        }),
      );
    });

    it("findAll status='all' enforces deletedAt null without isActive", async () => {
      const { service, mockPrisma } = await setup(null);

      await service.findAll({ 'filter[status]': 'all' } as any);

      const where = mockPrisma.customer.findMany.mock.calls[0][0].where;
      expect(where.deletedAt).toBeNull();
      expect(where.isActive).toBeUndefined();
    });

    it('findById returns 404 for soft-deleted customers', async () => {
      const { service, mockPrisma } = await setup(null);

      await expect(service.findById('deleted-id')).rejects.toThrow(NotFoundException);
      expect(mockPrisma.customer.findFirst).toHaveBeenCalledWith(
        expect.objectContaining({ where: { id: 'deleted-id', deletedAt: null } }),
      );
    });

    it('update returns 404 for soft-deleted customers', async () => {
      const { service, mockPrisma } = await setup(null);

      await expect(
        service.update('deleted-id', { name: 'X' } as UpdateCustomerDto, 'u-1'),
      ).rejects.toThrow(NotFoundException);
      expect(mockPrisma.customer.findFirst).toHaveBeenCalledWith(
        expect.objectContaining({ where: { id: 'deleted-id', deletedAt: null } }),
      );
    });

    it('softDelete returns 404 for already soft-deleted customers', async () => {
      const { service, mockPrisma } = await setup(null);

      await expect(service.softDelete('deleted-id', 'u-1')).rejects.toThrow(
        NotFoundException,
      );
      expect(mockPrisma.customer.findFirst).toHaveBeenCalledWith(
        expect.objectContaining({ where: { id: 'deleted-id', deletedAt: null } }),
      );
    });
  });
});

/**
 * IGDERP-375 — customer detail 3-tab rework: transaction history query
 * filters (type/status/search/date range) + single Status bucket.
 */
describe('CustomersService.getTransactionHistory (IGDERP-375)', () => {
  const d = (n: number) => ({ toNumber: () => n });
  const sales = (over: any) => ({
    id: over.id,
    transactionNumber: over.ref,
    transactionType: 'pos',
    status: over.status,
    total: d(over.total),
    paymentStatus: over.pay,
    createdAt: new Date(over.at),
    branch: { name: 'Jember', code: 'JBR' },
  });
  const svc = (over: any) => ({
    id: over.id,
    serviceNumber: over.ref,
    status: over.status,
    totalPrice: d(over.total),
    paymentStatus: over.pay,
    createdAt: new Date(over.at),
    branch: { name: 'Jember', code: 'JBR' },
  });

  const setup = async (salesRows: any[], svcRows: any[]) => {
    // Emulate the prisma where clause so filter tests are meaningful:
    // number contains (case-insensitive, token-AND across AND/OR nesting)
    // + createdAt range.
    const collectContains = (node: any, numKey: string, out: string[] = []): string[] => {
      if (!node || typeof node !== 'object') return out;
      for (const [k, v] of Object.entries(node)) {
        if (
          k === numKey &&
          v &&
          typeof v === 'object' &&
          'contains' in (v as Record<string, unknown>)
        ) {
          out.push(String((v as Record<string, unknown>).contains));
        } else {
          collectContains(v, numKey, out);
        }
      }
      return out;
    };
    const applyWhere = (rows: any[], where: any, numKey: string) =>
      rows.filter((r: any) => {
        const needles = collectContains(where, numKey);
        if (
          needles.length > 0 &&
          !needles.every((n) => String(r[numKey]).toLowerCase().includes(n.toLowerCase()))
        )
          return false;
        const range = where?.createdAt;
        if (range?.gte && r.createdAt < range.gte) return false;
        if (range?.lte && r.createdAt > range.lte) return false;
        return true;
      });
    const mockPrisma: any = {
      salesTransaction: {
        findMany: jest.fn((args: any) => Promise.resolve(applyWhere(salesRows, args?.where, 'transactionNumber'))),
      },
      serviceOrder: {
        findMany: jest.fn((args: any) => Promise.resolve(applyWhere(svcRows, args?.where, 'serviceNumber'))),
      },
      customer: {
        findUnique: jest.fn().mockResolvedValue({ phone: '0811', alternatePhone: null }),
      },
    };
    const module: TestingModule = await Test.createTestingModule({
      providers: [CustomersService, { provide: PrismaService, useValue: mockPrisma }],
    }).compile();
    return { service: module.get<CustomersService>(CustomersService), mockPrisma };
  };

  const rows = () => ({
    sales: [
      sales({ id: 's1', ref: 'INV-POS-20261205-001', status: 'completed', total: 3250000, pay: 'paid', at: '2026-12-05T10:00:00Z' }),
      sales({ id: 's2', ref: 'INV-POS-20261128-042', status: 'void', total: 1850000, pay: 'refunded', at: '2026-11-28T10:00:00Z' }),
    ],
    svc: [
      svc({ id: 'v1', ref: 'SRV-20261203-014', status: 'completed', total: 450000, pay: 'pending', at: '2026-12-03T10:00:00Z' }),
      svc({ id: 'v2', ref: 'SRV-20261120-008', status: 'in-progress', total: 320000, pay: 'partial', at: '2026-11-20T10:00:00Z' }),
    ],
  });

  it('pins the single-Status bucket mapping', () => {
    expect(CustomersService.transactionBucket('sales', 'completed', 'paid')).toBe('lunas');
    expect(CustomersService.transactionBucket('service', 'in-progress', 'paid')).toBe('lunas');
    expect(CustomersService.transactionBucket('service', 'completed', 'pending')).toBe('selesai');
    expect(CustomersService.transactionBucket('service', 'delivered', 'partial')).toBe('selesai');
    expect(CustomersService.transactionBucket('sales', 'completed', 'pending')).toBe('selesai');
    expect(CustomersService.transactionBucket('sales', 'void', 'refunded')).toBe('proses');
    expect(CustomersService.transactionBucket('service', 'in-progress', 'partial')).toBe('proses');
  });

  it('merges newest-first with state + correct pagination totals', async () => {
    const { service } = await setup(rows().sales, rows().svc);
    const res: any = await service.getTransactionHistory('c-1', { page: 1, limit: 2 });
    expect(res.data.map((t: any) => t.referenceNumber)).toEqual([
      'INV-POS-20261205-001',
      'SRV-20261203-014',
    ]);
    expect(res.data[0].state).toBe('lunas');
    expect(res.data[1].state).toBe('selesai');
    expect(res.meta).toEqual({ total: 4, page: 1, limit: 2, totalPages: 2 });

    const p2: any = await service.getTransactionHistory('c-1', { page: 2, limit: 2 });
    expect(p2.data.map((t: any) => t.referenceNumber)).toEqual([
      'INV-POS-20261128-042',
      'SRV-20261120-008',
    ]);
  });

  it('filters by type, status, search, and date range', async () => {
    const { service, mockPrisma } = await setup(rows().sales, rows().svc);

    const onlySales: any = await service.getTransactionHistory('c-1', { type: 'sales', limit: 10 });
    expect(onlySales.data.every((t: any) => t.type === 'sales')).toBe(true);
    expect(mockPrisma.serviceOrder.findMany).not.toHaveBeenCalled();

    const lunas: any = await service.getTransactionHistory('c-1', { status: 'lunas', limit: 10 });
    expect(lunas.data.map((t: any) => t.referenceNumber)).toEqual(['INV-POS-20261205-001']);

    const search: any = await service.getTransactionHistory('c-1', { search: 'srv', limit: 10 });
    expect(search.data.map((t: any) => t.referenceNumber)).toEqual([
      'SRV-20261203-014',
      'SRV-20261120-008',
    ]);

    const ranged: any = await service.getTransactionHistory('c-1', {
      dateFrom: '2026-12-01',
      dateTo: '2026-12-04',
      limit: 10,
    });
    expect(ranged.data.map((t: any) => t.referenceNumber)).toEqual(['SRV-20261203-014']);
  });
});

/**
 * Lifetime net paid product-sales aggregation, upgrade-only tier promotion,
 * and tierProgress on findById.
 */
describe('CustomersService tier auto-upgrade + tierProgress', () => {
  const dec = (n: number) => ({ toNumber: () => n });

  const setup = async (overrides: any = {}) => {
    const mockPrisma: any = {
      customer: {
        findUnique: jest.fn(),
        findFirst: jest.fn(),
        update: jest.fn().mockResolvedValue({}),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      customerTier: {
        findFirst: jest.fn(),
        findMany: jest.fn().mockResolvedValue([]),
      },
      supplier: {
        findMany: jest.fn().mockResolvedValue([]),
        findFirst: jest.fn().mockResolvedValue(null),
      },
      salesTransaction: {
        aggregate: jest.fn().mockResolvedValue({
          _sum: { total: 0 },
          _count: { _all: 0 },
          _min: { createdAt: null },
          _max: { createdAt: null },
        }),
      },
      salesReturn: {
        aggregate: jest.fn().mockResolvedValue({ _sum: { refundAmount: 0 } }),
      },
      ...overrides,
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        CustomersService,
        { provide: PrismaService, useValue: mockPrisma },
      ],
    }).compile();

    return {
      service: module.get<CustomersService>(CustomersService),
      mockPrisma,
    };
  };

  const tiers = {
    user: { id: 't-user', code: 'USER', name: 'User', level: 0, minPurchaseAmount: null },
    silver: { id: 't-silver', code: 'SILVER', name: 'Silver', level: 1, minPurchaseAmount: 1000000 },
    gold: { id: 't-gold', code: 'GOLD', name: 'Gold', level: 2, minPurchaseAmount: 3000000 },
    platinum: { id: 't-platinum', code: 'PLATINUM', name: 'Platinum', level: 3, minPurchaseAmount: 6000000 },
  };

  describe('getStatistics', () => {
    it('returns net spend after subtracting partial returns', async () => {
      const first = new Date('2026-01-01T00:00:00Z');
      const last = new Date('2026-06-01T00:00:00Z');
      const { service, mockPrisma } = await setup({
        salesTransaction: {
          aggregate: jest.fn().mockResolvedValue({
            _sum: { total: 1500000 },
            _count: { _all: 3 },
            _min: { createdAt: first },
            _max: { createdAt: last },
          }),
        },
        salesReturn: {
          aggregate: jest.fn().mockResolvedValue({ _sum: { refundAmount: 250000 } }),
        },
      });

      const stats = await service.getStatistics('c-1');

      expect(mockPrisma.salesTransaction.aggregate).toHaveBeenCalledWith({
        where: {
          customerId: 'c-1',
          transactionType: { not: 'service' },
          isTransferOutlet: false,
          status: { notIn: ['draft', 'cancelled', 'void', 'held', 'retur', 'written_off'] },
          paymentStatus: 'paid',
        },
        _sum: { total: true },
        _count: { _all: true },
        _min: { createdAt: true },
        _max: { createdAt: true },
      });
      expect(mockPrisma.salesReturn.aggregate).toHaveBeenCalledWith({
        where: {
          customerId: 'c-1',
          transaction: {
            transactionType: { not: 'service' },
            isTransferOutlet: false,
            status: { notIn: ['draft', 'cancelled', 'void', 'held', 'retur', 'written_off'] },
            paymentStatus: 'paid',
          },
        },
        _sum: { refundAmount: true },
      });
      expect(stats).toEqual({
        totalPurchases: 1250000,
        totalOrders: 3,
        averageOrderValue: 1250000 / 3,
        firstPurchaseDate: first,
        lastPurchaseDate: last,
        lifetimeValue: 1250000,
      });
    });

    it('clamps net spend at zero when returns exceed gross sales', async () => {
      const { service } = await setup({
        salesTransaction: {
          aggregate: jest.fn().mockResolvedValue({
            _sum: { total: 100000 },
            _count: { _all: 1 },
            _min: { createdAt: null },
            _max: { createdAt: null },
          }),
        },
        salesReturn: {
          aggregate: jest.fn().mockResolvedValue({ _sum: { refundAmount: 500000 } }),
        },
      });

      const stats = await service.getStatistics('c-1');

      expect(stats.totalPurchases).toBe(0);
      expect(stats.lifetimeValue).toBe(0);
      expect(stats.averageOrderValue).toBe(0);
    });
  });

  describe('checkAndUpgradeTier', () => {
    it('upgrades to a single qualifying tier', async () => {
      const { service, mockPrisma } = await setup({
        customer: {
          findUnique: jest.fn().mockResolvedValue({
            id: 'c-1',
            customerCode: 'CUST-1',
            deletedAt: null,
            tierId: null,
            tier: null,
          }),
          update: jest.fn().mockResolvedValue({}),
          updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        },
        customerTier: {
          findMany: jest.fn().mockResolvedValue([tiers.user, tiers.silver]),
        },
        salesTransaction: {
          aggregate: jest.fn().mockResolvedValue({
            _sum: { total: 1500000 },
            _count: { _all: 1 },
            _min: { createdAt: null },
            _max: { createdAt: null },
          }),
        },
      });

      await service.checkAndUpgradeTier('c-1');

      expect(mockPrisma.customer.updateMany).toHaveBeenCalledWith({
        where: {
          id: 'c-1',
          deletedAt: null,
          OR: [
            { tierId: null },
            { tier: { level: { lt: 1 } } },
          ],
        },
        data: { tierId: 't-silver' },
      });
    });

    it('picks the highest qualifying tier across multiple tiers', async () => {
      const { service, mockPrisma } = await setup({
        customer: {
          findUnique: jest.fn().mockResolvedValue({
            id: 'c-1',
            customerCode: 'CUST-1',
            deletedAt: null,
            tierId: 't-silver',
            tier: tiers.silver,
          }),
          update: jest.fn().mockResolvedValue({}),
          updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        },
        customerTier: {
          findMany: jest.fn().mockResolvedValue([
            tiers.user,
            tiers.gold,
            tiers.silver,
            tiers.platinum,
          ]),
        },
        salesTransaction: {
          aggregate: jest.fn().mockResolvedValue({
            _sum: { total: 3500000 },
            _count: { _all: 4 },
            _min: { createdAt: null },
            _max: { createdAt: null },
          }),
        },
      });

      await service.checkAndUpgradeTier('c-1');

      expect(mockPrisma.customer.updateMany).toHaveBeenCalledWith({
        where: {
          id: 'c-1',
          deletedAt: null,
          OR: [
            { tierId: null },
            { tier: { level: { lt: 2 } } },
          ],
        },
        data: { tierId: 't-gold' },
      });
    });

    it('never downgrades a higher manually assigned tier', async () => {
      const { service, mockPrisma } = await setup({
        customer: {
          findUnique: jest.fn().mockResolvedValue({
            id: 'c-1',
            customerCode: 'CUST-1',
            deletedAt: null,
            tierId: 't-platinum',
            tier: tiers.platinum,
          }),
          update: jest.fn().mockResolvedValue({}),
          updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        },
        customerTier: {
          findMany: jest.fn().mockResolvedValue([tiers.user, tiers.silver, tiers.gold, tiers.platinum]),
        },
        salesTransaction: {
          aggregate: jest.fn().mockResolvedValue({
            _sum: { total: 1500000 },
            _count: { _all: 1 },
            _min: { createdAt: null },
            _max: { createdAt: null },
          }),
        },
      });

      await service.checkAndUpgradeTier('c-1');

      expect(mockPrisma.customer.updateMany).not.toHaveBeenCalled();
    });

    it('is a no-op when no tiers have positive thresholds', async () => {
      const { service, mockPrisma } = await setup({
        customer: {
          findUnique: jest.fn().mockResolvedValue({
            id: 'c-1',
            customerCode: 'CUST-1',
            deletedAt: null,
            tierId: null,
            tier: null,
          }),
          update: jest.fn().mockResolvedValue({}),
          updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        },
        customerTier: {
          findMany: jest.fn().mockResolvedValue([
            tiers.user,
            { id: 't-zero', code: 'ZERO', name: 'Zero', level: 1, minPurchaseAmount: 0 },
          ]),
        },
        salesTransaction: {
          aggregate: jest.fn().mockResolvedValue({
            _sum: { total: 9999999 },
            _count: { _all: 1 },
            _min: { createdAt: null },
            _max: { createdAt: null },
          }),
        },
      });

      await service.checkAndUpgradeTier('c-1');

      expect(mockPrisma.customer.updateMany).not.toHaveBeenCalled();
    });
  });

  describe('updateCreditUsed', () => {
    it('increments creditUsed without triggering tier upgrade', async () => {
      const { service, mockPrisma } = await setup();
      const spy = jest.spyOn(service, 'checkAndUpgradeTier').mockResolvedValue();

      await service.updateCreditUsed('c-1', 50000);

      expect(mockPrisma.customer.update).toHaveBeenCalledWith({
        where: { id: 'c-1' },
        data: { creditUsed: { increment: 50000 } },
      });
      expect(spy).not.toHaveBeenCalled();
    });
  });

  describe('findById tierProgress', () => {
    const baseCustomer = (tier: any) => ({
      id: 'c-1',
      customerCode: 'CUST-1',
      name: 'Test Pelanggan',
      phone: '0812',
      email: null,
      tier,
      creditLimit: dec(0),
      creditUsed: dec(0),
      createdAt: new Date('2026-01-01T00:00:00Z'),
      updatedAt: new Date('2026-01-01T00:00:00Z'),
    });

    const withSpend = (totalPurchases: number, activeTiers: any[], tier: any) =>
      setup({
        customer: {
          findFirst: jest.fn().mockResolvedValue(baseCustomer(tier)),
          update: jest.fn().mockResolvedValue({}),
        },
        customerTier: {
          findMany: jest.fn().mockResolvedValue(activeTiers),
          findFirst: jest.fn(),
        },
        salesTransaction: {
          aggregate: jest.fn().mockResolvedValue({
            _sum: { total: totalPurchases },
            _count: { _all: 1 },
            _min: { createdAt: null },
            _max: { createdAt: null },
          }),
        },
        salesReturn: {
          aggregate: jest.fn().mockResolvedValue({ _sum: { refundAmount: 0 } }),
        },
      });

    it('returns in-progress tierProgress with current tier details', async () => {
      const { service } = await withSpend(
        1250000,
        [tiers.user, tiers.silver, tiers.gold],
        tiers.silver,
      );

      const result: any = await service.findById('c-1');

      expect(result.tier).toMatchObject({
        code: 'SILVER',
        level: 1,
        minPurchaseAmount: 1000000,
      });
      expect(result.tierProgress).toEqual({
        currentSpend: 1250000,
        currentTier: {
          id: 't-silver',
          code: 'SILVER',
          name: 'Silver',
          level: 1,
          minPurchaseAmount: 1000000,
        },
        nextTier: {
          id: 't-gold',
          code: 'GOLD',
          name: 'Gold',
          level: 2,
          minPurchaseAmount: 3000000,
        },
        remainingAmount: 1750000,
        progressPercent: 42,
        isMaxTier: false,
        hasThresholds: true,
      });
    });

    it('returns max-tier tierProgress when no higher tier exists', async () => {
      const { service } = await withSpend(
        3500000,
        [tiers.user, tiers.silver, tiers.gold],
        tiers.gold,
      );

      const result: any = await service.findById('c-1');

      expect(result.tierProgress).toMatchObject({
        currentSpend: 3500000,
        nextTier: null,
        remainingAmount: 0,
        progressPercent: 100,
        isMaxTier: true,
        hasThresholds: true,
      });
    });

    it('returns no-threshold tierProgress when active tiers have no thresholds', async () => {
      const { service } = await withSpend(500000, [tiers.user], null);

      const result: any = await service.findById('c-1');

      expect(result.tierProgress).toEqual({
        currentSpend: 500000,
        currentTier: null,
        nextTier: null,
        remainingAmount: 0,
        progressPercent: 100,
        isMaxTier: false,
        hasThresholds: false,
      });
    });
  });
});

describe('CustomersService customer intake profile fields on findById', () => {
  const dec = (n: number) => ({ toNumber: () => n });

  it('returns new intake profile fields (null when absent)', async () => {
    const customer = {
      id: 'c-1',
      customerCode: 'CUST-1',
      name: 'Test Pelanggan',
      phone: '0812',
      email: null,
      tier: null,
      creditLimit: dec(0),
      creditUsed: dec(0),
      createdAt: new Date('2026-01-01T00:00:00Z'),
      updatedAt: new Date('2026-01-01T00:00:00Z'),
      nickname: 'Ucok',
      religion: 'Islam',
      occupation: 'Wiraswasta',
      infoSource: 'Instagram',
      instagram: '@ucok',
      tiktok: '@ucok.tt',
      facebook: 'Ucok FB',
      youtube: 'Ucok TV',
      threads: '@ucok.threads',
    };
    const mockPrisma: any = {
      customer: {
        findFirst: jest.fn().mockResolvedValue(customer),
        update: jest.fn().mockResolvedValue({}),
      },
      supplier: {
        findFirst: jest.fn().mockResolvedValue(null),
        findMany: jest.fn().mockResolvedValue([]),
      },
      customerTier: {
        findMany: jest.fn().mockResolvedValue([]),
        findFirst: jest.fn(),
      },
      salesTransaction: {
        aggregate: jest.fn().mockResolvedValue({
          _sum: { total: 0 },
          _count: { _all: 0 },
          _min: { createdAt: null },
          _max: { createdAt: null },
        }),
      },
      salesReturn: {
        aggregate: jest.fn().mockResolvedValue({ _sum: { refundAmount: 0 } }),
      },
    };
    const module: TestingModule = await Test.createTestingModule({
      providers: [CustomersService, { provide: PrismaService, useValue: mockPrisma }],
    }).compile();
    const service = module.get<CustomersService>(CustomersService);

    const result: any = await service.findById('c-1');

    expect(result).toMatchObject({
      nickname: 'Ucok',
      religion: 'Islam',
      occupation: 'Wiraswasta',
      infoSource: 'Instagram',
      instagram: '@ucok',
      tiktok: '@ucok.tt',
      facebook: 'Ucok FB',
      youtube: 'Ucok TV',
      threads: '@ucok.threads',
    });
  });

  it('defaults missing intake profile fields to null', async () => {
    const customer = {
      id: 'c-2',
      customerCode: 'CUST-2',
      name: 'No Profile',
      phone: '0813',
      email: null,
      tier: null,
      creditLimit: dec(0),
      creditUsed: dec(0),
      createdAt: new Date('2026-01-01T00:00:00Z'),
      updatedAt: new Date('2026-01-01T00:00:00Z'),
    };
    const mockPrisma: any = {
      customer: {
        findFirst: jest.fn().mockResolvedValue(customer),
        update: jest.fn().mockResolvedValue({}),
      },
      supplier: {
        findFirst: jest.fn().mockResolvedValue(null),
        findMany: jest.fn().mockResolvedValue([]),
      },
      customerTier: {
        findMany: jest.fn().mockResolvedValue([]),
        findFirst: jest.fn(),
      },
      salesTransaction: {
        aggregate: jest.fn().mockResolvedValue({
          _sum: { total: 0 },
          _count: { _all: 0 },
          _min: { createdAt: null },
          _max: { createdAt: null },
        }),
      },
      salesReturn: {
        aggregate: jest.fn().mockResolvedValue({ _sum: { refundAmount: 0 } }),
      },
    };
    const module: TestingModule = await Test.createTestingModule({
      providers: [CustomersService, { provide: PrismaService, useValue: mockPrisma }],
    }).compile();
    const service = module.get<CustomersService>(CustomersService);

    const result: any = await service.findById('c-2');

    expect(result).toMatchObject({
      nickname: null,
      religion: null,
      occupation: null,
      infoSource: null,
      instagram: null,
      tiktok: null,
      facebook: null,
      youtube: null,
      threads: null,
    });
  });
});

describe('CustomersService.getVisitHistory', () => {
  const setup = async (options: { customer?: any; rows?: any[]; total?: number } = {}) => {
    const mockPrisma: any = {
      customer: {
        findFirst: jest
          .fn()
          .mockResolvedValue(
            options.customer === undefined ? { id: 'c-1' } : options.customer,
          ),
      },
      customerVisit: {
        findMany: jest.fn().mockResolvedValue(options.rows ?? []),
        count: jest.fn().mockResolvedValue(options.total ?? 0),
      },
    };
    const module: TestingModule = await Test.createTestingModule({
      providers: [CustomersService, { provide: PrismaService, useValue: mockPrisma }],
    }).compile();
    return { service: module.get<CustomersService>(CustomersService), mockPrisma };
  };

  it('throws NotFoundException when customer is missing', async () => {
    const { service, mockPrisma } = await setup({ customer: null });

    await expect(service.getVisitHistory('missing', {})).rejects.toThrow(
      NotFoundException,
    );
    expect(mockPrisma.customer.findFirst).toHaveBeenCalledWith({
      where: { id: 'missing', deletedAt: null },
      select: { id: true },
    });
    expect(mockPrisma.customerVisit.findMany).not.toHaveBeenCalled();
  });

  it('returns paginated rows with branch info and normalized fields', async () => {
    const createdAt = new Date('2026-12-05T10:00:00Z');
    const { service, mockPrisma } = await setup({
      rows: [
        {
          id: 'v-1',
          customerId: 'c-1',
          branchId: 'br-1',
          branch: { id: 'br-1', code: 'JBR', name: 'Jember' },
          queueNumber: null,
          hasVisitedBefore: 1,
          deviceBrand: 'Xiaomi',
          deviceModel: 'Redmi Note 13',
          deviceComplaint: null,
          infoSource: 'Instagram',
          createdAt,
        },
        {
          id: 'v-2',
          customerId: 'c-1',
          branchId: 'br-2',
          branch: null,
          queueNumber: 'A-02',
          hasVisitedBefore: 0,
          deviceBrand: 'Apple',
          deviceModel: 'iPhone 13',
          deviceComplaint: 'Layar retak',
          infoSource: 'Teman',
          createdAt: new Date('2026-12-01T10:00:00Z'),
        },
      ],
      total: 5,
    });

    const res: any = await service.getVisitHistory('c-1', { page: 2, limit: 2 });

    expect(mockPrisma.customerVisit.findMany).toHaveBeenCalledWith({
      where: { customerId: 'c-1' },
      orderBy: { createdAt: 'desc' },
      skip: 2,
      take: 2,
      include: { branch: { select: { id: true, code: true, name: true } } },
    });
    expect(mockPrisma.customerVisit.count).toHaveBeenCalledWith({
      where: { customerId: 'c-1' },
    });
    expect(res.meta).toEqual({ page: 2, limit: 2, total: 5, totalPages: 3 });
    expect(res.data[0]).toEqual({
      id: 'v-1',
      customerId: 'c-1',
      branchId: 'br-1',
      branch: { id: 'br-1', code: 'JBR', name: 'Jember' },
      queueNumber: null,
      hasVisitedBefore: true,
      deviceBrand: 'Xiaomi',
      deviceModel: 'Redmi Note 13',
      deviceComplaint: null,
      infoSource: 'Instagram',
      createdAt,
    });
    expect(res.data[1].branch).toBeNull();
    expect(res.data[1].hasVisitedBefore).toBe(false);
  });

  it('applies search and dateFrom/dateTo filters cleanly', async () => {
    const { service, mockPrisma } = await setup();
    const end = new Date('2026-12-04');
    end.setHours(23, 59, 59, 999);

    await service.getVisitHistory('c-1', {
      search: '  xiaomi ',
      dateFrom: '2026-12-01',
      dateTo: '2026-12-04',
    });

    const where = mockPrisma.customerVisit.findMany.mock.calls[0][0].where;
    expect(where).toEqual({
      customerId: 'c-1',
      createdAt: { gte: new Date('2026-12-01'), lte: end },
      OR: [
        { queueNumber: { contains: 'xiaomi', mode: 'insensitive' } },
        { deviceBrand: { contains: 'xiaomi', mode: 'insensitive' } },
        { deviceModel: { contains: 'xiaomi', mode: 'insensitive' } },
        { deviceComplaint: { contains: 'xiaomi', mode: 'insensitive' } },
        { infoSource: { contains: 'xiaomi', mode: 'insensitive' } },
        { branch: { name: { contains: 'xiaomi', mode: 'insensitive' } } },
      ],
    });
    expect(mockPrisma.customerVisit.count).toHaveBeenCalledWith({ where });
  });

  it('clamps page/limit and totalPages minimum of 1', async () => {
    const { service, mockPrisma } = await setup({ total: 0 });

    const res: any = await service.getVisitHistory('c-1', { page: 0, limit: 999 });

    expect(mockPrisma.customerVisit.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ skip: 0, take: 100 }),
    );
    expect(res.meta).toEqual({ page: 1, limit: 100, total: 0, totalPages: 1 });
  });
});
