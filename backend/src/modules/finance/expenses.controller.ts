import {
  Controller,
  Get,
  Post,
  Put,
  Body,
  Param,
  Query,
  UseGuards,
  Request,
} from '@nestjs/common';
import { JwtAuthGuard } from '../../shared/guards/jwt-auth.guard';
import { RolesGuard } from '../../shared/guards/roles.guard';
import { Roles } from '../../shared/decorators/roles.decorator';
import { resolveBranchFilter } from '../../common/branch-access.util';
import { ExpensesService } from './services/expenses.service';
import { CreateExpenseDto } from './dto/create-expense.dto';
import { ApproveExpenseDto } from './dto/approve-expense.dto';
import { RejectExpenseDto } from './dto/reject-expense.dto';
import { PayExpenseDto } from './dto/pay-expense.dto';

@Controller('expenses')
@UseGuards(JwtAuthGuard, RolesGuard)
export class ExpensesController {
  constructor(private readonly expensesService: ExpensesService) {}

  /**
   * Create expense
   * POST /api/v1/expenses
   * Permissions: SUPERADMIN, OWNER, MU, MS, MO, MM, SPV-FO, SPV-MKT, SPV-SC, SPV-HRD, HS, AS-SE, AS-SRV, AO, CS, CR, TC, SODO
   */
  @Post()
  @Roles('SUPERADMIN', 'OWNER', 'MU', 'MS', 'MO', 'MM', 'SPV-FO', 'SPV-MKT', 'SPV-SC', 'SPV-HRD', 'HS', 'AS-SE', 'AS-SRV', 'AO', 'CS', 'CR', 'TC', 'SODO')
  async create(@Body() dto: CreateExpenseDto, @Request() req: any) {
    return this.expensesService.createExpense(dto, req.user.id);
  }

  /**
   * List expenses
   * GET /api/v1/expenses
   * Permissions: SUPERADMIN, OWNER, MU, MS, MO, MM, SPV-FO, SPV-MKT, SPV-SC, SPV-HRD, HS, AS-SE, AS-SRV, AO, CS, CR, TC, SODO
   */
  @Get()
  @Roles('SUPERADMIN', 'OWNER', 'MU', 'MS', 'MO', 'MM', 'SPV-FO', 'SPV-MKT', 'SPV-SC', 'SPV-HRD', 'HS', 'AS-SE', 'AS-SRV', 'AO', 'CS', 'CR', 'TC', 'SODO')
  async findAll(
    @Request() req: any,
    @Query('startDate') startDate?: string,
    @Query('endDate') endDate?: string,
    @Query('status') status?: string,
    @Query('branchId') branchId?: string,
    @Query('departmentId') departmentId?: string,
    @Query('page') page?: number,
    @Query('limit') limit?: number,
  ) {
    // "Semua Cabang" default (22-Agu-2026): no branchId → restrict to user's branches
    let branchIds: string[] | undefined;
    if (!branchId) {
      branchIds = resolveBranchFilter(req, undefined).branchIds;
    }
    return this.expensesService.findAll({
      startDate,
      endDate,
      status,
      branchId,
      branchIds,
      departmentId,
      page: page ? Number(page) : undefined,
      limit: limit ? Number(limit) : undefined,
    });
  }

  /**
   * Get expense detail
   * GET /api/v1/expenses/:id
   * Permissions: SUPERADMIN, OWNER, MU, MS, MO, MM, SPV-FO, SPV-MKT, SPV-SC, SPV-HRD, HS, AS-SE, AS-SRV, AO, CS, CR, TC, SODO
   */
  @Get(':id')
  @Roles('SUPERADMIN', 'OWNER', 'MU', 'MS', 'MO', 'MM', 'SPV-FO', 'SPV-MKT', 'SPV-SC', 'SPV-HRD', 'HS', 'AS-SE', 'AS-SRV', 'AO', 'CS', 'CR', 'TC', 'SODO')
  async findById(@Param('id') id: string) {
    return this.expensesService.findById(id);
  }

  /**
   * Update expense (only if pending)
   * PUT /api/v1/expenses/:id
   * Permissions: SUPERADMIN, OWNER, MU, MS, MO, MM, SPV-FO, SPV-MKT, SPV-SC, SPV-HRD, HS, AS-SE, AS-SRV, AO, CS, CR, TC, SODO
   */
  @Put(':id')
  @Roles('SUPERADMIN', 'OWNER', 'MU', 'MS', 'MO', 'MM', 'SPV-FO', 'SPV-MKT', 'SPV-SC', 'SPV-HRD', 'HS', 'AS-SE', 'AS-SRV', 'AO', 'CS', 'CR', 'TC', 'SODO')
  async update(
    @Param('id') id: string,
    @Body() dto: Partial<CreateExpenseDto>,
    @Request() req: any,
  ) {
    return this.expensesService.update(id, dto, req.user.id);
  }

  /**
   * Approve expense
   * POST /api/v1/expenses/:id/approve
   * Permissions: SUPERADMIN, OWNER, MU, MS, SPV-FO, HS (based on amount)
   */
  @Post(':id/approve')
  @Roles('SUPERADMIN', 'OWNER', 'MU', 'MS', 'SPV-FO', 'HS')
  async approve(
    @Param('id') id: string,
    @Body() dto: ApproveExpenseDto,
    @Request() req: any,
  ) {
    return this.expensesService.approveExpense(
      id,
      dto,
      req.user.id,
      req.user.roles || [],
    );
  }

  /**
   * Reject expense
   * POST /api/v1/expenses/:id/reject
   * Permissions: SUPERADMIN, OWNER, MU, MS, SPV-FO, HS (based on amount)
   */
  @Post(':id/reject')
  @Roles('SUPERADMIN', 'OWNER', 'MU', 'MS', 'SPV-FO', 'HS')
  async reject(
    @Param('id') id: string,
    @Body() dto: RejectExpenseDto,
    @Request() req: any,
  ) {
    return this.expensesService.rejectExpense(
      id,
      dto,
      req.user.id,
      req.user.roles || [],
    );
  }

  /**
   * Pay expense
   * POST /api/v1/expenses/:id/pay
   * Permissions: SUPERADMIN, OWNER, SPV-FO, AO
   */
  @Post(':id/pay')
  @Roles('SUPERADMIN', 'OWNER', 'SPV-FO', 'AO')
  async pay(
    @Param('id') id: string,
    @Body() dto: PayExpenseDto,
    @Request() req: any,
  ) {
    return this.expensesService.payExpense(id, dto, req.user.id);
  }
}

