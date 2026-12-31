import { Test, TestingModule } from '@nestjs/testing';
import { PrismaService } from '../../shared/services/prisma.service';
import { DEFAULT_APPROVER_ROLES } from '../approval-settings/dto/upsert-approval-setting.dto';
import { RecipientResolverService } from './recipient-resolver.service';

describe('RecipientResolverService', () => {
  let service: RecipientResolverService;
  let prisma: {
    employee: { findUnique: jest.Mock; findMany: jest.Mock };
    userBranch: { findMany: jest.Mock };
    approvalSetting: { findUnique: jest.Mock };
    opnameApproverSetting: { findUnique: jest.Mock; findFirst: jest.Mock };
    role: { findFirst: jest.Mock };
    user: { findFirst: jest.Mock; findMany: jest.Mock };
  };

  beforeEach(async () => {
    prisma = {
      employee: {
        findUnique: jest.fn().mockResolvedValue(null),
        findMany: jest.fn().mockResolvedValue([]),
      },
      userBranch: { findMany: jest.fn().mockResolvedValue([]) },
      approvalSetting: { findUnique: jest.fn().mockResolvedValue(null) },
      opnameApproverSetting: {
        findUnique: jest.fn().mockResolvedValue(null),
        findFirst: jest.fn().mockResolvedValue(null),
      },
      role: { findFirst: jest.fn().mockResolvedValue(null) },
      user: {
        findFirst: jest.fn().mockResolvedValue(null),
        findMany: jest.fn().mockResolvedValue([]),
      },
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        RecipientResolverService,
        { provide: PrismaService, useValue: prisma },
      ],
    }).compile();

    service = module.get<RecipientResolverService>(RecipientResolverService);
  });

  describe('resolveN1Approvers', () => {
    it('resolves the parentPositionId holder scoped to the same branch', async () => {
      prisma.employee.findUnique.mockResolvedValue({
        id: 'emp-1',
        branchId: 'branch-1',
        positionId: 'pos-1',
        position: { id: 'pos-1', parentPositionId: 'pos-parent' },
      });
      prisma.employee.findMany.mockResolvedValue([
        { userId: 'u-parent' },
        { userId: 'u-parent' },
        { user: { id: 'u-2' } },
      ]);

      await expect(service.resolveN1Approvers('emp-1')).resolves.toEqual([
        'u-parent',
        'u-2',
      ]);

      expect(prisma.employee.findUnique).toHaveBeenCalledWith({
        where: { id: 'emp-1' },
        select: {
          id: true,
          branchId: true,
          positionId: true,
          position: { select: { id: true, parentPositionId: true } },
        },
      });
      expect(prisma.employee.findMany).toHaveBeenCalledWith({
        where: {
          positionId: 'pos-parent',
          isActive: true,
          deletedAt: null,
          user: { isActive: true, deletedAt: null },
          OR: [
            { branchId: null },
            { branchId: 'branch-1' },
            {
              user: {
                isActive: true,
                deletedAt: null,
                userBranches: { some: { branchId: 'branch-1' } },
              },
            },
          ],
        },
        select: { userId: true },
      });
      expect(prisma.userBranch.findMany).not.toHaveBeenCalled();
    });

    it('falls back to OWNER and SUPERADMIN when parentPositionId is null', async () => {
      prisma.employee.findUnique.mockResolvedValue({
        id: 'emp-top',
        branchId: 'branch-1',
        positionId: 'pos-top',
        position: { id: 'pos-top', parentPositionId: null },
      });
      prisma.userBranch.findMany.mockResolvedValue([
        { userId: 'u-owner' },
        { userId: 'u-owner' },
        { userId: 'u-superadmin' },
      ]);

      await expect(service.resolveN1Approvers('emp-top')).resolves.toEqual([
        'u-owner',
        'u-superadmin',
      ]);

      expect(prisma.employee.findMany).not.toHaveBeenCalled();
      expect(prisma.userBranch.findMany).toHaveBeenCalledWith({
        where: {
          role: {
            code: { in: ['OWNER', 'SUPERADMIN'] },
            isActive: true,
            deletedAt: null,
          },
          user: { isActive: true, deletedAt: null },
        },
        select: { userId: true },
      });
    });

    it('returns an empty list when the requester employee does not exist', async () => {
      prisma.employee.findUnique.mockResolvedValue(null);

      await expect(service.resolveN1Approvers('missing')).resolves.toEqual([]);
      expect(prisma.employee.findMany).not.toHaveBeenCalled();
      expect(prisma.userBranch.findMany).not.toHaveBeenCalled();
    });
  });

  describe('resolveHrFinalizers', () => {
    it('resolves company-wide CHR plus branch-scoped SPV-HRD holders', async () => {
      prisma.userBranch.findMany.mockResolvedValue([
        { userId: 'u-chr' },
        { userId: 'u-chr' },
        { userId: 'u-spv' },
        { user: { id: 'u-spv2' } },
      ]);

      await expect(service.resolveHrFinalizers('branch-1')).resolves.toEqual([
        'u-chr',
        'u-spv',
        'u-spv2',
      ]);

      expect(prisma.userBranch.findMany).toHaveBeenCalledWith({
        where: {
          OR: [
            {
              role: { code: 'CHR', isActive: true, deletedAt: null },
              user: { isActive: true, deletedAt: null },
            },
            {
              role: { code: 'SPV-HRD', isActive: true, deletedAt: null },
              branchId: 'branch-1',
              user: { isActive: true, deletedAt: null },
            },
          ],
        },
        select: { userId: true },
      });
    });

    it('omits the branch filter for SPV-HRD when no branchId is given', async () => {
      prisma.userBranch.findMany.mockResolvedValue([{ userId: 'u-spv' }]);

      await expect(service.resolveHrFinalizers(null)).resolves.toEqual(['u-spv']);

      expect(prisma.userBranch.findMany).toHaveBeenCalledWith({
        where: {
          OR: [
            {
              role: { code: 'CHR', isActive: true, deletedAt: null },
              user: { isActive: true, deletedAt: null },
            },
            {
              role: { code: 'SPV-HRD', isActive: true, deletedAt: null },
              user: { isActive: true, deletedAt: null },
            },
          ],
        },
        select: { userId: true },
      });
    });
  });

  describe('resolveApprovalSettingUsers', () => {
    it('uses configured userIds to override roles when present', async () => {
      prisma.approvalSetting.findUnique.mockResolvedValue({
        category: 'GOODS_RECEIPT',
        roles: ['CFO'],
        userIds: ['u-1', 'u-1', 'u-2'],
      });
      prisma.user.findMany.mockResolvedValue([{ id: 'u-1' }, { id: 'u-2' }]);

      await expect(
        service.resolveApprovalSettingUsers('GOODS_RECEIPT', 'branch-1'),
      ).resolves.toEqual(['u-1', 'u-2']);

      expect(prisma.approvalSetting.findUnique).toHaveBeenCalledWith({
        where: { category: 'GOODS_RECEIPT' },
      });
      expect(prisma.user.findMany).toHaveBeenCalledWith({
        where: {
          id: { in: ['u-1', 'u-2'] },
          isActive: true,
          deletedAt: null,
        },
        select: { id: true },
      });
      expect(prisma.userBranch.findMany).not.toHaveBeenCalled();
    });

    it('drops inactive or soft-deleted configured userIds', async () => {
      prisma.approvalSetting.findUnique.mockResolvedValue({
        category: 'GOODS_RECEIPT',
        roles: ['CFO'],
        userIds: ['u-1', 'u-deleted', 'u-inactive'],
      });
      prisma.user.findMany.mockResolvedValue([{ id: 'u-1' }]);

      await expect(
        service.resolveApprovalSettingUsers('GOODS_RECEIPT', 'branch-1'),
      ).resolves.toEqual(['u-1']);
      expect(prisma.userBranch.findMany).not.toHaveBeenCalled();
    });

    it('falls back to configured roles when userIds are empty', async () => {
      prisma.approvalSetting.findUnique.mockResolvedValue({
        category: 'GOODS_RECEIPT',
        roles: ['CFO', 'SPV'],
        userIds: [],
      });
      prisma.userBranch.findMany.mockResolvedValue([
        { userId: 'u-cfo' },
        { userId: 'u-spv' },
      ]);

      await expect(
        service.resolveApprovalSettingUsers('GOODS_RECEIPT', 'branch-1'),
      ).resolves.toEqual(['u-cfo', 'u-spv']);

      expect(prisma.userBranch.findMany).toHaveBeenCalledWith({
        where: {
          role: {
            code: { in: ['CFO', 'SPV'] },
            isActive: true,
            deletedAt: null,
          },
          user: { isActive: true, deletedAt: null },
          branchId: 'branch-1',
        },
        select: { userId: true },
      });
    });

    it('falls back to DEFAULT_APPROVER_ROLES when no setting exists', async () => {
      prisma.approvalSetting.findUnique.mockResolvedValue(null);
      prisma.userBranch.findMany.mockResolvedValue([{ userId: 'u-default' }]);

      await expect(
        service.resolveApprovalSettingUsers('PURCHASE_INVOICE', 'branch-2'),
      ).resolves.toEqual(['u-default']);

      expect(prisma.userBranch.findMany).toHaveBeenCalledWith({
        where: {
          role: {
            code: { in: DEFAULT_APPROVER_ROLES },
            isActive: true,
            deletedAt: null,
          },
          user: { isActive: true, deletedAt: null },
          branchId: 'branch-2',
        },
        select: { userId: true },
      });
    });
  });

  describe('resolveOpnameApprovers', () => {
    it('returns the outlet override userId when present', async () => {
      prisma.opnameApproverSetting.findUnique.mockResolvedValue({
        outletId: 'outlet-1',
        userId: 'u-override',
      });
      prisma.user.findFirst.mockResolvedValue({ id: 'u-override' });

      await expect(service.resolveOpnameApprovers('outlet-1')).resolves.toEqual([
        'u-override',
      ]);

      expect(prisma.opnameApproverSetting.findUnique).toHaveBeenCalledWith({
        where: { outletId: 'outlet-1' },
      });
      expect(prisma.user.findFirst).toHaveBeenCalledWith({
        where: { id: 'u-override', isActive: true, deletedAt: null },
        select: { id: true },
      });
      expect(prisma.opnameApproverSetting.findFirst).not.toHaveBeenCalled();
      expect(prisma.userBranch.findMany).not.toHaveBeenCalled();
    });

    it('ignores an inactive or soft-deleted outlet override user', async () => {
      prisma.opnameApproverSetting.findUnique.mockResolvedValue({
        outletId: 'outlet-1',
        userId: 'u-deleted',
      });
      prisma.user.findFirst.mockResolvedValue(null);
      prisma.opnameApproverSetting.findFirst.mockResolvedValue({
        outletId: null,
        role: 'HS',
      });
      prisma.userBranch.findMany.mockResolvedValue([{ userId: 'u-hs' }]);

      await expect(service.resolveOpnameApprovers('outlet-1')).resolves.toEqual([
        'u-hs',
      ]);
    });

    it('falls back to the global default role when no outlet override exists', async () => {
      prisma.opnameApproverSetting.findUnique.mockResolvedValue(null);
      prisma.opnameApproverSetting.findFirst.mockResolvedValue({
        outletId: null,
        role: 'HS',
      });
      prisma.userBranch.findMany.mockResolvedValue([{ userId: 'u-hs' }]);

      await expect(service.resolveOpnameApprovers('outlet-1')).resolves.toEqual([
        'u-hs',
      ]);

      expect(prisma.opnameApproverSetting.findFirst).toHaveBeenCalledWith({
        where: { outletId: null },
      });
      expect(prisma.role.findFirst).not.toHaveBeenCalled();
      expect(prisma.userBranch.findMany).toHaveBeenCalledWith({
        where: {
          role: { code: { in: ['HS'] }, isActive: true, deletedAt: null },
          user: { isActive: true, deletedAt: null },
          branchId: 'outlet-1',
        },
        select: { userId: true },
      });
    });

    it('normalizes the configured global role and falls back to HS when the role is missing', async () => {
      prisma.opnameApproverSetting.findUnique.mockResolvedValue(null);
      prisma.opnameApproverSetting.findFirst.mockResolvedValue({
        outletId: null,
        role: 'spv',
      });
      prisma.role.findFirst.mockResolvedValue(null);
      prisma.userBranch.findMany.mockResolvedValue([{ userId: 'u-hs' }]);

      await expect(service.resolveOpnameApprovers(null)).resolves.toEqual(['u-hs']);

      expect(prisma.role.findFirst).toHaveBeenCalledWith({
        where: { code: 'SPV', deletedAt: null, isActive: true },
        select: { code: true },
      });
      expect(prisma.userBranch.findMany).toHaveBeenCalledWith({
        where: {
          role: { code: { in: ['HS'] }, isActive: true, deletedAt: null },
          user: { isActive: true, deletedAt: null },
        },
        select: { userId: true },
      });
    });
  });

  describe('resolveUsersByRoles', () => {
    it('normalizes role codes, deduplicates userIds, and filters active users', async () => {
      prisma.userBranch.findMany.mockResolvedValue([
        { userId: 'u-1' },
        { userId: 'u-1' },
        { userId: 'u-2' },
        { user: { id: 'u-2' } },
        { userId: '' },
      ]);

      await expect(
        service.resolveUsersByRoles([' spv ', 'SPV', 'cso', ''], 'branch-1'),
      ).resolves.toEqual(['u-1', 'u-2']);

      expect(prisma.userBranch.findMany).toHaveBeenCalledWith({
        where: {
          role: {
            code: { in: ['SPV', 'CSO'] },
            isActive: true,
            deletedAt: null,
          },
          user: { isActive: true, deletedAt: null },
          branchId: 'branch-1',
        },
        select: { userId: true },
      });
    });

    it('omits branchId when no branch scope is requested', async () => {
      prisma.userBranch.findMany.mockResolvedValue([{ userId: 'u-global' }]);

      await expect(service.resolveUsersByRoles(['OWNER'])).resolves.toEqual([
        'u-global',
      ]);

      expect(prisma.userBranch.findMany).toHaveBeenCalledWith({
        where: {
          role: { code: { in: ['OWNER'] }, isActive: true, deletedAt: null },
          user: { isActive: true, deletedAt: null },
        },
        select: { userId: true },
      });
    });

    it('returns an empty list without querying when no role codes are supplied', async () => {
      await expect(service.resolveUsersByRoles([])).resolves.toEqual([]);
      await expect(service.resolveUsersByRoles([' ', ''])).resolves.toEqual([]);
      expect(prisma.userBranch.findMany).not.toHaveBeenCalled();
    });
  });

  describe('resolveEmployeeUserId', () => {
    it('returns the userId for an employee', async () => {
      prisma.employee.findUnique.mockResolvedValue({ userId: 'u-emp' });

      await expect(service.resolveEmployeeUserId('emp-1')).resolves.toBe('u-emp');
      expect(prisma.employee.findUnique).toHaveBeenCalledWith({
        where: { id: 'emp-1' },
        select: { userId: true },
      });
    });

    it('returns null when the employee does not exist', async () => {
      prisma.employee.findUnique.mockResolvedValue(null);

      await expect(service.resolveEmployeeUserId('missing')).resolves.toBeNull();
    });
  });
});
