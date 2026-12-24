import { Test, TestingModule } from '@nestjs/testing';
import { ValidationPipe } from '@nestjs/common';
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
    customerTier: { findUnique: jest.Mock; findFirst: jest.Mock };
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
      customerTier: { findUnique: jest.fn(), findFirst: jest.fn() },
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
      prisma.customer.findUnique.mockResolvedValue({
        id: 'cust-1',
        email: 'old@test.com',
        phone: '0811111111111',
      });
      prisma.customer.findFirst.mockResolvedValue(null);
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
          findUnique: jest.fn().mockResolvedValue(customer),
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
