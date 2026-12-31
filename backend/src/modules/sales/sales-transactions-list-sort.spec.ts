import { BadRequestException } from '@nestjs/common';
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

  const searchOr = (term: string) => [
    { transactionNumber: { contains: term, mode: 'insensitive' } },
    { customer: { name: { contains: term, mode: 'insensitive' } } },
    { customer: { customerCode: { contains: term, mode: 'insensitive' } } },
    {
      items: {
        some: {
          product: {
            OR: [
              { name: { contains: term, mode: 'insensitive' } },
              { sku: { contains: term, mode: 'insensitive' } },
            ],
          },
        },
      },
    },
  ];

  const listQueries = () => [
    prisma.salesTransaction.findMany,
    prisma.salesTransaction.count,
    prisma.salesTransaction.aggregate,
    prisma.salesTransaction.groupBy,
  ];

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
    const expectedOr = searchOr('INV-99');

    await service.findAll({ search: '  INV-99  ' });

    for (const query of listQueries()) {
      const where = query.mock.calls[0][0].where;
      expect(where.AND).toEqual([{ OR: expectedOr }]);
      expect(where.OR).toBeUndefined();
    }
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

  describe('effective-date period filter', () => {
    const range = (from = '2026-12-01', to = '2026-12-31') => ({
      OR: [
        {
          invoiceDate: {
            gte: new Date(`${from}T00:00:00.000Z`),
            lte: new Date(`${to}T23:59:59.999Z`),
          },
        },
        {
          invoiceDate: null,
          createdAt: {
            gte: new Date(`${from}T00:00:00.000+07:00`),
            lte: new Date(`${to}T23:59:59.999+07:00`),
          },
        },
      ],
    });

    it('filters by startDate and endDate across all list queries', async () => {
      await service.findAll({ startDate: '2026-12-01', endDate: '2026-12-31' });

      for (const query of listQueries()) {
        const where = query.mock.calls[0][0].where;
        expect(where.AND).toEqual([range()]);
        expect(where.OR).toBeUndefined();
      }
    });

    it('produces the identical filter for dateFrom and dateTo aliases', async () => {
      await service.findAll({ startDate: '2026-12-01', endDate: '2026-12-31' });
      await service.findAll({ dateFrom: '2026-12-01', dateTo: '2026-12-31' });

      for (const query of listQueries()) {
        const canonical = query.mock.calls[0][0].where.AND;
        const aliased = query.mock.calls[1][0].where.AND;
        expect(aliased).toEqual(canonical);
        expect(aliased).toEqual([range()]);
      }
    });

    it('supports startDate-only ranges with gte bounds only', async () => {
      await service.findAll({ startDate: '2026-12-01' });

      const expected = {
        OR: [
          { invoiceDate: { gte: new Date('2026-12-01T00:00:00.000Z') } },
          {
            invoiceDate: null,
            createdAt: { gte: new Date('2026-12-01T00:00:00.000+07:00') },
          },
        ],
      };

      for (const query of listQueries()) {
        const where = query.mock.calls[0][0].where;
        expect(where.AND).toEqual([expected]);
        const [invoiceBranch, createdBranch] = where.AND[0].OR;
        expect(invoiceBranch.invoiceDate.lte).toBeUndefined();
        expect(createdBranch.createdAt.lte).toBeUndefined();
      }
    });

    it('supports endDate-only ranges with lte bounds only', async () => {
      await service.findAll({ endDate: '2026-12-31' });

      const expected = {
        OR: [
          { invoiceDate: { lte: new Date('2026-12-31T23:59:59.999Z') } },
          {
            invoiceDate: null,
            createdAt: { lte: new Date('2026-12-31T23:59:59.999+07:00') },
          },
        ],
      };

      for (const query of listQueries()) {
        const where = query.mock.calls[0][0].where;
        expect(where.AND).toEqual([expected]);
        const [invoiceBranch, createdBranch] = where.AND[0].OR;
        expect(invoiceBranch.invoiceDate.gte).toBeUndefined();
        expect(createdBranch.createdAt.gte).toBeUndefined();
      }
    });

    it('combines search and date filters in where.AND without overwriting either', async () => {
      await service.findAll({
        search: 'INV-99',
        startDate: '2026-12-01',
        endDate: '2026-12-31',
      });

      for (const query of listQueries()) {
        const where = query.mock.calls[0][0].where;
        expect(where.AND).toHaveLength(2);
        expect(where.AND).toEqual(
          expect.arrayContaining([{ OR: searchOr('INV-99') }, range()]),
        );
        expect(where.OR).toBeUndefined();
      }
    });

    it.each(['not-a-date', '2026-02-30'])(
      'rejects invalid startDate %s with BadRequestException',
      async (invalid) => {
        await expect(
          service.findAll({ startDate: invalid }),
        ).rejects.toThrow(BadRequestException);
      },
    );

    it.each(['not-a-date', '2026-02-30'])(
      'rejects invalid endDate %s with BadRequestException',
      async (invalid) => {
        await expect(
          service.findAll({ endDate: invalid }),
        ).rejects.toThrow(BadRequestException);
      },
    );

    it('rejects inverted date ranges with BadRequestException', async () => {
      await expect(
        service.findAll({ startDate: '2026-12-31', endDate: '2026-12-01' }),
      ).rejects.toThrow(BadRequestException);
    });
  });

  it('includes invoiceDate on returned rows from tx.invoiceDate or null when absent', async () => {
    const invoiceDate = new Date('2026-12-05T00:00:00.000Z');
    prisma.salesTransaction.findMany.mockResolvedValue([
      row({ id: 'tx-1', invoiceDate }),
      row({ id: 'tx-2' }),
    ]);

    const out: any = await service.findAll({});

    expect(out.data[0].invoiceDate).toEqual(invoiceDate);
    expect(out.data[1].invoiceDate).toBeNull();
  });
});
