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
import { resolveBranchFilter } from '../../common/branch-access.util';
import { AccountsReceivableService } from './services/accounts-receivable.service';
import { RecordARPaymentDto } from './dto/record-ar-payment.dto';
import { WriteOffARDto } from './dto/write-off-ar.dto';

@Controller('accounts-receivable')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class AccountsReceivableController {
  constructor(
    private readonly accountsReceivableService: AccountsReceivableService,
  ) {}

  /**
   * Get AR aging report
   * GET /api/v1/accounts-receivable
   * Permissions: SUPERADMIN, OWNER, MU, MS, SPV-FO, AO
   */
  @Get()
  @Permissions('finance.ar.view', 'finance.ar.create', 'finance.*.view')
  async getAgingReport(
    @Request() req: any,
    @Query('asOfDate') asOfDate?: string,
    @Query('branchId') branchId?: string,
  ) {
    const branchFilter = resolveBranchFilter(req, branchId);
    return this.accountsReceivableService.getAgingReport(
      asOfDate,
      branchFilter,
    );
  }

  /**
   * Get customer AR detail
   * GET /api/v1/accounts-receivable/:customerId
   * Permissions: SUPERADMIN, OWNER, MU, MS, SPV-FO, AO
   */
  @Get(':customerId')
  @Permissions('finance.ar.view', 'finance.ar.create', 'finance.*.view')
  async getCustomerAR(
    @Param('customerId') customerId: string,
    @Request() req: any,
    @Query('branchId') branchId?: string,
  ) {
    const branchFilter = resolveBranchFilter(req, branchId);
    return this.accountsReceivableService.getCustomerAR(
      customerId,
      branchFilter,
    );
  }

  /**
   * Record AR payment
   * POST /api/v1/accounts-receivable/:id/payment
   * Permissions: SUPERADMIN, OWNER, SPV-FO, AO
   */
  @Post(':id/payment')
  @Permissions('finance.ar.create')
  async recordPayment(
    @Param('id') id: string,
    @Body() dto: RecordARPaymentDto,
    @Request() req: any,
  ) {
    const branchFilter = resolveBranchFilter(req);
    return this.accountsReceivableService.recordPayment(
      id,
      dto,
      req.user.id,
      branchFilter,
    );
  }

  /**
   * Write off bad debt
   * POST /api/v1/accounts-receivable/:id/writeoff
   * Permissions: SUPERADMIN, OWNER, SPV-FO
   */
  @Post(':id/writeoff')
  @Permissions('finance.ar.create')
  async writeOff(
    @Param('id') id: string,
    @Body() dto: WriteOffARDto,
    @Request() req: any,
  ) {
    const branchFilter = resolveBranchFilter(req);
    return this.accountsReceivableService.writeOff(
      id,
      dto,
      req.user.id,
      branchFilter,
    );
  }
}

