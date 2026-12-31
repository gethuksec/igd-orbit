import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ConflictException,
} from '@nestjs/common';
import { PrismaService } from '../../shared/services';
import { CreateBrandDto, UpdateBrandDto, ListBrandsDto } from './dto';
import { Prisma } from '@prisma/client';
import { generateMasterCode } from '../../common/master-code.util';
import { buildPerWordSearch } from '../../shared/services/search.utils';

/**
 * Brands Service
 * Handles brand management operations
 */
@Injectable()
export class BrandsService {
  constructor(private prisma: PrismaService) {}

  /**
   * Generate unique brand code
   * Format: flat 10-char alphanumeric [A-Z0-9] (IGDERP-316)
   * @returns Generated code string
   */
  async generateCode(): Promise<string> {
    let code: string;
    let isUnique = false;
    let attempts = 0;
    const maxAttempts = 10;

    while (!isUnique && attempts < maxAttempts) {
      code = generateMasterCode();

      const existing = await this.prisma.brand.findFirst({
        where: { code, deletedAt: null },
      });

      if (!existing) {
        isUnique = true;
      }

      attempts++;
    }

    if (!isUnique) {
      throw new BadRequestException('Failed to generate unique code after multiple attempts');
    }

    return code!;
  }

  /**
   * Find all brands with search and pagination
   * @param query - Query parameters
   * @returns Paginated list of brands
   */
  async findAll(query: ListBrandsDto) {
    const { page = 1, limit = 20, search, includeInactive, status } = query;

    // Ensure page and limit are numbers (fallback if transform didn't work)
    const pageNum = typeof page === 'string' ? parseInt(page, 10) : page || 1;
    const limitNum = typeof limit === 'string' ? parseInt(limit, 10) : limit || 20;

    const skip = (pageNum - 1) * limitNum;
    const where: Prisma.BrandWhereInput = {
      deletedAt: null,
    };

    // Apply status filter
    if (status === 'active') {
      where.isActive = true;
    } else if (status === 'inactive') {
      where.isActive = false;
    } else if (status === 'all') {
      // Show all records - no filter
    } else if (!includeInactive) {
      // Default: active only (backward compatible)
      where.isActive = true;
    }

    // Search filter
    if (search) {
      where.AND = buildPerWordSearch(search, [
        'name',
        'code',
      ]);
    }

    const [brands, total] = await Promise.all([
      this.prisma.brand.findMany({
        where,
        skip,
        take: limitNum,
        orderBy: { name: 'asc' },
        include: {
          _count: {
            select: {
              products: true,
            },
          },
        },
      }),
      this.prisma.brand.count({ where }),
    ]);

    const rows = brands.map((brand) => ({
      id: brand.id,
      code: brand.code,
      name: brand.name,
      description: brand.description,
      logoUrl: brand.logoUrl,
      website: (brand as any).website || null,
      productCount: brand._count.products,
      totalSku: brand._count.products,
      totalStock: 0,
      isActive: brand.isActive,
      createdAt: brand.createdAt,
      updatedAt: brand.updatedAt,
    }));

    // Enhancement-only aggregate: totalStock (sum of quantityAvailable over
    // the brand's products). Degrades to 0 on query failure.
    try {
      const ids = rows.map((r) => r.id);
      if (ids.length > 0) {
        const products = await this.prisma.product.findMany({
          where: { brandId: { in: ids } },
          select: { id: true, brandId: true },
        });
        const productIds = products.map((p) => p.id);
        const stockByProduct = new Map<string, number>();
        if (productIds.length > 0) {
          const sums = await this.prisma.productStock.groupBy({
            by: ['productId'],
            where: { productId: { in: productIds } },
            _sum: { quantityAvailable: true },
          });
          for (const s of sums) {
            stockByProduct.set(s.productId, Number(s._sum.quantityAvailable ?? 0));
          }
        }
        const stockByBrand = new Map<string, number>();
        for (const p of products) {
          if (!p.brandId) continue;
          stockByBrand.set(
            p.brandId,
            (stockByBrand.get(p.brandId) ?? 0) + (stockByProduct.get(p.id) ?? 0),
          );
        }
        for (const r of rows) {
          r.totalStock = stockByBrand.get(r.id) ?? 0;
        }
      }
    } catch (e) {
      console.warn('brands.findAll aggregates degraded:', (e as Error)?.message || e);
    }

    return {
      data: rows,
      meta: {
        total,
        page: pageNum,
        limit: limitNum,
        totalPages: Math.ceil(total / limitNum),
      },
    };
  }

  /**
   * Find brand by ID with product count
   * @param id - Brand ID
   * @returns Brand detail
   */
  async findById(id: string) {
    const brand = await this.prisma.brand.findFirst({
      where: { id, deletedAt: null },
      include: {
        _count: {
          select: {
            products: true,
          },
        },
      },
    });

    if (!brand) {
      throw new NotFoundException('Brand not found');
    }

    return {
      id: brand.id,
      code: brand.code,
      name: brand.name,
      description: brand.description,
      logoUrl: brand.logoUrl,
      website: (brand as any).website || null,
      productCount: brand._count.products,
      isActive: brand.isActive,
      createdAt: brand.createdAt,
      updatedAt: brand.updatedAt,
    };
  }

  /**
   * Create new brand
   * @param createBrandDto - Brand creation data
   * @returns Created brand
   */
  async create(createBrandDto: CreateBrandDto) {
    // Generate code if not provided
    let code = createBrandDto.code;
    if (!code) {
      code = await this.generateCode();
    } else {
      // Check code uniqueness
      const existing = await this.prisma.brand.findFirst({
        where: { code, deletedAt: null },
      });
      if (existing) {
        throw new ConflictException('Brand code already exists');
      }
    }

    // Check name uniqueness
    const existingName = await this.prisma.brand.findFirst({
      where: {
        name: createBrandDto.name,
        isActive: true,
        deletedAt: null,
      },
    });

    if (existingName) {
      throw new ConflictException('Brand name must be unique');
    }

    // Prepare brand data
    const brandData: any = {
      code,
      name: createBrandDto.name,
      description: createBrandDto.description || null,
      logoUrl: createBrandDto.logoUrl || null,
      isActive: true,
    };

    if (createBrandDto.website) {
      brandData.website = createBrandDto.website;
    }

    // Create brand
    const brand = await this.prisma.brand.create({
      data: brandData,
      include: {
        _count: {
          select: {
            products: true,
          },
        },
      },
    });

    return {
      id: brand.id,
      code: brand.code,
      name: brand.name,
      description: brand.description,
      logoUrl: brand.logoUrl,
      website: (brand as any).website || null,
      productCount: brand._count.products,
      isActive: brand.isActive,
      createdAt: brand.createdAt,
      updatedAt: brand.updatedAt,
    };
  }

  /**
   * Update brand
   * @param id - Brand ID
   * @param updateBrandDto - Brand update data
   * @returns Updated brand
   */
  async update(id: string, updateBrandDto: UpdateBrandDto) {
    const brand = await this.prisma.brand.findFirst({
      where: { id, deletedAt: null },
    });

    if (!brand) {
      throw new NotFoundException('Brand not found');
    }

    // Check name uniqueness if updating
    if (updateBrandDto.name && updateBrandDto.name !== brand.name) {
      const existingName = await this.prisma.brand.findFirst({
        where: {
          name: updateBrandDto.name,
          isActive: true,
          deletedAt: null,
          id: { not: id },
        },
      });

      if (existingName) {
        throw new ConflictException('Brand name must be unique');
      }
    }

    // Check code uniqueness if updating
    if (updateBrandDto.code && updateBrandDto.code !== brand.code) {
      const existing = await this.prisma.brand.findFirst({
        where: { code: updateBrandDto.code, deletedAt: null },
      });
      if (existing) {
        throw new ConflictException('Brand code already exists');
      }
    }

    // Prepare update data
    const updateData: any = {};

    if (updateBrandDto.name !== undefined) {
      updateData.name = updateBrandDto.name;
    }
    if (updateBrandDto.description !== undefined) {
      updateData.description = updateBrandDto.description || null;
    }
    if (updateBrandDto.logoUrl !== undefined) {
      updateData.logoUrl = updateBrandDto.logoUrl || null;
    }
    if (updateBrandDto.website !== undefined) {
      updateData.website = updateBrandDto.website || null;
    }
    if (updateBrandDto.code !== undefined) {
      updateData.code = updateBrandDto.code;
    }
    if (updateBrandDto.isActive !== undefined) {
      updateData.isActive = updateBrandDto.isActive;
    }

    // Update brand
    const updatedBrand = await this.prisma.brand.update({
      where: { id },
      data: updateData,
      include: {
        _count: {
          select: {
            products: true,
          },
        },
      },
    });

    return {
      id: updatedBrand.id,
      code: updatedBrand.code,
      name: updatedBrand.name,
      description: updatedBrand.description,
      logoUrl: updatedBrand.logoUrl,
      website: (updatedBrand as any).website || null,
      productCount: updatedBrand._count.products,
      isActive: updatedBrand.isActive,
      createdAt: updatedBrand.createdAt,
      updatedAt: updatedBrand.updatedAt,
    };
  }

  /**
   * Soft delete brand (check if has products)
   * @param id - Brand ID
   */
  async delete(id: string): Promise<void> {
    const brand = await this.prisma.brand.findFirst({
      where: { id, deletedAt: null },
      include: {
        _count: {
          select: {
            products: { where: { deletedAt: null } },
          },
        },
      },
    });

    if (!brand) {
      throw new NotFoundException('Brand not found');
    }

    // Check if has products
    if (brand._count.products > 0) {
      throw new BadRequestException(
        `Cannot delete brand with ${brand._count.products} product(s). Please remove or reassign products first.`,
      );
    }

    // True soft delete: timestamp the deletion and deactivate.
    await this.prisma.brand.update({
      where: { id },
      data: {
        isActive: false,
        deletedAt: new Date(),
      },
    });
  }
}

