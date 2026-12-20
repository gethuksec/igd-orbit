import { Module } from '@nestjs/common';
import { StockOutService } from './stock-out.service';
import { StockOutController } from './stock-out.controller';
import { FinanceModule } from '../finance/finance.module';

@Module({
  imports: [FinanceModule],
  providers: [StockOutService],
  controllers: [StockOutController],
  exports: [StockOutService],
})
export class StockOutModule {}
