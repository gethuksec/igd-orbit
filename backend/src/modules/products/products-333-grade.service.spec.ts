import { BadRequestException, NotFoundException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { PrismaService } from '../../shared/services/prisma.service';
import { ProductsService } from './products.service';

// Same @prisma/client Decimal stub as products.service.spec.ts (repo has no
// lockfile; fresh installs resolve a client without the Prisma.Decimal
// re-export — stub it so these guard specs run independent of that).
jest.mock('@prisma/client', () => {
  const actual = jest.requireActual('@prisma/client');
  class DecimalStub {
    private v: string;
    constructor(v: any) {
      this.v = String(v);
    }
    toString() {
      return this.v;
    }
    valueOf() {
      return Number(this.v);
    }
    toNumber() {
      return Number(this.v);
    }
  }
  return { ...actual, Prisma: { Decimal: DecimalStub } };
});

import { MASTER_CODE_PATTERN } from '../../common/master-code.util';

/**
 * IGDERP-333 — product gradeId validation against the GLOBAL master
 * + import find-or-create. No category scoping: any active grade links to
 * any product, and one grade row serves every category.
 */
describe('ProductsService global grade (IGDERP-333)', () => {
  let service: ProductsService;
  let prisma: any;

  const baseDto = (over: any = {}) => ({
    sku: 'PROD-GRADE',
    name: 'Graded Product',
    categoryId: 'cat-1',
    costPrice: 100000,
    sellingPrice: 150000,
    unitId: 'unit-1',
    ...over,
  });

  beforeEach(async () => {
    prisma = {
      product: { findUnique: jest.fn(), findFirst: jest.fn(), create: jest.fn(), update: jest.fn(), count: jest.fn() },
      category: { findUnique: jest.fn().mockResolvedValue({ id: 'cat-1' }) },
      productGrade: {
        findUnique: jest.fn().mockResolvedValue({ id: 'grade-1', name: 'ORI', isActive: true }),
        findFirst: jest.fn().mockResolvedValue(null),
        create: jest.fn().mockImplementation(async (args: any) => ({ id: 'grade-new', name: args?.data?.name })),
      },
      $queryRaw: jest.fn().mockResolvedValue([{ next: 99 }]),
    };
    prisma.product.findUnique.mockResolvedValue(null);
    prisma.product.create.mockImplementation(async ({ data }: any) => ({ id: 'p1', ...data }));

    const module: TestingModule = await Test.createTestingModule({
      providers: [ProductsService, { provide: PrismaService, useValue: prisma }],
    }).compile();

    service = module.get<ProductsService>(ProductsService);
  });

  it('create with an active gradeId links it and syncs the grade text', async () => {
    await service.create(baseDto({ gradeId: 'grade-1' }) as any, 'user-1');
    expect(prisma.product.create).toHaveBeenCalled();
    const data = prisma.product.create.mock.calls[0][0].data;
    expect(data).toMatchObject({ gradeId: 'grade-1', grade: 'ORI' });
  });

  it('create no longer rejects a grade used by another category (global)', async () => {
    prisma.productGrade.findUnique.mockResolvedValue({
      id: 'grade-9',
      name: 'X',
      isActive: true,
    });
    // grade-9 belongs to no category in particular — still valid for cat-1
    await service.create(baseDto({ gradeId: 'grade-9' }) as any, 'user-1');
    const data = prisma.product.create.mock.calls[0][0].data;
    expect(data).toMatchObject({ gradeId: 'grade-9', grade: 'X' });
  });

  it('create rejects an inactive gradeId', async () => {
    prisma.productGrade.findUnique.mockResolvedValue({
      id: 'grade-1',
      name: 'ORI',
      isActive: false,
    });
    await expect(service.create(baseDto({ gradeId: 'grade-1' }) as any, 'user-1')).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });

  it('create 404s on an unknown gradeId', async () => {
    prisma.productGrade.findUnique.mockResolvedValue(null);
    await expect(service.create(baseDto({ gradeId: 'grade-1' }) as any, 'user-1')).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('update keeps the grade link when the category changes (no scoping)', async () => {
    prisma.product.findUnique.mockResolvedValue({ id: 'p1', categoryId: 'cat-1', sku: 'PROD-GRADE' });
    prisma.product.update.mockImplementation(async ({ data }: any) => ({ id: 'p1', ...data }));
    prisma.productGrade.findUnique.mockResolvedValue({
      id: 'grade-1',
      name: 'ORI',
      isActive: true,
    });
    // moving to cat-2 while keeping grade-1 is fine — grades are global
    prisma.category.findUnique.mockResolvedValue({ id: 'cat-2' });
    const ok = await service.update('p1', { categoryId: 'cat-2', gradeId: 'grade-1' } as any, 'user-1');
    expect((ok as any).gradeId ?? prisma.product.update.mock.calls[0][0].data.gradeId).toBe('grade-1');
  });

  it('findOrCreateGrade returns the existing global row, else creates with a 10-char code', async () => {
    prisma.productGrade.findFirst.mockResolvedValue({ id: 'grade-1', name: 'ORI', isActive: true });
    await expect(service.findOrCreateGrade('ori')).resolves.toMatchObject({ id: 'grade-1' });
    expect(prisma.productGrade.create).not.toHaveBeenCalled();

    prisma.productGrade.findFirst.mockResolvedValue(null);
    prisma.productGrade.findUnique.mockResolvedValue(null);
    const created = await service.findOrCreateGrade('KW');
    expect(created).toMatchObject({ id: 'grade-new', name: 'KW' });
    const code = prisma.productGrade.create.mock.calls[0][0].data.code;
    expect(code).toMatch(MASTER_CODE_PATTERN);
    // global create carries no categoryId
    expect(prisma.productGrade.create.mock.calls[0][0].data).not.toHaveProperty('categoryId');
  });

  it('import auto-create shares one global row across categories (no per-category duplicates)', async () => {
    prisma.productGrade.findFirst.mockResolvedValue(null);
    prisma.productGrade.findUnique.mockResolvedValue(null);
    const first = await service.findOrCreateGrade('Original');
    expect(first).toMatchObject({ id: 'grade-new', name: 'Original' });

    // second category, same text different case: resolves the row created above
    prisma.productGrade.findFirst.mockImplementation(async (args: any) =>
      args?.where?.name?.equals?.toLowerCase() === 'original'
        ? { id: 'grade-new', name: 'Original', isActive: true }
        : null,
    );
    const second = await service.findOrCreateGrade('original');
    expect(second).toMatchObject({ id: 'grade-new' });
    expect(prisma.productGrade.create).toHaveBeenCalledTimes(1);
  });
});
