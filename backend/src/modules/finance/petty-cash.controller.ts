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
import { RolesGuard } from '../../shared/guards/roles.guard';
import { Roles } from '../../shared/decorators/roles.decorator';
import { resolveBranchFilter } from '../../common/branch-access.util';
import { PettyCashService } from './services/petty-cash.service';
import { CreatePettyCashFundDto } from './dto/create-petty-cash-fund.dto';
import { RecordPettyCashTransactionDto } from './dto/record-petty-cash-transaction.dto';
import { ReconcilePettyCashDto } from './dto/reconcile-petty-cash.dto';

@Controller('petty-cash')
@UseGuards(JwtAuthGuard, RolesGuard)
export class PettyCashController {
  constructor(private readonly pettyCashService: PettyCashService) {}

  /**
   * Create petty cash fund
   * POST /api/v1/petty-cash
   * Permissions: SUPERADMIN, OWNER, SPV-FO, HS
   */
  @Post()
  @Roles('SUPERADMIN', 'OWNER', 'SPV-FO', 'HS')
  async createFund(@Body() dto: CreatePettyCashFundDto, @Request() req: any) {
    return this.pettyCashService.createFund(dto, req.user.id);
  }

  /**
   * List petty cash funds
   * GET /api/v1/petty-cash
   * Permissions: SUPERADMIN, OWNER, MU, MS, SPV-FO, AO, HS, AS-SE, AS-SRV, CS
   */
  @Get()
  @Roles('SUPERADMIN', 'OWNER', 'MU', 'MS', 'SPV-FO', 'AO', 'HS', 'AS-SE', 'AS-SRV', 'CS')
  async findAll(
    @Request() req: any,
    @Query('branchId') branchId?: string,
    @Query('isActive') isActive?: boolean,
  ) {
    // "Semua Cabang" default (22-Agu-2026): no branchId → restrict to user's branches
    let branchIds: string[] | undefined;
    if (!branchId) {
      branchIds = resolveBranchFilter(req, undefined).branchIds;
    }
    return this.pettyCashService.findAll({
      branchId,
      branchIds,
      isActive: isActive === undefined ? undefined : isActive === true,
    });
  }

  /**
   * Get fund detail
   * GET /api/v1/petty-cash/:id
   * Permissions: SUPERADMIN, OWNER, MU, MS, SPV-FO, AO, HS, AS-SE, AS-SRV, CS
   */
  @Get(':id')
  @Roles('SUPERADMIN', 'OWNER', 'MU', 'MS', 'SPV-FO', 'AO', 'HS', 'AS-SE', 'AS-SRV', 'CS')
  async findById(@Param('id') id: string) {
    return this.pettyCashService.findById(id);
  }

  /**
   * Record transaction
   * POST /api/v1/petty-cash/:id/transactions
   * Permissions: SUPERADMIN, OWNER, MU, MS, SPV-FO, AO, HS, AS-SE, AS-SRV, CS
   */
  @Post(':id/transactions')
  @Roles('SUPERADMIN', 'OWNER', 'MU', 'MS', 'SPV-FO', 'AO', 'HS', 'AS-SE', 'AS-SRV', 'CS')
  async recordTransaction(
    @Param('id') id: string,
    @Body() dto: RecordPettyCashTransactionDto,
    @Request() req: any,
  ) {
    return this.pettyCashService.recordTransaction(id, dto, req.user.id);
  }

  /**
   * Reconcile fund
   * POST /api/v1/petty-cash/:id/reconcile
   * Permissions: SUPERADMIN, OWNER, SPV-FO, HS
   */
  @Post(':id/reconcile')
  @Roles('SUPERADMIN', 'OWNER', 'SPV-FO', 'HS')
  async reconcile(
    @Param('id') id: string,
    @Body() dto: ReconcilePettyCashDto,
    @Request() req: any,
  ) {
    return this.pettyCashService.reconcileFund(id, dto, req.user.id);
  }
}

