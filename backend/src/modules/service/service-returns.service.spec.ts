import { Decimal } from '@prisma/client/runtime/library';
import { ForbiddenException } from '@nestjs/common';
import { ServiceReturnsService } from './service-returns.service';
import { ServiceReturnsController } from './service-returns.controller';
import { placeIntoRacks, rackDefaultCapacity } from '../warehouses/rack-codegen';

jest.mock('../warehouses/rack-codegen', () => ({
  placeIntoRacks: jest.fn(async () => undefined),
  rackDefaultCapacity: jest.fn(async () => 30),
}));

const DAY = 86400000;

const accounts: Record<string, { id: string }> = {
  CASH_SRV: { id: 'acc-cash' },
  BANK_SRV: { id: 'acc-bank' },
  DEPOSIT_SRV: { id: 'acc-deposit' },
  AR: { id: 'acc-ar' },
  PPN_OUT: { id: 'acc-ppn' },
  INVENTORY: { id: 'acc-inventory' },
  COGS: { id: 'acc-cogs' },
  SERVICE_RETURN: { id: 'acc-return' },
  EXPLICIT: { id: 'acc-explicit' },
};

const makeOrder = (over: Record<string, any> = {}) => ({
  id: 'so-1',
  serviceNumber: 'SRV-1',
  branchId: 'br-1',
  status: 'done',
  completedAt: new Date(Date.now() - 2 * DAY),
  warrantyDays: 7,
  warrantyExpiryDate: null,
  devicePassword: 'enc-secret',
  deviceLockType: 'none',
  customerName: 'Ahmad',
  customerPhone: '081234567890',
  customerEmail: null,
  customerSubdistrict: null,
  deviceType: 'handphone',
  deviceUnit: 'Samsung A52',
  deviceColor: null,
  deviceSerial: null,
  deviceImei: null,
  deviceCondition: null,
  accessoriesIncluded: null,
  complaint: 'Layar pecah',
  serviceTypeId: null,
  customerId: 'cust-1',
  warehouseId: 'wh-src',
  finalPrice: new Decimal(100000),
  totalPrice: new Decimal(100000),
  estimatedCost: null,
  taxAmount: new Decimal(0),
  taxPpn: false,
  paymentStatus: 'paid',
  paymentMethod: 'cash',
  downPayment: new Decimal(0),
  partsUsed: [],
  ...over,
});

const makeReturn = (over: Record<string, any> = {}) => ({
  id: 'sr-1',
  returnNumber: 'RET-SRV-1',
  serviceOrderId: 'so-1',
  returnType: 'complaint',
  returnReason: 'Barang rusak lagi',
  customerComplaint: 'Layar mati',
  isWithinWarranty: true,
  isWithinReturnPeriod: true,
  status: 'pending',
  resolution: null,
  resolutionType: null,
  newServiceOrderId: null,
  refundAmount: null,
  refundMethod: null,
  coaId: null,
  restockParts: false,
  restockedPartIds: null,
  ...over,
});

const makeDeps = () => {
  const coa = {
    resolve: jest.fn(async (_tx: any, key: string) => accounts[key] ?? null),
    resolveSettlementAccount: jest.fn(async (_tx: any, opts: any) =>
      opts.paymentMethod === 'credit' || opts.paymentMethod === 'ar'
        ? accounts.AR
        : accounts.CASH_SRV,
    ),
  };
  const journal = {
    postAutoEntry: jest.fn(async (_tx: any, input: any) => input),
  };
  const costing = {
    createLot: jest.fn(async (_tx: any, args: any) => args),
  };
  return { coa, journal, costing };
};

const lineFor = (input: any, accountId: string, side: 'debit' | 'credit') =>
  input.lines.find(
    (line: any) =>
      line.accountId === accountId &&
      (side === 'debit' ? line.debitAmount > 0 : line.creditAmount > 0),
  );

const makePrisma = () => ({
  serviceOrder: {
    findUnique: jest.fn(),
    update: jest.fn(async (args: any) => ({ id: 'so-1', ...args.data })),
  },
  serviceReturn: {
    findUnique: jest.fn(),
    findFirst: jest.fn().mockResolvedValue(null),
    findMany: jest.fn().mockResolvedValue([]),
    count: jest.fn().mockResolvedValue(0),
    create: jest.fn(),
    update: jest.fn(),
    updateMany: jest.fn(),
  },
  serviceStatusHistory: { create: jest.fn() },
  chartOfAccount: { findFirst: jest.fn() },
  paymentMethod: { findFirst: jest.fn() },
  $transaction: jest.fn(),
});

const makeResolveTx = (serviceReturn: any) => ({
  serviceReturn: {
    updateMany: jest.fn(async ({ data }: any) => ({ count: 1, ...data })),
    findUnique: jest.fn(async () => ({
      ...serviceReturn,
      status: 'resolved',
      resolvedAt: new Date(),
    })),
    findMany: jest.fn(async () => []),
  },
  warehouse: {
    findFirst: jest.fn(async () => ({
      id: 'wh-bad',
      type: 'BAD',
      scope: 'SYSTEM',
      isActive: true,
      deletedAt: null,
    })),
  },
  stockOpname: {
    findFirst: jest.fn(async () => null),
    findMany: jest.fn(async () => []),
  },
  opnameMovement: { createMany: jest.fn() },
  productStock: {
    findUnique: jest.fn(async () => ({ quantityAvailable: new Decimal(5) })),
    upsert: jest.fn(async (args: any) => args),
  },
  stockMovement: { create: jest.fn(async (args: any) => args) },
  serviceOrder: { update: jest.fn(async (args: any) => args) },
  serviceStatusHistory: { create: jest.fn(async (args: any) => args) },
  product: {
    findUnique: jest.fn(async () => ({
      categoryId: 'cat-1',
      grade: 'A',
      gradeId: 'grade-1',
    })),
  },
});

describe('ServiceReturnsService', () => {
  let prisma: ReturnType<typeof makePrisma>;
  let deps: ReturnType<typeof makeDeps>;
  let service: ServiceReturnsService;
  let ordersService: { create: jest.Mock };

  beforeEach(() => {
    jest.clearAllMocks();
    prisma = makePrisma();
    deps = makeDeps();
    ordersService = { create: jest.fn() };
    service = new ServiceReturnsService(
      prisma as any,
      ordersService as any,
      deps.coa as any,
      deps.journal as any,
      deps.costing as any,
    );
    (rackDefaultCapacity as jest.Mock).mockResolvedValue(30);
    (placeIntoRacks as jest.Mock).mockResolvedValue(undefined);
  });

  describe('create — dynamic warranty & open-return guard', () => {
    it('derives warranty from completedAt + warrantyDays when expiry is null', async () => {
      const order = makeOrder({
        warrantyExpiryDate: null,
        completedAt: new Date(Date.now() - 2 * DAY),
        warrantyDays: 5,
      });
      prisma.serviceOrder.findUnique.mockResolvedValue(order);
      prisma.serviceReturn.create.mockImplementation(async ({ data }: any) => ({
        id: 'sr-new',
        ...data,
        serviceOrder: { ...order, devicePassword: 'enc-secret' },
      }));

      const result = await service.create(
        {
          serviceOrderId: 'so-1',
          returnType: 'complaint',
          returnReason: '  Rusak lagi  ',
          customerComplaint: '  Mati total  ',
        } as any,
        'user-1',
      );

      expect(prisma.serviceReturn.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            returnReason: 'Rusak lagi',
            customerComplaint: 'Mati total',
            isWithinWarranty: true,
            isWithinReturnPeriod: true,
            status: 'pending',
          }),
        }),
      );
      expect(prisma.serviceStatusHistory.create).not.toHaveBeenCalled();
      expect(result.serviceOrder.devicePassword).toBeNull();
      expect(result.refundAmount).toBeNull();
    });

    it('uses warrantyExpiryDate when present (even if warrantyDays is 0)', async () => {
      const order = makeOrder({
        warrantyDays: 0,
        completedAt: new Date(Date.now() - 100 * DAY),
        warrantyExpiryDate: new Date(Date.now() + 2 * DAY),
      });
      prisma.serviceOrder.findUnique.mockResolvedValue(order);
      prisma.serviceReturn.create.mockResolvedValue({
        ...makeReturn(),
        serviceOrder: order,
      });

      await service.create(
        {
          serviceOrderId: 'so-1',
          returnType: 'warranty',
          returnReason: 'Masih garansi',
        } as any,
        'user-1',
      );

      expect(prisma.serviceReturn.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ isWithinWarranty: true }),
        }),
      );
    });

    it('rejects fast-close / zero-warranty orders with no expiry as outside warranty', async () => {
      const order = makeOrder({
        completedAt: new Date(),
        warrantyDays: 0,
        warrantyExpiryDate: null,
      });
      prisma.serviceOrder.findUnique.mockResolvedValue(order);

      await expect(
        service.create(
          {
            serviceOrderId: 'so-1',
            returnType: 'complaint',
            returnReason: 'Rusak',
            customerComplaint: 'Mati',
          } as any,
          'user-1',
        ),
      ).rejects.toThrow(/masa garansi/);
      expect(prisma.serviceReturn.create).not.toHaveBeenCalled();
    });

    it('rejects returns after warranty expiry', async () => {
      const order = makeOrder({
        warrantyExpiryDate: new Date(Date.now() - DAY),
        warrantyDays: 30,
      });
      prisma.serviceOrder.findUnique.mockResolvedValue(order);

      await expect(
        service.create(
          {
            serviceOrderId: 'so-1',
            returnType: 'warranty',
            returnReason: 'Lewat garansi',
          } as any,
          'user-1',
        ),
      ).rejects.toThrow(/masa garansi/);
    });

    it('blocks when any non-rejected return exists (pending/approved/resolved)', async () => {
      prisma.serviceOrder.findUnique.mockResolvedValue(makeOrder());
      prisma.serviceReturn.findFirst.mockResolvedValue({
        returnNumber: 'RET-OPEN',
        status: 'resolved',
      });

      await expect(
        service.create(
          {
            serviceOrderId: 'so-1',
            returnType: 'warranty',
            returnReason: 'Kembali',
          } as any,
          'user-1',
        ),
      ).rejects.toThrow(/RET-OPEN.*resolved|satu retur\/komplain/i);
      expect(prisma.serviceReturn.findFirst).toHaveBeenCalledWith({
        where: {
          serviceOrderId: 'so-1',
          status: { not: 'rejected' },
        },
      });
      expect(prisma.serviceReturn.create).not.toHaveBeenCalled();
    });

    it('allows another return only when prior return was rejected while warranty is active', async () => {
      const order = makeOrder({ warrantyExpiryDate: new Date(Date.now() + 5 * DAY) });
      prisma.serviceOrder.findUnique.mockResolvedValue(order);
      prisma.serviceReturn.findFirst.mockResolvedValue(null);
      prisma.serviceReturn.create.mockResolvedValue({
        ...makeReturn(),
        serviceOrder: order,
      });

      await expect(
        service.create(
          {
            serviceOrderId: 'so-1',
            returnType: 'warranty',
            returnReason: 'Retur kedua',
          } as any,
          'user-1',
        ),
      ).resolves.toBeDefined();
      expect(prisma.serviceReturn.create).toHaveBeenCalledTimes(1);
    });

    it('maps Prisma P2002 on serviceReturn.create to BadRequestException (race guard)', async () => {
      const order = makeOrder({ warrantyExpiryDate: new Date(Date.now() + 5 * DAY) });
      prisma.serviceOrder.findUnique.mockResolvedValue(order);
      prisma.serviceReturn.findFirst.mockResolvedValue(null);
      prisma.serviceReturn.create.mockRejectedValue({ code: 'P2002' });

      await expect(
        service.create(
          {
            serviceOrderId: 'so-1',
            returnType: 'warranty',
            returnReason: 'Retur race',
          } as any,
          'user-1',
        ),
      ).rejects.toThrow(/satu retur\/komplain/i);
    });

    it('rejects whitespace-only reason/complaint and non-done orders', async () => {
      await expect(
        service.create(
          {
            serviceOrderId: 'so-1',
            returnType: 'warranty',
            returnReason: '   ',
          } as any,
          'user-1',
        ),
      ).rejects.toThrow(/Alasan retur/);

      prisma.serviceOrder.findUnique.mockResolvedValue(makeOrder());
      await expect(
        service.create(
          {
            serviceOrderId: 'so-1',
            returnType: 'complaint',
            returnReason: 'Rusak',
            customerComplaint: '   ',
          } as any,
          'user-1',
        ),
      ).rejects.toThrow(/Komplain/);

      prisma.serviceOrder.findUnique.mockResolvedValue(
        makeOrder({ status: 'ready' }),
      );
      await expect(
        service.create(
          {
            serviceOrderId: 'so-1',
            returnType: 'warranty',
            returnReason: 'Belum selesai',
          } as any,
          'user-1',
        ),
      ).rejects.toThrow(/selesai/);
    });
  });

  describe('update — strict pending state & merged validation', () => {
    it('only allows pending returns and ignores flag override fields', async () => {
      prisma.serviceReturn.findUnique.mockResolvedValue(
        makeReturn({ status: 'pending' }),
      );
      prisma.serviceReturn.update.mockResolvedValue(makeReturn());

      await service.update(
        'sr-1',
        {
          returnReason: '  Alasan baru  ',
          isWithinWarranty: false,
          isWithinReturnPeriod: false,
        } as any,
        'user-1',
      );

      expect(prisma.serviceReturn.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ returnReason: 'Alasan baru' }),
        }),
      );
      const updateData = prisma.serviceReturn.update.mock.calls[0][0].data;
      expect(updateData).not.toHaveProperty('isWithinWarranty');
      expect(updateData).not.toHaveProperty('isWithinReturnPeriod');
    });

    it('validates merged returnType + customerComplaint', async () => {
      prisma.serviceReturn.findUnique.mockResolvedValue(
        makeReturn({
          status: 'pending',
          returnType: 'warranty',
          customerComplaint: null,
        }),
      );

      await expect(
        service.update(
          'sr-1',
          { returnType: 'complaint' } as any,
          'user-1',
        ),
      ).rejects.toThrow(/Keluhan pelanggan/);

      prisma.serviceReturn.findUnique.mockResolvedValue(
        makeReturn({ status: 'investigating' }),
      );
      await expect(
        service.update('sr-1', { returnReason: 'x' } as any, 'user-1'),
      ).rejects.toThrow(/pending/);
    });
  });

  describe('approve — refund caps per resolution type', () => {
    const setupApprove = (order: any, priorResolved: any[] = []) => {
      const ret = makeReturn({ status: 'pending', serviceOrder: order });
      prisma.serviceReturn.findUnique.mockResolvedValue(ret);
      prisma.serviceReturn.findMany.mockResolvedValue(priorResolved);
      prisma.serviceReturn.update.mockImplementation(async ({ data }: any) => ({
        ...ret,
        ...data,
        serviceOrder: order,
      }));
      return ret;
    };

    it('caps refund at paidAmount minus prior resolved refunds', async () => {
      const order = makeOrder({
        paymentStatus: 'partial',
        downPayment: new Decimal(50000),
        finalPrice: new Decimal(100000),
        totalPrice: new Decimal(100000),
      });
      setupApprove(order, [{ refundAmount: new Decimal(10000) }]);

      await expect(
        service.approve(
          'sr-1',
          { resolutionType: 'refund', resolution: 'Kembali dana', refundAmount: 40001 } as any,
          'user-1',
        ),
      ).rejects.toThrow(/melebihi/);
      expect(prisma.serviceReturn.update).not.toHaveBeenCalled();

      await service.approve(
        'sr-1',
        { resolutionType: 'refund', resolution: '  Kembali dana  ', refundAmount: 40000 } as any,
        'user-1',
      );

      const updateData = prisma.serviceReturn.update.mock.calls[0][0].data;
      expect(updateData.status).toBe('approved');
      expect(updateData.resolution).toBe('Kembali dana');
      expect(updateData.refundAmount).toEqual(new Decimal(40000));
      expect(prisma.serviceStatusHistory.create).not.toHaveBeenCalled();
    });

    it('uses finalPrice/totalPrice when paymentStatus is paid', async () => {
      const order = makeOrder({
        paymentStatus: 'paid',
        downPayment: new Decimal(0),
        finalPrice: new Decimal(150000),
        totalPrice: new Decimal(160000),
      });
      setupApprove(order);

      await expect(
        service.approve(
          'sr-1',
          { resolutionType: 'refund', resolution: 'Refund', refundAmount: 150001 } as any,
          'user-1',
        ),
      ).rejects.toThrow(/melebihi/);

      await service.approve(
        'sr-1',
        { resolutionType: 'refund', resolution: 'Refund', refundAmount: 150000 } as any,
        'user-1',
      );
      expect(prisma.serviceReturn.update).toHaveBeenCalled();
    });

    it('requires positive refund amount for refund/discount', async () => {
      setupApprove(makeOrder());

      await expect(
        service.approve(
          'sr-1',
          { resolutionType: 'refund', resolution: 'Refund' } as any,
          'user-1',
        ),
      ).rejects.toThrow(/lebih dari 0/);
      await expect(
        service.approve(
          'sr-1',
          { resolutionType: 'refund', resolution: 'Refund', refundAmount: 0 } as any,
          'user-1',
        ),
      ).rejects.toThrow(/lebih dari 0/);
      await expect(
        service.approve(
          'sr-1',
          { resolutionType: 'discount', resolution: 'Diskon' } as any,
          'user-1',
        ),
      ).rejects.toThrow(/lebih dari 0/);
    });

    it('caps discount at remaining order total', async () => {
      const order = makeOrder({
        paymentStatus: 'pending',
        downPayment: new Decimal(0),
        finalPrice: new Decimal(100000),
      });
      setupApprove(order, [{ refundAmount: new Decimal(30000) }]);

      await expect(
        service.approve(
          'sr-1',
          { resolutionType: 'discount', resolution: 'Diskon', refundAmount: 70001 } as any,
          'user-1',
        ),
      ).rejects.toThrow(/total order/);

      await service.approve(
        'sr-1',
        { resolutionType: 'discount', resolution: 'Diskon', refundAmount: 70000 } as any,
        'user-1',
      );
      expect(prisma.serviceReturn.update).toHaveBeenCalled();
    });

    it('rejects refundAmount > 0 for re-service/replacement and stores null', async () => {
      setupApprove(makeOrder());

      await expect(
        service.approve(
          'sr-1',
          { resolutionType: 're-service', resolution: 'Kerjakan ulang', refundAmount: 1 } as any,
          'user-1',
        ),
      ).rejects.toThrow(/tidak diperbolehkan/);
      await expect(
        service.approve(
          'sr-1',
          { resolutionType: 'replacement', resolution: 'Ganti unit', refundAmount: 5000 } as any,
          'user-1',
        ),
      ).rejects.toThrow(/tidak diperbolehkan/);

      await service.approve(
        'sr-1',
        {
          resolutionType: 're-service',
          resolution: 'Kerjakan ulang',
          refundAmount: 0,
        } as any,
        'user-1',
      );
      const data = prisma.serviceReturn.update.mock.calls[0][0].data;
      expect(data.refundAmount).toBeNull();
      expect(data.resolutionType).toBe('re-service');
    });

    it('validates refundMethod via payment method resolver', async () => {
      setupApprove(makeOrder());
      prisma.paymentMethod.findFirst.mockResolvedValue({
        code: 'cash',
        name: 'Tunai',
        isActive: true,
        showInSr: true,
      });

      await service.approve(
        'sr-1',
        {
          resolutionType: 'refund',
          resolution: 'Refund',
          refundAmount: 1000,
          refundMethod: 'Tunai',
        } as any,
        'user-1',
      );
      expect(prisma.paymentMethod.findFirst).toHaveBeenCalledWith(
        expect.objectContaining({ where: { code: 'cash', deletedAt: null } }),
      );
      expect(prisma.serviceReturn.update.mock.calls[0][0].data.refundMethod).toBe(
        'cash',
      );

      prisma.serviceReturn.update.mockClear();
      prisma.paymentMethod.findFirst.mockResolvedValue(null);
      await expect(
        service.approve(
          'sr-1',
          {
            resolutionType: 'refund',
            resolution: 'Refund',
            refundAmount: 1000,
            refundMethod: 'emas',
          } as any,
          'user-1',
        ),
      ).rejects.toThrow(/tidak dikenal/);
      expect(prisma.serviceReturn.update).not.toHaveBeenCalled();
    });

    it('validates explicit coaId is active non-header', async () => {
      setupApprove(makeOrder());
      const coaId = '11111111-1111-4111-8111-111111111111';

      prisma.chartOfAccount.findFirst.mockResolvedValue(null);
      await expect(
        service.approve(
          'sr-1',
          {
            resolutionType: 'refund',
            resolution: 'Refund',
            refundAmount: 1000,
            coaId,
          } as any,
          'user-1',
        ),
      ).rejects.toThrow(/CoA/);
      expect(prisma.serviceReturn.update).not.toHaveBeenCalled();

      prisma.chartOfAccount.findFirst.mockResolvedValue({ id: coaId });
      await service.approve(
        'sr-1',
        {
          resolutionType: 'refund',
          resolution: 'Refund',
          refundAmount: 1000,
          coaId,
        } as any,
        'user-1',
      );
      expect(prisma.chartOfAccount.findFirst).toHaveBeenCalledWith({
        where: { id: coaId, isActive: true, isHeader: false },
        select: { id: true },
      });
      expect(prisma.serviceReturn.update.mock.calls[0][0].data.coaId).toBe(coaId);
    });

    it('rejects retired investigating status', async () => {
      setupApprove(makeOrder());
      prisma.serviceReturn.findUnique.mockResolvedValue(
        makeReturn({ status: 'investigating', serviceOrder: makeOrder() }),
      );
      await expect(
        service.approve(
          'sr-1',
          { resolutionType: 're-service', resolution: 'x' } as any,
          'user-1',
        ),
      ).rejects.toThrow(/pending/);
      expect(prisma.serviceReturn.update).not.toHaveBeenCalled();
    });
  });

  describe('resolve — approved guard, concurrency, restock, journal', () => {
    const setupResolve = (ret: any, txOverrides: any = {}) => {
      prisma.serviceReturn.findUnique.mockResolvedValue(ret);
      const tx: any = { ...makeResolveTx(ret), ...txOverrides };
      // Keep nested delegates merged when caller overrides only one method.
      if (txOverrides.stockOpname) {
        tx.stockOpname = {
          ...makeResolveTx(ret).stockOpname,
          ...txOverrides.stockOpname,
        };
      }
      if (txOverrides.productStock) {
        tx.productStock = {
          ...makeResolveTx(ret).productStock,
          ...txOverrides.productStock,
        };
      }
      if (txOverrides.serviceReturn) {
        tx.serviceReturn = {
          ...makeResolveTx(ret).serviceReturn,
          ...txOverrides.serviceReturn,
        };
      }
      if (txOverrides.serviceOrder) {
        tx.serviceOrder = {
          ...makeResolveTx(ret).serviceOrder,
          ...txOverrides.serviceOrder,
        };
      }
      prisma.$transaction.mockImplementation(async (fn: any) => fn(tx));
      return tx;
    };

    it.each(['pending', 'rejected', 'resolved'])(
      'rejects %s return before starting a transaction',
      async (status) => {
        const ret = makeReturn({
          status,
          resolutionType: 'refund',
          refundAmount: new Decimal(50000),
          serviceOrder: makeOrder(),
        });
        prisma.serviceReturn.findUnique.mockResolvedValue(ret);

        await expect(
          service.resolve('sr-1', 'user-1', {}),
        ).rejects.toThrow(/approved/);
        expect(prisma.$transaction).not.toHaveBeenCalled();
      },
    );

    it('auto-creates follow-up SR (-C{n}) atomically when resolving re-service without newServiceOrderId', async () => {
      const originalOrder = makeOrder({
        serviceNumber: 'SR260626-001',
        invoiceNumber: 'SR260626-001',
        assignedTechnicianId: 'tech-1',
        recipientStaffId: 'staff-1',
        completenessItems: [{ name: 'Charger', checked: true }],
        accessoriesIncluded: ['case'],
      });
      const ret = makeReturn({
        status: 'approved',
        resolutionType: 're-service',
        newServiceOrderId: null,
        customerComplaint: 'Layar blank lagi',
        returnReason: 'Masih rusak',
        serviceOrder: originalOrder,
      });
      const tx = setupResolve(ret, {
        serviceOrder: {
          findMany: jest.fn(async () => [
            { serviceNumber: 'SR260626-001-C1', invoiceNumber: 'SR260626-001-C1' },
          ]),
          create: jest.fn(async ({ data }: any) => ({ id: 'so-follow', ...data })),
        },
        serviceReturn: {
          update: jest.fn(async ({ data }: any) => ({ ...ret, ...data })),
        },
        user: {
          findMany: jest.fn(async () => [{ id: 'tech-1' }, { id: 'staff-1' }]),
        },
      } as any);

      const result = await service.resolve('sr-1', 'user-1', {});

      expect(tx.serviceOrder.create).toHaveBeenCalledTimes(1);
      const data = tx.serviceOrder.create.mock.calls[0][0].data;
      expect(data).toEqual(
        expect.objectContaining({
          serviceNumber: 'SR260626-001-C2',
          invoiceNumber: 'SR260626-001-C2',
          parentServiceOrderId: 'so-1',
          status: 'pending',
          priority: 'urgent',
          branchId: 'br-1',
          customerId: 'cust-1',
          warehouseId: 'wh-src',
          deviceType: 'handphone',
          warrantyDays: 7,
          assignedTechnicianId: 'tech-1',
          recipientStaffId: 'staff-1',
          createdBy: 'user-1',
          completenessItems: [{ name: 'Charger', checked: true }],
          accessoriesIncluded: ['case'],
        }),
      );
      expect(new Decimal(data.estimatedCost).toNumber()).toBe(0);
      expect(new Decimal(data.totalPrice).toNumber()).toBe(0);
      expect(data.complaint).toContain('RET-SRV-1');
      expect(data.complaint).toContain('SR260626-001');
      expect(tx.serviceReturn.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'sr-1' },
          data: expect.objectContaining({ newServiceOrderId: 'so-follow' }),
        }),
      );
      expect(tx.serviceStatusHistory.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            serviceOrderId: 'so-follow',
            status: 'pending',
          }),
        }),
      );
      expect(tx.serviceStatusHistory.create).not.toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ serviceOrderId: 'so-1' }),
        }),
      );
      expect(result.status).toBe('resolved');
    });

    it('reuses existing newServiceOrderId without creating another follow-up SR', async () => {
      const ret = makeReturn({
        status: 'approved',
        resolutionType: 're-service',
        newServiceOrderId: 'so-existing',
        serviceOrder: makeOrder(),
      });
      const tx = setupResolve(ret, {
        serviceOrder: {
          create: jest.fn(),
        },
      } as any);

      await service.resolve('sr-1', 'user-1', {});

      expect(tx.serviceOrder.create).not.toHaveBeenCalled();
      expect(tx.serviceStatusHistory.create).not.toHaveBeenCalled();
    });

    it('uses conditional updateMany and prevents concurrent double resolve', async () => {
      const ret = makeReturn({
        status: 'approved',
        resolutionType: 'refund',
        refundAmount: new Decimal(50000),
        serviceOrder: makeOrder(),
      });
      const tx = setupResolve(ret, {
        serviceReturn: {
          updateMany: jest.fn(async () => ({ count: 0 })),
        },
      });

      await expect(service.resolve('sr-1', 'user-1', {})).rejects.toThrow(
        /sudah diproses/,
      );
      expect(tx.serviceReturn.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'sr-1', status: 'approved' },
        }),
      );
      expect(deps.journal.postAutoEntry).not.toHaveBeenCalled();
      expect(tx.productStock.upsert).not.toHaveBeenCalled();
    });

    it('does not restock when restockParts is false', async () => {
      const order = makeOrder({
        partsUsed: [
          {
            id: 'p-1',
            productId: 'prod-1',
            purchaseType: 'internal',
            quantity: new Decimal(1),
            unitCost: new Decimal(10000),
            totalCost: new Decimal(10000),
          },
        ],
      });
      const ret = makeReturn({
        status: 'approved',
        resolutionType: 'refund',
        refundAmount: new Decimal(50000),
        restockParts: false,
        serviceOrder: order,
      });
      const tx = setupResolve(ret);

      await service.resolve('sr-1', 'user-1', {});

      expect(tx.warehouse.findFirst).not.toHaveBeenCalled();
      expect(tx.productStock.upsert).not.toHaveBeenCalled();
      expect(tx.stockMovement.create).not.toHaveBeenCalled();
      expect(deps.costing.createLot).not.toHaveBeenCalled();
      const input = deps.journal.postAutoEntry.mock.calls[0][1];
      expect(lineFor(input, accounts.SERVICE_RETURN.id, 'debit')?.debitAmount).toBe(
        50000,
      );
      expect(lineFor(input, accounts.INVENTORY.id, 'debit')).toBeUndefined();
    });

    it('restocks internal parts to dynamic Central BAD with freeze guard, open-opname log, FIFO lot and rack placement', async () => {
      const order = makeOrder({
        partsUsed: [
          {
            id: 'p-1',
            productId: 'prod-1',
            purchaseType: 'internal',
            quantity: new Decimal(2),
            unitCost: new Decimal(30000),
            totalCost: new Decimal(60000),
            product: { categoryId: 'cat-1', grade: 'A', gradeId: 'grade-1' },
          },
        ],
      });
      const ret = makeReturn({
        status: 'approved',
        resolutionType: 'replacement',
        refundAmount: null,
        restockParts: true,
        serviceOrder: order,
      });
      const tx = setupResolve(ret, {
        stockOpname: {
          findFirst: jest.fn(async () => null),
          findMany: jest.fn(async () => [{ id: 'op-1', warehouseId: 'wh-bad' }]),
        },
      });

      await service.resolve('sr-1', 'user-1', {});

      expect(tx.warehouse.findFirst).toHaveBeenCalledWith({
        where: {
          type: 'BAD',
          scope: 'SYSTEM',
          isActive: true,
          deletedAt: null,
        },
      });
      expect(tx.stockOpname.findFirst).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            warehouseId: 'wh-bad',
            opnameType: 'FREEZE',
            status: { in: ['draft', 'counting', 'completed'] },
          }),
        }),
      );
      expect(tx.productStock.upsert).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            productId_warehouseId: {
              productId: 'prod-1',
              warehouseId: 'wh-bad',
            },
          },
          create: expect.objectContaining({
            productId: 'prod-1',
            warehouseId: 'wh-bad',
            quantityAvailable: new Decimal(7),
          }),
          update: { quantityAvailable: new Decimal(7) },
        }),
      );
      expect(tx.stockMovement.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            productId: 'prod-1',
            warehouseId: 'wh-bad',
            movementType: 'IN',
            referenceType: 'SERVICE_RETURN',
            referenceId: 'sr-1',
            quantityBefore: new Decimal(5),
            quantityAfter: new Decimal(7),
            unitCost: new Decimal(30000),
            createdBy: 'user-1',
          }),
        }),
      );
      expect(deps.costing.createLot).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({
          productId: 'prod-1',
          warehouseId: 'wh-bad',
          sourceType: 'SERVICE_RETURN',
          sourceId: 'sr-1',
          unitCost: new Decimal(30000),
          quantity: new Decimal(2),
        }),
      );
      expect(tx.opnameMovement.createMany).toHaveBeenCalledWith({
        data: [
          expect.objectContaining({
            opnameId: 'op-1',
            productId: 'prod-1',
            movementType: 'INBOUND',
            quantityChange: 2,
            referenceType: 'SERVICE_RETURN',
            referenceId: 'sr-1',
          }),
        ],
      });
      expect(placeIntoRacks).toHaveBeenCalledWith(
        tx,
        expect.objectContaining({
          warehouseId: 'wh-bad',
          quantity: 2,
          isBad: true,
        }),
      );
      const input = deps.journal.postAutoEntry.mock.calls[0][1];
      expect(
        lineFor(input, accounts.INVENTORY.id, 'debit')?.debitAmount,
      ).toBe(60000);
      expect(lineFor(input, accounts.COGS.id, 'credit')?.creditAmount).toBe(60000);
    });

    it('blocks restock when Central BAD is frozen', async () => {
      const order = makeOrder({
        partsUsed: [
          {
            id: 'p-1',
            productId: 'prod-1',
            purchaseType: 'internal',
            quantity: new Decimal(1),
            unitCost: new Decimal(30000),
            totalCost: new Decimal(30000),
          },
        ],
      });
      const ret = makeReturn({
        status: 'approved',
        resolutionType: 'replacement',
        restockParts: true,
        serviceOrder: order,
      });
      const tx = setupResolve(ret, {
        stockOpname: {
          findFirst: jest.fn(async () => ({
            opnameNumber: 'OPN-FREEZE',
            status: 'counting',
          })),
        },
      });

      await expect(service.resolve('sr-1', 'user-1', {})).rejects.toThrow(
        /frozen/i,
      );
      expect(tx.productStock.upsert).not.toHaveBeenCalled();
      expect(tx.stockMovement.create).not.toHaveBeenCalled();
      expect(deps.costing.createLot).not.toHaveBeenCalled();
    });

    it('filters restockedPartIds to internal parts and journals only exact restocked cost', async () => {
      const p1 = '11111111-1111-4111-8111-111111111111';
      const p2 = '22222222-2222-4222-8222-222222222222';
      const p3 = '33333333-3333-4333-8333-333333333333';
      const order = makeOrder({
        partsUsed: [
          {
            id: p1,
            productId: 'prod-1',
            purchaseType: 'internal',
            quantity: new Decimal(2),
            unitCost: new Decimal(30000),
            totalCost: new Decimal(60000),
          },
          {
            id: p2,
            productId: 'prod-2',
            purchaseType: 'external',
            quantity: new Decimal(1),
            unitCost: new Decimal(99999),
            totalCost: new Decimal(99999),
          },
          {
            id: p3,
            productId: 'prod-3',
            purchaseType: 'internal',
            quantity: new Decimal(1),
            unitCost: new Decimal(10000),
            totalCost: new Decimal(10000),
          },
        ],
      });
      const ret = makeReturn({
        status: 'approved',
        resolutionType: 'replacement',
        restockParts: false,
        serviceOrder: order,
      });
      const tx = setupResolve(ret);

      await service.resolve('sr-1', 'user-1', {
        restockParts: true,
        restockedPartIds: [p1],
      });

      expect(tx.productStock.upsert).toHaveBeenCalledTimes(1);
      expect(tx.productStock.upsert).toHaveBeenCalledWith(
        expect.objectContaining({
          create: expect.objectContaining({ productId: 'prod-1' }),
        }),
      );
      expect(tx.serviceReturn.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            restockParts: true,
            restockedPartIds: [p1],
          }),
        }),
      );
      expect(deps.costing.createLot).toHaveBeenCalledTimes(1);
      const input = deps.journal.postAutoEntry.mock.calls[0][1];
      expect(
        lineFor(input, accounts.INVENTORY.id, 'debit')?.debitAmount,
      ).toBe(60000);
    });

    it('restocks all internal parts and excludes external parts when no ids given', async () => {
      const p1 = '11111111-1111-4111-8111-111111111111';
      const p2 = '22222222-2222-4222-8222-222222222222';
      const p3 = '33333333-3333-4333-8333-333333333333';
      const order = makeOrder({
        partsUsed: [
          {
            id: p1,
            productId: 'prod-1',
            purchaseType: 'internal',
            quantity: new Decimal(2),
            unitCost: new Decimal(30000),
            totalCost: new Decimal(60000),
          },
          {
            id: p2,
            productId: 'prod-2',
            purchaseType: 'external',
            quantity: new Decimal(1),
            unitCost: new Decimal(99999),
            totalCost: new Decimal(99999),
          },
          {
            id: p3,
            productId: 'prod-3',
            purchaseType: 'internal',
            quantity: new Decimal(1),
            unitCost: new Decimal(10000),
            totalCost: new Decimal(10000),
          },
        ],
      });
      const ret = makeReturn({
        status: 'approved',
        resolutionType: 'replacement',
        restockParts: true,
        serviceOrder: order,
      });
      const tx = setupResolve(ret);

      await service.resolve('sr-1', 'user-1', {});

      expect(tx.productStock.upsert).toHaveBeenCalledTimes(2);
      expect(tx.productStock.upsert).not.toHaveBeenCalledWith(
        expect.objectContaining({
          create: expect.objectContaining({ productId: 'prod-2' }),
        }),
      );
      const input = deps.journal.postAutoEntry.mock.calls[0][1];
      expect(
        lineFor(input, accounts.INVENTORY.id, 'debit')?.debitAmount,
      ).toBe(70000);
    });

    it('splits PPN_OUT proportionally for refunds when order.taxPpn is true', async () => {
      const order = makeOrder({
        taxPpn: true,
        taxAmount: new Decimal(11000),
        finalPrice: new Decimal(100000),
        totalPrice: new Decimal(111000),
        paymentMethod: 'cash',
      });
      const ret = makeReturn({
        status: 'approved',
        resolutionType: 'refund',
        refundAmount: new Decimal(111000),
        restockParts: false,
        serviceOrder: order,
      });
      setupResolve(ret);

      await service.resolve('sr-1', 'user-1', {});

      const input = deps.journal.postAutoEntry.mock.calls[0][1];
      expect(
        lineFor(input, accounts.SERVICE_RETURN.id, 'debit')?.debitAmount,
      ).toBe(100000);
      expect(lineFor(input, accounts.PPN_OUT.id, 'debit')?.debitAmount).toBe(
        11000,
      );
      expect(lineFor(input, accounts.CASH_SRV.id, 'credit')?.creditAmount).toBe(
        111000,
      );
      expect(lineFor(input, accounts.INVENTORY.id, 'debit')).toBeUndefined();
    });

    it('resolves refund account priority: explicit coaId -> refundMethod -> discount AR -> order.paymentMethod', async () => {
      const coaId = '11111111-1111-4111-8111-111111111111';
      const baseOrder = makeOrder({
        paymentMethod: 'cash',
      });
      const retExplicit = makeReturn({
        status: 'approved',
        resolutionType: 'refund',
        refundAmount: new Decimal(1000),
        coaId,
        restockParts: false,
        serviceOrder: baseOrder,
      });
      setupResolve(retExplicit);
      await service.resolve('sr-1', 'user-1', {});
      expect(deps.coa.resolve).toHaveBeenCalledWith(
        expect.anything(),
        'SERVICE_RETURN',
        expect.objectContaining({ explicitCoaId: coaId, branchId: 'br-1' }),
      );

      jest.clearAllMocks();
      deps = makeDeps();
      service = new ServiceReturnsService(
        prisma as any,
        ordersService as any,
        deps.coa as any,
        deps.journal as any,
        deps.costing as any,
      );
      const retMethod = makeReturn({
        status: 'approved',
        resolutionType: 'discount',
        refundAmount: new Decimal(1000),
        refundMethod: 'deposit',
        restockParts: false,
        serviceOrder: baseOrder,
      });
      setupResolve(retMethod);
      await service.resolve('sr-1', 'user-1', {});
      expect(deps.coa.resolve).toHaveBeenCalledWith(
        expect.anything(),
        'DEPOSIT_SRV',
        { branchId: 'br-1' },
      );

      jest.clearAllMocks();
      deps = makeDeps();
      service = new ServiceReturnsService(
        prisma as any,
        ordersService as any,
        deps.coa as any,
        deps.journal as any,
        deps.costing as any,
      );
      const retDiscount = makeReturn({
        status: 'approved',
        resolutionType: 'discount',
        refundAmount: new Decimal(1000),
        restockParts: false,
        serviceOrder: makeOrder({ paymentMethod: 'cash' }),
      });
      setupResolve(retDiscount);
      await service.resolve('sr-1', 'user-1', {});
      expect(deps.coa.resolve).toHaveBeenCalledWith(
        expect.anything(),
        'AR',
        { branchId: 'br-1' },
      );

      jest.clearAllMocks();
      deps = makeDeps();
      service = new ServiceReturnsService(
        prisma as any,
        ordersService as any,
        deps.coa as any,
        deps.journal as any,
        deps.costing as any,
      );
      const retFallback = makeReturn({
        status: 'approved',
        resolutionType: 'refund',
        refundAmount: new Decimal(1000),
        restockParts: false,
        serviceOrder: makeOrder({ paymentMethod: 'transfer' }),
      });
      setupResolve(retFallback);
      await service.resolve('sr-1', 'user-1', {});
      expect(deps.coa.resolveSettlementAccount).toHaveBeenCalledWith(
        expect.anything(),
        { branchId: 'br-1', line: 'SRV', paymentMethod: 'transfer' },
      );
    });

    it('marks ServiceOrder.paymentStatus refunded when cumulative resolved refunds reach threshold', async () => {
      const order = makeOrder({
        paymentStatus: 'paid',
        finalPrice: new Decimal(100000),
        totalPrice: new Decimal(100000),
      });
      const ret = makeReturn({
        status: 'approved',
        resolutionType: 'refund',
        refundAmount: new Decimal(100000),
        restockParts: false,
        serviceOrder: order,
      });
      const tx = setupResolve(ret, {
        serviceReturn: {
          findMany: jest.fn(async () => [
            { refundAmount: new Decimal(100000) },
          ]),
        },
      });

      await service.resolve('sr-1', 'user-1', {});

      expect(tx.serviceOrder.update).toHaveBeenCalledWith({
        where: { id: 'so-1' },
        data: { paymentStatus: 'refunded' },
      });
      expect(tx.serviceStatusHistory.create).not.toHaveBeenCalled();
    });

    it('sanitizes devicePassword and normalizes refundAmount on resolve response', async () => {
      const order = makeOrder();
      const ret = makeReturn({
        status: 'approved',
        resolutionType: 'refund',
        refundAmount: new Decimal(50000),
        restockParts: false,
        serviceOrder: order,
      });
      setupResolve(ret, {
        serviceReturn: {
          findUnique: jest.fn(async () => ({
            ...ret,
            status: 'resolved',
            refundAmount: new Decimal(50000),
            serviceOrder: { ...order, devicePassword: 'enc-secret' },
          })),
        },
      });

      const result = await service.resolve('sr-1', 'user-1', {});

      expect(result.serviceOrder.devicePassword).toBeNull();
      expect(result.refundAmount).toBe(50000);
      expect(typeof result.refundAmount).toBe('number');
    });
  });

  describe('createReService', () => {
    const setupReService = (over: Record<string, any> = {}) => {
      const originalOrder = makeOrder({
        devicePassword: 'enc-secret',
        warehouseId: 'wh-src',
      });
      const ret = makeReturn({
        status: 'approved',
        resolutionType: 're-service',
        newServiceOrderId: null,
        serviceOrder: originalOrder,
        ...over,
      });
      prisma.serviceReturn.findUnique.mockResolvedValue(ret);
      ordersService.create.mockResolvedValue({ id: 'so-new' });
      const tx = {
        serviceReturn: {
          updateMany: jest.fn(async () => ({ count: 1 })),
          update: jest.fn(async ({ data }: any) => ({
            ...ret,
            ...data,
            serviceOrder: { ...originalOrder, devicePassword: 'enc-secret' },
            newServiceOrder: { id: 'so-new', devicePassword: 'enc-secret' },
          })),
        },
      };
      prisma.$transaction.mockImplementation(async (fn: any) => fn(tx));
      return { ret, tx };
    };

    it('requires approved re-service return without existing new order', async () => {
      prisma.serviceReturn.findUnique.mockResolvedValue(
        makeReturn({
          status: 'pending',
          resolutionType: 're-service',
          serviceOrder: makeOrder(),
        }),
      );
      await expect(
        service.createReService('sr-1', {}, 'user-1'),
      ).rejects.toThrow(/approved/);

      prisma.serviceReturn.findUnique.mockResolvedValue(
        makeReturn({
          status: 'approved',
          resolutionType: 'refund',
          serviceOrder: makeOrder(),
        }),
      );
      await expect(
        service.createReService('sr-1', {}, 'user-1'),
      ).rejects.toThrow(/resolusi re-service/);

      prisma.serviceReturn.findUnique.mockResolvedValue(
        makeReturn({
          status: 'approved',
          resolutionType: 're-service',
          newServiceOrderId: 'so-existing',
          serviceOrder: makeOrder(),
        }),
      );
      await expect(
        service.createReService('sr-1', {}, 'user-1'),
      ).rejects.toThrow(/sudah dibuat/);
    });

    it('creates re-service honoring priority, copying warehouseId, omitting devicePassword, inside tx', async () => {
      const { tx } = setupReService();

      const result = await service.createReService(
        'sr-1',
        { priority: 'normal', notes: 'cek ulang' } as any,
        'user-1',
      );

      expect(tx.serviceReturn.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            id: 'sr-1',
            status: 'approved',
            resolutionType: 're-service',
            newServiceOrderId: null,
          },
        }),
      );
      expect(ordersService.create).toHaveBeenCalledTimes(1);
      const payload = ordersService.create.mock.calls[0][0];
      expect(payload.priority).toBe('normal');
      expect(payload.warehouseId).toBe('wh-src');
      expect(payload).not.toHaveProperty('devicePassword');
      expect(ordersService.create).toHaveBeenCalledWith(
        expect.any(Object),
        'user-1',
        'br-1',
      );
      expect(tx.serviceReturn.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ newServiceOrderId: 'so-new' }),
        }),
      );
      expect(result.serviceOrder.devicePassword).toBeNull();
      expect(result.newServiceOrder?.devicePassword).toBeNull();
    });

    it('defaults priority to urgent and rejects concurrent claim losing', async () => {
      const { tx } = setupReService();
      await service.createReService('sr-1', {}, 'user-1');
      expect(ordersService.create.mock.calls[0][0].priority).toBe('urgent');

      ordersService.create.mockClear();
      tx.serviceReturn.updateMany.mockResolvedValue({ count: 0 });
      await expect(
        service.createReService('sr-1', {}, 'user-1'),
      ).rejects.toThrow(/sudah dibuat/);
      expect(ordersService.create).not.toHaveBeenCalled();
    });

    it('creates follow-up SR via tx (atomic) with shared invoice number and parent link', async () => {
      const originalOrder = makeOrder({
        serviceNumber: 'SR260626-005',
        invoiceNumber: 'SR260626-005',
        devicePassword: 'enc-secret',
        warehouseId: 'wh-src',
        completenessItems: [{ name: 'Box', checked: true }],
      });
      const ret = makeReturn({
        status: 'approved',
        resolutionType: 're-service',
        newServiceOrderId: null,
        serviceOrder: originalOrder,
      });
      prisma.serviceReturn.findUnique.mockResolvedValue(ret);
      const tx = {
        serviceReturn: {
          updateMany: jest.fn(async () => ({ count: 1 })),
          update: jest.fn(async ({ data }: any) => ({
            ...ret,
            ...data,
            newServiceOrder: { id: 'so-follow', serviceNumber: 'SR260626-005-C1' },
          })),
        },
        serviceOrder: {
          findMany: jest.fn(async () => []),
          create: jest.fn(async ({ data }: any) => ({ id: 'so-follow', ...data })),
        },
        serviceStatusHistory: { create: jest.fn(async () => ({})) },
      };
      prisma.$transaction.mockImplementation(async (fn: any) => fn(tx));

      await service.createReService('sr-1', { notes: 'cek ulang' } as any, 'user-1');

      expect(ordersService.create).not.toHaveBeenCalled();
      const data = tx.serviceOrder.create.mock.calls[0][0].data;
      expect(data).toEqual(
        expect.objectContaining({
          serviceNumber: 'SR260626-005-C1',
          invoiceNumber: 'SR260626-005-C1',
          parentServiceOrderId: 'so-1',
          priority: 'urgent',
          status: 'pending',
          completenessItems: [{ name: 'Box', checked: true }],
        }),
      );
      expect(data).not.toHaveProperty('devicePassword');
      expect(new Decimal(data.estimatedCost).toNumber()).toBe(0);
      expect(new Decimal(data.totalPrice).toNumber()).toBe(0);
      expect(data.complaint).toContain('RET-SRV-1');
      expect(data.complaint).toContain('SR260626-005');
      expect(data.complaint).toContain('Faktur SR260626-005');
      expect(tx.serviceStatusHistory.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ serviceOrderId: 'so-follow', status: 'pending' }),
        }),
      );
      expect(tx.serviceReturn.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ newServiceOrderId: 'so-follow' }),
        }),
      );
    });
  });

  describe('findAll — branch scoping, filters & response normalization', () => {
    it('applies branch constraint top-level even when searching returnNumber', async () => {
      prisma.serviceReturn.findMany.mockResolvedValue([]);
      await service.findAll({
        search: 'RET-SRV-1',
        branchId: 'br-1',
        serviceOrderId: 'so-1',
        limit: 500,
        page: 1,
      });

      const args = prisma.serviceReturn.findMany.mock.calls[0][0];
      expect(args.take).toBe(100);
      expect(args.where.serviceOrder).toEqual({ branchId: 'br-1' });
      expect(args.where.serviceOrderId).toBe('so-1');
      expect(args.where.AND).toBeDefined();
    });

    it('clamps limit to minimum 1 and normalizes refundAmount / strips password', async () => {
      prisma.serviceReturn.findMany.mockResolvedValue([
        {
          id: 'sr-1',
          refundAmount: new Decimal(12500),
          serviceOrder: { id: 'so-1', devicePassword: 'enc-secret' },
        },
      ]);
      prisma.serviceReturn.count.mockResolvedValue(1);
      const result = await service.findAll({ limit: 0, branchIds: ['br-1'] });

      expect(prisma.serviceReturn.findMany.mock.calls[0][0].take).toBe(1);
      expect(prisma.serviceReturn.findMany.mock.calls[0][0].where.serviceOrder).toEqual({
        branchId: { in: ['br-1'] },
      });
      expect(result.data[0].refundAmount).toBe(12500);
      expect(result.data[0].serviceOrder.devicePassword).toBeNull();
    });
  });
});

describe('ServiceReturnsController — permissions & branch scoping', () => {
  let controller: ServiceReturnsController;
  let service: any;

  const req = (user: any) => ({ user }) as any;
  const fullUser = {
    id: 'u-1',
    roles: ['CS'],
    branchIds: ['br-1'],
    permissions: [
      'service.return.view',
      'service.return.create',
      'service.return.edit',
      'service.return.approve',
    ],
  };

  beforeEach(() => {
    service = {
      create: jest.fn().mockResolvedValue({ id: 'sr-1' }),
      findAll: jest.fn().mockResolvedValue({ data: [], meta: {} }),
      findById: jest.fn().mockResolvedValue({ id: 'sr-1' }),
      update: jest.fn().mockResolvedValue({ id: 'sr-1' }),
      approve: jest.fn().mockResolvedValue({ id: 'sr-1' }),
      reject: jest.fn().mockResolvedValue({ id: 'sr-1' }),
      createReService: jest.fn().mockResolvedValue({ id: 'sr-1' }),
      resolve: jest.fn().mockResolvedValue({ id: 'sr-1' }),
      getReturnAccessScope: jest.fn().mockResolvedValue({ id: 'sr-1', branchId: 'br-1' }),
      getOrderAccessScope: jest.fn().mockResolvedValue({ id: 'so-1', branchId: 'br-1' }),
    };
    controller = new ServiceReturnsController(service as ServiceReturnsService);
  });

  it('maps each endpoint to the explicit client-configurable permission', async () => {
    const denied = {
      id: 'u-2',
      roles: ['CS'],
      branchIds: ['br-1'],
      permissions: [],
    };

    await expect(controller.findAll({}, req(denied))).rejects.toThrow(ForbiddenException);
    await expect(controller.findById('sr-1', req(denied))).rejects.toThrow(ForbiddenException);
    await expect(
      controller.create({ serviceOrderId: 'so-1' } as any, req(denied)),
    ).rejects.toThrow(ForbiddenException);
    await expect(
      controller.update('sr-1', { returnReason: 'x' } as any, req(denied)),
    ).rejects.toThrow(ForbiddenException);
    await expect(
      controller.approve('sr-1', {} as any, req(denied)),
    ).rejects.toThrow(ForbiddenException);
    await expect(
      controller.reject('sr-1', { rejectionReason: 'x' } as any, req(denied)),
    ).rejects.toThrow(ForbiddenException);
    await expect(
      controller.createReService('sr-1', {} as any, req(denied)),
    ).rejects.toThrow(ForbiddenException);
    await expect(
      controller.resolve('sr-1', req(denied), {} as any),
    ).rejects.toThrow(ForbiddenException);
    expect(service.findAll).not.toHaveBeenCalled();

    const viewOnly = { ...fullUser, permissions: ['service.return.view'] };
    await expect(
      controller.create({ serviceOrderId: 'so-1' } as any, req(viewOnly)),
    ).rejects.toThrow(ForbiddenException);
    const editOnly = { ...fullUser, permissions: ['service.return.edit'] };
    await expect(
      controller.approve('sr-1', {} as any, req(editOnly)),
    ).rejects.toThrow(ForbiddenException);
    await expect(
      controller.resolve('sr-1', req(editOnly), {} as any),
    ).rejects.toThrow(ForbiddenException);
  });

  it('always resolves branch filter on GET list, never skipping explicit branchId', async () => {
    await controller.findAll(
      { branchId: 'br-1', search: 'RET-1' },
      req(fullUser),
    );
    expect(service.findAll).toHaveBeenCalledWith({
      branchId: 'br-1',
      search: 'RET-1',
    });

    service.findAll.mockClear();
    await controller.findAll({}, req(fullUser));
    expect(service.findAll).toHaveBeenCalledWith({ branchIds: ['br-1'] });

    service.findAll.mockClear();
    await expect(
      controller.findAll({ branchId: 'br-2' }, req(fullUser)),
    ).rejects.toThrow(ForbiddenException);
    expect(service.findAll).not.toHaveBeenCalled();

    service.findAll.mockClear();
    const globalUser = { ...fullUser, roles: ['OWNER'], branchIds: [] };
    await controller.findAll({}, req(globalUser));
    const passed = service.findAll.mock.calls[0][0];
    expect(passed.branchId).toBeUndefined();
    expect(passed.branchIds).toBeUndefined();
  });

  it('enforces order branch access on all read/write endpoints', async () => {
    service.getReturnAccessScope.mockResolvedValue({ id: 'sr-1', branchId: 'br-2' });
    service.getOrderAccessScope.mockResolvedValue({ id: 'so-1', branchId: 'br-2' });

    await expect(controller.findById('sr-1', req(fullUser))).rejects.toThrow(
      'Anda tidak memiliki akses ke cabang order ini',
    );
    await expect(
      controller.update('sr-1', { returnReason: 'x' } as any, req(fullUser)),
    ).rejects.toThrow(ForbiddenException);
    await expect(
      controller.approve('sr-1', {} as any, req(fullUser)),
    ).rejects.toThrow(ForbiddenException);
    await expect(
      controller.reject('sr-1', { rejectionReason: 'x' } as any, req(fullUser)),
    ).rejects.toThrow(ForbiddenException);
    await expect(
      controller.createReService('sr-1', {} as any, req(fullUser)),
    ).rejects.toThrow(ForbiddenException);
    await expect(
      controller.resolve('sr-1', req(fullUser), {} as any),
    ).rejects.toThrow(ForbiddenException);
    await expect(
      controller.create({ serviceOrderId: 'so-1' } as any, req(fullUser)),
    ).rejects.toThrow(ForbiddenException);

    expect(service.findById).not.toHaveBeenCalled();
    expect(service.update).not.toHaveBeenCalled();
    expect(service.approve).not.toHaveBeenCalled();
    expect(service.reject).not.toHaveBeenCalled();
    expect(service.createReService).not.toHaveBeenCalled();
    expect(service.resolve).not.toHaveBeenCalled();
    expect(service.create).not.toHaveBeenCalled();
  });

  it('allows global roles across branches and forwards resolve body', async () => {
    service.getReturnAccessScope.mockResolvedValue({ id: 'sr-1', branchId: 'br-2' });
    service.getOrderAccessScope.mockResolvedValue({ id: 'so-1', branchId: 'br-2' });
    const globalUser = {
      ...fullUser,
      roles: ['OWNER'],
      branchIds: [],
      permissions: fullUser.permissions,
    };

    await expect(controller.findById('sr-1', req(globalUser))).resolves.toEqual({
      id: 'sr-1',
    });
    await controller.resolve(
      'sr-1',
      req(globalUser),
      { restockParts: true, restockedPartIds: ['p-1'] } as any,
    );
    expect(service.resolve).toHaveBeenCalledWith(
      'sr-1',
      'u-1',
      { restockParts: true, restockedPartIds: ['p-1'] },
    );
  });
});
