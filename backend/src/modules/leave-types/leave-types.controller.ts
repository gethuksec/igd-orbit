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
import { LeaveTypesService } from './leave-types.service';
import { JwtAuthGuard } from '../../shared/guards/jwt-auth.guard';
import { PermissionsGuard } from '../../shared/guards/permissions.guard';
import { Permissions } from '../../shared/decorators';
import { CreateLeaveTypeDto, UpdateLeaveTypeDto, ListLeaveTypesDto } from './dto';

const LEAVE_TYPE_PERMISSIONS = [
  'hr.leave_type.view',
  'hr.leave.view',
  'hr.*.view',
] as const;

/**
 * Leave Types Controller (IGDERP-261)
 * HR master-data endpoints
 */
@Controller('leave-types')
@UseGuards(JwtAuthGuard)
export class LeaveTypesController {
  constructor(private readonly svc: LeaveTypesService) {}

  @Get()
  @UseGuards(PermissionsGuard)
  @Permissions(...LEAVE_TYPE_PERMISSIONS)
  async findAll(@Query() query: ListLeaveTypesDto) {
    try {
      return await this.svc.findAll(query);
    } catch (error) {
      console.error('Error in leaveType.findAll:', error);
      throw error;
    }
  }

  /**
   * Self-service lookup (IGDERP-308): active leave types for any
   * authenticated employee. No RolesGuard — payload is scoped to
   * active rows only. Declared before ':id' so 'active' is never
   * swallowed as an id param.
   */
  @Get('active')
  async findActiveOptions() {
    return this.svc.findActiveOptions();
  }

  @Get(':id')
  @UseGuards(PermissionsGuard)
  @Permissions(...LEAVE_TYPE_PERMISSIONS)
  async findById(@Param('id') id: string) {
    return this.svc.findById(id);
  }

  @Post()
  @UseGuards(PermissionsGuard)
  @Permissions(...LEAVE_TYPE_PERMISSIONS)
  @HttpCode(HttpStatus.CREATED)
  async create(@Body() dto: CreateLeaveTypeDto) {
    return this.svc.create(dto);
  }

  @Put(':id')
  @UseGuards(PermissionsGuard)
  @Permissions(...LEAVE_TYPE_PERMISSIONS)
  async update(@Param('id') id: string, @Body() dto: UpdateLeaveTypeDto) {
    return this.svc.update(id, dto);
  }

  @Delete(':id')
  @UseGuards(PermissionsGuard)
  @Permissions(...LEAVE_TYPE_PERMISSIONS)
  @HttpCode(HttpStatus.NO_CONTENT)
  async delete(@Param('id') id: string) {
    await this.svc.delete(id);
  }
}
