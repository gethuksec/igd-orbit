import { Module } from '@nestjs/common';
import { OutletTargetsController } from './outlet-targets.controller';
import { OutletTargetsIoService } from './outlet-targets-io.service';
import { OutletTargetsReportService } from './outlet-targets-report.service';

@Module({
  controllers: [OutletTargetsController],
  providers: [OutletTargetsReportService, OutletTargetsIoService],
  exports: [OutletTargetsReportService, OutletTargetsIoService],
})
export class OutletTargetsModule {}
