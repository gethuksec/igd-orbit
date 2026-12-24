import { Injectable, Logger, Optional } from '@nestjs/common';
import { InjectQueue } from '@nestjs/bullmq';
import type { Queue } from 'bullmq';
import { SchedulerHandler, SchedulerRegistry } from './scheduler.registry';

@Injectable()
export class SchedulerService {
  private readonly logger = new Logger(SchedulerService.name);

  constructor(
    private readonly registry: SchedulerRegistry,
    @Optional()
    @InjectQueue('scheduler')
    private readonly queue?: Queue,
  ) {}

  register(name: string, handler: SchedulerHandler): void {
    this.registry.register(name, handler);
  }

  async schedule(
    name: string,
    opts: { pattern: string; tz?: string },
  ): Promise<void> {
    if (!this.queue) {
      this.logger.warn(
        `Scheduler queue unavailable; cannot schedule job: ${name}`,
      );
      return;
    }

    try {
      await this.queue.add(
        name,
        {},
        {
          repeat: {
            pattern: opts.pattern,
            ...(opts.tz ? { tz: opts.tz } : {}),
          },
        },
      );
    } catch (error: any) {
      this.logger.warn(
        `Failed to schedule job ${name}: ${error?.message ?? error}`,
      );
    }
  }
}
