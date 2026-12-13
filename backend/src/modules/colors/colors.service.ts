import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ConflictException,
} from '@nestjs/common';
import { PrismaService } from '../../shared/services';
import { CreateColorDto, UpdateColorDto, ListColorsDto } from './dto';
import { Prisma } from '@prisma/client';
import { randomBytes } from 'crypto';
import { buildPerWordSearch } from '../../shared/services/search.utils';

/**
 * Colors Service
 * Handles color management operations
 */
@Injectable()
export class ColorsService {
  constructor(private prisma: PrismaService) {}

  /**
   * Generate unique color code
   * Format: CLR-{random}
   * @returns Generated code string
   */
  async generateCode(): Promise<string> {
    let code: string;
    let isUnique = false;
    let attempts = 0;
    const maxAttempts = 10;

    while (!isUnique && attempts < maxAttempts) {
      const random = randomBytes(4).toString('hex').toUpperCase();
      code = `CLR-${random}`;

      const existing = await this.prisma.color.findUnique({
        where: { code },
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
   * Find all colors with search and pagination
   * @param query - Query parameters
   * @returns Paginated list of colors
   */
  async findAll(query: ListColorsDto) {
    const { page = 1, limit = 20, search, includeInactive, status } = query;

    // Ensure page and limit are numbers (fallback if transform didn't work)
    const pageNum = typeof page === 'string' ? parseInt(page, 10) : page || 1;
    const limitNum = typeof limit === 'string' ? parseInt(limit, 10) : limit || 20;

    const skip = (pageNum - 1) * limitNum;
    const where: Prisma.ColorWhereInput = {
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

    const [colors, total] = await Promise.all([
      this.prisma.color.findMany({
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
      this.prisma.color.count({ where }),
    ]);

    const rows = colors.map((color) => ({
      id: color.id,
      code: color.code,
      name: color.name,
      notes: (color as any).notes || null,
      productCount: color._count.products,
      totalSku: color._count.products,
      totalStock: 0,
      isActive: color.isActive,
      createdAt: color.createdAt,
      updatedAt: color.updatedAt,
    }));

    // Enhancement-only aggregate: totalStock (sum of quantityAvailable over
    // the color's products). Degrades to 0 on query failure.
    try {
      const ids = rows.map((r) => r.id);
      if (ids.length > 0) {
        const products = await this.prisma.product.findMany({
          where: { colorId: { in: ids } },
          select: { id: true, colorId: true },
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
        const stockByColor = new Map<string, number>();
        for (const p of products) {
          if (!p.colorId) continue;
          stockByColor.set(
            p.colorId,
            (stockByColor.get(p.colorId) ?? 0) + (stockByProduct.get(p.id) ?? 0),
          );
        }
        for (const r of rows) {
          r.totalStock = stockByColor.get(r.id) ?? 0;
        }
      }
    } catch (e) {
      console.warn('colors.findAll aggregates degraded:', (e as Error)?.message || e);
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
   * Find color by ID with product count
   * @param id - Color ID
   * @returns Color detail
   */
  async findById(id: string) {
    const color = await this.prisma.color.findFirst({
      where: { id, deletedAt: null },
      include: {
        _count: {
          select: {
            products: true,
          },
        },
      },
    });

    if (!color) {
      throw new NotFoundException('Color not found');
    }

    return {
      id: color.id,
      code: color.code,
      name: color.name,
      notes: (color as any).notes || null,
      productCount: color._count.products,
      isActive: color.isActive,
      createdAt: color.createdAt,
      updatedAt: color.updatedAt,
    };
  }

  /**
   * Create new color
   * @param createColorDto - Color creation data
   * @returns Created color
   */
  async create(createColorDto: CreateColorDto) {
    // Generate code if not provided
    let code = createColorDto.code;
    if (!code) {
      code = await this.generateCode();
    } else {
      // Check code uniqueness
      const existing = await this.prisma.color.findUnique({
        where: { code },
      });
      if (existing) {
        throw new ConflictException('Color code already exists');
      }
    }

    // Check name uniqueness
    const existingName = await this.prisma.color.findFirst({
      where: {
        name: createColorDto.name,
        deletedAt: null,
      },
    });

    if (existingName) {
      throw new ConflictException('Color name must be unique');
    }

    // Prepare color data
    const colorData: any = {
      code,
      name: createColorDto.name,
      notes: createColorDto.notes || null,
      isActive: true,
    };

    // Create color
    const color = await this.prisma.color.create({
      data: colorData,
      include: {
        _count: {
          select: {
            products: true,
          },
        },
      },
    });

    return {
      id: color.id,
      code: color.code,
      name: color.name,
      notes: (color as any).notes || null,
      productCount: color._count.products,
      isActive: color.isActive,
      createdAt: color.createdAt,
      updatedAt: color.updatedAt,
    };
  }

  /**
   * Update color
   * @param id - Color ID
   * @param updateColorDto - Color update data
   * @returns Updated color
   */
  async update(id: string, updateColorDto: UpdateColorDto) {
    const color = await this.prisma.color.findFirst({
      where: { id, deletedAt: null },
    });

    if (!color) {
      throw new NotFoundException('Color not found');
    }

    // Check name uniqueness if updating
    if (updateColorDto.name && updateColorDto.name !== color.name) {
      const existingName = await this.prisma.color.findFirst({
        where: {
          name: updateColorDto.name,
          deletedAt: null,
          id: { not: id },
        },
      });

      if (existingName) {
        throw new ConflictException('Color name must be unique');
      }
    }

    // Check code uniqueness if updating
    if (updateColorDto.code && updateColorDto.code !== color.code) {
      const existing = await this.prisma.color.findUnique({
        where: { code: updateColorDto.code },
      });
      if (existing) {
        throw new ConflictException('Color code already exists');
      }
    }

    // Prepare update data
    const updateData: any = {};

    if (updateColorDto.name !== undefined) {
      updateData.name = updateColorDto.name;
    }
    if (updateColorDto.notes !== undefined) {
      updateData.notes = updateColorDto.notes || null;
    }
    if (updateColorDto.code !== undefined) {
      updateData.code = updateColorDto.code;
    }
    if (updateColorDto.isActive !== undefined) {
      updateData.isActive = updateColorDto.isActive;
    }

    // Update color
    const updatedColor = await this.prisma.color.update({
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
      id: updatedColor.id,
      code: updatedColor.code,
      name: updatedColor.name,
      notes: (updatedColor as any).notes || null,
      productCount: updatedColor._count.products,
      isActive: updatedColor.isActive,
      createdAt: updatedColor.createdAt,
      updatedAt: updatedColor.updatedAt,
    };
  }

  /**
   * Soft delete color (check if has products)
   * @param id - Color ID
   */
  async delete(id: string): Promise<void> {
    const color = await this.prisma.color.findFirst({
      where: { id, deletedAt: null },
      include: {
        _count: {
          select: {
            products: true,
          },
        },
      },
    });

    if (!color) {
      throw new NotFoundException('Color not found');
    }

    // Check if has products
    if (color._count.products > 0) {
      throw new BadRequestException(
        `Cannot delete color with ${color._count.products} product(s). Please remove or reassign products first.`,
      );
    }

    // Soft delete (set isActive to false)
    await this.prisma.color.update({
      where: { id },
      data: {
        isActive: false,
        deletedAt: new Date(),
      },
    });
  }
}
