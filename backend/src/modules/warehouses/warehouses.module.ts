import { Module } from '@nestjs/common';
import { WarehousesController } from './warehouses.controller';
import { WarehousesService } from './warehouses.service';
import { StockCorrectionsService } from './stock-corrections.service';
import { PrismaService } from '../../shared/services';

/**
 * Warehouses Module
 * Handles warehouse management operations (D2)
 */
@Module({
  controllers: [WarehousesController],
  providers: [WarehousesService, StockCorrectionsService, PrismaService],
  exports: [WarehousesService, StockCorrectionsService],
})
export class WarehousesModule {}
