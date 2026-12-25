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
import { AccountsReceivableService } from './services/accounts-receivable.service';
import { RecordARPaymentDto } from './dto/record-ar-payment.dto';
import { WriteOffARDto } from './dto/write-off-ar.dto';

@Controller('accounts-receivable')
@UseGuards(JwtAuthGuard, RolesGuard)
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
  @Roles('SUPERADMIN', 'OWNER', 'MU', 'MS', 'SPV-FO', 'AO')
  async getAgingReport(
    @Query('asOfDate') asOfDate?: string,
    @Query('branchId') branchId?: string,
  ) {
    return this.accountsReceivableService.getAgingReport(asOfDate, branchId);
  }

  /**
   * Get customer AR detail
   * GET /api/v1/accounts-receivable/:customerId
   * Permissions: SUPERADMIN, OWNER, MU, MS, SPV-FO, AO
   */
  @Get(':customerId')
  @Roles('SUPERADMIN', 'OWNER', 'MU', 'MS', 'SPV-FO', 'AO')
  async getCustomerAR(
    @Param('customerId') customerId: string,
    @Query('branchId') branchId?: string,
  ) {
    return this.accountsReceivableService.getCustomerAR(customerId, branchId);
  }

  /**
   * Record AR payment
   * POST /api/v1/accounts-receivable/:id/payment
   * Permissions: SUPERADMIN, OWNER, SPV-FO, AO
   */
  @Post(':id/payment')
  @Roles('SUPERADMIN', 'OWNER', 'SPV-FO', 'AO')
  async recordPayment(
    @Param('id') id: string,
    @Body() dto: RecordARPaymentDto,
    @Request() req: any,
  ) {
    return this.accountsReceivableService.recordPayment(id, dto, req.user.id);
  }

  /**
   * Write off bad debt
   * POST /api/v1/accounts-receivable/:id/writeoff
   * Permissions: SUPERADMIN, OWNER, SPV-FO
   */
  @Post(':id/writeoff')
  @Roles('SUPERADMIN', 'OWNER', 'SPV-FO')
  async writeOff(
    @Param('id') id: string,
    @Body() dto: WriteOffARDto,
    @Request() req: any,
  ) {
    return this.accountsReceivableService.writeOff(id, dto, req.user.id);
  }
}

