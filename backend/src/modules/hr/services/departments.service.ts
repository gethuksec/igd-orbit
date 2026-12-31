import { Injectable, NotFoundException, BadRequestException } from '@nestjs/common';
import { PrismaService } from '../../../shared/services/prisma.service';
import { CreateDepartmentDto } from '../dto/create-department.dto';
import { UpdateDepartmentDto } from '../dto/update-department.dto';
import { buildPerWordSearch } from '../../../shared/services/search.utils';

@Injectable()
export class DepartmentsService {
  constructor(private prisma: PrismaService) {}

  async findAll() {
    const departments = await this.prisma.department.findMany({
      where: { isActive: true, deletedAt: null },
      include: {
        parentDepartment: { select: { id: true, name: true } },
        branch: { select: { id: true, name: true } },
        _count: { select: { employees: true } },
      },
      orderBy: { name: 'asc' },
    });
    return { data: departments, total: departments.length };
  }

  async findAllPaginated(page: number, limit: number, search?: string, status?: string) {
    const skip = (page - 1) * limit;
    const where: any = { deletedAt: null };
    if (status === 'active') {
      where.isActive = true;
    } else if (status === 'inactive') {
      where.isActive = false;
    } else if (status === 'all') {
      // Show all live records - no isActive filter
    } else {
      where.isActive = true;
    }
    if (search) {
      where.AND = buildPerWordSearch(search, [
        'name',
        'code',
      ]);
    }
    const [departments, total] = await Promise.all([
      this.prisma.department.findMany({
        where,
        skip,
        take: limit,
        include: {
          parentDepartment: { select: { id: true, name: true } },
          branch: { select: { id: true, name: true } },
          _count: { select: { employees: true } },
        },
        orderBy: { name: 'asc' },
      }),
      this.prisma.department.count({ where }),
    ]);
    return {
      data: departments,
      meta: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  async findById(id: string) {
    const department = await this.prisma.department.findFirst({
      where: { id, deletedAt: null },
      include: {
        parentDepartment: { select: { id: true, name: true } },
        branch: { select: { id: true, name: true } },
        childDepartments: { select: { id: true, name: true } },
        _count: { select: { employees: true } },
      },
    });
    if (!department) {
      throw new NotFoundException('Department not found');
    }
    return department;
  }

  async create(dto: CreateDepartmentDto) {
    const level = await this.resolveLevel(dto.parentDepartmentId, dto.level);
    const department = await this.prisma.department.create({
      data: {
        code: dto.code,
        name: dto.name,
        level,
        parentDepartmentId: dto.parentDepartmentId,
        branchId: dto.branchId,
        isActive: dto.isActive ?? true,
      },
      include: {
        parentDepartment: { select: { id: true, name: true } },
        branch: { select: { id: true, name: true } },
      },
    });
    return department;
  }

  async update(id: string, dto: UpdateDepartmentDto) {
    const existing = await this.prisma.department.findFirst({
      where: { id, deletedAt: null },
    });
    if (!existing) {
      throw new NotFoundException('Department not found');
    }
    const parentId = dto.parentDepartmentId !== undefined ? dto.parentDepartmentId : existing.parentDepartmentId;
    const level =
      dto.parentDepartmentId !== undefined || dto.level !== undefined
        ? await this.resolveLevel(parentId, dto.level)
        : undefined;
    const department = await this.prisma.department.update({
      where: { id },
      data: {
        name: dto.name,
        level,
        parentDepartmentId: dto.parentDepartmentId,
        branchId: dto.branchId,
        isActive: dto.isActive,
      },
      include: {
        parentDepartment: { select: { id: true, name: true } },
        branch: { select: { id: true, name: true } },
      },
    });
    return department;
  }

  /**
   * IGDERP-277: roots are level 1 (level 0 reserved for owner tier),
   * children must be exactly parent + 1.
   */
  private async resolveLevel(parentId: string | null | undefined, level?: number): Promise<number> {
    if (!parentId) {
      return level ?? 1;
    }
    const parent = await this.prisma.department.findFirst({
      where: { id: parentId, deletedAt: null },
    });
    if (!parent) {
      throw new BadRequestException('Parent department not found');
    }
    const expected = parent.level + 1;
    if (level !== undefined && level !== expected) {
      throw new BadRequestException(`Child department level must be parent + 1 (${expected})`);
    }
    return expected;
  }

  async remove(id: string) {
    const existing = await this.prisma.department.findFirst({
      where: { id, deletedAt: null },
    });
    if (!existing) {
      throw new NotFoundException('Department not found');
    }
    // Soft delete - set inactive + timestamp deletion
    await this.prisma.department.update({
      where: { id },
      data: { isActive: false, deletedAt: new Date() },
    });
    return { message: 'Department deactivated successfully' };
  }
}
