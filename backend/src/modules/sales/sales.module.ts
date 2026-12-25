import { Module } from '@nestjs/common';
import { SalesTransactionsController } from './sales-transactions.controller';
import { SalesTransactionsService } from './sales-transactions.service';
import { SalesReturnsController } from './sales-returns.controller';
import { SalesReturnsService } from './sales-returns.service';
import { CustomerDepositsController } from './customer-deposits.controller';
import { CustomerDepositsService } from './customer-deposits.service';
import { SalesReportsController } from './sales-reports.controller';
import { SalesReportDetailController } from './sales-report-detail.controller';
import { SalesReportsService } from './sales-reports.service';
import { SalesReportDetailService } from './sales-report-detail.service';
import { CustomersModule } from '../customers/customers.module';
import { FinanceModule } from '../finance/finance.module';
import { MandatoryRulesModule } from '../mandatory-rules/mandatory-rules.module';
import { CostingModule } from '../costing/costing.module';
import { StorageService } from '../../shared/services/storage.service';

/**
 * Sales Module
 * Handles sales and POS transaction operations
 */
@Module({
  imports: [
    CustomersModule,
    FinanceModule,
    MandatoryRulesModule,
    CostingModule,
  ],
  controllers: [
    SalesTransactionsController,
    SalesReturnsController,
    CustomerDepositsController,
    SalesReportsController,
    SalesReportDetailController,
  ],
  providers: [
    SalesTransactionsService,
    SalesReturnsService,
    CustomerDepositsService,
    SalesReportsService,
    SalesReportDetailService,
    StorageService,
  ],
  exports: [
    SalesTransactionsService,
    SalesReturnsService,
    CustomerDepositsService,
    SalesReportsService,
    SalesReportDetailService,
  ],
})
export class SalesModule {}
