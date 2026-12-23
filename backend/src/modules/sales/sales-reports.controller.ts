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
import { RolesGuard } from '../../shared/guards/roles.guard';
import { Roles } from '../../shared/decorators/roles.decorator';
import { resolveBranchFilter } from '../../common/branch-access.util';
import { SalesReportsService } from './sales-reports.service';
import type { SalesReportFilterQuery } from './dto/sales-reports.dto';

@Controller('sales-reports')
@UseGuards(JwtAuthGuard, RolesGuard)
export class SalesReportsController {
  constructor(private readonly salesReportsService: SalesReportsService) {}

  @Get('recap')
  @Roles('CS', 'CR', 'HS', 'SPV', 'MGR', 'CMO', 'CFO', 'OWNER', 'SUPERADMIN')
  async getRecap(
    @Request() req: ExpressRequest & { user: any },
    @Query() query: SalesReportFilterQuery,
  ) {
    const branchFilter = resolveBranchFilter(req, query.branchId);
    return this.salesReportsService.getRecap(branchFilter, query);
  }

  @Get('recap/export')
  @Roles('CS', 'CR', 'HS', 'SPV', 'MGR', 'CMO', 'CFO', 'OWNER', 'SUPERADMIN')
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
  @Roles('CS', 'CR', 'HS', 'SPV', 'MGR', 'CMO', 'CFO', 'OWNER', 'SUPERADMIN')
  async getProductStats(
    @Request() req: ExpressRequest & { user: any },
    @Query() query: SalesReportFilterQuery,
  ) {
    const branchFilter = resolveBranchFilter(req, query.branchId);
    return this.salesReportsService.getProductStats(branchFilter, query);
  }

  @Get('product-stats/export')
  @Roles('CS', 'CR', 'HS', 'SPV', 'MGR', 'CMO', 'CFO', 'OWNER', 'SUPERADMIN')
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
