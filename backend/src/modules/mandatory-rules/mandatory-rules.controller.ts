import { Body, Controller, Get, Patch, Put, Query, Request, UseGuards } from '@nestjs/common';
import { Request as ExpressRequest } from 'express';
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

  /**
   * IGDERP-334 — capability resolution for the caller's own roles.
   * Open to any authenticated user: the empty @Roles() overrides the
   * class-level SUPERADMIN gate (getAllAndOverride picks the handler
   * metadata first), while JwtAuthGuard still requires a login.
   * Without this, cashiers get 403 and PoS silently falls back to
   * legacy mode (no termin fail-fast, no outlet lock) — IGDERP-349/351.
   */
  @Get('resolve')
  @UseGuards(JwtAuthGuard)
  @Roles()
  resolve(@Query('menu') menu: string, @Request() req: ExpressRequest & { user: any }) {
    return this.service.resolveForRequest(req.user?.roles ?? [], menu);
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
