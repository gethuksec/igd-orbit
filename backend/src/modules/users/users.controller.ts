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
  ForbiddenException,
} from '@nestjs/common';
import { Request as ExpressRequest } from 'express';
import { UsersService } from './users.service';
import { JwtAuthGuard, PermissionsGuard } from '../../shared/guards';
import { Permissions } from '../../shared/decorators';
import { resolveBranchFilter } from '../../common/branch-access.util';
import { hasAnyUserPermission } from '../../shared/utils/permissions.util';
import {
  UpdateUserDto,
  ListUsersDto,
  AssignRoleDto,
} from './dto';

/**
 * Users Controller
 * Handles user management endpoints
 */
@Controller('users')
@UseGuards(JwtAuthGuard)
export class UsersController {
  constructor(private readonly usersService: UsersService) {}

  /**
   * List users with pagination and filters
   * GET /api/v1/users
   * Permissions: All authenticated users (filtered by branch if not admin)
   */
  @Get()
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @Permissions(
    'users.user.view',
    'users.*.view',
    'hr.employee.view',
    'hr.*.view',
  )
  async findAll(
    @Query() query: ListUsersDto,
    @Request() req: ExpressRequest & { user: any },
  ) {
    return this.usersService.findAll(query, req.user);
  }

  private async queryBranchScoped<T extends { id: string }>(
    req: ExpressRequest & { user: any },
    branchId: string | undefined,
    loader: (resolvedBranchId: string | undefined) => Promise<T[]>,
  ): Promise<T[]> {
    const branchFilter = resolveBranchFilter(req, branchId);
    if (branchFilter.all || branchFilter.branchId) {
      return loader(branchFilter.branchId);
    }
    const branchIds = branchFilter.branchIds ?? [];
    if (branchIds.length === 0) {
      throw new ForbiddenException('You do not have any branch access.');
    }
    if (branchIds.length === 1) {
      return loader(branchIds[0]);
    }
    const batches = await Promise.all(branchIds.map((id) => loader(id)));
    const byId = new Map<string, T>();
    for (const batch of batches) {
      for (const row of batch) {
        byId.set(row.id, row);
      }
    }
    return [...byId.values()];
  }

  /**
   * List technicians (users with TC role)
   * GET /api/v1/users/technicians?branchId=X
   */
  @Get('technicians')
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @Permissions(
    'action.service.smart_repair.create',
    'action.service.smart_repair.work',
    'action.service.smart_repair.queue_all',
    'service.order.view',
    'action.pos.create',
    'action.pos.edit',
    'users.user.view',
    'hr.employee.view',
  )
  async findTechnicians(
    @Request() req: ExpressRequest & { user: any },
    @Query('branchId') branchId?: string,
    @Query('search') search?: string,
  ) {
    return this.queryBranchScoped(req, branchId, (resolvedBranchId) =>
      this.usersService.findTechnicians({
        branchId: resolvedBranchId,
        search,
      }),
    );
  }

  /**
   * IGDERP-393: staff picker — PoS Sales (usage=pos) and Smart Repair
   * Recipient (usage=sr). Eligibility via jabatan flags.
   * GET /api/v1/users/staff-picker?branchId=X&usage=pos|sr
   */
  @Get('staff-picker')
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @Permissions(
    'action.service.smart_repair.create',
    'action.service.smart_repair.work',
    'action.service.smart_repair.queue_all',
    'service.order.view',
    'action.pos.create',
    'action.pos.edit',
    'users.user.view',
    'hr.employee.view',
  )
  async findStaff(
    @Request() req: ExpressRequest & { user: any },
    @Query('branchId') branchId?: string,
    @Query('usage') usage?: 'pos' | 'sr',
    @Query('search') search?: string,
  ) {
    return this.queryBranchScoped(req, branchId, (resolvedBranchId) =>
      this.usersService.findStaff({
        branchId: resolvedBranchId,
        usage: usage === 'sr' ? 'sr' : 'pos',
        search,
      }),
    );
  }

  /**
   * Get user detail with roles
   * GET /api/v1/users/:id
   * Permissions: All authenticated users (own profile or admin)
   */
  @Get(':id')
  async findById(
    @Param('id') id: string,
    @Request() req: ExpressRequest & { user: any },
  ) {
    if (
      id !== req.user.id &&
      !hasAnyUserPermission(req.user, [
        'users.user.view',
        'users.*.view',
        'hr.employee.view',
        'hr.*.view',
      ])
    ) {
      throw new ForbiddenException('Access denied to this user');
    }
    return this.usersService.findById(id, req.user);
  }

  /**
   * Update user
   * PUT /api/v1/users/:id
   * Permissions: Self (limited fields) or users.user.edit, hr.employee.edit
   */
  @Put(':id')
  async update(
    @Param('id') id: string,
    @Body() updateUserDto: UpdateUserDto,
    @Request() req: ExpressRequest & { user: any },
  ) {
    // Allow self-update for limited fields without edit permission
    const isSelf = id === req.user.id;
    const canEdit = hasAnyUserPermission(req.user, [
      'users.user.edit',
      'hr.employee.edit',
    ]);

    if (!isSelf && !canEdit) {
      throw new ForbiddenException('Access denied');
    }

    if (isSelf && !canEdit) {
      // Self-update: only allow basic fields
      const filteredDto: UpdateUserDto = {};

      if (updateUserDto.fullName !== undefined) {
        filteredDto.fullName = updateUserDto.fullName;
      }
      if (updateUserDto.phone !== undefined) {
        filteredDto.phone = updateUserDto.phone;
      }

      if (Object.keys(filteredDto).length === 0) {
        throw new Error('No allowed fields to update');
      }

      return this.usersService.update(id, filteredDto, req.user.id);
    }

    return this.usersService.update(id, updateUserDto, req.user.id);
  }

  /**
   * Soft delete user
   * DELETE /api/v1/users/:id
   * Permissions: users.user.deactivate, hr.employee.deactivate
   */
  @Delete(':id')
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @Permissions('users.user.deactivate', 'hr.employee.deactivate')
  @HttpCode(HttpStatus.NO_CONTENT)
  async delete(
    @Param('id') id: string,
    @Request() req: ExpressRequest & { user: any },
  ) {
    await this.usersService.softDelete(id, req.user.id);
  }

  /**
   * Assign role to user
   * POST /api/v1/users/:id/roles
   * Permissions: users.user.edit
   */
  @Post(':id/roles')
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @Permissions('users.user.edit')
  @HttpCode(HttpStatus.OK)
  async assignRole(
    @Param('id') userId: string,
    @Body() assignRoleDto: AssignRoleDto,
    @Request() req: ExpressRequest & { user: any },
  ) {
    return this.usersService.assignRole(userId, assignRoleDto, req.user.id);
  }

  /**
   * Remove role from user
   * DELETE /api/v1/users/:id/roles/:roleId
   * Permissions: users.user.edit
   */
  @Delete(':id/roles/:roleId')
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @Permissions('users.user.edit')
  @HttpCode(HttpStatus.NO_CONTENT)
  async removeRole(
    @Param('id') userId: string,
    @Param('roleId') roleId: string,
    @Request() req: ExpressRequest & { user: any },
  ) {
    await this.usersService.removeRole(userId, roleId, req.user.id);
  }

  /**
   * Reactivate a banned user
   * POST /api/v1/users/:id/reactivate
   * Permissions: users.user.edit, users.user.deactivate
   */
  @Post(':id/reactivate')
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @Permissions('users.user.edit', 'users.user.deactivate')
  @HttpCode(HttpStatus.OK)
  async reactivate(
    @Param('id') id: string,
    @Request() req: ExpressRequest & { user: any },
  ) {
    return this.usersService.reactivate(id, req.user.id);
  }

  /**
   * Get user's effective permissions
   * GET /api/v1/users/:id/permissions
   * Permissions: All authenticated users (own permissions or admin)
   */
  @Get(':id/permissions')
  async getUserPermissions(
    @Param('id') id: string,
    @Request() req: ExpressRequest & { user: any },
  ) {
    // Allow users to view their own permissions
    if (
      id !== req.user.id &&
      !hasAnyUserPermission(req.user, [
        'users.user.view',
        'users.user.edit',
        'roles.role.view',
      ])
    ) {
      throw new ForbiddenException(
        'Access denied. You can only view your own permissions',
      );
    }

    const permissions = await this.usersService.getUserPermissions(id);
    return { permissions };
  }
}
