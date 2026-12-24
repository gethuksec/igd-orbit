import { Injectable, Logger, OnModuleInit, Optional } from '@nestjs/common';
import { InjectQueue } from '@nestjs/bullmq';
import type { Queue } from 'bullmq';
import { SchedulerService } from '../../shared/modules/scheduler';
import { NotificationsProcessor } from './channels/notifications.processor';

const LEGACY_REPEATABLE_JOBS = new Set([
  'sweep-service-sla',
  'sweep-low-stock',
  'cleanup-old-notifications',
]);

@Injectable()
export class NotificationsScheduler implements OnModuleInit {
  private readonly logger = new Logger(NotificationsScheduler.name);

  constructor(
    private readonly scheduler: SchedulerService,
    private readonly processor: NotificationsProcessor,
    @Optional()
    @InjectQueue('notifications')
    private readonly queue?: Queue,
  ) {}

  async onModuleInit(): Promise<void> {
    this.scheduler.register('sweep-service-sla', () =>
      this.processor.sweepServiceSla(),
    );
    this.scheduler.register('sweep-low-stock', () =>
      this.processor.sweepLowStock(),
    );
    this.scheduler.register('cleanup-old-notifications', () =>
      this.processor.cleanupOldNotifications(),
    );

    const schedules: Array<{
      name: string;
      options: { pattern: string; tz: string };
    }> = [
      {
        name: 'sweep-service-sla',
        options: { pattern: '*/15 * * * *', tz: 'Asia/Jakarta' },
      },
      {
        name: 'sweep-low-stock',
        options: { pattern: '0 8 * * *', tz: 'Asia/Jakarta' },
      },
      {
        name: 'cleanup-old-notifications',
        options: { pattern: '0 2 * * *', tz: 'Asia/Jakarta' },
      },
    ];

    for (const schedule of schedules) {
      try {
        await this.scheduler.schedule(schedule.name, schedule.options);
      } catch (error: any) {
        this.logger.warn(
          `Failed to schedule notification job ${schedule.name}: ${
            error?.message ?? error
          }`,
        );
      }
    }

    await this.cleanupLegacyRepeatables();
  }

  private async cleanupLegacyRepeatables(): Promise<void> {
    if (!this.queue) return;

    let repeatableJobs: Array<{ name?: string; key?: string; id?: string | null }> = [];
    try {
      repeatableJobs = (await this.queue.getRepeatableJobs()) ?? [];
    } catch (error: any) {
      this.logger.warn(
        `Failed to list legacy notification repeatable jobs: ${
          error?.message ?? error
        }`,
      );
      return;
    }

    for (const job of repeatableJobs) {
      if (!job?.name || !LEGACY_REPEATABLE_JOBS.has(job.name)) continue;
      const key = job.key ?? job.id;
      if (!key) continue;

      try {
        await this.queue.removeRepeatableByKey(key);
      } catch (error: any) {
        this.logger.warn(
          `Failed to remove legacy repeatable job ${job.name}: ${
            error?.message ?? error
          }`,
        );
      }
    }
  }
}
