import { Module } from '@nestjs/common';
import { MandatoryRulesController } from './mandatory-rules.controller';
import { MandatoryRulesService } from './mandatory-rules.service';
import { PrismaService } from '../../shared/services';

/**
 * IGDERP-329/330 — Mandatory (wajib-isi) rules per role per menu.
 */
@Module({
  controllers: [MandatoryRulesController],
  providers: [MandatoryRulesService, PrismaService],
  exports: [MandatoryRulesService],
})
export class MandatoryRulesModule {}
