import { Module } from '@nestjs/common';
import { CustomerTypesController } from './customer-types.controller';
import { CustomerTypesService } from './customer-types.service';

/**
 * Sales Types Module
 * Handles sales type management operations
 */
@Module({
  controllers: [CustomerTypesController],
  providers: [CustomerTypesService],
  exports: [CustomerTypesService],
})
export class CustomerTypesModule {}
