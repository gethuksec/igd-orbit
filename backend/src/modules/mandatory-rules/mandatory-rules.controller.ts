import { Body, Controller, Get, Patch, Put, Query, UseGuards } from '@nestjs/common';
import { MandatoryRulesService } from './mandatory-rules.service';
import { JwtAuthGuard, RolesGuard } from '../../shared/guards';
import { Roles } from '../../shared/decorators';
import {
  ToggleMandatoryRuleDto,
  UpdateMandatoryRulesDto,
} from './dto/update-mandatory-rules.dto';

/**
 * IGDERP-329 — Mandatory Rules endpoints (Administrator only).
 * GET merges the static catalog with stored overrides; PATCH auto-saves
 * each switch flip (locked mock 2026-12-01: no save button).
 */
@Controller('mandatory-rules')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('SUPERADMIN')
export class MandatoryRulesController {
  constructor(private readonly service: MandatoryRulesService) {}

  @Get('menus')
  listMenus() {
    return this.service.listMenus();
  }

  @Get()
  getRules(@Query('roleId') roleId: string, @Query('menu') menu: string) {
    return this.service.getRules(roleId, menu);
  }

  @Patch()
  toggle(@Body() dto: ToggleMandatoryRuleDto) {
    return this.service.toggle(dto);
  }

  @Put()
  bulkUpdate(@Body() dto: UpdateMandatoryRulesDto) {
    return this.service.bulkUpdate(dto);
  }
}
