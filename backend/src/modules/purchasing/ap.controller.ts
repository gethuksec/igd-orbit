import {
  Body,
  Controller,
  Get,
  Param,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { JwtAuthGuard } from '../../shared/guards/jwt-auth.guard';
import { PermissionsGuard } from '../../shared/guards/permissions.guard';
import { Permissions } from '../../shared/decorators/permissions.decorator';
import { resolveBranchFilter } from '../../common/branch-access.util';
import { ApService } from './services/ap.service';
import { RecordApPaymentDto } from './dto/record-ap-payment.dto';

@Controller('purchasing/ap')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class ApController {
  constructor(private readonly apService: ApService) {}

  @Get()
  @Permissions('finance.ap.view', 'finance.*.view')
  async list(
    @Req() req: any,
    @Query('search') search?: string,
    @Query('status') status?: string,
    @Query('branchId') branchId?: string,
  ) {
    const branchFilter = resolveBranchFilter(req, branchId);
    return this.apService.list({ search, status, branchFilter });
  }

  @Post(':poId/payment')
  @Permissions('finance.ap.view', 'finance.*.view')
  async recordPayment(
    @Param('poId') poId: string,
    @Body() dto: RecordApPaymentDto,
    @Req() req: any,
  ) {
    const branchFilter = resolveBranchFilter(req);
    return this.apService.recordPayment(poId, dto, req.user.id, branchFilter);
  }
}
