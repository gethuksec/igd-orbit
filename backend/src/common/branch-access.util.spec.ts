import { ForbiddenException } from '@nestjs/common';
import {
  GLOBAL_ROLES,
  isGlobalBranchUser,
  resolveActiveContractBranchIds,
  resolveBranchFilter,
  assertBranchAllowed,
  toPrismaBranchWhere,
} from './branch-access.util';

describe('branch-access.util', () => {
  describe('GLOBAL_ROLES / isGlobalBranchUser', () => {
    it('exports only active global roles (no retired CFO)', () => {
      expect(GLOBAL_ROLES).toEqual(['SUPERADMIN', 'OWNER']);
      expect(GLOBAL_ROLES).not.toContain('CFO');
    });

    it('detects global roles from roles array or role.code', () => {
      expect(isGlobalBranchUser({ roles: ['SUPERADMIN'] })).toBe(true);
      expect(isGlobalBranchUser({ roles: ['OWNER'] })).toBe(true);
      expect(isGlobalBranchUser({ role: { code: 'SUPERADMIN' } })).toBe(true);
      expect(isGlobalBranchUser({ role: { code: 'OWNER' } })).toBe(true);
      expect(isGlobalBranchUser({ roles: ['STAFF'] })).toBe(false);
      expect(isGlobalBranchUser({ roles: ['CFO'] })).toBe(false);
      expect(isGlobalBranchUser({ role: { code: 'CFO' } })).toBe(false);
      expect(isGlobalBranchUser(null)).toBe(false);
      expect(isGlobalBranchUser(undefined)).toBe(false);
    });
  });

  describe('resolveActiveContractBranchIds', () => {
    it('queries active contracts covering today with active employee and branches, deduplicated', async () => {
      const prisma: any = {
        contract: {
          findMany: jest.fn().mockResolvedValue([
            { contractBranches: [{ branchId: 'b-1' }, { branchId: 'b-2' }] },
            { contractBranches: [{ branchId: 'b-2' }, { branchId: 'b-3' }] },
          ]),
        },
      };
      // 18:00 UTC = next calendar day in Asia/Jakarta.
      const now = new Date('2026-12-23T18:00:00Z');
      const ids = await resolveActiveContractBranchIds(prisma, 'u-1', now);

      expect(ids).toEqual(['b-1', 'b-2', 'b-3']);
      const args = prisma.contract.findMany.mock.calls[0][0];
      expect(args.where).toEqual({
        status: 'active',
        startDate: { lte: new Date('2026-12-24T00:00:00Z') },
        OR: [
          { endDate: null },
          { endDate: { gte: new Date('2026-12-24T00:00:00Z') } },
        ],
        employee: { userId: 'u-1', isActive: true, deletedAt: null },
      });
      expect(args.select).toEqual({
        contractBranches: {
          where: { branch: { isActive: true } },
          select: { branchId: true },
        },
      });
    });

    it('returns [] when no active contract / no employee', async () => {
      const prisma: any = { contract: { findMany: jest.fn().mockResolvedValue([]) } };
      await expect(resolveActiveContractBranchIds(prisma, 'u-1')).resolves.toEqual([]);
    });

    it('returns [] fail-closed when the contract delegate is absent', async () => {
      await expect(resolveActiveContractBranchIds({} as any, 'u-1')).resolves.toEqual([]);
    });
  });

  describe('resolveBranchFilter (strict fail-closed)', () => {
    it('allows global roles any branch or all branches', () => {
      expect(resolveBranchFilter({ user: { roles: ['OWNER'] } })).toEqual({
        branchId: undefined,
        all: true,
      });
      expect(
        resolveBranchFilter({ user: { roles: ['SUPERADMIN'] } }, 'b-any'),
      ).toEqual({ branchId: 'b-any', all: true });
    });

    it.each([null, undefined, [] as string[]])(
      'throws for non-global branchIds=%p instead of defaulting to all',
      (branchIds) => {
        expect(() =>
          resolveBranchFilter({ user: { roles: ['STAFF'], branchIds } }),
        ).toThrow(new ForbiddenException('Anda tidak memiliki cabang kontrak aktif.'));
      },
    );

    it('throws when a non-global user requests an unauthorized branch', () => {
      expect(() =>
        resolveBranchFilter(
          { user: { roles: ['STAFF'], branchIds: ['b-1'] } },
          'b-2',
        ),
      ).toThrow(new ForbiddenException('Anda tidak memiliki akses ke cabang ini.'));
    });

    it('returns a single verified branch for non-global users', () => {
      expect(
        resolveBranchFilter(
          { user: { roles: ['STAFF'], branchIds: ['b-1', 'b-2'] } },
          'b-2',
        ),
      ).toEqual({ branchId: 'b-2', all: false });
    });

    it('returns all accessible branches for multi-branch users without branchId', () => {
      expect(
        resolveBranchFilter(
          { user: { roles: ['STAFF'], branchIds: ['b-1', 'b-2'] } },
        ),
      ).toEqual({ branchIds: ['b-1', 'b-2'], all: false });
    });
  });

  describe('assertBranchAllowed', () => {
    it('allows global users for any target', () => {
      expect(() =>
        assertBranchAllowed({ user: { roles: ['OWNER'] } }, 'b-any'),
      ).not.toThrow();
      expect(() =>
        assertBranchAllowed({ user: { roles: ['SUPERADMIN'] } }, null),
      ).not.toThrow();
    });

    it('allows branches within the user contract scope', () => {
      expect(() =>
        assertBranchAllowed(
          { user: { roles: ['STAFF'], branchIds: ['b-1', 'b-2'] } },
          'b-2',
        ),
      ).not.toThrow();
    });

    it('throws for missing target, missing branchIds, or unauthorized branch', () => {
      expect(() =>
        assertBranchAllowed({ user: { roles: ['STAFF'], branchIds: ['b-1'] } }, null),
      ).toThrow(new ForbiddenException('Anda tidak memiliki akses ke cabang ini.'));
      expect(() =>
        assertBranchAllowed({ user: { roles: ['STAFF'] } }, 'b-1'),
      ).toThrow(new ForbiddenException('Anda tidak memiliki akses ke cabang ini.'));
      expect(() =>
        assertBranchAllowed({ user: { roles: ['STAFF'], branchIds: ['b-1'] } }, 'b-2'),
      ).toThrow(new ForbiddenException('Anda tidak memiliki akses ke cabang ini.'));
    });
  });

  describe('toPrismaBranchWhere', () => {
    it('returns explicit branchId first', () => {
      expect(toPrismaBranchWhere({ branchId: 'b-1', all: true })).toBe('b-1');
    });

    it('returns undefined for global all', () => {
      expect(toPrismaBranchWhere({ all: true })).toBeUndefined();
    });

    it('returns { in } for branchIds when not global', () => {
      expect(toPrismaBranchWhere({ branchIds: ['b-1', 'b-2'], all: false })).toEqual({
        in: ['b-1', 'b-2'],
      });
    });

    it('returns undefined fallback without branch scope', () => {
      expect(toPrismaBranchWhere({ all: false })).toBeUndefined();
    });
  });
});
