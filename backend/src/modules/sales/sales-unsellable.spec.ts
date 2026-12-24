import { Test, TestingModule } from '@nestjs/testing';
import { BadRequestException } from '@nestjs/common';
import { PrismaService } from '../../shared/services/prisma.service';
import { CustomersService } from '../customers/customers.service';
import { CustomerDepositsService } from './customer-deposits.service';
import { JournalEntriesService } from '../finance/services/journal-entries.service';
import { SalesTransactionsService } from './sales-transactions.service';

/**
 * -B unsellable guard (IGDERP-326 R2 acceptance: no -B code can be sold).
 * Sales already require an outlet GOOD warehouse — a BAD/system warehouse
 * (the only place -B racks live) is rejected before any stock moves.
 */
describe('SalesTransactionsService — -B unsellable guard (IGDERP-326)', () => {
  let service: SalesTransactionsService;
  let prisma: any;

  beforeEach(async () => {
    prisma = {
      branch: { findUnique: jest.fn().mockResolvedValue({ id: 'branch-1' }) },
      warehouse: { findUnique: jest.fn() },
      product: { findMany: jest.fn() },
      // IGDERP-388: sale create validates the method before warehouse checks.
      paymentMethod: {
        findFirst: jest
          .fn()
          .mockResolvedValue({ code: 'cash', name: 'Tunai', isActive: true, showInPos: true }),
      },
      $transaction: jest.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        SalesTransactionsService,
        { provide: PrismaService, useValue: prisma },
        { provide: CustomersService, useValue: {} },
        { provide: CustomerDepositsService, useValue: {} },
        { provide: JournalEntriesService, useValue: {} },
      ],
    }).compile();

    // Replace Nest-injected services with plain-object mocks.
    service = module.get(SalesTransactionsService);
    (service as any).customersService = {};
    (service as any).customerDepositsService = {};
    (service as any).journalEntriesService = {};
  });

  it('rejects a NON_SALES branch', async () => {
    prisma.branch.findUnique.mockResolvedValue({
      id: 'branch-1',
      isActive: true,
      type: 'NON_SALES',
    });

    await expect(
      service.create(
        {
          payment: { method: 'cash' },
          items: [{ productId: 'p1', quantity: 1 }],
        } as any,
        'user-1',
        'branch-1',
      ),
    ).rejects.toThrow(
      'Cabang non-sales atau tidak aktif tidak dapat digunakan untuk transaksi penjualan',
    );
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('rejects an inactive branch', async () => {
    prisma.branch.findUnique.mockResolvedValue({
      id: 'branch-1',
      isActive: false,
      type: 'SALES',
    });

    await expect(
      service.create(
        {
          payment: { method: 'cash' },
          items: [{ productId: 'p1', quantity: 1 }],
        } as any,
        'user-1',
        'branch-1',
      ),
    ).rejects.toThrow(
      'Cabang non-sales atau tidak aktif tidak dapat digunakan untuk transaksi penjualan',
    );
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('rejects an explicit BAD central warehouse (home of -B racks)', async () => {
    prisma.warehouse.findUnique.mockResolvedValue({
      id: 'wh-bad',
      type: 'BAD',
      scope: 'SYSTEM',
      outletId: null,
      isActive: true,
    });

    await expect(
      service.create(
        {
          warehouseId: 'wh-bad',
          payment: { method: 'cash' },
          items: [{ productId: 'p1', quantity: 1 }],
        } as any,
        'user-1',
        'branch-1',
      ),
    ).rejects.toThrow(BadRequestException);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('rejects the central GOOD warehouse (outlet mismatch — no central sale)', async () => {
    prisma.warehouse.findUnique.mockResolvedValue({
      id: 'wh-central-good',
      type: 'GOOD',
      scope: 'SYSTEM',
      outletId: null,
      isActive: true,
    });

    await expect(
      service.create(
        {
          warehouseId: 'wh-central-good',
          payment: { method: 'cash' },
          items: [{ productId: 'p1', quantity: 1 }],
        } as any,
        'user-1',
        'branch-1',
      ),
    ).rejects.toThrow(BadRequestException);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });
});
