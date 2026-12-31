import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { Public } from '../../shared/decorators/public.decorator';
import { IntakeRateLimitGuard } from '../stock-requests/guards/intake-rate-limit.guard';
import { CustomerIntakeService } from './customer-intake.service';
import { SubmitCustomerIntakeDto } from './dto/submit-customer-intake.dto';

@Public()
@Controller('customer-intake')
export class CustomerIntakeController {
  constructor(private readonly customerIntakeService: CustomerIntakeService) {}

  @Get(':token')
  @UseGuards(new IntakeRateLimitGuard(120, 60_000))
  async getContext(@Param('token') token: string) {
    return this.customerIntakeService.getContext(token);
  }

  @Get(':token/wilayah/provinces')
  @UseGuards(new IntakeRateLimitGuard(120, 60_000))
  async listProvinces(@Param('token') token: string) {
    return this.customerIntakeService.listProvinces(token);
  }

  @Get(':token/wilayah/regencies')
  @UseGuards(new IntakeRateLimitGuard(120, 60_000))
  async listRegencies(
    @Param('token') token: string,
    @Query('provinceCode') provinceCode?: string,
  ) {
    return this.customerIntakeService.listRegencies(token, provinceCode || '');
  }

  @Get(':token/wilayah/districts')
  @UseGuards(new IntakeRateLimitGuard(120, 60_000))
  async listDistricts(
    @Param('token') token: string,
    @Query('regencyCode') regencyCode?: string,
  ) {
    return this.customerIntakeService.listDistricts(token, regencyCode || '');
  }

  @Post(':token')
  @HttpCode(HttpStatus.CREATED)
  @UseGuards(new IntakeRateLimitGuard(15, 10 * 60_000))
  async submit(
    @Param('token') token: string,
    @Body() dto: SubmitCustomerIntakeDto,
  ) {
    return this.customerIntakeService.submit(token, dto);
  }
}
