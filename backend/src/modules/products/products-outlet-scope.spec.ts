import { Test, TestingModule } from '@nestjs/testing';
import { PrismaService } from '../../shared/services/prisma.service';
import { ProductsService } from './products.service';
import { buildProductImportTemplate } from '../../shared/utils/product-import-template';

// Same Decimal stub as other product specs.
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

describe('ProductsService — outlet-scoped branch masters', () => {
  let service: ProductsService;
  let prisma: any;

  const SALES_ONLY_WHERE = { isActive: true, type: 'SALES', deletedAt: null };

  beforeEach(async () => {
    prisma = {
      product: { findMany: jest.fn().mockResolvedValue([]) },
      category: { findMany: jest.fn().mockResolvedValue([]) },
      productGrade: { findMany: jest.fn().mockResolvedValue([]) },
      brand: { findMany: jest.fn().mockResolvedValue([]) },
      unit: { findMany: jest.fn().mockResolvedValue([]) },
      size: { findMany: jest.fn().mockResolvedValue([]) },
      color: { findMany: jest.fn().mockResolvedValue([]) },
      warehouse: { findMany: jest.fn().mockResolvedValue([]) },
      supplier: { findMany: jest.fn().mockResolvedValue([]) },
      customerTier: { findMany: jest.fn().mockResolvedValue([]) },
      branch: { findMany: jest.fn().mockResolvedValue([]) },
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [ProductsService, { provide: PrismaService, useValue: prisma }],
    }).compile();
    service = module.get<ProductsService>(ProductsService);
  });

  it('import template loads only active SALES branches', async () => {
    await service.buildProductImportTemplate();

    expect(prisma.branch.findMany).toHaveBeenCalledWith({
      where: SALES_ONLY_WHERE,
      orderBy: { name: 'asc' },
    });
  });

  it('export loads only active SALES branches', async () => {
    await service.exportProductsToXlsx();

    expect(prisma.branch.findMany).toHaveBeenCalledWith({
      where: SALES_ONLY_WHERE,
      orderBy: { name: 'asc' },
    });
  });

  it('preview loads only active SALES branches', async () => {
    const masters = {
      tiers: ['USER'],
      branches: ['Cabang Sales'],
      warehouses: ['Gudang Pusat'],
      categories: ['Spare Part'],
      grades: ['Original'],
      brands: [],
      colors: [],
      units: ['Pcs'],
    };
    const buffer = await buildProductImportTemplate(masters);

    prisma.customerTier.findMany.mockResolvedValue([{ id: 'tier-user', code: 'USER', name: 'USER', level: 0 }]);
    prisma.branch.findMany.mockResolvedValue([{ id: 'br-sales', name: 'Cabang Sales' }]);
    prisma.warehouse.findMany.mockResolvedValue([{ id: 'wh-1', name: 'Gudang Pusat' }]);
    prisma.category.findMany.mockResolvedValue([{ id: 'cat-1', name: 'Spare Part' }]);
    prisma.productGrade.findMany.mockResolvedValue([{ id: 'grade-1', name: 'Original' }]);
    prisma.unit.findMany.mockResolvedValue([{ id: 'unit-1', name: 'Pcs' }]);

    await service.previewProductImport(buffer);

    expect(prisma.branch.findMany).toHaveBeenCalledWith({
      where: SALES_ONLY_WHERE,
      orderBy: { name: 'asc' },
    });
  });
});
