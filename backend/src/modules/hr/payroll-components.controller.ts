import {
  Controller,
  Get,
  Post,
  Put,
  Delete,
  Body,
  Param,
  Query,
  UseGuards,
  HttpCode,
  HttpStatus,
} from '@nestjs/common';
import { PayrollComponentsService } from './services/payroll-components.service';
import { JwtAuthGuard } from '../../shared/guards/jwt-auth.guard';
import { PermissionsGuard } from '../../shared/guards/permissions.guard';
import { Permissions } from '../../shared/decorators';
import { CreatePayrollComponentDto } from './dto/create-payroll-component.dto';
import { UpdatePayrollComponentDto } from './dto/update-payroll-component.dto';
import { ListPayrollComponentsDto } from './dto/list-payroll-components.dto';

/**
 * Payroll Components Controller (IGDERP-284)
 * Income/deduction master behind the create-period checklist.
 */
const PAYROLL_COMPONENT_PERMISSIONS = [
  'hr.payroll_component.view',
  'hr.payroll.view',
  'hr.*.view',
] as const;

@Controller('payroll-components')
@UseGuards(JwtAuthGuard)
export class PayrollComponentsController {
  constructor(private readonly svc: PayrollComponentsService) {}

  @Get()
  @UseGuards(PermissionsGuard)
  @Permissions(...PAYROLL_COMPONENT_PERMISSIONS)
  async findAll(@Query() query: ListPayrollComponentsDto) {
    return this.svc.findAll(query);
  }

  @Get(':id')
  @UseGuards(PermissionsGuard)
  @Permissions(...PAYROLL_COMPONENT_PERMISSIONS)
  async findById(@Param('id') id: string) {
    return this.svc.findById(id);
  }

  @Post()
  @UseGuards(PermissionsGuard)
  @Permissions(...PAYROLL_COMPONENT_PERMISSIONS)
  @HttpCode(HttpStatus.CREATED)
  async create(@Body() dto: CreatePayrollComponentDto) {
    return this.svc.create(dto);
  }

  @Put(':id')
  @UseGuards(PermissionsGuard)
  @Permissions(...PAYROLL_COMPONENT_PERMISSIONS)
  async update(@Param('id') id: string, @Body() dto: UpdatePayrollComponentDto) {
    return this.svc.update(id, dto);
  }

  @Delete(':id')
  @UseGuards(PermissionsGuard)
  @Permissions(...PAYROLL_COMPONENT_PERMISSIONS)
  @HttpCode(HttpStatus.NO_CONTENT)
  async remove(@Param('id') id: string) {
    await this.svc.remove(id);
  }
}
