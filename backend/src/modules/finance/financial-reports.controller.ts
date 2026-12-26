import {
  Controller,
  Get,
  Query,
  Request,
  UseGuards,
} from '@nestjs/common';
import { JwtAuthGuard } from '../../shared/guards/jwt-auth.guard';
import { PermissionsGuard } from '../../shared/guards/permissions.guard';
import { Permissions } from '../../shared/decorators/permissions.decorator';
import { resolveBranchFilter } from '../../common/branch-access.util';
import { FinancialReportsService } from './services/financial-reports.service';

@Controller('financial-reports')
@UseGuards(JwtAuthGuard, PermissionsGuard)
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
  @Permissions('finance.report.view', 'finance.*.view', 'report.purchase.view')
  async getTrialBalance(
    @Request() req: any,
    @Query('startDate') startDate: string,
    @Query('endDate') endDate: string,
    @Query('branch_id') branchId?: string,
  ) {
    const branchFilter = resolveBranchFilter(req, branchId);
    return this.financialReportsService.getTrialBalance(
      startDate,
      endDate,
      branchFilter,
    );
  }

  /**
   * Get Profit & Loss (Income Statement)
   * GET /api/v1/financial-reports/profit-loss
   * Permissions: Finance roles
   */
  @Get('profit-loss')
  @Permissions('finance.report.view', 'finance.*.view', 'report.purchase.view')
  async getProfitLoss(
    @Request() req: any,
    @Query('startDate') startDate: string,
    @Query('endDate') endDate: string,
    @Query('branch_id') branchId?: string,
  ) {
    const branchFilter = resolveBranchFilter(req, branchId);
    return this.financialReportsService.getProfitLoss(
      startDate,
      endDate,
      branchFilter,
    );
  }

  /**
   * Get Balance Sheet
   * GET /api/v1/financial-reports/balance-sheet
   * Permissions: Finance roles
   */
  @Get('balance-sheet')
  @Permissions('finance.report.view', 'finance.*.view', 'report.purchase.view')
  async getBalanceSheet(
    @Request() req: any,
    @Query('asOfDate') asOfDate: string,
    @Query('branch_id') branchId?: string,
  ) {
    const branchFilter = resolveBranchFilter(req, branchId);
    return this.financialReportsService.getBalanceSheet(
      asOfDate,
      branchFilter,
    );
  }

  /**
   * Get Cash Flow Statement
   * GET /api/v1/financial-reports/cash-flow
   * Permissions: Finance roles
   */
  @Get('cash-flow')
  @Permissions('finance.report.view', 'finance.*.view', 'report.purchase.view')
  async getCashFlow(
    @Request() req: any,
    @Query('startDate') startDate: string,
    @Query('endDate') endDate: string,
    @Query('branch_id') branchId?: string,
  ) {
    const branchFilter = resolveBranchFilter(req, branchId);
    return this.financialReportsService.getCashFlow(
      startDate,
      endDate,
      branchFilter,
    );
  }

  /**
   * Get General Ledger (Buku Besar)
   * GET /api/v1/financial-reports/general-ledger
   * Permissions: Finance roles
   */
  @Get('general-ledger')
  @Permissions('finance.report.view', 'finance.*.view', 'report.purchase.view')
  async getGeneralLedger(
    @Request() req: any,
    @Query('account_id') accountId: string,
    @Query('start_date') startDate: string,
    @Query('end_date') endDate: string,
    @Query('branch_id') branchId?: string,
  ) {
    const branchFilter = resolveBranchFilter(req, branchId);
    return this.financialReportsService.getGeneralLedger(
      accountId,
      startDate,
      endDate,
      branchFilter,
    );
  }

  /**
   * Get AR Aging Report
   * GET /api/v1/financial-reports/ar-aging
   * Permissions: Finance roles
   */
  @Get('ar-aging')
  @Permissions('finance.report.view', 'finance.*.view', 'report.purchase.view')
  async getARAging(
    @Request() req: any,
    @Query('asOfDate') asOfDate?: string,
    @Query('branch_id') branchId?: string,
  ) {
    const branchFilter = resolveBranchFilter(req, branchId);
    return this.financialReportsService.getARAging(asOfDate, branchFilter);
  }

  /**
   * Get Expense Summary
   * GET /api/v1/financial-reports/expense-summary
   * Permissions: Finance roles
   */
  @Get('expense-summary')
  @Permissions('finance.report.view', 'finance.*.view', 'report.purchase.view')
  async getExpenseSummary(
    @Request() req: any,
    @Query('startDate') startDate: string,
    @Query('endDate') endDate: string,
    @Query('branch_id') branchId?: string,
  ) {
    const branchFilter = resolveBranchFilter(req, branchId);
    return this.financialReportsService.getExpenseSummary(
      startDate,
      endDate,
      branchFilter,
    );
  }
}
