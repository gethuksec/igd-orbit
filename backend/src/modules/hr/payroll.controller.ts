import {
  Controller,
  Get,
  Post,
  Body,
  Param,
  Query,
  UseGuards,
  Request,
  HttpCode,
  HttpStatus,
} from '@nestjs/common';
import { JwtAuthGuard } from '../../shared/guards/jwt-auth.guard';
import { PermissionsGuard } from '../../shared/guards/permissions.guard';
import { Permissions } from '../../shared/decorators';
import { resolveBranchFilter } from '../../common/branch-access.util';
import { PayrollService } from './services/payroll.service';
import { CalculatePayrollDto } from './dto/calculate-payroll.dto';
import { SetPayslipPinDto, UnlockPayslipDto } from './dto/payslip-pin.dto';

interface ExpressRequest extends Request {
  user: {
    id: string;
    roles: string[];
    branchIds?: string[] | null;
    permissions?: string[];
  };
}

const PAYROLL_ADMIN_PERMISSIONS = ['hr.payroll.view', 'hr.*.view'] as const;

@Controller('payroll')
@UseGuards(JwtAuthGuard)
export class PayrollController {
  constructor(private readonly payrollService: PayrollService) {}

  /**
   * Calculate payroll for period
   * POST /api/v1/payroll/calculate
   */
  @Post('calculate')
  @UseGuards(PermissionsGuard)
  @Permissions(...PAYROLL_ADMIN_PERMISSIONS)
  async calculatePayroll(
    @Request() req: ExpressRequest,
    @Body() dto: CalculatePayrollDto,
  ) {
    return this.payrollService.calculatePayroll(dto, req.user.id);
  }

  /**
   * List payroll records
   * GET /api/v1/payroll
   */
  @Get()
  @UseGuards(PermissionsGuard)
  @Permissions(...PAYROLL_ADMIN_PERMISSIONS)
  async findAll(
    @Request() req: ExpressRequest,
    @Query('employeeId') employeeId?: string,
    @Query('periodMonth') periodMonth?: string,
    @Query('periodYear') periodYear?: string,
    @Query('status') status?: string,
    @Query('branchId') branchId?: string,
  ) {
    const filter = resolveBranchFilter(req, branchId);
    const result: any = await this.payrollService.findAll(
      employeeId,
      periodMonth ? parseInt(periodMonth, 10) : undefined,
      periodYear ? parseInt(periodYear, 10) : undefined,
      status,
    );
    if (filter.all) return result;
    const allowed = filter.branchId ? [filter.branchId] : filter.branchIds ?? [];
    const data = (result?.data ?? []).filter((row: any) =>
      allowed.includes(row?.employee?.branchId),
    );
    return { ...result, data, total: data.length };
  }

  /**
   * Get payroll detail
   * GET /api/v1/payroll/:id
   */
  @Get(':id')
  @UseGuards(PermissionsGuard)
  @Permissions(...PAYROLL_ADMIN_PERMISSIONS)
  async findById(@Param('id') id: string) {
    return this.payrollService.findById(id);
  }

  /**
   * Approve payroll
   * POST /api/v1/payroll/:id/approve
   */
  @Post(':id/approve')
  @UseGuards(PermissionsGuard)
  @Permissions(...PAYROLL_ADMIN_PERMISSIONS)
  async approvePayroll(@Request() req: ExpressRequest, @Param('id') id: string) {
    return this.payrollService.approvePayroll(id, req.user.id, req.user.roles);
  }

  /**
   * Process payment
   * POST /api/v1/payroll/:id/process
   */
  @Post(':id/process')
  @UseGuards(PermissionsGuard)
  @Permissions(...PAYROLL_ADMIN_PERMISSIONS)
  async processPayment(@Request() req: ExpressRequest, @Param('id') id: string) {
    return this.payrollService.processPayment(id, req.user.id, req.user.roles);
  }

  /**
   * Cancel payroll
   * POST /api/v1/payroll/:id/cancel
   */
  @Post(':id/cancel')
  @UseGuards(PermissionsGuard)
  @Permissions(...PAYROLL_ADMIN_PERMISSIONS)
  async cancelPayroll(
    @Request() req: ExpressRequest,
    @Param('id') id: string,
    @Body() body: { reason?: string },
  ) {
    return this.payrollService.cancelPayroll(id, req.user.id, req.user.roles, body.reason);
  }

  /**
   * Generate payslip PDF
   * GET /api/v1/payroll/:id/slip
   */
  @Get(':id/slip')
  @UseGuards(PermissionsGuard)
  @Permissions(...PAYROLL_ADMIN_PERMISSIONS)
  async generatePayslip(@Param('id') id: string) {
    const payslipUrl = await this.payrollService.generatePayslip(id);
    return { payslipUrl };
  }

  /**
   * Set or change own payslip PIN
   * POST /api/v1/payroll/pin { pin, oldPin? }
   */
  @Post('pin')
  async setPayslipPin(@Request() req: ExpressRequest, @Body() dto: SetPayslipPinDto) {
    return this.payrollService.setPayslipPin(req.user.id, dto);
  }

  /**
   * List own payslips (PIN- or password-gated)
   * POST /api/v1/payroll/my-slips { pin?, password? }
   */
  @Post('my-slips')
  @HttpCode(HttpStatus.OK)
  async mySlips(@Request() req: ExpressRequest, @Body() dto: UnlockPayslipDto) {
    return this.payrollService.mySlips(req.user.id, dto.pin, dto.password);
  }

  /**
   * Open own payslip detail (PIN- or password-gated)
   * POST /api/v1/payroll/:id/unlock { pin?, password? }
   */
  @Post(':id/unlock')
  @HttpCode(HttpStatus.OK)
  async unlockSlip(
    @Request() req: ExpressRequest,
    @Param('id') id: string,
    @Body() dto: UnlockPayslipDto,
  ) {
    return this.payrollService.unlockSlip(req.user.id, id, dto.pin, dto.password);
  }
}
