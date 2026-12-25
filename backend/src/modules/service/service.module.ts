import { Module } from '@nestjs/common';
import { StorageService } from '../../shared/services/storage.service';
import { FileTokenService } from '../../shared/services/file-token.service';
import { ServiceOrdersService } from './service-orders.service';
import { ServiceOrdersController } from './service-orders.controller';
import { ServiceTypesService } from './service-types.service';
import { ServiceTypesController } from './service-types.controller';
import { ServiceReturnsService } from './service-returns.service';
import { ServiceReturnsController } from './service-returns.controller';
import { ServiceReportsService } from './service-reports.service';
import { ServiceReportsController } from './service-reports.controller';
import { FinanceModule } from '../finance/finance.module';
import { SalesModule } from '../sales/sales.module';
import { ApprovalSettingsModule } from '../approval-settings/approval-settings.module';
import { MandatoryRulesModule } from '../mandatory-rules/mandatory-rules.module';
import { CostingModule } from '../costing/costing.module';

@Module({
  imports: [
    FinanceModule,
    SalesModule,
    ApprovalSettingsModule,
    MandatoryRulesModule,
    CostingModule,
  ],
  providers: [
    StorageService,
    FileTokenService,
    ServiceOrdersService,
    ServiceTypesService,
    ServiceReturnsService,
    ServiceReportsService,
  ],
  controllers: [
    ServiceOrdersController,
    ServiceTypesController,
    ServiceReturnsController,
    ServiceReportsController,
  ],
  exports: [ServiceOrdersService, ServiceTypesService, ServiceReturnsService, ServiceReportsService],
})
export class ServiceModule {}
