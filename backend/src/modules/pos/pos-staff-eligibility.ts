/**
 * Shared PoS/SR staff-picker eligibility between UsersService.findStaff,
 * PosService.listSalesPersons and PosService.assertSalesPersonEligible.
 *
 * Rule:
 * - Outlet-assigned users must match the outlet and be PoS/SR-eligible via
 *   their jabatan flag (or legacy role.showOnPos when they have no employee).
 * - Global-role users (SUPERADMIN/OWNER) are eligible for any outlet when
 *   their position or one of their roles is PoS/SR-eligible, even without a
 *   UserBranch row for that outlet.
 */
export const GLOBAL_STAFF_ROLE_CODES = ['SUPERADMIN', 'OWNER'] as const;

export type StaffPickerFlagKey = 'showOnPosPicker' | 'showOnSrPicker';

export function buildStaffPickerWhere(
  flagKey: StaffPickerFlagKey,
  outletFilter: Record<string, any> = {},
): any {
  const flagFilter =
    flagKey === 'showOnSrPicker'
      ? { showOnSrPicker: true }
      : { showOnPosPicker: true };
  return {
    OR: [
      {
        userBranches: { some: { ...outletFilter } },
        OR: [
          { employee: { position: flagFilter } },
          {
            employee: null,
            userBranches: { some: { role: { showOnPos: true }, ...outletFilter } },
          },
        ],
      },
      {
        userBranches: {
          some: { role: { code: { in: [...GLOBAL_STAFF_ROLE_CODES] } } },
        },
        OR: [
          { employee: { position: flagFilter } },
          { userBranches: { some: { role: { showOnPos: true } } } },
        ],
      },
    ],
  };
}

export function isStaffPickerEligible(
  user: any,
  options: { outletId?: string | null; flagKey?: StaffPickerFlagKey } = {},
): boolean {
  if (!user) return false;
  const flagKey = options.flagKey ?? 'showOnPosPicker';
  const assignments: any[] = Array.isArray(user.userBranches)
    ? user.userBranches
    : [];
  const isGlobal = assignments.some((ub: any) => {
    const code = String(ub?.role?.code ?? '').toUpperCase();
    return (GLOBAL_STAFF_ROLE_CODES as readonly string[]).includes(code);
  });
  const hasPositionFlag = user.employee?.position?.[flagKey] === true;
  const hasRoleFlagAnywhere = assignments.some(
    (ub: any) => ub?.role?.showOnPos === true,
  );

  if (isGlobal) {
    return hasPositionFlag || hasRoleFlagAnywhere;
  }

  const outletAssignments = options.outletId
    ? assignments.filter((ub: any) => String(ub?.branchId) === String(options.outletId))
    : assignments;
  if (outletAssignments.length === 0) return false;
  if (hasPositionFlag) return true;
  if (user.employee) return false;
  return outletAssignments.some((ub: any) => ub?.role?.showOnPos === true);
}
