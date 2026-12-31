import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ForbiddenException,
  ConflictException,
} from '@nestjs/common';
import { PrismaService } from '../../shared/services';
import { outletOnlyWhere } from '../../shared/utils/outlet-scope';
import { isGlobalBranchUser } from '../../common/branch-access.util';
import { buildPerWordSearch } from '../../shared/services/search.utils';
import { buildStaffPickerWhere } from '../pos/pos-staff-eligibility';
import { PasswordService } from '../../shared/services';
import {
  UpdateUserDto,
  ListUsersDto,
  AssignRoleDto,
} from './dto';
import {
  UserTransformer,
  TransformedUser,
} from './transformers/user.transformer';
import { Prisma } from '@prisma/client';
import { Decimal } from '@prisma/client/runtime/library';
import Redis from 'ioredis';
import { Inject } from '@nestjs/common';
import {
  bumpPermissionVersion,
  computeEffectivePermissions,
  isPermissionWithinDefaults,
  GRANTABLE_PERMISSIONS,
} from '../../shared/utils/permissions.util';

/**
 * Users Service
 * Handles user management operations
 */
@Injectable()
export class UsersService {
  constructor(
    private prisma: PrismaService,
    private passwordService: PasswordService,
    @Inject('REDIS_CLIENT') private readonly redis: Redis,
  ) {}

  /**
   * Find technicians (jabatan showOnTechnicianPicker OR TC-role fallback even
   * when the user has an employee row), optionally filtered by branch
   * @param options - { branchId?, search? }
   * @returns List of technician users (id, fullName, email, phone, nip)
   */
  async findTechnicians(options: { branchId?: string; search?: string } = {}) {
    const { branchId, search } = options;
    const outletFilter = branchId ? { branchId } : {};

    const where: Prisma.UserWhereInput = {
      isActive: true,
      deletedAt: null,
      userBranches: { some: { ...outletFilter } },
      OR: [
        { employee: { position: { showOnTechnicianPicker: true } } },
        {
          userBranches: { some: { role: { code: 'TC' }, ...outletFilter } },
        },
      ],
    };

    if (search) {
      where.AND = buildPerWordSearch(search, [
        'fullName',
        'email',
        'phone',
      ]);
    }

    const users = await this.prisma.user.findMany({
      where,
      orderBy: { fullName: 'asc' },
      include: {
        employee: {
          select: {
            nip: true,
            positionId: true,
            position: { select: { name: true } },
          },
        },
      },
    });

    return users.map((u) => ({
      id: u.id,
      fullName: u.fullName,
      email: u.email,
      phone: u.phone,
      nip: u.employee?.nip ?? null,
      position: (u.employee as any)?.position?.name ?? null,
    }));
  }

  /**
   * IGDERP-393: staff picker for PoS Sales (usage 'pos') and Smart Repair
   * Recipient (usage 'sr'). Eligibility comes from the jabatan flags
   * (Position.showOnPosPicker / showOnSrPicker, client Q2); users without an
   * employee row fall back to the legacy role.showOnPos trigger.
   */
  async findStaff(options: { branchId?: string; usage?: 'pos' | 'sr'; search?: string } = {}) {
    const { branchId, usage, search } = options;
    const flagKey = usage === 'sr' ? 'showOnSrPicker' : 'showOnPosPicker';
    const outletFilter = branchId ? { branchId } : {};

    const where: Prisma.UserWhereInput = {
      isActive: true,
      deletedAt: null,
      ...buildStaffPickerWhere(flagKey, outletFilter),
    };

    if (search) {
      where.AND = [
        {
          OR: [
            { fullName: { contains: search, mode: 'insensitive' } },
            { email: { contains: search, mode: 'insensitive' } },
            { phone: { contains: search } },
          ],
        },
      ];
    }

    const users = await this.prisma.user.findMany({
      where,
      orderBy: { fullName: 'asc' },
      include: {
        employee: {
          select: {
            nip: true,
            positionId: true,
            position: { select: { name: true } },
          },
        },
      },
    });

    return users.map((u) => ({
      id: u.id,
      fullName: u.fullName,
      email: u.email,
      phone: u.phone,
      nip: u.employee?.nip ?? null,
      position: (u.employee as any)?.position?.name ?? null,
    }));
  }

  /**
   * Find all users with pagination and filters
   * @param query - Query parameters (pagination, search, filters)
   * @param currentUser - Current user for permission checks
   * @returns Paginated list of users
   */
  async findAll(query: ListUsersDto, currentUser: any) {
    const {
      page = 1,
      limit = 10,
      search,
      'filter[role]': filterRole,
      'filter[branch]': filterBranch,
      'filter[status]': filterStatus = 'active',
      sort = 'createdAt',
      order = 'desc',
    } = query;

    // Ensure page and limit are numbers (fallback if transform didn't work)
    const pageNum = typeof page === 'string' ? parseInt(page, 10) : page || 1;
    const limitNum = typeof limit === 'string' ? parseInt(limit, 10) : limit || 20;

    const skip = (pageNum - 1) * limitNum;
    const where: Prisma.UserWhereInput = {
      deletedAt: null,
    };
    if (filterStatus === 'active') {
      where.isActive = true;
    } else if (filterStatus === 'inactive') {
      where.isActive = false;
    }

    // Search filter - per-word AND search across fields
    if (search) {
      where.AND = buildPerWordSearch(search, [
        'email',
        'username',
        'fullName',
      ]);
    }

    // Role filter
    if (filterRole) {
      const role = await this.prisma.role.findFirst({
        where: { code: filterRole, deletedAt: null },
      });
      if (role) {
        where.userBranches = {
          some: {
            roleId: role.id,
          },
        };
      }
    }

    // Branch filter
    if (filterBranch) {
      where.userBranches = {
        ...where.userBranches,
        some: {
          branchId: filterBranch,
        },
      };
    }

    // Branch access restriction (non-global users) — fail closed when the
    // caller has no active contract branch.
    if (!isGlobalBranchUser(currentUser)) {
      const branchIds = currentUser?.branchIds;
      if (!Array.isArray(branchIds) || branchIds.length === 0) {
        return {
          data: [],
          meta: {
            total: 0,
            page: pageNum,
            limit: limitNum,
            totalPages: 0,
          },
        };
      }
      const existingSome = (where.userBranches as any)?.some ?? {};
      where.userBranches = {
        ...where.userBranches,
        some: {
          ...existingSome,
          branchId: { in: branchIds },
        },
      };
    }

    const [users, total] = await Promise.all([
      this.prisma.user.findMany({
        where,
        skip,
        take: limitNum,
        orderBy: { [sort]: order },
        include: {
          userBranches: {
                        include: {
              role: true,
              branch: {
                select: {
                  id: true,
                  code: true,
                  name: true,
                },
              },
            },
          },
          employee: {
            include: {
              branch: {
                select: {
                  id: true,
                  code: true,
                  name: true,
                },
              },
              department: {
                select: {
                  id: true,
                  name: true,
                },
              },
              division: {
                select: {
                  id: true,
                  code: true,
                  name: true,
                },
              },
              position: {
                select: {
                  id: true,
                  code: true,
                  name: true,
                  rank: true,
                  minSalary: true,
                  positionGrades: {
                    where: { isActive: true },
                    select: {
                      isActive: true,
                      grade: { select: { id: true, code: true, name: true, rank: true } },
                    },
                  },
                },
              },
              contracts: {
                where: { status: 'active' },
                take: 1,
                select: {
                  grade: { select: { id: true, code: true, name: true, rank: true } },
                },
              },
            },
          },
        },
      }),
      this.prisma.user.count({ where }),
    ]);

    return {
      data: UserTransformer.transformMany(users),
      meta: {
        total,
        page: pageNum,
        limit: limitNum,
        totalPages: Math.ceil(total / limitNum),
      },
    };
  }

  /**
   * Find user by ID with relations
   * @param id - User ID
   * @param currentUser - Current user for permission checks
   * @returns User detail
   */
  async findById(id: string, currentUser: any): Promise<TransformedUser> {
    const user = await this.prisma.user.findUnique({
      where: { id, deletedAt: null },
      include: {
        userBranches: {
          include: {
            role: true,
            branch: {
              select: {
                id: true,
                code: true,
                name: true,
              },
            },
          },
        },
        employee: {
          include: {
            branch: {
              select: {
                id: true,
                code: true,
                name: true,
              },
            },
            department: {
              select: {
                id: true,
                name: true,
              },
            },
            division: {
              select: {
                id: true,
                code: true,
                name: true,
              },
            },
            position: {
              select: {
                id: true,
                code: true,
                name: true,
                rank: true,
                minSalary: true,
                positionGrades: {
                  where: { isActive: true },
                  select: {
                    isActive: true,
                    grade: { select: { id: true, code: true, name: true, rank: true } },
                  },
                },
              },
            },
            contracts: {
              where: { status: 'active' },
              take: 1,
              select: {
                grade: { select: { id: true, code: true, name: true, rank: true } },
              },
            },
          },
        },
      },
    });

    if (!user || user.deletedAt) {
      throw new NotFoundException('User not found');
    }

    // Permission check: non-global users can only view users in their active
    // contract branches (fail closed when the caller has no branch scope).
    if (!isGlobalBranchUser(currentUser)) {
      const branchIds = currentUser?.branchIds;
      if (!Array.isArray(branchIds) || branchIds.length === 0) {
        if (currentUser.id !== id) {
          throw new ForbiddenException('Access denied to this user');
        }
      } else {
        const userBranchIds = user.userBranches
          .map((ur) => ur.branchId)
          .filter((id): id is string => id !== null);

        const hasAccess = userBranchIds.some((bid) =>
          branchIds.includes(bid),
        );

        if (!hasAccess && currentUser.id !== id) {
          throw new ForbiddenException('Access denied to this user');
        }
      }
    }

    return UserTransformer.transform(user);
  }

  /**
   * Find user by email
   * @param email - User email
   * @returns User or null
   */
  async findByEmail(email: string) {
    return this.prisma.user.findFirst({
      where: { email, deletedAt: null },
      include: {
        userBranches: {
          include: {
            role: true,
          },
        },
      },
    });
  }

    /**
   * Update user
   * @param id - User ID
   * @param updateUserDto - User update data
   * @param _updatedBy - User ID who updated this user (for audit trail)
   * @returns Updated user
   */
  async update(
    id: string,
    updateUserDto: UpdateUserDto,
    _updatedBy: string,
  ): Promise<TransformedUser> {
    const user = await this.prisma.user.findUnique({
      where: { id, deletedAt: null },
    });

    if (!user || user.deletedAt) {
      throw new NotFoundException('User not found');
    }

    // Check email uniqueness (if updating email)
    if (updateUserDto.email && updateUserDto.email !== user.email) {
      const existingEmail = await this.prisma.user.findFirst({
        where: { email: updateUserDto.email, deletedAt: null },
      });

      if (existingEmail) {
        throw new ConflictException('Email already registered');
      }
    }

    // Check username uniqueness (if updating username)
    if (updateUserDto.username && updateUserDto.username !== user.username) {
      const existingUsername = await this.prisma.user.findFirst({
        where: { username: updateUserDto.username, deletedAt: null },
      });

      if (existingUsername) {
        throw new ConflictException('Username already taken');
      }
    }

    // Hash password if provided
    let passwordHash = user.passwordHash;
    if (updateUserDto.password) {
      const passwordValidation = this.passwordService.validatePasswordStrength(
        updateUserDto.password,
      );
      if (!passwordValidation.isValid) {
        throw new BadRequestException(passwordValidation.error);
      }
      passwordHash = await this.passwordService.hashPassword(
        updateUserDto.password,
      );
    }

    // Update user
    const updatedUser = await this.prisma.user.update({
      where: { id },
      data: {
        email: updateUserDto.email,
        username: updateUserDto.username,
        passwordHash,
        fullName: updateUserDto.fullName,
        phone: updateUserDto.phone,
        isActive: updateUserDto.isActive,
        canChangePassword: updateUserDto.canChangePassword,
      },
      include: {
        employee: {
          include: {
            branch: {
              select: {
                id: true,
                code: true,
                name: true,
              },
            },
            department: {
              select: {
                id: true,
                name: true,
              },
            },
            division: {
              select: {
                id: true,
                code: true,
                name: true,
              },
            },
            position: {
              select: {
                id: true,
                code: true,
                name: true,
                rank: true,
                minSalary: true,
                positionGrades: {
                  where: { isActive: true },
                  select: {
                    isActive: true,
                    grade: { select: { id: true, code: true, name: true, rank: true } },
                  },
                },
              },
            },
            contracts: {
              where: { status: 'active' },
              take: 1,
              select: {
                grade: { select: { id: true, code: true, name: true, rank: true } },
              },
            },
          },
        },
        userBranches: {
          include: {
            role: true,
            branch: {
              select: {
                id: true,
                code: true,
                name: true,
              },
            },
          },
        },
      },
    });

    // Update employee data if provided
    if (updatedUser.employee) {
      const employeeUpdateData: any = {};
      if (updateUserDto.nip !== undefined) {
        // NIP optional: empty clears it back to null (filled later), provided
        // values stay unique across employees.
        const nip = updateUserDto.nip?.trim() || null;
        if (nip) {
          const dup = await this.prisma.employee.findUnique({ where: { nip } });
          if (dup && dup.id !== updatedUser.employee.id) {
            throw new ConflictException('NIP sudah dipakai karyawan lain');
          }
        }
        employeeUpdateData.nip = nip;
      }
      if (updateUserDto.branchId !== undefined)
        employeeUpdateData.branchId = updateUserDto.branchId || null;
      if (updateUserDto.departmentId !== undefined)
        employeeUpdateData.departmentId = updateUserDto.departmentId || null;
      if (updateUserDto.divisionId !== undefined)
        employeeUpdateData.divisionId = updateUserDto.divisionId || null;
      if (updateUserDto.positionId !== undefined)
        employeeUpdateData.positionId = updateUserDto.positionId || null;
      if (updateUserDto.hireDate !== undefined)
        employeeUpdateData.hireDate = updateUserDto.hireDate
          ? new Date(updateUserDto.hireDate)
          : null;
      if (updateUserDto.employmentType !== undefined) {
        // IGDERP-352: FE sends Indonesian codes (PKWT/PKWTT); canonical DB
        // values are full-time/part-time/contract. Normalize on write.
        const empTypeMap: Record<string, string> = {
          PKWT: 'contract',
          PKWTT: 'full-time',
        };
        employeeUpdateData.employmentType =
          empTypeMap[updateUserDto.employmentType] ?? updateUserDto.employmentType;
      }
      if (updateUserDto.basicSalary !== undefined)
        employeeUpdateData.basicSalary =
          updateUserDto.basicSalary !== null
            ? new Decimal(updateUserDto.basicSalary)
            : null;
      if (updateUserDto.hourlyRate !== undefined)
        employeeUpdateData.hourlyRate =
          updateUserDto.hourlyRate !== null
            ? new Decimal(updateUserDto.hourlyRate)
            : null;
      if (updateUserDto.bankAccount !== undefined)
        employeeUpdateData.bankAccount = updateUserDto.bankAccount;
      if (updateUserDto.bankName !== undefined)
        employeeUpdateData.bankName = updateUserDto.bankName;
      if (updateUserDto.taxId !== undefined)
        employeeUpdateData.taxId = updateUserDto.taxId;
      if (updateUserDto.bpjsNumber !== undefined)
        employeeUpdateData.bpjsNumber = updateUserDto.bpjsNumber;
      if (updateUserDto.isActive !== undefined)
        employeeUpdateData.isActive = updateUserDto.isActive;

      // Validate division/position refs (IGDERP-277) — avoid raw FK violations
      if (employeeUpdateData.divisionId) {
        const division = await this.prisma.division.findUnique({
          where: { id: employeeUpdateData.divisionId },
        });
        if (!division || !division.isActive) {
          throw new BadRequestException('Division not found or inactive');
        }
      }
      if (employeeUpdateData.positionId) {
        const position = await this.prisma.position.findUnique({
          where: { id: employeeUpdateData.positionId },
        });
        if (!position || !position.isActive) {
          throw new BadRequestException('Position not found or inactive');
        }
      }

      if (Object.keys(employeeUpdateData).length > 0) {
        await this.prisma.employee.update({
          where: { id: updatedUser.employee.id },
          data: employeeUpdateData,
        });
      }
    }

    // Fetch updated user with employee data
    const finalUser = await this.prisma.user.findUnique({
      where: { id },
      include: {
        employee: {
          include: {
            branch: {
              select: {
                id: true,
                code: true,
                name: true,
              },
            },
            department: {
              select: {
                id: true,
                name: true,
              },
            },
            division: {
              select: {
                id: true,
                code: true,
                name: true,
              },
            },
            position: {
              select: {
                id: true,
                code: true,
                name: true,
                rank: true,
                minSalary: true,
                positionGrades: {
                  where: { isActive: true },
                  select: {
                    isActive: true,
                    grade: { select: { id: true, code: true, name: true, rank: true } },
                  },
                },
              },
            },
            contracts: {
              where: { status: 'active' },
              take: 1,
              select: {
                grade: { select: { id: true, code: true, name: true, rank: true } },
              },
            },
          },
        },
        userBranches: {
          include: {
            role: true,
            branch: {
              select: {
                id: true,
                code: true,
                name: true,
              },
            },
          },
        },
      },
    });

    // D-PERM: invalidate user's JWTs if active-state or password changed
    if (
      updateUserDto.isActive !== undefined ||
      updateUserDto.password !== undefined
    ) {
      await bumpPermissionVersion(this.redis, id);
    }

    return UserTransformer.transform(finalUser!);
  }

  /**
   * Soft delete user
   * @param id - User ID
   * @param _deletedBy - User ID who deleted this user (for audit trail)
   */
  async softDelete(id: string, _deletedBy: string): Promise<void> {
    const user = await this.prisma.user.findUnique({
      where: { id, deletedAt: null },
    });

    if (!user || user.deletedAt) {
      throw new NotFoundException('User not found');
    }

    // Check if user has active sessions (check Redis for refresh tokens)
    // For now, we'll just check if user is active
    if (user.isActive) {
      // In production, check Redis for active refresh tokens
      // const refreshTokenKey = `refresh_token:${id}`;
      // const hasActiveSession = await this.redis.exists(refreshTokenKey);
      // if (hasActiveSession) {
      //   throw new BadRequestException('Cannot delete user with active sessions');
      // }
    }

    // Soft delete
    await this.prisma.user.update({
      where: { id },
      data: {
        deletedAt: new Date(),
        isActive: false,
      },
    });

    // D-PERM: invalidate user's JWTs — deactivated/deleted
    await bumpPermissionVersion(this.redis, id);
  }

  /**
   * Reactivate a banned user
   * POST /users/:id/reactivate
   * Resets isActive = true, clears failed login attempts
   * @param id - User ID to reactivate
   * @param reactivatedBy - User ID who reactivated
   */
  async reactivate(id: string, _reactivatedBy: string): Promise<{ message: string }> {
    const user = await this.prisma.user.findUnique({
      where: { id, deletedAt: null },
      include: {
        userBranches: {
          include: {
            role: true,
          },
        },
      },
    });

    if (!user || user.deletedAt) {
      throw new NotFoundException("User not found");
    }

    if (user.isActive) {
      throw new BadRequestException("User is already active");
    }

    // Superadmin cannot be reactivated via API - must use DB recovery
    if (user.userBranches?.some((ur) => ur.role.code === "SUPERADMIN")) {
      throw new ForbiddenException(
        "Superadmin cannot be reactivated via API. Use database recovery.",
      );
    }

    await this.prisma.user.update({
      where: { id },
      data: {
        isActive: true,
        failedLoginAttempts: 0,
        lockedUntil: null,
        banReason: null,
      },
    });

    // D-PERM: invalidate user's JWTs — reactivated (fresh permissions)
    await bumpPermissionVersion(this.redis, id);

    return { message: "User reactivated successfully" };
  }

  /**
   * Assign role to user
   * @param userId - User ID
   * @param assignRoleDto - Role assignment data
   * @param assignedBy - User ID who assigned this role
   * @returns Updated user
   */
  async assignRole(
    userId: string,
    assignRoleDto: AssignRoleDto,
    assignedBy: string,
  ): Promise<TransformedUser> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
    });

    if (!user) {
      throw new NotFoundException('User not found');
    }

    const role = await this.prisma.role.findUnique({
      where: { id: assignRoleDto.roleId },
    });

    if (!role) {
      throw new NotFoundException('Role not found');
    }

    // Check if OWNER role - only SUPERADMIN can assign
    if (role.code === 'OWNER') {
      const assigner = await this.prisma.user.findUnique({
        where: { id: assignedBy },
        include: {
          userBranches: {
            include: { role: true },
          },
        },
      });

      const assignerRoles = assigner?.userBranches.map((ur) => ur.role.code) || [];
      if (!assignerRoles.includes('SUPERADMIN')) {
        throw new ForbiddenException('Only SUPERADMIN can assign OWNER role');
      }
    }

    // D1: branchId required — default to first-in-list branch (decision #32)
    let resolvedBranchId = assignRoleDto.branchId;
    if (!resolvedBranchId) {
      const firstBranch = await this.prisma.branch.findFirst({
        where: outletOnlyWhere(),
        orderBy: [{ createdAt: 'asc' }, { code: 'asc' }],
      });
      if (!firstBranch) {
        throw new BadRequestException('No active branch available for role assignment');
      }
      resolvedBranchId = firstBranch.id;
    }

    // Decision #31: deny-only — deniedPermissions can NEVER exceed role defaults
    if (assignRoleDto.deniedPermissions && assignRoleDto.deniedPermissions.length > 0) {
      const beyondDefaults = assignRoleDto.deniedPermissions.filter(
        (p) => !isPermissionWithinDefaults(p, role.defaultPermissions || []),
      );
      if (beyondDefaults.length > 0) {
        throw new BadRequestException(
          `Cannot deny permissions beyond role defaults: ${beyondDefaults.join(', ')}`,
        );
      }
    }

    // IGDERP-141 (Plan C): grants are allowlisted — reject anything not grantable
    if (assignRoleDto.grantedPermissions && assignRoleDto.grantedPermissions.length > 0) {
      const notGrantable = assignRoleDto.grantedPermissions.filter(
        (p) => !GRANTABLE_PERMISSIONS.includes(p),
      );
      if (notGrantable.length > 0) {
        throw new BadRequestException(
          `Not grantable permissions: ${notGrantable.join(', ')}`,
        );
      }
    }

    // Check for duplicate role assignment
    const existingAssignment = await this.prisma.userBranch.findFirst({
      where: {
        userId,
        roleId: assignRoleDto.roleId,
        branchId: resolvedBranchId,
      },
    });

    if (existingAssignment) {
      throw new ConflictException('User already has this role assignment');
    }

    // Create role assignment
    await this.prisma.userBranch.create({
      data: {
        userId,
        roleId: assignRoleDto.roleId,
        branchId: resolvedBranchId,
        isPrimary: assignRoleDto.isPrimary || false,
        deniedPermissions: assignRoleDto.deniedPermissions || [],
        grantedPermissions: assignRoleDto.grantedPermissions || [],
      },
    });

    // D-PERM: invalidate user's JWTs — permissions changed
    await bumpPermissionVersion(this.redis, userId);

    // Return updated user
    return this.findById(userId, { roles: ['SUPERADMIN'], branchIds: null });
  }

  /**
   * Remove a role assignment (UserBranch) from a user.
   * The :roleId path param is the USERBRANCH id (transformer `roles[].id`),
   * not the Role id — the FE always has the assignment id in hand.
   */
  async removeRole(
    userId: string,
    userRoleId: string,
    _removedBy: string,
  ): Promise<void> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
    });

    if (!user) {
      throw new NotFoundException('User not found');
    }

    // Find the exact assignment row (user-scoped) and delete it
    const userBranch = await this.prisma.userBranch.findFirst({
      where: {
        id: userRoleId,
        userId,
      },
    });

    if (!userBranch) {
      throw new NotFoundException('Role assignment not found');
    }

    await this.prisma.userBranch.delete({
      where: { id: userBranch.id },
    });

    // D-PERM: invalidate user's JWTs — role removed
    await bumpPermissionVersion(this.redis, userId);
  }

  /**
   * Get user's effective permissions
   * @param userId - User ID
   * @returns Array of permission strings
   */
  async getUserPermissions(userId: string): Promise<string[]> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      include: {
        userBranches: {
                    include: {
            role: true,
          },
        },
      },
    });

    if (!user) {
      throw new NotFoundException('User not found');
    }

    // D-PERM: single merge function (junction + defaultPermissions - deniedPermissions)
    return computeEffectivePermissions(user.userBranches);
  }
}
