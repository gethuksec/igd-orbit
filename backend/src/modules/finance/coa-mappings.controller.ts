import {
  Body,
  Controller,
  Get,
  Post,
  Put,
  Request,
  UseGuards,
} from '@nestjs/common';
import { JwtAuthGuard } from '../../shared/guards/jwt-auth.guard';
import { RolesGuard } from '../../shared/guards/roles.guard';
import { Roles } from '../../shared/decorators/roles.decorator';
import { FINANCE_ROLES } from './constants/coa-chart.constant';
import { UpdateCoaMappingsDto } from './dto/update-coa-mappings.dto';
import { CoaMappingsService } from './services/coa-mappings.service';

@Controller('coa-mappings')
@UseGuards(JwtAuthGuard, RolesGuard)
export class CoaMappingsController {
  constructor(private readonly coaMappingsService: CoaMappingsService) {}

  @Get()
  @Roles(...FINANCE_ROLES.VIEW)
  async getMappings() {
    return this.coaMappingsService.getMappings();
  }

  @Put()
  @Roles(...FINANCE_ROLES.MANAGE)
  async updateMappings(
    @Body() dto: UpdateCoaMappingsDto,
    @Request() req: any,
  ) {
    return this.coaMappingsService.updateMappings(dto, req.user?.id);
  }

  @Post('reset')
  @Roles(...FINANCE_ROLES.MANAGE)
  async resetMappings(@Request() req: any) {
    return this.coaMappingsService.resetMappings(req.user?.id);
  }
}
