import {
  Controller,
  Get,
  Param,
  Query,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { Response } from 'express';
import { JwtAuthGuard } from '../../shared/guards/jwt-auth.guard';
import { PermissionsGuard } from '../../shared/guards/permissions.guard';
import { Permissions } from '../../shared/decorators';
import { AuditLogsService } from './audit-logs.service';
import {
  QueryAuditLogsDto,
  ExportAuditLogsDto,
} from './dto/query-audit-logs.dto';

/**
 * Audit log read/export endpoints.
 * Strictly append-only: no POST, PUT, PATCH, or DELETE routes.
 */
@Controller('audit-logs')
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Permissions('admin.audit_log.view')
export class AuditLogsController {
  constructor(private readonly auditLogsService: AuditLogsService) {}

  @Get()
  findAll(@Query() query: QueryAuditLogsDto) {
    return this.auditLogsService.findAll(query);
  }

  @Get('meta')
  getMeta() {
    return this.auditLogsService.getFilterMeta();
  }

  @Get('export')
  async exportLogs(
    @Query() query: ExportAuditLogsDto,
    @Res() res: Response,
  ) {
    const { buffer, contentType, filename } =
      await this.auditLogsService.exportLogs(query);
    res.setHeader('Content-Type', contentType);
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${filename}"`,
    );
    res.send(buffer);
  }

  @Get(':id')
  findOne(@Param('id') id: string) {
    return this.auditLogsService.findOne(id);
  }
}
