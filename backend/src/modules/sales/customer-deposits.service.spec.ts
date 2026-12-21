import { Test, TestingModule } from '@nestjs/testing';
import {
  BadRequestException,
  NotFoundException,
} from '@nestjs/common';
import { Decimal } from '@prisma/client/runtime/library';
import { PrismaService } from '../../shared/services/prisma.service';
import { CoaResolverService } from '../finance/services/coa-resolver.service';
import { JournalEntriesService } from '../finance/services/journal-entries.service';
import { CustomerDepositsService } from './customer-deposits.service';
import { CreateCustomerDepositDto } from './dto';

describe('CustomerDepositsService', () => {
  let service: CustomerDepositsService;
  let prisma: { [k: string]: any };
  let coaResolver: { resolve: jest.Mock; resolveSettlementAccount: jest.Mock };
  let journalEntriesService: { postAutoEntry: jest.Mock };

  const customer = {
    id: 'cust-1',
    name: 'Budi Santoso',
    depositBalance: new Decimal(750000),
  };

  beforeEach(async () => {
    prisma = {
      customer: { findUnique: jest.fn() },
      salesTransaction: { findUnique: jest.fn() },
      customerDeposit: { create: jest.fn(), findMany: jest.fn() },
      $transaction: jest.fn(),
    };

    coaResolver = {
      resolve: jest.fn(async (_tx: any, key: string) => ({ id: `coa-${key}` })),
      resolveSettlementAccount: jest.fn(async (_tx: any, opts: any) => ({
        id: `coa-settle-${opts.paymentMethod}`,
      })),
    };
    journalEntriesService = {
      postAutoEntry: jest.fn().mockResolvedValue({ id: 'je-1' }),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        CustomerDepositsService,
        { provide: PrismaService, useValue: prisma },
        { provide: CoaResolverService, useValue: coaResolver },
        { provide: JournalEntriesService, useValue: journalEntriesService },
      ],
    }).compile();

    service = module.get(CustomerDepositsService);
  });

  afterEach(() => jest.clearAllMocks());

  describe('createReturnDeposit', () => {
    const dto: CreateCustomerDepositDto = {
      customerId: 'cust-1',
      amount: 450000,
      type: 'return_credit',
      referenceId: 'trx-1',
      notes: 'Retur Penjualan',
    };

    let tx: any;

    beforeEach(() => {
      prisma.customer.findUnique.mockResolvedValue(customer);
      prisma.salesTransaction.findUnique.mockResolvedValue({ id: 'trx-1' });
      tx = {
        customerDeposit: {
          create: jest.fn().mockResolvedValue({ id: 'dep-1', amount: new Decimal(450000) }),
        },
        customer: {
          update: jest.fn().mockResolvedValue({ id: 'cust-1' }),
        },
      };
      prisma.$transaction.mockImplementation((cb: any) => cb(tx));
    });

    it('rejects non-return_credit type', async () => {
      await expect(
        service.createReturnDeposit({ ...dto, type: 'payment_used' as any }),
      ).rejects.toThrow(BadRequestException);
    });

    it('rejects unknown customer', async () => {
      prisma.customer.findUnique.mockResolvedValue(null);
      await expect(service.createReturnDeposit(dto)).rejects.toThrow(
        NotFoundException,
      );
    });

    it('rejects unknown reference transaction', async () => {
      prisma.salesTransaction.findUnique.mockResolvedValue(null);
      await expect(service.createReturnDeposit(dto)).rejects.toThrow(
        NotFoundException,
      );
    });

    it('credits balance WITHOUT voiding the source transaction (IGDERP-102 hardening)', async () => {
      const result = await service.createReturnDeposit(dto, 'user-1');

      expect(result).toEqual({ id: 'dep-1', amount: new Decimal(450000) });

      // The legacy auto-void is gone: no salesTransaction mutation on the tx.
      expect((tx as any).salesTransaction).toBeUndefined();
      expect(tx.customerDeposit.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          customerId: 'cust-1',
          amount: 450000,
          type: 'return_credit',
          referenceId: 'trx-1',
        }),
      });
      expect(tx.customer.update).toHaveBeenCalledWith({
        where: { id: 'cust-1' },
        data: { depositBalance: { increment: 450000 } },
      });
      // CoA Wave 2: atomic deposit-in journal inside the same tx.
      expect(coaResolver.resolveSettlementAccount).toHaveBeenCalledWith(tx, {
        branchId: null,
        line: 'SPP',
        paymentMethod: 'cash',
        explicitCoaId: null,
      });
      expect(coaResolver.resolve).toHaveBeenCalledWith(tx, 'DEPOSIT_SPP', {
        branchId: null,
      });
      expect(journalEntriesService.postAutoEntry).toHaveBeenCalledWith(
        tx,
        expect.objectContaining({
          referenceType: 'customer_deposit_in',
          referenceId: 'dep-1',
          createdBy: 'user-1',
          entryDate: expect.any(Date),
          lines: [
            expect.objectContaining({
              accountId: 'coa-settle-cash',
              debitAmount: 450000,
              creditAmount: 0,
            }),
            expect.objectContaining({
              accountId: 'coa-DEPOSIT_SPP',
              debitAmount: 0,
              creditAmount: 450000,
            }),
          ],
        }),
      );
    });

    it('posts SRV deposit-in with explicitCoaId and payment method', async () => {
      const result = await service.createReturnDeposit(
        { ...dto, branchId: 'branch-1', depositLine: 'SRV', paymentMethod: 'transfer', explicitCoaId: 'coa-explicit' } as any,
        'user-2',
      );

      expect(result.id).toBe('dep-1');
      expect(coaResolver.resolveSettlementAccount).toHaveBeenCalledWith(tx, {
        branchId: 'branch-1',
        line: 'SRV',
        paymentMethod: 'transfer',
        explicitCoaId: 'coa-explicit',
      });
      expect(coaResolver.resolve).toHaveBeenCalledWith(tx, 'DEPOSIT_SRV', {
        branchId: 'branch-1',
      });
      const input = journalEntriesService.postAutoEntry.mock.calls[0][1];
      expect(input.referenceType).toBe('customer_deposit_in');
      expect(input.createdBy).toBe('user-2');
      expect(input.lines[0]).toEqual(
        expect.objectContaining({
          accountId: 'coa-settle-transfer',
          debitAmount: 450000,
          branchId: 'branch-1',
        }),
      );
    });
  });

  describe('useDeposit', () => {
    it('rejects amount higher than balance', async () => {
      prisma.customer.findUnique.mockResolvedValue({
        ...customer,
        depositBalance: new Decimal(100000),
      });
      await expect(service.useDeposit('cust-1', 200000)).rejects.toThrow(
        BadRequestException,
      );
    });

    it('creates a negative ledger entry and decrements balance', async () => {
      prisma.customer.findUnique.mockResolvedValue(customer);
      const tx = {
        customerDeposit: {
          create: jest.fn().mockResolvedValue({ id: 'dep-2', amount: new Decimal(-750000) }),
        },
        customer: { update: jest.fn() },
      };
      prisma.$transaction.mockImplementation((cb: any) => cb(tx));

      const result = await service.useDeposit('cust-1', 750000, 'trx-2');

      expect(tx.customerDeposit.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          customerId: 'cust-1',
          amount: -750000,
          type: 'payment_used',
        }),
      });
      expect(tx.customer.update).toHaveBeenCalledWith({
        where: { id: 'cust-1' },
        data: { depositBalance: { decrement: 750000 } },
      });
      expect(result).toEqual({ id: 'dep-2', amount: new Decimal(-750000) });
      // Deposit usage during a sale/service is posted by the sale journal itself.
      expect(journalEntriesService.postAutoEntry).not.toHaveBeenCalled();
    });
  });

  describe('refundDeposit', () => {
    it('rejects amount higher than balance', async () => {
      prisma.customer.findUnique.mockResolvedValue({
        ...customer,
        depositBalance: new Decimal(100000),
      });
      await expect(service.refundDeposit('cust-1', 200000)).rejects.toThrow(
        BadRequestException,
      );
    });

    it('decrements balance with refund type', async () => {
      prisma.customer.findUnique.mockResolvedValue(customer);
      const tx = {
        customerDeposit: {
          create: jest.fn().mockResolvedValue({ id: 'dep-3', amount: new Decimal(-300000) }),
        },
        customer: { update: jest.fn() },
      };
      prisma.$transaction.mockImplementation((cb: any) => cb(tx));

      await service.refundDeposit('cust-1', 300000, 'refund tunai');

      expect(tx.customerDeposit.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          customerId: 'cust-1',
          amount: -300000,
          type: 'refund',
          notes: 'refund tunai',
        }),
      });
      // CoA Wave 2: atomic deposit-refund journal (DR deposit / CR Kas-Bank).
      expect(coaResolver.resolve).toHaveBeenCalledWith(tx, 'DEPOSIT_SPP', {
        branchId: null,
      });
      expect(coaResolver.resolveSettlementAccount).toHaveBeenCalledWith(tx, {
        branchId: null,
        line: 'SPP',
        paymentMethod: 'cash',
        explicitCoaId: null,
      });
      expect(journalEntriesService.postAutoEntry).toHaveBeenCalledWith(
        tx,
        expect.objectContaining({
          referenceType: 'customer_deposit_refund',
          referenceId: 'dep-3',
          createdBy: 'system',
          lines: [
            expect.objectContaining({
              accountId: 'coa-DEPOSIT_SPP',
              debitAmount: 300000,
              creditAmount: 0,
            }),
            expect.objectContaining({
              accountId: 'coa-settle-cash',
              debitAmount: 0,
              creditAmount: 300000,
            }),
          ],
        }),
      );
    });

    it('posts SRV refund with bank account and user id', async () => {
      prisma.customer.findUnique.mockResolvedValue(customer);
      const tx = {
        customerDeposit: {
          create: jest.fn().mockResolvedValue({
            id: 'dep-4',
            amount: new Decimal(-300000),
            createdAt: new Date('2026-12-20T00:00:00Z'),
          }),
        },
        customer: { update: jest.fn() },
      };
      prisma.$transaction.mockImplementation((cb: any) => cb(tx));

      await service.refundDeposit('cust-1', 300000, 'refund transfer', {
        branchId: 'branch-1',
        depositLine: 'SRV',
        paymentMethod: 'transfer',
        explicitCoaId: 'coa-bank',
        userId: 'user-3',
      });

      expect(coaResolver.resolve).toHaveBeenCalledWith(tx, 'DEPOSIT_SRV', {
        branchId: 'branch-1',
      });
      expect(coaResolver.resolveSettlementAccount).toHaveBeenCalledWith(tx, {
        branchId: 'branch-1',
        line: 'SRV',
        paymentMethod: 'transfer',
        explicitCoaId: 'coa-bank',
      });
      const input = journalEntriesService.postAutoEntry.mock.calls[0][1];
      expect(input.createdBy).toBe('user-3');
      expect(input.lines[1]).toEqual(
        expect.objectContaining({
          accountId: 'coa-settle-transfer',
          creditAmount: 300000,
          branchId: 'branch-1',
        }),
      );
    });
  });

  describe('getDepositBalance', () => {
    it('returns depositBalance as number', async () => {
      prisma.customer.findUnique.mockResolvedValue(customer);
      const balance = await service.getDepositBalance('cust-1');
      expect(balance).toBe(750000);
    });

    it('rejects unknown customer', async () => {
      prisma.customer.findUnique.mockResolvedValue(null);
      await expect(service.getDepositBalance('x')).rejects.toThrow(NotFoundException);
    });
  });

  describe('getDepositHistory', () => {
    it('rejects unknown customer', async () => {
      prisma.customer.findUnique.mockResolvedValue(null);
      await expect(service.getDepositHistory('x')).rejects.toThrow(NotFoundException);
    });

    it('returns newest-first entries with running balance and pagination', async () => {
      prisma.customer.findUnique.mockResolvedValue(customer);
      prisma.customerDeposit.findMany.mockResolvedValue([
        { id: 'd1', amount: new Decimal(110), type: 'return_credit', referenceId: null, notes: null, createdAt: new Date('2026-08-21T00:00:00Z') },
        { id: 'd2', amount: new Decimal(-10), type: 'payment_used', referenceId: 't1', notes: null, createdAt: new Date('2026-08-25T00:00:00Z') },
        { id: 'd3', amount: new Decimal(-100), type: 'payment_used', referenceId: 't2', notes: null, createdAt: new Date('2026-08-25T01:00:00Z') },
      ]);

      const result = await service.getDepositHistory('cust-1', { page: 1, limit: 10 });

      // newest first: d3 (balance 0) → d2 (balance 100) → d1 (balance 110)
      expect(result.data.map((d: any) => d.id)).toEqual(['d3', 'd2', 'd1']);
      expect(result.data[0].runningBalance).toBe(0);
      expect(result.data[1].runningBalance).toBe(100);
      expect(result.data[2].runningBalance).toBe(110);
      expect(result.meta).toEqual({ page: 1, limit: 10, total: 3, totalPages: 1 });
    });

    it('filters by direction but keeps ledger-derived running balances', async () => {
      prisma.customer.findUnique.mockResolvedValue(customer);
      prisma.customerDeposit.findMany.mockResolvedValue([
        { id: 'd1', amount: new Decimal(500000), type: 'return_credit', referenceId: null, notes: 'top up tunai', createdAt: new Date('2026-11-25T00:00:00Z') },
        { id: 'd2', amount: new Decimal(500000), type: 'return_credit', referenceId: null, notes: 'top up transfer', createdAt: new Date('2026-12-02T00:00:00Z') },
        { id: 'd3', amount: new Decimal(-250000), type: 'payment_used', referenceId: 'trx-9', notes: 'pemakaian deposit', createdAt: new Date('2026-12-05T00:00:00Z') },
      ]);

      const out = await service.getDepositHistory('cust-1', { page: 1, limit: 10, direction: 'out' });
      expect(out.data.map((d: any) => d.id)).toEqual(['d3']);
      // 500k + 500k - 250k = 750k true balance at that row, not -250k
      expect(out.data[0].runningBalance).toBe(750000);
      expect(out.meta.total).toBe(1);

      const masuk = await service.getDepositHistory('cust-1', { page: 1, limit: 10, direction: 'masuk' });
      expect(masuk.data.map((d: any) => d.id)).toEqual(['d2', 'd1']);
    });

    it('filters by search and inclusive date range', async () => {
      prisma.customer.findUnique.mockResolvedValue(customer);
      prisma.customerDeposit.findMany.mockResolvedValue([
        { id: 'd1', amount: new Decimal(500000), type: 'return_credit', referenceId: null, notes: 'top up tunai', createdAt: new Date('2026-11-25T10:00:00Z') },
        { id: 'd2', amount: new Decimal(500000), type: 'return_credit', referenceId: null, notes: 'top up transfer BCA', createdAt: new Date('2026-12-02T10:00:00Z') },
        { id: 'd3', amount: new Decimal(-250000), type: 'payment_used', referenceId: 'trx-9', notes: 'pemakaian deposit', createdAt: new Date('2026-12-05T10:00:00Z') },
      ]);

      const bySearch = await service.getDepositHistory('cust-1', { page: 1, limit: 10, search: 'BCA' });
      expect(bySearch.data.map((d: any) => d.id)).toEqual(['d2']);

      const byRange = await service.getDepositHistory('cust-1', {
        page: 1,
        limit: 10,
        dateFrom: '2026-12-01',
        dateTo: '2026-12-05',
      });
      expect(byRange.data.map((d: any) => d.id)).toEqual(['d3', 'd2']);

      // invalid dates are ignored, not fatal
      const invalid = await service.getDepositHistory('cust-1', {
        page: 1,
        limit: 10,
        dateFrom: 'bukan-tanggal',
      });
      expect(invalid.meta.total).toBe(3);
    });
  });
});
