import { OutletTargetsReportService } from './outlet-targets-report.service';

describe('OutletTargetsReportService', () => {
  let service: OutletTargetsReportService;
  let prisma: any;

  const NOW = new Date('2026-12-15T05:00:00.000Z'); // 12:00 WIB, 15 Dec 2026
  const BRANCH = { id: 'branch-1', code: 'JBR', name: 'IGD Jember' };
  const BRANCH_2 = { id: 'branch-2', code: 'MLG', name: 'IGD Malang' };

  const makePayment = (over: any = {}) => ({
    id: 'pay-1',
    amount: 100000,
    status: 'completed',
    paymentMethod: 'cash',
    paidAt: new Date('2026-01-10T03:00:00.000Z'),
    createdAt: new Date('2026-01-10T03:00:00.000Z'),
    ...over,
  });

  const makeTx = (over: any = {}) => ({
    id: 'tx-1',
    branchId: 'branch-1',
    status: 'completed',
    paymentStatus: 'paid',
    dueDate: null,
    invoiceDate: new Date('2026-01-10T00:00:00.000Z'),
    createdAt: new Date('2026-01-10T03:00:00.000Z'),
    downPaymentAmount: 0,
    total: 100000,
    isTransferOutlet: false,
    serviceOrderId: null,
    transactionType: 'pos',
    payments: [],
    ...over,
  });

  const makeServiceOrder = (over: any = {}) => ({
    id: 'so-1',
    branchId: 'branch-1',
    status: 'done',
    finalPrice: null,
    totalPrice: null,
    estimatedCost: null,
    laborCost: null,
    partsCost: 0,
    otherCost: null,
    completedAt: null,
    receivedDate: new Date('2026-01-05T03:00:00.000Z'),
    paymentMethod: 'cash',
    partsUsed: [],
    ...over,
  });

  const setTransactions = (data: { sls?: any[]; linked?: any[] }) => {
    prisma.salesTransaction.findMany.mockImplementation((args: any) => {
      if (args?.where?.serviceOrderId === null) {
        return Promise.resolve(data.sls ?? []);
      }
      return Promise.resolve(data.linked ?? []);
    });
  };

  const setServiceOrders = (data: { done?: any[]; received?: any[] }) => {
    prisma.serviceOrder.findMany.mockImplementation((args: any) => {
      if (args?.where?.status === 'done') {
        return Promise.resolve(data.done ?? []);
      }
      return Promise.resolve(data.received ?? []);
    });
  };

  const setStored = (data: {
    targets?: any[];
    configs?: any[];
    years?: Array<number | { year: number }>;
  }) => {
    prisma.outletTarget.findMany.mockImplementation((args: any) => {
      if (args?.distinct) {
        return Promise.resolve(
          (data.years ?? []).map((item) =>
            typeof item === 'number' ? { year: item } : item,
          ),
        );
      }
      return Promise.resolve(data.targets ?? []);
    });
    prisma.outletTargetConfig.findMany.mockResolvedValue(data.configs ?? []);
  };

  beforeEach(() => {
    prisma = {
      branch: {
        findUnique: jest.fn().mockResolvedValue(BRANCH),
        findMany: jest.fn().mockResolvedValue([BRANCH]),
      },
      aRPayment: { findMany: jest.fn().mockResolvedValue([]) },
      salesTransaction: { findMany: jest.fn().mockResolvedValue([]) },
      salesReturn: { findMany: jest.fn().mockResolvedValue([]) },
      serviceOrder: { findMany: jest.fn().mockResolvedValue([]) },
      serviceReturn: { findMany: jest.fn().mockResolvedValue([]) },
      outletTarget: { findMany: jest.fn().mockResolvedValue([]) },
      outletTargetConfig: { findMany: jest.fn().mockResolvedValue([]) },
    };
    setStored({});
    setTransactions({});
    setServiceOrders({});
    service = new OutletTargetsReportService(prisma);
  });

  it('uses ARPayment cash-in across months and excludes DP & deposit payments', async () => {
    prisma.aRPayment.findMany.mockResolvedValue([
      {
        id: 'ar-1',
        invoiceId: 'tx-tempo',
        paymentDate: new Date('2026-01-15T03:00:00.000Z'),
        amount: 200000,
        paymentMethod: 'transfer',
      },
      {
        id: 'ar-2',
        invoiceId: 'tx-tempo',
        paymentDate: new Date('2026-03-20T03:00:00.000Z'),
        amount: 300000,
        paymentMethod: 'cash',
      },
      {
        id: 'ar-dep',
        invoiceId: 'tx-tempo',
        paymentDate: new Date('2026-02-01T03:00:00.000Z'),
        amount: 999999,
        paymentMethod: 'deposit',
      },
    ]);

    setTransactions({
      sls: [
        makeTx({
          id: 'tx-tempo',
          status: 'pending',
          paymentStatus: 'partial',
          dueDate: new Date('2026-02-10T00:00:00.000Z'),
          invoiceDate: new Date('2026-01-05T00:00:00.000Z'),
          total: 500000,
          payments: [],
        }),
        makeTx({
          id: 'tx-dp',
          status: 'pending',
          paymentStatus: 'partial',
          dueDate: new Date('2026-02-10T00:00:00.000Z'),
          invoiceDate: new Date('2026-01-05T00:00:00.000Z'),
          createdAt: new Date('2026-01-05T03:00:00.000Z'),
          downPaymentAmount: 100000,
          total: 300000,
          payments: [
            makePayment({
              id: 'p-dp',
              amount: 150000,
              paidAt: new Date('2026-01-20T03:00:00.000Z'),
              paymentMethod: 'cash',
            }),
            makePayment({
              id: 'p-dep',
              amount: 500000,
              paidAt: new Date('2026-01-20T03:00:00.000Z'),
              paymentMethod: 'deposit',
            }),
            makePayment({
              id: 'p-cred',
              amount: 400000,
              paidAt: new Date('2026-01-20T03:00:00.000Z'),
              paymentMethod: 'credit',
            }),
          ],
        }),
      ],
    });

    const result = await service.getReport(
      { branchId: 'branch-1', all: false },
      { year: 2026 },
      NOW,
    );

    const months = result.sparepart.omzet.months;
    // Jan: 200k AR (tx-tempo) + (150k direct payment - 100k DP) = 250k
    expect(months[0].realisasi).toBe(250000);
    // Feb: deposit ARPayment excluded
    expect(months[1].realisasi).toBe(0);
    // Mar: 300k ARPayment
    expect(months[2].realisasi).toBe(300000);
  });

  it('deducts SalesReturn.cashReturnAmount in the return month, not invoice month', async () => {
    setTransactions({
      sls: [
        makeTx({
          id: 'tx-1',
          invoiceDate: new Date('2026-01-10T00:00:00.000Z'),
          createdAt: new Date('2026-01-10T03:00:00.000Z'),
          total: 1000000,
          payments: [
            makePayment({
              id: 'p-1',
              amount: 1000000,
              paidAt: new Date('2026-01-10T03:00:00.000Z'),
            }),
          ],
        }),
      ],
    });

    prisma.salesReturn.findMany.mockResolvedValue([
      {
        id: 'ret-1',
        branchId: 'branch-1',
        returnDate: new Date('2026-03-15T03:00:00.000Z'),
        cashReturnAmount: 200000,
        transaction: {
          isTransferOutlet: false,
          serviceOrderId: null,
          transactionType: 'pos',
        },
      },
      {
        id: 'ret-service',
        branchId: 'branch-1',
        returnDate: new Date('2026-02-15T03:00:00.000Z'),
        cashReturnAmount: 50000,
        transaction: {
          isTransferOutlet: false,
          serviceOrderId: 'so-1',
          transactionType: 'pos',
        },
      },
    ]);

    const result = await service.getReport(
      { branchId: 'branch-1', all: false },
      { year: 2026 },
      NOW,
    );

    const slsMonths = result.sparepart.omzet.months;
    expect(slsMonths[0].realisasi).toBe(1000000);
    // Service-linked return does not reduce SLS omzet
    expect(slsMonths[1].realisasi).toBe(0);
    expect(slsMonths[2].realisasi).toBe(-200000);

    // It does reduce SRV omzet in its return month
    expect(result.service.omzet.months[1].realisasi).toBe(-50000);
    expect(result.service.omzet.months[2].realisasi).toBe(0);
  });

  it('counts done service omzet + linked POS up/cross-sell with parts dedupe and ServiceReturn refund in resolvedAt month without reducing transaksi', async () => {
    setServiceOrders({
      done: [
        makeServiceOrder({
          id: 'so-1',
          branchId: 'branch-1',
          status: 'done',
          finalPrice: 350000,
          totalPrice: 350000,
          estimatedCost: 300000,
          laborCost: 200000,
          partsCost: 150000,
          otherCost: 0,
          completedAt: new Date('2026-02-10T03:00:00.000Z'),
          receivedDate: new Date('2026-02-01T03:00:00.000Z'),
          partsUsed: [{ totalPrice: 150000, unitPrice: 50000 }],
        }),
      ],
      received: [],
    });

    setTransactions({
      sls: [],
      linked: [
        makeTx({
          id: 'tx-upsell',
          branchId: 'branch-1',
          status: 'completed',
          paymentStatus: 'paid',
          serviceOrderId: 'so-1',
          transactionType: 'pos',
          total: 200000,
          invoiceDate: new Date('2026-02-15T00:00:00.000Z'),
          createdAt: new Date('2026-02-15T03:00:00.000Z'),
          payments: [
            makePayment({
              id: 'p-up',
              amount: 200000,
              paidAt: new Date('2026-02-15T03:00:00.000Z'),
            }),
          ],
          serviceOrder: {
            id: 'so-1',
            status: 'done',
            finalPrice: 350000,
            totalPrice: 350000,
            partsCost: 150000,
            laborCost: 200000,
            otherCost: 0,
          },
        }),
      ],
    });

    prisma.serviceReturn.findMany.mockResolvedValue([
      {
        id: 'sr-1',
        status: 'resolved',
        resolutionType: 'refund',
        refundAmount: 50000,
        resolvedAt: new Date('2026-05-20T03:00:00.000Z'),
        updatedAt: new Date('2026-06-01T03:00:00.000Z'),
        serviceOrder: { branchId: 'branch-1' },
      },
    ]);

    const result = await service.getReport(
      { branchId: 'branch-1', all: false },
      { year: 2026 },
      NOW,
    );

    // Feb omzet: 350k service + (200k POS - 150k parts overlap) = 400k
    expect(result.service.omzet.months[1].realisasi).toBe(400000);
    // Refund deducted in resolvedAt month (May), not updatedAt (June)
    expect(result.service.omzet.months[4].realisasi).toBe(-50000);
    expect(result.service.omzet.months[5].realisasi).toBe(0);

    // Feb transaksi: 1 done order + 1 linked POS = 2 (no extra priced-parts trx)
    expect(result.service.transaksi.months[1].realisasi).toBe(2);
    // Refund/complaint does not reduce transaksi
    expect(result.service.transaksi.months[4].realisasi).toBe(0);
  });

  it('counts Service Customer across ALL ServiceOrder statuses including cancelled & complain', async () => {
    setServiceOrders({
      done: [],
      received: [
        {
          id: 'so-1',
          branchId: 'branch-1',
          status: 'pending',
          receivedDate: new Date('2026-01-05T03:00:00.000Z'),
        },
        {
          id: 'so-2',
          branchId: 'branch-1',
          status: 'cancelled',
          receivedDate: new Date('2026-01-20T03:00:00.000Z'),
        },
        {
          id: 'so-3',
          branchId: 'branch-1',
          status: 'cancelled',
          receivedDate: new Date('2026-02-05T03:00:00.000Z'),
        },
        {
          id: 'so-4',
          branchId: 'branch-1',
          status: 'complain',
          receivedDate: new Date('2026-03-05T03:00:00.000Z'),
        },
        {
          id: 'so-5',
          branchId: 'branch-1',
          status: 'done',
          receivedDate: new Date('2026-04-05T03:00:00.000Z'),
        },
        {
          id: 'so-6',
          branchId: 'branch-1',
          status: 'ready',
          receivedDate: new Date('2026-05-05T03:00:00.000Z'),
        },
      ],
    });

    const result = await service.getReport(
      { branchId: 'branch-1', all: false },
      { year: 2026 },
      NOW,
    );

    const months = result.service.customer.months;
    expect(months.slice(0, 5).map((month) => month.realisasi)).toEqual([
      2, 1, 1, 1, 1,
    ]);
    expect(months.slice(5).every((month) => month.realisasi === 0)).toBe(true);

    // Ach Teknisi only counts done + ready
    expect(result.shift.achTeknisi[0].doneReady).toBe(0);
    expect(result.shift.achTeknisi[3].doneReady).toBe(1); // done in April
    expect(result.shift.achTeknisi[4].doneReady).toBe(1); // ready in May
  });

  it('aggregates group mode across branches and builds groupShares', async () => {
    prisma.branch.findMany.mockResolvedValue([BRANCH, BRANCH_2]);

    setStored({
      targets: [
        {
          branchId: 'branch-1',
          year: 2026,
          month: 1,
          stream: 'SERVICE',
          metric: 'OMZET',
          target: 1000000,
          kontribusi: 50,
        },
        {
          branchId: 'branch-1',
          year: 2026,
          month: 2,
          stream: 'SERVICE',
          metric: 'OMZET',
          target: 500000,
          kontribusi: 25,
        },
        {
          branchId: 'branch-2',
          year: 2026,
          month: 1,
          stream: 'SERVICE',
          metric: 'OMZET',
          target: 500000,
          kontribusi: 50,
        },
        {
          branchId: 'branch-1',
          year: 2026,
          month: 2,
          stream: 'SPAREPART',
          metric: 'OMZET',
          target: 500000,
          kontribusi: 100,
        },
      ],
      configs: [
        {
          branchId: 'branch-1',
          year: 2026,
          shiftCount: 2,
          daysPerMonth: 30,
          csOmzetFactor: 1.2,
          csTrxFactor: 1.2,
          csRatingFactor: 0.5,
          seOmzetFactor: 1.2,
          seTrxFactor: 1.2,
          tcDoneFactor: 0.85,
          expectedSrvPct: 50,
          expectedSlsPct: 50,
        },
      ],
      years: [2025, 2026],
    });

    setTransactions({
      sls: [
        makeTx({
          id: 'tx-b1',
          branchId: 'branch-1',
          invoiceDate: new Date('2026-01-10T00:00:00.000Z'),
          createdAt: new Date('2026-01-10T03:00:00.000Z'),
          total: 400000,
          payments: [
            makePayment({
              id: 'p-b1',
              amount: 400000,
              paidAt: new Date('2026-01-10T03:00:00.000Z'),
            }),
          ],
        }),
        makeTx({
          id: 'tx-b2',
          branchId: 'branch-2',
          invoiceDate: new Date('2026-01-12T00:00:00.000Z'),
          createdAt: new Date('2026-01-12T03:00:00.000Z'),
          total: 300000,
          payments: [
            makePayment({
              id: 'p-b2',
              amount: 300000,
              paidAt: new Date('2026-01-12T03:00:00.000Z'),
            }),
          ],
        }),
      ],
      linked: [],
    });

    setServiceOrders({
      done: [
        makeServiceOrder({
          id: 'so-b1',
          branchId: 'branch-1',
          status: 'done',
          finalPrice: 100000,
          totalPrice: 100000,
          completedAt: new Date('2026-01-20T03:00:00.000Z'),
          receivedDate: new Date('2026-01-05T03:00:00.000Z'),
          partsUsed: [],
        }),
      ],
      received: [],
    });

    const result = await service.getReport(
      { all: true },
      { year: 2026 },
      NOW,
    );

    expect(result.branchName).toBe('Semua Cabang (Group)');
    expect((result as any).branchId).toBeNull();
    expect((result as any).isGroup).toBe(true);

    // Summed monthly targets: Jan 1m + 0.5m = 1.5m, Feb 0.5m
    expect(result.service.omzet.months[0].target).toBe(1500000);
    expect(result.service.omzet.months[1].target).toBe(500000);
    // Recomputed group kontribusi = month / annual target (1.5m / 2m = 75%)
    expect(result.service.omzet.months[0].kontribusi).toBeCloseTo(75, 5);
    expect(result.service.omzet.months[1].kontribusi).toBeCloseTo(25, 5);

    expect(result.groupShares).toHaveLength(2);
    const branch1Share = result.groupShares.find(
      (share) => share.branchId === 'branch-1',
    )!;
    const branch2Share = result.groupShares.find(
      (share) => share.branchId === 'branch-2',
    )!;

    expect(branch1Share.srvTarget).toBe(1500000);
    expect(branch1Share.slsTarget).toBe(500000);
    expect(branch1Share.srvRealisasi).toBe(100000);
    expect(branch1Share.slsRealisasi).toBe(400000);

    expect(branch2Share.srvTarget).toBe(500000);
    expect(branch2Share.slsTarget).toBe(0);
    expect(branch2Share.srvRealisasi).toBe(0);
    expect(branch2Share.slsRealisasi).toBe(300000);

    // Branch1 2m / grand 2.5m = 80%, branch2 0.5m / 2.5m = 20%
    expect(branch1Share.porsiPct).toBeCloseTo(80, 5);
    expect(branch2Share.porsiPct).toBeCloseTo(20, 5);

    expect((result as any).meta.availableYears).toEqual([
      2027, 2026, 2025,
    ]);
  });
});
