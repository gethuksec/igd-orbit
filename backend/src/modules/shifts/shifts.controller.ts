import {
  Controller,
  Get,
  Post,
  Put,
  Delete,
  BadRequestException,
  Body,
  Param,
  Query,
  UseGuards,
  HttpCode,
  HttpStatus,
} from '@nestjs/common';
import { ShiftsService } from './shifts.service';
import { JwtAuthGuard } from '../../shared/guards/jwt-auth.guard';
import { PermissionsGuard } from '../../shared/guards/permissions.guard';
import { Permissions } from '../../shared/decorators';
import { CreateShiftDto, UpdateShiftDto, ListShiftsDto, UpsertShiftSettingDto } from './dto';

const SHIFT_PERMISSIONS = [
  'hr.shift_master.view',
  'hr.shift.view',
  'hr.*.view',
] as const;

/**
 * Shifts Controller — work-schedule master-data endpoints
 */
@Controller('shifts')
@UseGuards(JwtAuthGuard)
export class ShiftsController {
  constructor(private readonly svc: ShiftsService) {}

  @Get()
  @UseGuards(PermissionsGuard)
  @Permissions(...SHIFT_PERMISSIONS)
  async findAll(@Query() query: ListShiftsDto) {
    try {
      return await this.svc.findAll(query);
    } catch (error) {
      console.error('Error in shift.findAll:', error);
      throw error;
    }
  }

  // ---------- IGDERP-265 gaps: static routes BEFORE ':id' ----------

  @Get('settings/current')
  @UseGuards(PermissionsGuard)
  @Permissions(...SHIFT_PERMISSIONS)
  async getSetting() {
    return this.svc.getSetting();
  }

  @Get('current')
  @UseGuards(PermissionsGuard)
  @Permissions(...SHIFT_PERMISSIONS)
  async resolveCurrent(@Query('employeeId') employeeId: string, @Query('date') date: string) {
    if (!employeeId || !date) {
      throw new BadRequestException('employeeId and date (YYYY-MM-DD) are required');
    }
    return this.svc.resolveShiftForDate(employeeId, date);
  }

  @Get(':id')
  @UseGuards(PermissionsGuard)
  @Permissions(...SHIFT_PERMISSIONS)
  async findById(@Param('id') id: string) {
    return this.svc.findById(id);
  }

  @Post()
  @UseGuards(PermissionsGuard)
  @Permissions(...SHIFT_PERMISSIONS)
  @HttpCode(HttpStatus.CREATED)
  async create(@Body() dto: CreateShiftDto) {
    return this.svc.create(dto);
  }

  @Put(':id')
  @UseGuards(PermissionsGuard)
  @Permissions(...SHIFT_PERMISSIONS)
  async update(@Param('id') id: string, @Body() dto: UpdateShiftDto) {
    return this.svc.update(id, dto);
  }

  @Delete(':id')
  @UseGuards(PermissionsGuard)
  @Permissions(...SHIFT_PERMISSIONS)
  @HttpCode(HttpStatus.NO_CONTENT)
  async delete(@Param('id') id: string) {
    await this.svc.delete(id);
  }

  // ---------- IGDERP-265 gaps: roster window setting ----------

  @Put('settings')
  @UseGuards(PermissionsGuard)
  @Permissions(...SHIFT_PERMISSIONS)
  async upsertSetting(@Body() dto: UpsertShiftSettingDto) {
    return this.svc.upsertSetting(dto);
  }
}
