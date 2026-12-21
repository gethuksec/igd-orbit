import { Module } from '@nestjs/common';
import { ChartOfAccountsService } from './services/chart-of-accounts.service';
import { CoaMappingsService } from './services/coa-mappings.service';
import { CoaResolverService } from './services/coa-resolver.service';
import { JournalEntriesService } from './services/journal-entries.service';
import { ExpensesService } from './services/expenses.service';
import { PettyCashService } from './services/petty-cash.service';
import { AccountsReceivableService } from './services/accounts-receivable.service';
import { FinancialReportsService } from './services/financial-reports.service';
import { ChartOfAccountsController } from './chart-of-accounts.controller';
import { CoaMappingsController } from './coa-mappings.controller';
import { JournalEntriesController } from './journal-entries.controller';
import { ExpensesController } from './expenses.controller';
import { PettyCashController } from './petty-cash.controller';
import { AccountsReceivableController } from './accounts-receivable.controller';
import { FinancialReportsController } from './financial-reports.controller';
import { StorageService } from '../../shared/services/storage.service';
import { FileTokenService } from '../../shared/services/file-token.service';
import { PermissionsGuard } from '../../shared/guards/permissions.guard';

@Module({
  providers: [
    ChartOfAccountsService,
    CoaMappingsService,
    CoaResolverService,
    JournalEntriesService,
    ExpensesService,
    PettyCashService,
    AccountsReceivableService,
    FinancialReportsService,
    StorageService,
    FileTokenService,
    PermissionsGuard,
  ],
  controllers: [
    ChartOfAccountsController,
    CoaMappingsController,
    JournalEntriesController,
    ExpensesController,
    PettyCashController,
    AccountsReceivableController,
    FinancialReportsController,
  ],
  exports: [
    ChartOfAccountsService,
    CoaMappingsService,
    CoaResolverService,
    JournalEntriesService,
    ExpensesService,
    PettyCashService,
    AccountsReceivableService,
    FinancialReportsService,
  ],
})
export class FinanceModule {}
