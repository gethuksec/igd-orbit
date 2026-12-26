import { Decimal } from '@prisma/client/runtime/library';
import { AccountsReceivableService } from './accounts-receivable.service';

describe('AccountsReceivableService', () => {
  let prisma: any;
  let tx: any;
  let journalEntriesService: any;
  let coaResolver: any;
  let customersService: any;
  let service: AccountsReceivableService;

  const creditInvoice = (overrides: any = {}) => ({
    id: 'txn-1',
    transactionNumber: 'TRX-20261220-000001',
    branchId: 'br-1',
    customerId: 'cust-1',
    customer: { id: 'cust-1', name: 'Customer One' },
    total: new Decimal(1000),
    status: 'completed',
    paymentStatus: 'pending',
    createdAt: new Date(Date.now() - 10 * 24 * 60 * 60 * 1000),
    payments: [
      {
        paymentMethod: 'credit',
        amount: new Decimal(1000),
        status: 'pending',
      },
    ],
    ...overrides,
  });

  beforeEach(() => {
    tx = {
      aRPayment: {
        create: jest.fn(async ({ data }: any) => ({ id: 'arp-1', ...data })),
        update: jest.fn(async ({ data }: any) => ({ id: 'arp-1', ...data })),
      },
      writeOff: {
        create: jest.fn(async ({ data }: any) => ({ id: 'wo-1', ...data })),
        update: jest.fn(async ({ data }: any) => ({ id: 'wo-1', ...data })),
      },
      salesTransaction: {
        update: jest.fn(async ({ data }: any) => ({ id: 'txn-1', ...data })),
      },
      customer: {
        update: jest.fn(async ({ data }: any) => ({ id: 'cust-1', ...data })),
      },
    };

    prisma = {
      salesTransaction: {
        findUnique: jest.fn(),
        findMany: jest.fn(),
        update: jest.fn(),
      },
      aRPayment: {
        findMany: jest.fn(async () => []),
      },
      customer: {
        update: jest.fn(),
      },
      writeOff: {
        create: jest.fn(),
        update: jest.fn(),
      },
      chartOfAccount: {
        findFirst: jest.fn(),
        findUnique: jest.fn(),
      },
      $transaction: jest.fn(async (callback: any) => callback(tx)),
    };

    journalEntriesService = {
      postAutoEntry: jest.fn(async () => ({ id: 'je-1' })),
    };
    coaResolver = {
      resolveSettlementAccount: jest
        .fn()
        .mockResolvedValue({ id: 'coa-bank', code: '1102-001' }),
      resolve: jest.fn(async (_tx: any, key: string) => {
        if (key === 'AR') return { id: 'coa-ar', code: '1103-001' };
        if (key === 'AR_WRITEOFF') {
          return { id: 'coa-writeoff', code: '6100-003' };
        }
        return { id: `coa-${key}`, code: key };
      }),
    };

    customersService = {
      checkAndUpgradeTier: jest.fn(async () => undefined),
    };

    service = new AccountsReceivableService(
      prisma,
      journalEntriesService,
      coaResolver,
      customersService,
    );
  });

  it('includes paid_partial transactions and ARPayment rows in AR aging without double counting credit Payment rows', async () => {
    prisma.salesTransaction.findMany.mockResolvedValue([
      creditInvoice({
        paymentStatus: 'paid_partial',
        payments: [
          {
            paymentMethod: 'credit',
            amount: new Decimal(1000),
            status: 'pending',
          },
        ],
      }),
      creditInvoice({
        id: 'txn-2',
        transactionNumber: 'TRX-20261220-000002',
        status: 'paid_partial',
        paymentStatus: 'partial',
        total: new Decimal(500),
        payments: [
          {
            paymentMethod: 'credit',
            amount: new Decimal(500),
            status: 'pending',
          },
          {
            paymentMethod: 'cash',
            amount: new Decimal(100),
            status: 'completed',
          },
        ],
      }),
    ]);
    prisma.aRPayment.findMany.mockResolvedValue([
      { invoiceId: 'txn-1', amount: new Decimal(400) },
      { invoiceId: 'txn-2', amount: new Decimal(150) },
    ]);

    const report = await service.getAgingReport();

    expect(prisma.aRPayment.findMany).toHaveBeenCalledWith({
      where: { invoiceId: { in: ['txn-1', 'txn-2'] } },
    });
    expect(report.details).toHaveLength(2);
    expect(report.details[0]).toEqual(
      expect.objectContaining({
        invoiceId: 'txn-1',
        totalAmount: 1000,
        paidAmount: 400,
        outstanding: 600,
      }),
    );
    expect(report.details[1]).toEqual(
      expect.objectContaining({
        invoiceId: 'txn-2',
        totalAmount: 500,
        paidAmount: 250,
        outstanding: 250,
      }),
    );
    expect(report.totals.current).toBe(850);
  });

  it('posts AR payment atomically and links the journal entry back to ARPayment', async () => {
    prisma.salesTransaction.findUnique.mockResolvedValue(creditInvoice());
    prisma.aRPayment.findMany.mockResolvedValue([]);

    const result = await service.recordPayment(
      'txn-1',
      {
        amount: 400,
        payment_method: 'transfer',
        payment_date: '2026-12-20T00:00:00.000Z',
        bank_account_id: 'coa-bank',
        notes: 'Transfer payment',
      },
      'user-1',
    );

    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    expect(coaResolver.resolveSettlementAccount).toHaveBeenCalledWith(tx, {
      branchId: 'br-1',
      line: 'SPP',
      paymentMethod: 'transfer',
      explicitCoaId: 'coa-bank',
    });
    expect(coaResolver.resolve).toHaveBeenCalledWith(tx, 'AR');
    expect(tx.aRPayment.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        invoiceId: 'txn-1',
        customerId: 'cust-1',
        amount: new Decimal(400),
        paymentMethod: 'transfer',
        bankAccountId: 'coa-bank',
        recordedBy: 'user-1',
      }),
    });
    expect(journalEntriesService.postAutoEntry).toHaveBeenCalledWith(
      tx,
      expect.objectContaining({
        referenceType: 'ar_payment',
        referenceId: 'arp-1',
        createdBy: 'user-1',
        entryDate: new Date('2026-12-20T00:00:00.000Z'),
        lines: [
          expect.objectContaining({
            accountId: 'coa-bank',
            debitAmount: 400,
            creditAmount: 0,
            branchId: 'br-1',
          }),
          expect.objectContaining({
            accountId: 'coa-ar',
            debitAmount: 0,
            creditAmount: 400,
            branchId: 'br-1',
          }),
        ],
      }),
    );
    expect(tx.aRPayment.update).toHaveBeenCalledWith({
      where: { id: 'arp-1' },
      data: { journalEntryId: 'je-1' },
    });
    expect(tx.salesTransaction.update).toHaveBeenCalledWith({
      where: { id: 'txn-1' },
      data: { paymentStatus: 'partial' },
    });
    expect(tx.customer.update).toHaveBeenCalledWith({
      where: { id: 'cust-1' },
      data: { creditUsed: { decrement: new Decimal(400) } },
    });
    expect(result.newOutstanding).toBe(600);
    expect(result.payment.journalEntryId).toBe('je-1');
  });

  it('marks invoice paid when AR payments cover the total', async () => {
    prisma.salesTransaction.findUnique.mockResolvedValue(creditInvoice());
    prisma.aRPayment.findMany.mockResolvedValue([
      { invoiceId: 'txn-1', amount: new Decimal(600) },
    ]);

    await service.recordPayment(
      'txn-1',
      { amount: 400, payment_method: 'transfer' },
      'user-1',
    );

    expect(tx.salesTransaction.update).toHaveBeenCalledWith({
      where: { id: 'txn-1' },
      data: { paymentStatus: 'paid' },
    });
  });

  it('calls checkAndUpgradeTier when a full AR payment settles a product sale invoice', async () => {
    prisma.salesTransaction.findUnique.mockResolvedValue(
      creditInvoice({ transactionType: 'pos' }),
    );
    prisma.aRPayment.findMany.mockResolvedValue([]);

    const result = await service.recordPayment(
      'txn-1',
      { amount: 1000, payment_method: 'transfer' },
      'user-1',
    );

    expect(tx.salesTransaction.update).toHaveBeenCalledWith({
      where: { id: 'txn-1' },
      data: { paymentStatus: 'paid' },
    });
    expect(customersService.checkAndUpgradeTier).toHaveBeenCalledTimes(1);
    expect(customersService.checkAndUpgradeTier).toHaveBeenCalledWith('cust-1');
    expect(result.newOutstanding).toBe(0);
  });

  it('does not call checkAndUpgradeTier on a partial AR payment', async () => {
    prisma.salesTransaction.findUnique.mockResolvedValue(
      creditInvoice({ transactionType: 'pos' }),
    );
    prisma.aRPayment.findMany.mockResolvedValue([]);

    await service.recordPayment(
      'txn-1',
      { amount: 400, payment_method: 'transfer' },
      'user-1',
    );

    expect(customersService.checkAndUpgradeTier).not.toHaveBeenCalled();
  });

  it('does not call checkAndUpgradeTier for a service invoice', async () => {
    prisma.salesTransaction.findUnique.mockResolvedValue(
      creditInvoice({ transactionType: 'service' }),
    );
    prisma.aRPayment.findMany.mockResolvedValue([]);

    await service.recordPayment(
      'txn-1',
      { amount: 1000, payment_method: 'transfer' },
      'user-1',
    );

    expect(customersService.checkAndUpgradeTier).not.toHaveBeenCalled();
  });

  it('does not call checkAndUpgradeTier for a transfer-outlet invoice', async () => {
    prisma.salesTransaction.findUnique.mockResolvedValue(
      creditInvoice({ transactionType: 'pos', isTransferOutlet: true }),
    );
    prisma.aRPayment.findMany.mockResolvedValue([]);

    await service.recordPayment(
      'txn-1',
      { amount: 1000, payment_method: 'transfer' },
      'user-1',
    );

    expect(customersService.checkAndUpgradeTier).not.toHaveBeenCalled();
  });

  it('does not fail recordPayment when checkAndUpgradeTier throws', async () => {
    prisma.salesTransaction.findUnique.mockResolvedValue(
      creditInvoice({ transactionType: 'pos' }),
    );
    prisma.aRPayment.findMany.mockResolvedValue([]);
    customersService.checkAndUpgradeTier.mockRejectedValueOnce(
      new Error('tier lookup failed'),
    );

    const result = await service.recordPayment(
      'txn-1',
      { amount: 1000, payment_method: 'transfer' },
      'user-1',
    );

    expect(customersService.checkAndUpgradeTier).toHaveBeenCalledWith('cust-1');
    expect(tx.salesTransaction.update).toHaveBeenCalledWith({
      where: { id: 'txn-1' },
      data: { paymentStatus: 'paid' },
    });
    expect(result.newOutstanding).toBe(0);
    expect(result.payment.journalEntryId).toBe('je-1');
  });

  it('posts AR write-off atomically using the AR_WRITEOFF mapping instead of retired code 52000', async () => {
    prisma.salesTransaction.findUnique.mockResolvedValue(creditInvoice());
    prisma.aRPayment.findMany.mockResolvedValue([
      { invoiceId: 'txn-1', amount: new Decimal(100) },
    ]);

    const result = await service.writeOff(
      'txn-1',
      { reason: 'Bad debt', write_off_date: '2026-12-20T00:00:00.000Z' },
      'user-1',
    );

    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    expect(coaResolver.resolve).toHaveBeenCalledWith(tx, 'AR');
    expect(coaResolver.resolve).toHaveBeenCalledWith(tx, 'AR_WRITEOFF');
    expect(prisma.chartOfAccount.findFirst).not.toHaveBeenCalled();
    expect(prisma.chartOfAccount.findUnique).not.toHaveBeenCalled();
    expect(tx.writeOff.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        invoiceId: 'txn-1',
        customerId: 'cust-1',
        amount: new Decimal(900),
        reason: 'Bad debt',
        approvedBy: 'user-1',
      }),
    });
    expect(journalEntriesService.postAutoEntry).toHaveBeenCalledWith(
      tx,
      expect.objectContaining({
        referenceType: 'ar_writeoff',
        referenceId: 'wo-1',
        createdBy: 'user-1',
        entryDate: new Date('2026-12-20T00:00:00.000Z'),
        lines: [
          expect.objectContaining({
            accountId: 'coa-writeoff',
            debitAmount: 900,
            creditAmount: 0,
            branchId: 'br-1',
          }),
          expect.objectContaining({
            accountId: 'coa-ar',
            debitAmount: 0,
            creditAmount: 900,
            branchId: 'br-1',
          }),
        ],
      }),
    );
    expect(tx.writeOff.update).toHaveBeenCalledWith({
      where: { id: 'wo-1' },
      data: { journalEntryId: 'je-1' },
    });
    expect(tx.salesTransaction.update).toHaveBeenCalledWith({
      where: { id: 'txn-1' },
      data: { status: 'written_off' },
    });
    expect(result.writeOff.journalEntryId).toBe('je-1');
  });
});
