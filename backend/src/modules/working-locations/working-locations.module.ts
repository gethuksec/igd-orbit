import { Module } from '@nestjs/common';
import { WorkingLocationsService } from './services/working-locations.service';
import { WorkingLocationsController } from './working-locations.controller';

@Module({
  controllers: [WorkingLocationsController],
  providers: [WorkingLocationsService],
  exports: [WorkingLocationsService],
})
export class WorkingLocationsModule {}
