import { Global, Module } from '@nestjs/common';
import { BullModule } from '@nestjs/bullmq';
import { SchedulerRegistry } from './scheduler.registry';
import { SchedulerService } from './scheduler.service';
import { SchedulerProcessor } from './scheduler.processor';

@Global()
@Module({
  imports: [BullModule.registerQueue({ name: 'scheduler' })],
  providers: [SchedulerRegistry, SchedulerService, SchedulerProcessor],
  exports: [SchedulerRegistry, SchedulerService],
})
export class SchedulerModule {}
