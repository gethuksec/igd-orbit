import { Test, TestingModule } from '@nestjs/testing';
import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { Decimal } from '@prisma/client/runtime/library';
import { PrismaService } from '../../shared/services/prisma.service';
import { CoaResolverService } from '../finance/services/coa-resolver.service';
import { JournalEntriesService } from '../finance/services/journal-entries.service';
import { SalesReturnsService, CENTRAL_BAD_WAREHOUSE_ID } from './sales-returns.service';
import { CreateSalesReturnDto } from './dto';

describe('SalesReturnsService', () => {
  let service: SalesReturnsService;
  let prisma: { [k: string]: any };
  let coaResolver: { resolve: jest.Mock; resolveSettlementAccount: jest.Mock };
  let journalEntriesService: { postAutoEntry: jest.Mock };

  const superadminUser = {
    id: 'user-sa',
    userBranches: [{ role: { code: 'SUPERADMIN' } }],
  };
  const staffUser = {
    id: 'user-staff',
    userBranches: [{ role: { code: 'CS' } }],
  };

  const completedTransaction = {
    id: 'trx-1',
    transactionNumber: 'TRX-20260825-000142',
    status: 'completed',
    branchId: 'branch-1',
    customerId: 'cust-1',
    total: new Decimal(1250000),
    paymentStatus: 'paid',
    items: [
      {
        productId: 'prod-1',
        quantity: new Decimal(2),
        batchNumber: null,
        serialNumber: null,
      },
    ],
    customer: { id: 'cust-1', name: 'Budi Santoso' },
    payments: [{ id: 'pay-1', status: 'completed' }],
  };

  const badWarehouse = {
    id: CENTRAL_BAD_WAREHOUSE_ID,
    code: 'CENTRAL-BAD',
    type: 'BAD',
    scope: 'SYSTEM',
  };

  const dto: CreateSalesReturnDto = {
    transactionId: 'trx-1',
    reason: 'barang cacat (retak)',
    settlementType: 'cash',
  };

  const createdRetur = {
    id: 'retur-1',
    returnNumber: 'RET-20260825-000001',
    transactionId: 'trx-1',
    branchId: 'branch-1',
    customerId: 'cust-1',
    processedBy: 'user-sa',
    reason: dto.reason,
    settlementType: 'cash',
    coaId: null,
    refundAmount: new Decimal(1250000),
  };

  const txMock = () => ({
    salesReturn: {
      create: jest.fn().mockResolvedValue(createdRetur),
      findUniqueOrThrow: jest.fn().mockResolvedValue(createdRetur),
    },
    salesTransaction: {
      update: jest.fn().mockResolvedValue({ id: 'trx-1' }),
    },
    payment: {
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
    },
    warehouse: {
      findUnique: jest.fn().mockResolvedValue(badWarehouse),
    },
    stockOpname: { findFirst: jest.fn().mockResolvedValue(null) },
    productStock: {
      findUnique: jest.fn().mockResolvedValue(null),
      upsert: jest.fn().mockResolvedValue({ id: 'ps-bad' }),
    },
    stockMovement: {
      create: jest.fn().mockResolvedValue({ id: 'sm-1' }),
    },
  });

  beforeEach(async () => {
    prisma = {
      user: { findUnique: jest.fn() },
      salesTransaction: { findUnique: jest.fn() },
      // IGDERP-388: cash-refund method validation against the master.
      paymentMethod: { findFirst: jest.fn() },
      salesReturn: {
        create: jest.fn(),
        findUniqueOrThrow: jest.fn(),
        findUnique: jest.fn(),
        findFirst: jest.fn(),
        findMany: jest.fn(),
        count: jest.fn(),
      },
      warehouse: { findUnique: jest.fn() },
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
        SalesReturnsService,
        { provide: PrismaService, useValue: prisma },
        { provide: CoaResolverService, useValue: coaResolver },
        { provide: JournalEntriesService, useValue: journalEntriesService },
      ],
    }).compile();

    service = module.get(SalesReturnsService);
  });

  afterEach(() => jest.clearAllMocks());

  describe('create', () => {
    it('rejects non-SUPERADMIN users (v1 permission)', async () => {
      prisma.user.findUnique.mockResolvedValue(staffUser);
      await expect(service.create(dto, 'user-staff')).rejects.toThrow(
        ForbiddenException,
      );
      expect(prisma.salesTransaction.findUnique).not.toHaveBeenCalled();
    });

    it('rejects when transaction is not found', async () => {
      prisma.user.findUnique.mockResolvedValue(superadminUser);
      prisma.salesTransaction.findUnique.mockResolvedValue(null);
      await expect(service.create(dto, 'user-sa')).rejects.toThrow(
        NotFoundException,
      );
    });

    it('rejects when transaction is not completed (incl. already returned)', async () => {
      prisma.user.findUnique.mockResolvedValue(superadminUser);
      prisma.salesTransaction.findUnique.mockResolvedValue({
        ...completedTransaction,
        status: 'retur',
      });
      await expect(service.create(dto, 'user-sa')).rejects.toThrow(
        BadRequestException,
      );
    });

    it('creates retur, flips status, refunds payments, books stock into BAD warehouse (cash)', async () => {
      prisma.user.findUnique.mockResolvedValue(superadminUser);
      prisma.salesTransaction.findUnique.mockResolvedValue(completedTransaction);
      prisma.salesReturn.findUniqueOrThrow.mockResolvedValue(createdRetur);
      const tx = txMock();
      prisma.$transaction.mockImplementation((cb: any) => cb(tx));

      const result = await service.create(dto, 'user-sa');

      expect(result).toEqual(createdRetur);
      expect(tx.salesReturn.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          transactionId: 'trx-1',
          settlementType: 'cash',
          reason: dto.reason,
          refundAmount: new Decimal(1250000),
        }),
      });
      expect(tx.salesTransaction.update).toHaveBeenCalledWith({
        where: { id: 'trx-1' },
        data: expect.objectContaining({ status: 'retur', paymentStatus: 'refunded' }),
      });
      expect(tx.payment.updateMany).toHaveBeenCalledWith({
        where: { transactionId: 'trx-1' },
        data: { status: 'refunded' },
      });
      expect(tx.productStock.upsert).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            productId_warehouseId: {
              productId: 'prod-1',
              warehouseId: CENTRAL_BAD_WAREHOUSE_ID,
            },
          },
        }),
      );
      expect(tx.stockMovement.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          productId: 'prod-1',
          warehouseId: CENTRAL_BAD_WAREHOUSE_ID,
          movementType: 'IN',
          referenceType: 'SALES_RETURN',
          referenceId: 'retur-1',
          quantityChange: new Decimal(2),
        }),
      });
      // CoA Wave 2: balanced sales-return journal posted inside the same tx.
      expect(coaResolver.resolve).toHaveBeenCalledWith(tx, 'SALES_RETURN_SPP', {
        branchId: 'branch-1',
      });
      expect(coaResolver.resolveSettlementAccount).toHaveBeenCalledWith(tx, {
        branchId: 'branch-1',
        line: 'SPP',
        paymentMethod: 'cash',
      });
      expect(journalEntriesService.postAutoEntry).toHaveBeenCalledWith(
        tx,
        expect.objectContaining({
          referenceType: 'sales_return',
          referenceId: 'retur-1',
          createdBy: 'user-sa',
          entryDate: expect.any(Date),
          lines: [
            expect.objectContaining({
              accountId: 'coa-SALES_RETURN_SPP',
              debitAmount: 1250000,
              creditAmount: 0,
              branchId: 'branch-1',
            }),
            expect.objectContaining({
              accountId: 'coa-settle-cash',
              debitAmount: 0,
              creditAmount: 1250000,
              branchId: 'branch-1',
            }),
          ],
        }),
      );
    });

    it('splits tax to PPN_OUT and books INVENTORY/COGS for restocked cost', async () => {
      prisma.user.findUnique.mockResolvedValue(superadminUser);
      prisma.salesTransaction.findUnique.mockResolvedValue({
        ...completedTransaction,
        taxAmount: new Decimal(100000),
        items: [
          {
            productId: 'prod-1',
            quantity: new Decimal(2),
            batchNumber: null,
            serialNumber: null,
            product: { costPrice: new Decimal(75000) },
          },
        ],
      });
      prisma.salesReturn.findUniqueOrThrow.mockResolvedValue(createdRetur);
      const tx = txMock();
      prisma.$transaction.mockImplementation((cb: any) => cb(tx));

      await service.create(dto, 'user-sa');

      const input = journalEntriesService.postAutoEntry.mock.calls[0][1];
      expect(input.lines).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            accountId: 'coa-SALES_RETURN_SPP',
            debitAmount: 1150000,
            creditAmount: 0,
          }),
          expect.objectContaining({
            accountId: 'coa-PPN_OUT',
            debitAmount: 100000,
            creditAmount: 0,
          }),
          expect.objectContaining({
            accountId: 'coa-settle-cash',
            debitAmount: 0,
            creditAmount: 1250000,
          }),
          expect.objectContaining({
            accountId: 'coa-INVENTORY',
            debitAmount: 150000,
            creditAmount: 0,
          }),
          expect.objectContaining({
            accountId: 'coa-COGS',
            debitAmount: 0,
            creditAmount: 150000,
          }),
        ]),
      );
    });

    it('uses explicit coaId, DEPOSIT_SPP, or AR for the refund credit account', async () => {
      prisma.user.findUnique.mockResolvedValue(superadminUser);
      prisma.salesTransaction.findUnique.mockResolvedValue(completedTransaction);
      const explicitTx = txMock();
      explicitTx.salesReturn.create.mockResolvedValue({
        ...createdRetur,
        coaId: 'coa-explicit',
      });
      prisma.$transaction.mockImplementation((cb: any) => cb(explicitTx));
      await service.create({ ...dto, coaId: 'coa-explicit' }, 'user-sa');
      expect(coaResolver.resolve).toHaveBeenCalledWith(
        explicitTx,
        'SALES_RETURN_SPP',
        { branchId: 'branch-1', explicitCoaId: 'coa-explicit' },
      );

      coaResolver.resolve.mockClear();
      prisma.paymentMethod.findFirst
        .mockResolvedValueOnce({ code: 'deposit', name: 'Deposit', isActive: true, showInSr: true })
        .mockResolvedValueOnce({ code: 'credit', name: 'Kredit', isActive: true, showInSr: true });
      const depositTx = txMock();
      depositTx.salesReturn.create.mockResolvedValue({
        ...createdRetur,
        refundMethod: 'deposit',
      });
      prisma.$transaction.mockImplementation((cb: any) => cb(depositTx));
      await service.create(
        { ...dto, settlementType: 'cash', refundMethod: 'deposit' },
        'user-sa',
      );
      expect(prisma.paymentMethod.findFirst).toHaveBeenCalled();
      expect(coaResolver.resolve).toHaveBeenCalledWith(depositTx, 'DEPOSIT_SPP', {
        branchId: 'branch-1',
      });

      coaResolver.resolve.mockClear();
      const creditTx = txMock();
      creditTx.salesReturn.create.mockResolvedValue({
        ...createdRetur,
        refundMethod: 'credit',
      });
      prisma.$transaction.mockImplementation((cb: any) => cb(creditTx));
      await service.create(
        { ...dto, settlementType: 'cash', refundMethod: 'credit' },
        'user-sa',
      );
      expect(coaResolver.resolve).toHaveBeenCalledWith(creditTx, 'AR', {
        branchId: 'branch-1',
      });
    });

    it('does not refund payments for exchange settlement', async () => {
      prisma.user.findUnique.mockResolvedValue(superadminUser);
      prisma.salesTransaction.findUnique.mockResolvedValue(completedTransaction);
      prisma.salesReturn.findUniqueOrThrow.mockResolvedValue(createdRetur);
      const tx = txMock();
      prisma.$transaction.mockImplementation((cb: any) => cb(tx));

      await service.create({ ...dto, settlementType: 'exchange' }, 'user-sa');

      expect(tx.salesTransaction.update).toHaveBeenCalledWith({
        where: { id: 'trx-1' },
        data: expect.objectContaining({
          status: 'retur',
          paymentStatus: 'paid',
        }),
      });
      expect(tx.payment.updateMany).not.toHaveBeenCalled();
    });

    it('throws when Central BAD warehouse is not configured', async () => {
      prisma.user.findUnique.mockResolvedValue(superadminUser);
      prisma.salesTransaction.findUnique.mockResolvedValue(completedTransaction);
      prisma.$transaction.mockImplementation(async (cb: any) => {
        const tx = txMock();
        tx.warehouse.findUnique.mockResolvedValue(null);
        return cb(tx);
      });
      await expect(service.create(dto, 'user-sa')).rejects.toThrow(
        BadRequestException,
      );
    });

    it('stores the canonical refund method for cash settlements (IGDERP-388)', async () => {
      prisma.user.findUnique.mockResolvedValue(superadminUser);
      prisma.salesTransaction.findUnique.mockResolvedValue(completedTransaction);
      prisma.paymentMethod.findFirst.mockResolvedValue({
        code: 'transfer',
        name: 'Transfer',
        isActive: true,
        showInSr: true,
      });
      const tx = txMock();
      prisma.$transaction.mockImplementation((cb: any) => cb(tx));

      await service.create(
        { ...dto, settlementType: 'cash', refundMethod: 'Transfer' },
        'user-sa',
      );

      expect(prisma.paymentMethod.findFirst).toHaveBeenCalledWith(
        expect.objectContaining({ where: { code: 'transfer', deletedAt: null } }),
      );
      expect(tx.salesReturn.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          settlementType: 'cash',
          refundMethod: 'transfer',
        }),
      });
    });

    it('rejects an SR-disabled refund method quoting it (IGDERP-388)', async () => {
      prisma.user.findUnique.mockResolvedValue(superadminUser);
      prisma.salesTransaction.findUnique.mockResolvedValue(completedTransaction);
      prisma.paymentMethod.findFirst.mockResolvedValue({
        code: 'e-wallet',
        name: 'E-Wallet',
        isActive: true,
        showInSr: false,
      });

      await expect(
        service.create(
          { ...dto, settlementType: 'cash', refundMethod: 'e-wallet' },
          'user-sa',
        ),
      ).rejects.toThrow(`'E-Wallet'`);
      expect(prisma.$transaction).not.toHaveBeenCalled();
    });

    it('leaves refundMethod null for legacy cash returns without one (IGDERP-388)', async () => {
      prisma.user.findUnique.mockResolvedValue(superadminUser);
      prisma.salesTransaction.findUnique.mockResolvedValue(completedTransaction);
      const tx = txMock();
      prisma.$transaction.mockImplementation((cb: any) => cb(tx));

      await service.create(dto, 'user-sa');

      expect(prisma.paymentMethod.findFirst).not.toHaveBeenCalled();
      expect(tx.salesReturn.create).toHaveBeenCalledWith({
        data: expect.objectContaining({ refundMethod: null }),
      });
    });
  });

  describe('findAll', () => {
    it('returns paginated list and applies search', async () => {
      prisma.salesReturn.findMany.mockResolvedValue([{ id: 'retur-1' }]);
      prisma.salesReturn.count.mockResolvedValue(1);

      const result = await service.findAll({ page: 1, limit: 20, search: 'cacat' });

      expect(result.meta).toEqual({ page: 1, limit: 20, total: 1, totalPages: 1 });
      expect(prisma.salesReturn.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({ AND: expect.any(Object) }),
        }),
      );
    });
  });

  describe('findOne', () => {
    it('throws NotFound when missing', async () => {
      prisma.salesReturn.findUnique.mockResolvedValue(null);
      await expect(service.findOne('nope')).rejects.toThrow(NotFoundException);
    });

    it('returns retur with transaction detail', async () => {
      prisma.salesReturn.findUnique.mockResolvedValue({ id: 'retur-1' });
      const result = await service.findOne('retur-1');
      expect(result).toEqual({ id: 'retur-1' });
      expect(prisma.salesReturn.findUnique).toHaveBeenCalledWith({
        where: { id: 'retur-1' },
        include: expect.objectContaining({ transaction: expect.any(Object) }),
      });
    });
  });

  describe('findByTransaction', () => {
    it('looks up first retur for a transaction', async () => {
      prisma.salesReturn.findFirst.mockResolvedValue(createdRetur);
      const result = await service.findByTransaction('trx-1');
      expect(result).toEqual(createdRetur);
      expect(prisma.salesReturn.findFirst).toHaveBeenCalledWith(
        expect.objectContaining({ where: { transactionId: 'trx-1' } }),
      );
    });
  });
});
