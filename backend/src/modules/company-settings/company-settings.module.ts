import { Module } from '@nestjs/common';
import { CompanySettingsController } from './company-settings.controller';
import { CompanySettingsService } from './company-settings.service';

@Module({
  providers: [CompanySettingsService],
  controllers: [CompanySettingsController],
  exports: [CompanySettingsService],
})
export class CompanySettingsModule {}
