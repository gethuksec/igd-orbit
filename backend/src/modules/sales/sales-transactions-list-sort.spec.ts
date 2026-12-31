import { Decimal } from '@prisma/client/runtime/library';
import { SalesTransactionsService } from './sales-transactions.service';

describe('SalesTransactionsService.findAll sort (datatables parity)', () => {
  let service: SalesTransactionsService;
  let prisma: any;

  const row = (over: Record<string, any> = {}) => ({
    id: 'tx-1',
    transactionNumber: 'TRX-0001',
    transactionType: 'sale',
    branch: { id: 'b-1', name: 'Pusat', code: 'PST' },
    customer: { id: 'c-1', customerCode: 'C001', name: 'Budi' },
    cashier: { id: 'u-1', fullName: 'Kasir' },
    status: 'completed',
    total: new Decimal(50000),
    paymentStatus: 'paid',
    _count: { items: 2 },
    createdAt: new Date('2026-01-01T00:00:00Z'),
    ...over,
  });

  beforeEach(() => {
    prisma = {
      salesTransaction: {
        findMany: jest.fn(),
        count: jest.fn(),
        aggregate: jest.fn(),
        groupBy: jest.fn(),
      },
    };
    prisma.salesTransaction.findMany.mockResolvedValue([row()]);
    prisma.salesTransaction.count.mockResolvedValue(1);
    prisma.salesTransaction.aggregate.mockResolvedValue({
      _sum: { total: new Decimal(50000) },
    });
    prisma.salesTransaction.groupBy.mockResolvedValue([
      { status: 'completed', _count: { _all: 1 } },
    ]);
    service = new SalesTransactionsService(prisma, {} as any, {} as any);
    jest.clearAllMocks();
  });

  it('defaults to createdAt desc (previous hardcoded behavior)', async () => {
    await service.findAll({});
    expect(prisma.salesTransaction.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ orderBy: { createdAt: 'desc' } }),
    );
  });

  it('sorts by transactionNumber when requested', async () => {
    await service.findAll({ sort: 'transactionNumber', order: 'asc' });
    expect(prisma.salesTransaction.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ orderBy: { transactionNumber: 'asc' } }),
    );
  });

  it('falls back to createdAt for unknown sort values', async () => {
    await service.findAll({ sort: 'hacker', order: 'asc' });
    expect(prisma.salesTransaction.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ orderBy: { createdAt: 'asc' } }),
    );
  });

  it('still paginates and returns meta', async () => {
    const out: any = await service.findAll({ page: '2', limit: '10' });
    expect(prisma.salesTransaction.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ skip: 10, take: 10 }),
    );
    expect(out.meta).toMatchObject({ total: 1, page: 2, limit: 10, totalPages: 1 });
    expect(out.data[0].transactionNumber).toBe('TRX-0001');
  });

  it('returns summary computed from aggregate, groupBy, and count', async () => {
    prisma.salesTransaction.aggregate.mockResolvedValue({
      _sum: { total: new Decimal(125000) },
    });
    prisma.salesTransaction.groupBy.mockResolvedValue([
      { status: 'completed', _count: { _all: 3 } },
      { status: 'retur', _count: { _all: 2 } },
    ]);
    prisma.salesTransaction.count.mockResolvedValue(7);

    const out: any = await service.findAll({});

    expect(out.summary).toEqual({
      totalRevenue: 125000,
      totalTransactions: 7,
      completedCount: 3,
      returCount: 2,
    });
    expect(prisma.salesTransaction.aggregate).toHaveBeenCalledWith({
      where: { status: 'completed', isTransferOutlet: false },
      _sum: { total: true },
    });
    expect(prisma.salesTransaction.groupBy).toHaveBeenCalledWith({
      by: ['status'],
      where: {},
      _count: { _all: true },
    });
    expect(prisma.salesTransaction.count).toHaveBeenCalledWith({ where: {} });
  });

  it('uses explicit status filter for aggregate without completed/non-transfer defaults', async () => {
    await service.findAll({ status: 'retur' });

    expect(prisma.salesTransaction.aggregate).toHaveBeenCalledWith({
      where: { status: 'retur' },
      _sum: { total: true },
    });
    const aggregateWhere = prisma.salesTransaction.aggregate.mock.calls[0][0].where;
    expect(aggregateWhere.isTransferOutlet).toBeUndefined();
  });

  it('applies trimmed case-insensitive search OR filter to all list queries', async () => {
    const expectedOr = [
      { transactionNumber: { contains: 'INV-99', mode: 'insensitive' } },
      { customer: { name: { contains: 'INV-99', mode: 'insensitive' } } },
      { customer: { customerCode: { contains: 'INV-99', mode: 'insensitive' } } },
      {
        items: {
          some: {
            product: {
              OR: [
                { name: { contains: 'INV-99', mode: 'insensitive' } },
                { sku: { contains: 'INV-99', mode: 'insensitive' } },
              ],
            },
          },
        },
      },
    ];

    await service.findAll({ search: '  INV-99  ' });

    expect(prisma.salesTransaction.findMany.mock.calls[0][0].where.OR).toEqual(expectedOr);
    expect(prisma.salesTransaction.count.mock.calls[0][0].where.OR).toEqual(expectedOr);
    expect(prisma.salesTransaction.aggregate.mock.calls[0][0].where.OR).toEqual(expectedOr);
    expect(prisma.salesTransaction.groupBy.mock.calls[0][0].where.OR).toEqual(expectedOr);
  });

  it('propagates branchFilter branchIds into aggregate and groupBy where clauses', async () => {
    await service.findAll({ branchFilter: { branchIds: ['b-1', 'b-2'] } });

    expect(prisma.salesTransaction.aggregate.mock.calls[0][0].where.branchId).toEqual({
      in: ['b-1', 'b-2'],
    });
    expect(prisma.salesTransaction.groupBy.mock.calls[0][0].where.branchId).toEqual({
      in: ['b-1', 'b-2'],
    });
  });

  it('returns zero totalRevenue when aggregate _sum.total is null', async () => {
    prisma.salesTransaction.aggregate.mockResolvedValue({
      _sum: { total: null },
    });

    const out: any = await service.findAll({});

    expect(out.summary.totalRevenue).toBe(0);
  });
});
