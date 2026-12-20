import { Module } from '@nestjs/common';
import { StockService } from './stock.service';
import { StockController } from './stock.controller';
import { StockOpnameService } from './stock-opname.service';
import { StockOpnameController } from './stock-opname.controller';
import { FinanceModule } from '../finance/finance.module';

@Module({
  imports: [FinanceModule],
  providers: [StockService, StockOpnameService],
  controllers: [StockController, StockOpnameController],
  exports: [StockService, StockOpnameService],
})
export class InventoryModule {}
