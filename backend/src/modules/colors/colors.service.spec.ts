import { Test, TestingModule } from '@nestjs/testing';
import { NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../shared/services/prisma.service';
import { ColorsService } from './colors.service';

/**
 * IGDERP-316 — colors list gains totalSku/totalStock aggregates.
 * (Color keeps its legacy code generator — no code anywhere in UI.)
 */
describe('ColorsService master rework (IGDERP-316)', () => {
  let service: ColorsService;
  let prisma: any;

  beforeEach(async () => {
    prisma = {
      color: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: 'c1',
            code: 'CLR-LEGACY',
            name: 'Red',
            isActive: true,
            createdAt: new Date(),
            updatedAt: new Date(),
            _count: { products: 2 },
          },
        ]),
        count: jest.fn().mockResolvedValue(1),
        findFirst: jest.fn().mockResolvedValue(null),
        findUnique: jest.fn().mockResolvedValue(null),
        update: jest.fn(),
      },
      product: {
        findMany: jest.fn().mockResolvedValue([
          { id: 'p1', colorId: 'c1' },
          { id: 'p2', colorId: 'c1' },
        ]),
      },
      productStock: {
        groupBy: jest.fn().mockResolvedValue([
          { productId: 'p1', _sum: { quantityAvailable: 4 } },
          { productId: 'p2', _sum: { quantityAvailable: null } },
        ]),
      },
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [ColorsService, { provide: PrismaService, useValue: prisma }],
    }).compile();

    service = module.get<ColorsService>(ColorsService);
  });

  it('returns totalSku and summed totalStock (null sums count as 0)', async () => {
    const res = await service.findAll({} as any);
    expect(res.data[0]).toMatchObject({ totalSku: 2, totalStock: 4 });
  });

  it('degrades to zero stock when the aggregate query fails', async () => {
    prisma.product.findMany.mockRejectedValue(new Error('no table'));
    const res = await service.findAll({} as any);
    expect(res.data[0]).toMatchObject({ totalSku: 2, totalStock: 0 });
  });

  it('inactive filter excludes soft-deleted rows', async () => {
    await service.findAll({ status: 'inactive' } as any);
    expect(prisma.color.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ deletedAt: null, isActive: false }),
      }),
    );
  });

  it('delete true soft-deletes and scopes product guard to live rows', async () => {
    prisma.color.findFirst.mockResolvedValue({ id: 'c1', _count: { products: 0 } });
    prisma.color.update.mockResolvedValue({ id: 'c1' });

    await service.delete('c1');

    expect(prisma.color.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'c1', deletedAt: null },
        include: expect.objectContaining({
          _count: {
            select: { products: { where: { deletedAt: null } } },
          },
        }),
      }),
    );
    expect(prisma.color.update).toHaveBeenCalledWith({
      where: { id: 'c1' },
      data: { isActive: false, deletedAt: expect.any(Date) },
    });
  });

  it('findById and update 404 on soft-deleted rows', async () => {
    prisma.color.findFirst.mockResolvedValue(null);
    await expect(service.findById('deleted-id')).rejects.toBeInstanceOf(NotFoundException);
    await expect(service.update('deleted-id', {} as any)).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });
});
