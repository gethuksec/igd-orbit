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
import { PermissionsGuard } from '../../shared/guards/permissions.guard';
import { Permissions } from '../../shared/decorators/permissions.decorator';
import { UpdateCoaMappingsDto } from './dto/update-coa-mappings.dto';
import { CoaMappingsService } from './services/coa-mappings.service';

@Controller('coa-mappings')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class CoaMappingsController {
  constructor(private readonly coaMappingsService: CoaMappingsService) {}

  @Get()
  @Permissions('finance.coa.view', 'finance.*.view')
  async getMappings() {
    return this.coaMappingsService.getMappings();
  }

  @Put()
  @Permissions('finance.coa.edit', 'finance.coa.create')
  async updateMappings(
    @Body() dto: UpdateCoaMappingsDto,
    @Request() req: any,
  ) {
    return this.coaMappingsService.updateMappings(dto, req.user?.id);
  }

  @Post('reset')
  @Permissions('finance.coa.edit', 'finance.coa.create')
  async resetMappings(@Request() req: any) {
    return this.coaMappingsService.resetMappings(req.user?.id);
  }
}
