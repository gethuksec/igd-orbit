import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ConflictException,
} from '@nestjs/common';
import { PrismaService } from '../../shared/services';
import { CreateUnitDto, UpdateUnitDto, ListUnitsDto } from './dto';
import { Prisma } from '@prisma/client';
import { generateMasterCode } from '../../common/master-code.util';
import { buildPerWordSearch } from '../../shared/services/search.utils';

/**
 * Units Service
 * Handles unit management operations
 */
@Injectable()
export class UnitsService {
  constructor(private prisma: PrismaService) {}

  /**
   * Generate unique unit code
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

      const existing = await this.prisma.unit.findFirst({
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
   * Find all units with search and pagination
   * @param query - Query parameters
   * @returns Paginated list of units
   */
  async findAll(query: ListUnitsDto) {
    const { page = 1, limit = 20, search, includeInactive, status } = query;

    // Ensure page and limit are numbers (fallback if transform didn't work)
    const pageNum = typeof page === 'string' ? parseInt(page, 10) : page || 1;
    const limitNum = typeof limit === 'string' ? parseInt(limit, 10) : limit || 20;

    const skip = (pageNum - 1) * limitNum;
    const where: Prisma.UnitWhereInput = {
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

    const [units, total] = await Promise.all([
      this.prisma.unit.findMany({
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
      this.prisma.unit.count({ where }),
    ]);

    const rows = units.map((unit) => ({
      id: unit.id,
      code: unit.code,
      name: unit.name,
      productCount: unit._count.products,
      totalSku: unit._count.products,
      totalStock: 0,
      isActive: unit.isActive,
      createdAt: unit.createdAt,
      updatedAt: unit.updatedAt,
    }));

    // Enhancement-only aggregate: totalStock (sum of quantityAvailable over
    // the unit's products). Degrades to 0 on query failure.
    try {
      const ids = rows.map((r) => r.id);
      if (ids.length > 0) {
        const products = await this.prisma.product.findMany({
          where: { unitId: { in: ids } },
          select: { id: true, unitId: true },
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
        const stockByUnit = new Map<string, number>();
        for (const p of products) {
          if (!p.unitId) continue;
          stockByUnit.set(
            p.unitId,
            (stockByUnit.get(p.unitId) ?? 0) + (stockByProduct.get(p.id) ?? 0),
          );
        }
        for (const r of rows) {
          r.totalStock = stockByUnit.get(r.id) ?? 0;
        }
      }
    } catch (e) {
      console.warn('units.findAll aggregates degraded:', (e as Error)?.message || e);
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
   * Find unit by ID with product count
   * @param id - Unit ID
   * @returns Unit detail
   */
  async findById(id: string) {
    const unit = await this.prisma.unit.findFirst({
      where: { id, deletedAt: null },
      include: {
        _count: {
          select: {
            products: true,
          },
        },
      },
    });

    if (!unit) {
      throw new NotFoundException('Unit not found');
    }

    return {
      id: unit.id,
      code: unit.code,
      name: unit.name,
      productCount: unit._count.products,
      isActive: unit.isActive,
      createdAt: unit.createdAt,
      updatedAt: unit.updatedAt,
    };
  }

  /**
   * Create new unit
   * @param createUnitDto - Unit creation data
   * @returns Created unit
   */
  async create(createUnitDto: CreateUnitDto) {
    // Generate code if not provided
    let code = createUnitDto.code;
    if (!code) {
      code = await this.generateCode();
    } else {
      // Check code uniqueness
      const existing = await this.prisma.unit.findFirst({
        where: { code, deletedAt: null },
      });
      if (existing) {
        throw new ConflictException('Unit code already exists');
      }
    }

    // Check name uniqueness
    const existingName = await this.prisma.unit.findFirst({
      where: {
        name: createUnitDto.name,
        deletedAt: null,
      },
    });

    if (existingName) {
      throw new ConflictException('Unit name must be unique');
    }

    // Prepare unit data
    const unitData: any = {
      code,
      name: createUnitDto.name,
      isActive: true,
    };

    // Create unit
    const unit = await this.prisma.unit.create({
      data: unitData,
      include: {
        _count: {
          select: {
            products: true,
          },
        },
      },
    });

    return {
      id: unit.id,
      code: unit.code,
      name: unit.name,
      productCount: unit._count.products,
      isActive: unit.isActive,
      createdAt: unit.createdAt,
      updatedAt: unit.updatedAt,
    };
  }

  /**
   * Update unit
   * @param id - Unit ID
   * @param updateUnitDto - Unit update data
   * @returns Updated unit
   */
  async update(id: string, updateUnitDto: UpdateUnitDto) {
    const unit = await this.prisma.unit.findFirst({
      where: { id, deletedAt: null },
    });

    if (!unit) {
      throw new NotFoundException('Unit not found');
    }

    // Check name uniqueness if updating
    if (updateUnitDto.name && updateUnitDto.name !== unit.name) {
      const existingName = await this.prisma.unit.findFirst({
        where: {
          name: updateUnitDto.name,
          deletedAt: null,
          id: { not: id },
        },
      });

      if (existingName) {
        throw new ConflictException('Unit name must be unique');
      }
    }

    // Check code uniqueness if updating
    if (updateUnitDto.code && updateUnitDto.code !== unit.code) {
      const existing = await this.prisma.unit.findFirst({
        where: { code: updateUnitDto.code, deletedAt: null },
      });
      if (existing) {
        throw new ConflictException('Unit code already exists');
      }
    }

    // Prepare update data
    const updateData: any = {};

    if (updateUnitDto.name !== undefined) {
      updateData.name = updateUnitDto.name;
    }
    if (updateUnitDto.code !== undefined) {
      updateData.code = updateUnitDto.code;
    }
    if (updateUnitDto.isActive !== undefined) {
      updateData.isActive = updateUnitDto.isActive;
    }

    // Update unit
    const updatedUnit = await this.prisma.unit.update({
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
      id: updatedUnit.id,
      code: updatedUnit.code,
      name: updatedUnit.name,
      productCount: updatedUnit._count.products,
      isActive: updatedUnit.isActive,
      createdAt: updatedUnit.createdAt,
      updatedAt: updatedUnit.updatedAt,
    };
  }

  /**
   * Soft delete unit (check if has products)
   * @param id - Unit ID
   */
  async delete(id: string): Promise<void> {
    const unit = await this.prisma.unit.findFirst({
      where: { id, deletedAt: null },
      include: {
        _count: {
          select: {
            products: { where: { deletedAt: null } },
          },
        },
      },
    });

    if (!unit) {
      throw new NotFoundException('Unit not found');
    }

    // Check if has products
    if (unit._count.products > 0) {
      throw new BadRequestException(
        `Cannot delete unit with ${unit._count.products} product(s). Please remove or reassign products first.`,
      );
    }

    // True soft delete (set isActive to false + deletedAt)
    await this.prisma.unit.update({
      where: { id },
      data: {
        isActive: false,
        deletedAt: new Date(),
      },
    });
  }
}
