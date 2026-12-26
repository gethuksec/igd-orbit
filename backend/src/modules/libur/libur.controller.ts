import {
  Controller,
  Get,
  Post,
  Put,
  Body,
  Param,
  Query,
  Request,
  UseGuards,
  HttpCode,
  HttpStatus,
} from '@nestjs/common';
import { LiburService } from './libur.service';
import { JwtAuthGuard } from '../../shared/guards/jwt-auth.guard';
import { PermissionsGuard } from '../../shared/guards/permissions.guard';
import { Permissions } from '../../shared/decorators';
import {
  CreateLiburRequestDto,
  ListLiburQuotasDto,
  ListLiburRequestsDto,
  RejectLiburRequestDto,
  UpdateEmployeeQuotaDto,
  UpdateGlobalQuotaDto,
  BulkDecideLiburDto,
} from './dto';

const LIBUR_READ_PERMISSIONS = [
  'hr.libur.view',
  'hr.libur.approve',
  'hr.*.view',
] as const;
const LIBUR_WRITE_PERMISSIONS = ['hr.libur.approve', 'hr.libur.view'] as const;

interface AuthedRequest extends Request {
  user: { id: string; roles: string[] };
}

/**
 * Libur Controller — monthly off-day quotas + requests
 */
@Controller('libur')
@UseGuards(JwtAuthGuard)
export class LiburController {
  constructor(private readonly svc: LiburService) {}

  @Get('quotas')
  @UseGuards(PermissionsGuard)
  @Permissions(...LIBUR_READ_PERMISSIONS)
  async getQuotas(@Query() query: ListLiburQuotasDto) {
    return this.svc.getQuotas(query);
  }

  @Put('quotas/global')
  @UseGuards(PermissionsGuard)
  @Permissions(...LIBUR_WRITE_PERMISSIONS)
  async updateGlobalQuota(@Body() dto: UpdateGlobalQuotaDto, @Request() req: AuthedRequest) {
    return this.svc.updateGlobalQuota(dto, req.user?.id);
  }

  @Put('quotas/:employeeId')
  @UseGuards(PermissionsGuard)
  @Permissions(...LIBUR_WRITE_PERMISSIONS)
  async updateEmployeeQuota(
    @Param('employeeId') employeeId: string,
    @Body() dto: UpdateEmployeeQuotaDto,
    @Request() req: AuthedRequest,
  ) {
    return this.svc.updateEmployeeQuota(employeeId, dto, req.user?.id);
  }

  @Get('requests')
  @UseGuards(PermissionsGuard)
  @Permissions(...LIBUR_READ_PERMISSIONS)
  async listRequests(@Query() query: ListLiburRequestsDto) {
    return this.svc.listRequests(query);
  }

  // Employee PWA self-request endpoint (any authenticated user).
  @Post('requests')
  @HttpCode(HttpStatus.CREATED)
  async createRequest(@Body() dto: CreateLiburRequestDto, @Request() req: AuthedRequest) {
    return this.svc.createRequest(dto, req.user.id);
  }

  @Post('requests/bulk-approve')
  @UseGuards(PermissionsGuard)
  @Permissions(...LIBUR_WRITE_PERMISSIONS)
  async bulkApprove(@Body() dto: BulkDecideLiburDto, @Request() req: AuthedRequest) {
    return this.svc.bulkApprove(dto, req.user.id);
  }

  @Post('requests/bulk-reject')
  @UseGuards(PermissionsGuard)
  @Permissions(...LIBUR_WRITE_PERMISSIONS)
  async bulkReject(@Body() dto: BulkDecideLiburDto, @Request() req: AuthedRequest) {
    return this.svc.bulkReject(dto, req.user.id);
  }

  // N+1: any authenticated user may reach the atasan step — LiburService
  // enforces the direct-parent check. The role gate stays off so L5/L4/L3
  // atasans (AS-SE, SPV-*, HS, MO, ...) are not blocked at the door.
  @Post('requests/:id/atasan-approve')
  async atasanApprove(@Param('id') id: string, @Request() req: AuthedRequest) {
    return this.svc.atasanApprove(id, req.user.id, req.user.roles);
  }

  @Post('requests/:id/atasan-reject')
  async atasanReject(
    @Param('id') id: string,
    @Body() dto: RejectLiburRequestDto,
    @Request() req: AuthedRequest,
  ) {
    return this.svc.atasanReject(id, dto, req.user.id, req.user.roles);
  }

  @Post('requests/:id/approve')
  @UseGuards(PermissionsGuard)
  @Permissions(...LIBUR_WRITE_PERMISSIONS)
  async approveRequest(@Param('id') id: string, @Request() req: AuthedRequest) {
    return this.svc.approveRequest(id, req.user.id);
  }

  @Post('requests/:id/reject')
  @UseGuards(PermissionsGuard)
  @Permissions(...LIBUR_WRITE_PERMISSIONS)
  async rejectRequest(
    @Param('id') id: string,
    @Body() dto: RejectLiburRequestDto,
    @Request() req: AuthedRequest,
  ) {
    return this.svc.rejectRequest(id, dto, req.user.id);
  }

  // Employee PWA self-cancel endpoint (any authenticated user).
  @Post('requests/:id/cancel')
  async cancelRequest(@Param('id') id: string) {
    return this.svc.cancelRequest(id);
  }
}
