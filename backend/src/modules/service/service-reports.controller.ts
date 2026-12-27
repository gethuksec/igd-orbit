import {
  Controller,
  Get,
  Param,
  Query,
  Request,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { Response, Request as ExpressRequest } from 'express';
import { JwtAuthGuard, PermissionsGuard } from '../../shared/guards';
import { Permissions } from '../../shared/decorators';
import {
  assertBranchAllowed,
  isGlobalBranchUser,
  resolveBranchFilter,
} from '../../common/branch-access.util';
import { ServiceReportsService } from './service-reports.service';

const SERVICE_REPORT_PERMS = [
  'report.service.view',
  'service.order.view',
  'action.service.smart_repair.queue_all',
];

@Controller('service-reports')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class ServiceReportsController {
  constructor(private readonly serviceReportsService: ServiceReportsService) {}

  @Get('technicians')
  @Permissions(...SERVICE_REPORT_PERMS)
  async getTechnicians(
    @Request() req: ExpressRequest & { user: any },
    @Query('branchId') branchId?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    const branchFilter = resolveBranchFilter(req, branchId);
    return this.serviceReportsService.getTechniciansMonitoring(
      branchFilter,
      from,
      to,
    );
  }

  @Get('technicians/export')
  @Permissions(...SERVICE_REPORT_PERMS)
  async exportTechnicians(
    @Request() req: ExpressRequest & { user: any },
    @Res() res: Response,
    @Query('branchId') branchId?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ): Promise<void> {
    const branchFilter = resolveBranchFilter(req, branchId);
    const { buffer, filename } =
      await this.serviceReportsService.exportTechniciansMonitoring(
        branchFilter,
        from,
        to,
      );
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

  @Get('notes')
  @Permissions(...SERVICE_REPORT_PERMS)
  async getNotes(
    @Request() req: ExpressRequest & { user: any },
    @Query('branchId') branchId?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('technicianId') technicianId?: string,
    @Query('statusBucket') statusBucket?: string,
    @Query('search') search?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    const branchFilter = resolveBranchFilter(req, branchId);
    return this.serviceReportsService.getNotesLedger(branchFilter, {
      branchId,
      from,
      to,
      technicianId,
      statusBucket,
      search,
      page,
      limit,
    });
  }

  @Get('notes/:id')
  @Permissions(...SERVICE_REPORT_PERMS)
  async getNoteDetail(
    @Param('id') id: string,
    @Request() req: ExpressRequest & { user: any },
  ) {
    const scope = await this.serviceReportsService.getNoteAccessScope(id);
    if (!isGlobalBranchUser(req.user)) {
      assertBranchAllowed(req, scope.branchId ?? '');
    }
    return this.serviceReportsService.getNoteDetail(id);
  }
}
