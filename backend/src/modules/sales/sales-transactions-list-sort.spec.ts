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
      salesTransaction: { findMany: jest.fn(), count: jest.fn() },
    };
    prisma.salesTransaction.findMany.mockResolvedValue([row()]);
    prisma.salesTransaction.count.mockResolvedValue(1);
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
});
