import {
  Injectable,
  NotFoundException,
  ConflictException,
} from "@nestjs/common";
import { PrismaService } from "../../shared/services";
import { CreateCustomerTierDto, UpdateCustomerTierDto } from "./dto";

/**
 * CustomerTiers Service
 * Handles customer tier management operations
 */
@Injectable()
export class CustomerTiersService {
  constructor(private prisma: PrismaService) {}

  /**
   * Find all customer tiers
   * @returns List of customer tiers
   */
  async findAll() {
    // dev2-389: hidden forever — never return soft-deleted tiers.
    return this.prisma.customerTier.findMany({
      where: { deletedAt: null },
      orderBy: { createdAt: "desc" },
      include: {
        _count: {
          select: {
            customers: true,
          },
        },
      },
    });
  }

  /**
   * Find all customer tiers with pagination
   * @param page - Page number (1-based)
   * @param limit - Items per page
   * @param search - Search term for name/code
   * @param isActive - Filter by active status (optional)
   * @returns Paginated list
   */
  async findAllPaginated(
    page: number = 1,
    limit: number = 20,
    search?: string,
    isActive?: boolean,
    status?: string,
  ) {
    const skip = (page - 1) * limit;
    // dev2-389: deletedAt is the source of truth — soft-deleted tiers are
    // hidden from every list view (no restore endpoint). isActive stays as
    // the separate deactivate toggle surfaced via status/inactive filters.
    const where: any = { deletedAt: null };

    // Apply status filter (new style)
    if (status === 'active') {
      where.isActive = true;
    } else if (status === 'inactive') {
      where.isActive = false;
    } else if (status === 'all') {
      // Show all records - no filter
    } else if (isActive !== undefined) {
      // Backward compat: use old isActive boolean param
      where.isActive = isActive;
    } else {
      // Default: active only (backward compatible)
      where.isActive = true;
    }

    if (search && search.trim().length > 0) {
      where.OR = [
        { name: { contains: search.trim(), mode: "insensitive" } },
        { code: { contains: search.trim(), mode: "insensitive" } },
        {
          description: { contains: search.trim(), mode: "insensitive" },
        },
      ];
    }

    const [tiers, total] = await Promise.all([
      this.prisma.customerTier.findMany({
        where,
        orderBy: { createdAt: "desc" },
        skip,
        take: limit,
        include: {
          _count: {
            select: {
              customers: true,
            },
          },
        },
      }),
      this.prisma.customerTier.count({ where }),
    ]);

    return {
      data: tiers,
      meta: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  /**
   * Find customer tier by ID
   * @param id - Customer tier ID
   * @returns Customer tier with customer count
   */
  async findById(id: string) {
    // dev2-389: soft-deleted tiers behave as not found (hidden forever).
    const tier = await this.prisma.customerTier.findFirst({
      where: { id, deletedAt: null },
      include: {
        _count: {
          select: {
            customers: true,
          },
        },
      },
    });

    if (!tier) {
      throw new NotFoundException("Customer tier not found");
    }

    return tier;
  }

  /**
   * Create new customer tier
   * @param createCustomerTierDto - Customer tier creation data
   * @returns Created customer tier
   */
  async create(createCustomerTierDto: CreateCustomerTierDto) {
    const { creditLimit, minPurchaseAmount, ...rest } =
      createCustomerTierDto;

    // Generate code if not provided
    let code = rest.code;
    if (!code) {
      code = await this.generateCode();
    } else {
      // dev2-389: codes are reusable after soft delete (partial unique index
      // WHERE deleted_at IS NULL) — only live tiers block reuse.
      const existing = await this.prisma.customerTier.findFirst({
        where: { code, deletedAt: null },
      });
      if (existing) {
        throw new ConflictException("Customer tier code already exists");
      }
    }

    const tier = await this.prisma.customerTier.create({
      data: {
        ...rest,
        code,
        creditLimit: creditLimit !== undefined ? parseFloat(creditLimit.toString()) : 0,
        minPurchaseAmount: minPurchaseAmount
          ? parseFloat(minPurchaseAmount.toString())
          : null,
      },
      include: {
        _count: {
          select: {
            customers: true,
          },
        },
      },
    });

    return tier;
  }

  /**
   * Update customer tier
   * @param id - Customer tier ID
   * @param updateCustomerTierDto - Customer tier update data
   * @returns Updated customer tier
   */
  async update(id: string, updateCustomerTierDto: UpdateCustomerTierDto) {
    // dev2-389: updating a soft-deleted tier behaves as not found.
    const existing = await this.prisma.customerTier.findFirst({
      where: { id, deletedAt: null },
    });

    if (!existing) {
      throw new NotFoundException("Customer tier not found");
    }

    const { creditLimit, minPurchaseAmount, ...rest } =
      updateCustomerTierDto;

    // Prepare update data
    const updateData: any = { ...rest };

    if (creditLimit !== undefined) {
      updateData.creditLimit = parseFloat(creditLimit.toString());
    }
    if (minPurchaseAmount !== undefined) {
      updateData.minPurchaseAmount =
        minPurchaseAmount !== null
          ? parseFloat(minPurchaseAmount.toString())
          : null;
    }

    // Check code uniqueness if updating
    if (rest.code && rest.code !== existing.code) {
      // dev2-389: only live tiers block code reuse.
      const codeExists = await this.prisma.customerTier.findFirst({
        where: { code: rest.code, deletedAt: null },
      });
      if (codeExists) {
        throw new ConflictException("Customer tier code already exists");
      }
    }

    const updated = await this.prisma.customerTier.update({
      where: { id },
      data: updateData,
      include: {
        _count: {
          select: {
            customers: true,
          },
        },
      },
    });

    // Pivot rework: deactivation drops the tier from template/list/form — prune
    // its price rows in the same flow so no stale keys linger on products.
    if (existing.isActive && updateData.isActive === false) {
      await this.prisma.productTierPrice.deleteMany({ where: { tierId: id } });
    }

    return updated;
  }

  /**
   * Delete customer tier (true soft delete — sets deletedAt + isActive=false;
   * the row is hidden from every read with no restore path).
   * @param id - Customer tier ID
   */
  async delete(id: string): Promise<void> {
    const tier = await this.prisma.customerTier.findFirst({
      where: { id, deletedAt: null },
      include: {
        _count: {
          select: {
            // dev2-389: only live customers block deletion — tiers whose
            // customers are all soft-deleted must stay deletable (no deadlock).
            customers: { where: { deletedAt: null } },
          },
        },
      },
    });

    if (!tier) {
      throw new NotFoundException("Customer tier not found");
    }

    // Check if has customers
    if (tier._count.customers > 0) {
      throw new ConflictException(
        `Cannot delete customer tier with ${tier._count.customers} customer(s). Please remove or reassign customers first.`,
      );
    }

    // True soft delete: timestamp the deletion and deactivate.
    await this.prisma.customerTier.update({
      where: { id },
      data: { isActive: false, deletedAt: new Date() },
    });
    // Pivot rework: prune price rows so no stale tier keys linger on products.
    await this.prisma.productTierPrice.deleteMany({ where: { tierId: id } });
  }

  /**
   * Generate unique customer tier code
   * Format: TIER-{random}
   * @returns Generated code string
   */
  private async generateCode(): Promise<string> {
    const { randomBytes } = await import("crypto");
    let code: string;
    let isUnique = false;
    let attempts = 0;
    const maxAttempts = 10;

    while (!isUnique && attempts < maxAttempts) {
      const random = randomBytes(4).toString("hex").toUpperCase();
      code = `TIER-${random}`;

      // dev2-389: generated codes only need to avoid live tiers.
      const existing = await this.prisma.customerTier.findFirst({
        where: { code, deletedAt: null },
      });

      if (!existing) {
        isUnique = true;
      }

      attempts++;
    }

    if (!isUnique) {
      throw new ConflictException(
        "Failed to generate unique code after multiple attempts",
      );
    }

    return code!;
  }
}
