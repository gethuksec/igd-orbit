import {
  Controller,
  Get,
  Query,
  Request,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { Response, Request as ExpressRequest } from 'express';
import { JwtAuthGuard } from '../../shared/guards/jwt-auth.guard';
import { PermissionsGuard } from '../../shared/guards/permissions.guard';
import { Permissions } from '../../shared/decorators/permissions.decorator';
import { resolveBranchFilter } from '../../common/branch-access.util';
import { SalesReportsService } from './sales-reports.service';
import type { SalesReportFilterQuery } from './dto/sales-reports.dto';

@Controller('sales-reports')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class SalesReportsController {
  constructor(private readonly salesReportsService: SalesReportsService) {}

  @Get('recap')
  @Permissions('report.sales.view', 'sales.history.view', 'sales.*.view')
  async getRecap(
    @Request() req: ExpressRequest & { user: any },
    @Query() query: SalesReportFilterQuery,
  ) {
    const branchFilter = resolveBranchFilter(req, query.branchId);
    return this.salesReportsService.getRecap(branchFilter, query);
  }

  @Get('recap/export')
  @Permissions('report.sales.view', 'sales.history.view', 'sales.*.view')
  async exportRecap(
    @Request() req: ExpressRequest & { user: any },
    @Res() res: Response,
    @Query() query: SalesReportFilterQuery,
  ): Promise<void> {
    const branchFilter = resolveBranchFilter(req, query.branchId);
    const { buffer, filename } =
      await this.salesReportsService.exportRecap(branchFilter, query);
    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    );
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${filename}"`,
    );
    res.send(buffer);
  }

  @Get('product-stats')
  @Permissions('report.sales.view', 'sales.history.view', 'sales.*.view')
  async getProductStats(
    @Request() req: ExpressRequest & { user: any },
    @Query() query: SalesReportFilterQuery,
  ) {
    const branchFilter = resolveBranchFilter(req, query.branchId);
    return this.salesReportsService.getProductStats(branchFilter, query);
  }

  @Get('product-stats/export')
  @Permissions('report.sales.view', 'sales.history.view', 'sales.*.view')
  async exportProductStats(
    @Request() req: ExpressRequest & { user: any },
    @Res() res: Response,
    @Query() query: SalesReportFilterQuery,
  ): Promise<void> {
    const branchFilter = resolveBranchFilter(req, query.branchId);
    const { buffer, filename } =
      await this.salesReportsService.exportProductStats(branchFilter, query);
    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    );
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${filename}"`,
    );
    res.send(buffer);
  }
}
