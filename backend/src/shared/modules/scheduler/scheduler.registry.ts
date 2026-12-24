import { Injectable, Logger } from '@nestjs/common';

export type SchedulerHandler = () => Promise<any> | any;

@Injectable()
export class SchedulerRegistry {
  private readonly logger = new Logger(SchedulerRegistry.name);
  private readonly handlers = new Map<string, SchedulerHandler>();

  register(name: string, handler: SchedulerHandler): void {
    if (this.handlers.has(name)) {
      this.logger.warn(`Duplicate scheduler job registered: ${name}`);
    }
    this.handlers.set(name, handler);
  }

  get(name: string): SchedulerHandler | undefined {
    return this.handlers.get(name);
  }

  has(name: string): boolean {
    return this.handlers.has(name);
  }
}
