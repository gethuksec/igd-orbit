import { BadRequestException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { PrismaService } from '../../shared/services/prisma.service';
import { ProductsService } from './products.service';

// NOTE: repo has no package-lock; fresh installs resolve @prisma/client 5.22
// where the `Prisma.Decimal` re-export is gone (pre-existing landmine across
// all services using `new Prisma.Decimal` — flagged separately). Stub it so
// these guard specs run independent of the resolved client version.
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

// IGDERP-385: price columns are gone — prices live in product_tier_prices.
// Ladder validation (rank0 <= rank1 <= ...) rejects inverted tiers.
describe('ProductsService — tier ladder guard (IGDERP-385)', () => {
  let service: ProductsService;
  let prisma: {
    product: { findUnique: jest.Mock; create: jest.Mock; update: jest.Mock };
    category: { findUnique: jest.Mock };
    customerTier: { findMany: jest.Mock };
    productTierPrice: { deleteMany: jest.Mock; createMany: jest.Mock };
    $queryRaw: jest.Mock;
    $transaction: jest.Mock;
  };

  const tiers = [
    { id: 'tier-user', code: 'USER', name: 'USER', level: 0 },
    { id: 'tier-silver', code: 'SILVER', name: 'SILVER', level: 1 },
  ];

  const baseDto = (over: any = {}) => ({
    sku: 'PROD-TEST',
    name: 'Test Product',
    categoryId: 'cat-1',
    costPrice: 10000000,
    unitId: 'unit-1',
    memberPricing: { 'tier-user': 18000000, 'tier-silver': 15000000 },
    ...over,
  });

  beforeEach(async () => {
    prisma = {
      product: { findUnique: jest.fn(), create: jest.fn(), update: jest.fn() },
      category: { findUnique: jest.fn() },
      customerTier: { findMany: jest.fn().mockResolvedValue(tiers) },
      productTierPrice: { deleteMany: jest.fn(), createMany: jest.fn() },
      $queryRaw: jest.fn().mockResolvedValue([{ next: 99 }]),
      $transaction: jest.fn(async (ops: any[]) => Promise.all(ops)),
    } as any;
    prisma.product.findUnique.mockResolvedValue(null);
    prisma.category.findUnique.mockResolvedValue({ id: 'cat-1' });
    prisma.product.create.mockImplementation(async ({ data }: any) => ({ id: 'p1', ...data, tierPrices: [] }));
    prisma.product.update.mockImplementation(async ({ data }: any) => ({ id: 'p1', ...data, tierPrices: [] }));

    const module: TestingModule = await Test.createTestingModule({
      providers: [ProductsService, { provide: PrismaService, useValue: prisma }],
    }).compile();
    service = module.get<ProductsService>(ProductsService);
  });

  it('create rejects an inverted ladder (silver below user)', async () => {
    await expect(
      service.create(baseDto({ memberPricing: { 'tier-user': 15000000, 'tier-silver': 18000000 } }) as any, 'user-1'),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.product.create).not.toHaveBeenCalled();
  });

  it('create accepts a valid ladder', async () => {
    const p = await service.create(baseDto() as any, 'user-1');
    expect(prisma.product.create).toHaveBeenCalled();
    expect(p).toBeDefined();
  });

  it('update rejects an inverted ladder in the same payload', async () => {
    prisma.product.findUnique.mockResolvedValueOnce({
      id: 'p1',
      sku: 'PROD-003',
      costPrice: 10000000,
    });
    await expect(
      service.update('p1', { memberPricing: { 'tier-user': 15000000, 'tier-silver': 18000000 } } as any, 'user-1'),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.product.update).not.toHaveBeenCalled();
  });

  it('update accepts a tier-only change', async () => {
    prisma.product.findUnique.mockResolvedValueOnce({
      id: 'p1',
      sku: 'PROD-003',
      costPrice: 10000000,
    });
    await service.update('p1', { memberPricing: { 'tier-user': 14000000 } } as any, 'user-1');
    expect(prisma.product.update).toHaveBeenCalled();
  });
});
