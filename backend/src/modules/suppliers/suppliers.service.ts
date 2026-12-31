import {
  Injectable,
  NotFoundException,
  ConflictException,
  BadRequestException,
} from '@nestjs/common';
import { randomBytes } from 'crypto';
import { Prisma, Supplier } from '@prisma/client';
import { PrismaService } from '../../shared/services';
import {
  buildPerWordSearch,
  rankByPhrase,
} from '../../shared/services/search.utils';
import { CreateSupplierDto, UpdateSupplierDto, ListSuppliersDto } from './dto';
import { normalizeWilayahPart } from '../../shared/utils/wilayah';

/**
 * Suppliers Service (IGDERP-381)
 * Suppliers live in their own table — this service never touches customers.
 * Supplier-only terminology throughout (no vendor/customerType references).
 */
@Injectable()
export class SuppliersService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Generate unique supplier code
   * Format: 10-char alphanumeric (A-Z, 0-9), same scheme as legacy
   * wholesale codes so migrated rows and new rows look uniform.
   * @returns Generated code string
   */
  async generateSupplierCode(): Promise<string> {
    const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
    let code: string;
    let isUnique = false;
    let attempts = 0;
    const maxAttempts = 10;

    while (!isUnique && attempts < maxAttempts) {
      const bytes = randomBytes(10);
      code = Array.from(bytes, (b) => ALPHABET[b % ALPHABET.length]).join('');

      const existing = await this.prisma.supplier.findFirst({
        where: { supplierCode: code, deletedAt: null },
      });

      if (!existing) {
        isUnique = true;
      }

      attempts++;
    }

    if (!isUnique) {
      throw new BadRequestException('Failed to generate unique supplier code after multiple attempts');
    }

    return code!;
  }

  /**
   * List suppliers with filters and search, paginated.
   * Each row is enriched with live aggregates (all computed from real data):
   * - totalHutang: sum of open purchase-order totals (ordered / partially_received / received)
   * - totalPiutang: sum of completed purchase-return credit (supplier owes us)
   * - stokTerhutang: sum of outstanding PO item quantities (ordered - received)
   */
  async findAll(query: ListSuppliersDto) {
    const {
      page = 1,
      limit = 20,
      search,
      'filter[status]': filterStatus = 'active',
      'filter[isActive]': filterIsActive,
      sort = 'createdAt',
    } = query;

    const pageNum = typeof page === 'string' ? parseInt(page, 10) : page || 1;
    const limitNum = typeof limit === 'string' ? parseInt(limit, 10) : limit || 20;
    const skip = (pageNum - 1) * limitNum;

    const where: Prisma.SupplierWhereInput = {
      deletedAt: null,
    };

    // Status filter: soft-deleted rows are always excluded.
    if (filterStatus === 'active') {
      where.isActive = true;
    } else if (filterStatus === 'inactive') {
      where.isActive = false;
    } else if (filterStatus === 'all') {
      // Show all live records - no isActive filter
    }

    if (filterIsActive !== undefined) {
      where.isActive = filterIsActive;
    }

    if (search) {
      where.AND = buildPerWordSearch(search, [
        'name',
        'supplierCode',
        'email',
        'phone',
        'subdistrict',
      ]);
    }

    const order = query.order || 'desc';
    const orderBy: Prisma.SupplierOrderByWithRelationInput =
      sort === 'name' ? { name: order } : { createdAt: order };

    let suppliers: Supplier[];
    let total: number;
    try {
      [suppliers, total] = await Promise.all([
        this.prisma.supplier.findMany({
          where,
          skip,
          take: limitNum,
          orderBy,
          include: {
            linkedBranch: { select: { id: true, code: true, name: true } },
          },
        }),
        this.prisma.supplier.count({ where }),
      ]);
    } catch (error) {
      console.error('Database error in suppliers.findAll:', error);
      throw error;
    }

    // IGDERP-392: exact-phrase hits float to the top of the fetched page.
    const ranked = rankByPhrase(suppliers, search, (s: any) => [
      s.name,
      s.supplierCode,
      s.email,
      s.phone,
      s.subdistrict,
    ]);
    const data = await this.enrichWithDebtAggregates(ranked);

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
   * Attach hutang/piutang/stok-terhutang aggregates to supplier rows.
   * Missing relations yield 0 — never null — so FE can sum safely.
   */
  async enrichWithDebtAggregates(suppliers: Supplier[]) {
    if (!suppliers || suppliers.length === 0) {
      return suppliers;
    }
    const ids = suppliers.map((s) => s.id);
    const OPEN_PO_STATUSES = ['ordered', 'partially_received', 'received'];

    const [poTotals, returnTotals, openItems] = await Promise.all([
      this.prisma.purchaseOrder.groupBy({
        by: ['supplierId'],
        where: { supplierId: { in: ids }, status: { in: OPEN_PO_STATUSES } },
        _sum: { totalAmount: true },
      }),
      this.prisma.purchaseReturn.groupBy({
        by: ['supplierId'],
        where: { supplierId: { in: ids }, status: 'completed' },
        _sum: { totalValue: true },
      }),
      this.prisma.purchaseOrderItem.findMany({
        where: {
          purchaseOrder: {
            supplierId: { in: ids },
            status: { in: OPEN_PO_STATUSES },
          },
        },
        select: {
          quantityOrdered: true,
          quantityReceived: true,
          purchaseOrder: { select: { supplierId: true } },
        },
      }),
    ]);

    const hutangBySupplier = new Map<string, number>();
    for (const row of poTotals) {
      hutangBySupplier.set(
        row.supplierId,
        Number(row._sum.totalAmount?.toString() ?? 0),
      );
    }
    const piutangBySupplier = new Map<string, number>();
    for (const row of returnTotals) {
      piutangBySupplier.set(
        row.supplierId,
        Number(row._sum.totalValue?.toString() ?? 0),
      );
    }
    const stokBySupplier = new Map<string, number>();
    for (const item of openItems) {
      const sid = item.purchaseOrder.supplierId;
      const outstanding =
        Number(item.quantityOrdered?.toString() ?? 0) -
        Number(item.quantityReceived?.toString() ?? 0);
      if (outstanding > 0) {
        stokBySupplier.set(sid, (stokBySupplier.get(sid) ?? 0) + outstanding);
      }
    }

    return suppliers.map((s) => ({
      ...s,
      linkedBranchName: (s as any).linkedBranch?.name ?? null,
      totalHutang: hutangBySupplier.get(s.id) ?? 0,
      totalPiutang: piutangBySupplier.get(s.id) ?? 0,
      stokTerhutang: stokBySupplier.get(s.id) ?? 0,
    }));
  }

  /**
   * Find supplier by ID with live debt aggregates
   * @param id - Supplier ID
   * @returns Supplier detail
   */
  async findById(id: string) {
    const supplier = await this.prisma.supplier.findUnique({
      where: { id },
      include: {
        paymentTerm: { select: { id: true, name: true, days: true } },
        linkedBranch: { select: { id: true, code: true, name: true } },
      },
    });

    if (!supplier || supplier.deletedAt) {
      throw new NotFoundException('Supplier not found');
    }

    const [enriched] = await this.enrichWithDebtAggregates([supplier]);
    return enriched;
  }

  /**
   * Create new supplier — writes to suppliers only, never to customers.
   * @param createSupplierDto - Supplier creation data
   * @param _userId - User ID who created this supplier
   * @returns Created supplier
   */
  async create(createSupplierDto: CreateSupplierDto, _userId: string) {
    // Generate supplier code if not provided
    let supplierCode = createSupplierDto.supplierCode?.trim().toUpperCase();
    if (!supplierCode) {
      supplierCode = await this.generateSupplierCode();
    } else {
      const existing = await this.prisma.supplier.findFirst({
        where: { supplierCode, deletedAt: null },
      });
      if (existing) {
        throw new ConflictException('Supplier code already exists');
      }
    }

    // Validate email uniqueness if provided
    if (createSupplierDto.email) {
      const existingEmail = await this.prisma.supplier.findFirst({
        where: {
          email: createSupplierDto.email,
          deletedAt: null,
        },
      });
      if (existingEmail) {
        throw new ConflictException('Email already exists');
      }
    }

    // Validate phone uniqueness
    const existingPhone = await this.prisma.supplier.findFirst({
      where: {
        phone: createSupplierDto.phone,
        deletedAt: null,
      },
    });
    if (existingPhone) {
      throw new ConflictException('Phone number already exists');
    }

    // IGDERP-387: resolve the term so the days snapshot stays in sync.
    const paymentTerm = createSupplierDto.paymentTermId
      ? await this.prisma.paymentTerm.findFirst({
          where: { id: createSupplierDto.paymentTermId, deletedAt: null },
          select: { id: true, days: true },
        })
      : null;
    if (createSupplierDto.paymentTermId && !paymentTerm) {
      throw new BadRequestException('Termin tidak ditemukan');
    }

    const supplier = await this.prisma.supplier.create({
      data: {
        supplierCode,
        name: createSupplierDto.name,
        contactPerson: createSupplierDto.contactPerson,
        phone: createSupplierDto.phone,
        alternatePhone: createSupplierDto.alternatePhone,
        email: createSupplierDto.email,
        address: createSupplierDto.address,
        subdistrict: normalizeWilayahPart(createSupplierDto.subdistrict, 'district') || null,
        city: normalizeWilayahPart(createSupplierDto.city, 'city') || null,
        province: normalizeWilayahPart(createSupplierDto.province, 'province') || null,
        postalCode: createSupplierDto.postalCode,
        country: createSupplierDto.country ?? 'Indonesia',
        idType: createSupplierDto.idType,
        idNumber: createSupplierDto.idNumber,
        taxId: createSupplierDto.taxId,
        taxName: createSupplierDto.taxName,
        taxIdType: createSupplierDto.taxIdType,
        taxAddress: createSupplierDto.taxAddress,
        idTKU: createSupplierDto.idTKU,
        taxTransactionDetail: createSupplierDto.taxTransactionDetail,
        paymentTermId: paymentTerm?.id ?? null,
        paymentTermDays: paymentTerm?.days ?? null,
        notes: createSupplierDto.notes,
        isActive: createSupplierDto.isActive ?? true,
      },
    });

    return supplier;
  }

  /**
   * Update supplier info (supplierCode is immutable)
   * @param id - Supplier ID
   * @param updateSupplierDto - Supplier update data
   * @param _userId - User ID who updated this supplier
   * @returns Updated supplier
   */
  async update(id: string, updateSupplierDto: UpdateSupplierDto, _userId: string) {
    const supplier = await this.prisma.supplier.findUnique({
      where: { id },
    });

    if (!supplier || supplier.deletedAt) {
      throw new NotFoundException('Supplier not found');
    }

    // Validate email uniqueness if changed
    if (updateSupplierDto.email && updateSupplierDto.email !== supplier.email) {
      const existingEmail = await this.prisma.supplier.findFirst({
        where: {
          email: updateSupplierDto.email,
          deletedAt: null,
          id: { not: id },
        },
      });
      if (existingEmail) {
        throw new ConflictException('Email already exists');
      }
    }

    // Validate phone uniqueness if changed
    if (updateSupplierDto.phone && updateSupplierDto.phone !== supplier.phone) {
      const existingPhone = await this.prisma.supplier.findFirst({
        where: {
          phone: updateSupplierDto.phone,
          deletedAt: null,
          id: { not: id },
        },
      });
      if (existingPhone) {
        throw new ConflictException('Phone number already exists');
      }
    }

    // IGDERP-387: replace/clear the term together with its days snapshot.
    let termUpdate: { paymentTermId: string | null; paymentTermDays: number | null } | undefined;
    if (updateSupplierDto.paymentTermId !== undefined) {
      if (!updateSupplierDto.paymentTermId) {
        termUpdate = { paymentTermId: null, paymentTermDays: null };
      } else {
        const term = await this.prisma.paymentTerm.findFirst({
          where: { id: updateSupplierDto.paymentTermId, deletedAt: null },
          select: { id: true, days: true },
        });
        if (!term) {
          throw new BadRequestException('Termin tidak ditemukan');
        }
        termUpdate = { paymentTermId: term.id, paymentTermDays: term.days };
      }
    }

    const updated = await this.prisma.supplier.update({
      where: { id },
      data: {
        ...(termUpdate ?? {}),
        ...(updateSupplierDto.name !== undefined && { name: updateSupplierDto.name }),
        ...(updateSupplierDto.contactPerson !== undefined && { contactPerson: updateSupplierDto.contactPerson }),
        ...(updateSupplierDto.phone !== undefined && { phone: updateSupplierDto.phone }),
        ...(updateSupplierDto.alternatePhone !== undefined && { alternatePhone: updateSupplierDto.alternatePhone }),
        ...(updateSupplierDto.email !== undefined && { email: updateSupplierDto.email }),
        ...(updateSupplierDto.address !== undefined && { address: updateSupplierDto.address }),
        ...(updateSupplierDto.subdistrict !== undefined && {
          subdistrict: normalizeWilayahPart(updateSupplierDto.subdistrict, 'district') || null,
        }),
        ...(updateSupplierDto.city !== undefined && {
          city: normalizeWilayahPart(updateSupplierDto.city, 'city') || null,
        }),
        ...(updateSupplierDto.province !== undefined && {
          province: normalizeWilayahPart(updateSupplierDto.province, 'province') || null,
        }),
        ...(updateSupplierDto.postalCode !== undefined && { postalCode: updateSupplierDto.postalCode }),
        ...(updateSupplierDto.country !== undefined && { country: updateSupplierDto.country }),
        ...(updateSupplierDto.idType !== undefined && { idType: updateSupplierDto.idType }),
        ...(updateSupplierDto.idNumber !== undefined && { idNumber: updateSupplierDto.idNumber }),
        ...(updateSupplierDto.taxId !== undefined && { taxId: updateSupplierDto.taxId }),
        ...(updateSupplierDto.taxName !== undefined && { taxName: updateSupplierDto.taxName }),
        ...(updateSupplierDto.taxIdType !== undefined && { taxIdType: updateSupplierDto.taxIdType }),
        ...(updateSupplierDto.taxAddress !== undefined && { taxAddress: updateSupplierDto.taxAddress }),
        ...(updateSupplierDto.idTKU !== undefined && { idTKU: updateSupplierDto.idTKU }),
        ...(updateSupplierDto.taxTransactionDetail !== undefined && { taxTransactionDetail: updateSupplierDto.taxTransactionDetail }),
        ...(updateSupplierDto.notes !== undefined && { notes: updateSupplierDto.notes }),
        ...(updateSupplierDto.isActive !== undefined && { isActive: updateSupplierDto.isActive }),
      },
    });

    return updated;
  }

  /**
   * Soft delete supplier.
   * Supplier with assigned products or purchase history must not be deleted
   * (soft-delete blocked, not silent) — history stays intact.
   */
  async softDelete(id: string, _userId: string): Promise<void> {
    const supplier = await this.prisma.supplier.findUnique({
      where: { id },
    });

    if (!supplier || supplier.deletedAt) {
      throw new NotFoundException('Supplier not found');
    }

    const [productCount, poCount, prCount] = await Promise.all([
      this.prisma.product.count({ where: { supplierId: id, deletedAt: null } }),
      this.prisma.purchaseOrder.count({ where: { supplierId: id } }).catch(() => 0),
      this.prisma.purchaseReturn.count({ where: { supplierId: id } }).catch(() => 0),
    ]);
    const blocking: string[] = [];
    if (productCount > 0) blocking.push(`${productCount} produk masih menunjuk supplier ini`);
    if (poCount > 0) blocking.push(`${poCount} purchase order terkait`);
    if (prCount > 0) blocking.push(`${prCount} retur pembelian terkait`);
    if (blocking.length > 0) {
      throw new BadRequestException(
        `Supplier tidak bisa dihapus: ${blocking.join('; ')}. Pindahkan relasi dulu.`,
      );
    }

    await this.prisma.supplier.update({
      where: { id },
      data: {
        deletedAt: new Date(),
        isActive: false,
      },
    });
  }
}
