import { Module } from '@nestjs/common';
import { StockService } from './stock.service';
import { StockController } from './stock.controller';
import { StockOpnameService } from './stock-opname.service';
import { StockOpnameController } from './stock-opname.controller';

@Module({
  providers: [StockService, StockOpnameService],
  controllers: [StockController, StockOpnameController],
  exports: [StockService, StockOpnameService],
})
export class InventoryModule {}
