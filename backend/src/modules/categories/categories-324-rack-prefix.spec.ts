import { Test, TestingModule } from '@nestjs/testing';
import { ConflictException } from '@nestjs/common';
import { PrismaService } from '../../shared/services/prisma.service';
import { CategoriesService } from './categories.service';
import { CreateCategoryDto } from './dto';

/**
 * Category rack-prefix rules (IGDERP-324 R1 + R4 lock).
 * - name minimum 5 chars (DTO + service guard)
 * - rackPrefix auto-suggested at create, frozen on rename, admin-overridable
 */
describe('CategoriesService rack prefix (IGDERP-324)', () => {
  let service: CategoriesService;
  let prisma: any;

  beforeEach(async () => {
    prisma = {
      category: {
        findUnique: jest.fn(),
        findFirst: jest.fn(),
        findMany: jest.fn().mockResolvedValue([]),
        create: jest.fn().mockImplementation(async ({ data }: any) => ({
          id: 'cat-new',
          ...data,
          parentCategory: null,
          _count: { products: 0, childCategories: 0 },
        })),
        update: jest.fn().mockImplementation(async ({ data }: any) => ({
          id: 'cat-1',
          code: 'CODE000001',
          ...data,
          parentCategory: null,
          _count: { products: 0, childCategories: 0 },
        })),
      },
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [CategoriesService, { provide: PrismaService, useValue: prisma }],
    }).compile();

    service = module.get<CategoriesService>(CategoriesService);
  });

  it('auto-suggests rackPrefix from the name at create (Accessories → ACC)', async () => {
    prisma.category.findUnique.mockResolvedValue(null);
    prisma.category.findFirst.mockResolvedValue(null);

    await service.create({ name: 'Accessories' } as CreateCategoryDto);

    expect(prisma.category.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ rackPrefix: 'ACC' }) }),
    );
  });

  it('falls back on collision (ACC taken → ACE)', async () => {
    prisma.category.findUnique.mockResolvedValue(null);
    prisma.category.findFirst.mockResolvedValue(null);
    prisma.category.findMany.mockResolvedValue([{ rackPrefix: 'ACC' }]);

    await service.create({ name: 'Accessories' } as CreateCategoryDto);

    expect(prisma.category.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ rackPrefix: 'ACE' }) }),
    );
  });

  it('rejects duplicate explicit rackPrefix', async () => {
    prisma.category.findFirst.mockImplementation(async ({ where }: any) => {
      if (where.rackPrefix) return { id: 'other' };
      return null;
    });

    await expect(service.create({ name: 'Accessories', rackPrefix: 'ACC' } as CreateCategoryDto)).rejects.toThrow(
      ConflictException,
    );
  });

  it('rejects names shorter than 5 chars at the service layer', async () => {
    await expect(service.create({ name: 'LCD' } as CreateCategoryDto)).rejects.toThrow(
      'Category name must be at least 5 characters',
    );
    expect(prisma.category.create).not.toHaveBeenCalled();
  });

  it('never recomputes rackPrefix on rename (frozen)', async () => {
    prisma.category.findFirst.mockImplementation(async ({ where }: any) => {
      if (where.id === 'cat-1') {
        return { id: 'cat-1', name: 'Accessories', rackPrefix: 'ACC', parentCategoryId: null };
      }
      return null;
    });

    await service.update('cat-1', { name: 'Accessories HP' } as any);

    const data = prisma.category.update.mock.calls[0][0].data;
    expect(data.name).toBe('Accessories HP');
    expect(data).not.toHaveProperty('rackPrefix');
  });

  it('allows explicit rackPrefix override on update', async () => {
    prisma.category.findFirst.mockImplementation(async ({ where }: any) => {
      if (where.id === 'cat-1') return { id: 'cat-1', rackPrefix: 'ACC', parentCategoryId: null };
      return null; // no clash on the new prefix
    });

    await service.update('cat-1', { rackPrefix: 'AES' } as any);

    expect(prisma.category.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ rackPrefix: 'AES' }) }),
    );
  });

  it('allows reusing a rackPrefix from a soft-deleted category', async () => {
    prisma.category.findFirst.mockImplementation(async ({ where }: any) => {
      if (where.rackPrefix) {
        expect(where).toEqual({ rackPrefix: 'ACC', deletedAt: null });
        return null;
      }
      return null;
    });

    await service.create({ name: 'Accessories', rackPrefix: 'ACC' } as CreateCategoryDto);

    expect(prisma.category.create).toHaveBeenCalled();
  });
});
