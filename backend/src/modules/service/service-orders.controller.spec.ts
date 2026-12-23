import { ForbiddenException } from '@nestjs/common';
import { ServiceOrdersController } from './service-orders.controller';
import { ServiceOrdersService } from './service-orders.service';

describe('ServiceOrdersController access hardening', () => {
  let controller: ServiceOrdersController;
  let service: any;

  const makeReq = (user: any) => ({ user }) as any;
  const mockScope = (over: Partial<{ id: string; branchId: string | null; technicianId: string | null }> = {}) =>
    service.getOrderAccessScope.mockResolvedValue({
      id: 'so-1',
      branchId: 'br-1',
      technicianId: 'tech-1',
      ...over,
    });

  beforeEach(() => {
    service = {
      getOrderAccessScope: jest.fn(),
      create: jest.fn().mockResolvedValue({ id: 'so-1' }),
      findAll: jest.fn().mockResolvedValue([]),
      findById: jest.fn().mockResolvedValue({ id: 'so-1', branchId: 'br-1' }),
      update: jest.fn().mockResolvedValue({ id: 'so-1' }),
      assignTechnician: jest.fn().mockResolvedValue({ id: 'so-1' }),
      updateStatus: jest.fn().mockResolvedValue({ id: 'so-1' }),
      addTime: jest.fn().mockResolvedValue({ id: 'so-1' }),
      addLayanan: jest.fn().mockResolvedValue({ id: 'so-1' }),
      removeLayanan: jest.fn().mockResolvedValue({ id: 'so-1' }),
      updateLayananTags: jest.fn().mockResolvedValue({ id: 'so-1' }),
      addParts: jest.fn().mockResolvedValue({ id: 'so-1' }),
      removePart: jest.fn().mockResolvedValue({ id: 'so-1' }),
      uploadPhotos: jest.fn().mockResolvedValue({ id: 'so-1' }),
      uploadPhotoFiles: jest.fn().mockResolvedValue({ id: 'so-1' }),
      processPayment: jest.fn().mockResolvedValue({ id: 'so-1' }),
      voidPayment: jest.fn().mockResolvedValue({ id: 'so-1' }),
      revealLock: jest.fn().mockResolvedValue({ lockType: 'none', value: null }),
    };
    controller = new ServiceOrdersController(service as ServiceOrdersService);
  });

  describe('branch isolation', () => {
    const csUser = {
      id: 'cs-1',
      roles: ['CS'],
      branchIds: ['br-1'],
      permissions: [],
    };

    const crossBranchCases: Array<[string, (req: any) => Promise<any>, string]> = [
      ['findById', (req) => controller.findById('so-1', req), 'findById'],
      ['revealLock', (req) => controller.revealLock('so-1', req), 'revealLock'],
      [
        'updateStatus',
        (req) => controller.updateStatus('so-1', { status: 'in-progress' } as any, req),
        'updateStatus',
      ],
      [
        'addParts',
        (req) => controller.addParts('so-1', { parts: [] } as any, req),
        'addParts',
      ],
      [
        'processPayment',
        (req) => controller.processPayment('so-1', { amount: 1 } as any, req),
        'processPayment',
      ],
      [
        'voidPayment',
        (req) => controller.voidPayment('so-1', { reason: 'x' } as any, req),
        'voidPayment',
      ],
    ];

    it.each(crossBranchCases)(
      'rejects cross-branch %s with 403',
      async (_label, invoke, serviceMethodName) => {
        mockScope({ branchId: 'br-2', technicianId: 'tech-1' });
        await expect(invoke(makeReq(csUser))).rejects.toThrow(
          'Anda tidak memiliki akses ke cabang order ini',
        );
        expect(service[serviceMethodName]).not.toHaveBeenCalled();
      },
    );

    it('rejects falsy order.branchId for non-global user with 403', async () => {
      mockScope({ branchId: null });
      await expect(controller.findById('so-1', makeReq(csUser))).rejects.toThrow(ForbiddenException);
      await expect(controller.findById('so-1', makeReq(csUser))).rejects.toThrow(
        'Anda tidak memiliki akses ke cabang order ini',
      );
      expect(service.findById).not.toHaveBeenCalled();
    });

    it('rejects empty user.branchIds for non-global user with 403', async () => {
      mockScope({ branchId: 'br-1' });
      const userWithoutBranches = { ...csUser, branchIds: [] };
      await expect(controller.findById('so-1', makeReq(userWithoutBranches))).rejects.toThrow(
        'Anda tidak memiliki akses ke cabang order ini',
      );
      expect(service.findById).not.toHaveBeenCalled();
    });
  });

  describe('technician ownership and forced my-orders scoping', () => {
    const tcUser = {
      id: 'tech-1',
      roles: ['TC'],
      branchIds: ['br-1'],
      permissions: [],
    };

    it('findAll forces technicianId to req.user.id when TC lacks queue_all', async () => {
      await controller.findAll(makeReq(tcUser), undefined, undefined, 'tech-2', 'searchterm');
      expect(service.findAll).toHaveBeenCalledWith(
        { branchIds: ['br-1'], all: false },
        undefined,
        'tech-1',
        'searchterm',
        expect.any(Object),
      );
    });

    it('updateStatus succeeds on own order and throws 403 on another technician order', async () => {
      mockScope({ technicianId: 'tech-1' });
      await controller.updateStatus('so-1', { status: 'in-progress' } as any, makeReq(tcUser));
      expect(service.updateStatus).toHaveBeenCalledWith(
        'so-1',
        { status: 'in-progress' },
        'tech-1',
      );

      service.updateStatus.mockClear();
      mockScope({ technicianId: 'tech-2' });
      await expect(
        controller.updateStatus('so-1', { status: 'in-progress' } as any, makeReq(tcUser)),
      ).rejects.toThrow('Order ini tidak ditugaskan kepada Anda');
      expect(service.updateStatus).not.toHaveBeenCalled();
    });

    it('revealLock succeeds on own order and throws 403 on another technician order', async () => {
      mockScope({ technicianId: 'tech-1' });
      await controller.revealLock('so-1', makeReq(tcUser));
      expect(service.revealLock).toHaveBeenCalledWith('so-1', 'tech-1');

      service.revealLock.mockClear();
      mockScope({ technicianId: 'tech-2' });
      await expect(controller.revealLock('so-1', makeReq(tcUser))).rejects.toThrow(
        'Order ini tidak ditugaskan kepada Anda',
      );
      expect(service.revealLock).not.toHaveBeenCalled();
    });

    it('revealLock still denies TC without elevated role on another technician order even with queue_all', async () => {
      const tcQueueUser = {
        ...tcUser,
        permissions: [
          'action.service.smart_repair.queue_all',
          'action.service.smart_repair.work',
        ],
      };
      mockScope({ technicianId: 'tech-2' });
      await expect(controller.revealLock('so-1', makeReq(tcQueueUser))).rejects.toThrow(
        'Order ini tidak ditugaskan kepada Anda',
      );
      expect(service.revealLock).not.toHaveBeenCalled();
    });

    it('findById includes password only for TC own order', async () => {
      mockScope({ technicianId: 'tech-1' });
      await controller.findById('so-1', makeReq(tcUser));
      expect(service.findById).toHaveBeenCalledWith('so-1', true);

      service.findById.mockClear();
      const tcQueueUser = {
        ...tcUser,
        permissions: ['action.service.smart_repair.queue_all'],
      };
      mockScope({ technicianId: 'tech-2' });
      await controller.findById('so-1', makeReq(tcQueueUser));
      expect(service.findById).toHaveBeenCalledWith('so-1', false);
    });
  });

  describe('queue_all and operational roles', () => {
    it('CS with queue_all is allowed on any order in their branch, 403 on other branch', async () => {
      const csUser = {
        id: 'cs-1',
        roles: ['CS'],
        branchIds: ['br-1'],
        permissions: ['action.service.smart_repair.queue_all'],
      };
      mockScope({ branchId: 'br-1', technicianId: 'tech-2' });
      await controller.findById('so-1', makeReq(csUser));
      expect(service.findById).toHaveBeenCalledWith('so-1', false);

      service.findById.mockClear();
      mockScope({ branchId: 'br-2', technicianId: 'tech-2' });
      await expect(controller.findById('so-1', makeReq(csUser))).rejects.toThrow(
        'Anda tidak memiliki akses ke cabang order ini',
      );
      expect(service.findById).not.toHaveBeenCalled();
    });

    it('HS with queue_all and work permission is allowed on any order in their branch, 403 on other branch', async () => {
      const hsUser = {
        id: 'hs-1',
        roles: ['HS'],
        branchIds: ['br-1'],
        permissions: [
          'action.service.smart_repair.queue_all',
          'action.service.smart_repair.work',
        ],
      };
      mockScope({ branchId: 'br-1', technicianId: 'tech-2' });
      await controller.updateStatus('so-1', { status: 'ready' } as any, makeReq(hsUser));
      expect(service.updateStatus).toHaveBeenCalledWith(
        'so-1',
        { status: 'ready' },
        'hs-1',
      );

      service.updateStatus.mockClear();
      mockScope({ branchId: 'br-2', technicianId: 'tech-2' });
      await expect(
        controller.updateStatus('so-1', { status: 'ready' } as any, makeReq(hsUser)),
      ).rejects.toThrow('Anda tidak memiliki akses ke cabang order ini');
      expect(service.updateStatus).not.toHaveBeenCalled();
    });
  });

  describe('global role bypass', () => {
    it('allows OWNER across branches and ownership without permissions', async () => {
      const owner = { id: 'owner-1', roles: ['OWNER'], branchIds: [], permissions: [] };
      mockScope({ branchId: 'br-9', technicianId: 'tech-2' });
      await controller.updateStatus('so-1', { status: 'ready' } as any, makeReq(owner));
      expect(service.updateStatus).toHaveBeenCalledWith(
        'so-1',
        { status: 'ready' },
        'owner-1',
      );
    });

    it('allows SUPERADMIN across branches and ownership', async () => {
      const superadmin = {
        id: 'sa-1',
        roles: ['SUPERADMIN'],
        branchIds: [],
        permissions: [],
      };
      mockScope({ branchId: 'br-9', technicianId: 'tech-2' });
      await controller.updateStatus('so-1', { status: 'ready' } as any, makeReq(superadmin));
      expect(service.updateStatus).toHaveBeenCalledWith(
        'so-1',
        { status: 'ready' },
        'sa-1',
      );
    });

    it('recognizes global role from singular role.code', async () => {
      const superadmin = {
        id: 'sa-2',
        role: { code: 'SUPERADMIN' },
        branchIds: [],
        permissions: [],
      };
      mockScope({ branchId: 'br-9', technicianId: 'tech-2' });
      await controller.update('so-1', {} as any, makeReq(superadmin));
      expect(service.update).toHaveBeenCalledWith('so-1', {}, 'sa-2');
    });
  });

  describe('Smart Repair permission enforcement', () => {
    it('rejects smart-repair create when user has only work permission', async () => {
      const user = {
        id: 'cs-1',
        roles: ['CS'],
        branchIds: ['br-1'],
        permissions: ['action.service.smart_repair.work'],
      };
      const dto = { branchId: 'br-1', serviceSubType: 'quick' } as any;
      await expect(controller.create(dto, makeReq(user))).rejects.toThrow(
        'Anda tidak memiliki izin Smart Repair untuk aksi ini',
      );
      expect(service.create).not.toHaveBeenCalled();
    });

    it('does not enforce smart-repair create permission when serviceSubType is omitted', async () => {
      const user = {
        id: 'cs-1',
        roles: ['CS'],
        branchIds: ['br-1'],
        permissions: ['action.service.smart_repair.work'],
      };
      const dto = { branchId: 'br-1' } as any;
      await controller.create(dto, makeReq(user));
      expect(service.create).toHaveBeenCalledWith(dto, 'cs-1', 'br-1');
    });

    it('rejects status update when user has only create permission', async () => {
      const user = {
        id: 'cs-1',
        roles: ['CS'],
        branchIds: ['br-1'],
        permissions: ['action.service.smart_repair.create'],
      };
      mockScope({ branchId: 'br-1', technicianId: 'tech-2' });
      await expect(
        controller.updateStatus('so-1', { status: 'in-progress' } as any, makeReq(user)),
      ).rejects.toThrow('Anda tidak memiliki izin Smart Repair untuk aksi ini');
      expect(service.updateStatus).not.toHaveBeenCalled();
    });

    it('falls back cleanly when no smart_repair permissions are configured (Option-1 rollout)', async () => {
      const user = {
        id: 'cs-1',
        roles: ['CS'],
        branchIds: ['br-1'],
        permissions: ['service.order.view'],
      };
      const dto = { branchId: 'br-1', serviceSubType: 'quick' } as any;
      await controller.create(dto, makeReq(user));
      expect(service.create).toHaveBeenCalledWith(dto, 'cs-1', 'br-1');

      mockScope({ branchId: 'br-1', technicianId: 'tech-2' });
      await controller.updateStatus('so-1', { status: 'in-progress' } as any, makeReq(user));
      expect(service.updateStatus).toHaveBeenCalledWith(
        'so-1',
        { status: 'in-progress' },
        'cs-1',
      );
    });
  });
});
