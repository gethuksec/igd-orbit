import {
  Controller,
  Get,
  Post,
  Delete,
  Query,
  Body,
  Param,
  UseGuards,
  Req,
} from '@nestjs/common';
import { Request } from 'express';
import { DashboardService } from './dashboard.service';
import { JwtAuthGuard, PermissionsGuard } from '../../shared/guards';
import { Permissions } from '../../shared/decorators';
import { resolveBranchFilter } from '../../common/branch-access.util';

@Controller('dashboard')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class DashboardController {
  constructor(private readonly dashboardService: DashboardService) {}

  /**
   * Get Dashboard KPIs
   * GET /api/v1/dashboard/kpis
   */
  @Get('kpis')
  @Permissions('dashboard.view', 'dashboard.*.view')
  async getKPIs(
    @Req() req: Request & { user?: any },
    @Query('startDate') startDate?: string,
    @Query('endDate') endDate?: string,
    @Query('branchId') branchId?: string,
  ) {
    const branchFilter = resolveBranchFilter(req, branchId);
    return this.dashboardService.getKPIs(startDate, endDate, branchFilter);
  }

  /**
   * Get Revenue Trend
   * GET /api/v1/dashboard/revenue-trend
   */
  @Get('revenue-trend')
  @Permissions('dashboard.view', 'dashboard.*.view')
  async getRevenueTrend(
    @Req() req: Request & { user?: any },
    @Query('days') days?: string,
    @Query('branchId') branchId?: string,
  ) {
    const daysNum = days ? parseInt(days, 10) : 30;
    const branchFilter = resolveBranchFilter(req, branchId);
    return this.dashboardService.getRevenueTrend(daysNum, branchFilter);
  }

  /**
   * Get Sales by Category
   * GET /api/v1/dashboard/sales-by-category
   */
  @Get('sales-by-category')
  @Permissions('dashboard.view', 'dashboard.*.view')
  async getSalesByCategory(
    @Req() req: Request & { user?: any },
    @Query('startDate') startDate?: string,
    @Query('endDate') endDate?: string,
    @Query('limit') limit?: string,
    @Query('branchId') branchId?: string,
  ) {
    const limitNum = limit ? parseInt(limit, 10) : 5;
    const branchFilter = resolveBranchFilter(req, branchId);
    return this.dashboardService.getSalesByCategory(
      startDate,
      endDate,
      limitNum,
      branchFilter,
    );
  }

  /**
   * Get Top Products
   * GET /api/v1/dashboard/top-products
   */
  @Get('top-products')
  @Permissions('dashboard.view', 'dashboard.*.view')
  async getTopProducts(
    @Req() req: Request & { user?: any },
    @Query('days') days?: string,
    @Query('limit') limit?: string,
    @Query('branchId') branchId?: string,
  ) {
    const daysNum = days ? parseInt(days, 10) : 30;
    const limitNum = limit ? parseInt(limit, 10) : 10;
    const branchFilter = resolveBranchFilter(req, branchId);
    return this.dashboardService.getTopProducts(
      daysNum,
      limitNum,
      branchFilter,
    );
  }

  /**
   * Get Branch Performance
   * GET /api/v1/dashboard/branch-performance
   */
  @Get('branch-performance')
  @Permissions('dashboard.view', 'dashboard.*.view')
  async getBranchPerformance(
    @Req() req: Request & { user?: any },
    @Query('startDate') startDate?: string,
    @Query('endDate') endDate?: string,
    @Query('branchId') branchId?: string,
  ) {
    const branchFilter = resolveBranchFilter(req, branchId);
    return this.dashboardService.getBranchPerformance(
      startDate,
      endDate,
      branchFilter,
    );
  }

  /**
   * Get Recent Transactions
   * GET /api/v1/dashboard/recent-transactions
   */
  @Get('recent-transactions')
  @Permissions('dashboard.view', 'dashboard.*.view')
  async getRecentTransactions(
    @Req() req: Request & { user?: any },
    @Query('limit') limit?: string,
    @Query('branchId') branchId?: string,
  ) {
    const limitNum = limit ? parseInt(limit, 10) : 10;
    const branchFilter = resolveBranchFilter(req, branchId);
    return this.dashboardService.getRecentTransactions(limitNum, branchFilter);
  }

  /**
   * Get Pending Approvals
   * GET /api/v1/dashboard/pending-approvals
   */
  @Get('pending-approvals')
  @Permissions('dashboard.view', 'dashboard.*.view')
  async getPendingApprovals(
    @Req() req: Request & { user?: any },
    @Query('branchId') branchId?: string,
  ) {
    const branchFilter = resolveBranchFilter(req, branchId);
    return this.dashboardService.getPendingApprovals(branchFilter);
  }

  // ============================================
  // SALES DASHBOARD ENDPOINTS
  // ============================================

  /**
   * Get Sales KPIs
   * GET /api/v1/dashboard/sales/kpis
   */
  @Get('sales/kpis')
  @Permissions('dashboard.sales.view', 'dashboard.view', 'dashboard.*.view')
  async getSalesKPIs(
    @Req() req: Request & { user?: any },
    @Query('startDate') startDate?: string,
    @Query('endDate') endDate?: string,
    @Query('branchId') branchId?: string,
  ) {
    const branchFilter = resolveBranchFilter(req, branchId);
    return this.dashboardService.getSalesKPIs(
      startDate,
      endDate,
      branchFilter,
    );
  }

  /**
   * Get Hourly Sales
   * GET /api/v1/dashboard/sales/hourly
   */
  @Get('sales/hourly')
  @Permissions('dashboard.sales.view', 'dashboard.view', 'dashboard.*.view')
  async getHourlySales(
    @Req() req: Request & { user?: any },
    @Query('date') date?: string,
    @Query('branchId') branchId?: string,
  ) {
    const branchFilter = resolveBranchFilter(req, branchId);
    return this.dashboardService.getHourlySales(date, branchFilter);
  }

  /**
   * Get Daily Sales Comparison
   * GET /api/v1/dashboard/sales/daily
   */
  @Get('sales/daily')
  @Permissions('dashboard.sales.view', 'dashboard.view', 'dashboard.*.view')
  async getDailySales(
    @Req() req: Request & { user?: any },
    @Query('days') days?: string,
    @Query('branchId') branchId?: string,
  ) {
    const daysNum = days ? parseInt(days, 10) : 30;
    const branchFilter = resolveBranchFilter(req, branchId);
    return this.dashboardService.getDailySales(daysNum, branchFilter);
  }

  /**
   * Get Sales by Payment Method
   * GET /api/v1/dashboard/sales/payment-method
   */
  @Get('sales/payment-method')
  @Permissions('dashboard.sales.view', 'dashboard.view', 'dashboard.*.view')
  async getSalesByPaymentMethod(
    @Req() req: Request & { user?: any },
    @Query('startDate') startDate?: string,
    @Query('endDate') endDate?: string,
    @Query('branchId') branchId?: string,
  ) {
    const branchFilter = resolveBranchFilter(req, branchId);
    return this.dashboardService.getSalesByPaymentMethod(
      startDate,
      endDate,
      branchFilter,
    );
  }

  /**
   * Get Sales by Customer Type
   * GET /api/v1/dashboard/sales/customer-type
   */
  @Get('sales/customer-type')
  @Permissions('dashboard.sales.view', 'dashboard.view', 'dashboard.*.view')
  async getSalesByCustomerType(
    @Req() req: Request & { user?: any },
    @Query('startDate') startDate?: string,
    @Query('endDate') endDate?: string,
    @Query('branchId') branchId?: string,
  ) {
    const branchFilter = resolveBranchFilter(req, branchId);
    return this.dashboardService.getSalesByCustomerType(
      startDate,
      endDate,
      branchFilter,
    );
  }

  /**
   * Get Top Customers
   * GET /api/v1/dashboard/sales/top-customers
   */
  @Get('sales/top-customers')
  @Permissions('dashboard.sales.view', 'dashboard.view', 'dashboard.*.view')
  async getTopCustomers(
    @Req() req: Request & { user?: any },
    @Query('limit') limit?: string,
    @Query('branchId') branchId?: string,
  ) {
    const limitNum = limit ? parseInt(limit, 10) : 10;
    const branchFilter = resolveBranchFilter(req, branchId);
    return this.dashboardService.getTopCustomers(limitNum, branchFilter);
  }

  /**
   * Get Sales by Cashier
   * GET /api/v1/dashboard/sales/cashier
   */
  @Get('sales/cashier')
  @Permissions('dashboard.sales.view', 'dashboard.view', 'dashboard.*.view')
  async getSalesByCashier(
    @Req() req: Request & { user?: any },
    @Query('startDate') startDate?: string,
    @Query('endDate') endDate?: string,
    @Query('branchId') branchId?: string,
  ) {
    const branchFilter = resolveBranchFilter(req, branchId);
    return this.dashboardService.getSalesByCashier(
      startDate,
      endDate,
      branchFilter,
    );
  }

  // ============================================
  // INVENTORY DASHBOARD ENDPOINTS
  // ============================================

  /**
   * Get Inventory KPIs
   * GET /api/v1/dashboard/inventory/kpis
   */
  @Get('inventory/kpis')
  @Permissions('dashboard.inventory.view', 'dashboard.view', 'dashboard.*.view')
  async getInventoryKPIs(
    @Req() req: Request & { user?: any },
    @Query('branchId') branchId?: string,
  ) {
    const branchFilter = resolveBranchFilter(req, branchId);
    return this.dashboardService.getInventoryKPIs(branchFilter);
  }

  /**
   * Get Stock Status by Branch
   * GET /api/v1/dashboard/inventory/stock-by-branch
   */
  @Get('inventory/stock-by-branch')
  @Permissions('dashboard.inventory.view', 'dashboard.view', 'dashboard.*.view')
  async getStockStatusByBranch(
    @Req() req: Request & { user?: any },
    @Query('branchId') branchId?: string,
  ) {
    const branchFilter = resolveBranchFilter(req, branchId);
    return this.dashboardService.getStockStatusByBranch(branchFilter);
  }

  /**
   * Get Stock Movement
   * GET /api/v1/dashboard/inventory/movement
   */
  @Get('inventory/movement')
  @Permissions('dashboard.inventory.view', 'dashboard.view', 'dashboard.*.view')
  async getStockMovement(
    @Req() req: Request & { user?: any },
    @Query('days') days?: string,
    @Query('branchId') branchId?: string,
  ) {
    const daysNum = days ? parseInt(days, 10) : 30;
    const branchFilter = resolveBranchFilter(req, branchId);
    return this.dashboardService.getStockMovement(daysNum, branchFilter);
  }

  /**
   * Get Top Moving Products
   * GET /api/v1/dashboard/inventory/top-moving
   */
  @Get('inventory/top-moving')
  @Permissions('dashboard.inventory.view', 'dashboard.view', 'dashboard.*.view')
  async getTopMovingProducts(
    @Req() req: Request & { user?: any },
    @Query('days') days?: string,
    @Query('limit') limit?: string,
    @Query('branchId') branchId?: string,
  ) {
    const daysNum = days ? parseInt(days, 10) : 30;
    const limitNum = limit ? parseInt(limit, 10) : 10;
    const branchFilter = resolveBranchFilter(req, branchId);
    return this.dashboardService.getTopMovingProducts(
      daysNum,
      limitNum,
      branchFilter,
    );
  }

  /**
   * Get Low Stock Alerts
   * GET /api/v1/dashboard/inventory/low-stock
   */
  @Get('inventory/low-stock')
  @Permissions('dashboard.inventory.view', 'dashboard.view', 'dashboard.*.view')
  async getLowStockAlerts(
    @Req() req: Request & { user?: any },
    @Query('branchId') branchId?: string,
  ) {
    const branchFilter = resolveBranchFilter(req, branchId);
    return this.dashboardService.getLowStockAlerts(branchFilter);
  }

  /**
   * Get Pending Transfers
   * GET /api/v1/dashboard/inventory/pending-transfers
   */
  @Get('inventory/pending-transfers')
  @Permissions('dashboard.inventory.view', 'dashboard.view', 'dashboard.*.view')
  async getPendingTransfers(
    @Req() req: Request & { user?: any },
    @Query('branchId') branchId?: string,
  ) {
    const branchFilter = resolveBranchFilter(req, branchId);
    return this.dashboardService.getPendingTransfers(branchFilter);
  }

  /**
   * Get Slow Moving Items
   * GET /api/v1/dashboard/inventory/slow-moving
   */
  @Get('inventory/slow-moving')
  @Permissions('dashboard.inventory.view', 'dashboard.view', 'dashboard.*.view')
  async getSlowMovingItems(
    @Req() req: Request & { user?: any },
    @Query('days') days?: string,
    @Query('branchId') branchId?: string,
  ) {
    const daysNum = days ? parseInt(days, 10) : 90;
    const branchFilter = resolveBranchFilter(req, branchId);
    return this.dashboardService.getSlowMovingItems(daysNum, branchFilter);
  }

  // ============================================
  // SERVICE DASHBOARD ENDPOINTS
  // ============================================

  /**
   * Get Service KPIs
   * GET /api/v1/dashboard/service/kpis
   */
  @Get('service/kpis')
  @Permissions('dashboard.service.view', 'dashboard.view', 'dashboard.*.view')
  async getServiceKPIs(
    @Req() req: Request & { user?: any },
    @Query('branchId') branchId?: string,
  ) {
    const branchFilter = resolveBranchFilter(req, branchId);
    return this.dashboardService.getServiceKPIs(branchFilter);
  }

  /**
   * Get Service Pipeline
   * GET /api/v1/dashboard/service/pipeline
   */
  @Get('service/pipeline')
  @Permissions('dashboard.service.view', 'dashboard.view', 'dashboard.*.view')
  async getServicePipeline(
    @Req() req: Request & { user?: any },
    @Query('branchId') branchId?: string,
  ) {
    const branchFilter = resolveBranchFilter(req, branchId);
    return this.dashboardService.getServicePipeline(branchFilter);
  }

  /**
   * Get Service Types Distribution
   * GET /api/v1/dashboard/service/types
   */
  @Get('service/types')
  @Permissions('dashboard.service.view', 'dashboard.view', 'dashboard.*.view')
  async getServiceTypesDistribution(
    @Req() req: Request & { user?: any },
    @Query('startDate') startDate?: string,
    @Query('endDate') endDate?: string,
    @Query('branchId') branchId?: string,
  ) {
    const branchFilter = resolveBranchFilter(req, branchId);
    return this.dashboardService.getServiceTypesDistribution(
      startDate,
      endDate,
      branchFilter,
    );
  }

  /**
   * Get Workload by Technician
   * GET /api/v1/dashboard/service/workload
   */
  @Get('service/workload')
  @Permissions('dashboard.service.view', 'dashboard.view', 'dashboard.*.view')
  async getWorkloadByTechnician(
    @Req() req: Request & { user?: any },
    @Query('branchId') branchId?: string,
  ) {
    const branchFilter = resolveBranchFilter(req, branchId);
    return this.dashboardService.getWorkloadByTechnician(branchFilter);
  }

  /**
   * Get Performance Metrics
   * GET /api/v1/dashboard/service/performance
   */
  @Get('service/performance')
  @Permissions('dashboard.service.view', 'dashboard.view', 'dashboard.*.view')
  async getPerformanceMetrics(
    @Req() req: Request & { user?: any },
    @Query('days') days?: string,
    @Query('branchId') branchId?: string,
  ) {
    const daysNum = days ? parseInt(days, 10) : 30;
    const branchFilter = resolveBranchFilter(req, branchId);
    return this.dashboardService.getPerformanceMetrics(daysNum, branchFilter);
  }

  /**
   * Get Overdue Services
   * GET /api/v1/dashboard/service/overdue
   */
  @Get('service/overdue')
  @Permissions('dashboard.service.view', 'dashboard.view', 'dashboard.*.view')
  async getOverdueServices(
    @Req() req: Request & { user?: any },
    @Query('branchId') branchId?: string,
  ) {
    const branchFilter = resolveBranchFilter(req, branchId);
    return this.dashboardService.getOverdueServices(branchFilter);
  }

  /**
   * Get Most Used Parts
   * GET /api/v1/dashboard/service/most-used-parts
   */
  @Get('service/most-used-parts')
  @Permissions('dashboard.service.view', 'dashboard.view', 'dashboard.*.view')
  async getMostUsedParts(
    @Req() req: Request & { user?: any },
    @Query('days') days?: string,
    @Query('limit') limit?: string,
    @Query('branchId') branchId?: string,
  ) {
    const daysNum = days ? parseInt(days, 10) : 30;
    const limitNum = limit ? parseInt(limit, 10) : 10;
    const branchFilter = resolveBranchFilter(req, branchId);
    return this.dashboardService.getMostUsedParts(
      daysNum,
      limitNum,
      branchFilter,
    );
  }

  /**
   * Get SLA Compliance
   * GET /api/v1/dashboard/service/sla-compliance
   */
  @Get('service/sla-compliance')
  @Permissions('dashboard.service.view', 'dashboard.view', 'dashboard.*.view')
  async getSLACompliance(
    @Req() req: Request & { user?: any },
    @Query('branchId') branchId?: string,
  ) {
    const branchFilter = resolveBranchFilter(req, branchId);
    return this.dashboardService.getSLACompliance(branchFilter);
  }

  /**
   * Create Custom Graph
   * POST /api/v1/dashboard/custom-graph
   */
  @Post('custom-graph')
  @Permissions('dashboard.view', 'dashboard.*.view')
  async createCustomGraph(@Body() body: any) {
    return this.dashboardService.createCustomGraph(body);
  }

  /**
   * Get Custom Graph Data
   * GET /api/v1/dashboard/custom-graph/data
   */
  @Get('custom-graph/data')
  @Permissions('dashboard.view', 'dashboard.*.view')
  async getCustomGraphData(
    @Req() req: Request & { user?: any },
    @Query('tableName') tableName: string,
    @Query('dataFields') dataFields: string,
    @Query('groupBy') groupBy?: string,
    @Query('branchId') branchId?: string,
  ) {
    const branchFilter = resolveBranchFilter(req, branchId);
    return this.dashboardService.getCustomGraphData(
      tableName,
      dataFields,
      groupBy,
      branchFilter,
    );
  }

  /**
   * Delete Custom Graph
   * DELETE /api/v1/dashboard/custom-graph/:id
   */
  @Delete('custom-graph/:id')
  @Permissions('dashboard.view', 'dashboard.*.view')
  async deleteCustomGraph(@Param('id') id: string) {
    return this.dashboardService.deleteCustomGraph(id);
  }
}
