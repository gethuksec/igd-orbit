import {
  Controller,
  ForbiddenException,
  Get,
  Param,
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
import { ServiceReportsService } from './service-reports.service';

// GLOBAL_ROLES is module-local in branch-access.util today; keep the same catalog locally.
const GLOBAL_ROLES: string[] = ['SUPERADMIN', 'OWNER', 'CFO'];

@Controller('service-reports')
@UseGuards(JwtAuthGuard, RolesGuard)
export class ServiceReportsController {
  constructor(private readonly serviceReportsService: ServiceReportsService) {}

  private isGlobalUser(user: any): boolean {
    const roles: string[] = [
      ...(Array.isArray(user?.roles) ? user.roles : []),
      ...(user?.role?.code ? [user.role.code] : []),
    ];
    return roles.some((role) => GLOBAL_ROLES.includes(role));
  }

  @Get('technicians')
  @Roles('CS', 'TC', 'HS', 'SPV', 'MGR', 'CMO', 'CFO', 'CHR', 'OWNER', 'SUPERADMIN')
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
  @Roles('CS', 'TC', 'HS', 'SPV', 'MGR', 'CMO', 'CFO', 'CHR', 'OWNER', 'SUPERADMIN')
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
  @Roles('CS', 'TC', 'HS', 'SPV', 'MGR', 'CMO', 'CFO', 'CHR', 'OWNER', 'SUPERADMIN')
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
  @Roles('CS', 'TC', 'HS', 'SPV', 'MGR', 'CMO', 'CFO', 'CHR', 'OWNER', 'SUPERADMIN')
  async getNoteDetail(
    @Param('id') id: string,
    @Request() req: ExpressRequest & { user: any },
  ) {
    const scope = await this.serviceReportsService.getNoteAccessScope(id);
    const user = req.user as any;
    if (!this.isGlobalUser(user)) {
      if (
        !scope.branchId ||
        !Array.isArray(user?.branchIds) ||
        !user.branchIds.includes(scope.branchId)
      ) {
        throw new ForbiddenException('Anda tidak memiliki akses ke cabang order ini');
      }
    }
    return this.serviceReportsService.getNoteDetail(id);
  }
}
