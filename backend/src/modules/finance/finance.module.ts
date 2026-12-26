import { Module } from '@nestjs/common';
import { ChartOfAccountsService } from './services/chart-of-accounts.service';
import { CoaBalancesService } from './services/coa-balances.service';
import { CoaMappingsService } from './services/coa-mappings.service';
import { CoaResolverService } from './services/coa-resolver.service';
import { JournalEntriesService } from './services/journal-entries.service';
import { ExpensesService } from './services/expenses.service';
import { PettyCashService } from './services/petty-cash.service';
import { AccountsReceivableService } from './services/accounts-receivable.service';
import { FinancialReportsService } from './services/financial-reports.service';
import { CashTransfersService } from './services/cash-transfers.service';
import { ChartOfAccountsController } from './chart-of-accounts.controller';
import { CoaBalancesController } from './coa-balances.controller';
import { CoaMappingsController } from './coa-mappings.controller';
import { JournalEntriesController } from './journal-entries.controller';
import { ExpensesController } from './expenses.controller';
import { PettyCashController } from './petty-cash.controller';
import { AccountsReceivableController } from './accounts-receivable.controller';
import { FinancialReportsController } from './financial-reports.controller';
import { CashTransfersController } from './cash-transfers.controller';
import { StorageService } from '../../shared/services/storage.service';
import { FileTokenService } from '../../shared/services/file-token.service';
import { PermissionsGuard } from '../../shared/guards/permissions.guard';
import { CustomersModule } from '../customers/customers.module';

@Module({
  imports: [CustomersModule],
  providers: [
    ChartOfAccountsService,
    CoaBalancesService,
    CoaMappingsService,
    CoaResolverService,
    JournalEntriesService,
    ExpensesService,
    PettyCashService,
    AccountsReceivableService,
    FinancialReportsService,
    CashTransfersService,
    StorageService,
    FileTokenService,
    PermissionsGuard,
  ],
  controllers: [
    ChartOfAccountsController,
    CoaBalancesController,
    CoaMappingsController,
    JournalEntriesController,
    ExpensesController,
    PettyCashController,
    AccountsReceivableController,
    FinancialReportsController,
    CashTransfersController,
  ],
  exports: [
    ChartOfAccountsService,
    CoaBalancesService,
    CoaMappingsService,
    CoaResolverService,
    JournalEntriesService,
    ExpensesService,
    PettyCashService,
    AccountsReceivableService,
    FinancialReportsService,
    CashTransfersService,
  ],
})
export class FinanceModule {}
