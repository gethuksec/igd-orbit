import { ForbiddenException } from '@nestjs/common';
import { ServiceOrdersController } from './service-orders.controller';
import { ServiceOrdersService } from './service-orders.service';

describe('ServiceOrdersController permission-first access', () => {
  let controller: ServiceOrdersController;
  let service: any;

  const makeReq = (user: any) => ({ user }) as any;
  const mockScope = (
    over: Partial<{
      id: string;
      branchId: string | null;
      technicianId: string | null;
      createdById: string | null;
    }> = {},
  ) =>
    service.getOrderAccessScope.mockResolvedValue({
      id: 'so-1',
      branchId: 'br-1',
      technicianId: 'tech-1',
      createdById: 'cs-1',
      ...over,
    });

  const createOnlyUser = {
    id: 'cs-1',
    roles: ['CS'],
    branchIds: ['br-1'],
    permissions: ['action.service.smart_repair.create'],
  };
  const workOnlyUser = {
    id: 'tech-1',
    roles: ['TC'],
    branchIds: ['br-1'],
    permissions: ['action.service.smart_repair.work'],
  };
  const queueAllOnlyUser = {
    id: 'spv-1',
    roles: ['SPV'],
    branchIds: ['br-1'],
    permissions: ['action.service.smart_repair.queue_all'],
  };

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
      updateWarranty: jest.fn().mockResolvedValue({ id: 'so-1' }),
      updatePartWarranty: jest.fn().mockResolvedValue({ id: 'so-1' }),
      uploadPhotos: jest.fn().mockResolvedValue({ id: 'so-1' }),
      uploadPhotoFiles: jest.fn().mockResolvedValue({ id: 'so-1' }),
      processPayment: jest.fn().mockResolvedValue({ id: 'so-1' }),
      voidPayment: jest.fn().mockResolvedValue({ id: 'so-1' }),
      revealLock: jest.fn().mockResolvedValue({ lockType: 'none', value: null }),
      suggestTags: jest.fn().mockResolvedValue([]),
      suggestDeviceUnits: jest.fn().mockResolvedValue([]),
      exportQueue: jest.fn().mockResolvedValue({
        buffer: Buffer.from('xlsx'),
        filename: 'antrian-service-2026-12-26.xlsx',
      }),
    };
    controller = new ServiceOrdersController(service as ServiceOrdersService);
  });

  describe('create-only user', () => {
    it('can create a Smart Repair order in their branch', async () => {
      const dto = { branchId: 'br-1', serviceSubType: 'quick' } as any;
      await controller.create(dto, makeReq(createOnlyUser));
      expect(service.create).toHaveBeenCalledWith(dto, 'cs-1', 'br-1');
    });

    it('scopes list/export to orders they created and ignores technician filter', async () => {
      await controller.findAll(
        makeReq(createOnlyUser),
        undefined,
        undefined,
        'tech-2',
        'searchterm',
        undefined,
        undefined,
        undefined,
        undefined,
        'other-creator',
      );
      expect(service.findAll).toHaveBeenCalledWith(
        { branchIds: ['br-1'], all: false },
        undefined,
        undefined,
        'searchterm',
        expect.objectContaining({ createdBy: 'cs-1' }),
      );

      const res = { setHeader: jest.fn(), send: jest.fn() } as any;
      await controller.exportQueue(
        makeReq(createOnlyUser),
        res,
        undefined,
        'active',
        'tech-2',
      );
      expect(service.exportQueue).toHaveBeenCalledWith(
        { branchIds: ['br-1'], all: false },
        'active',
        undefined,
        undefined,
        expect.objectContaining({ createdBy: 'cs-1' }),
      );
    });

    it('can read detail only when they created the order', async () => {
      mockScope({ createdById: 'cs-1', technicianId: 'tech-2' });
      await controller.findById('so-1', makeReq(createOnlyUser));
      expect(service.findById).toHaveBeenCalledWith('so-1', false);

      service.findById.mockClear();
      mockScope({ createdById: 'other-cs', technicianId: 'tech-2' });
      await expect(
        controller.findById('so-1', makeReq(createOnlyUser)),
      ).rejects.toThrow(ForbiddenException);
      expect(service.findById).not.toHaveBeenCalled();
    });

    it('is read-only for mutation endpoints', async () => {
      mockScope({ branchId: 'br-1', createdById: 'cs-1' });
      await expect(
        controller.updateStatus(
          'so-1',
          { status: 'in-progress' } as any,
          makeReq(createOnlyUser),
        ),
      ).rejects.toThrow(ForbiddenException);
      expect(service.updateStatus).not.toHaveBeenCalled();

      await expect(
        controller.processPayment(
          'so-1',
          { amount: 1 } as any,
          makeReq(createOnlyUser),
        ),
      ).rejects.toThrow(ForbiddenException);
      expect(service.processPayment).not.toHaveBeenCalled();
    });
  });

  describe('work-only user (mine)', () => {
    it('forces list/export technician scoping to self', async () => {
      await controller.findAll(
        makeReq(workOnlyUser),
        undefined,
        undefined,
        'tech-2',
        'searchterm',
      );
      expect(service.findAll).toHaveBeenCalledWith(
        { branchIds: ['br-1'], all: false },
        undefined,
        'tech-1',
        'searchterm',
        expect.any(Object),
      );

      const res = { setHeader: jest.fn(), send: jest.fn() } as any;
      await controller.exportQueue(
        makeReq(workOnlyUser),
        res,
        undefined,
        'active',
        'tech-2',
        'Ahmad',
      );
      expect(service.exportQueue).toHaveBeenCalledWith(
        { branchIds: ['br-1'], all: false },
        'active',
        'tech-1',
        'Ahmad',
        expect.any(Object),
      );
    });

    it('can read and mutate only their own assigned order', async () => {
      mockScope({ technicianId: 'tech-1' });
      await controller.findById('so-1', makeReq(workOnlyUser));
      expect(service.findById).toHaveBeenCalledWith('so-1', true);

      await controller.updateStatus(
        'so-1',
        { status: 'in-progress' } as any,
        makeReq(workOnlyUser),
      );
      expect(service.updateStatus).toHaveBeenCalledWith(
        'so-1',
        { status: 'in-progress' },
        'tech-1',
      );

      service.updateStatus.mockClear();
      mockScope({ technicianId: 'tech-2' });
      await expect(
        controller.updateStatus(
          'so-1',
          { status: 'in-progress' } as any,
          makeReq(workOnlyUser),
        ),
      ).rejects.toThrow(ForbiddenException);
      expect(service.updateStatus).not.toHaveBeenCalled();
    });

    it('cannot create Smart Repair orders', async () => {
      await expect(
        controller.create(
          { branchId: 'br-1', serviceSubType: 'quick' } as any,
          makeReq(workOnlyUser),
        ),
      ).rejects.toThrow(ForbiddenException);
      expect(service.create).not.toHaveBeenCalled();
    });
  });

  describe('queue_all-only user (read-only)', () => {
    it('can read the full branch queue and any order detail in branch', async () => {
      await controller.findAll(
        makeReq(queueAllOnlyUser),
        'br-1',
        undefined,
        'tech-2',
      );
      expect(service.findAll).toHaveBeenCalledWith(
        { branchId: 'br-1', all: false },
        undefined,
        'tech-2',
        undefined,
        expect.any(Object),
      );

      mockScope({ branchId: 'br-1', technicianId: 'tech-2' });
      await controller.findById('so-1', makeReq(queueAllOnlyUser));
      expect(service.findById).toHaveBeenCalledWith('so-1', false);
    });

    it('is rejected on every mutation endpoint', async () => {
      mockScope({ branchId: 'br-1', technicianId: 'tech-2' });
      await expect(
        controller.updateStatus(
          'so-1',
          { status: 'ready' } as any,
          makeReq(queueAllOnlyUser),
        ),
      ).rejects.toThrow(ForbiddenException);
      await expect(
        controller.revealLock('so-1', makeReq(queueAllOnlyUser)),
      ).rejects.toThrow(ForbiddenException);
      await expect(
        controller.addParts('so-1', { parts: [] } as any, makeReq(queueAllOnlyUser)),
      ).rejects.toThrow(ForbiddenException);
      await expect(
        controller.voidPayment(
          'so-1',
          { reason: 'x' } as any,
          makeReq(queueAllOnlyUser),
        ),
      ).rejects.toThrow(ForbiddenException);
      expect(service.updateStatus).not.toHaveBeenCalled();
      expect(service.revealLock).not.toHaveBeenCalled();
      expect(service.addParts).not.toHaveBeenCalled();
      expect(service.voidPayment).not.toHaveBeenCalled();
    });
  });

  describe('cross-branch and zero-contract fail-closed', () => {
    it('rejects cross-branch detail and mutations with 403', async () => {
      mockScope({ branchId: 'br-2', technicianId: 'tech-1' });
      await expect(
        controller.findById('so-1', makeReq(workOnlyUser)),
      ).rejects.toThrow(ForbiddenException);
      await expect(
        controller.updateStatus(
          'so-1',
          { status: 'in-progress' } as any,
          makeReq(workOnlyUser),
        ),
      ).rejects.toThrow(ForbiddenException);
      expect(service.findById).not.toHaveBeenCalled();
      expect(service.updateStatus).not.toHaveBeenCalled();

      await expect(
        controller.findAll(makeReq(workOnlyUser), 'br-2'),
      ).rejects.toThrow(ForbiddenException);
      expect(service.findAll).not.toHaveBeenCalled();
    });

    it('rejects users without an active branch contract', async () => {
      const zeroContractUser = {
        id: 'cs-1',
        roles: ['CS'],
        branchIds: [],
        permissions: [
          'action.service.smart_repair.create',
          'action.service.smart_repair.queue_all',
        ],
      };
      await expect(
        controller.findAll(makeReq(zeroContractUser)),
      ).rejects.toThrow(ForbiddenException);
      await expect(
        controller.suggestTags(makeReq(zeroContractUser)),
      ).rejects.toThrow(ForbiddenException);
      await expect(
        controller.suggestDeviceUnits(makeReq(zeroContractUser)),
      ).rejects.toThrow(ForbiddenException);
      expect(service.findAll).not.toHaveBeenCalled();
      expect(service.suggestTags).not.toHaveBeenCalled();
      expect(service.suggestDeviceUnits).not.toHaveBeenCalled();
    });

    it('allows global roles across branches without explicit permissions', async () => {
      const owner = {
        id: 'owner-1',
        roles: ['OWNER'],
        branchIds: [],
        permissions: [],
      };
      mockScope({ branchId: 'br-9', technicianId: 'tech-2' });
      await controller.updateStatus(
        'so-1',
        { status: 'ready' } as any,
        makeReq(owner),
      );
      expect(service.updateStatus).toHaveBeenCalledWith(
        'so-1',
        { status: 'ready' },
        'owner-1',
      );
    });
  });
});
