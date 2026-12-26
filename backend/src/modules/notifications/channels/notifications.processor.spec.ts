import { Logger } from '@nestjs/common';
import { NotificationsProcessor } from './notifications.processor';

jest.mock('./web-push.channel', () => ({
  WebPushChannel: class WebPushChannel {},
}));
jest.mock('./email.channel', () => ({
  EmailChannel: class EmailChannel {},
}));

describe('NotificationsProcessor', () => {
  let processor: NotificationsProcessor;
  let prisma: {
    serviceOrder: { findMany: jest.Mock };
    productStock: { findMany: jest.Mock };
    notification: { deleteMany: jest.Mock };
  };
  let webPushChannel: { send: jest.Mock };
  let emailChannel: { send: jest.Mock };
  let notificationsService: { dispatch: jest.Mock };
  let recipientResolver: { resolveUsersByRoles: jest.Mock };

  beforeEach(() => {
    jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);

    prisma = {
      serviceOrder: { findMany: jest.fn().mockResolvedValue([]) },
      productStock: { findMany: jest.fn().mockResolvedValue([]) },
      notification: { deleteMany: jest.fn() },
    };
    webPushChannel = { send: jest.fn().mockResolvedValue(undefined) };
    emailChannel = { send: jest.fn().mockResolvedValue(undefined) };
    notificationsService = { dispatch: jest.fn().mockResolvedValue(undefined) };
    recipientResolver = {
      resolveUsersByRoles: jest.fn().mockResolvedValue([]),
    };

    processor = new NotificationsProcessor(
      prisma as any,
      webPushChannel as any,
      emailChannel as any,
      notificationsService as any,
      recipientResolver as any,
    );
  });

  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  describe('process routing', () => {
    it("routes 'deliver-push' jobs to WebPushChannel.send", async () => {
      const payload = {
        notificationId: 'n-1',
        userId: 'u-1',
        eventType: 'system.test',
        title: 'Tes',
        body: 'Isi',
      };

      await processor.process({ name: 'deliver-push', data: payload } as any);

      expect(webPushChannel.send).toHaveBeenCalledTimes(1);
      expect(webPushChannel.send).toHaveBeenCalledWith(payload);
      expect(emailChannel.send).not.toHaveBeenCalled();
    });

    it("routes 'deliver-email' jobs to EmailChannel.send", async () => {
      const payload = {
        notificationId: 'n-1',
        userId: 'u-1',
        eventType: 'system.test',
        title: 'Tes',
        body: 'Isi',
      };

      await processor.process({ name: 'deliver-email', data: payload } as any);

      expect(emailChannel.send).toHaveBeenCalledTimes(1);
      expect(emailChannel.send).toHaveBeenCalledWith(payload);
      expect(webPushChannel.send).not.toHaveBeenCalled();
    });

    it('warns and ignores jobs without a matching handler', async () => {
      await processor.process({ name: 'unknown-job', data: {} } as any);

      expect(Logger.prototype.warn).toHaveBeenCalledWith(
        'Unknown notification job: unknown-job',
      );
      expect(webPushChannel.send).not.toHaveBeenCalled();
      expect(emailChannel.send).not.toHaveBeenCalled();
    });
  });

  describe('cleanup-old-notifications', () => {
    it('deletes only read notifications older than 90 days', async () => {
      jest.useFakeTimers();
      const now = new Date('2026-12-22T03:00:00.000Z');
      jest.setSystemTime(now);
      prisma.notification.deleteMany.mockResolvedValue({ count: 4 });

      const result = await processor.cleanupOldNotifications();

      const cutoff = new Date(now.getTime() - 90 * 24 * 60 * 60 * 1000);
      expect(prisma.notification.deleteMany).toHaveBeenCalledWith({
        where: { readAt: { not: null, lt: cutoff } },
      });
      expect(result).toEqual({ deleted: 4, cutoff });
    });
  });

  describe('sweep-service-sla', () => {
    it('dispatches overdue and warning events with deterministic dedupe keys', async () => {
      jest.useFakeTimers();
      const now = new Date('2026-12-22T10:00:00.000Z');
      jest.setSystemTime(now);
      const overdueDue = new Date(now.getTime() - 30 * 60 * 1000);
      const warningDue = new Date(now.getTime() + 45 * 60 * 1000);

      prisma.serviceOrder.findMany.mockResolvedValue([
        {
          id: 'so-1',
          serviceNumber: 'SRV-001',
          status: 'in-progress',
          branchId: 'branch-1',
          slaDueDate: overdueDue,
          assignedTechnicianId: 'tech-1',
          branch: { id: 'branch-1', name: 'Cabang A', headOfServiceId: 'head-1' },
        },
        {
          id: 'so-2',
          serviceNumber: 'SRV-002',
          status: 'pending',
          branchId: 'branch-2',
          slaDueDate: warningDue,
          assignedTechnicianId: null,
          branch: { id: 'branch-2', name: 'Cabang B', headOfServiceId: 'head-2' },
        },
      ]);

      const result = await processor.sweepServiceSla();

      expect(prisma.serviceOrder.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            status: {
              notIn: ['completed', 'picked_up', 'cancelled', 'void'],
            },
            slaDueDate: {
              not: null,
              lte: new Date(now.getTime() + 60 * 60 * 1000),
            },
          },
        }),
      );
      expect(notificationsService.dispatch).toHaveBeenCalledTimes(2);
      expect(notificationsService.dispatch).toHaveBeenNthCalledWith(
        1,
        expect.objectContaining({
          eventType: 'service.sla.overdue',
          recipientUserIds: ['tech-1', 'head-1'],
          title: 'SLA Servis Terlambat',
          actionUrl: '/service/orders/so-1',
          mobileUrl: '/m/service/so-1',
          entityType: 'service_order',
          entityId: 'so-1',
          branchId: 'branch-1',
          dedupeKey: `sla:overdue:so-1:${overdueDue.toISOString()}`,
          metadata: {
            serviceNumber: 'SRV-001',
            slaDueDate: overdueDue.toISOString(),
            kind: 'overdue',
          },
        }),
      );
      expect(notificationsService.dispatch).toHaveBeenNthCalledWith(
        2,
        expect.objectContaining({
          eventType: 'service.sla.warning',
          recipientUserIds: ['head-2'],
          title: 'SLA Servis Hampir Habis',
          actionUrl: '/service/orders/so-2',
          mobileUrl: '/m/service/so-2',
          entityType: 'service_order',
          entityId: 'so-2',
          branchId: 'branch-2',
          dedupeKey: `sla:warning:so-2:${warningDue.toISOString()}`,
          metadata: {
            serviceNumber: 'SRV-002',
            slaDueDate: warningDue.toISOString(),
            kind: 'warning',
          },
        }),
      );
      expect(result).toEqual({ checked: 2, dispatched: 2 });
    });

    it('resolves branch HS holders when the order has no branch head', async () => {
      jest.useFakeTimers();
      const now = new Date('2026-12-22T10:00:00.000Z');
      jest.setSystemTime(now);
      const due = new Date(now.getTime() + 20 * 60 * 1000);

      prisma.serviceOrder.findMany.mockResolvedValue([
        {
          id: 'so-3',
          serviceNumber: 'SRV-003',
          status: 'pending',
          branchId: 'branch-3',
          slaDueDate: due,
          assignedTechnicianId: 'tech-3',
          branch: { id: 'branch-3', name: 'Cabang C', headOfServiceId: null },
        },
      ]);
      recipientResolver.resolveUsersByRoles.mockResolvedValue(['tech-3', 'hs-3']);

      const result = await processor.sweepServiceSla();

      expect(recipientResolver.resolveUsersByRoles).toHaveBeenCalledWith(
        ['HS'],
        'branch-3',
      );
      expect(notificationsService.dispatch).toHaveBeenCalledWith(
        expect.objectContaining({
          eventType: 'service.sla.warning',
          recipientUserIds: ['tech-3', 'hs-3'],
          dedupeKey: `sla:warning:so-3:${due.toISOString()}`,
        }),
      );
      expect(result).toEqual({ checked: 1, dispatched: 1 });
    });
  });

  describe('sweep-low-stock', () => {
    it('groups low-stock items per branch and dispatches daily branch dedupe keys', async () => {
      jest.useFakeTimers();
      const now = new Date('2026-12-22T10:00:00.000Z');
      jest.setSystemTime(now);

      prisma.productStock.findMany.mockResolvedValue([
        {
          id: 's-1',
          productId: 'p-1',
          quantityAvailable: 1,
          warehouse: { outletId: 'branch-1', name: 'Gudang A' },
          product: { id: 'p-1', name: 'Produk A', sku: 'A', minStock: 5 },
        },
        {
          id: 's-2',
          productId: 'p-2',
          quantityAvailable: 2,
          warehouse: { outletId: 'branch-1', name: 'Gudang A' },
          product: { id: 'p-2', name: 'Produk B', sku: 'B', minStock: 3 },
        },
        {
          id: 's-3',
          productId: 'p-3',
          quantityAvailable: 10,
          warehouse: { outletId: 'branch-1', name: 'Gudang A' },
          product: { id: 'p-3', name: 'Produk C', sku: 'C', minStock: 5 },
        },
        {
          id: 's-4',
          productId: 'p-4',
          quantityAvailable: 0,
          warehouse: { outletId: 'branch-2', name: 'Gudang B' },
          product: { id: 'p-4', name: 'Produk D', sku: 'D', minStock: 2 },
        },
      ]);
      recipientResolver.resolveUsersByRoles.mockImplementation(
        async (_roles: string[], branchId: string) => {
          if (branchId === 'branch-1') return ['u-1', 'u-1', 'u-2'];
          if (branchId === 'branch-2') return ['u-3'];
          return [];
        },
      );

      const result = await processor.sweepLowStock();

      expect(prisma.productStock.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            product: { minStock: { gt: 0 }, isActive: true, deletedAt: null },
          },
          select: {
            id: true,
            productId: true,
            warehouseId: true,
            warehouse: { select: { outletId: true, name: true } },
            quantityAvailable: true,
            product: { select: { id: true, name: true, minStock: true } },
          },
        }),
      );
      expect(recipientResolver.resolveUsersByRoles).toHaveBeenCalledTimes(2);
      const expectedRoles = ['SODO', 'HS', 'SPV-SC', 'MP', 'SPV', 'CSO', 'ASA', 'MGR'];
      expect(recipientResolver.resolveUsersByRoles).toHaveBeenCalledWith(
        expectedRoles,
        'branch-1',
      );
      expect(recipientResolver.resolveUsersByRoles).toHaveBeenCalledWith(
        expectedRoles,
        'branch-2',
      );

      expect(notificationsService.dispatch).toHaveBeenCalledTimes(2);
      expect(notificationsService.dispatch).toHaveBeenNthCalledWith(
        1,
        expect.objectContaining({
          eventType: 'inventory.low_stock',
          recipientUserIds: ['u-1', 'u-2'],
          title: 'Peringatan Stok Menipis',
          body: '2 produk di cabang mencapai stok minimum: Produk A, Produk B.',
          actionUrl: '/inventory/stock',
          entityType: 'branch',
          entityId: 'branch-1',
          branchId: 'branch-1',
          metadata: { count: 2, productIds: ['p-1', 'p-2'] },
          dedupeKey: 'low-stock:branch-1:2026-12-22',
        }),
      );
      expect(notificationsService.dispatch).toHaveBeenNthCalledWith(
        2,
        expect.objectContaining({
          eventType: 'inventory.low_stock',
          recipientUserIds: ['u-3'],
          title: 'Peringatan Stok Menipis',
          body: '1 produk di cabang mencapai stok minimum: Produk D.',
          actionUrl: '/inventory/stock',
          entityType: 'branch',
          entityId: 'branch-2',
          branchId: 'branch-2',
          metadata: { count: 1, productIds: ['p-4'] },
          dedupeKey: 'low-stock:branch-2:2026-12-22',
        }),
      );
      expect(result).toEqual({ branches: 2, dispatched: 2 });
    });
  });
});
