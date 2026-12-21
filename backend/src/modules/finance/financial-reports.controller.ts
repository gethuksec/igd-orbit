import {
  Controller,
  Get,
  Query,
  UseGuards,
} from '@nestjs/common';
import { JwtAuthGuard } from '../../shared/guards/jwt-auth.guard';
import { RolesGuard } from '../../shared/guards/roles.guard';
import { Roles } from '../../shared/decorators/roles.decorator';
import { FinancialReportsService } from './services/financial-reports.service';
import { FINANCE_ROLES } from './constants/coa-chart.constant';

@Controller('financial-reports')
@UseGuards(JwtAuthGuard, RolesGuard)
export class FinancialReportsController {
  constructor(
    private readonly financialReportsService: FinancialReportsService,
  ) {}

  /**
   * Get Trial Balance
   * GET /api/v1/financial-reports/trial-balance
   * Permissions: Finance roles
   */
  @Get('trial-balance')
  @Roles(...FINANCE_ROLES.VIEW)
  async getTrialBalance(
    @Query('startDate') startDate: string,
    @Query('endDate') endDate: string,
    @Query('branch_id') branchId?: string,
  ) {
    return this.financialReportsService.getTrialBalance(
      startDate,
      endDate,
      branchId,
    );
  }

  /**
   * Get Profit & Loss (Income Statement)
   * GET /api/v1/financial-reports/profit-loss
   * Permissions: Finance roles
   */
  @Get('profit-loss')
  @Roles(...FINANCE_ROLES.VIEW)
  async getProfitLoss(
    @Query('startDate') startDate: string,
    @Query('endDate') endDate: string,
    @Query('branch_id') branchId?: string,
  ) {
    return this.financialReportsService.getProfitLoss(
      startDate,
      endDate,
      branchId,
    );
  }

  /**
   * Get Balance Sheet
   * GET /api/v1/financial-reports/balance-sheet
   * Permissions: Finance roles
   */
  @Get('balance-sheet')
  @Roles(...FINANCE_ROLES.VIEW)
  async getBalanceSheet(
    @Query('asOfDate') asOfDate: string,
    @Query('branch_id') branchId?: string,
  ) {
    return this.financialReportsService.getBalanceSheet(asOfDate, branchId);
  }

  /**
   * Get Cash Flow Statement
   * GET /api/v1/financial-reports/cash-flow
   * Permissions: Finance roles
   */
  @Get('cash-flow')
  @Roles(...FINANCE_ROLES.VIEW)
  async getCashFlow(
    @Query('startDate') startDate: string,
    @Query('endDate') endDate: string,
    @Query('branch_id') branchId?: string,
  ) {
    return this.financialReportsService.getCashFlow(
      startDate,
      endDate,
      branchId,
    );
  }

  /**
   * Get General Ledger (Buku Besar)
   * GET /api/v1/financial-reports/general-ledger
   * Permissions: Finance roles
   */
  @Get('general-ledger')
  @Roles(...FINANCE_ROLES.VIEW)
  async getGeneralLedger(
    @Query('account_id') accountId: string,
    @Query('start_date') startDate: string,
    @Query('end_date') endDate: string,
    @Query('branch_id') branchId?: string,
  ) {
    return this.financialReportsService.getGeneralLedger(
      accountId,
      startDate,
      endDate,
      branchId,
    );
  }

  /**
   * Get AR Aging Report
   * GET /api/v1/financial-reports/ar-aging
   * Permissions: Finance roles
   */
  @Get('ar-aging')
  @Roles(...FINANCE_ROLES.VIEW)
  async getARAging(@Query('asOfDate') asOfDate?: string) {
    return this.financialReportsService.getARAging(asOfDate);
  }

  /**
   * Get Expense Summary
   * GET /api/v1/financial-reports/expense-summary
   * Permissions: Finance roles
   */
  @Get('expense-summary')
  @Roles(...FINANCE_ROLES.VIEW)
  async getExpenseSummary(
    @Query('startDate') startDate: string,
    @Query('endDate') endDate: string,
  ) {
    return this.financialReportsService.getExpenseSummary(startDate, endDate);
  }
}
