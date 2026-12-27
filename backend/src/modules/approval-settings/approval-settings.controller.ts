import { Body, Controller, Get, Param, Put, Request, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../../shared/guards/jwt-auth.guard';
import { PermissionsGuard } from '../../shared/guards/permissions.guard';
import { Permissions } from '../../shared/decorators';
import { ApprovalSettingsService } from './approval-settings.service';
import { UpsertApprovalSettingDto } from './dto/upsert-approval-setting.dto';

const APPROVAL_SETTINGS_PERMISSIONS = [
  'admin.approval.view',
  'purchasing.approval.view',
  'roles.role.view',
] as const;

@Controller('approval-settings')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class ApprovalSettingsController {
  constructor(private readonly approvalSettingsService: ApprovalSettingsService) {}

  @Get()
  @Permissions(...APPROVAL_SETTINGS_PERMISSIONS)
  findAll() {
    return this.approvalSettingsService.findAll();
  }

  @Put(':category')
  @Permissions(...APPROVAL_SETTINGS_PERMISSIONS)
  upsert(
    @Param('category') category: string,
    @Body() dto: UpsertApprovalSettingDto,
    @Request() req: any,
  ) {
    return this.approvalSettingsService.upsert({ ...dto, category } as UpsertApprovalSettingDto, req.user.id);
  }
}
