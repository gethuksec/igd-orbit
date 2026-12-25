import { Test, TestingModule } from '@nestjs/testing';
import { BadRequestException } from '@nestjs/common';
import { PrismaService } from '../../../shared/services/prisma.service';
import { JournalEntriesService } from '../../finance/services/journal-entries.service';
import { CoaResolverService } from '../../finance/services/coa-resolver.service';
import { ApService } from './ap.service';

describe('ApService — transfer outlet / returns / reversed payments', () => {
  let service: ApService;
  let prisma: any;
  let journalEntriesService: any;
  let coaResolver: any;

  const makePo = (overrides: any = {}) => ({
    id: 'po-1',
    poNumber: 'PO-20261225-000001',
    status: 'received',
    invoiceNumber: 'INV-001',
    orderDate: new Date('2026-12-01'),
    dueDate: new Date('2026-12-31'),
    paymentTerms: 'Net 30',
    branchId: 'branch-1',
    supplier: { id: 'sup-1', name: 'Supplier A', supplierCode: 'S1' },
    branch: { id: 'branch-1', code: 'B1', name: 'Branch 1' },
    totalAmount: 1000,
    isTransferOutlet: false,
    sourceSalesTransactionId: null,
    ...overrides,
  });

  beforeEach(async () => {
    prisma = {
      purchaseOrder: { findMany: jest.fn(), findUnique: jest.fn() },
      journalEntry: { findMany: jest.fn() },
      purchaseReturn: { findMany: jest.fn() },
      $transaction: jest.fn(async (cb: any) => cb(prisma)),
    };
    journalEntriesService = {
      postAutoEntry: jest.fn().mockResolvedValue({ id: 'je-1' }),
    };
    coaResolver = {
      resolve: jest.fn().mockResolvedValue({ id: 'coa-1' }),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        ApService,
        { provide: PrismaService, useValue: prisma },
        { provide: JournalEntriesService, useValue: journalEntriesService },
        { provide: CoaResolverService, useValue: coaResolver },
      ],
    }).compile();
    service = module.get(ApService);
  });

  it('ignores reversed ap_payment journals in list()', async () => {
    prisma.purchaseOrder.findMany.mockResolvedValue([makePo()]);
    prisma.journalEntry.findMany.mockResolvedValue([
      {
        referenceId: 'po-1:pay-1',
        status: 'posted',
        lines: [{ debitAmount: 200 }],
      },
    ]);
    prisma.purchaseReturn.findMany.mockResolvedValue([]);

    const result = await service.list();

    expect(prisma.journalEntry.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          referenceType: 'ap_payment',
          status: { not: 'reversed' },
        }),
      }),
    );
    expect(result.data[0].paid).toBe(200);
    expect(result.data[0].remaining).toBe(800);
  });

  it('reduces remaining AP by completed purchase returns only', async () => {
    prisma.purchaseOrder.findMany.mockResolvedValue([makePo()]);
    prisma.journalEntry.findMany.mockResolvedValue([
      {
        referenceId: 'po-1:pay-1',
        status: 'posted',
        lines: [{ debitAmount: 200 }],
      },
    ]);
    prisma.purchaseReturn.findMany.mockResolvedValue([
      { purchaseOrderId: 'po-1', totalValue: 300 },
    ]);

    const result = await service.list();

    expect(prisma.purchaseReturn.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          status: 'completed',
          purchaseOrderId: { in: ['po-1'] },
        },
      }),
    );
    const row = result.data[0];
    expect(row.total).toBe(1000);
    expect(row.returnedAmount).toBe(300);
    expect(row.netTotal).toBe(700);
    expect(row.paid).toBe(200);
    expect(row.remaining).toBe(500);
    expect(row.status).toBe('partial');
  });

  it('filters purchase orders by branchId unless "all"', async () => {
    prisma.purchaseOrder.findMany.mockResolvedValue([]);
    prisma.journalEntry.findMany.mockResolvedValue([]);

    await service.list({ branchId: 'branch-1' });
    expect(prisma.purchaseOrder.findMany).toHaveBeenLastCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ branchId: 'branch-1' }),
      }),
    );

    await service.list({ branchId: 'all' });
    const lastWhere =
      prisma.purchaseOrder.findMany.mock.calls.at(-1)[0].where;
    expect(lastWhere.branchId).toBeUndefined();
  });

  it('exposes isTransferOutlet metadata on AP rows', async () => {
    prisma.purchaseOrder.findMany.mockResolvedValue([
      makePo({ isTransferOutlet: true, sourceSalesTransactionId: 'stx-1' }),
    ]);
    prisma.journalEntry.findMany.mockResolvedValue([]);
    prisma.purchaseReturn.findMany.mockResolvedValue([]);

    const result = await service.list();

    expect(result.data[0].isTransferOutlet).toBe(true);
    expect(result.data[0].sourceSalesTransactionId).toBe('stx-1');
  });

  it('recordPayment uses net total after returns and ignores reversed journals', async () => {
    prisma.purchaseOrder.findUnique.mockResolvedValue(makePo());
    prisma.purchaseReturn.findMany.mockResolvedValue([{ totalValue: 300 }]);
    prisma.journalEntry.findMany.mockResolvedValue([
      {
        referenceId: 'po-1:pay-1',
        status: 'posted',
        lines: [{ debitAmount: 200 }],
      },
    ]);

    await expect(
      service.recordPayment('po-1', { amount: 501 } as any, 'user-1'),
    ).rejects.toThrow(BadRequestException);

    const result = await service.recordPayment(
      'po-1',
      { amount: 400 } as any,
      'user-1',
    );

    expect(prisma.journalEntry.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          referenceType: 'ap_payment',
          status: { not: 'reversed' },
        }),
      }),
    );
    expect(result.netTotal).toBe(700);
    expect(result.remaining).toBe(100);
    expect(result.status).toBe('partial');
  });
});
