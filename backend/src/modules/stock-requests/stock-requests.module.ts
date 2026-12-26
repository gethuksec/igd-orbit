import { Module } from '@nestjs/common';
import { StockRequestsController } from './stock-requests.controller';
import { StockRequestsService } from './stock-requests.service';
import { WilayahModule } from '../wilayah/wilayah.module';

@Module({
  imports: [WilayahModule],
  controllers: [StockRequestsController],
  providers: [StockRequestsService],
  exports: [StockRequestsService],
})
export class StockRequestsModule {}
