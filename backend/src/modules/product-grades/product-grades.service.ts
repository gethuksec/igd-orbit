import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ConflictException,
} from '@nestjs/common';
import { PrismaService } from '../../shared/services';
import { CreateProductGradeDto, UpdateProductGradeDto } from './dto';
import { generateMasterCode } from '../../common/master-code.util';
import { buildPerWordSearch } from '../../shared/services/search.utils';

/**
 * Product Grades Service (IGDERP-333)
 * Global grade master — one list shared by every category (replaces the
 * per-category CategoryGrade scoping from IGDERP-317). Product.gradeId
 * links here; GRADE(1) for rack codegen is the first alpha char of the
 * grade name.
 */
@Injectable()
export class ProductGradesService {
  constructor(private prisma: PrismaService) {}

  /**
   * IGDERP-333 — generate a unique grade code (flat 10-char [A-Z0-9]).
   */
  async generateGradeCode(): Promise<string> {
    let code: string;
    let isUnique = false;
    let attempts = 0;
    const maxAttempts = 10;

    while (!isUnique && attempts < maxAttempts) {
      code = generateMasterCode();

      const existing = await this.prisma.productGrade.findFirst({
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
   * IGDERP-333 — list global grades (activeOnly + search narrow the list).
   */
  async listGrades(activeOnly = false, search?: string) {
    return this.prisma.productGrade.findMany({
      where: {
        deletedAt: null,
        ...(activeOnly ? { isActive: true } : {}),
        ...(buildPerWordSearch(search, ['name', 'code']) ?? {}),
      },
      orderBy: { name: 'asc' },
    });
  }

  /**
   * IGDERP-333 — create a global grade.
   * Name must be globally unique (case-insensitive); code is
   * global-unique and auto-generated when omitted.
   */
  async createGrade(dto: CreateProductGradeDto) {
    const name = (dto.name || '').trim();
    if (!name) {
      throw new BadRequestException('Grade name is required');
    }
    const clash = await this.prisma.productGrade.findFirst({
      where: { name: { equals: name, mode: 'insensitive' }, deletedAt: null },
      select: { id: true },
    });
    if (clash) {
      throw new ConflictException(`Grade '${name}' already exists`);
    }
    let code = (dto.code || '').trim().toUpperCase();
    if (code) {
      const codeTaken = await this.prisma.productGrade.findFirst({
        where: { code, deletedAt: null },
        select: { id: true },
      });
      if (codeTaken) {
        throw new ConflictException(`Grade code '${code}' already exists`);
      }
    } else {
      code = await this.generateGradeCode();
    }
    return this.prisma.productGrade.create({
      data: { name, code },
    });
  }

  /**
   * IGDERP-333 — update a global grade (rename / recode / activate toggle).
   * Deactivating a grade that is linked to products is blocked.
   */
  async updateGrade(gradeId: string, dto: UpdateProductGradeDto) {
    const grade = await this.prisma.productGrade.findFirst({
      where: { id: gradeId, deletedAt: null },
    });
    if (!grade) {
      throw new NotFoundException('Grade not found');
    }
    const data: any = {};
    if (dto.name !== undefined) {
      const name = (dto.name || '').trim();
      if (!name) {
        throw new BadRequestException('Grade name is required');
      }
      const clash = await this.prisma.productGrade.findFirst({
        where: {
          name: { equals: name, mode: 'insensitive' },
          deletedAt: null,
          NOT: { id: gradeId },
        },
        select: { id: true },
      });
      if (clash) {
        throw new ConflictException(`Grade '${name}' already exists`);
      }
      data.name = name;
    }
    if (dto.code !== undefined) {
      const code = (dto.code || '').trim().toUpperCase();
      if (!code) {
        throw new BadRequestException('Grade code is required');
      }
      const codeTaken = await this.prisma.productGrade.findFirst({
        where: { code, deletedAt: null, NOT: { id: gradeId } },
        select: { id: true },
      });
      if (codeTaken) {
        throw new ConflictException(`Grade code '${code}' already exists`);
      }
      data.code = code;
    }
    if (dto.isActive !== undefined) {
      if (dto.isActive === false && grade.isActive) {
        await this.assertGradeNotLinked(gradeId, 'Cannot deactivate grade with linked product(s)');
      }
      data.isActive = dto.isActive;
    }
    if (Object.keys(data).length === 0) {
      return grade;
    }
    return this.prisma.productGrade.update({
      where: { id: gradeId },
      data,
    });
  }

  /**
   * IGDERP-333 — true soft delete (deletedAt + isActive=false). Blocked while
   * any live product still references the grade.
   */
  async deleteGrade(gradeId: string) {
    const grade = await this.prisma.productGrade.findFirst({
      where: { id: gradeId, deletedAt: null },
    });
    if (!grade) {
      throw new NotFoundException('Grade not found');
    }
    await this.assertGradeNotLinked(gradeId, 'Cannot delete grade with linked product(s)');
    await this.prisma.productGrade.update({
      where: { id: gradeId },
      data: { isActive: false, deletedAt: new Date() },
    });
  }

  /**
   * IGDERP-333 — shared guard: a grade with linked products can neither be
   * deactivated nor deleted.
   */
  private async assertGradeNotLinked(gradeId: string, message: string): Promise<void> {
    const linked = await this.prisma.product.count({
      where: { gradeId, deletedAt: null },
    });
    if (linked > 0) {
      throw new BadRequestException(`${message} (${linked}). Reassign those products first.`);
    }
  }
}
