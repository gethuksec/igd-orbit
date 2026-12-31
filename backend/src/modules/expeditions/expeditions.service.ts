import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ConflictException,
} from '@nestjs/common';
import { PrismaService } from '../../shared/services';
import { CreateExpeditionDto, UpdateExpeditionDto, ListExpeditionsDto } from './dto';
import { Prisma } from '@prisma/client';
import { randomBytes } from 'crypto';
import { buildPerWordSearch } from '../../shared/services/search.utils';

/**
 * Expeditions Service
 * Handles expedition management operations
 */
@Injectable()
export class ExpeditionsService {
  constructor(private prisma: PrismaService) {}

  /**
   * Generate unique expedition code
   * Format: 10-char alphanumeric (A-Z, 0-9), e.g. "7KQ2M9XD4PQ"
   * @returns Generated code string
   */
  async generateCode(): Promise<string> {
    const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
    let code: string;
    let isUnique = false;
    let attempts = 0;
    const maxAttempts = 10;

    while (!isUnique && attempts < maxAttempts) {
      const bytes = randomBytes(10);
      code = Array.from(bytes, (b) => ALPHABET[b % ALPHABET.length]).join('');

      const existing = await this.prisma.expedition.findFirst({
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
   * Find all expeditions with search and pagination
   * @param query - Query parameters
   * @returns Paginated list of expeditions
   */
  async findAll(query: ListExpeditionsDto) {
    const { page = 1, limit = 20, search, includeInactive, status } = query;
    
    // Ensure page and limit are numbers (fallback if transform didn't work)
    const pageNum = typeof page === 'string' ? parseInt(page, 10) : page || 1;
    const limitNum = typeof limit === 'string' ? parseInt(limit, 10) : limit || 20;

    const skip = (pageNum - 1) * limitNum;
    const where: Prisma.ExpeditionWhereInput = {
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
        'description',
      ]);
    }

    const [data, total] = await Promise.all([
      this.prisma.expedition.findMany({
        where,
        skip,
        take: limitNum,
        orderBy: { name: 'asc' },
      }),
      this.prisma.expedition.count({ where }),
    ]);

    return {
      data,
      meta: {
        total,
        page: pageNum,
        limit: limitNum,
        totalPages: Math.ceil(total / limitNum),
      },
    };
  }

  /**
   * Find expedition by ID
   * @param id - Expedition ID
   * @returns Expedition detail
   */
  async findById(id: string) {
    const expedition = await this.prisma.expedition.findFirst({
      where: { id, deletedAt: null },
    });

    if (!expedition) {
      throw new NotFoundException('Expedition not found');
    }

    return expedition;
  }

  /**
   * Create new expedition
   * @param createExpeditionDto - Expedition creation data
   * @returns Created expedition
   */
  async create(createExpeditionDto: CreateExpeditionDto) {
    // Generate code if not provided
    let code = createExpeditionDto.code;
    if (!code) {
      code = await this.generateCode();
    } else {
      // Check code uniqueness
      const existing = await this.prisma.expedition.findFirst({
        where: { code, deletedAt: null },
      });
      if (existing) {
        throw new ConflictException('Expedition code already exists');
      }
    }

    // Check name uniqueness
    const existingName = await this.prisma.expedition.findFirst({
      where: {
        name: createExpeditionDto.name,
        deletedAt: null,
      },
    });

    if (existingName) {
      throw new ConflictException('Expedition name must be unique');
    }

    // Create expedition
    const expedition = await this.prisma.expedition.create({
      data: {
        code,
        name: createExpeditionDto.name,
        description: createExpeditionDto.description ?? null,
        isActive: true,
      },
    });

    return expedition;
  }

  /**
   * Update expedition
   * @param id - Expedition ID
   * @param updateExpeditionDto - Expedition update data
   * @returns Updated expedition
   */
  async update(id: string, updateExpeditionDto: UpdateExpeditionDto) {
    const expedition = await this.prisma.expedition.findFirst({
      where: { id, deletedAt: null },
    });

    if (!expedition) {
      throw new NotFoundException('Expedition not found');
    }

    // Check name uniqueness if updating
    if (updateExpeditionDto.name && updateExpeditionDto.name !== expedition.name) {
      const existingName = await this.prisma.expedition.findFirst({
        where: {
          name: updateExpeditionDto.name,
          deletedAt: null,
          id: { not: id },
        },
      });

      if (existingName) {
        throw new ConflictException('Expedition name must be unique');
      }
    }

    // Check code uniqueness if updating
    if (updateExpeditionDto.code && updateExpeditionDto.code !== expedition.code) {
      const existing = await this.prisma.expedition.findFirst({
        where: { code: updateExpeditionDto.code, deletedAt: null },
      });
      if (existing) {
        throw new ConflictException('Expedition code already exists');
      }
    }

    // Prepare update data
    const updateData: any = {};

    if (updateExpeditionDto.name !== undefined) {
      updateData.name = updateExpeditionDto.name;
    }
    if (updateExpeditionDto.code !== undefined) {
      updateData.code = updateExpeditionDto.code;
    }
    if (updateExpeditionDto.description !== undefined) {
      updateData.description = updateExpeditionDto.description;
    }
    if (updateExpeditionDto.isActive !== undefined) {
      updateData.isActive = updateExpeditionDto.isActive;
    }

    // Update expedition
    const updatedExpedition = await this.prisma.expedition.update({
      where: { id },
      data: updateData,
    });

    return updatedExpedition;
  }

  /**
   * Soft delete expedition
   * @param id - Expedition ID
   */
  async delete(id: string): Promise<void> {
    const expedition = await this.prisma.expedition.findFirst({
      where: { id, deletedAt: null },
    });

    if (!expedition) {
      throw new NotFoundException('Expedition not found');
    }

    // Soft delete (set isActive to false)
    await this.prisma.expedition.update({
      where: { id },
      data: {
        isActive: false,
        deletedAt: new Date(),
      },
    });
  }
}
