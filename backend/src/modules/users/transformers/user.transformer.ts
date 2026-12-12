import {
  User,
  UserBranch,
  Role,
} from '@prisma/client';
import { computeEffectivePermissions } from '../../../shared/utils/permissions.util';

/**
 * User with relations type
 */
type UserWithRelations = User & {
  userBranches?: (UserBranch & {
    role: Role;
    branch?: { id: string; code: string; name: string } | null;
  })[];
  employee?: {
    id: string;
    employeeCode: string;
    /** NIP mirror (Nomor Induk Karyawan) — the same value contract import stores. */
    nik?: string | null;
    branchId: string | null;
    departmentId: string | null;
    divisionId: string | null;
    positionId: string | null;
    position?: { id: string; code: string; name: string; rank: number; positionGrades?: { isActive: boolean; grade: { id: string; code: string; name: string; rank: number } }[] } | null;
    contracts?: { grade: { id: string; code: string; name: string; rank: number } | null }[];
    division?: { id: string; code: string; name: string } | null;
    hireDate: Date | null;
    employmentType: string | null;
    basicSalary: any;
    hourlyRate: any;
    bankAccount: string | null;
    bankName: string | null;
    taxId: string | null;
    bpjsNumber: string | null;
    isActive: boolean;
    branch?: { id: string; code: string; name: string } | null;
    department?: { id: string; name: string } | null;
  } | null;
};

/**
 * Transformed user response
 */
export interface TransformedUser {
  id: string;
  email: string;
  username: string | null;
  fullName: string | null;
  phone: string | null;
  profilePhotoUrl: string | null;
  isActive: boolean;
  isVerified: boolean;
  twoFactorEnabled: boolean;
  canChangePassword: boolean;
  employeeCode?: string | null;
  departmentId?: string | null;
  employee?: {
    id: string;
    employeeCode: string;
    nik: string | null;
    branchId: string | null;
    departmentId: string | null;
    divisionId: string | null;
    positionId: string | null;
    position: string | null;
    /** IGDERP-380: current grade = active contract grade. */
    grade: { id: string; code: string; name: string; rank: number } | null;
    hireDate: Date | null;
    employmentType: string | null;
    basicSalary: number | null;
    hourlyRate: number | null;
    bankAccount: string | null;
    bankName: string | null;
    taxId: string | null;
    bpjsNumber: string | null;
    isActive: boolean;
    branch?: { id: string; code: string; name: string } | null;
    department?: { id: string; name: string } | null;
    division?: { id: string; code: string; name: string } | null;
    positionDetail?: { id: string; code: string; name: string; rank: number; minSalary?: any; positionGrades?: { isActive: boolean; grade: { id: string; code: string; name: string; rank: number } }[] } | null;
  } | null;
  roles: Array<{
    id: string;
    code: string;
    name: string;
    branchId: string | null;
    branchName: string | null;
    isPrimary: boolean;
    deniedPermissions: string[];
  }>;
  permissions: string[];
  branchIds: string[] | null;
  createdAt: Date;
  updatedAt: Date;
  deletedAt: Date | null;
}

/**
 * User Transformer
 * Transforms user entity to safe response format
 */
export class UserTransformer {
  /**
   * Transform user entity to safe response
   * @param user - User entity with relations
   * @returns Transformed user object without sensitive data
   */
  static transform(user: UserWithRelations): TransformedUser {
    const activeRoles = (user.userBranches || []).filter((ur) => ur.role.isActive);

    const roles = activeRoles.map((ur) => ({
      id: ur.id, // UserBranch ID (not role ID) - needed for removing role
      code: ur.role.code,
      name: ur.role.name,
      branchId: ur.branchId,
      branchName: ur.branch?.name || null,
      isPrimary: ur.isPrimary,
      deniedPermissions: (ur as any).deniedPermissions || [],
      grantedPermissions: (ur as any).grantedPermissions || [],
    }));

    const permissions = computeEffectivePermissions(activeRoles);

    // D1: SUPERADMIN stays global — branchId required on every assignment,
    // global access is expressed by role (see branch-access.service)
    const isSuperAdmin = activeRoles.some((ur) => ur.role.code === 'SUPERADMIN');
    const userBranchIds = activeRoles
      .map((ur) => ur.branchId)
      .filter((id): id is string => id !== null);
    const branchIds = isSuperAdmin || userBranchIds.length === 0 ? null : userBranchIds;

    // Transform employee data if exists
    const employee = user.employee
      ? {
          id: user.employee.id,
          employeeCode: user.employee.employeeCode,
          nik: (user.employee as any).nik ?? null,
          branchId: user.employee.branchId,
          departmentId: user.employee.departmentId,
          divisionId: user.employee.divisionId ?? null,
          positionId: user.employee.positionId ?? null,
          position: (user.employee as any).position?.name ?? null,
          // IGDERP-380: employee grade resolves from the active contract.
          grade: (user.employee as any).contracts?.[0]?.grade ?? null,
          hireDate: user.employee.hireDate,
          employmentType: user.employee.employmentType,
          basicSalary: user.employee.basicSalary
            ? typeof user.employee.basicSalary === 'object' && 'toNumber' in user.employee.basicSalary
              ? (user.employee.basicSalary as any).toNumber()
              : user.employee.basicSalary
            : null,
          hourlyRate: user.employee.hourlyRate
            ? typeof user.employee.hourlyRate === 'object' && 'toNumber' in user.employee.hourlyRate
              ? (user.employee.hourlyRate as any).toNumber()
              : user.employee.hourlyRate
            : null,
          bankAccount: user.employee.bankAccount,
          bankName: user.employee.bankName,
          taxId: user.employee.taxId,
          bpjsNumber: user.employee.bpjsNumber,
          isActive: user.employee.isActive,
          branch: user.employee.branch || null,
          department: user.employee.department || null,
          division: (user.employee as any).division || null,
          positionDetail: (user.employee as any).position || null,
        }
      : null;

    return {
      id: user.id,
      email: user.email,
      username: user.username,
      fullName: user.fullName,
      phone: user.phone,
      profilePhotoUrl: user.profilePhotoUrl,
      isActive: user.isActive,
      isVerified: user.isVerified,
      twoFactorEnabled: user.twoFactorEnabled,
      canChangePassword: user.canChangePassword,
      employeeCode: (user as any).employeeCode || null,
      departmentId: (user as any).departmentId || null,
      employee,
      roles,
      permissions,
      branchIds: branchIds && branchIds.length > 0 ? branchIds : null,
      createdAt: user.createdAt,
      updatedAt: user.updatedAt,
      deletedAt: user.deletedAt,
    };
  }

  /**
   * Transform array of users
   * @param users - Array of user entities
   * @returns Array of transformed user objects
   */
  static transformMany(users: UserWithRelations[]): TransformedUser[] {
    return users.map((user) => this.transform(user));
  }
}
