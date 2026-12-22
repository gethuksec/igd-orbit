import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../../../shared/services/prisma.service';
import type { NotificationJobData } from '../notifications.types';

export const WEB_PUSH_MODULE = 'WEB_PUSH_MODULE';

@Injectable()
export class WebPushChannel {
  private readonly logger = new Logger(WebPushChannel.name);
  private configured = false;
  private vapidSubject = 'mailto:admin@igdponsel.com';
  private vapidPublicKey = '';
  private vapidPrivateKey = '';
  private vapidDetailsSet = false;
  private webPushModule: any = null;
  private webPushPromise: Promise<any> | null = null;

  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly configService?: ConfigService,
    @Optional() @Inject(WEB_PUSH_MODULE) injectedWebPush?: any,
  ) {
    this.webPushModule = injectedWebPush ?? null;
    this.initialize();
  }

  private getNotificationsConfig(): any {
    const get = (this.configService as any)?.get;
    if (typeof get !== 'function') return {};
    return get.call(this.configService, 'notifications') ?? {};
  }

  private initialize(): void {
    const vapid = this.getNotificationsConfig()?.vapid ?? {};
    this.vapidPublicKey = vapid.publicKey || process.env.VAPID_PUBLIC_KEY || '';
    this.vapidPrivateKey = vapid.privateKey || process.env.VAPID_PRIVATE_KEY || '';
    this.vapidSubject =
      vapid.subject || process.env.VAPID_SUBJECT || 'mailto:admin@igdponsel.com';
    this.configured = Boolean(this.vapidPublicKey && this.vapidPrivateKey);
  }

  /**
   * Lazy ESM import: web-push v4 cannot be required from Jest's CJS runtime.
   * Cached on the instance; VAPID details are set once after loading.
   */
  private async loadWebPush(): Promise<any> {
    if (!this.webPushModule) {
      if (!this.webPushPromise) {
        this.webPushPromise = (async () => {
          const dynamicImport = new Function('m', 'return import(m)') as (
            m: string,
          ) => Promise<any>;
          const imported = await dynamicImport('web-push');
          const module = imported?.default ?? imported;
          this.webPushModule = module;
          return module;
        })().catch((error) => {
          this.webPushPromise = null;
          throw error;
        });
      }
      const loaded = await this.webPushPromise;
      if (!this.webPushModule) this.webPushModule = loaded;
    }

    if (
      this.configured &&
      !this.vapidDetailsSet &&
      typeof this.webPushModule?.setVapidDetails === 'function'
    ) {
      this.webPushModule.setVapidDetails(
        this.vapidSubject,
        this.vapidPublicKey,
        this.vapidPrivateKey,
      );
      this.vapidDetailsSet = true;
    }
    return this.webPushModule;
  }

  protected async sendNotification(
    subscription: any,
    payload: string,
  ): Promise<void> {
    const webpush = await this.loadWebPush();
    if (typeof webpush?.sendNotification !== 'function') {
      throw new Error('Web Push sendNotification is unavailable');
    }
    await webpush.sendNotification(subscription, payload);
  }

  private normalizeData(
    input: NotificationJobData | string,
    maybePayload?: Partial<NotificationJobData>,
  ): NotificationJobData {
    if (typeof input === 'string') {
      return {
        eventType: 'system.unknown',
        title: '',
        body: '',
        ...(maybePayload ?? {}),
        userId: input,
      };
    }
    return input;
  }

  private async writeLog(
    data: NotificationJobData,
    status: 'sent' | 'failed' | 'skipped',
    target: string | null,
    errorMessage: string | null,
  ): Promise<void> {
    try {
      await this.prisma.notificationDeliveryLog.create({
        data: {
          notificationId: data.notificationId ?? null,
          userId: data.userId,
          eventType: data.eventType,
          channel: 'push',
          status,
          target,
          errorMessage,
          attempts: data.attempts ?? 1,
        },
      });
    } catch (error: any) {
      this.logger.warn(
        `Failed to write push delivery log for ${data.userId}: ${error?.message ?? error}`,
      );
    }
  }

  private async removeStaleSubscription(subscription: any): Promise<void> {
    const delegate: any = this.prisma.pushSubscription;
    try {
      if (typeof delegate.delete === 'function') {
        await delegate.delete({ where: { id: subscription.id } });
      } else if (typeof delegate.deleteMany === 'function') {
        await delegate.deleteMany({ where: { id: subscription.id } });
      }
    } catch {
      // Stale subscription may already be gone.
    }
  }

  private async touchSubscription(subscription: any): Promise<void> {
    const delegate: any = this.prisma.pushSubscription;
    try {
      if (typeof delegate.update === 'function') {
        await delegate.update({
          where: { id: subscription.id },
          data: { lastUsedAt: new Date() },
        });
      } else if (typeof delegate.updateMany === 'function') {
        await delegate.updateMany({
          where: { id: subscription.id },
          data: { lastUsedAt: new Date() },
        });
      }
    } catch {
      // lastUsedAt is best-effort.
    }
  }

  async send(
    input: NotificationJobData | string,
    maybePayload?: Partial<NotificationJobData>,
  ): Promise<void> {
    const data = this.normalizeData(input, maybePayload);
    if (!data?.userId) return;

    if (!this.configured) {
      await this.writeLog(
        data,
        'skipped',
        null,
        'Web Push belum dikonfigurasi (VAPID kosong)',
      );
      return;
    }

    let subscriptions: any[] = [];
    try {
      subscriptions =
        (await this.prisma.pushSubscription.findMany({
          where: { userId: data.userId },
        })) ?? [];
    } catch (error: any) {
      await this.writeLog(
        data,
        'failed',
        null,
        `Gagal membaca subscription push: ${error?.message ?? error}`,
      );
      return;
    }

    if (subscriptions.length === 0) {
      await this.writeLog(data, 'skipped', null, 'Tidak ada subscription push');
      return;
    }

    const payload = JSON.stringify({
      title: data.title || 'ORBIT',
      body: data.body || '',
      url: data.actionUrl || data.mobileUrl || '/',
      tag: data.dedupeKey || data.notificationId || data.eventType,
      notificationId: data.notificationId ?? null,
    });

    for (const subscription of subscriptions) {
      try {
        await this.sendNotification(
          {
            endpoint: subscription.endpoint,
            keys: {
              p256dh: subscription.p256dh,
              auth: subscription.auth,
            },
          },
          payload,
        );
        await this.touchSubscription(subscription);
        await this.writeLog(data, 'sent', subscription.endpoint, null);
      } catch (error: any) {
        const statusCode = error?.statusCode ?? error?.status;
        if (statusCode === 404 || statusCode === 410) {
          await this.removeStaleSubscription(subscription);
        }
        const reason =
          error?.body ||
          error?.message ||
          (statusCode ? `HTTP ${statusCode}` : 'Gagal mengirim Web Push');
        await this.writeLog(
          data,
          'failed',
          subscription.endpoint ?? null,
          String(reason),
        );
      }
    }
  }

  async deliver(data: NotificationJobData): Promise<void> {
    return this.send(data);
  }

  async sendPush(
    input: NotificationJobData | string,
    maybePayload?: Partial<NotificationJobData>,
  ): Promise<void> {
    return this.send(input, maybePayload);
  }
}
