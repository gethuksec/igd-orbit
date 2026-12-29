import { Decimal } from '@prisma/client/runtime/library';
import { SalesTransactionsService } from './sales-transactions.service';

const d = (value: number) => new Decimal(value);

describe('SalesTransactionsService.findById print branding', () => {
  let service: SalesTransactionsService;
  let prisma: any;

  const transactionFixture = (overrides: Record<string, any> = {}) => ({
    id: 'tx-1',
    transactionNumber: 'INV-001',
    transactionType: 'pos',
    branch: {
      id: 'branch-1',
      name: 'Cabang Jember',
      code: 'BR-1',
      address: 'Jl. Merdeka',
      phone: '0331-123',
    },
    customer: null,
    cashier: { id: 'cashier-1', fullName: 'Rina Kasir', email: 'rina@example.com' },
    salesPersonId: null,
    paymentTermId: null,
    isShipped: false,
    shippingBearer: null,
    expeditionId: null,
    expedition: null,
    isTransferOutlet: false,
    targetBranchId: null,
    targetWarehouseId: null,
    downPaymentAmount: 0,
    targetBranch: null,
    targetWarehouse: null,
    transferPurchaseOrder: null,
    shippingCost: 0,
    trackingNumber: null,
    shippingAddress: null,
    status: 'completed',
    subtotal: d(100000),
    discountAmount: d(0),
    discountPercentage: null,
    taxAmount: d(0),
    taxPercentage: d(0),
    total: d(100000),
    paymentStatus: 'paid',
    items: [],
    payments: [],
    receiptUrl: null,
    receiptNotes: null,
    internalNotes: null,
    voidReason: null,
    voidedAt: null,
    createdAt: new Date('2026-01-10T00:00:00.000Z'),
    updatedAt: new Date('2026-01-10T00:00:00.000Z'),
    ...overrides,
  });

  beforeEach(() => {
    prisma = {
      salesTransaction: { findUnique: jest.fn() },
    };
    service = new SalesTransactionsService(prisma, {} as any, {} as any);
  });

  afterEach(() => jest.clearAllMocks());

  it('returns signed printLogoContentUrl and header text on the branch', async () => {
    prisma.salesTransaction.findUnique.mockResolvedValue(
      transactionFixture({
        branch: {
          id: 'branch-1',
          name: 'Cabang Jember',
          code: 'BR-1',
          address: 'Jl. Merdeka',
          phone: '0331-123',
          printLogoPath: '/uploads/branch-logos/branch-1.png',
          printHeaderTitle: 'IGD Ponsel Jember',
          printHeaderSubtitle: 'by: IGD Service Center',
        },
      }),
    );

    const result: any = await service.findById('tx-1');

    expect(result.branch).toMatchObject({
      id: 'branch-1',
      name: 'Cabang Jember',
      printHeaderTitle: 'IGD Ponsel Jember',
      printHeaderSubtitle: 'by: IGD Service Center',
      printLogoContentUrl: expect.stringMatching(
        /^\/api\/v1\/files\/branch-logo\/branch-1\?token=/,
      ),
    });
    expect(result.branch).not.toHaveProperty('printLogoPath');
  });

  it('returns null branding fields when the branch has no logo or header text', async () => {
    prisma.salesTransaction.findUnique.mockResolvedValue(transactionFixture());

    const result: any = await service.findById('tx-1');

    expect(result.branch).toMatchObject({
      printHeaderTitle: null,
      printHeaderSubtitle: null,
      printLogoContentUrl: null,
    });
  });
});
