import { Module } from '@nestjs/common';
import { SuppliersController } from './suppliers.controller';
import { SuppliersService } from './suppliers.service';

/**
 * Suppliers Module (IGDERP-381)
 * Suppliers live in their own table, served by SuppliersService.
 * No dependency on CustomersModule — the buy side is fully separated.
 * PrismaService comes from the global PrismaModule (IGDERP-378 singleton).
 */
@Module({
  controllers: [SuppliersController],
  providers: [SuppliersService],
  exports: [SuppliersService],
})
export class SuppliersModule {}
