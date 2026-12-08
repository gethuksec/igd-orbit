import { Module } from '@nestjs/common';
import { LiburController } from './libur.controller';
import { LiburService } from './libur.service';
import { ShiftsModule } from '../shifts/shifts.module';

/**
 * Libur Module — employee monthly off-day quotas + requests
 */
@Module({
  imports: [ShiftsModule],
  controllers: [LiburController],
  providers: [LiburService],
  exports: [LiburService],
})
export class LiburModule {}
