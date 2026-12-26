import { BadRequestException } from '@nestjs/common';
import { ServiceOrdersController } from './service-orders.controller';
import { ServiceOrdersService } from './service-orders.service';

describe('ServiceOrders Smart Repair enhancements', () => {
  describe('GET /service-orders/export scoping', () => {
    const makeRes = () =>
      ({ setHeader: jest.fn(), send: jest.fn() }) as any;

    const makeController = () => {
      const service = {
        exportQueue: jest.fn().mockResolvedValue({
          buffer: Buffer.from('xlsx'),
          filename: 'antrian-service-2026-12-26.xlsx',
        }),
      };
      const controller = new ServiceOrdersController(service as any);
      return { controller, service };
    };

    it('forces technicianId to the logged-in user when queue_all is missing', async () => {
      const { controller, service } = makeController();
      const tcUser = {
        id: 'tech-1',
        roles: ['TC'],
        branchIds: ['br-1'],
        permissions: [],
      };
      const res = makeRes();
      await controller.exportQueue(
        { user: tcUser } as any,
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
      expect(res.setHeader).toHaveBeenCalledWith(
        'Content-Type',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      );
      expect(res.setHeader).toHaveBeenCalledWith(
        'Content-Disposition',
        'attachment; filename="antrian-service-2026-12-26.xlsx"',
      );
      expect(res.send).toHaveBeenCalledWith(Buffer.from('xlsx'));
    });

    it('scope=mine forces own orders even when queue_all is allowed', async () => {
      const { controller, service } = makeController();
      const csUser = {
        id: 'cs-1',
        roles: ['CS'],
        branchIds: ['br-1'],
        permissions: ['action.service.smart_repair.queue_all'],
      };
      await controller.exportQueue(
        { user: csUser } as any,
        makeRes(),
        'br-1',
        'active',
        'tech-2',
        undefined,
        'mine',
      );
      expect(service.exportQueue).toHaveBeenCalledWith(
        { branchId: 'br-1', all: false },
        'active',
        'cs-1',
        undefined,
        expect.any(Object),
      );
    });

    it('queue_all scope=all allows technician filter and branch selection', async () => {
      const { controller, service } = makeController();
      const csUser = {
        id: 'cs-1',
        roles: ['CS'],
        branchIds: ['br-1'],
        permissions: ['action.service.smart_repair.queue_all'],
      };
      await controller.exportQueue(
        { user: csUser } as any,
        makeRes(),
        'br-1',
        'active',
        'tech-2',
        undefined,
        'all',
      );
      expect(service.exportQueue).toHaveBeenCalledWith(
        { branchId: 'br-1', all: false },
        'active',
        'tech-2',
        undefined,
        expect.any(Object),
      );
    });

    it('service export applies active status, search fields, and xlsx filename', async () => {
      const prisma = {
        serviceOrder: {
          findMany: jest.fn().mockResolvedValue([
            {
              serviceNumber: 'SRV-1',
              status: 'in-progress',
              customerName: 'Ahmad',
              customerPhone: '081234567890',
              deviceType: 'handphone',
              deviceUnit: 'Samsung A54',
              deviceColor: 'Hitam',
              deviceSerial: 'SN-1',
              diagnosis: 'LCD rusak',
              warrantyDays: 30,
              finalPrice: 500000,
              paymentStatus: 'pending',
              branch: { name: 'Outlet A' },
              assignedTechnician: { fullName: 'Teknisi A' },
            },
          ]),
        },
        user: { findMany: jest.fn().mockResolvedValue([]) },
      };
      const service = new ServiceOrdersService(prisma as any, {} as any, {} as any);
      const result = await service.exportQueue(
        { branchId: 'br-1', all: false },
        'active',
        'tech-1',
        'Ahmad',
        {},
      );

      const args = prisma.serviceOrder.findMany.mock.calls[0][0];
      expect(args.where.branchId).toBe('br-1');
      expect(args.where.assignedTechnicianId).toBe('tech-1');
      expect(args.where.status).toEqual({
        notIn: ['done', 'completed', 'delivered', 'cancelled'],
      });
      const serialized = JSON.stringify(args.where.AND);
      expect(serialized).toContain('Ahmad');
      expect(serialized).toContain('complaint');
      expect(serialized).toContain('layanan');
      expect(result.filename).toMatch(
        /^antrian-service-\d{4}-\d{2}-\d{2}\.xlsx$/,
      );
      expect(Buffer.isBuffer(result.buffer)).toBe(true);
      expect(result.buffer.length).toBeGreaterThan(0);
    });
  });

  describe('suggestDeviceUnits', () => {
    it('queries distinct non-empty units frequency-ranked with case-insensitive q and clamped take', async () => {
      const prisma = {
        serviceOrder: {
          groupBy: jest.fn().mockResolvedValue([
            { deviceUnit: 'Samsung A54' },
            { deviceUnit: 'Samsung A54' },
            { deviceUnit: '  ' },
            { deviceUnit: 'Xiaomi 17T' },
          ]),
        },
      };
      const service = new ServiceOrdersService(prisma as any, {} as any, {} as any);

      const result = await service.suggestDeviceUnits('sam', 999);

      expect(result).toEqual(['Samsung A54', 'Xiaomi 17T']);
      expect(prisma.serviceOrder.groupBy).toHaveBeenCalledWith(
        expect.objectContaining({
          by: ['deviceUnit'],
          _count: { deviceUnit: true },
          orderBy: { _count: { deviceUnit: 'desc' } },
          take: 50,
        }),
      );
      const args = prisma.serviceOrder.groupBy.mock.calls[0][0];
      expect(JSON.stringify(args.where)).toContain('sam');
      expect(JSON.stringify(args.where)).toContain('insensitive');

      await service.suggestDeviceUnits(undefined, 0);
      expect(prisma.serviceOrder.groupBy).toHaveBeenLastCalledWith(
        expect.objectContaining({ take: 1 }),
      );
    });
  });

  describe('completenessItems tri-state status persistence', () => {
    const items = [
      { checkpointId: 'cp-1', name: 'Charger', checked: true, status: 'ok' },
      { checkpointId: 'cp-2', name: 'SIM', checked: false, status: 'issue' },
      { checkpointId: 'cp-3', name: 'Body', checked: false, status: 'unchecked' },
    ];

    it('persists status inside completenessItems JSONB on create', async () => {
      const tx = {
        serviceOrder: {
          create: jest.fn().mockResolvedValue({ id: 'so-1', status: 'pending' }),
        },
        serviceStatusHistory: { create: jest.fn().mockResolvedValue({}) },
        servicePartsUsed: { createMany: jest.fn().mockResolvedValue({ count: 0 }) },
      };
      const prisma = {
        deviceType: { findFirst: jest.fn().mockResolvedValue({ code: 'handphone' }) },
        warehouse: {
          findFirst: jest.fn().mockResolvedValue({
            id: 'wh-1',
            code: 'WH-JBR-SPR',
            type: 'GOOD',
            scope: 'OUTLET',
            outletId: 'br-1',
            isActive: true,
          }),
          findUnique: jest.fn().mockResolvedValue({
            id: 'wh-1',
            code: 'WH-JBR-SPR',
            type: 'GOOD',
            scope: 'OUTLET',
            outletId: 'br-1',
            isActive: true,
          }),
        },
        $transaction: jest.fn((cb: (client: typeof tx) => unknown) => cb(tx)),
      };
      const service = new ServiceOrdersService(prisma as any, {} as any, {} as any);

      await service.create(
        {
          branchId: 'br-1',
          customerName: 'Ahmad',
          customerPhone: '081234567890',
          deviceType: 'handphone',
          complaint: 'Cek kelengkapan',
          completenessItems: items,
        } as any,
        'user-1',
        'br-1',
      );

      const data = tx.serviceOrder.create.mock.calls[0][0].data;
      expect(data.completenessItems).toEqual(items);
      expect(data.completenessItems[0].status).toBe('ok');
      expect(data.completenessItems[1].status).toBe('issue');
      expect(data.completenessItems[2].status).toBe('unchecked');
    });

    it('persists status inside completenessItems JSONB on update', async () => {
      const prisma = {
        serviceOrder: {
          findUnique: jest.fn().mockResolvedValue({ id: 'so-1', status: 'pending' }),
          update: jest.fn().mockResolvedValue({ id: 'so-1' }),
        },
      };
      const service = new ServiceOrdersService(prisma as any, {} as any, {} as any);

      await service.update('so-1', { completenessItems: items } as any, 'user-1');

      const data = prisma.serviceOrder.update.mock.calls[0][0].data;
      expect(data.completenessItems).toEqual(items);
      expect(data.completenessItems[0].status).toBe('ok');
      expect(data.completenessItems[1].status).toBe('issue');
    });
  });

  describe('editable warranty days', () => {
    it('allows order warranty edit in-progress and logs old -> new plus reason', async () => {
      const tx = {
        serviceOrder: {
          update: jest.fn().mockResolvedValue({ id: 'so-1', warrantyDays: 60 }),
        },
        serviceStatusHistory: { create: jest.fn().mockResolvedValue({}) },
      };
      const prisma = {
        serviceOrder: {
          findUnique: jest
            .fn()
            .mockResolvedValue({ id: 'so-1', status: 'in-progress', warrantyDays: 30 }),
        },
        $transaction: jest.fn((cb: (client: typeof tx) => unknown) => cb(tx)),
      };
      const service = new ServiceOrdersService(prisma as any, {} as any, {} as any);

      await service.updateWarranty(
        'so-1',
        { warrantyDays: 60, reason: 'goodwill' },
        'user-1',
      );

      expect(tx.serviceOrder.update).toHaveBeenCalledWith({
        where: { id: 'so-1' },
        data: { warrantyDays: 60 },
      });
      const history = tx.serviceStatusHistory.create.mock.calls[0][0].data;
      expect(history.status).toBe('in-progress');
      expect(history.changedBy).toBe('user-1');
      expect(history.notes).toContain('30');
      expect(history.notes).toContain('60');
      expect(history.notes).toContain('goodwill');
    });

    it('rejects order warranty edit when done/cancelled/ready-cancel', async () => {
      for (const status of ['done', 'cancelled', 'ready-cancel']) {
        const prisma = {
          serviceOrder: {
            findUnique: jest.fn().mockResolvedValue({
              id: 'so-1',
              status,
              warrantyDays: 30,
            }),
          },
          $transaction: jest.fn(),
        };
        const service = new ServiceOrdersService(
          prisma as any,
          {} as any,
          {} as any,
        );
        await expect(
          service.updateWarranty('so-1', { warrantyDays: 60 }, 'user-1'),
        ).rejects.toThrow(BadRequestException);
        expect(prisma.$transaction).not.toHaveBeenCalled();
      }
    });

    it('allows part warranty edit before done and logs old -> new', async () => {
      const tx = {
        servicePartsUsed: {
          update: jest.fn().mockResolvedValue({ id: 'part-1', warrantyDays: 14 }),
        },
        serviceStatusHistory: { create: jest.fn().mockResolvedValue({}) },
      };
      const prisma = {
        serviceOrder: {
          findUnique: jest
            .fn()
            .mockResolvedValue({ id: 'so-1', status: 'qc', warrantyDays: 30 }),
        },
        servicePartsUsed: {
          findUnique: jest.fn().mockResolvedValue({
            id: 'part-1',
            serviceOrderId: 'so-1',
            warrantyDays: 7,
            product: { name: 'LCD' },
          }),
        },
        $transaction: jest.fn((cb: (client: typeof tx) => unknown) => cb(tx)),
      };
      const service = new ServiceOrdersService(prisma as any, {} as any, {} as any);

      await service.updatePartWarranty(
        'so-1',
        'part-1',
        { warrantyDays: 14 },
        'user-1',
      );

      expect(tx.servicePartsUsed.update).toHaveBeenCalledWith({
        where: { id: 'part-1' },
        data: { warrantyDays: 14 },
      });
      const history = tx.serviceStatusHistory.create.mock.calls[0][0].data;
      expect(history.notes).toContain('7');
      expect(history.notes).toContain('14');
      expect(history.notes).toContain('LCD');
    });

    it('rejects part warranty edit when order is done', async () => {
      const prisma = {
        serviceOrder: {
          findUnique: jest
            .fn()
            .mockResolvedValue({ id: 'so-1', status: 'done', warrantyDays: 30 }),
        },
        servicePartsUsed: { findUnique: jest.fn() },
        $transaction: jest.fn(),
      };
      const service = new ServiceOrdersService(prisma as any, {} as any, {} as any);
      await expect(
        service.updatePartWarranty('so-1', 'part-1', { warrantyDays: 14 }, 'user-1'),
      ).rejects.toThrow(BadRequestException);
      expect(prisma.servicePartsUsed.findUnique).not.toHaveBeenCalled();
    });
  });
});
