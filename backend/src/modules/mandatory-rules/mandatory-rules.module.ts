import { Module } from '@nestjs/common';
import { MandatoryRulesController } from './mandatory-rules.controller';
import { MandatoryRulesService } from './mandatory-rules.service';

/**
 * IGDERP-329/330 — Mandatory (wajib-isi) rules per role per menu.
 */
@Module({
  controllers: [MandatoryRulesController],
  providers: [MandatoryRulesService],
  exports: [MandatoryRulesService],
})
export class MandatoryRulesModule {}
