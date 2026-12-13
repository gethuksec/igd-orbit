import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ConflictException,
} from '@nestjs/common';
import { PrismaService } from '../../shared/services';
import { CreatePaymentTermDto, UpdatePaymentTermDto, ListPaymentTermsDto } from './dto';
import { Prisma } from '@prisma/client';
import { randomBytes } from 'crypto';
import { buildPerWordSearch } from '../../shared/services/search.utils';

/**
 * IGDERP-387 follow-up: SUPERADMIN and OWNER are implicitly all-access and
 * must never appear in a term's role allow-list — the picker hides them and
 * the service strips them on save (defence in depth for direct API calls).
 */
export const PAYMENT_TERM_EXCLUDED_ROLE_CODES = ['SUPERADMIN', 'OWNER'];

/**
 * Payment Terms Service
 * Handles payment term master data operations
 */
@Injectable()
export class PaymentTermsService {
  constructor(private prisma: PrismaService) {}

  /**
   * Generate unique payment term code
   * Format: PYM-{random}
   * @returns Generated code string
   */
  async generateCode(): Promise<string> {
    let code: string;
    let isUnique = false;
    let attempts = 0;
    const maxAttempts = 10;

    while (!isUnique && attempts < maxAttempts) {
      const random = randomBytes(4).toString('hex').toUpperCase();
      code = `PYM-${random}`;

      const existing = await this.prisma.paymentTerm.findUnique({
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
   * Find all payment terms with search and pagination
   * @param query - Query parameters
   * @returns Paginated list of payment terms
   */
  async findAll(query: ListPaymentTermsDto) {
    const { page = 1, limit = 20, search, includeInactive, status } = query;

    // Ensure page and limit are numbers (fallback if transform didn't work)
    const pageNum = typeof page === 'string' ? parseInt(page, 10) : page || 1;
    const limitNum = typeof limit === 'string' ? parseInt(limit, 10) : limit || 20;

    const skip = (pageNum - 1) * limitNum;
    const where: Prisma.PaymentTermWhereInput = {};

    // Apply status filter (products-style: deletedAt follows status —
    // delete() sets isActive=false AND deletedAt=now, so the inactive
    // filter must look at trashed rows instead of excluding them)
    if (status === 'inactive') {
      where.isActive = false;
      where.deletedAt = { not: null };
    } else if (status === 'all' || (includeInactive && !status)) {
      // Show all records - no deletedAt / isActive filter
      where.deletedAt = undefined;
    } else {
      // Default + status === 'active': live rows only (backward compatible)
      where.isActive = true;
      where.deletedAt = null;
    }

    // Search filter
    if (search) {
      where.AND = buildPerWordSearch(search, [
        'name',
        'code',
      ]);
    }

    const [data, total] = await Promise.all([
      this.prisma.paymentTerm.findMany({
        where,
        skip,
        take: limitNum,
        orderBy: { name: 'asc' },
        include: {
          roleAccess: {
            include: { role: { select: { id: true, code: true, name: true } } },
          },
        },
      }),
      this.prisma.paymentTerm.count({ where }),
    ]);

    return {
      data: data.map((term) => this.mapTerm(term)),
      meta: {
        total,
        page: pageNum,
        limit: limitNum,
        totalPages: Math.ceil(total / limitNum),
      },
    };
  }

  /**
   * Find payment term by ID
   * @param id - Payment Term ID
   * @returns Payment term detail
   */
  async findById(id: string) {
    const paymentTerm = await this.prisma.paymentTerm.findFirst({
      where: { id, deletedAt: null },
      include: {
        roleAccess: {
          include: { role: { select: { id: true, code: true, name: true } } },
        },
      },
    });

    if (!paymentTerm) {
      throw new NotFoundException('Payment term not found');
    }

    return this.mapTerm(paymentTerm);
  }

  /** IGDERP-387: flatten roleAccess to allowedRoles for the FE. */
  private mapTerm(term: any) {
    const { roleAccess, ...rest } = term;
    return {
      ...rest,
      allowedRoles: (roleAccess ?? []).map((entry: any) => entry.role),
    };
  }

  /** Validate that every id belongs to an existing role. */
  private async assertRolesExist(roleIds: string[]) {
    const unique = [...new Set(roleIds)];
    if (unique.length === 0) return [];
    const roles = await this.prisma.role.findMany({
      where: { id: { in: unique } },
      select: { id: true },
    });
    if (roles.length !== unique.length) {
      throw new BadRequestException('Satu atau lebih role tidak ditemukan');
    }
    return unique;
  }

  /**
   * IGDERP-387 follow-up: drop SUPERADMIN/OWNER ids — they are implicitly
   * all-access, so persisting them in the allow-list is meaningless noise.
   */
  private async dropExcludedRoles(roleIds: string[]) {
    if (roleIds.length === 0) return [];
    const roles = await this.prisma.role.findMany({
      where: { id: { in: roleIds } },
      select: { id: true, code: true },
    });
    return roles
      .filter((role) => !PAYMENT_TERM_EXCLUDED_ROLE_CODES.includes(role.code))
      .map((role) => role.id);
  }

  /**
   * Create new payment term
   * @param createPaymentTermDto - Payment term creation data
   * @returns Created payment term
   */
  async create(createPaymentTermDto: CreatePaymentTermDto) {
    const { allowedRoleIds, ...payload } = createPaymentTermDto as any;
    // Generate code if not provided
    let code = payload.code;
    if (!code) {
      code = await this.generateCode();
    } else {
      // Check code uniqueness
      const existing = await this.prisma.paymentTerm.findUnique({
        where: { code },
      });
      if (existing) {
        throw new ConflictException('Payment term code already exists');
      }
    }

    // Check name uniqueness
    const existingName = await this.prisma.paymentTerm.findFirst({
      where: {
        name: payload.name,
        deletedAt: null,
      },
    });

    if (existingName) {
      throw new ConflictException('Payment term name must be unique');
    }

    const roleIds = allowedRoleIds?.length
      ? await this.dropExcludedRoles(await this.assertRolesExist(allowedRoleIds))
      : [];

    // Create payment term
    const paymentTerm = await this.prisma.paymentTerm.create({
      data: {
        code,
        name: payload.name,
        days: payload.days ?? 0,
        isActive: true,
        ...(roleIds.length
          ? { roleAccess: { create: roleIds.map((roleId) => ({ roleId })) } }
          : {}),
      },
      include: {
        roleAccess: {
          include: { role: { select: { id: true, code: true, name: true } } },
        },
      },
    });

    return this.mapTerm(paymentTerm);
  }

  /**
   * Update payment term
   * @param id - Payment Term ID
   * @param updatePaymentTermDto - Payment term update data
   * @returns Updated payment term
   */
  async update(id: string, updatePaymentTermDto: UpdatePaymentTermDto) {
    const { allowedRoleIds } = updatePaymentTermDto as any;
    const paymentTerm = await this.prisma.paymentTerm.findFirst({
      where: { id, deletedAt: null },
    });

    if (!paymentTerm) {
      throw new NotFoundException('Payment term not found');
    }

    // IGDERP-387: system terms (Tunai) are immutable — no edit, no deactivate.
    if (paymentTerm.isSystem) {
      throw new BadRequestException('Termin sistem tidak dapat diubah');
    }
    if (updatePaymentTermDto.name && updatePaymentTermDto.name !== paymentTerm.name) {
      const existingName = await this.prisma.paymentTerm.findFirst({
        where: {
          name: updatePaymentTermDto.name,
          deletedAt: null,
          id: { not: id },
        },
      });

      if (existingName) {
        throw new ConflictException('Payment term name must be unique');
      }
    }

    // Check code uniqueness if updating
    if (updatePaymentTermDto.code && updatePaymentTermDto.code !== paymentTerm.code) {
      const existing = await this.prisma.paymentTerm.findUnique({
        where: { code: updatePaymentTermDto.code },
      });
      if (existing) {
        throw new ConflictException('Payment term code already exists');
      }
    }

    // Prepare update data
    const updateData: any = {};

    if (updatePaymentTermDto.name !== undefined) {
      updateData.name = updatePaymentTermDto.name;
    }
    if (updatePaymentTermDto.code !== undefined) {
      updateData.code = updatePaymentTermDto.code;
    }
    if (updatePaymentTermDto.days !== undefined) {
      updateData.days = updatePaymentTermDto.days;
    }
    if (updatePaymentTermDto.isActive !== undefined) {
      updateData.isActive = updatePaymentTermDto.isActive;
    }

    // Update payment term (+ role access when provided — IGDERP-387)
    const updatedPaymentTerm = await this.prisma.$transaction(async (tx) => {
      await tx.paymentTerm.update({
        where: { id },
        data: updateData,
      });
      if (allowedRoleIds !== undefined) {
        const roleIds = allowedRoleIds?.length
          ? await this.dropExcludedRoles(await this.assertRolesExist(allowedRoleIds))
          : [];
        await tx.paymentTermRole.deleteMany({ where: { paymentTermId: id } });
        if (roleIds.length) {
          await tx.paymentTermRole.createMany({
            data: roleIds.map((roleId) => ({ paymentTermId: id, roleId })),
          });
        }
      }
      return tx.paymentTerm.findUnique({
        where: { id },
        include: {
          roleAccess: {
            include: { role: { select: { id: true, code: true, name: true } } },
          },
        },
      });
    });

    return this.mapTerm(updatedPaymentTerm);
  }

  /**
   * Soft delete payment term
   * @param id - Payment Term ID
   */
  async delete(id: string): Promise<void> {
    const paymentTerm = await this.prisma.paymentTerm.findFirst({
      where: { id, deletedAt: null },
    });

    if (!paymentTerm) {
      throw new NotFoundException('Payment term not found');
    }

    // IGDERP-387: Tunai is the system fallback term — never removable.
    if (paymentTerm.isSystem) {
      throw new BadRequestException('Termin sistem tidak dapat dihapus');
    }

    // Block removal while any master/transaction still points at the term.
    const [customers, suppliers, serviceOrders, sales] = await Promise.all([
      this.prisma.customer.count({ where: { paymentTermId: id } }),
      this.prisma.supplier.count({ where: { paymentTermId: id } }),
      this.prisma.serviceOrder.count({ where: { paymentTermId: id } }),
      this.prisma.salesTransaction.count({ where: { paymentTermId: id } }),
    ]);
    const usage = customers + suppliers + serviceOrders + sales;
    if (usage > 0) {
      throw new BadRequestException(
        `Termin masih dipakai (${usage} data) — tidak dapat dihapus`,
      );
    }

    // Soft delete (set isActive to false)
    await this.prisma.paymentTerm.update({
      where: { id },
      data: {
        isActive: false,
        deletedAt: new Date(),
      },
    });
  }

  /**
   * IGDERP-387: terms the caller's roles may pick at transaction entry.
   * System terms (Tunai) are always allowed; SUPERADMIN and OWNER
   * (implicitly all-access, never stored in the allow-list) see everything.
   */
  async allowedForRoles(roleCodes: string[]) {
    const codes = (roleCodes ?? []).filter(Boolean);
    const select = {
      id: true,
      code: true,
      name: true,
      days: true,
      isSystem: true,
    } as const;

    if (codes.includes('SUPERADMIN') || codes.includes('OWNER')) {
      return this.prisma.paymentTerm.findMany({
        where: { isActive: true, deletedAt: null },
        select,
        orderBy: [{ days: 'asc' }, { name: 'asc' }],
      });
    }

    const roles = codes.length
      ? await this.prisma.role.findMany({
          where: { code: { in: codes } },
          select: { id: true },
        })
      : [];
    const roleIds = roles.map((role) => role.id);

    return this.prisma.paymentTerm.findMany({
      where: {
        isActive: true,
        deletedAt: null,
        OR: [
          { isSystem: true },
          ...(roleIds.length
            ? [{ roleAccess: { some: { roleId: { in: roleIds } } } }]
            : []),
        ],
      },
      select,
      orderBy: [{ days: 'asc' }, { name: 'asc' }],
    });
  }
}
