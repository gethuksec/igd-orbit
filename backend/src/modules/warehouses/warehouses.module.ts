import { Module } from '@nestjs/common';
import { WarehousesController } from './warehouses.controller';
import { WarehousesService } from './warehouses.service';
import { StockCorrectionsService } from './stock-corrections.service';

/**
 * Warehouses Module
 * Handles warehouse management operations (D2)
 */
@Module({
  controllers: [WarehousesController],
  providers: [WarehousesService, StockCorrectionsService],
  exports: [WarehousesService, StockCorrectionsService],
})
export class WarehousesModule {}
