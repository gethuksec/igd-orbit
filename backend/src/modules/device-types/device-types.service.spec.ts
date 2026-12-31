import { BadRequestException, NotFoundException } from '@nestjs/common';
import { DeviceTypesService } from './device-types.service';

describe('DeviceTypesService (IGDERP-169)', () => {
  let service: DeviceTypesService;
  let prisma: any;

  beforeEach(() => {
    prisma = {
      deviceType: {
        findMany: jest.fn(),
        findFirst: jest.fn(),
        findUnique: jest.fn(),
        create: jest.fn(),
        update: jest.fn(),
        delete: jest.fn(),
        count: jest.fn(),
      },
      serviceOrder: { count: jest.fn() },
    };
    service = new DeviceTypesService(prisma);
    jest.clearAllMocks();
  });

  it('findActive returns active non-deleted types ordered', async () => {
    prisma.deviceType.findMany.mockResolvedValue([{ code: 'handphone' }]);
    const out = await service.findActive();
    expect(prisma.deviceType.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { isActive: true, deletedAt: null } }),
    );
    expect(out).toEqual([{ code: 'handphone' }]);
  });

  it('findAll inactive filter excludes soft-deleted rows', async () => {
    prisma.deviceType.findMany.mockResolvedValue([]);
    prisma.deviceType.count.mockResolvedValue(0);
    await service.findAll({ status: 'inactive' } as any);
    expect(prisma.deviceType.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ isActive: false, deletedAt: null }),
      }),
    );
  });

  it('create derives code from name and rejects live duplicates only', async () => {
    prisma.deviceType.findFirst.mockResolvedValue(null);
    prisma.deviceType.create.mockImplementation((args: any) => Promise.resolve({ id: 'dt-1', ...args.data }));

    const out: any = await service.create({ name: 'Smart TV' } as any);
    expect(out.code).toBe('smart-tv');
    expect(prisma.deviceType.findFirst).toHaveBeenCalledWith({
      where: { OR: [{ code: 'smart-tv' }, { name: 'Smart TV' }], deletedAt: null },
    });

    prisma.deviceType.findFirst.mockResolvedValue({ id: 'dt-x' });
    await expect(service.create({ name: 'Smart TV' } as any)).rejects.toThrow(BadRequestException);
  });

  it('delete blocked when used by service orders', async () => {
    prisma.deviceType.findFirst.mockResolvedValue({ id: 'dt-1', code: 'handphone' });
    prisma.serviceOrder.count.mockResolvedValue(3);
    await expect(service.delete('dt-1')).rejects.toThrow(/dipakai 3 service order/);

    prisma.serviceOrder.count.mockResolvedValue(0);
    prisma.deviceType.update.mockResolvedValue({ id: 'dt-1' });
    await service.delete('dt-1');
    expect(prisma.deviceType.update).toHaveBeenCalledWith({
      where: { id: 'dt-1' },
      data: { isActive: false, deletedAt: expect.any(Date) },
    });
    expect(prisma.deviceType.delete).not.toHaveBeenCalled();
  });

  it('findById throws NotFound for missing/deleted id', async () => {
    prisma.deviceType.findFirst.mockResolvedValue(null);
    await expect(service.findById('nope')).rejects.toThrow(NotFoundException);
    expect(prisma.deviceType.findFirst).toHaveBeenCalledWith({
      where: { id: 'nope', deletedAt: null },
    });
  });

  it('update 404s for deleted rows', async () => {
    prisma.deviceType.findFirst.mockResolvedValue(null);
    await expect(service.update('deleted-id', { name: 'X' } as any)).rejects.toThrow(
      NotFoundException,
    );
    expect(prisma.deviceType.findFirst).toHaveBeenCalledWith({
      where: { id: 'deleted-id', deletedAt: null },
    });
  });
});
