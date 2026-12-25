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
import { RolesGuard } from '../../shared/guards/roles.guard';
import { Roles } from '../../shared/decorators/roles.decorator';
import { FINANCE_ROLES } from '../finance/constants/coa-chart.constant';
import { ApService } from './services/ap.service';
import { RecordApPaymentDto } from './dto/record-ap-payment.dto';

@Controller('purchasing/ap')
@UseGuards(JwtAuthGuard, RolesGuard)
export class ApController {
  constructor(private readonly apService: ApService) {}

  @Get()
  @Roles(...FINANCE_ROLES.VIEW)
  async list(
    @Query('search') search?: string,
    @Query('status') status?: string,
    @Query('branchId') branchId?: string,
  ) {
    return this.apService.list({ search, status, branchId });
  }

  @Post(':poId/payment')
  @Roles(...FINANCE_ROLES.MANAGE, 'AO')
  async recordPayment(
    @Param('poId') poId: string,
    @Body() dto: RecordApPaymentDto,
    @Req() req: any,
  ) {
    return this.apService.recordPayment(poId, dto, req.user.id);
  }
}
