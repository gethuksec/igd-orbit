import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectQueue } from '@nestjs/bullmq';
import type { Queue } from 'bullmq';
import { PrismaService } from '../../shared/services/prisma.service';
import { WebSocketGateway } from '../websocket/websocket.gateway';
import { NOTIFICATION_CATALOG, findNotificationCatalogEntry } from './notifications.catalog';
import {
  ListDeliveryLogsQueryDto,
  ListNotificationsQueryDto,
  SubscribePushDto,
  UpdateNotificationPreferencesDto,
  UpdateNotificationRuleDto,
} from './dto';
import type {
  DispatchNotificationInput,
  EffectiveNotificationRule,
  NotificationCatalogEntry,
  NotificationJobData,
  NotificationPreferenceView,
  NotificationRuleItem,
} from './notifications.types';

@Injectable()
export class NotificationsService {
  private readonly logger = new Logger(NotificationsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly configService: ConfigService,
    private readonly wsGateway: WebSocketGateway,
    @Optional()
    @InjectQueue('notifications')
    private readonly notificationsQueue?: Queue,
  ) {}

  private getNotificationsConfig(): any {
    const get = (this.configService as any)?.get;
    if (typeof get !== 'function') return {};
    return get.call(this.configService, 'notifications') ?? {};
  }

  private uniqueIds(values: Array<string | null | undefined>): string[] {
    return [
      ...new Set(
        values.filter((value): value is string => typeof value === 'string' && value.length > 0),
      ),
    ];
  }

  async resolveEffectiveRule(eventType: string): Promise<EffectiveNotificationRule> {
    const catalog = findNotificationCatalogEntry(eventType);
    let dbRule: any = null;
    try {
      dbRule = await this.prisma.notificationRule.findUnique({ where: { eventType } });
    } catch (error: any) {
      this.logger.warn(
        `Failed to load notification rule ${eventType}: ${error?.message ?? error}`,
      );
    }

    return {
      eventType,
      category: dbRule?.category ?? catalog?.category ?? eventType.split('.')[0] ?? 'system',
      priority: catalog?.priority ?? 'normal',
      isEnabled: dbRule?.isEnabled ?? true,
      inAppEnabled: dbRule?.inAppEnabled ?? catalog?.defaultInApp ?? true,
      pushEnabled: dbRule?.pushEnabled ?? catalog?.defaultPush ?? true,
      emailEnabled: dbRule?.emailEnabled ?? catalog?.defaultEmail ?? false,
    };
  }

  /**
   * Fan out a notification to active recipients. Never throws: delivery
   * problems are logged so domain transactions never fail because of a
   * notification side effect.
   */
  async dispatch(input: DispatchNotificationInput): Promise<void> {
    try {
      if (!input?.eventType) return;

      const rule = await this.resolveEffectiveRule(input.eventType);
      if (!rule.isEnabled) return;

      const rawRecipients =
        input.recipientUserIds ??
        input.userIds ??
        input.recipientIds ??
        input.recipients ??
        (input.userId ? [input.userId] : []);
      const actorId = input.actorId ?? null;
      const candidates = this.uniqueIds(
        (rawRecipients ?? []).map((id) => String(id ?? '').trim()),
      ).filter((id) => id !== actorId);
      if (candidates.length === 0) return;

      const activeUsers: any[] = await this.prisma.user.findMany({
        where: { id: { in: candidates }, isActive: true, deletedAt: null },
        select: { id: true },
      });
      const recipientIds = this.uniqueIds((activeUsers ?? []).map((user) => user?.id));
      if (recipientIds.length === 0) return;

      const preferences: any[] = await this.prisma.notificationPreference.findMany({
        where: { userId: { in: recipientIds } },
      });
      const prefByUser = new Map<string, any>(
        (preferences ?? []).map((pref) => [pref.userId, pref]),
      );

      const catalog = findNotificationCatalogEntry(input.eventType);
      const priority = input.priority ?? catalog?.priority ?? 'normal';
      const category = String(rule.category);

      for (const userId of recipientIds) {
        try {
          const pref = prefByUser.get(userId);
          const muted = (pref?.mutedCategories ?? []).map((value: string) =>
            String(value).toLowerCase(),
          );
          if (muted.includes(category.toLowerCase())) continue;

          const prefInApp = pref?.inAppEnabled ?? true;
          const prefPush = pref?.pushEnabled ?? true;
          const prefEmail = pref?.emailEnabled ?? true;

          let notification: any = null;
          if (rule.inAppEnabled && prefInApp) {
            try {
              const data: any = {
                userId,
                type: input.eventType,
                category,
                priority,
                title: input.title,
                body: input.body,
                actionUrl: input.actionUrl ?? null,
                mobileUrl: input.mobileUrl ?? null,
                entityType: input.entityType ?? null,
                entityId: input.entityId ?? null,
                branchId: input.branchId ?? null,
                dedupeKey: input.dedupeKey ?? null,
              };
              if (input.metadata !== undefined && input.metadata !== null) {
                data.metadata = input.metadata;
              }
              notification = await this.prisma.notification.create({ data });
            } catch (error: any) {
              if (error?.code === 'P2002') {
                // Unique dedupe key collision (userId, dedupeKey): skip silently.
                continue;
              }
              this.logger.error(
                `Failed to persist notification ${input.eventType} for ${userId}: ${
                  error?.message ?? error
                }`,
              );
              continue;
            }

            try {
              const unreadCount = await this.prisma.notification.count({
                where: { userId, readAt: null },
              });
              (this.wsGateway as any)?.emitToUser?.(userId, 'notification:new', {
                notification,
                unreadCount,
              });
            } catch (error: any) {
              this.logger.error(
                `Failed to emit notification ${input.eventType} to ${userId}: ${
                  error?.message ?? error
                }`,
              );
            }
          }

          const jobData: NotificationJobData = {
            notificationId: notification?.id ?? null,
            userId,
            eventType: input.eventType,
            category,
            priority,
            title: input.title,
            body: input.body,
            actionUrl: input.actionUrl ?? null,
            mobileUrl: input.mobileUrl ?? null,
            entityType: input.entityType ?? null,
            entityId: input.entityId ?? null,
            branchId: input.branchId ?? null,
            dedupeKey: input.dedupeKey ?? null,
            metadata: input.metadata ?? null,
          };

          if (rule.pushEnabled && prefPush) {
            await this.enqueue('deliver-push', jobData);
          }
          if (rule.emailEnabled && prefEmail) {
            await this.enqueue('deliver-email', jobData);
          }
        } catch (error: any) {
          this.logger.error(
            `Failed to dispatch notification ${input.eventType} to ${userId}: ${
              error?.message ?? error
            }`,
          );
        }
      }
    } catch (error: any) {
      this.logger.error(
        `Notification dispatch failed (${input?.eventType ?? 'unknown'}): ${
          error?.message ?? error
        }`,
      );
    }
  }

  private async enqueue(name: string, data: NotificationJobData): Promise<void> {
    if (!this.notificationsQueue) return;
    try {
      await this.notificationsQueue.add(name, data);
    } catch (error: any) {
      this.logger.error(
        `Failed to enqueue notification job ${name} for ${data.userId}: ${
          error?.message ?? error
        }`,
      );
    }
  }

  async listForUser(
    userId: string,
    query: ListNotificationsQueryDto = {},
  ) {
    const page = Math.max(1, Number(query?.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(query?.limit) || 20));
    const where: any = { userId };
    if (query?.unreadOnly) where.readAt = null;
    if (query?.category) where.category = query.category;

    const [data, total, unreadCount] = await Promise.all([
      this.prisma.notification.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
      }),
      this.prisma.notification.count({ where }),
      this.prisma.notification.count({ where: { userId, readAt: null } }),
    ]);

    return {
      data: data ?? [],
      meta: {
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit),
      },
      unreadCount,
    };
  }

  async getUnreadCount(userId: string) {
    const unreadCount = await this.prisma.notification.count({
      where: { userId, readAt: null },
    });
    return { unreadCount };
  }

  async markAsRead(userId: string, id: string) {
    const notification: any = await this.prisma.notification.findFirst({
      where: { id, userId },
    });
    if (!notification) {
      throw new NotFoundException('Notification not found');
    }

    let readAt: Date = notification.readAt ?? new Date();
    if (!notification.readAt) {
      const updated: any = await this.prisma.notification.update({
        where: { id: notification.id },
        data: { readAt },
      });
      readAt = updated?.readAt ?? readAt;
    }

    const unreadCount = await this.prisma.notification.count({
      where: { userId, readAt: null },
    });
    return { id: notification.id, readAt, unreadCount };
  }

  async markAllAsRead(userId: string) {
    const result: any = await this.prisma.notification.updateMany({
      where: { userId, readAt: null },
      data: { readAt: new Date() },
    });
    return { updated: result?.count ?? 0, unreadCount: 0 };
  }

  private mapPreference(pref: any): NotificationPreferenceView {
    return {
      inAppEnabled: pref?.inAppEnabled ?? true,
      emailEnabled: pref?.emailEnabled ?? true,
      pushEnabled: pref?.pushEnabled ?? true,
      mutedCategories: Array.isArray(pref?.mutedCategories) ? pref.mutedCategories : [],
    };
  }

  async getPreferences(userId: string): Promise<NotificationPreferenceView> {
    const pref = await this.prisma.notificationPreference.findUnique({
      where: { userId },
    });
    return this.mapPreference(pref);
  }

  async updatePreferences(
    userId: string,
    dto: UpdateNotificationPreferencesDto,
  ): Promise<NotificationPreferenceView> {
    const update: any = {};
    if (dto.inAppEnabled !== undefined) update.inAppEnabled = dto.inAppEnabled;
    if (dto.emailEnabled !== undefined) update.emailEnabled = dto.emailEnabled;
    if (dto.pushEnabled !== undefined) update.pushEnabled = dto.pushEnabled;
    if (dto.mutedCategories !== undefined) update.mutedCategories = dto.mutedCategories;

    const pref = await this.prisma.notificationPreference.upsert({
      where: { userId },
      create: {
        userId,
        inAppEnabled: dto.inAppEnabled ?? true,
        emailEnabled: dto.emailEnabled ?? true,
        pushEnabled: dto.pushEnabled ?? true,
        mutedCategories: dto.mutedCategories ?? [],
      },
      update,
    });
    return this.mapPreference(pref);
  }

  getVapidPublicKey() {
    const vapid = this.getNotificationsConfig()?.vapid ?? {};
    const publicKey = vapid.publicKey || null;
    return {
      publicKey,
      enabled: Boolean(vapid.publicKey && vapid.privateKey),
    };
  }

  async subscribePush(userId: string, dto: SubscribePushDto) {
    const endpoint = dto?.endpoint?.trim();
    const p256dh = dto?.keys?.p256dh ?? dto?.p256dh;
    const auth = dto?.keys?.auth ?? dto?.auth;
    if (!endpoint || !p256dh || !auth) {
      throw new BadRequestException('Push subscription endpoint and keys are required');
    }

    const subscription = await this.prisma.pushSubscription.upsert({
      where: { endpoint },
      create: {
        userId,
        endpoint,
        p256dh,
        auth,
        userAgent: dto.userAgent ?? null,
        lastUsedAt: new Date(),
      },
      update: {
        userId,
        p256dh,
        auth,
        userAgent: dto.userAgent ?? null,
        lastUsedAt: new Date(),
      },
    });
    return { id: subscription.id, endpoint: subscription.endpoint };
  }

  async unsubscribePush(userId: string, endpoint: string) {
    const result = await this.prisma.pushSubscription.deleteMany({
      where: { userId, endpoint },
    });
    return { deleted: (result?.count ?? 0) > 0 };
  }

  async sendTest(userId: string) {
    const rule = await this.resolveEffectiveRule('system.test');
    let pref: NotificationPreferenceView = {
      inAppEnabled: true,
      emailEnabled: true,
      pushEnabled: true,
      mutedCategories: [],
    };
    try {
      pref = await this.getPreferences(userId);
    } catch (error: any) {
      this.logger.warn(
        `Failed to load preferences for test notification ${userId}: ${
          error?.message ?? error
        }`,
      );
    }
    const muted = pref.mutedCategories.some(
      (category) => String(category).toLowerCase() === 'system',
    );
    const enabled = rule.isEnabled && !muted;
    const channels = {
      inApp: enabled && rule.inAppEnabled && pref.inAppEnabled,
      push: enabled && rule.pushEnabled && pref.pushEnabled,
      email: enabled && rule.emailEnabled && pref.emailEnabled,
    };

    await this.dispatch({
      eventType: 'system.test',
      recipientUserIds: [userId],
      title: 'Notifikasi Tes',
      body: 'Ini adalah notifikasi uji coba dari ORBIT.',
      actionUrl: '/',
      mobileUrl: '/m/inbox',
    });

    // Never exclude the caller from their own test notification.
    return { ok: true as const, channels };
  }

  private buildRuleItem(
    entry: NotificationCatalogEntry,
    row: any,
  ): NotificationRuleItem {
    return {
      eventType: entry.eventType,
      category: entry.category,
      label: entry.label,
      description: entry.description,
      priority: entry.priority,
      defaultInApp: entry.defaultInApp,
      defaultPush: entry.defaultPush,
      defaultEmail: entry.defaultEmail,
      isEnabled: row?.isEnabled ?? true,
      inAppEnabled: row?.inAppEnabled ?? entry.defaultInApp,
      pushEnabled: row?.pushEnabled ?? entry.defaultPush,
      emailEnabled: row?.emailEnabled ?? entry.defaultEmail,
      configured: Boolean(row),
      updatedBy: row?.updatedBy ?? null,
      updatedAt: row?.updatedAt ?? null,
    };
  }

  async listRules(): Promise<NotificationRuleItem[]> {
    const rows: any[] = await this.prisma.notificationRule.findMany();
    const byEvent = new Map<string, any>(
      (rows ?? []).map((row) => [row.eventType, row]),
    );
    return NOTIFICATION_CATALOG.map((entry) =>
      this.buildRuleItem(entry, byEvent.get(entry.eventType)),
    );
  }

  async updateRule(
    eventType: string,
    dto: UpdateNotificationRuleDto,
    updatedBy: string,
  ): Promise<NotificationRuleItem> {
    const entry = findNotificationCatalogEntry(eventType);
    if (!entry) {
      throw new BadRequestException(`Unknown notification event: ${eventType}`);
    }

    const update: any = { category: entry.category, updatedBy };
    if (dto.isEnabled !== undefined) update.isEnabled = dto.isEnabled;
    if (dto.inAppEnabled !== undefined) update.inAppEnabled = dto.inAppEnabled;
    if (dto.pushEnabled !== undefined) update.pushEnabled = dto.pushEnabled;
    if (dto.emailEnabled !== undefined) update.emailEnabled = dto.emailEnabled;

    const upserted: any = await this.prisma.notificationRule.upsert({
      where: { eventType },
      create: {
        eventType,
        category: entry.category,
        isEnabled: dto.isEnabled ?? true,
        inAppEnabled: dto.inAppEnabled ?? entry.defaultInApp,
        pushEnabled: dto.pushEnabled ?? entry.defaultPush,
        emailEnabled: dto.emailEnabled ?? entry.defaultEmail,
        updatedBy,
      },
      update,
    });
    const row = upserted ?? {
      eventType,
      category: entry.category,
      isEnabled: dto.isEnabled ?? true,
      inAppEnabled: dto.inAppEnabled ?? entry.defaultInApp,
      pushEnabled: dto.pushEnabled ?? entry.defaultPush,
      emailEnabled: dto.emailEnabled ?? entry.defaultEmail,
      updatedBy,
      updatedAt: new Date(),
    };
    return this.buildRuleItem(entry, row);
  }

  getChannelStatus() {
    const config = this.getNotificationsConfig();
    const vapid = config?.vapid ?? {};
    const smtp = config?.smtp ?? {};
    return {
      push: {
        configured: Boolean(vapid.publicKey && vapid.privateKey),
        subject: vapid.subject || null,
      },
      email: {
        configured: Boolean(smtp.host),
        host: smtp.host || null,
        from: smtp.from || null,
      },
    };
  }

  async listDeliveryLogs(query: ListDeliveryLogsQueryDto = {}) {
    const page = Math.max(1, Number(query?.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(query?.limit) || 20));
    const where: any = {};
    if (query?.channel) where.channel = query.channel;
    if (query?.status) where.status = query.status;

    const [rows, total] = await Promise.all([
      this.prisma.notificationDeliveryLog.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
      }),
      this.prisma.notificationDeliveryLog.count({ where }),
    ]);

    const logs: any[] = rows ?? [];
    const userIds = this.uniqueIds(logs.map((log) => log?.userId));
    let users: any[] = [];
    if (userIds.length > 0) {
      users =
        (await this.prisma.user.findMany({
          where: { id: { in: userIds } },
          select: { id: true, fullName: true, username: true, email: true },
        })) ?? [];
    }
    const userById = new Map<string, any>(users.map((user) => [user.id, user]));

    const data = logs.map((log) => {
      const user = userById.get(log.userId);
      return {
        ...log,
        userName: user?.fullName || user?.username || null,
        userEmail: user?.email || null,
      };
    });

    return {
      data,
      meta: {
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit),
      },
    };
  }
}
