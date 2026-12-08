import { Module } from '@nestjs/common';
import { WilayahController } from './wilayah.controller';
import { WilayahService } from './wilayah.service';

/**
 * Wilayah Module (IGDERP-376)
 * Read-only nasional wilayah for address cascades.
 */
@Module({
  controllers: [WilayahController],
  providers: [WilayahService],
  exports: [WilayahService],
})
export class WilayahModule {}
