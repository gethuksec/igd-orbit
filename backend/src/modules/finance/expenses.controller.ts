import {
  Controller,
  Get,
  Post,
  Put,
  Delete,
  Body,
  Param,
  Query,
  UseGuards,
  UseInterceptors,
  UploadedFile,
  Request,
  BadRequestException,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { JwtAuthGuard } from '../../shared/guards/jwt-auth.guard';
import { PermissionsGuard } from '../../shared/guards/permissions.guard';
import { Permissions } from '../../shared/decorators/permissions.decorator';
import {
  assertBranchAllowed,
  resolveBranchFilter,
} from '../../common/branch-access.util';
import { ExpensesService } from './services/expenses.service';
import { CreateExpenseDto } from './dto/create-expense.dto';
import { UpdateExpenseDto } from './dto/update-expense.dto';
import { ApproveExpenseDto } from './dto/approve-expense.dto';
import { RejectExpenseDto } from './dto/reject-expense.dto';
import { PayExpenseDto } from './dto/pay-expense.dto';

@Controller('expenses')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class ExpensesController {
  constructor(private readonly expensesService: ExpensesService) {}

  /**
   * Create expense
   * POST /api/v1/expenses
   */
  @Post()
  @Permissions('finance.expense.create')
  async create(@Body() dto: CreateExpenseDto, @Request() req: any) {
    assertBranchAllowed(req, dto.branch_id);
    return this.expensesService.createExpense(dto, req.user.id);
  }

  /**
   * List expenses
   * GET /api/v1/expenses
   */
  @Get()
  @Permissions('finance.expense.view', 'finance.expense.create', 'finance.*.view')
  async findAll(
    @Request() req: any,
    @Query('search') search?: string,
    @Query('dateBasis') dateBasis?: 'journal' | 'transaction',
    @Query('startDate') startDate?: string,
    @Query('endDate') endDate?: string,
    @Query('paymentMethod') paymentMethod?: string,
    @Query('status') status?: string,
    @Query('branchId') branchId?: string,
    @Query('departmentId') departmentId?: string,
    @Query('page') page?: number,
    @Query('limit') limit?: number,
  ) {
    const branchFilter = resolveBranchFilter(req, branchId);
    return this.expensesService.findAll({
      search,
      dateBasis,
      startDate,
      endDate,
      paymentMethod,
      status,
      branchId: branchFilter.branchId,
      branchIds: branchFilter.branchIds,
      departmentId,
      page: page ? Number(page) : undefined,
      limit: limit ? Number(limit) : undefined,
    });
  }

  /**
   * Get expense detail
   * GET /api/v1/expenses/:id
   */
  @Get(':id')
  @Permissions('finance.expense.view', 'finance.expense.create', 'finance.*.view')
  async findById(@Param('id') id: string, @Request() req: any) {
    return this.expensesService.findById(id, resolveBranchFilter(req));
  }

  /**
   * Update expense
   * PUT /api/v1/expenses/:id
   */
  @Put(':id')
  @Permissions('finance.expense.create')
  async update(
    @Param('id') id: string,
    @Body() dto: UpdateExpenseDto,
    @Request() req: any,
  ) {
    const branchFilter = resolveBranchFilter(req);
    const existing = await this.expensesService.findById(id, branchFilter);
    assertBranchAllowed(req, existing?.branchId);
    if (dto.branch_id !== undefined) {
      assertBranchAllowed(req, dto.branch_id);
    }
    return this.expensesService.update(id, dto, req.user.id);
  }

  /**
   * Delete expense (draft/pending only)
   * DELETE /api/v1/expenses/:id
   */
  @Delete(':id')
  @Permissions('finance.expense.delete', 'finance.expense.create')
  async remove(@Param('id') id: string, @Request() req: any) {
    const existing = await this.expensesService.findById(
      id,
      resolveBranchFilter(req),
    );
    assertBranchAllowed(req, existing?.branchId);
    return this.expensesService.deleteExpense(id);
  }

  /**
   * Submit draft/rejected expense for approval
   * POST /api/v1/expenses/:id/submit
   */
  @Post(':id/submit')
  @Permissions('finance.expense.create')
  async submit(@Param('id') id: string, @Request() req: any) {
    const existing = await this.expensesService.findById(
      id,
      resolveBranchFilter(req),
    );
    assertBranchAllowed(req, existing?.branchId);
    return this.expensesService.submitExpense(id);
  }

  /**
   * Approve pending expense
   * POST /api/v1/expenses/:id/approve
   */
  @Post(':id/approve')
  @Permissions('finance.expense.approve')
  async approve(
    @Param('id') id: string,
    @Body() dto: ApproveExpenseDto,
    @Request() req: any,
  ) {
    const existing = await this.expensesService.findById(
      id,
      resolveBranchFilter(req),
    );
    assertBranchAllowed(req, existing?.branchId);
    return this.expensesService.approveExpense(id, req.user.id, dto);
  }

  /**
   * Reject pending expense
   * POST /api/v1/expenses/:id/reject
   */
  @Post(':id/reject')
  @Permissions('finance.expense.approve')
  async reject(
    @Param('id') id: string,
    @Body() dto: RejectExpenseDto,
    @Request() req: any,
  ) {
    const existing = await this.expensesService.findById(
      id,
      resolveBranchFilter(req),
    );
    assertBranchAllowed(req, existing?.branchId);
    return this.expensesService.rejectExpense(id, dto, req.user.id);
  }

  /**
   * Pay approved expense (creates posted journal entry)
   * POST /api/v1/expenses/:id/pay
   */
  @Post(':id/pay')
  @Permissions('finance.expense.pay')
  async pay(
    @Param('id') id: string,
    @Body() dto: PayExpenseDto,
    @Request() req: any,
  ) {
    const existing = await this.expensesService.findById(
      id,
      resolveBranchFilter(req),
    );
    assertBranchAllowed(req, existing?.branchId);
    return this.expensesService.payExpense(id, dto, req.user.id);
  }

  /**
   * Upload receipt
   * POST /api/v1/expenses/:id/receipt
   */
  @Post(':id/receipt')
  @Permissions('finance.expense.create')
  @UseInterceptors(
    FileInterceptor('file', {
      limits: { fileSize: 5 * 1024 * 1024 },
    }),
  )
  async uploadReceipt(
    @Param('id') id: string,
    @Request() req: any,
    @UploadedFile()
    file?: { originalname: string; mimetype: string; size: number; buffer: Buffer },
  ) {
    if (!file) {
      throw new BadRequestException('Receipt file is required (field: file)');
    }
    const existing = await this.expensesService.findById(
      id,
      resolveBranchFilter(req),
    );
    assertBranchAllowed(req, existing?.branchId);
    return this.expensesService.uploadReceipt(id, file);
  }
}
