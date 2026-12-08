import { Module } from '@nestjs/common';
import { ApprovalSettingsController } from './approval-settings.controller';
import { ApprovalSettingsService } from './approval-settings.service';

@Module({
  providers: [ApprovalSettingsService],
  controllers: [ApprovalSettingsController],
  exports: [ApprovalSettingsService],
})
export class ApprovalSettingsModule {}
