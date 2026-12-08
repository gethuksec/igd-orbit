import { Module } from '@nestjs/common';
import { DeviceTypesController } from './device-types.controller';
import { DeviceTypesService } from './device-types.service';

/**
 * Device Types Module (IGDERP-169)
 * Master data for Smart Repair device types.
 */
@Module({
  controllers: [DeviceTypesController],
  providers: [DeviceTypesService],
  exports: [DeviceTypesService],
})
export class DeviceTypesModule {}
