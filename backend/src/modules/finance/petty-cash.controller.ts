import {
  Controller,
  Get,
  Post,
  Body,
  Param,
  Query,
  UseGuards,
  Request,
} from '@nestjs/common';
import { JwtAuthGuard } from '../../shared/guards/jwt-auth.guard';
import { PermissionsGuard } from '../../shared/guards/permissions.guard';
import { Permissions } from '../../shared/decorators/permissions.decorator';
import {
  assertBranchAllowed,
  resolveBranchFilter,
} from '../../common/branch-access.util';
import { PettyCashService } from './services/petty-cash.service';
import { CreatePettyCashFundDto } from './dto/create-petty-cash-fund.dto';
import { RecordPettyCashTransactionDto } from './dto/record-petty-cash-transaction.dto';
import { ReconcilePettyCashDto } from './dto/reconcile-petty-cash.dto';

@Controller('petty-cash')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class PettyCashController {
  constructor(private readonly pettyCashService: PettyCashService) {}

  /**
   * Create petty cash fund
   * POST /api/v1/petty-cash
   * Permissions: SUPERADMIN, OWNER, SPV-FO, HS
   */
  @Post()
  @Permissions('finance.petty_cash.create')
  async createFund(@Body() dto: CreatePettyCashFundDto, @Request() req: any) {
    resolveBranchFilter(req, dto.branch_id);
    assertBranchAllowed(req, dto.branch_id);
    return this.pettyCashService.createFund(dto, req.user.id);
  }

  /**
   * List petty cash funds
   * GET /api/v1/petty-cash
   * Permissions: SUPERADMIN, OWNER, MU, MS, SPV-FO, AO, HS, AS-SE, AS-SRV, CS
   */
  @Get()
  @Permissions(
    'finance.petty_cash.view',
    'finance.petty_cash.create',
    'finance.*.view',
  )
  async findAll(
    @Request() req: any,
    @Query('branchId') branchId?: string,
    @Query('isActive') isActive?: boolean,
  ) {
    const branchFilter = resolveBranchFilter(req, branchId);
    return this.pettyCashService.findAll({
      branchId: branchFilter.branchId,
      branchIds: branchFilter.branchIds,
      isActive: isActive === undefined ? undefined : isActive === true,
    });
  }

  /**
   * Get fund detail
   * GET /api/v1/petty-cash/:id
   * Permissions: SUPERADMIN, OWNER, MU, MS, SPV-FO, AO, HS, AS-SE, AS-SRV, CS
   */
  @Get(':id')
  @Permissions(
    'finance.petty_cash.view',
    'finance.petty_cash.create',
    'finance.*.view',
  )
  async findById(@Param('id') id: string, @Request() req: any) {
    const fund = await this.pettyCashService.findById(id);
    assertBranchAllowed(req, fund?.branchId);
    return fund;
  }

  /**
   * Record transaction
   * POST /api/v1/petty-cash/:id/transactions
   * Permissions: SUPERADMIN, OWNER, MU, MS, SPV-FO, AO, HS, AS-SE, AS-SRV, CS
   */
  @Post(':id/transactions')
  @Permissions('finance.petty_cash.create')
  async recordTransaction(
    @Param('id') id: string,
    @Body() dto: RecordPettyCashTransactionDto,
    @Request() req: any,
  ) {
    const fund = await this.pettyCashService.findById(id);
    assertBranchAllowed(req, fund?.branchId);
    return this.pettyCashService.recordTransaction(id, dto, req.user.id);
  }

  /**
   * Reconcile fund
   * POST /api/v1/petty-cash/:id/reconcile
   * Permissions: SUPERADMIN, OWNER, SPV-FO, HS
   */
  @Post(':id/reconcile')
  @Permissions('finance.petty_cash.create')
  async reconcile(
    @Param('id') id: string,
    @Body() dto: ReconcilePettyCashDto,
    @Request() req: any,
  ) {
    const fund = await this.pettyCashService.findById(id);
    assertBranchAllowed(req, fund?.branchId);
    return this.pettyCashService.reconcileFund(id, dto, req.user.id);
  }
}

