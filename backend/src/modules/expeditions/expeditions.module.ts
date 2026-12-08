import { Module } from '@nestjs/common';
import { ExpeditionsController } from './expeditions.controller';
import { ExpeditionsService } from './expeditions.service';

/**
 * Expeditions Module
 * Handles expedition management operations
 */
@Module({
  controllers: [ExpeditionsController],
  providers: [ExpeditionsService],
  exports: [ExpeditionsService],
})
export class ExpeditionsModule {}
