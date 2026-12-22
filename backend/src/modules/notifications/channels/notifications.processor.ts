import { Logger, OnModuleInit, Optional } from '@nestjs/common';
import { InjectQueue, Processor, WorkerHost } from '@nestjs/bullmq';
import type { Job, Queue } from 'bullmq';
import { PrismaService } from '../../../shared/services/prisma.service';
import { NotificationsService } from '../notifications.service';
import { RecipientResolverService } from '../recipient-resolver.service';
import { WebPushChannel } from './web-push.channel';
import { EmailChannel } from './email.channel';

const INVENTORY_ALERT_ROLES = [
  'SODO',
  'HS',
  'SPV-SC',
  'MP',
  'SPV',
  'CSO',
  'ASA',
  'MGR',
];

@Processor('notifications')
export class NotificationsProcessor extends WorkerHost implements OnModuleInit {
  private readonly logger = new Logger(NotificationsProcessor.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly webPushChannel: WebPushChannel,
    private readonly emailChannel: EmailChannel,
    private readonly notificationsService: NotificationsService,
    private readonly recipientResolver: RecipientResolverService,
    @Optional()
    @InjectQueue('notifications')
    private readonly notificationsQueue?: Queue,
  ) {
    super();
  }

  async onModuleInit(): Promise<void> {
    if (!this.notificationsQueue) return;

    const repeatables: Array<{ name: string; options: any }> = [
      {
        name: 'sweep-service-sla',
        options: { repeat: { every: 15 * 60 * 1000 } },
      },
      {
        name: 'sweep-low-stock',
        options: { repeat: { pattern: '0 8 * * *', tz: 'Asia/Jakarta' } },
      },
      {
        name: 'cleanup-old-notifications',
        options: { repeat: { pattern: '0 2 * * *', tz: 'Asia/Jakarta' } },
      },
    ];

    for (const repeatable of repeatables) {
      try {
        await this.notificationsQueue.add(repeatable.name, {}, repeatable.options);
      } catch (error: any) {
        // Redis may be unavailable in tests/bootstrapping; never crash boot.
        this.logger.warn(
          `Failed to register repeatable job ${repeatable.name}: ${
            error?.message ?? error
          }`,
        );
      }
    }
  }

  async process(job: Job): Promise<any> {
    switch (job.name) {
      case 'deliver-push': {
        const channel: any = this.webPushChannel;
        const send = channel?.send ?? channel?.sendPush ?? channel?.deliver;
        if (typeof send === 'function') {
          await send.call(channel, job.data);
        }
        return;
      }
      case 'deliver-email': {
        const channel: any = this.emailChannel;
        const send = channel?.send ?? channel?.sendEmail ?? channel?.deliver;
        if (typeof send === 'function') {
          await send.call(channel, job.data);
        }
        return;
      }
      case 'sweep-service-sla':
        return this.sweepServiceSla();
      case 'sweep-low-stock':
        return this.sweepLowStock();
      case 'cleanup-old-notifications':
        return this.cleanupOldNotifications();
      default:
        this.logger.warn(`Unknown notification job: ${job.name}`);
        return;
    }
  }

  async sweepServiceSla() {
    const now = new Date();
    const horizon = new Date(now.getTime() + 60 * 60 * 1000);
    const orders: any[] = await this.prisma.serviceOrder.findMany({
      where: {
        status: {
          notIn: ['completed', 'picked_up', 'cancelled', 'void'],
        },
        slaDueDate: { not: null, lte: horizon },
      },
      select: {
        id: true,
        serviceNumber: true,
        status: true,
        branchId: true,
        slaDueDate: true,
        assignedTechnicianId: true,
        branch: {
          select: { id: true, name: true, headOfServiceId: true },
        },
      },
    });

    const inactiveStatuses = ['completed', 'picked_up', 'cancelled', 'void'];
    let dispatched = 0;
    for (const order of orders ?? []) {
      if (!order?.slaDueDate) continue;
      if (order.status && inactiveStatuses.includes(order.status)) continue;
      const due =
        order.slaDueDate instanceof Date
          ? order.slaDueDate
          : new Date(order.slaDueDate);
      if (Number.isNaN(due.getTime()) || due.getTime() > horizon.getTime()) continue;

      const kind = due.getTime() <= now.getTime() ? 'overdue' : 'warning';
      const eventType = `service.sla.${kind}`;
      const branchId = order.branchId ?? order.branch?.id ?? null;
      const branchHeadId =
        order.branch?.headOfServiceId ??
        order.branch?.headOfService?.id ??
        order.headOfServiceId ??
        null;

      const recipients: string[] = [
        order.assignedTechnicianId ?? order.technicianId ?? null,
        branchHeadId,
      ].filter((id): id is string => typeof id === 'string' && id.length > 0);

      if (!branchHeadId && branchId) {
        try {
          const roleHolders = await this.recipientResolver.resolveUsersByRoles(
            ['HS'],
            branchId,
          );
          recipients.push(...(roleHolders ?? []));
        } catch (error: any) {
          this.logger.warn(
            `Failed to resolve HS recipients for branch ${branchId}: ${
              error?.message ?? error
            }`,
          );
        }
      }

      const recipientUserIds = [...new Set(recipients.filter(Boolean))];
      if (recipientUserIds.length === 0) continue;

      const dedupeKey = `sla:${kind}:${order.id}:${due.toISOString()}`;
      const dueLabel = due.toLocaleString('id-ID', {
        timeZone: 'Asia/Jakarta',
      });
      const title =
        kind === 'overdue' ? 'SLA Servis Terlambat' : 'SLA Servis Hampir Habis';
      const body =
        kind === 'overdue'
          ? `Order servis ${order.serviceNumber} melewati batas SLA (${dueLabel} WIB).`
          : `Order servis ${order.serviceNumber} akan mencapai batas SLA pada ${dueLabel} WIB.`;

      await this.notificationsService.dispatch({
        eventType,
        recipientUserIds,
        title,
        body,
        actionUrl: `/service/orders/${order.id}`,
        mobileUrl: `/m/service/${order.id}`,
        entityType: 'service_order',
        entityId: order.id,
        branchId,
        metadata: {
          serviceNumber: order.serviceNumber ?? null,
          slaDueDate: due.toISOString(),
          kind,
        },
        dedupeKey,
      });
      dispatched += 1;
    }

    return { checked: (orders ?? []).length, dispatched };
  }

  async sweepLowStock() {
    const stocks: any[] = await this.prisma.productStock.findMany({
      where: { minStock: { gt: 0 } },
      select: {
        id: true,
        branchId: true,
        productId: true,
        quantityAvailable: true,
        minStock: true,
        product: { select: { name: true, sku: true } },
      },
    });

    const groups = new Map<string, any[]>();
    for (const stock of stocks ?? []) {
      const minStock = Number(stock?.minStock ?? 0);
      const quantity = Number(stock?.quantityAvailable ?? stock?.quantity ?? 0);
      if (!(minStock > 0) || quantity > minStock) continue;
      const branchId = stock?.branchId ?? stock?.warehouse?.outletId ?? null;
      if (!branchId) continue;
      const items = groups.get(branchId) ?? [];
      items.push(stock);
      groups.set(branchId, items);
    }

    const dateKey = new Date().toISOString().slice(0, 10);
    let dispatched = 0;

    for (const [branchId, items] of groups.entries()) {
      let roleHolders: string[] = [];
      try {
        roleHolders = await this.recipientResolver.resolveUsersByRoles(
          INVENTORY_ALERT_ROLES,
          branchId,
        );
      } catch (error: any) {
        this.logger.warn(
          `Failed to resolve low-stock recipients for branch ${branchId}: ${
            error?.message ?? error
          }`,
        );
      }

      const recipientUserIds = [...new Set(roleHolders ?? [])];
      if (recipientUserIds.length === 0) continue;

      const productNames = items
        .map((item) => item?.product?.name || item?.productId)
        .filter(Boolean)
        .slice(0, 5)
        .join(', ');
      const body = `${items.length} produk di cabang mencapai stok minimum${
        productNames ? `: ${productNames}` : ''
      }.`;

      await this.notificationsService.dispatch({
        eventType: 'inventory.low_stock',
        recipientUserIds,
        title: 'Peringatan Stok Menipis',
        body,
        actionUrl: '/inventory/stock',
        entityType: 'branch',
        entityId: branchId,
        branchId,
        metadata: {
          count: items.length,
          productIds: items.map((item) => item?.productId).filter(Boolean),
        },
        dedupeKey: `low-stock:${branchId}:${dateKey}`,
      });
      dispatched += 1;
    }

    return { branches: groups.size, dispatched };
  }

  async cleanupOldNotifications() {
    const cutoff = new Date(Date.now() - 90 * 24 * 60 * 60 * 1000);
    const result: any = await this.prisma.notification.deleteMany({
      where: { readAt: { not: null, lt: cutoff } },
    });
    return { deleted: result?.count ?? 0, cutoff };
  }
}
