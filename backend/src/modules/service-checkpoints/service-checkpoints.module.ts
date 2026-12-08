import { Module } from '@nestjs/common';
import { ServiceCheckpointsController } from './service-checkpoints.controller';
import { ServiceCheckpointsService } from './service-checkpoints.service';

/**
 * Service Checkpoints Module
 * Kelengkapan master data (dynamic checklist for service forms)
 */
@Module({
  controllers: [ServiceCheckpointsController],
  providers: [ServiceCheckpointsService],
  exports: [ServiceCheckpointsService],
})
export class ServiceCheckpointsModule {}
