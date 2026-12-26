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
import { ShiftAssignmentsService } from './shift-assignments.service';
import { JwtAuthGuard } from '../../shared/guards/jwt-auth.guard';
import { PermissionsGuard } from '../../shared/guards/permissions.guard';
import { Permissions } from '../../shared/decorators';
import {
  CreateShiftAssignmentDto,
  UpdateShiftAssignmentDto,
  ListShiftAssignmentsDto,
} from './dto';

const ASSIGNMENT_PERMISSIONS = ['hr.shift.view', 'hr.*.view'] as const;

/**
 * Shift Assignments Controller — employee scheduling endpoints
 */
@Controller('shift-assignments')
@UseGuards(JwtAuthGuard)
export class ShiftAssignmentsController {
  constructor(private readonly svc: ShiftAssignmentsService) {}

  // Employee PWA (own schedule) reads this list as any authenticated user.
  @Get()
  async findAll(@Query() query: ListShiftAssignmentsDto) {
    try {
      return await this.svc.findAll(query);
    } catch (error) {
      console.error('Error in shiftAssignment.findAll:', error);
      throw error;
    }
  }

  @Get(':id')
  @UseGuards(PermissionsGuard)
  @Permissions(...ASSIGNMENT_PERMISSIONS)
  async findById(@Param('id') id: string) {
    return this.svc.findById(id);
  }

  @Post()
  @UseGuards(PermissionsGuard)
  @Permissions(...ASSIGNMENT_PERMISSIONS)
  @HttpCode(HttpStatus.CREATED)
  async create(@Body() dto: CreateShiftAssignmentDto) {
    return this.svc.create(dto);
  }

  @Put(':id')
  @UseGuards(PermissionsGuard)
  @Permissions(...ASSIGNMENT_PERMISSIONS)
  async update(@Param('id') id: string, @Body() dto: UpdateShiftAssignmentDto) {
    return this.svc.update(id, dto);
  }

  @Delete(':id')
  @UseGuards(PermissionsGuard)
  @Permissions(...ASSIGNMENT_PERMISSIONS)
  @HttpCode(HttpStatus.NO_CONTENT)
  async delete(@Param('id') id: string) {
    await this.svc.delete(id);
  }
}
