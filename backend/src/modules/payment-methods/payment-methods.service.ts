import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ConflictException,
} from '@nestjs/common';
import { PrismaService } from '../../shared/services';
import {
  CreatePaymentMethodDto,
  UpdatePaymentMethodDto,
  ListPaymentMethodsDto,
} from './dto';
import { Prisma } from '@prisma/client';
import {
  PAYMENT_METHOD_CODES,
  normalizePaymentMethodCode,
  PaymentMethodSurface,
} from './payment-method-aliases';
import { buildPerWordSearch } from '../../shared/services/search.utils';

/** Minimal Prisma surface the resolver needs — keeps callers' mocks small. */
export interface PaymentMethodTable {
  findFirst: (args: any) => Promise<any>;
}

/**
 * Validate a raw method code against the `payment_methods` master.
 * Shared by POS (surface 'pos'), Sales (surface null = any active row),
 * Sales Return refunds (surface 'sr') and service payments (surface
 * 'service'). Unknown / inactive / surface-disabled codes fail fast quoting
 * the offender. Returns the canonical master row.
 *
 * Pre-migration tolerance: when the `payment_methods` table does not exist
 * yet (code deployed before the migration ran), validation degrades to the
 * legacy hardcoded set instead of 500ing every sale.
 */
export async function resolvePaymentMethodOrThrow(
  prisma: { paymentMethod: PaymentMethodTable },
  rawCode: unknown,
  surface: PaymentMethodSurface | null,
): Promise<any> {
  const original = String(rawCode ?? '');
  const code = normalizePaymentMethodCode(rawCode);
  if (!code) {
    throw new BadRequestException('Metode pembayaran wajib diisi');
  }
  let row: any;
  try {
    row = await prisma.paymentMethod.findFirst({
      where: { code, deletedAt: null },
    });
  } catch (e: any) {
    if (isMissingTableError(e)) {
      console.warn(
        `[payment-methods] master table unreadable — legacy fallback for '${code}'`,
      );
      if (!(PAYMENT_METHOD_CODES as readonly string[]).includes(code)) {
        throw new BadRequestException(
          `Metode pembayaran '${original || code}' tidak dikenal atau nonaktif`,
        );
      }
      row = { code, name: code, isActive: true, showInPos: true, showInSr: true, showInService: true };
    } else {
      throw e;
    }
  }
  if (!row || row.isActive === false) {
    throw new BadRequestException(
      `Metode pembayaran '${original || code}' tidak dikenal atau nonaktif`,
    );
  }
  if (surface === 'pos' && !row.showInPos) {
    throw new BadRequestException(
      `Metode '${row.name}' nonaktif untuk POS`,
    );
  }
  if (surface === 'sr' && !row.showInSr) {
    throw new BadRequestException(
      `Metode '${row.name}' nonaktif untuk retur`,
    );
  }
  if (surface === 'service' && !row.showInService) {
    throw new BadRequestException(
      `Metode '${row.name}' nonaktif untuk service`,
    );
  }
  return row;
}

/** Prisma "table missing" signals across providers/versions. */
function isMissingTableError(e: any): boolean {
  if (e?.code === 'P2021') return true;
  const msg = `${e?.message ?? ''} ${e?.code ?? ''}`;
  return /payment_methods|relation .* does not exist|no such table|table .* doesn'?t exist/i.test(
    msg,
  );
}

/**
 * Payment Methods Service (IGDERP-388)
 * Canonical payment method master with per-surface activation toggles.
 * Mirrors the payment-terms status/soft-delete conventions; the cash row is
 * the immutable system method (no edit, no deactivate, no delete).
 */
@Injectable()
export class PaymentMethodsService {
  constructor(private prisma: PrismaService) {}

  /**
   * Find all payment methods with search and pagination
   */
  async findAll(query: ListPaymentMethodsDto) {
    const { page = 1, limit = 20, search, includeInactive, status } = query;

    const pageNum = typeof page === 'string' ? parseInt(page, 10) : page || 1;
    const limitNum =
      typeof limit === 'string' ? parseInt(limit, 10) : limit || 20;

    const skip = (pageNum - 1) * limitNum;
    const where: Prisma.PaymentMethodWhereInput = {};

    // Same status convention as payment-terms: delete() sets
    // isActive=false AND deletedAt=now, so the inactive filter must look at
    // trashed rows instead of excluding them.
    if (status === 'inactive') {
      where.isActive = false;
      where.deletedAt = { not: null };
    } else if (status === 'all' || (includeInactive && !status)) {
      where.deletedAt = undefined;
    } else {
      where.isActive = true;
      where.deletedAt = null;
    }

    if (search) {
      where.AND = buildPerWordSearch(search, [
        'name',
        'code',
      ]);
    }

    const [data, total] = await Promise.all([
      this.prisma.paymentMethod.findMany({
        where,
        skip,
        take: limitNum,
        orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
      }),
      this.prisma.paymentMethod.count({ where }),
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
   * Live methods for a transaction-entry surface.
   * surface 'pos' -> showInPos rows; 'sr' -> showInSr rows;
   * 'service' -> showInService rows; 'all'/omitted -> every active row.
   * Ordered for dropdowns (sortOrder, then name).
   */
  async activeFor(surface?: string) {
    const where: Prisma.PaymentMethodWhereInput = {
      isActive: true,
      deletedAt: null,
    };
    if (surface === 'pos') where.showInPos = true;
    else if (surface === 'sr') where.showInSr = true;
    else if (surface === 'service') where.showInService = true;
    return this.prisma.paymentMethod.findMany({
      where,
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
    });
  }

  /**
   * Find payment method by ID
   */
  async findById(id: string) {
    const method = await this.prisma.paymentMethod.findFirst({
      where: { id, deletedAt: null },
    });

    if (!method) {
      throw new NotFoundException('Payment method not found');
    }

    return method;
  }

  /**
   * Create new payment method
   */
  async create(createDto: CreatePaymentMethodDto) {
    const code = normalizePaymentMethodCode(createDto.code)
      || this.slugify(createDto.name);
    if (!/^[a-z0-9-]+$/.test(code)) {
      throw new BadRequestException(
        'Code must be lowercase letters, numbers or dashes',
      );
    }

    const existing = await this.prisma.paymentMethod.findUnique({
      where: { code },
    });
    if (existing) {
      throw new ConflictException('Payment method code already exists');
    }

    const existingName = await this.prisma.paymentMethod.findFirst({
      where: { name: createDto.name, deletedAt: null },
    });
    if (existingName) {
      throw new ConflictException('Payment method name must be unique');
    }

    return this.prisma.paymentMethod.create({
      data: {
        code,
        name: createDto.name,
        isActive: createDto.isActive ?? true,
        showInPos: createDto.showInPos ?? true,
        showInSr: createDto.showInSr ?? false,
        showInService: createDto.showInService ?? false,
        sortOrder: createDto.sortOrder ?? 0,
      },
    });
  }

  /**
   * Update payment method — system rows (cash) are fully immutable.
   */
  async update(id: string, updateDto: UpdatePaymentMethodDto) {
    const method = await this.prisma.paymentMethod.findFirst({
      where: { id, deletedAt: null },
    });

    if (!method) {
      throw new NotFoundException('Payment method not found');
    }

    if (method.isSystem) {
      throw new BadRequestException('Metode sistem tidak dapat diubah');
    }

    if (updateDto.name && updateDto.name !== method.name) {
      const existingName = await this.prisma.paymentMethod.findFirst({
        where: {
          name: updateDto.name,
          deletedAt: null,
          id: { not: id },
        },
      });
      if (existingName) {
        throw new ConflictException('Payment method name must be unique');
      }
    }

    if (updateDto.code && updateDto.code !== method.code) {
      const code = normalizePaymentMethodCode(updateDto.code);
      const existing = await this.prisma.paymentMethod.findUnique({
        where: { code },
      });
      if (existing) {
        throw new ConflictException('Payment method code already exists');
      }
    }

    const updateData: any = {};
    if (updateDto.name !== undefined) updateData.name = updateDto.name;
    if (updateDto.code !== undefined)
      updateData.code = normalizePaymentMethodCode(updateDto.code);
    if (updateDto.showInPos !== undefined)
      updateData.showInPos = updateDto.showInPos;
    if (updateDto.showInSr !== undefined)
      updateData.showInSr = updateDto.showInSr;
    if (updateDto.showInService !== undefined)
      updateData.showInService = updateDto.showInService;
    if (updateDto.isActive !== undefined)
      updateData.isActive = updateDto.isActive;
    if (updateDto.sortOrder !== undefined)
      updateData.sortOrder = updateDto.sortOrder;

    return this.prisma.paymentMethod.update({
      where: { id },
      data: updateData,
    });
  }

  /**
   * Soft delete payment method. System rows are protected; rows referenced
   * by payments (free-text code, no FK) or returns block removal.
   */
  async delete(id: string): Promise<void> {
    const method = await this.prisma.paymentMethod.findFirst({
      where: { id, deletedAt: null },
    });

    if (!method) {
      throw new NotFoundException('Payment method not found');
    }

    if (method.isSystem) {
      throw new BadRequestException('Metode sistem tidak dapat dihapus');
    }

    const [payments, returns] = await Promise.all([
      this.prisma.payment.count({ where: { paymentMethod: method.code } }),
      this.prisma.salesReturn.count({ where: { refundMethod: method.code } }),
    ]);
    if (payments + returns > 0) {
      throw new BadRequestException(
        `Metode masih dipakai (${payments + returns} data) — tidak dapat dihapus`,
      );
    }

    await this.prisma.paymentMethod.update({
      where: { id },
      data: { isActive: false, deletedAt: new Date() },
    });
  }

  private slugify(name: string): string {
    return String(name ?? '')
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 32);
  }
}
