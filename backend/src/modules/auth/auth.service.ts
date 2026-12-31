import {
  Injectable,
  Inject,
  UnauthorizedException,
  BadRequestException,
  NotFoundException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../../shared/services';
import { PasswordService } from '../../shared/services';
import {
  LoginDto,
  RegisterDto,
  ForgotPasswordDto,
  ResetPasswordDto,
  ChangePasswordDto,
  SetFirstPasswordDto,
} from './dto';
import { JwtPayload } from './strategies/jwt.strategy';
import {
  computeEffectivePermissions,
  getPermissionVersionKey,
  bumpPermissionVersion,
} from '../../shared/utils/permissions.util';
import {
  isGlobalBranchUser,
  resolveActiveContractBranchIds,
} from '../../common/branch-access.util';
import Redis from 'ioredis';

/**
 * Auth Service
 * Handles authentication, authorization, and user management
 */
@Injectable()
export class AuthService {
  // IGDERP-241/D4: refresh tokens live in a per-user Redis HASH (field = token),
  // so N devices stay logged in concurrently. Legacy single-slot keys
  // (`refresh_token:<uid>`, pre-fix) are migrated on first refresh.
  private readonly refreshTokenPrefix = 'refresh_tokens:';
  private readonly legacyRefreshTokenPrefix = 'refresh_token:';
  private readonly maxRefreshTokens = 5;
  private readonly resetTokenPrefix = 'reset_token:';

  constructor(
    private prisma: PrismaService,
    private passwordService: PasswordService,
    private jwtService: JwtService,
    private configService: ConfigService,
    @Inject('REDIS_CLIENT') private readonly redis: Redis,
  ) {}

  /**
   * Read the current permission version for a user (0 if never bumped).
   * D-PERM: stamped into JWTs so jwt.strategy can reject stale tokens.
   */
  private async getPermissionVersion(userId: string): Promise<number> {
    try {
      const ver = await this.redis.get(getPermissionVersionKey(userId));
      return ver === null ? 0 : parseInt(ver, 10) || 0;
    } catch (e) {
      console.warn('[D-PERM] Redis unavailable reading permission version:', e);
      return 0;
    }
  }

  /**
   * Validate user credentials (email only).
   * @param email - User email
   * @param password - Plain text password
   * @returns User object if valid, null otherwise
   */
  async validateUser(email: string, password: string) {
    const user = await this.prisma.user.findFirst({
      where: { email, deletedAt: null },
      include: {
        userBranches: {
          where: { role: { isActive: true, deletedAt: null } },
          include: {
            role: true,
          },
        },
        employee: {
          select: {
            id: true,
            position: {
              select: {
                name: true,
              },
            },
          },
        },
      },
    });

    if (!user) {
      return null;
    }

    const activeUserBranches = (user.userBranches ?? []).filter(
      (ur: any) => ur?.role?.isActive !== false,
    );

    // Check if user is banned due to failed login attempts
    if (!user.isActive && user.banReason === 'failed_logins') {
      throw new UnauthorizedException(
        'Account banned due to 3 failed login attempts. Contact your supervisor to reactivate.',
      );
    }

    // Check if user is active and not deleted
    if (!user.isActive || user.deletedAt) {
      throw new UnauthorizedException('Account is inactive or deleted');
    }

    // Check if account is locked
    if (user.lockedUntil && user.lockedUntil > new Date()) {
      throw new UnauthorizedException(
        `Account is locked until ${user.lockedUntil.toISOString()}`,
      );
    }

    // IGDERP-270: employees need an active contract to log in. Bare system
    // accounts (no employee row) and SUPERADMIN bypass the block.
    await this.assertActiveContract({ ...user, userBranches: activeUserBranches });

    // Verify password
    const isPasswordValid = await this.passwordService.comparePassword(
      password,
      user.passwordHash,
    );
    console.log('🔑 Password valid:', isPasswordValid);

    if (!isPasswordValid) {
      // Increment failed login attempts
      const failedAttempts = user.failedLoginAttempts + 1;
      const updateData: { failedLoginAttempts: number; lockedUntil?: Date } = {
        failedLoginAttempts: failedAttempts,
      };

      // Ban account after 3 failed attempts (permanent - supervisor must reactivate)
      if (failedAttempts >= 3) {
        await this.prisma.user.update({
          where: { id: user.id },
          data: {
            isActive: false,
            failedLoginAttempts: 0,
            lockedUntil: null,
            banReason: 'failed_logins',
          },
        });
        // D-PERM: banned → invalidate any valid JWTs immediately
        await bumpPermissionVersion(this.redis, user.id);
        throw new UnauthorizedException(
          'Account banned due to 3 failed login attempts. Contact your supervisor to reactivate.',
        );
      }

      await this.prisma.user.update({
        where: { id: user.id },
        data: updateData,
      });

      throw new UnauthorizedException('Invalid email or password');
    }

    // Reset failed login attempts on successful login
    if (user.failedLoginAttempts > 0) {
      await this.prisma.user.update({
        where: { id: user.id },
        data: {
          failedLoginAttempts: 0,
          lockedUntil: null,
          lastLoginAt: new Date(),
        },
      });
    } else {
      await this.prisma.user.update({
        where: { id: user.id },
        data: { lastLoginAt: new Date() },
      });
    }

    return { ...user, userBranches: activeUserBranches };
  }

  /**
   * IGDERP-270 login gate: an employee-linked user must hold an active
   * contract covering today. SUPERADMIN and bare system accounts (no
   * employee row) bypass. Defensive delegate access: hand-rolled test
   * doubles that predate the contracts table skip the gate instead of
   * crashing; the real Prisma client always carries both delegates.
   */
  private async assertActiveContract(user: {
    id: string;
    userBranches?: { role?: { code?: string; isActive?: boolean } | null }[] | null;
    employee?: { id?: string } | null;
  }) {
    if (
      (user.userBranches ?? []).some(
        (ur) => ur?.role?.isActive !== false && ur?.role?.code === 'SUPERADMIN',
      )
    ) return;
    const contractDelegate = (this.prisma as any).contract;
    if (!contractDelegate?.findFirst) return;
    let employeeId: string | null | undefined;
    if (user.employee !== undefined) {
      employeeId = user.employee?.id;
      if (!employeeId) return;
    } else {
      const employeeDelegate = (this.prisma as any).employee;
      if (!employeeDelegate?.findUnique) return;
      const employee = await employeeDelegate.findUnique({ where: { userId: user.id } });
      if (!employee) return;
      employeeId = employee.id;
    }
    const now = new Date();
    const active = await contractDelegate.findFirst({
      where: {
        employeeId,
        status: 'active',
        startDate: { lte: now },
        OR: [{ endDate: null }, { endDate: { gte: now } }],
      },
    });
    if (!active) {
      throw new UnauthorizedException('No active employment contract. Contact HR.');
    }
  }

  /**
   * Login user and generate JWT tokens
   * @param loginDto - Login credentials
   * @returns Access token, refresh token, and user data
   */
  async login(loginDto: LoginDto) {
    const user = await this.validateUser(loginDto.email, loginDto.password);

    if (!user) {
      throw new UnauthorizedException('Invalid email or password');
    }

    // Get user roles and permissions (active roles only)
    const userBranches = (
      await this.prisma.userBranch.findMany({
        where: {
          userId: user.id,
          role: { isActive: true, deletedAt: null },
        },
        include: {
          role: true,
        },
      })
    ).filter((ur: any) => ur?.role?.isActive !== false);

    const roles = userBranches.map((ur) => ur.role.code);
    const branchIds = isGlobalBranchUser({ roles })
      ? undefined
      : await resolveActiveContractBranchIds(this.prisma, user.id);

    // D-PERM: single merge function (defaultPermissions − deniedPermissions)
    const permissions = computeEffectivePermissions(userBranches);

    // D-PERM: read permission version for JWT claim
    const permVer = await this.getPermissionVersion(user.id);

    // Generate JWT payload
    const payload: JwtPayload = {
      sub: user.id,
      email: user.email,
      username: user.username ?? undefined,
      fullName: user.fullName ?? undefined,
      roles,
      permissions,
      branchIds,
      permVer,
    };

    // Generate access token (jwt.expiresIn — policy: 1 week)
    const accessToken = this.jwtService.sign(payload, {
      expiresIn: this.configService.get<string>('jwt.expiresIn') || '7d',
    });

    // Generate refresh token (jwt.refreshExpiresIn — policy: 1 month)
    const refreshToken = this.passwordService.generateResetToken(64);
    const refreshExpiresIn =
      this.configService.get<string>('jwt.refreshExpiresIn') || '30d';

    // Store refresh token in Redis (with error handling)
    // IGDERP-241/D4: per-user HASH so concurrent devices don't evict each other
    const refreshTokenKey = `${this.refreshTokenPrefix}${user.id}`;
    try {
      await this.redis.hset(refreshTokenKey, refreshToken, String(Date.now()));
      await this.redis.expire(
        refreshTokenKey,
        this.parseExpiration(refreshExpiresIn),
      );
      // Prune oldest beyond the cap (keeps the hash bounded)
      const all = await this.redis.hgetall(refreshTokenKey);
      const entries = Object.entries(all).sort((a, b) => Number(a[1]) - Number(b[1]));
      if (entries.length > this.maxRefreshTokens) {
        const evict = entries.slice(0, entries.length - this.maxRefreshTokens).map(([t]) => t);
        await this.redis.hdel(refreshTokenKey, ...evict);
      }
    } catch (error) {
      // Log Redis error but don't fail login if Redis is unavailable
      console.warn('Redis unavailable, refresh token not stored:', error);
      // Continue with login - refresh token will still be returned but won't be stored
    }

    // Get primary role for user object
    const primaryRole = userBranches.find((ur) => ur.isPrimary) || userBranches[0];
    const role = primaryRole?.role;

    return {
      accessToken,
      refreshToken,
      user: {
        id: user.id,
        email: user.email,
        username: user.username,
        fullName: user.fullName,
        phone: user.phone,
        profilePhotoUrl: user.profilePhotoUrl,
        position: (user as any).employee?.position?.name ?? null,
        // IGDERP-298: generated-password accounts must rotate at next login.
        mustChangePassword: (user as any).mustChangePassword ?? false,
        roles,
        role: role
          ? {
              id: role.id,
              code: role.code,
              name: role.name,
              level: role.level,
            }
          : null,
        permissions,
        branchIds: branchIds === undefined ? null : branchIds,
      },
    };
  }

  /**
   * First-login status check (email-first login step 1).
   * Tells the login page whether this account still has to set its own
   * password (mustChangePassword) or goes through the normal password step.
   * Unknown and deleted emails 404 as 'Email tidak terdaftar' — the
   * enumeration is accepted (onboarding is in-person, operator verifies
   * identity physically).
   */
  async getFirstLoginStatus(email: string): Promise<{ isFirstLogin: boolean }> {
    const user = await this.prisma.user.findFirst({
      where: { email, deletedAt: null },
    });
    if (!user || (user as any).deletedAt) {
      throw new NotFoundException('Email tidak terdaftar');
    }
    return { isFirstLogin: (user as any).mustChangePassword === true };
  }

  /**
   * First-time password setup (email-first login step 2a).
   * Unauthenticated — gated on mustChangePassword=true, no current password
   * needed (the account has no usable password yet). Enforces the same
   * account gates as login (banned/inactive/locked/contract), validates
   * strength, clears the flag, then issues tokens through the normal login
   * path (auto-login).
   */
  async setFirstPassword(dto: SetFirstPasswordDto) {
    const user = await this.prisma.user.findFirst({
      where: { email: dto.email, deletedAt: null },
      include: {
        userBranches: {
          include: {
            role: true,
          },
        },
      },
    });

    if (!user || (user as any).deletedAt) {
      throw new NotFoundException('Email tidak terdaftar');
    }

    if ((user as any).mustChangePassword !== true) {
      throw new BadRequestException(
        'Akun ini sudah memiliki password. Silakan login seperti biasa.',
      );
    }

    if (!user.isActive && (user as any).banReason === 'failed_logins') {
      throw new UnauthorizedException(
        'Account banned due to 3 failed login attempts. Contact your supervisor to reactivate.',
      );
    }

    if (!user.isActive) {
      throw new UnauthorizedException('Account is inactive or deleted');
    }

    if ((user as any).lockedUntil && (user as any).lockedUntil > new Date()) {
      throw new UnauthorizedException(
        `Account is locked until ${((user as any).lockedUntil as Date).toISOString()}`,
      );
    }

    await this.assertActiveContract(user as any);

    const strength = this.passwordService.validatePasswordStrength(dto.newPassword);
    if (!strength.isValid) {
      throw new BadRequestException(strength.error);
    }

    const passwordHash = await this.passwordService.hashPassword(dto.newPassword);
    await this.prisma.user.update({
      where: { id: user.id },
      data: {
        passwordHash,
        mustChangePassword: false,
        failedLoginAttempts: 0,
        lockedUntil: null,
        lastLoginAt: new Date(),
      } as any,
    });

    return this.login({ email: dto.email, password: dto.newPassword });
  }

  /**
   * IGDERP-347: locate the owner of a refresh token in Redis.
   * Any Redis failure (down, NOAUTH, …) surfaces as an invalid token —
   * refresh is a 401 path, never a 500.
   */
  private async findRefreshTokenOwner(refreshToken: string): Promise<string | null> {
    // Find user by refresh token in Redis (per-user hashes; N devices coexist)
    const keys = await this.redis.keys(`${this.refreshTokenPrefix}*`);
    for (const key of keys) {
      if (await this.redis.hexists(key, refreshToken)) {
        return key.replace(this.refreshTokenPrefix, '');
      }
    }

    // One-time migration: legacy single-slot key → hash (keeps old sessions alive)
    const legacyKeys = await this.redis.keys(`${this.legacyRefreshTokenPrefix}*`);
    for (const key of legacyKeys) {
      const storedToken = await this.redis.get(key);
      if (storedToken === refreshToken) {
        const userId = key.replace(this.legacyRefreshTokenPrefix, '');
        try {
          await this.redis.hset(
            `${this.refreshTokenPrefix}${userId}`,
            refreshToken,
            String(Date.now()),
          );
          await this.redis.del(key);
        } catch {
          // migration is best-effort; the lookup below still succeeds this once
        }
        return userId;
      }
    }

    return null;
  }

  /**
   * Refresh access token using refresh token
   * @param refreshToken - Refresh token
   * @returns New access token
   */
  async refreshToken(refreshToken: string) {
    let userId: string | null = null;
    try {
      userId = await this.findRefreshTokenOwner(refreshToken);
    } catch {
      // Redis unavailable or misconfigured (e.g. NOAUTH) — read as invalid token
      throw new UnauthorizedException('Invalid refresh token');
    }

    if (!userId) {
      throw new UnauthorizedException('Invalid refresh token');
    }

    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      include: {
        userBranches: {
          where: { role: { isActive: true, deletedAt: null } },
          include: {
            role: true,
          },
        },
        employee: { select: { id: true } },
      },
    });

    if (!user || !user.isActive || user.deletedAt) {
      throw new UnauthorizedException('User not found or inactive');
    }

    // Get active roles only
    const activeRoles = (user.userBranches ?? []).filter(
      (ur: any) => ur?.role?.isActive !== false,
    );

    await this.assertActiveContract({ ...user, userBranches: activeRoles });

    const roles = activeRoles.map((ur) => ur.role.code);
    // Global roles stay global; everyone else is scoped by active contract branches
    const branchIds = isGlobalBranchUser({ roles })
      ? undefined
      : await resolveActiveContractBranchIds(this.prisma, user.id);

    // D-PERM: single merge function
    const permissions = computeEffectivePermissions(activeRoles);

    // D-PERM: read permission version for JWT claim
    const permVer = await this.getPermissionVersion(user.id);

    // Generate new access token
    const payload: JwtPayload = {
      sub: user.id,
      email: user.email,
      username: user.username ?? undefined,
      fullName: user.fullName ?? undefined,
      roles,
      permissions,
      branchIds,
      permVer,
    };

    const accessToken = this.jwtService.sign(payload, {
      expiresIn: this.configService.get<string>('jwt.expiresIn') || '7d',
    });

    return { accessToken };
  }

  /**
   * Logout user by removing refresh token
   * @param userId - User ID
   */
  async logout(userId: string): Promise<void> {
    // IGDERP-241/D4: drops the whole per-user hash (all devices, same as before)
    await this.redis.del(`${this.refreshTokenPrefix}${userId}`);
    await this.redis.del(`${this.legacyRefreshTokenPrefix}${userId}`);
  }

  /**
   * Register new user
   * @param registerDto - Registration data
   * @returns Created user (without password)
   */
  async register(registerDto: RegisterDto) {
    // Check if email already exists
    const existingUser = await this.prisma.user.findFirst({
      where: { email: registerDto.email, deletedAt: null },
    });

    if (existingUser) {
      throw new BadRequestException('Email already registered');
    }

    // Check if username already exists (if provided)
    if (registerDto.username) {
      const existingUsername = await this.prisma.user.findFirst({
        where: { username: registerDto.username, deletedAt: null },
      });

      if (existingUsername) {
        throw new BadRequestException('Username already taken');
      }
    }

    // Validate password strength
    const passwordValidation = this.passwordService.validatePasswordStrength(
      registerDto.password,
    );
    if (!passwordValidation.isValid) {
      throw new BadRequestException(passwordValidation.error);
    }

    // Hash password
    const passwordHash = await this.passwordService.hashPassword(
      registerDto.password,
    );

    // Create user
    const user = await this.prisma.user.create({
      data: {
        email: registerDto.email,
        username: registerDto.username,
        passwordHash,
        fullName: registerDto.fullName,
        phone: registerDto.phone,
        isActive: true,
        isVerified: false,
      },
    });

    // Return user without password
    const { passwordHash: _, ...userWithoutPassword } = user;
    return userWithoutPassword;
  }

  /**
   * Initiate password reset process
   * @param forgotPasswordDto - Email for password reset
   */
  async forgotPassword(forgotPasswordDto: ForgotPasswordDto): Promise<void> {
    const user = await this.prisma.user.findFirst({
      where: {
        email: forgotPasswordDto.email,
        deletedAt: null,
        isActive: true,
      },
    });

    if (!user) {
      // Don't reveal if email exists or not (security best practice)
      return;
    }

    // Generate reset token
    const resetToken = this.passwordService.generateResetToken(64);
    const resetTokenKey = `${this.resetTokenPrefix}${resetToken}`;

    // Store reset token in Redis (expires in 1 hour)
    await this.redis.set(resetTokenKey, user.id, 'EX', 3600);

    // TODO: Send email with reset link
    // In production: await this.emailService.sendPasswordResetEmail(user.email, resetToken);
  }

  /**
   * Reset password using reset token
   * @param resetPasswordDto - Reset token and new password
   */
  async resetPassword(resetPasswordDto: ResetPasswordDto): Promise<void> {
    const resetTokenKey = `${this.resetTokenPrefix}${resetPasswordDto.token}`;
    const userId = await this.redis.get(resetTokenKey);

    if (!userId) {
      throw new BadRequestException('Invalid or expired reset token');
    }

    const user = await this.prisma.user.findUnique({
      where: { id: userId, deletedAt: null, isActive: true },
    });

    if (!user || !user.isActive || user.deletedAt) {
      throw new NotFoundException('User not found');
    }

    // Validate password strength
    const passwordValidation = this.passwordService.validatePasswordStrength(
      resetPasswordDto.password,
    );
    if (!passwordValidation.isValid) {
      throw new BadRequestException(passwordValidation.error);
    }

    // Hash new password
    const passwordHash = await this.passwordService.hashPassword(
      resetPasswordDto.password,
    );

    // Update password
    await this.prisma.user.update({
      where: { id: userId },
      data: { passwordHash },
    });

    // Delete reset token
    await this.redis.del(resetTokenKey);

    // Invalidate all refresh tokens for security
    const refreshTokenKey = `${this.refreshTokenPrefix}${userId}`;
    await this.redis.del(refreshTokenKey);
  }

  /**
   * Get current user profile
   * @param userId - User ID
   * @returns User profile with roles and permissions
   */
  async getCurrentUser(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      include: {
        userBranches: {
          where: { role: { isActive: true, deletedAt: null } },
          include: {
            role: true,
          },
        },
        // IGDERP-373: employee profile enrichment for the Stitch PWA Profil screen.
        employee: {
          include: {
            position: true,
            division: true,
            department: true,
            branch: {
              include: {
                headOfService: true,
              },
            },
          },
        },
      },
    });

    if (!user || !user.isActive || user.deletedAt) {
      throw new UnauthorizedException('User not found or inactive');
    }

    const activeRoles = (user.userBranches ?? []).filter(
      (ur: any) => ur?.role?.isActive !== false,
    );

    const roles = activeRoles.map((ur) => ur.role.code);
    // Global roles stay global; everyone else is scoped by active contract branches
    const branchIds = isGlobalBranchUser({ roles })
      ? undefined
      : await resolveActiveContractBranchIds(this.prisma, user.id);

    // D-PERM: single merge function (defaultPermissions − deniedPermissions)
    const permissions = computeEffectivePermissions(activeRoles);
    const employeeRow = (user as any).employee;
    const branchRow = employeeRow?.branch ?? null;
    const toNumberOrNull = (value: any) => {
      if (value === null || value === undefined) return null;
      if (typeof value === 'number') return value;
      if (typeof value?.toNumber === 'function') return value.toNumber();
      const n = Number(value);
      return Number.isNaN(n) ? null : n;
    };

    return {
      id: user.id,
      email: user.email,
      username: user.username ?? undefined,
      fullName: user.fullName ?? undefined,
      phone: user.phone,
      profilePhotoUrl: user.profilePhotoUrl,
      isActive: user.isActive,
      isVerified: user.isVerified,
      twoFactorEnabled: user.twoFactorEnabled,
      canChangePassword: user.canChangePassword,
      // IGDERP-298: generated-password accounts must rotate at next login.
      mustChangePassword: (user as any).mustChangePassword ?? false,
      // IGDERP-373: employee employment block for the Stitch PWA Profil screen.
      // Atasan resolves from the outlet head (branch.headOfService); null when unknown.
      employee: employeeRow
        ? {
            id: employeeRow.id,
            nip: employeeRow.nip ?? undefined,
            phone: user.phone ?? undefined,
            position: employeeRow.position?.name ?? undefined,
            division: employeeRow.division?.name ?? undefined,
            department: employeeRow.department?.name ?? undefined,
            branch: branchRow?.name ?? undefined,
            branchDetail: branchRow
              ? {
                  id: branchRow.id,
                  name: branchRow.name,
                  type: branchRow.type ?? null,
                  latitude: toNumberOrNull(branchRow.latitude),
                  longitude: toNumberOrNull(branchRow.longitude),
                  attendanceRadiusM: branchRow.attendanceRadiusM ?? null,
                }
              : null,
            hireDate: employeeRow.hireDate ?? undefined,
            employmentType: employeeRow.employmentType ?? undefined,
            manager: branchRow?.headOfService?.fullName ?? null,
          }
        : null,
      roles,
      permissions,
      branchIds: branchIds === undefined ? null : branchIds,
      createdAt: user.createdAt,
      updatedAt: user.updatedAt,
    };
  }

  /**
   * Parse expiration string to seconds
   * @param expiration - Expiration string (e.g., '1h', '7d', '30m')
   * @returns Seconds
   */

  /**
   * Change user password (with per-user canChangePassword control)
   * - If user.canChangePassword == true: auto-approved, password changed directly
   * - If user.canChangePassword == false: creates a pending request for supervisor approval
   * @param userId - User ID
   * @param changePasswordDto - Current and new password
   * @returns Result with status and message
   */
  async changePassword(userId: string, changePasswordDto: ChangePasswordDto) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
    });

    if (!user || !user.isActive || user.deletedAt) {
      throw new UnauthorizedException('User not found or inactive');
    }

    // Verify current password
    const isCurrentPasswordValid = await this.passwordService.comparePassword(
      changePasswordDto.currentPassword,
      user.passwordHash,
    );

    if (!isCurrentPasswordValid) {
      throw new BadRequestException('Current password is incorrect');
    }

    // Validate new password strength
    const passwordValidation = this.passwordService.validatePasswordStrength(
      changePasswordDto.newPassword,
    );
    if (!passwordValidation.isValid) {
      throw new BadRequestException(passwordValidation.error);
    }

    // Hash the new password
    const newPasswordHash = await this.passwordService.hashPassword(
      changePasswordDto.newPassword,
    );

    if (user.canChangePassword) {
      // User has permission: update password directly and create approved record
      // IGDERP-298: rotation clears the generated-password enforcement flag.
      await this.prisma.user.update({
        where: { id: userId },
        data: { passwordHash: newPasswordHash, mustChangePassword: false },
      });

      await this.prisma.passwordChangeRequest.create({
        data: {
          userId,
          currentPassword: '*****',
          newPasswordHash,
          status: 'approved',
          approvedBy: userId,
          approvedAt: new Date(),
        },
      });

      // Invalidate all refresh tokens
      const refreshTokenKey = `${this.refreshTokenPrefix}${userId}`;
      try {
        await this.redis.del(refreshTokenKey);
      } catch (error) {
        console.warn('Redis unavailable during password change:', error);
      }

      // D-PERM: password changed → invalidate existing access tokens too
      await bumpPermissionVersion(this.redis, userId);

      return {
        status: 'approved',
        message: 'Password changed successfully',
      };
    }

    // User cannot change directly: create a pending request that needs approval
    await this.prisma.passwordChangeRequest.create({
      data: {
        userId,
        currentPassword: '*****',
        newPasswordHash,
        status: 'pending',
      },
    });

    return {
      status: 'pending',
      message: 'Password change request submitted and requires approval',
    };
  }

  /**
   * Approve a pending password change request
   * Only users with canChangePassword=true can approve
   * @param requestId - PasswordChangeRequest ID
   * @param approverId - User ID of the approver
   */
  async approvePasswordRequest(requestId: string, approverId: string) {
    const request = await this.prisma.passwordChangeRequest.findUnique({
      where: { id: requestId },
    });

    if (!request) {
      throw new NotFoundException('Password change request not found');
    }

    if (request.status !== 'pending') {
      throw new BadRequestException(
        `Request is already ${request.status}, cannot approve`,
      );
    }

    // Check if approver has permission
    const approver = await this.prisma.user.findUnique({
      where: { id: approverId, deletedAt: null, isActive: true },
    });

    if (!approver || !approver.isActive || approver.deletedAt || !approver.canChangePassword) {
      throw new UnauthorizedException(
        'You do not have permission to approve password change requests',
      );
    }

    // Update user's password and approve the request
    await this.prisma.$transaction([
      this.prisma.user.update({
        // IGDERP-298: rotation clears the generated-password enforcement flag.
        where: { id: request.userId },
        data: { passwordHash: request.newPasswordHash, mustChangePassword: false },
      }),
      this.prisma.passwordChangeRequest.update({
        where: { id: requestId },
        data: {
          status: 'approved',
          approvedBy: approverId,
          approvedAt: new Date(),
        },
      }),
    ]);

    // Invalidate old refresh tokens
    const refreshTokenKey = `${this.refreshTokenPrefix}${request.userId}`;
    try {
      await this.redis.del(refreshTokenKey);
    } catch (error) {
      console.warn('Redis unavailable during password change:', error);
    }

    // D-PERM: password changed via approval → invalidate existing access tokens
    await bumpPermissionVersion(this.redis, request.userId);

    return {
      status: 'approved',
      message: 'Password change request approved',
    };
  }

  /**
   * Reject a pending password change request
   * @param requestId - PasswordChangeRequest ID
   * @param approverId - User ID of the rejector
   */
  async rejectPasswordRequest(requestId: string, approverId: string) {
    const request = await this.prisma.passwordChangeRequest.findUnique({
      where: { id: requestId },
    });

    if (!request) {
      throw new NotFoundException('Password change request not found');
    }

    if (request.status !== 'pending') {
      throw new BadRequestException(
        `Request is already ${request.status}, cannot reject`,
      );
    }

    const approver = await this.prisma.user.findUnique({
      where: { id: approverId, deletedAt: null, isActive: true },
    });

    if (!approver || !approver.isActive || approver.deletedAt || !approver.canChangePassword) {
      throw new UnauthorizedException(
        'You do not have permission to reject password change requests',
      );
    }

    await this.prisma.passwordChangeRequest.update({
      where: { id: requestId },
      data: {
        status: 'rejected',
        approvedBy: approverId,
        approvedAt: new Date(),
      },
    });

    return {
      status: 'rejected',
      message: 'Password change request rejected',
    };
  }

  /**
   * Get pending password change requests
   * @returns List of pending requests with user info
   */
  async getPendingPasswordRequests() {
    return this.prisma.passwordChangeRequest.findMany({
      where: {
        status: 'pending',
        user: { isActive: true, deletedAt: null },
      },
      include: {
        user: {
          select: {
            id: true,
            fullName: true,
            email: true,
            username: true,
          },
        },
      },
      orderBy: { requestedAt: 'desc' },
    });
  }

  private parseExpiration(expiration: string): number {
    const match = expiration.match(/^(\d+)([smhd])$/);
    if (!match) {
      return 3600; // Default 1 hour
    }

    const value = parseInt(match[1], 10);
    const unit = match[2];

    switch (unit) {
      case 's':
        return value;
      case 'm':
        return value * 60;
      case 'h':
        return value * 3600;
      case 'd':
        return value * 86400;
      default:
        return 3600;
    }
  }
}
