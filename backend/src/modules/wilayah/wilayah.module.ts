import { Module } from '@nestjs/common';
import { WilayahController } from './wilayah.controller';
import { WilayahService } from './wilayah.service';
import { PrismaService } from '../../shared/services';

/**
 * Wilayah Module (IGDERP-376)
 * Read-only nasional wilayah for address cascades.
 */
@Module({
  controllers: [WilayahController],
  providers: [WilayahService, PrismaService],
  exports: [WilayahService],
})
export class WilayahModule {}
