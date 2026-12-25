import { BadRequestException } from '@nestjs/common';
import { PosService } from './pos.service';
import { CoaResolverService } from '../finance/services/coa-resolver.service';
import { JournalEntriesService } from '../finance/services/journal-entries.service';

const UUID = (s: string) => s;

describe('PosService.createTransaction atomic CoA posting', () => {
  const branchId = UUID('11111111-1111-4111-8111-111111111111');
  const warehouseId = UUID('22222222-2222-4222-8222-222222222222');
  const productId = UUID('33333333-3333-4333-8333-333333333333');
  const transactionDate = new Date('2026-12-20T10:00:00.000Z');
  const expeditionId = UUID('44444444-4444-4444-8444-444444444444');

  const accounts = new Map<string, any>([
    ['coa-ar', { id: 'coa-ar', code: '1103-001', isActive: true, isHeader: false }],
    ['coa-cash-spp', { id: 'coa-cash-spp', code: '1101-002', isActive: true, isHeader: false }],
    ['coa-bank-spp', { id: 'coa-bank-spp', code: '1102-002', isActive: true, isHeader: false }],
    ['coa-deposit-spp', { id: 'coa-deposit-spp', code: '2100-002', isActive: true, isHeader: false }],
    ['coa-revenue', { id: 'coa-revenue', code: '4100-001', isActive: true, isHeader: false }],
    ['coa-discount', { id: 'coa-discount', code: '4100-005', isActive: true, isHeader: false }],
    ['coa-ppn', { id: 'coa-ppn', code: '2100-004', isActive: true, isHeader: false }],
    ['coa-cogs', { id: 'coa-cogs', code: '5100-001', isActive: true, isHeader: false }],
    ['coa-inventory', { id: 'coa-inventory', code: '1104-001', isActive: true, isHeader: false }],
    ['coa-shipping', { id: 'coa-shipping', code: '8100-002', isActive: true, isHeader: false }],
  ]);

  const mappings = new Map<string, string>([
    ['AR', 'coa-ar'],
    ['CASH_SPP', 'coa-cash-spp'],
    ['BANK_SPP', 'coa-bank-spp'],
    ['DEPOSIT_SPP', 'coa-deposit-spp'],
    ['SALES_REVENUE_SPP', 'coa-revenue'],
    ['SALES_DISCOUNT', 'coa-discount'],
    ['PPN_OUT', 'coa-ppn'],
    ['COGS', 'coa-cogs'],
    ['INVENTORY', 'coa-inventory'],
    ['SALES_SHIPPING', 'coa-shipping'],
  ]);

  let service: PosService;
  let prisma: any;
  let tx: any;
  let mandatoryRules: any;
  let costing: any;
  let product: any;

  const dto = (over: Record<string, any> = {}) => ({
    branchId,
    warehouseId,
    items: [{ productId, quantity: 2, unitPrice: 50000 }],
    taxPercentage: 0,
    payment: { method: 'cash', amount: 100000 },
    ...over,
  });

  const journalData = () => {
    const calls = tx.journalEntry.create.mock.calls;
    return calls[calls.length - 1][0].data;
  };

  const lineFor = (data: any, accountId: string) =>
    data.lines.create.find((line: any) => line.accountId === accountId);

  const amountOf = (value: any) => Number(String(value));

  const expectBalanced = (data: any) => {
    const debit = data.lines.create.reduce(
      (sum: number, line: any) => sum + amountOf(line.debitAmount),
      0,
    );
    const credit = data.lines.create.reduce(
      (sum: number, line: any) => sum + amountOf(line.creditAmount),
      0,
    );
    expect(Number(debit.toFixed(2))).toBe(Number(credit.toFixed(2)));
    expect(data.status).toBe('posted');
    expect(data.entryType).toBe('auto');
    expect(data.referenceType).toBe('pos_sale');
    expect(data.referenceId).toBe('tx-1');
    expect(data.createdBy).toBe('user-1');
    for (const line of data.lines.create) {
      expect(line.branchId).toBe(branchId);
    }
  };

  beforeEach(() => {
    product = {
      id: productId,
      name: 'Produk A',
      sku: 'SKU-A',
      costPrice: 0,
      productStocks: [
        {
          id: 'stock-1',
          quantityAvailable: { toNumber: () => 10 },
          warehouseId,
          branchId,
        },
      ],
    };

    tx = {
      salesTransaction: { create: jest.fn(), findUnique: jest.fn() },
      productStock: { update: jest.fn() },
      stockMovement: { create: jest.fn() },
      payment: { create: jest.fn() },
      stockOpname: { findMany: jest.fn().mockResolvedValue([]) },
      opnameMovement: { createMany: jest.fn() },
      coaMapping: {
        findFirst: jest.fn(async ({ where }: any) => {
          const coaId = mappings.get(where.mappingKey);
          return coaId ? { mappingKey: where.mappingKey, scopeKey: where.scopeKey, coaId } : null;
        }),
      },
      chartOfAccount: {
        findFirst: jest.fn(async ({ where }: any) => {
          for (const account of accounts.values()) {
            if (where.id !== undefined && account.id !== where.id) continue;
            if (where.code !== undefined && account.code !== where.code) continue;
            if (where.isActive !== undefined && account.isActive !== where.isActive) continue;
            if (where.isHeader !== undefined && account.isHeader !== where.isHeader) continue;
            return account;
          }
          return null;
        }),
        findMany: jest.fn(async ({ where }: any) => {
          const ids: string[] = where?.id?.in ?? [];
          return [...new Set(ids)]
            .map((id) => accounts.get(id))
            .filter((account) => account && account.isActive);
        }),
      },
      journalEntry: {
        findFirst: jest.fn().mockResolvedValue(null),
        findUnique: jest.fn().mockResolvedValue(null),
        create: jest.fn(async ({ data }: any) => ({
          id: 'je-1',
          ...data,
          lines: data.lines.create.map((line: any, index: number) => ({
            id: `line-${index}`,
            ...line,
          })),
        })),
      },
    };

    prisma = {
      salesTransaction: { findUnique: jest.fn().mockResolvedValue(null) },
      warehouse: { findUnique: jest.fn(), findFirst: jest.fn() },
      product: { findMany: jest.fn(async () => [product]) },
      stockOpname: { findFirst: jest.fn().mockResolvedValue(null) },
      expedition: { findFirst: jest.fn().mockResolvedValue({ id: expeditionId }) },
      paymentMethod: {
        findFirst: jest.fn(async ({ where }: any) => ({
          code: where.code,
          name: where.code,
          isActive: true,
          showInPos: true,
        })),
      },
      $transaction: jest.fn((fn: any) => fn(tx)),
    };

    mandatoryRules = {
      resolveForRequest: jest.fn(),
      assertPosCapabilities: jest.fn(),
      assertTermChoice: jest.fn().mockResolvedValue({
        id: 'term-cash',
        name: 'Tunai',
        isSystem: true,
        days: 0,
      }),
    };
    costing = { consumeFifo: jest.fn() };

    service = new PosService(
      prisma,
      mandatoryRules,
      new CoaResolverService(),
      new JournalEntriesService(prisma),
      costing,
    );

    prisma.warehouse.findUnique.mockResolvedValue({
      id: warehouseId,
      isActive: true,
      type: 'GOOD',
      outletId: branchId,
      showOnPos: true,
    });
    tx.salesTransaction.create.mockResolvedValue({
      id: 'tx-1',
      transactionNumber: 'TRX-1',
      transactionDate,
    });
    tx.productStock.update.mockResolvedValue({});
    tx.stockMovement.create.mockResolvedValue({});
    tx.payment.create.mockResolvedValue({});
  });

  it('posts balanced cash journal capped at net total (ignores overpay/change)', async () => {
    await service.createTransaction(
      dto({ payment: { method: 'cash', amount: 150000 } }),
      'user-1',
      ['SUPERADMIN'],
    );

    const data = journalData();
    expectBalanced(data);
    expect(data.entryDate).toBe(transactionDate);
    expect(amountOf(lineFor(data, 'coa-cash-spp').debitAmount)).toBe(100000);
    expect(amountOf(lineFor(data, 'coa-revenue').creditAmount)).toBe(100000);
    expect(data.lines.create).toHaveLength(2);
  });

  it('credits SALES_SHIPPING and includes ongkir in settlement debit', async () => {
    await service.createTransaction(
      dto({
        isShipped: true,
        expeditionId,
        shippingBearer: 'BUYER',
        shippingCost: 12000,
        payment: { method: 'cash', amount: 112000 },
      }),
      'user-1',
      ['SUPERADMIN'],
    );

    const data = journalData();
    expectBalanced(data);
    expect(amountOf(lineFor(data, 'coa-cash-spp').debitAmount)).toBe(112000);
    expect(amountOf(lineFor(data, 'coa-revenue').creditAmount)).toBe(100000);
    expect(amountOf(lineFor(data, 'coa-shipping').creditAmount)).toBe(12000);
    expect(data.lines.create).toHaveLength(3);
  });

  it('does not credit SALES_SHIPPING when shippingCost is 0', async () => {
    await service.createTransaction(dto(), 'user-1', ['SUPERADMIN']);

    const data = journalData();
    expectBalanced(data);
    expect(lineFor(data, 'coa-shipping')).toBeUndefined();
    expect(data.lines.create).toHaveLength(2);
    expect(prisma.expedition.findFirst).not.toHaveBeenCalled();
  });

  it('does not resolve or credit SALES_SHIPPING for shippingBearer NONE', async () => {
    await service.createTransaction(
      dto({
        isShipped: true,
        expeditionId,
        shippingBearer: 'NONE',
        shippingCost: 0,
      }),
      'user-1',
      ['SUPERADMIN'],
    );

    const data = journalData();
    expectBalanced(data);
    expect(lineFor(data, 'coa-shipping')).toBeUndefined();
    expect(data.lines.create).toHaveLength(2);
    expect(tx.coaMapping.findFirst).not.toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ mappingKey: 'SALES_SHIPPING' }),
      }),
    );
  });

  it('routes transfer/e-wallet/card to BANK_SPP', async () => {
    await service.createTransaction(
      dto({ payment: { method: 'transfer', amount: 100000 } }),
      'user-1',
      ['SUPERADMIN'],
    );

    const data = journalData();
    expectBalanced(data);
    expect(amountOf(lineFor(data, 'coa-bank-spp').debitAmount)).toBe(100000);
    expect(amountOf(lineFor(data, 'coa-revenue').creditAmount)).toBe(100000);
  });

  it('routes credit term sales to AR', async () => {
    mandatoryRules.assertTermChoice.mockResolvedValue({
      id: 'term-30',
      name: '30 Hari',
      isSystem: false,
      days: 30,
    });

    await service.createTransaction(
      dto({ payment: undefined, paymentTermId: 'term-30' }),
      'user-1',
      ['SUPERADMIN'],
    );

    const data = journalData();
    expectBalanced(data);
    expect(amountOf(lineFor(data, 'coa-ar').debitAmount)).toBe(100000);
    expect(amountOf(lineFor(data, 'coa-revenue').creditAmount)).toBe(100000);
    expect(mandatoryRules.assertTermChoice).toHaveBeenCalledWith('term-30', ['SUPERADMIN']);
  });

  it('splits deposit + cash settlements and routes deposit to DEPOSIT_SPP', async () => {
    await service.createTransaction(
      dto({
        payment: {
          method: 'deposit',
          amount: 100000,
          details: { depositAmount: 70000, cashAmount: 30000 },
        },
      }),
      'user-1',
      ['SUPERADMIN'],
    );

    const data = journalData();
    expectBalanced(data);
    expect(amountOf(lineFor(data, 'coa-deposit-spp').debitAmount)).toBe(70000);
    expect(amountOf(lineFor(data, 'coa-cash-spp').debitAmount)).toBe(30000);
    expect(amountOf(lineFor(data, 'coa-revenue').creditAmount)).toBe(100000);
  });

  it('debits SALES_DISCOUNT and credits gross revenue', async () => {
    await service.createTransaction(
      dto({
        discountAmount: 10000,
        payment: { method: 'cash', amount: 90000 },
      }),
      'user-1',
      ['SUPERADMIN'],
    );

    const data = journalData();
    expectBalanced(data);
    expect(amountOf(lineFor(data, 'coa-cash-spp').debitAmount)).toBe(90000);
    expect(amountOf(lineFor(data, 'coa-discount').debitAmount)).toBe(10000);
    expect(amountOf(lineFor(data, 'coa-revenue').creditAmount)).toBe(100000);
    expect(data.lines.create).toHaveLength(3);
  });

  it('credits PPN_OUT for tax and keeps 2-decimal balance', async () => {
    product.productStocks[0].quantityAvailable = { toNumber: () => 10 };
    await service.createTransaction(
      dto({
        items: [{ productId, quantity: 3, unitPrice: 33333 }],
        taxPercentage: 11,
        payment: { method: 'transfer', amount: 110998.89 },
      }),
      'user-1',
      ['SUPERADMIN'],
    );

    const data = journalData();
    expectBalanced(data);
    expect(amountOf(lineFor(data, 'coa-bank-spp').debitAmount)).toBe(110998.89);
    expect(amountOf(lineFor(data, 'coa-revenue').creditAmount)).toBe(99999);
    expect(amountOf(lineFor(data, 'coa-ppn').creditAmount)).toBe(10999.89);
  });

  it('books FIFO COGS and INVENTORY when total COGS > 0', async () => {
    costing.consumeFifo.mockResolvedValue({
      unitCost: 30000,
      portions: [],
      shortfall: 0,
      fromFallback: false,
    });

    await service.createTransaction(dto(), 'user-1', ['SUPERADMIN']);

    const data = journalData();
    expectBalanced(data);
    expect(amountOf(lineFor(data, 'coa-cogs').debitAmount)).toBe(60000);
    expect(amountOf(lineFor(data, 'coa-inventory').creditAmount)).toBe(60000);
    expect(amountOf(lineFor(data, 'coa-cash-spp').debitAmount)).toBe(100000);
    expect(data.lines.create).toHaveLength(4);
    expect(tx.stockMovement.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ unitCost: 30000 }),
      }),
    );
  });

  it('splits multiple payments across their settlement accounts and leaves unpaid balance in AR', async () => {
    await service.createTransaction(
      dto({
        payments: [
          { method: 'cash', amount: 40000 },
          { method: 'transfer', amount: 30000 },
        ],
      }),
      'user-1',
      ['SUPERADMIN'],
    );

    const data = journalData();
    expectBalanced(data);
    expect(amountOf(lineFor(data, 'coa-cash-spp').debitAmount)).toBe(40000);
    expect(amountOf(lineFor(data, 'coa-bank-spp').debitAmount)).toBe(30000);
    expect(amountOf(lineFor(data, 'coa-ar').debitAmount)).toBe(30000);
    expect(amountOf(lineFor(data, 'coa-revenue').creditAmount)).toBe(100000);
    expect(tx.payment.create).toHaveBeenCalledTimes(2);
  });

  it('propagates CoA posting errors so the Prisma transaction rolls back', async () => {
    tx.journalEntry.create.mockRejectedValue(new BadRequestException('CoA fail'));

    await expect(
      service.createTransaction(dto(), 'user-1', ['SUPERADMIN']),
    ).rejects.toThrow('CoA fail');
  });
});
