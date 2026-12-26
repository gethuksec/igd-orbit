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
  Request,
  HttpCode,
  HttpStatus,
  ParseUUIDPipe,
} from '@nestjs/common';
import { Request as ExpressRequest } from 'express';
import { RolesService } from './roles.service';
import { JwtAuthGuard } from '../../shared/guards/jwt-auth.guard';
import { PermissionsGuard } from '../../shared/guards/permissions.guard';
import { Permissions } from '../../shared/decorators';
import {
  CreateRoleDto,
  UpdateRoleDto,
  CloneRoleDto,
} from './dto';

const ROLE_READ_PERMISSIONS = [
  'roles.role.view',
  'roles.*.view',
  'users.user.view',
  'users.user.create',
  'users.user.edit',
  'hr.contract.view',
  'hr.employee.create',
] as const;

/**
 * Roles Controller
 * Handles role management endpoints
 */
@Controller('roles')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class RolesController {
  constructor(private readonly rolesService: RolesService) {}

  /**
   * List all roles
   * GET /api/v1/roles
   * Read widened (IGDERP-261): HR master forms need the role list for the
   * approver dropdown (OWNER + HR staff), writes stay role-permission gated.
   */
  @Get()
  @Permissions(...ROLE_READ_PERMISSIONS)
  async findAll(@Query() query: any) {
    return this.rolesService.findAll(query);
  }

  /**
   * Get role by ID
   * GET /api/v1/roles/:id
   */
  @Get(':id')
  @Permissions(...ROLE_READ_PERMISSIONS)
  async findById(@Param('id', ParseUUIDPipe) id: string) {
    return this.rolesService.findById(id);
  }

  /**
   * Create new role
   * POST /api/v1/roles
   */
  @Post()
  @Permissions('roles.role.create')
  @HttpCode(HttpStatus.CREATED)
  async create(
    @Body() createRoleDto: CreateRoleDto,
    @Request() req: ExpressRequest & { user: any },
  ) {
    return this.rolesService.create(createRoleDto, req.user.id);
  }

  /**
   * Update role
   * PUT /api/v1/roles/:id
   */
  @Put(':id')
  @Permissions('roles.role.edit')
  async update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() updateRoleDto: UpdateRoleDto,
    @Request() req: ExpressRequest & { user: any },
  ) {
    return this.rolesService.update(id, updateRoleDto, req.user.id, req.user);
  }

  /**
   * Soft delete role
   * DELETE /api/v1/roles/:id
   */
  @Delete(':id')
  @Permissions('roles.role.delete')
  @HttpCode(HttpStatus.NO_CONTENT)
  async delete(
    @Param('id', ParseUUIDPipe) id: string,
    @Request() req: ExpressRequest & { user: any },
  ) {
    await this.rolesService.softDelete(id, req.user.id, req.user);
  }

  /**
   * Clone role
   * POST /api/v1/roles/:id/clone
   */
  @Post(':id/clone')
  @Permissions('roles.role.create')
  @HttpCode(HttpStatus.CREATED)
  async cloneRole(
    @Param('id', ParseUUIDPipe) roleId: string,
    @Body() cloneRoleDto: CloneRoleDto,
    @Request() req: ExpressRequest & { user: any },
  ) {
    return this.rolesService.cloneRole(roleId, cloneRoleDto, req.user.id);
  }
}
