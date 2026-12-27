import { Body, Controller, Get, Param, Post, Query, Request, UseGuards } from '@nestjs/common';
import { ShiftRosterService, AuthedShiftUser } from './shift-roster.service';
import { JwtAuthGuard } from '../../shared/guards/jwt-auth.guard';
import { PermissionsGuard } from '../../shared/guards/permissions.guard';
import { Permissions } from '../../shared/decorators';
import { DivisionOverlayQueryDto, RosterQueryDto, SubmitRosterDto } from './dto';

const ROSTER_PERMISSIONS = ['hr.shift.view', 'hr.attendance.view', 'hr.*.view'] as const;

interface AuthedRequest extends Request {
  user: AuthedShiftUser;
}

/**
 * ShiftRosterController — roster-first plotting (WS-288):
 * per-employee roster table, same-division overlay, full-range submit.
 */
@Controller('shift-roster')
@UseGuards(JwtAuthGuard)
export class ShiftRosterController {
  constructor(private readonly svc: ShiftRosterService) {}

  @Get()
  @UseGuards(PermissionsGuard)
  @Permissions(...ROSTER_PERMISSIONS)
  async getRoster(@Query() query: RosterQueryDto, @Request() req: AuthedRequest) {
    return this.svc.getRoster(req.user, query);
  }

  @Get('division')
  @UseGuards(PermissionsGuard)
  @Permissions(...ROSTER_PERMISSIONS)
  async getDivisionOverlay(@Query() query: DivisionOverlayQueryDto, @Request() req: AuthedRequest) {
    return this.svc.getDivisionOverlay(req.user, query);
  }

  @Get('assign/:employeeId')
  @UseGuards(PermissionsGuard)
  @Permissions(...ROSTER_PERMISSIONS)
  async getAssignContext(
    @Param('employeeId') employeeId: string,
    @Query('start') start: string,
    @Query('end') end: string,
    @Request() req: AuthedRequest,
  ) {
    return this.svc.getAssignContext(req.user, employeeId, start, end);
  }

  @Post('submit')
  @UseGuards(PermissionsGuard)
  @Permissions(...ROSTER_PERMISSIONS)
  async submitRoster(@Body() dto: SubmitRosterDto, @Request() req: AuthedRequest) {
    return this.svc.submitRoster(req.user, dto);
  }
}
