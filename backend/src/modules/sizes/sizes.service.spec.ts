import { Test, TestingModule } from '@nestjs/testing';
import { NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../shared/services/prisma.service';
import { SizesService } from './sizes.service';

/**
 * Soft-deleted sizes (deletedAt != null) must stay hidden from every status
 * view. isActive=false lists live inactive rows only.
 */
describe('SizesService findAll status filter (IGDERP-158)', () => {
  let service: SizesService;
  let prisma: {
    size: {
      findMany: jest.Mock;
      count: jest.Mock;
      findFirst: jest.Mock;
      findUnique: jest.Mock;
      create: jest.Mock;
      update: jest.Mock;
    };
  };

  beforeEach(async () => {
    prisma = {
      size: {
        findMany: jest.fn().mockResolvedValue([]),
        count: jest.fn().mockResolvedValue(0),
        findFirst: jest.fn().mockResolvedValue(null),
        findUnique: jest.fn().mockResolvedValue(null),
        create: jest.fn(),
        update: jest.fn(),
      },
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        SizesService,
        { provide: PrismaService, useValue: prisma },
      ],
    }).compile();

    service = module.get<SizesService>(SizesService);
  });

  function lastWhere() {
    expect(prisma.size.findMany).toHaveBeenCalled();
    return prisma.size.findMany.mock.calls[0][0].where;
  }

  it('status=inactive queries live inactive rows only (deletedAt null + isActive false)', async () => {
    await service.findAll({ status: 'inactive' } as any);

    expect(lastWhere()).toEqual(
      expect.objectContaining({
        deletedAt: null,
        isActive: false,
      }),
    );
    expect(prisma.size.count).toHaveBeenCalledWith({
      where: expect.objectContaining({
        deletedAt: null,
        isActive: false,
      }),
    });
  });

  it('default query returns active-only (deletedAt null + isActive true)', async () => {
    await service.findAll({} as any);

    expect(lastWhere()).toEqual(
      expect.objectContaining({ deletedAt: null, isActive: true }),
    );
  });

  it('status=active queries non-deleted active rows', async () => {
    await service.findAll({ status: 'active' } as any);

    expect(lastWhere()).toEqual(
      expect.objectContaining({ deletedAt: null, isActive: true }),
    );
  });

  it('status=all lifts isActive but still excludes deleted rows', async () => {
    await service.findAll({ status: 'all' } as any);

    const where = lastWhere();
    expect(where.deletedAt).toBeNull();
    expect(where).not.toHaveProperty('isActive');
  });

  it('includeInactive without status lifts isActive but still excludes deleted rows', async () => {
    await service.findAll({ includeInactive: true } as any);

    const where = lastWhere();
    expect(where.deletedAt).toBeNull();
    expect(where).not.toHaveProperty('isActive');
  });

  it('delete true soft-deletes and scopes product guard to live rows', async () => {
    prisma.size.findFirst.mockResolvedValue({ id: 's1', _count: { products: 0 } });
    prisma.size.update.mockResolvedValue({ id: 's1' });

    await service.delete('s1');

    expect(prisma.size.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 's1', deletedAt: null },
        include: expect.objectContaining({
          _count: {
            select: { products: { where: { deletedAt: null } } },
          },
        }),
      }),
    );
    expect(prisma.size.update).toHaveBeenCalledWith({
      where: { id: 's1' },
      data: { isActive: false, deletedAt: expect.any(Date) },
    });
  });

  it('findById and update 404 on soft-deleted rows', async () => {
    prisma.size.findFirst.mockResolvedValue(null);
    await expect(service.findById('deleted-id')).rejects.toBeInstanceOf(NotFoundException);
    await expect(service.update('deleted-id', {} as any)).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('create code uniqueness check only considers live rows', async () => {
    prisma.size.create.mockImplementation(async ({ data }: any) => ({
      id: 's-new',
      ...data,
      _count: { products: 0 },
    }));
    await service.create({ code: 'AAAAAAAAAA', name: 'XL' } as any);
    expect(prisma.size.findFirst).toHaveBeenCalledWith({
      where: { code: 'AAAAAAAAAA', deletedAt: null },
    });
  });
});
