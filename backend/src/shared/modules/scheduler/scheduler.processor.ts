import { Logger } from '@nestjs/common';
import { Processor, WorkerHost } from '@nestjs/bullmq';
import type { Job } from 'bullmq';
import { SchedulerRegistry } from './scheduler.registry';

@Processor('scheduler')
export class SchedulerProcessor extends WorkerHost {
  private readonly logger = new Logger(SchedulerProcessor.name);

  constructor(private readonly registry: SchedulerRegistry) {
    super();
  }

  async process(job: Job): Promise<any> {
    const handler = this.registry.get(job.name);
    if (!handler) {
      this.logger.warn(`Unknown scheduler job: ${job.name}`);
      return null;
    }

    try {
      return await handler();
    } catch (error: any) {
      this.logger.error(
        `Scheduler job failed: ${job.name}: ${error?.message ?? error}`,
      );
      throw error;
    }
  }
}
