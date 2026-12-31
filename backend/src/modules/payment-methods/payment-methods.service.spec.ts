import { Test, TestingModule } from '@nestjs/testing';
import { NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../shared/services/prisma.service';
import {
  PaymentMethodsService,
  resolvePaymentMethodOrThrow,
} from './payment-methods.service';
import { normalizePaymentMethodCode } from './payment-method-aliases';

/**
 * IGDERP-388 — payment method master: canonical codes, legacy aliases,
 * per-surface toggles, system-row protection.
 */
describe('PaymentMethodsService (IGDERP-388)', () => {
  let service: PaymentMethodsService;
  let prisma: {
    paymentMethod: {
      findMany: jest.Mock;
      findFirst: jest.Mock;
      findUnique: jest.Mock;
      count: jest.Mock;
      create: jest.Mock;
      update: jest.Mock;
    };
    payment: { count: jest.Mock };
    salesReturn: { count: jest.Mock };
  };

  beforeEach(async () => {
    prisma = {
      paymentMethod: {
        findMany: jest.fn().mockResolvedValue([]),
        findFirst: jest.fn(),
        findUnique: jest.fn(),
        count: jest.fn().mockResolvedValue(0),
        create: jest.fn(),
        update: jest.fn(),
      },
      payment: { count: jest.fn().mockResolvedValue(0) },
      salesReturn: { count: jest.fn().mockResolvedValue(0) },
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        PaymentMethodsService,
        { provide: PrismaService, useValue: prisma },
      ],
    }).compile();

    service = module.get<PaymentMethodsService>(PaymentMethodsService);
  });

  describe('normalizePaymentMethodCode', () => {
    it.each([
      ['cash', 'cash'],
      ['Tunai', 'cash'],
      ['Bayar Tunai', 'cash'],
      ['transfer', 'transfer'],
      ['Bank Transfer', 'transfer'],
      ['e_wallet', 'e-wallet'],
      ['QRIS', 'e-wallet'],
      ['credit_card', 'card'],
      ['Kartu', 'card'],
      ['debit_card', 'card'],
      ['Kredit', 'credit'],
      ['Deposit Pelanggan', 'deposit'],
      ['', ''],
    ])('maps %p -> %p', (input, expected) => {
      expect(normalizePaymentMethodCode(input)).toBe(expected);
    });

    it('passes unknown values through for the resolver to reject', () => {
      expect(normalizePaymentMethodCode('emas')).toBe('emas');
    });
  });

  describe('resolvePaymentMethodOrThrow', () => {
    const row = (over: any = {}) => ({
      id: 'm1',
      code: 'e-wallet',
      name: 'E-Wallet',
      isActive: true,
      showInPos: true,
      showInSr: false,
      ...over,
    });

    it('resolves a legacy alias to the canonical row', async () => {
      prisma.paymentMethod.findFirst.mockResolvedValue(row());
      const out = await resolvePaymentMethodOrThrow(
        prisma as any,
        'e_wallet',
        'pos',
      );
      expect(prisma.paymentMethod.findFirst).toHaveBeenCalledWith(
        expect.objectContaining({ where: { code: 'e-wallet', deletedAt: null } }),
      );
      expect(out.code).toBe('e-wallet');
    });

    it('rejects empty input', async () => {
      await expect(
        resolvePaymentMethodOrThrow(prisma as any, '', 'pos'),
      ).rejects.toThrow('wajib diisi');
      expect(prisma.paymentMethod.findFirst).not.toHaveBeenCalled();
    });

    it('rejects unknown codes quoting the offender', async () => {
      prisma.paymentMethod.findFirst.mockResolvedValue(null);
      await expect(
        resolvePaymentMethodOrThrow(prisma as any, 'emas', 'pos'),
      ).rejects.toThrow(`'emas'`);
    });

    it('rejects inactive rows', async () => {
      prisma.paymentMethod.findFirst.mockResolvedValue(
        row({ isActive: false }),
      );
      await expect(
        resolvePaymentMethodOrThrow(prisma as any, 'e-wallet', 'pos'),
      ).rejects.toThrow('nonaktif');
    });

    it('rejects surface-disabled rows with the row name', async () => {
      prisma.paymentMethod.findFirst.mockResolvedValue(row());
      await expect(
        resolvePaymentMethodOrThrow(prisma as any, 'e-wallet', 'sr'),
      ).rejects.toThrow(`'E-Wallet'`);
    });

    it('resolves service-enabled rows for surface service', async () => {
      prisma.paymentMethod.findFirst.mockResolvedValue(
        row({ showInService: true }),
      );
      const out = await resolvePaymentMethodOrThrow(
        prisma as any,
        'qris',
        'service',
      );
      expect(out.code).toBe('e-wallet');
    });

    it('rejects service-disabled rows', async () => {
      prisma.paymentMethod.findFirst.mockResolvedValue(row());
      await expect(
        resolvePaymentMethodOrThrow(prisma as any, 'e-wallet', 'service'),
      ).rejects.toThrow('nonaktif untuk service');
    });

    it('falls back to the legacy set when the master table is missing', async () => {
      const err: any = new Error('relation "payment_methods" does not exist');
      prisma.paymentMethod.findFirst.mockRejectedValue(err);
      const out = await resolvePaymentMethodOrThrow(prisma as any, 'cash', 'pos');
      expect(out.code).toBe('cash');
    });

    it('fallback still rejects unknown codes', async () => {
      const err: any = new Error('relation "payment_methods" does not exist');
      prisma.paymentMethod.findFirst.mockRejectedValue(err);
      await expect(
        resolvePaymentMethodOrThrow(prisma as any, 'emas', 'pos'),
      ).rejects.toThrow(`'emas'`);
    });
  });

  describe('findAll where-clause', () => {
    it('default (no status) returns live rows only', async () => {
      await service.findAll({} as any);
      expect(prisma.paymentMethod.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            isActive: true,
            deletedAt: null,
          }),
        }),
      );
    });

    it("status='inactive' excludes soft-deleted rows", async () => {
      await service.findAll({ status: 'inactive' } as any);
      expect(prisma.paymentMethod.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            isActive: false,
            deletedAt: null,
          }),
        }),
      );
    });

    it("status='all' enforces deletedAt null without isActive filter", async () => {
      await service.findAll({ status: 'all' } as any);
      const where = prisma.paymentMethod.findMany.mock.calls[0][0].where;
      expect(where.deletedAt).toBeNull();
      expect(where.isActive).toBeUndefined();
    });

    it('includeInactive without status enforces deletedAt null', async () => {
      await service.findAll({ includeInactive: true } as any);
      const where = prisma.paymentMethod.findMany.mock.calls[0][0].where;
      expect(where.deletedAt).toBeNull();
      expect(where.isActive).toBeUndefined();
    });
  });

  describe('soft-delete guards', () => {
    it('returns 404 for missing or soft-deleted rows', async () => {
      prisma.paymentMethod.findFirst.mockResolvedValue(null);

      await expect(service.findById('gone')).rejects.toThrow(NotFoundException);
      await expect(
        service.update('gone', { name: 'X' } as any),
      ).rejects.toThrow(NotFoundException);
      await expect(service.delete('gone')).rejects.toThrow(NotFoundException);
      expect(prisma.paymentMethod.findFirst).toHaveBeenCalledWith({
        where: { id: 'gone', deletedAt: null },
      });
    });
  });

  describe('activeFor', () => {
    it("surface='pos' filters showInPos", async () => {
      await service.activeFor('pos');
      expect(prisma.paymentMethod.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            isActive: true,
            deletedAt: null,
            showInPos: true,
          }),
        }),
      );
    });

    it("surface='sr' filters showInSr", async () => {
      await service.activeFor('sr');
      expect(prisma.paymentMethod.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({ showInSr: true }),
        }),
      );
    });

    it("surface='service' filters showInService", async () => {
      await service.activeFor('service');
      expect(prisma.paymentMethod.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({ showInService: true }),
        }),
      );
    });
  });

  describe('system-row protection', () => {
    const sys = {
      id: 'sys',
      code: 'cash',
      name: 'Tunai',
      isSystem: true,
      isActive: true,
      showInPos: true,
      showInSr: true,
    };

    it('update on the cash row is rejected', async () => {
      prisma.paymentMethod.findFirst.mockResolvedValue(sys);
      await expect(
        service.update('sys', { name: 'Cash' } as any),
      ).rejects.toThrow('sistem');
      expect(prisma.paymentMethod.update).not.toHaveBeenCalled();
    });

    it('delete on the cash row is rejected', async () => {
      prisma.paymentMethod.findFirst.mockResolvedValue(sys);
      await expect(service.delete('sys')).rejects.toThrow('sistem');
      expect(prisma.paymentMethod.update).not.toHaveBeenCalled();
    });

    it('delete is blocked while payments reference the code', async () => {
      prisma.paymentMethod.findFirst.mockResolvedValue({
        ...sys,
        isSystem: false,
        code: 'transfer',
      });
      prisma.payment.count.mockResolvedValue(3);
      await expect(service.delete('x')).rejects.toThrow('masih dipakai');
      expect(prisma.paymentMethod.update).not.toHaveBeenCalled();
    });

    it('delete on an unreferenced row soft-deletes', async () => {
      prisma.paymentMethod.findFirst.mockResolvedValue({
        ...sys,
        isSystem: false,
        code: 'voucher',
      });
      await service.delete('x');
      expect(prisma.paymentMethod.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            isActive: false,
            deletedAt: expect.any(Date),
          }),
        }),
      );
    });
  });

  describe('create', () => {
    it('normalizes a legacy code before persisting', async () => {
      prisma.paymentMethod.findFirst.mockResolvedValue(null);
      prisma.paymentMethod.create.mockResolvedValue({ id: 'n' });
      await service.create({ name: 'E-Wallet', code: 'e_wallet' } as any);
      expect(prisma.paymentMethod.create).toHaveBeenCalledWith(
        expect.objectContaining({ data: expect.objectContaining({ code: 'e-wallet' }) }),
      );
    });

    it('rejects duplicate codes', async () => {
      prisma.paymentMethod.findFirst.mockResolvedValue({ id: 'old' });
      await expect(
        service.create({ name: 'Other', code: 'cash' } as any),
      ).rejects.toThrow('code already exists');
      expect(prisma.paymentMethod.findFirst).toHaveBeenCalledWith({
        where: { code: 'cash', deletedAt: null },
      });
    });
  });
});
