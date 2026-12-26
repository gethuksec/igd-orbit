import {
  Controller,
  Get,
  Post,
  Body,
  Param,
  Query,
  UseGuards,
  UseInterceptors,
  UploadedFile,
  BadRequestException,
  Request,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { JwtAuthGuard } from '../../shared/guards/jwt-auth.guard';
import { PermissionsGuard } from '../../shared/guards/permissions.guard';
import { Permissions } from '../../shared/decorators';
import {
  resolveBranchFilter,
  isGlobalBranchUser,
  BranchFilter,
} from '../../common/branch-access.util';
import { hasAnyUserPermission } from '../../shared/utils/permissions.util';
import { AttendanceService } from './services/attendance.service';
import { ClockInDto } from './dto/clock-in.dto';
import { ClockOutDto } from './dto/clock-out.dto';
import { ManualAdjustmentDto } from './dto/manual-adjustment.dto';
import { OvertimeRequestDto } from './dto/overtime-request.dto';
import { AttendanceCorrectionService } from './services/attendance-correction.service';
import {
  CreateAttendanceCorrectionDto,
  RejectAttendanceCorrectionDto,
} from './dto/attendance-correction.dto';

interface ExpressRequest extends Request {
  user: {
    id: string;
    roles: string[];
    permissions?: string[];
    branchIds?: string[] | null;
    role?: { code?: string };
  };
}

@Controller('attendance')
@UseGuards(JwtAuthGuard)
export class AttendanceController {
  constructor(
    private readonly attendanceService: AttendanceService,
    private readonly correctionService: AttendanceCorrectionService,
  ) {}

  /**
   * Clock in
   * POST /api/v1/attendance/clock-in
   */
  @Post('clock-in')
  async clockIn(@Request() req: ExpressRequest, @Body() dto: ClockInDto) {
    return this.attendanceService.clockIn(req.user.id, dto);
  }

  /**
   * Clock out
   * POST /api/v1/attendance/clock-out
   */
  @Post('clock-out')
  async clockOut(@Request() req: ExpressRequest, @Body() dto: ClockOutDto) {
    return this.attendanceService.clockOut(req.user.id, dto);
  }

  /**
   * Reject overtime
   * POST /api/v1/attendance/overtime/reject?id= (body: { reason })
   */
  @Post('overtime/reject')
  // N+1: pending rejects are atasan-only (service-enforced); gate stays open.
  async rejectOvertime(
    @Request() req: ExpressRequest,
    @Query('id') overtimeId: string,
    @Body() body: { reason: string },
  ) {
    return this.attendanceService.rejectOvertime(
      overtimeId,
      body?.reason,
      req.user.id,
      req.user.roles,
    );
  }

  /**
   * Daily presensi roster — all employees with schedule + display status.
   * GET /api/v1/attendance/roster?date=YYYY-MM-DD&branchId=&search=&status=
   */
  @Get('roster')
  async getRoster(
    @Request() req: ExpressRequest,
    @Query('date') date?: string,
    @Query('branchId') branchId?: string,
    @Query('search') search?: string,
    @Query('status') status?: string,
  ) {
    const canViewAll =
      isGlobalBranchUser(req.user) ||
      hasAnyUserPermission(req.user, ['hr.attendance.view', 'hr.attendance.approve', 'hr.*.view']);
    const userId = canViewAll ? undefined : req.user.id;
    const filter: BranchFilter =
      canViewAll || branchId
        ? resolveBranchFilter(req, branchId)
        : { all: false };
    const branchIds = filter.all ? undefined : filter.branchIds;
    return this.attendanceService.getRoster(date || new Date(), {
      userId,
      branchId: filter.branchId,
      branchIds,
      search,
      status,
    });
  }

  /**
   * List attendance records
   * GET /api/v1/attendance
   */
  @Get()
  async findAll(
    @Request() req: ExpressRequest,
    @Query('employeeId') employeeId?: string,
    @Query('startDate') startDate?: string,
    @Query('endDate') endDate?: string,
    @Query('search') search?: string,
    @Query('status') status?: string,
    @Query('branchId') branchId?: string,
    @Query('approvalStatus') approvalStatus?: string,
  ) {
    const start = startDate ? new Date(startDate) : undefined;
    const end = endDate ? new Date(endDate) : undefined;
    const canViewAll =
      isGlobalBranchUser(req.user) ||
      hasAnyUserPermission(req.user, ['hr.attendance.view', 'hr.attendance.approve', 'hr.*.view']);
    const userId = canViewAll ? undefined : req.user.id;
    // "Semua Cabang" default (22-Agu-2026): no branchId → restrict to user's branches.
    // Explicit branchId is validated for all roles (global roles always allowed).
    const filter: BranchFilter =
      canViewAll || branchId
        ? resolveBranchFilter(req, branchId)
        : { all: false };
    const branchIds = filter.all ? undefined : filter.branchIds;
    return this.attendanceService.findAll(
      userId,
      employeeId,
      start,
      end,
      search,
      status,
      filter.branchId,
      branchIds,
      approvalStatus,
    );
  }

  /**
   * Get monthly summary
   * GET /api/v1/attendance/summary
   */
  @Get('summary')
  async getMonthlySummary(
    @Request() req: ExpressRequest,
    @Query('month') month: string,
    @Query('year') year: string,
  ) {
    return this.attendanceService.getMonthlySummary(
      req.user.id,
      parseInt(month, 10),
      parseInt(year, 10),
    );
  }

  /**
   * List overtime requests (approval queue)
   * GET /api/v1/attendance/overtime/requests
   */
  @Get('overtime/requests')
  @UseGuards(PermissionsGuard)
  @Permissions('hr.attendance.view', 'hr.overtime.view', 'hr.overtime.approve', 'hr.*.view')
  async listOvertimeRequests(@Query('status') status?: string) {
    return this.attendanceService.listOvertimeRequests(status);
  }

  /**
   * Manual adjustment
   * POST /api/v1/attendance/:id/adjust
   */
  @Post(':id/adjust')
  @UseGuards(PermissionsGuard)
  @Permissions('hr.attendance.approve', 'hr.attendance.view')
  async manualAdjustment(
    @Request() req: ExpressRequest,
    @Param('id') id: string,
    @Body() dto: ManualAdjustmentDto,
  ) {
    return this.attendanceService.manualAdjustment(
      { ...dto, attendance_id: id },
      req.user.id,
      req.user.roles,
    );
  }

  /**
   * Approve pending luar-lokasi presensi (atasan: HS/SPV/CHR)
   * POST /api/v1/attendance/:id/approve (body: { reason? })
   */
  @Post(':id/approve')
  @UseGuards(PermissionsGuard)
  @Permissions('hr.attendance.approve', 'hr.attendance.view')
  async approveAttendance(
    @Request() req: ExpressRequest,
    @Param('id') id: string,
    @Body() body: { reason?: string },
  ) {
    return this.attendanceService.approveAttendance(id, req.user.id, req.user.roles, body?.reason);
  }

  /**
   * Reject pending luar-lokasi presensi — falls back to alpha
   * POST /api/v1/attendance/:id/reject (body: { reason? })
   */
  @Post(':id/reject')
  @UseGuards(PermissionsGuard)
  @Permissions('hr.attendance.approve', 'hr.attendance.view')
  async rejectAttendance(
    @Request() req: ExpressRequest,
    @Param('id') id: string,
    @Body() body: { reason?: string },
  ) {
    return this.attendanceService.rejectAttendance(id, req.user.id, req.user.roles, body?.reason);
  }

  /**
   * Selfie upload for mobile clock in/out
   * POST /api/v1/attendance/selfie (multipart: photo)
   * Returns { url } to send as photoUrl in clock-in/out.
   */
  @Post('selfie')
  @UseInterceptors(
    FileInterceptor('photo', {
      limits: { fileSize: 2 * 1024 * 1024, files: 1 },
    }),
  )
  async uploadSelfie(
    @Request() req: ExpressRequest,
    @UploadedFile() file?: { originalname: string; mimetype: string; size: number; buffer: Buffer },
  ) {
    if (!file) throw new BadRequestException('Foto selfie wajib diunggah (field: photo)');
    return this.attendanceService.uploadSelfie(file, req.user.id);
  }

  /**
   * Request overtime
   * POST /api/v1/attendance/overtime/request
   */
  @Post('overtime/request')
  async requestOvertime(
    @Request() req: ExpressRequest,
    @Body() dto: OvertimeRequestDto,
  ) {
    return this.attendanceService.requestOvertime(req.user.id, dto);
  }

  /**
   * Approve overtime — step 1 (direct atasan, N+1)
   * POST /api/v1/attendance/overtime/approve?id=
   */
  @Post('overtime/approve')
  // N+1: service enforces the direct-atasan check; gate stays open.
  async approveOvertime(
    @Request() req: ExpressRequest,
    @Query('id') overtimeId: string,
  ) {
    return this.attendanceService.approveOvertime(
      overtimeId,
      req.user.id,
      req.user.roles,
    );
  }

  /**
   * Approve overtime — step 2 / final (HR: CHR)
   * POST /api/v1/attendance/overtime/approve-hr?id=
   */
  @Post('overtime/approve-hr')
  @UseGuards(PermissionsGuard)
  @Permissions('hr.overtime.approve', 'hr.attendance.approve', 'hr.*.view')
  async approveOvertimeHr(
    @Request() req: ExpressRequest,
    @Query('id') overtimeId: string,
  ) {
    return this.attendanceService.approveOvertimeHr(
      overtimeId,
      req.user.id,
      req.user.roles,
    );
  }

  /**
   * IGDERP-373: presensi correction requests.
   */
  @Post('corrections')
  async createCorrection(
    @Request() req: ExpressRequest,
    @Body() dto: CreateAttendanceCorrectionDto,
  ) {
    return this.correctionService.create(req.user.id, dto);
  }

  @Get('corrections/mine')
  async myCorrections(@Request() req: ExpressRequest) {
    return this.correctionService.mine(req.user.id);
  }

  @Get('corrections/pending')
  @UseGuards(PermissionsGuard)
  @Permissions('hr.attendance.approve', 'hr.attendance.view')
  async pendingCorrections(@Request() req: ExpressRequest) {
    const filter = resolveBranchFilter(req as any);
    return this.correctionService.pending(filter.all ? undefined : filter.branchIds);
  }

  @Post('corrections/:id/approve')
  @UseGuards(PermissionsGuard)
  @Permissions('hr.attendance.approve', 'hr.attendance.view')
  async approveCorrection(@Request() req: ExpressRequest, @Param('id') id: string) {
    this.correctionService.assertManager(req.user);
    return this.correctionService.approve(id, req.user.id);
  }

  @Post('corrections/:id/reject')
  @UseGuards(PermissionsGuard)
  @Permissions('hr.attendance.approve', 'hr.attendance.view')
  async rejectCorrection(
    @Request() req: ExpressRequest,
    @Param('id') id: string,
    @Body() body: RejectAttendanceCorrectionDto,
  ) {
    this.correctionService.assertManager(req.user);
    return this.correctionService.reject(id, req.user.id, body?.reason);
  }
}
