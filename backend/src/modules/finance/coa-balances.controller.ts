import {
  BadRequestException,
  Controller,
  Get,
  Param,
  Query,
  Request,
  UseGuards,
} from '@nestjs/common';
import { JwtAuthGuard } from '../../shared/guards/jwt-auth.guard';
import { PermissionsGuard } from '../../shared/guards/permissions.guard';
import { Permissions } from '../../shared/decorators/permissions.decorator';
import { resolveBranchFilter } from '../../common/branch-access.util';
import { CoaBalancesService } from './services/coa-balances.service';

@Controller('chart-of-accounts')
export class CoaBalancesController {
  constructor(private readonly coaBalancesService: CoaBalancesService) {}

  /**
   * Get monthly balance history for an account
   * GET /api/v1/chart-of-accounts/:id/balances
   * Permissions: All authenticated users
   */
  @Get(':id/balances')
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @Permissions('finance.coa.view', 'finance.report.view', 'finance.*.view')
  async getAccountBalances(
    @Param('id') id: string,
    @Request() req: any,
    @Query('branchId') branchId?: string,
    @Query('year') year?: string,
  ) {
    const normalizedBranchId = branchId?.trim() || undefined;
    const branchFilter = resolveBranchFilter(req, normalizedBranchId);

    let parsedYear: number | undefined;
    const rawYear = year?.trim();
    if (rawYear) {
      if (!/^\d{4}$/.test(rawYear)) {
        throw new BadRequestException('year must be a 4-digit integer');
      }
      parsedYear = Number(rawYear);
      if (parsedYear < 1900 || parsedYear > 2100) {
        throw new BadRequestException('year must be between 1900 and 2100');
      }
    }

    return this.coaBalancesService.getAccountBalances(
      id,
      branchFilter,
      parsedYear,
    );
  }
}
