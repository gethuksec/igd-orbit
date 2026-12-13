import { Global, Module } from '@nestjs/common';
import { CostingService } from './costing.service';

/**
 * IGDERP-385 — FIFO costing is needed by purchasing (GR), stock-in,
 * stock-out, sales, mutasi and opname, so the provider is global.
 */
@Global()
@Module({
  providers: [CostingService],
  exports: [CostingService],
})
export class CostingModule {}
