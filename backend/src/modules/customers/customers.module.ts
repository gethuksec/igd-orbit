import { Module } from '@nestjs/common';
import { CustomersController } from './customers.controller';
import { CustomersService } from './customers.service';
import { CustomerIntakeController } from './customer-intake.controller';
import { CustomerIntakeService } from './customer-intake.service';
import { WilayahModule } from '../wilayah/wilayah.module';

/**
 * Customers Module
 * Handles customer management operations
 */
@Module({
  imports: [WilayahModule],
  controllers: [CustomersController, CustomerIntakeController],
  providers: [CustomersService, CustomerIntakeService],
  exports: [CustomersService],
})
export class CustomersModule {}
