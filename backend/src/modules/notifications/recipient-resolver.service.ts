import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../shared/services/prisma.service';
import { DEFAULT_APPROVER_ROLES } from '../approval-settings/dto/upsert-approval-setting.dto';

/**
 * Resolves notification recipients using the same domain rules as the
 * approval/HR/inventory services (N+1 title chain, HR finalizers,
 * approval settings, originator approvals, and role/branch holders).
 */
@Injectable()
export class RecipientResolverService {
  constructor(private readonly prisma: PrismaService) {}

  private uniqueIds(values: Array<string | null | undefined>): string[] {
    return [
      ...new Set(
        values.filter((value): value is string => typeof value === 'string' && value.length > 0),
      ),
    ];
  }

  private rowUserId(row: any): string | null {
    return row?.userId ?? row?.user?.id ?? null;
  }

  async resolveN1Approvers(requesterEmployeeId: string): Promise<string[]> {
    const requester = await this.prisma.employee.findUnique({
      where: { id: requesterEmployeeId },
      select: {
        id: true,
        branchId: true,
        positionId: true,
        position: { select: { id: true, parentPositionId: true } },
      },
    });
    if (!requester) return [];

    const parentPositionId = requester.position?.parentPositionId ?? null;
    if (!parentPositionId) {
      // Top of the chain (e.g. MU): only OWNER/SUPERADMIN can step in.
      return this.resolveUsersByRoles(['OWNER', 'SUPERADMIN']);
    }

    const userActive = { isActive: true, deletedAt: null };
    const where: any = {
      positionId: parentPositionId,
      isActive: true,
      deletedAt: null,
      user: userActive,
    };
    const branchId = requester.branchId ?? null;
    if (branchId) {
      // Same-branch scope; null employee branch = company-wide (HO title),
      // and multi-outlet holders match through UserBranch.
      where.OR = [
        { branchId: null },
        { branchId },
        {
          user: {
            ...userActive,
            userBranches: { some: { branchId } },
          },
        },
      ];
    }

    const rows: any[] = await this.prisma.employee.findMany({
      where,
      select: { userId: true },
    });
    return this.uniqueIds((rows ?? []).map((row) => this.rowUserId(row)));
  }

  async resolveHrFinalizers(branchId?: string | null): Promise<string[]> {
    const userActive = { isActive: true, deletedAt: null };
    const roleActive = { isActive: true, deletedAt: null };
    const filters: any[] = [{ role: { code: 'CHR', ...roleActive }, user: userActive }];
    if (branchId) {
      filters.push({
        role: { code: 'SPV-HRD', ...roleActive },
        branchId,
        user: userActive,
      });
    } else {
      filters.push({ role: { code: 'SPV-HRD', ...roleActive }, user: userActive });
    }

    const rows: any[] = await this.prisma.userBranch.findMany({
      where: { OR: filters },
      select: { userId: true },
    });
    return this.uniqueIds((rows ?? []).map((row) => this.rowUserId(row)));
  }

  async resolveApprovalSettingUsers(category: string, branchId?: string | null): Promise<string[]> {
    const setting: any = await this.prisma.approvalSetting.findUnique({
      where: { category },
    });
    if (setting?.userIds?.length) {
      const ids = this.uniqueIds(setting.userIds);
      const activeUsers: any[] = await this.prisma.user.findMany({
        where: { id: { in: ids }, isActive: true, deletedAt: null },
        select: { id: true },
      });
      const activeIds = new Set((activeUsers ?? []).map((user) => user?.id));
      return ids.filter((id) => activeIds.has(id));
    }
    const roles =
      setting?.roles?.length > 0 ? setting.roles : [...DEFAULT_APPROVER_ROLES];
    return this.resolveUsersByRoles(roles, branchId);
  }

  async resolveOpnameApprovers(outletId?: string | null): Promise<string[]> {
    if (outletId) {
      const override: any = await this.prisma.opnameApproverSetting.findUnique({
        where: { outletId },
      });
      if (override?.userId) {
        const activeUser = await this.prisma.user.findFirst({
          where: { id: override.userId, isActive: true, deletedAt: null },
          select: { id: true },
        });
        if (activeUser) return [override.userId];
      }
    }

    const global: any = await this.prisma.opnameApproverSetting.findFirst({
      where: { outletId: null },
    });
    let role = (global?.role || 'HS').trim().toUpperCase() || 'HS';
    const roleDelegate = (this.prisma as any)?.role;
    if (role !== 'HS' && typeof roleDelegate?.findFirst === 'function') {
      try {
        const exists = await roleDelegate.findFirst({
          where: { code: role, deletedAt: null, isActive: true },
          select: { code: true },
        });
        if (!exists) role = 'HS';
      } catch {
        // Keep the configured role if the catalog check fails.
      }
    }
    return this.resolveUsersByRoles([role], outletId);
  }

  async resolveUsersByRoles(roleCodes: string[], branchId?: string | null): Promise<string[]> {
    const codes = [
      ...new Set(
        (roleCodes ?? [])
          .map((code) => String(code ?? '').trim().toUpperCase())
          .filter(Boolean),
      ),
    ];
    if (codes.length === 0) return [];

    const rows: any[] = await this.prisma.userBranch.findMany({
      where: {
        role: { code: { in: codes }, isActive: true, deletedAt: null },
        user: { isActive: true, deletedAt: null },
        ...(branchId ? { branchId } : {}),
      },
      select: { userId: true },
    });
    return this.uniqueIds((rows ?? []).map((row) => this.rowUserId(row)));
  }

  async resolveEmployeeUserId(employeeId: string): Promise<string | null> {
    const employee = await this.prisma.employee.findUnique({
      where: { id: employeeId },
      select: { userId: true },
    });
    return employee?.userId ?? null;
  }
}
