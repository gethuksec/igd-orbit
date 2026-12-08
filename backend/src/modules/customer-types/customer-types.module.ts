import { Module } from '@nestjs/common';
import { CustomerTypesController } from './customer-types.controller';
import { CustomerTypesService } from './customer-types.service';

/**
 * Customer Types Module
 * Handles customer type management operations
 */
@Module({
  controllers: [CustomerTypesController],
  providers: [CustomerTypesService],
  exports: [CustomerTypesService],
})
export class CustomerTypesModule {}
