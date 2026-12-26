import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ConflictException,
} from '@nestjs/common';
import { PrismaService } from '../../shared/services';
import {
  CreateColorDto,
  UpdateColorDto,
  ListColorsDto,
  ConfirmColorImportDto,
} from './dto';
import { Prisma } from '@prisma/client';
import { randomBytes } from 'crypto';
import { buildPerWordSearch } from '../../shared/services/search.utils';
import {
  buildColorImportTemplate as buildColorImportTemplateWorkbook,
  parseColorImportBuffer,
  parseColorImportStatus,
} from '../../shared/utils/color-import-template';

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
   * Build the color XLSX import template.
   */
  async buildColorImportTemplate(): Promise<Buffer> {
    return buildColorImportTemplateWorkbook();
  }

  /**
   * Export all active non-deleted colors as XLSX (round-trip import format).
   */
  async exportColorsToXlsx(): Promise<Buffer> {
    const { buildColorExportWorkbook } = require('../../shared/utils/color-import-template');
    const colors = await this.prisma.color.findMany({
      where: { deletedAt: null, isActive: true },
      orderBy: { name: 'asc' },
    });
    const rows = (colors as any[]).map((c) => [
      c.name || '',
      c.code || '',
      c.notes || '',
      c.isActive === false ? 'Nonaktif' : 'Aktif',
    ]);
    return buildColorExportWorkbook(rows);
  }

  /**
   * Parse + validate an uploaded color workbook (READ-ONLY, no writes).
   * Flags missing names, invalid status, duplicate name/code within the file,
   * and marks existing DB matches as update/skip per duplicateMode.
   */
  async previewColorImport(
    buffer: Buffer,
    duplicateMode: 'overwrite' | 'skip' = 'overwrite',
  ): Promise<{
    rows: Array<{
      rowNumber: number;
      rowNumbers: number[];
      name: string;
      code?: string;
      notes?: string;
      isActive: boolean;
      status: 'Aktif' | 'Nonaktif';
      action: 'create' | 'update' | 'skip';
      errors: string[];
    }>;
    validCount: number;
    errorCount: number;
    duplicateCount: number;
  }> {
    let rawRows: Awaited<ReturnType<typeof parseColorImportBuffer>>;
    try {
      rawRows = await parseColorImportBuffer(buffer);
    } catch (e: any) {
      throw new BadRequestException(e.message || 'File Excel tidak valid');
    }

    const existingColors = await this.prisma.color.findMany({
      where: { deletedAt: null },
      select: { id: true, code: true, name: true },
    });
    const byName = new Map<string, { id: string; code: string; name: string }>();
    const byCode = new Map<string, { id: string; code: string; name: string }>();
    for (const c of existingColors as any[]) {
      const keyName = String(c.name ?? '').trim().toUpperCase();
      if (keyName) byName.set(keyName, c);
      if (c.code) byCode.set(String(c.code).trim().toLowerCase(), c);
    }

    const mode = duplicateMode === 'skip' ? 'skip' : 'overwrite';
    const rows = rawRows.map((r) => {
      const errors: string[] = [];
      const name = (r.name ?? '').trim().toUpperCase();
      if (!name) errors.push('Nama Warna wajib diisi');
      const code = r.code?.trim() || undefined;
      const notes = r.notes?.trim() || undefined;
      const parsedStatus = parseColorImportStatus(r.statusRaw);
      if (parsedStatus === null) {
        errors.push('Status Aktif harus Aktif atau Nonaktif');
      }
      const isActive = parsedStatus === null ? true : parsedStatus;

      const nameMatch = name ? byName.get(name) : undefined;
      const codeMatch = code ? byCode.get(code.toLowerCase()) : undefined;
      if (nameMatch && codeMatch && nameMatch.id !== codeMatch.id) {
        errors.push(`Kode '${code}' sudah digunakan warna lain`);
      }
      const existing = nameMatch || codeMatch;
      const action: 'create' | 'update' | 'skip' = existing
        ? mode === 'skip'
          ? 'skip'
          : 'update'
        : 'create';

      return {
        rowNumber: r.rowNumber,
        rowNumbers: [r.rowNumber],
        name,
        code,
        notes,
        isActive,
        status: (isActive ? 'Aktif' : 'Nonaktif') as 'Aktif' | 'Nonaktif',
        action,
        errors,
      };
    });

    // Within-file duplicate names/codes (case-insensitive) block all rows in
    // the duplicate group — the import cannot decide which row wins.
    const nameGroups = new Map<string, number[]>();
    const codeGroups = new Map<string, number[]>();
    rows.forEach((row, idx) => {
      if (row.name) {
        const list = nameGroups.get(row.name) ?? [];
        list.push(idx);
        nameGroups.set(row.name, list);
      }
      if (row.code) {
        const key = row.code.toLowerCase();
        const list = codeGroups.get(key) ?? [];
        list.push(idx);
        codeGroups.set(key, list);
      }
    });
    for (const [name, idxs] of nameGroups) {
      if (idxs.length < 2) continue;
      const rowList = idxs.map((i) => rows[i].rowNumber).join(', ');
      for (const i of idxs) {
        rows[i].errors.push(
          `Nama Warna '${name}' duplikat dalam file (baris ${rowList})`,
        );
      }
    }
    for (const [code, idxs] of codeGroups) {
      if (idxs.length < 2) continue;
      const rowList = idxs.map((i) => rows[i].rowNumber).join(', ');
      for (const i of idxs) {
        rows[i].errors.push(
          `Kode '${rows[i].code}' duplikat dalam file (baris ${rowList})`,
        );
      }
      void code;
    }

    const duplicateCount = rows.filter(
      (r) => r.action === 'update' || r.action === 'skip',
    ).length;
    return {
      rows,
      validCount: rows.filter((r) => r.errors.length === 0).length,
      errorCount: rows.filter((r) => r.errors.length > 0).length,
      duplicateCount,
    };
  }

  /**
   * Confirm a previewed color import. Names normalize to uppercase trim;
   * blank codes auto-generate unique CLR-* codes. Existing matches update
   * (overwrite) or are counted as skipped (skip). Per-row failures are
   * reported, never thrown.
   */
  async confirmColorImport(
    dto: ConfirmColorImportDto,
    _userId?: string,
  ): Promise<{
    created: number;
    updated: number;
    skipped: number;
    failed: number;
    errors: Array<{ row: number; error: string }>;
  }> {
    const rows = dto.rows || [];
    if (rows.length === 0) {
      throw new BadRequestException('Tidak ada baris valid untuk diimport');
    }

    let created = 0;
    let updated = 0;
    let skipped = 0;
    let failed = 0;
    const errors: Array<{ row: number; error: string }> = [];
    const duplicateMode = dto.duplicateMode ?? 'overwrite';

    for (const row of rows) {
      const rowNumber = row.rowNumbers?.[0] ?? 0;
      try {
        const name = String(row.name ?? '').trim().toUpperCase();
        if (!name) throw new BadRequestException('Nama Warna wajib diisi');
        const code = row.code?.trim() || undefined;
        const rowNotes =
          row.notes !== undefined ? String(row.notes).trim() || null : undefined;
        const isActive = row.isActive !== undefined ? !!row.isActive : true;

        const nameExisting: any = await this.prisma.color.findFirst({
          where: {
            name: { equals: name, mode: 'insensitive' },
            deletedAt: null,
          },
        });
        let codeExisting: any = null;
        if (code) {
          codeExisting = await this.prisma.color.findUnique({
            where: { code },
          });
        }
        if (codeExisting && codeExisting.deletedAt) {
          throw new BadRequestException(`Kode '${code}' sudah digunakan`);
        }
        if (nameExisting && codeExisting && codeExisting.id !== nameExisting.id) {
          throw new BadRequestException(
            `Kode '${code}' sudah digunakan warna lain`,
          );
        }
        const existing = nameExisting || codeExisting;

        if (existing) {
          if (duplicateMode === 'skip') {
            skipped++;
            continue;
          }
          const updateData: any = { name, isActive };
          if (rowNotes !== undefined) updateData.notes = rowNotes;
          if (code) updateData.code = code;
          await this.prisma.color.update({
            where: { id: existing.id },
            data: updateData,
          });
          updated++;
        } else {
          const finalCode = code || (await this.generateCode());
          await this.prisma.color.create({
            data: {
              code: finalCode,
              name,
              notes: rowNotes ?? null,
              isActive,
            },
          });
          created++;
        }
      } catch (e: any) {
        failed++;
        errors.push({
          row: rowNumber,
          error: e.message || 'Unknown error',
        });
      }
    }

    return { created, updated, skipped, failed, errors };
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
