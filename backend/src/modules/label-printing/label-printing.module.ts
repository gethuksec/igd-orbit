import { Module } from '@nestjs/common';
import { LabelPrintingService } from './label-printing.service';
import { LabelPrintingController } from './label-printing.controller';

@Module({
  providers: [LabelPrintingService],
  controllers: [LabelPrintingController],
  exports: [LabelPrintingService],
})
export class LabelPrintingModule {}
