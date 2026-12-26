import { Test, TestingModule } from '@nestjs/testing';
import { PrismaService } from '../../shared/services/prisma.service';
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
      warehouse: { count: jest.fn() },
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
  });

  describe('update', () => {
    it('blocks SALES -> NON_SALES when sales transactions or service orders exist', async () => {
      prisma.branch.findUnique.mockResolvedValue({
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
      prisma.branch.findUnique.mockResolvedValue({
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
      prisma.branch.findUnique.mockResolvedValue({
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
  });

  describe('backfillIntakeIdentities', () => {
    it('fills only null fields and never rotates existing values', async () => {
      prisma.branch.findMany.mockResolvedValue([
        { id: 'b1', name: 'Jember Pusat', intakeToken: null, intakeSlug: null },
        { id: 'b2', name: 'Kalisat', intakeToken: 'tok-existing', intakeSlug: 'kalisat-ab12' },
      ]);
      prisma.branch.findUnique.mockResolvedValue(null); // generated values free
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
            OR: [{ intakeToken: null }, { intakeSlug: null }],
          },
        }),
      );
    });
  });
});
