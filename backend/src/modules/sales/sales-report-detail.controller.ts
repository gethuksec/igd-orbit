import {
  Controller,
  Get,
  Param,
  Request,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { Request as ExpressRequest, Response } from 'express';
import { JwtAuthGuard } from '../../shared/guards/jwt-auth.guard';
import { PermissionsGuard } from '../../shared/guards/permissions.guard';
import { Permissions } from '../../shared/decorators/permissions.decorator';
import { SalesReportDetailService } from './sales-report-detail.service';

@Controller('sales-reports')
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Permissions('report.sales.view', 'sales.history.view', 'sales.*.view')
export class SalesReportDetailController {
  constructor(
    private readonly salesReportDetailService: SalesReportDetailService,
  ) {}

  @Get('invoices/:id')
  async getInvoiceDetail(
    @Param('id') id: string,
    @Request() req: ExpressRequest & { user: any },
  ) {
    return this.salesReportDetailService.getInvoiceDetail(id, req.user);
  }

  @Get('invoices/:id/export')
  async exportInvoiceExcel(
    @Param('id') id: string,
    @Request() req: ExpressRequest & { user: any },
    @Res() res: Response,
  ): Promise<void> {
    const { buffer, filename } =
      await this.salesReportDetailService.exportInvoiceExcel(id, req.user);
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

  @Get('invoices/:id/pdf')
  async exportInvoicePdf(
    @Param('id') id: string,
    @Request() req: ExpressRequest & { user: any },
    @Res() res: Response,
  ): Promise<void> {
    const { buffer, filename } =
      await this.salesReportDetailService.exportInvoicePdf(id, req.user);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${filename}"`,
    );
    res.send(buffer);
  }

  @Get('invoices/:id/profit')
  async getInvoiceProfit(
    @Param('id') id: string,
    @Request() req: ExpressRequest & { user: any },
  ) {
    return this.salesReportDetailService.getInvoiceProfit(id, req.user);
  }

  @Get('invoices/:id/transactions')
  async getInvoiceTransactions(
    @Param('id') id: string,
    @Request() req: ExpressRequest & { user: any },
  ) {
    return this.salesReportDetailService.getInvoiceTransactions(id, req.user);
  }

  @Get('journals/:id')
  async getJournalDetail(
    @Param('id') id: string,
    @Request() req: ExpressRequest & { user: any },
  ) {
    return this.salesReportDetailService.getJournalDetail(id, req.user);
  }
}
