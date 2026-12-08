import { Module } from '@nestjs/common';
import { StockOutService } from './stock-out.service';
import { StockOutController } from './stock-out.controller';

@Module({
  providers: [StockOutService],
  controllers: [StockOutController],
  exports: [StockOutService],
})
export class StockOutModule {}
