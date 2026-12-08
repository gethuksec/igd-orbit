import { Module } from '@nestjs/common';
import { PenaltyTypesController } from './penalty-types.controller';
import { PenaltyTypesService } from './penalty-types.service';

/**
 * Penalty Types Module (IGDERP-261)
 */
@Module({
  controllers: [PenaltyTypesController],
  providers: [PenaltyTypesService],
  exports: [PenaltyTypesService],
})
export class PenaltyTypesModule {}
