import { BadRequestException, Logger, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test, TestingModule } from '@nestjs/testing';
import { getQueueToken } from '@nestjs/bullmq';
import { PrismaService } from '../../shared/services/prisma.service';
import { WebSocketGateway } from '../websocket/websocket.gateway';
import { NOTIFICATION_CATALOG, findNotificationCatalogEntry } from './notifications.catalog';
import { NotificationsService } from './notifications.service';

const makeRule = (overrides: Record<string, unknown> = {}) => ({
  eventType: 'hr.leave.submitted',
  category: 'hr',
  isEnabled: true,
  inAppEnabled: true,
  pushEnabled: true,
  emailEnabled: true,
  ...overrides,
});

describe('NotificationsService', () => {
  let service: NotificationsService;
  let prisma: {
    notificationRule: { findUnique: jest.Mock; findMany: jest.Mock; upsert: jest.Mock };
    notificationPreference: { findMany: jest.Mock; findUnique: jest.Mock };
    notification: {
      create: jest.Mock;
      count: jest.Mock;
      findFirst: jest.Mock;
      update: jest.Mock;
      updateMany: jest.Mock;
    };
    user: { findMany: jest.Mock };
  };
  let configService: { get: jest.Mock };
  let wsGateway: { emitToUser: jest.Mock };
  let queue: { add: jest.Mock };
  let loggerErrorSpy: jest.SpyInstance;
  let loggerWarnSpy: jest.SpyInstance;

  beforeEach(async () => {
    loggerErrorSpy = jest
      .spyOn(Logger.prototype, 'error')
      .mockImplementation(() => undefined);
    loggerWarnSpy = jest
      .spyOn(Logger.prototype, 'warn')
      .mockImplementation(() => undefined);

    prisma = {
      notificationRule: {
        findUnique: jest.fn(),
        findMany: jest.fn().mockResolvedValue([]),
        upsert: jest.fn(),
      },
      notificationPreference: {
        findMany: jest.fn().mockResolvedValue([]),
        findUnique: jest.fn().mockResolvedValue(null),
      },
      notification: {
        create: jest.fn(),
        count: jest.fn(),
        findFirst: jest.fn(),
        update: jest.fn(),
        updateMany: jest.fn(),
      },
      user: { findMany: jest.fn() },
    };
    configService = { get: jest.fn().mockReturnValue({}) };
    wsGateway = { emitToUser: jest.fn() };
    queue = { add: jest.fn().mockResolvedValue({ id: 'job-1' }) };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        NotificationsService,
        { provide: PrismaService, useValue: prisma },
        { provide: ConfigService, useValue: configService },
        { provide: WebSocketGateway, useValue: wsGateway },
        { provide: getQueueToken('notifications'), useValue: queue },
      ],
    }).compile();

    service = module.get<NotificationsService>(NotificationsService);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  describe('dispatch', () => {
    it('skips entirely when the admin notification rule is disabled', async () => {
      prisma.notificationRule.findUnique.mockResolvedValue(
        makeRule({ isEnabled: false }),
      );

      await service.dispatch({
        eventType: 'hr.leave.submitted',
        recipientUserIds: ['u-1'],
        title: 'Judul',
        body: 'Isi',
      });

      expect(prisma.notificationRule.findUnique).toHaveBeenCalledWith({
        where: { eventType: 'hr.leave.submitted' },
      });
      expect(prisma.user.findMany).not.toHaveBeenCalled();
      expect(prisma.notification.create).not.toHaveBeenCalled();
      expect(wsGateway.emitToUser).not.toHaveBeenCalled();
      expect(queue.add).not.toHaveBeenCalled();
    });

    it('excludes the actor from recipients and deduplicates candidates', async () => {
      prisma.notificationRule.findUnique.mockResolvedValue(makeRule());
      prisma.user.findMany.mockResolvedValue([{ id: 'u-other' }]);
      prisma.notification.create.mockResolvedValue({ id: 'n-1', userId: 'u-other' });
      prisma.notification.count.mockResolvedValue(1);

      await service.dispatch({
        eventType: 'hr.leave.submitted',
        recipientUserIds: ['u-actor', 'u-other', 'u-other'],
        actorId: 'u-actor',
        title: 'Judul',
        body: 'Isi',
      });

      expect(prisma.user.findMany).toHaveBeenCalledWith({
        where: { id: { in: ['u-other'] }, isActive: true, deletedAt: null },
        select: { id: true },
      });
      expect(prisma.notification.create).toHaveBeenCalledTimes(1);
      expect(prisma.notification.create).toHaveBeenCalledWith({
        data: expect.objectContaining({ userId: 'u-other', type: 'hr.leave.submitted' }),
      });
      expect(wsGateway.emitToUser).toHaveBeenCalledTimes(1);
      expect(wsGateway.emitToUser.mock.calls[0][0]).toBe('u-other');
    });

    it('intersects admin rule and user preference for each channel', async () => {
      prisma.notificationRule.findUnique.mockResolvedValue(
        makeRule({ inAppEnabled: true, pushEnabled: true, emailEnabled: true }),
      );
      prisma.user.findMany.mockResolvedValue([{ id: 'u-1' }]);
      prisma.notificationPreference.findMany.mockResolvedValue([
        {
          userId: 'u-1',
          inAppEnabled: true,
          pushEnabled: true,
          emailEnabled: false,
          mutedCategories: [],
        },
      ]);
      prisma.notification.create.mockResolvedValue({ id: 'n-1', userId: 'u-1' });
      prisma.notification.count.mockResolvedValue(1);

      await service.dispatch({
        eventType: 'hr.leave.submitted',
        recipientUserIds: ['u-1'],
        title: 'Judul',
        body: 'Isi',
      });

      expect(prisma.notification.create).toHaveBeenCalledTimes(1);
      expect(wsGateway.emitToUser).toHaveBeenCalledWith('u-1', 'notification:new', {
        notification: { id: 'n-1', userId: 'u-1' },
        unreadCount: 1,
      });
      expect(queue.add).toHaveBeenCalledTimes(1);
      expect(queue.add).toHaveBeenCalledWith(
        'deliver-push',
        expect.objectContaining({ notificationId: 'n-1', userId: 'u-1' }),
      );
      expect(queue.add).not.toHaveBeenCalledWith('deliver-email', expect.anything());
    });

    it('does not enqueue email when the admin rule disables it even if user allows it', async () => {
      prisma.notificationRule.findUnique.mockResolvedValue(
        makeRule({ emailEnabled: false }),
      );
      prisma.user.findMany.mockResolvedValue([{ id: 'u-1' }]);
      prisma.notificationPreference.findMany.mockResolvedValue([
        {
          userId: 'u-1',
          inAppEnabled: true,
          pushEnabled: true,
          emailEnabled: true,
          mutedCategories: [],
        },
      ]);
      prisma.notification.create.mockResolvedValue({ id: 'n-1', userId: 'u-1' });
      prisma.notification.count.mockResolvedValue(1);

      await service.dispatch({
        eventType: 'hr.leave.submitted',
        recipientUserIds: ['u-1'],
        title: 'Judul',
        body: 'Isi',
      });

      expect(queue.add).toHaveBeenCalledWith('deliver-push', expect.anything());
      expect(queue.add).not.toHaveBeenCalledWith('deliver-email', expect.anything());
    });

    it('skips a recipient who muted the notification category', async () => {
      prisma.notificationRule.findUnique.mockResolvedValue(makeRule());
      prisma.user.findMany.mockResolvedValue([{ id: 'u-1' }]);
      prisma.notificationPreference.findMany.mockResolvedValue([
        {
          userId: 'u-1',
          inAppEnabled: true,
          pushEnabled: true,
          emailEnabled: true,
          mutedCategories: ['HR'],
        },
      ]);

      await service.dispatch({
        eventType: 'hr.leave.submitted',
        recipientUserIds: ['u-1'],
        title: 'Judul',
        body: 'Isi',
      });

      expect(prisma.notification.create).not.toHaveBeenCalled();
      expect(wsGateway.emitToUser).not.toHaveBeenCalled();
      expect(queue.add).not.toHaveBeenCalled();
    });

    it('creates the notification row, emits notification:new, and enqueues push and email jobs', async () => {
      prisma.notificationRule.findUnique.mockResolvedValue(makeRule());
      prisma.user.findMany.mockResolvedValue([{ id: 'u-1' }]);
      prisma.notificationPreference.findMany.mockResolvedValue([]);
      prisma.notification.create.mockResolvedValue({ id: 'n-1', userId: 'u-1' });
      prisma.notification.count.mockResolvedValue(2);

      await service.dispatch({
        eventType: 'hr.leave.submitted',
        recipientUserIds: ['u-1'],
        title: 'Judul',
        body: 'Isi',
        actionUrl: '/hr/leave/1',
        mobileUrl: '/m/leave/1',
        entityType: 'leave_request',
        entityId: 'lr-1',
        branchId: 'branch-1',
        metadata: { foo: 'bar' },
        dedupeKey: 'leave:lr-1',
        priority: 'high',
      });

      expect(prisma.notification.create).toHaveBeenCalledWith({
        data: {
          userId: 'u-1',
          type: 'hr.leave.submitted',
          category: 'hr',
          priority: 'high',
          title: 'Judul',
          body: 'Isi',
          actionUrl: '/hr/leave/1',
          mobileUrl: '/m/leave/1',
          entityType: 'leave_request',
          entityId: 'lr-1',
          branchId: 'branch-1',
          metadata: { foo: 'bar' },
          dedupeKey: 'leave:lr-1',
        },
      });
      expect(wsGateway.emitToUser).toHaveBeenCalledWith('u-1', 'notification:new', {
        notification: { id: 'n-1', userId: 'u-1' },
        unreadCount: 2,
      });

      const expectedJobData = {
        notificationId: 'n-1',
        userId: 'u-1',
        eventType: 'hr.leave.submitted',
        category: 'hr',
        priority: 'high',
        title: 'Judul',
        body: 'Isi',
        actionUrl: '/hr/leave/1',
        mobileUrl: '/m/leave/1',
        entityType: 'leave_request',
        entityId: 'lr-1',
        branchId: 'branch-1',
        dedupeKey: 'leave:lr-1',
        metadata: { foo: 'bar' },
      };
      expect(queue.add).toHaveBeenNthCalledWith(1, 'deliver-push', expectedJobData);
      expect(queue.add).toHaveBeenNthCalledWith(2, 'deliver-email', expectedJobData);
    });

    it('silently skips a P2002 duplicate dedupeKey without breaking other recipients', async () => {
      prisma.notificationRule.findUnique.mockResolvedValue(makeRule());
      prisma.user.findMany.mockResolvedValue([{ id: 'u-1' }, { id: 'u-2' }]);
      prisma.notificationPreference.findMany.mockResolvedValue([]);
      prisma.notification.create.mockImplementation(async ({ data }: any) => {
        if (data.userId === 'u-1') {
          const error: any = new Error('Unique constraint failed');
          error.code = 'P2002';
          throw error;
        }
        return { id: 'n-2', userId: data.userId };
      });
      prisma.notification.count.mockResolvedValue(1);

      await expect(
        service.dispatch({
          eventType: 'hr.leave.submitted',
          recipientUserIds: ['u-1', 'u-2'],
          title: 'Judul',
          body: 'Isi',
          dedupeKey: 'same-key',
        }),
      ).resolves.toBeUndefined();

      expect(prisma.notification.create).toHaveBeenCalledTimes(2);
      expect(wsGateway.emitToUser).toHaveBeenCalledTimes(1);
      expect(wsGateway.emitToUser).toHaveBeenCalledWith('u-2', 'notification:new', {
        notification: { id: 'n-2', userId: 'u-2' },
        unreadCount: 1,
      });
      expect(queue.add).toHaveBeenCalledWith(
        'deliver-push',
        expect.objectContaining({ userId: 'u-2' }),
      );
      expect(queue.add).toHaveBeenCalledWith(
        'deliver-email',
        expect.objectContaining({ userId: 'u-2' }),
      );
      expect(loggerErrorSpy).not.toHaveBeenCalled();
    });

    it('never throws when Prisma rejects during recipient lookup', async () => {
      prisma.notificationRule.findUnique.mockResolvedValue(makeRule());
      prisma.user.findMany.mockRejectedValue(new Error('database down'));

      await expect(
        service.dispatch({
          eventType: 'hr.leave.submitted',
          recipientUserIds: ['u-1'],
          title: 'Judul',
          body: 'Isi',
        }),
      ).resolves.toBeUndefined();

      expect(loggerErrorSpy).toHaveBeenCalledWith(
        expect.stringContaining('Notification dispatch failed'),
      );
      expect(prisma.notification.create).not.toHaveBeenCalled();
      expect(queue.add).not.toHaveBeenCalled();
    });

    it('continues with other recipients when persisting one notification rejects', async () => {
      prisma.notificationRule.findUnique.mockResolvedValue(makeRule());
      prisma.user.findMany.mockResolvedValue([{ id: 'u-1' }, { id: 'u-2' }]);
      prisma.notificationPreference.findMany.mockResolvedValue([]);
      prisma.notification.create.mockImplementation(async ({ data }: any) => {
        if (data.userId === 'u-1') throw new Error('write failed');
        return { id: 'n-2', userId: data.userId };
      });
      prisma.notification.count.mockResolvedValue(1);

      await expect(
        service.dispatch({
          eventType: 'hr.leave.submitted',
          recipientUserIds: ['u-1', 'u-2'],
          title: 'Judul',
          body: 'Isi',
        }),
      ).resolves.toBeUndefined();

      expect(loggerErrorSpy).toHaveBeenCalledWith(
        expect.stringContaining('Failed to persist notification'),
      );
      expect(wsGateway.emitToUser).toHaveBeenCalledTimes(1);
      expect(wsGateway.emitToUser.mock.calls[0][0]).toBe('u-2');
      expect(queue.add).toHaveBeenCalledWith(
        'deliver-push',
        expect.objectContaining({ userId: 'u-2' }),
      );
    });

    it('never throws when BullMQ rejects enqueueing jobs', async () => {
      prisma.notificationRule.findUnique.mockResolvedValue(makeRule());
      prisma.user.findMany.mockResolvedValue([{ id: 'u-1' }]);
      prisma.notificationPreference.findMany.mockResolvedValue([]);
      prisma.notification.create.mockResolvedValue({ id: 'n-1', userId: 'u-1' });
      prisma.notification.count.mockResolvedValue(1);
      queue.add.mockRejectedValue(new Error('redis down'));

      await expect(
        service.dispatch({
          eventType: 'hr.leave.submitted',
          recipientUserIds: ['u-1'],
          title: 'Judul',
          body: 'Isi',
        }),
      ).resolves.toBeUndefined();

      expect(queue.add).toHaveBeenCalledTimes(2);
      expect(loggerErrorSpy).toHaveBeenCalledWith(
        expect.stringContaining('Failed to enqueue notification job deliver-push'),
      );
    });

    it('falls back to catalog defaults when loading the rule fails', async () => {
      prisma.notificationRule.findUnique.mockRejectedValue(new Error('rule db down'));
      prisma.user.findMany.mockResolvedValue([{ id: 'u-1' }]);
      prisma.notificationPreference.findMany.mockResolvedValue([]);
      prisma.notification.create.mockResolvedValue({ id: 'n-1', userId: 'u-1' });
      prisma.notification.count.mockResolvedValue(1);

      await service.dispatch({
        eventType: 'hr.leave.submitted',
        recipientUserIds: ['u-1'],
        title: 'Judul',
        body: 'Isi',
      });

      expect(loggerWarnSpy).toHaveBeenCalledWith(
        expect.stringContaining('Failed to load notification rule hr.leave.submitted'),
      );
      expect(prisma.notification.create).toHaveBeenCalledWith({
        data: expect.objectContaining({ type: 'hr.leave.submitted', category: 'hr' }),
      });
    });
  });

  describe('rules', () => {
    it('listRules merges catalog defaults with database overrides', async () => {
      const updatedAt = new Date('2026-12-20T01:02:03.000Z');
      prisma.notificationRule.findMany.mockResolvedValue([
        {
          eventType: 'hr.leave.submitted',
          category: 'hr',
          isEnabled: false,
          inAppEnabled: false,
          pushEnabled: true,
          emailEnabled: false,
          updatedBy: 'admin-1',
          updatedAt,
        },
      ]);

      const result = await service.listRules();
      expect(result).toHaveLength(NOTIFICATION_CATALOG.length);

      const overriddenEntry = findNotificationCatalogEntry('hr.leave.submitted')!;
      const overridden = result.find((rule) => rule.eventType === 'hr.leave.submitted')!;
      expect(overridden).toEqual({
        eventType: 'hr.leave.submitted',
        category: 'hr',
        label: overriddenEntry.label,
        description: overriddenEntry.description,
        priority: overriddenEntry.priority,
        defaultInApp: overriddenEntry.defaultInApp,
        defaultPush: overriddenEntry.defaultPush,
        defaultEmail: overriddenEntry.defaultEmail,
        isEnabled: false,
        inAppEnabled: false,
        pushEnabled: true,
        emailEnabled: false,
        configured: true,
        updatedBy: 'admin-1',
        updatedAt,
      });

      const catalogEntry = findNotificationCatalogEntry('service.sla.warning')!;
      const unconfigured = result.find((rule) => rule.eventType === 'service.sla.warning')!;
      expect(unconfigured).toEqual({
        eventType: 'service.sla.warning',
        category: catalogEntry.category,
        label: catalogEntry.label,
        description: catalogEntry.description,
        priority: catalogEntry.priority,
        defaultInApp: catalogEntry.defaultInApp,
        defaultPush: catalogEntry.defaultPush,
        defaultEmail: catalogEntry.defaultEmail,
        isEnabled: true,
        inAppEnabled: catalogEntry.defaultInApp,
        pushEnabled: catalogEntry.defaultPush,
        emailEnabled: catalogEntry.defaultEmail,
        configured: false,
        updatedBy: null,
        updatedAt: null,
      });
    });

    it('updateRule rejects unknown eventType with BadRequestException', async () => {
      await expect(
        service.updateRule('does.not.exist', { isEnabled: true }, 'admin-1'),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(prisma.notificationRule.upsert).not.toHaveBeenCalled();
    });

    it('updateRule upserts a known rule using catalog defaults for omitted fields', async () => {
      const entry = findNotificationCatalogEntry('hr.leave.submitted')!;
      const updatedAt = new Date('2026-12-21T00:00:00.000Z');
      prisma.notificationRule.upsert.mockResolvedValue({
        eventType: entry.eventType,
        category: entry.category,
        isEnabled: false,
        inAppEnabled: entry.defaultInApp,
        pushEnabled: false,
        emailEnabled: entry.defaultEmail,
        updatedBy: 'admin-1',
        updatedAt,
      });

      const result = await service.updateRule(
        entry.eventType,
        { isEnabled: false, pushEnabled: false },
        'admin-1',
      );

      expect(prisma.notificationRule.upsert).toHaveBeenCalledWith({
        where: { eventType: entry.eventType },
        create: {
          eventType: entry.eventType,
          category: entry.category,
          isEnabled: false,
          inAppEnabled: entry.defaultInApp,
          pushEnabled: false,
          emailEnabled: entry.defaultEmail,
          updatedBy: 'admin-1',
        },
        update: {
          category: entry.category,
          updatedBy: 'admin-1',
          isEnabled: false,
          pushEnabled: false,
        },
      });
      expect(result).toMatchObject({
        eventType: entry.eventType,
        isEnabled: false,
        pushEnabled: false,
        configured: true,
      });
    });
  });

  describe('read state', () => {
    it('markAsRead updates an unread notification and returns the new unread count', async () => {
      const updatedReadAt = new Date('2026-12-22T10:00:00.000Z');
      prisma.notification.findFirst.mockResolvedValue({
        id: 'n-1',
        userId: 'u-1',
        readAt: null,
      });
      prisma.notification.update.mockResolvedValue({
        id: 'n-1',
        userId: 'u-1',
        readAt: updatedReadAt,
      });
      prisma.notification.count.mockResolvedValue(2);

      const result = await service.markAsRead('u-1', 'n-1');

      expect(prisma.notification.findFirst).toHaveBeenCalledWith({
        where: { id: 'n-1', userId: 'u-1' },
      });
      expect(prisma.notification.update).toHaveBeenCalledWith({
        where: { id: 'n-1' },
        data: { readAt: expect.any(Date) },
      });
      expect(prisma.notification.count).toHaveBeenCalledWith({
        where: { userId: 'u-1', readAt: null },
      });
      expect(result).toEqual({ id: 'n-1', readAt: updatedReadAt, unreadCount: 2 });
    });

    it('markAsRead throws NotFoundException when the notification is not owned by the user', async () => {
      prisma.notification.findFirst.mockResolvedValue(null);

      await expect(service.markAsRead('u-1', 'missing')).rejects.toBeInstanceOf(
        NotFoundException,
      );
      expect(prisma.notification.update).not.toHaveBeenCalled();
    });

    it('markAllAsRead updates only unread notifications for the user', async () => {
      prisma.notification.updateMany.mockResolvedValue({ count: 3 });

      const result = await service.markAllAsRead('u-1');

      expect(prisma.notification.updateMany).toHaveBeenCalledWith({
        where: { userId: 'u-1', readAt: null },
        data: { readAt: expect.any(Date) },
      });
      expect(result).toEqual({ updated: 3, unreadCount: 0 });
    });

    it('getUnreadCount counts only unread notifications for the user', async () => {
      prisma.notification.count.mockResolvedValue(5);

      await expect(service.getUnreadCount('u-1')).resolves.toEqual({ unreadCount: 5 });
      expect(prisma.notification.count).toHaveBeenCalledWith({
        where: { userId: 'u-1', readAt: null },
      });
    });
  });

  describe('sendTest', () => {
    it('dispatches a test notification to the caller without excluding self', async () => {
      const pref = {
        userId: 'u-self',
        inAppEnabled: true,
        pushEnabled: false,
        emailEnabled: true,
        mutedCategories: [],
      };
      prisma.notificationRule.findUnique.mockResolvedValue(
        makeRule({
          eventType: 'system.test',
          category: 'system',
          isEnabled: true,
          inAppEnabled: true,
          pushEnabled: true,
          emailEnabled: true,
        }),
      );
      prisma.notificationPreference.findUnique.mockResolvedValue(pref);
      prisma.notificationPreference.findMany.mockResolvedValue([pref]);
      prisma.user.findMany.mockResolvedValue([{ id: 'u-self' }]);
      prisma.notification.create.mockResolvedValue({ id: 'n-self', userId: 'u-self' });
      prisma.notification.count.mockResolvedValue(1);

      const result = await service.sendTest('u-self');

      expect(result).toEqual({
        ok: true,
        channels: { inApp: true, push: false, email: true },
      });
      expect(prisma.user.findMany).toHaveBeenCalledWith({
        where: { id: { in: ['u-self'] }, isActive: true, deletedAt: null },
        select: { id: true },
      });
      expect(prisma.notification.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          userId: 'u-self',
          type: 'system.test',
          category: 'system',
        }),
      });
      expect(wsGateway.emitToUser).toHaveBeenCalledWith('u-self', 'notification:new', {
        notification: { id: 'n-self', userId: 'u-self' },
        unreadCount: 1,
      });
      expect(queue.add).toHaveBeenCalledWith(
        'deliver-email',
        expect.objectContaining({ userId: 'u-self', eventType: 'system.test' }),
      );
      expect(queue.add).not.toHaveBeenCalledWith('deliver-push', expect.anything());
    });
  });
});
