import {
  Injectable,
  Logger,
  NotFoundException,
  BadRequestException,
  ConflictException,
  ForbiddenException,
} from '@nestjs/common';
import { PrismaService } from '../../shared/services';
import {
  buildPerWordSearch,
  rankByPhrase,
} from '../../shared/services/search.utils';
import {
  CreateCustomerDto,
  UpdateCustomerDto,
  ListCustomersDto,
  BlacklistCustomerDto,
  MergeCustomersDto,
} from './dto';
import { Prisma } from '@prisma/client';
import { randomBytes } from 'crypto';
import {
  buildCustomerImportTemplate as buildCustomerImportTemplateWorkbook,
  parseCustomerImportBuffer,
  normalizeGreeting,
  MASTER_LEVELS,
  RawCustomerImportRow,
} from '../../shared/utils/customer-import-template';
import { ConfirmCustomerImportDto } from './dto/confirm-customer-import.dto';
import { normalizeWilayahPart } from '../../shared/utils/wilayah';
import { findLowestActiveTierId } from '../../shared/utils/tier-pricing';

const CUSTOMER_PHONE_REGEX = /^(\+62|0)[0-9]{9,12}$/;

/** Import defaults when KABUPATEN/KOTA + PROVINSI are blank. */
const IMPORT_DEFAULT_CITY = 'Jember';
const IMPORT_DEFAULT_PROVINCE = 'Jawa Timur';

/** Canonical kecamatan lookup (IGDERP-361): Jember + Jatim nasional + Lain-lain. */
function canonicalKecamatan(raw: string): string | null {
  const { canonicalKecamatanWilayah } = require('../../shared/utils/wilayah');
  return canonicalKecamatanWilayah(raw);
}

/**
 * Resolve districts not present in the bundled Jatim list against the
 * national `districts` master (case-insensitive, canonical DB spelling).
 */
async function resolveNationalDistricts(
  prisma: PrismaService,
  names: string[],
): Promise<Map<string, string>> {
  const map = new Map<string, string>();
  if (!names.length) return map;
  const delegate = (prisma as any).district;
  if (!delegate) return map;
  const rows: Array<{ name: string }> = [];
  if (typeof delegate.findMany === 'function') {
    const found = await delegate.findMany({
      where: {
        OR: names.map((name) => ({
          name: { equals: name, mode: 'insensitive' },
        })),
      },
      select: { name: true },
    });
    if (Array.isArray(found)) rows.push(...found);
  }
  if (rows.length === 0 && typeof delegate.findFirst === 'function') {
    for (const name of names) {
      const row = await delegate.findFirst({
        where: { name: { equals: name, mode: 'insensitive' } },
        select: { name: true },
      });
      if (row?.name) rows.push(row);
    }
  }
  const byLower = new Map<string, string>();
  for (const row of rows) {
    if (row?.name) byLower.set(row.name.toLowerCase(), row.name);
  }
  for (const name of names) {
    const canon = byLower.get(name.toLowerCase());
    if (canon) map.set(name.toLowerCase(), canon);
  }
  return map;
}

/**
 * LEVEL -> tier code. USER is the base rank (level 0); legacy REGULAR spells USER.
 * Returns tier code, null when blank, or undefined when unknown (caller errors).
 */
function resolveImportTierCode(raw: string): string | null | undefined {
  const t = raw.trim().toUpperCase();
  if (!t) return null;
  const hit = MASTER_LEVELS.find((m) => m.level === t);
  return hit ? hit.tier : undefined;
}

/** Normalize identity type: uppercase, PASPOR -> PASSPORT. Free text otherwise. */
function normalizeIdType(raw: string): string {
  const t = raw.trim().toUpperCase();
  if (t === 'PASPOR') return 'PASSPORT';
  return t;
}

/** Strict plain-digits plafon. Returns number, null when blank, undefined when invalid. */
function parseImportPlafon(raw: string): number | null | undefined {
  const t = raw.trim();
  if (!t) return null;
  if (!/^\d+$/.test(t)) return undefined;
  const n = parseInt(t, 10);
  return Number.isSafeInteger(n) ? n : undefined;
}

/**
 * Strict dd/mm/yyyy -> ISO yyyy-mm-dd. Returns null when invalid
 * (wrong format or impossible calendar date).
 */
function parseCustomerDateOfBirth(raw: string): string | null {
  const m = raw.trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (!m) return null;
  const day = parseInt(m[1], 10);
  const month = parseInt(m[2], 10);
  const year = parseInt(m[3], 10);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const d = new Date(year, month - 1, day);
  if (d.getFullYear() !== year || d.getMonth() !== month - 1 || d.getDate() !== day) {
    return null;
  }
  const dd = String(day).padStart(2, '0');
  const mm = String(month).padStart(2, '0');
  return `${year}-${mm}-${dd}`;
}

export interface CustomerImportPreviewRow {
  rowNumber: number;
  rowNumbers: number[];
  customerCode?: string;
  greeting?: string;
  name?: string;
  phone?: string;
  address?: string;
  kelurahan?: string;
  subdistrict?: string;
  city?: string;
  province?: string;
  occupation?: string;
  religion?: string;
  tierCode?: string;
  level?: string;
  idType?: string;
  idNumber?: string;
  idName?: string;
  taxId?: string;
  taxName?: string;
  dateOfBirth?: string;
  gender?: string;
  creditLimit?: number;
  notes?: string;
  isUpdate: boolean;
  errors: string[];
}

/**
 * Customer Statistics Interface
 */
export interface CustomerStatistics {
  totalPurchases: number;
  totalOrders: number;
  averageOrderValue: number;
  lastPurchaseDate: Date | null;
  firstPurchaseDate: Date | null;
  lifetimeValue: number;
}

/**
 * Customers Service
 * Handles customer management operations
 */
@Injectable()
export class CustomersService {
  private readonly logger = new Logger(CustomersService.name);

  constructor(private prisma: PrismaService) {}

  /**
   * Generate unique customer code
   * Format: CUST-{random}
   * @returns Generated code string
   */
  async generateCustomerCode(): Promise<string> {
    let code: string;
    let isUnique = false;
    let attempts = 0;
    const maxAttempts = 10;

    while (!isUnique && attempts < maxAttempts) {
      const random = randomBytes(4).toString('hex').toUpperCase();
      code = `CUST-${random}`;

      const existing = await this.prisma.customer.findFirst({
        where: { customerCode: code, deletedAt: null },
      });

      if (!existing) {
        isUnique = true;
      }

      attempts++;
    }

    if (!isUnique) {
      throw new BadRequestException('Failed to generate unique customer code after multiple attempts');
    }

    return code!;
  }

  /**
   * Get all active customer tiers
   * @returns List of active tiers
   */
  async getActiveTiers() {
    // dev2-389: hidden forever — exclude soft-deleted tiers.
    return this.prisma.customerTier.findMany({
      where: { isActive: true, deletedAt: null },
      select: {
        id: true,
        code: true,
        name: true,
        description: true,
        minPurchaseAmount: true,
      },
      orderBy: { name: 'asc' },
    });
  }

  /**
   * Check and upgrade customer tier based on total purchases
   * @param customerId - Customer ID
   */
  async checkAndUpgradeTier(customerId: string): Promise<void> {
    const customer = await this.prisma.customer.findUnique({
      where: { id: customerId },
      include: { tier: true },
    });

    if (!customer || customer.deletedAt) {
      return;
    }

    // dev2-389: hidden forever — exclude soft-deleted tiers.
    const tiers = await this.prisma.customerTier.findMany({
      where: { isActive: true, deletedAt: null },
    });

    const stats = await this.getStatistics(customerId);

    const qualifying = tiers
      .filter(
        (tier) =>
          tier.minPurchaseAmount != null &&
          Number(tier.minPurchaseAmount) > 0 &&
          stats.totalPurchases >= Number(tier.minPurchaseAmount),
      )
      .sort(
        (a, b) =>
          b.level - a.level ||
          Number(b.minPurchaseAmount) - Number(a.minPurchaseAmount),
      );

    const bestTier = qualifying[0] ?? null;

    // Upgrade-only guard: never downgrade, never fall back to USER.
    const currentLevel = customer.tier?.level ?? -1;
    if (!bestTier || bestTier.level <= currentLevel) {
      return;
    }

    const updated = await this.prisma.customer.updateMany({
      where: {
        id: customerId,
        deletedAt: null,
        OR: [
          { tierId: null },
          { tier: { level: { lt: bestTier.level } } },
        ],
      },
      data: { tierId: bestTier.id },
    });

    if (updated.count > 0) {
      this.logger.log(
        `Customer ${customer.customerCode} upgraded to tier ${bestTier.code} (level ${bestTier.level})`,
      );
    }
  }

  /**
   * IGDERP-381: customer ids that were migrated to the suppliers table.
   * These rows anchor sell-side history but are invisible via /customers —
   * the supplier row is the live record.
   */
  private async migratedCustomerIds(): Promise<string[]> {
    const mapped = await this.prisma.supplier.findMany({
      where: { legacyCustomerId: { not: null } },
      select: { legacyCustomerId: true },
    });
    return mapped.map((m) => m.legacyCustomerId as string);
  }

  /**
   * Find all customers with pagination and filters
   * @param query - Query parameters
   * @returns Paginated list of customers
   */
  async findAll(query: ListCustomersDto) {
    const {
      page = 1,
      limit = 20,
      search,
      'filter[tier]': filterTier,
      'filter[branch]': filterBranch,
      'filter[status]': filterStatus = 'active',
      'filter[blacklisted]': filterBlacklisted,
      'filter[isActive]': filterIsActive,
      sort = 'createdAt',
    } = query;

    // Ensure page and limit are numbers (fallback if transform didn't work)
    const pageNum = typeof page === 'string' ? parseInt(page, 10) : page || 1;
    const limitNum = typeof limit === 'string' ? parseInt(limit, 10) : limit || 20;

    const skip = (pageNum - 1) * limitNum;

    // IGDERP-381: legacy supplier rows (migrated to suppliers) are invisible here.
    const migratedIds = await this.migratedCustomerIds();

    const where: Prisma.CustomerWhereInput = {
      deletedAt: null,
      ...(migratedIds.length > 0 ? { id: { notIn: migratedIds } } : {}),
    };

    // Status filter: soft-deleted rows are always excluded.
    if (filterStatus === 'active') {
      where.isActive = true;
    } else if (filterStatus === 'inactive') {
      where.isActive = false;
    } else if (filterStatus === 'all') {
      // Show all live records - no isActive filter
    }

    // isActive filter - only apply if explicitly provided
    if (filterIsActive !== undefined) {
      where.isActive = filterIsActive;
    }

    // Search filter - per-word AND search across fields
    if (search) {
      where.AND = buildPerWordSearch(search, [
        'name',
        'customerCode',
        'email',
        'phone',
        'subdistrict',
      ]);
    }

    // Tier filter - support both tier IDs and tier codes
    if (filterTier && filterTier.length > 0) {
      // Check if filterTier contains tier codes (USER, GOLD, etc) or IDs.
      // Legacy REGULAR spells USER.
      const normCode = (t: string) => {
        const c = t.toUpperCase();
        return c === 'REGULAR' ? 'USER' : c;
      };
      const tierCodes = filterTier.filter((t) => ['USER', 'REGULAR', 'SILVER', 'GOLD', 'PLATINUM'].includes(t.toUpperCase()));
      const tierIds = filterTier.filter((t) => !['USER', 'REGULAR', 'SILVER', 'GOLD', 'PLATINUM'].includes(t.toUpperCase()));

      if (tierCodes.length > 0) {
        // Find tier IDs by codes
        // dev2-389: filter never matches soft-deleted tiers.
        const tiers = await this.prisma.customerTier.findMany({
          where: {
            code: { in: tierCodes.map((c) => normCode(c)) },
            deletedAt: null,
          },
          select: { id: true },
        });
        const foundTierIds = tiers.map((t) => t.id);
        const allTierIds = [...tierIds, ...foundTierIds];
        
        if (allTierIds.length > 0) {
          where.tierId = { in: allTierIds };
        }
      } else if (tierIds.length > 0) {
        where.tierId = { in: tierIds };
      }
    }

    // Branch filter
    if (filterBranch) {
      where.preferredBranchId = filterBranch;
    }

    // Blacklist filter
    if (filterBlacklisted !== undefined) {
      where.isBlacklisted = filterBlacklisted;
    }

    // Determine sort field and order - only 'name' or 'createdAt' allowed (validated in DTO)
    const order = query.order || 'desc';
    let orderBy: Prisma.CustomerOrderByWithRelationInput;
    if (sort === 'name') {
      orderBy = { name: order };
    } else {
      // Default: createdAt
      orderBy = { createdAt: order };
    }

    let customers, total;
    try {
      [customers, total] = await Promise.all([
        this.prisma.customer.findMany({
          where,
          skip,
          take: limitNum,
          orderBy,
          include: {
            tier: true,
            preferredBranch: {
              select: {
                id: true,
                name: true,
                code: true,
              },
            },
            linkedBranch: {
              select: {
                id: true,
                code: true,
                name: true,
              },
            },
          },
        }),
        this.prisma.customer.count({ where }),
      ]);
    } catch (error) {
      console.error('Database error in customers.findAll:', error);
      throw error;
    }

    // IGDERP-392: exact-phrase hits float to the top of the fetched page.
    const rankedCustomers = rankByPhrase(customers, search, (c: any) => [
      c.name,
      c.customerCode,
      c.email,
      c.phone,
      c.subdistrict,
    ]);

    return {
      data: rankedCustomers.map((customer) => {
        try {
          return {
            id: customer.id,
            customerCode: customer.customerCode,
            name: customer.name,
            email: customer.email,
            phone: customer.phone,
            address: customer.address,
            city: customer.city,
            province: customer.province,
            tier: customer.tier
              ? {
                  id: customer.tier.id,
                  code: customer.tier.code,
                  name: customer.tier.name,
                }
              : null,
            creditLimit: customer.creditLimit ? customer.creditLimit.toNumber() : 0,
            creditUsed: customer.creditUsed ? customer.creditUsed.toNumber() : 0,
            creditAvailable: customer.creditLimit && customer.creditUsed
              ? customer.creditLimit.toNumber() - customer.creditUsed.toNumber()
              : 0,
            isBlacklisted: customer.isBlacklisted,
            isActive: customer.isActive,
            preferredBranch: customer.preferredBranch,
            linkedBranchId: customer.linkedBranchId ?? null,
            linkedBranch: customer.linkedBranch ?? null,
            linkedBranchName: customer.linkedBranch?.name ?? null,
            createdAt: customer.createdAt,
            updatedAt: customer.updatedAt,
          };
        } catch (error) {
          console.error('Error mapping customer:', customer.id, error);
          // Return safe fallback
          return {
            id: customer.id,
            customerCode: customer.customerCode || '',
            name: customer.name || '',
            email: customer.email || null,
            phone: customer.phone || '',
            tier: null,
            creditLimit: 0,
            creditUsed: 0,
            creditAvailable: 0,
            isBlacklisted: customer.isBlacklisted || false,
            isActive: customer.isActive || false,
            preferredBranch: customer.preferredBranch || null,
            createdAt: customer.createdAt,
            updatedAt: customer.updatedAt,
          };
        }
      }),
        meta: {
          total,
          page: pageNum,
          limit: limitNum,
          totalPages: Math.ceil(total / limitNum),
        },
    };
  }

  /**
   * Find customer by ID with statistics
   * @param id - Customer ID
   * @returns Customer detail
   */
  async findById(id: string) {
    const customer = await this.prisma.customer.findFirst({
      where: { id, deletedAt: null },
      include: {
        tier: true,
        paymentTerm: {
          select: { id: true, name: true, days: true },
        },
        preferredBranch: {
          select: {
            id: true,
            name: true,
            code: true,
          },
        },
        linkedBranch: {
          select: {
            id: true,
            code: true,
            name: true,
          },
        },
      },
    });

    if (!customer) {
      throw new NotFoundException('Customer not found');
    }

    // IGDERP-381: migrated supplier rows are invisible via /customers/:id
    const migrated = await this.prisma.supplier.findFirst({
      where: { legacyCustomerId: id },
      select: { id: true },
    });
    if (migrated) {
      throw new NotFoundException('Customer not found');
    }

    // Get statistics
    const stats = await this.getStatistics(id);

    const activeTiers = await this.prisma.customerTier.findMany({
      where: { isActive: true, deletedAt: null },
    });
    const hasThresholds = activeTiers.some(
      (t) => t.minPurchaseAmount != null && Number(t.minPurchaseAmount) > 0,
    );
    const currentLevel = customer.tier?.level ?? -1;
    const nextTier =
      activeTiers
        .filter(
          (t) =>
            t.minPurchaseAmount != null &&
            Number(t.minPurchaseAmount) > 0 &&
            t.level > currentLevel,
        )
        .sort(
          (a, b) =>
            a.level - b.level ||
            Number(a.minPurchaseAmount) - Number(b.minPurchaseAmount),
        )[0] ?? null;
    const nextTierMin = nextTier ? Number(nextTier.minPurchaseAmount) : 0;
    const tierProgress = {
      currentSpend: stats.totalPurchases,
      currentTier: customer.tier
        ? {
            id: customer.tier.id,
            code: customer.tier.code,
            name: customer.tier.name,
            level: customer.tier.level,
            minPurchaseAmount:
              customer.tier.minPurchaseAmount != null
                ? Number(customer.tier.minPurchaseAmount)
                : null,
          }
        : null,
      nextTier: nextTier
        ? {
            id: nextTier.id,
            code: nextTier.code,
            name: nextTier.name,
            level: nextTier.level,
            minPurchaseAmount: nextTierMin,
          }
        : null,
      remainingAmount: nextTier
        ? Math.max(0, nextTierMin - stats.totalPurchases)
        : 0,
      progressPercent: nextTier
        ? Math.min(
            100,
            Math.max(
              0,
              Math.round((stats.totalPurchases / nextTierMin) * 100),
            ),
          )
        : 100,
      isMaxTier: hasThresholds && !nextTier,
      hasThresholds,
    };

    return {
      id: customer.id,
      customerCode: customer.customerCode,
      tier: customer.tier
        ? {
            id: customer.tier.id,
            code: customer.tier.code,
            name: customer.tier.name,
            level: customer.tier.level,
            minPurchaseAmount: customer.tier.minPurchaseAmount != null
              ? Number(customer.tier.minPurchaseAmount)
              : null,
            creditLimit: customer.tier.creditLimit
              ? customer.tier.creditLimit.toNumber()
              : 0,
          }
        : null,
      name: customer.name,
      email: customer.email,
      phone: customer.phone,
      alternatePhone: customer.alternatePhone,
      subdistrict: customer.subdistrict,
      dateOfBirth: customer.dateOfBirth,
      gender: customer.gender,
      address: customer.address,
      city: customer.city,
      province: customer.province,
      postalCode: customer.postalCode,
      country: customer.country,
      taxId: customer.taxId,
      taxName: customer.taxName,
      taxAddress: customer.taxAddress,
      creditLimit: customer.creditLimit ? customer.creditLimit.toNumber() : 0,
      creditUsed: customer.creditUsed ? customer.creditUsed.toNumber() : 0,
      creditAvailable: customer.creditLimit && customer.creditUsed
        ? customer.creditLimit.toNumber() - customer.creditUsed.toNumber()
        : 0,
      paymentTermDays: customer.paymentTermDays,
      preferredBranch: customer.preferredBranch,
      linkedBranchId: customer.linkedBranchId ?? null,
      linkedBranch: customer.linkedBranch ?? null,
      linkedBranchName: customer.linkedBranch?.name ?? null,
      isBlacklisted: customer.isBlacklisted,
      blacklistReason: customer.blacklistReason,
      blacklistUntil: customer.blacklistUntil,
      isActive: customer.isActive,
      notes: customer.notes,
      nickname: (customer as any).nickname ?? null,
      religion: (customer as any).religion ?? null,
      occupation: (customer as any).occupation ?? null,
      infoSource: (customer as any).infoSource ?? null,
      instagram: (customer as any).instagram ?? null,
      tiktok: (customer as any).tiktok ?? null,
      facebook: (customer as any).facebook ?? null,
      youtube: (customer as any).youtube ?? null,
      threads: (customer as any).threads ?? null,
      statistics: stats,
      tierProgress,
      createdAt: customer.createdAt,
      updatedAt: customer.updatedAt,
    };
  }

  /**
   * Create new customer
   * @param createCustomerDto - Customer creation data
   * @param _userId - User ID who created this customer
   * @returns Created customer
   */
  async create(createCustomerDto: CreateCustomerDto, _userId: string) {
    // Generate customer code if not provided
    let customerCode = createCustomerDto.customerCode;
    if (!customerCode) {
      customerCode = await this.generateCustomerCode();
    } else {
      // Check code uniqueness
      const existing = await this.prisma.customer.findFirst({
        where: { customerCode, deletedAt: null },
      });
      if (existing) {
        throw new ConflictException('Customer code already exists');
      }
    }

    // Validate email uniqueness if provided
    if (createCustomerDto.email) {
      const existingEmail = await this.prisma.customer.findFirst({
        where: {
          email: createCustomerDto.email,
          deletedAt: null,
        },
      });
      if (existingEmail) {
        throw new ConflictException('Email already exists');
      }
    }

    // Validate phone uniqueness
    const existingPhone = await this.prisma.customer.findFirst({
      where: {
        phone: createCustomerDto.phone,
        deletedAt: null,
      },
    });
    if (existingPhone) {
      throw new ConflictException('Phone number already exists');
    }

    // Validate tier if provided - support both tierId and tierCode
    let tierId: string | null = null;
    if (createCustomerDto.tierId) {
      // dev2-389: cannot attach a soft-deleted tier.
      const tier = await this.prisma.customerTier.findFirst({
        where: { id: createCustomerDto.tierId, deletedAt: null },
      });
      if (!tier) {
        throw new NotFoundException('Customer tier not found');
      }
      tierId = createCustomerDto.tierId;
    } else if (createCustomerDto.tierCode) {
      // Support tier code lookup
      // dev2-389: only live tiers are assignable.
      const tier = await this.prisma.customerTier.findFirst({
        where: { code: createCustomerDto.tierCode.toUpperCase(), deletedAt: null },
      });
      if (tier) {
        tierId = tier.id;
      }
    } else {
      tierId = await findLowestActiveTierId(this.prisma);
    }

    // Validate preferred branch if provided
    if (createCustomerDto.preferredBranchId) {
      const branch = await this.prisma.branch.findUnique({
        where: { id: createCustomerDto.preferredBranchId },
      });
      if (!branch) {
        throw new NotFoundException('Preferred branch not found');
      }
      if (branch.isActive === false || (branch as any).type === 'NON_SALES') {
        throw new BadRequestException(
          'Cabang pilihan harus berupa cabang penjualan (sales) yang aktif',
        );
      }
    }

    // Validate greeting (sapaan IGDERP-360): normalize variants, reject unknown.
    let greeting: string | undefined;
    if (createCustomerDto.greeting !== undefined && createCustomerDto.greeting !== '') {
      const normed = normalizeGreeting(createCustomerDto.greeting);
      if (normed === null) {
        throw new BadRequestException(
          'Sapaan harus salah satu: mas, mbak, bapak, ibu, toko',
        );
      }
      greeting = normed || undefined;
    }

    // Prepare customer data
    const customerData: any = {
      customerCode,
      name: createCustomerDto.name,
      phone: createCustomerDto.phone,
      creditLimit: createCustomerDto.creditLimit || 0,
      creditUsed: 0,
      isActive: true,
    };

    if (greeting) {
      customerData.greeting = greeting;
    }

    if (tierId) {
      customerData.tierId = tierId;
    }
    if (createCustomerDto.email) {
      customerData.email = createCustomerDto.email;
    }
    if (createCustomerDto.alternatePhone) {
      customerData.alternatePhone = createCustomerDto.alternatePhone;
    }
    if (createCustomerDto.dateOfBirth) {
      customerData.dateOfBirth = new Date(createCustomerDto.dateOfBirth);
    }
    if (createCustomerDto.gender) {
      customerData.gender = createCustomerDto.gender;
    }
    if (createCustomerDto.address) {
      customerData.address = createCustomerDto.address;
    }
    if (createCustomerDto.subdistrict) {
      customerData.subdistrict = normalizeWilayahPart(
        createCustomerDto.subdistrict,
        'district',
      );
    }
    if (createCustomerDto.kelurahan) {
      customerData.kelurahan = createCustomerDto.kelurahan;
    }
    if (createCustomerDto.city) {
      customerData.city = normalizeWilayahPart(createCustomerDto.city, 'city');
    }
    if (createCustomerDto.province) {
      customerData.province = normalizeWilayahPart(
        createCustomerDto.province,
        'province',
      );
    }
    if (createCustomerDto.postalCode) {
      customerData.postalCode = createCustomerDto.postalCode;
    }
    if (createCustomerDto.country) {
      customerData.country = createCustomerDto.country;
    }
    if (createCustomerDto.religion) {
      customerData.religion = createCustomerDto.religion;
    }
    if (createCustomerDto.occupation) {
      customerData.occupation = createCustomerDto.occupation;
    }
    if (createCustomerDto.idType) {
      customerData.idType = createCustomerDto.idType;
    }
    if (createCustomerDto.idNumber) {
      customerData.idNumber = createCustomerDto.idNumber;
    }
    if (createCustomerDto.idName) {
      customerData.idName = createCustomerDto.idName;
    }
    if (createCustomerDto.taxId) {
      customerData.taxId = createCustomerDto.taxId;
    }
    if (createCustomerDto.taxName) {
      customerData.taxName = createCustomerDto.taxName;
    }
    if (createCustomerDto.taxIdType) {
      customerData.taxIdType = createCustomerDto.taxIdType;
    }
    if (createCustomerDto.taxAddress) {
      customerData.taxAddress = createCustomerDto.taxAddress;
    }
    if (createCustomerDto.idTKU) {
      customerData.idTKU = createCustomerDto.idTKU;
    }
    if (createCustomerDto.taxTransactionDetail) {
      customerData.taxTransactionDetail = createCustomerDto.taxTransactionDetail;
    }
    if (createCustomerDto.creditLimitNoteCount !== undefined) {
      customerData.creditLimitNoteCount = createCustomerDto.creditLimitNoteCount;
    }
    if (createCustomerDto.paymentTermDays) {
      customerData.paymentTermDays = createCustomerDto.paymentTermDays;
    }
    // IGDERP-387: term selection wins and keeps the days snapshot in sync.
    if (createCustomerDto.paymentTermId) {
      const term = await this.prisma.paymentTerm.findFirst({
        where: { id: createCustomerDto.paymentTermId, deletedAt: null },
        select: { id: true, days: true },
      });
      if (!term) {
        throw new BadRequestException('Termin tidak ditemukan');
      }
      customerData.paymentTermId = term.id;
      customerData.paymentTermDays = term.days;
    }
    if (createCustomerDto.preferredBranchId) {
      customerData.preferredBranchId = createCustomerDto.preferredBranchId;
    }
    if (createCustomerDto.notes) {
      customerData.notes = createCustomerDto.notes;
    }

    // Create customer
    const customer = await this.prisma.customer.create({
      data: customerData,
      include: {
        tier: true,
        preferredBranch: true,
      },
    });

    return {
      id: customer.id,
      customerCode: customer.customerCode,
      name: customer.name,
      email: customer.email,
      phone: customer.phone,
      tier: customer.tier
        ? {
            id: customer.tier.id,
            code: customer.tier.code,
            name: customer.tier.name,
          }
        : null,
      creditLimit: customer.creditLimit ? customer.creditLimit.toNumber() : 0,
      creditUsed: customer.creditUsed ? customer.creditUsed.toNumber() : 0,
      createdAt: customer.createdAt,
      greeting: customer.greeting ?? null,
      subdistrict: customer.subdistrict ?? null,
      city: customer.city ?? null,
      province: customer.province ?? null,
      address: customer.address ?? null,
      tierId: customer.tierId ?? null,
      tierName: customer.tier?.name ?? null,
      kontak: customer.phone ?? null,
      depositBalance: customer.depositBalance ? Number(customer.depositBalance) : 0,
      linkedBranchId: customer.linkedBranchId ?? null,
    };
  }

  /**
   * Update customer
   * @param id - Customer ID
   * @param updateCustomerDto - Customer update data
   * @param _userId - User ID who updated this customer
   * @returns Updated customer
   */
  async update(id: string, updateCustomerDto: UpdateCustomerDto, _userId: string) {
    const customer = await this.prisma.customer.findFirst({
      where: { id, deletedAt: null },
    });

    if (!customer) {
      throw new NotFoundException('Customer not found');
    }

    // Validate email uniqueness if updating
    if (updateCustomerDto.email && updateCustomerDto.email !== customer.email) {
      const existingEmail = await this.prisma.customer.findFirst({
        where: {
          email: updateCustomerDto.email,
          deletedAt: null,
          id: { not: id },
        },
      });
      if (existingEmail) {
        throw new ConflictException('Email already exists');
      }
    }

    // Validate phone uniqueness if updating
    if (updateCustomerDto.phone && updateCustomerDto.phone !== customer.phone) {
      const existingPhone = await this.prisma.customer.findFirst({
        where: {
          phone: updateCustomerDto.phone,
          deletedAt: null,
          id: { not: id },
        },
      });
      if (existingPhone) {
        throw new ConflictException('Phone number already exists');
      }
    }

    // Validate tier if updating - support both tierId and tierCode
    let tierId: string | null | undefined = undefined;
    if (updateCustomerDto.tierId !== undefined) {
      if (updateCustomerDto.tierId) {
        // dev2-389: cannot attach a soft-deleted tier.
        const tier = await this.prisma.customerTier.findFirst({
          where: { id: updateCustomerDto.tierId, deletedAt: null },
        });
        if (!tier) {
          throw new NotFoundException('Customer tier not found');
        }
        tierId = updateCustomerDto.tierId;
      } else {
        tierId = null;
      }
    } else if (updateCustomerDto.tierCode !== undefined) {
      // Support tier code lookup
      const tierCode = updateCustomerDto.tierCode;
      if (tierCode) {
        // dev2-389: only live tiers are assignable.
        const tier = await this.prisma.customerTier.findFirst({
          where: { code: tierCode.toUpperCase(), deletedAt: null },
        });
        if (tier) {
          tierId = tier.id;
        } else {
          tierId = null;
        }
      } else {
        tierId = null;
      }
    }

    // Validate preferred branch if updating
    if (updateCustomerDto.preferredBranchId) {
      const branch = await this.prisma.branch.findUnique({
        where: { id: updateCustomerDto.preferredBranchId },
      });
      if (!branch) {
        throw new NotFoundException('Preferred branch not found');
      }
      if (branch.isActive === false || (branch as any).type === 'NON_SALES') {
        throw new BadRequestException(
          'Cabang pilihan harus berupa cabang penjualan (sales) yang aktif',
        );
      }
    }

    // Prepare update data
    const updateData: any = {};

    if (updateCustomerDto.isActive !== undefined) {
      updateData.isActive = updateCustomerDto.isActive;
    }
    if (tierId !== undefined) {
      updateData.tierId = tierId;
    }
    if (updateCustomerDto.name !== undefined) {
      updateData.name = updateCustomerDto.name;
    }
    if (updateCustomerDto.greeting !== undefined) {
      const rawG = (updateCustomerDto.greeting ?? '').trim();
      if (!rawG) {
        updateData.greeting = null;
      } else {
        const normed = normalizeGreeting(rawG);
        if (normed === null) {
          throw new BadRequestException(
            'Sapaan harus salah satu: mas, mbak, bapak, ibu, toko',
          );
        }
        updateData.greeting = normed || null;
      }
    }
    if (updateCustomerDto.email !== undefined) {
      updateData.email = updateCustomerDto.email || null;
    }
    if (updateCustomerDto.phone !== undefined) {
      updateData.phone = updateCustomerDto.phone;
    }
    if (updateCustomerDto.alternatePhone !== undefined) {
      updateData.alternatePhone = updateCustomerDto.alternatePhone || null;
    }
    if (updateCustomerDto.dateOfBirth !== undefined) {
      updateData.dateOfBirth = updateCustomerDto.dateOfBirth
        ? new Date(updateCustomerDto.dateOfBirth)
        : null;
    }
    if (updateCustomerDto.gender !== undefined) {
      updateData.gender = updateCustomerDto.gender || null;
    }
    if (updateCustomerDto.address !== undefined) {
      updateData.address = updateCustomerDto.address || null;
    }
    if (updateCustomerDto.subdistrict !== undefined) {
      updateData.subdistrict = updateCustomerDto.subdistrict
        ? normalizeWilayahPart(updateCustomerDto.subdistrict, 'district') || null
        : null;
    }
    if (updateCustomerDto.kelurahan !== undefined) {
      updateData.kelurahan = updateCustomerDto.kelurahan || null;
    }
    if (updateCustomerDto.city !== undefined) {
      updateData.city = updateCustomerDto.city
        ? normalizeWilayahPart(updateCustomerDto.city, 'city') || null
        : null;
    }
    if (updateCustomerDto.province !== undefined) {
      updateData.province = updateCustomerDto.province
        ? normalizeWilayahPart(updateCustomerDto.province, 'province') || null
        : null;
    }
    if (updateCustomerDto.postalCode !== undefined) {
      updateData.postalCode = updateCustomerDto.postalCode || null;
    }
    if (updateCustomerDto.country !== undefined) {
      updateData.country = updateCustomerDto.country || null;
    }
    if (updateCustomerDto.religion !== undefined) {
      updateData.religion = updateCustomerDto.religion || null;
    }
    if (updateCustomerDto.occupation !== undefined) {
      updateData.occupation = updateCustomerDto.occupation || null;
    }
    if (updateCustomerDto.idType !== undefined) {
      updateData.idType = updateCustomerDto.idType || null;
    }
    if (updateCustomerDto.idNumber !== undefined) {
      updateData.idNumber = updateCustomerDto.idNumber || null;
    }
    if (updateCustomerDto.idName !== undefined) {
      updateData.idName = updateCustomerDto.idName || null;
    }
    if (updateCustomerDto.taxId !== undefined) {
      updateData.taxId = updateCustomerDto.taxId || null;
    }
    if (updateCustomerDto.taxName !== undefined) {
      updateData.taxName = updateCustomerDto.taxName || null;
    }
    if (updateCustomerDto.taxIdType !== undefined) {
      updateData.taxIdType = updateCustomerDto.taxIdType || null;
    }
    if (updateCustomerDto.taxAddress !== undefined) {
      updateData.taxAddress = updateCustomerDto.taxAddress || null;
    }
    if (updateCustomerDto.idTKU !== undefined) {
      updateData.idTKU = updateCustomerDto.idTKU || null;
    }
    if (updateCustomerDto.taxTransactionDetail !== undefined) {
      updateData.taxTransactionDetail = updateCustomerDto.taxTransactionDetail || null;
    }
    if (updateCustomerDto.creditLimitNoteCount !== undefined) {
      updateData.creditLimitNoteCount = updateCustomerDto.creditLimitNoteCount || null;
    }
    if (updateCustomerDto.creditLimit !== undefined) {
      if (updateCustomerDto.creditLimit < 0) {
        throw new BadRequestException('Credit limit cannot be negative');
      }
      updateData.creditLimit = updateCustomerDto.creditLimit;
    }
    if (updateCustomerDto.paymentTermDays !== undefined) {
      updateData.paymentTermDays = updateCustomerDto.paymentTermDays || null;
    }
    // IGDERP-387: term selection wins and keeps the days snapshot in sync.
    if (updateCustomerDto.paymentTermId !== undefined) {
      if (!updateCustomerDto.paymentTermId) {
        updateData.paymentTermId = null;
      } else {
        const term = await this.prisma.paymentTerm.findFirst({
          where: { id: updateCustomerDto.paymentTermId, deletedAt: null },
          select: { id: true, days: true },
        });
        if (!term) {
          throw new BadRequestException('Termin tidak ditemukan');
        }
        updateData.paymentTermId = term.id;
        updateData.paymentTermDays = term.days;
      }
    }
    if (updateCustomerDto.preferredBranchId !== undefined) {
      updateData.preferredBranchId = updateCustomerDto.preferredBranchId || null;
    }
    if (updateCustomerDto.notes !== undefined) {
      updateData.notes = updateCustomerDto.notes || null;
    }

    // Update customer
    const updatedCustomer = await this.prisma.customer.update({
      where: { id },
      data: updateData,
      include: {
        tier: true,
        preferredBranch: true,
      },
    });

    return {
      id: updatedCustomer.id,
      customerCode: updatedCustomer.customerCode,
      name: updatedCustomer.name,
      email: updatedCustomer.email,
      phone: updatedCustomer.phone,
      subdistrict: updatedCustomer.subdistrict,
      tier: updatedCustomer.tier
        ? {
            id: updatedCustomer.tier.id,
            code: updatedCustomer.tier.code,
            name: updatedCustomer.tier.name,
          }
        : null,
      creditLimit: updatedCustomer.creditLimit ? updatedCustomer.creditLimit.toNumber() : 0,
      creditUsed: updatedCustomer.creditUsed ? updatedCustomer.creditUsed.toNumber() : 0,
      creditAvailable:
        (updatedCustomer.creditLimit ? updatedCustomer.creditLimit.toNumber() : 0) - (updatedCustomer.creditUsed ? updatedCustomer.creditUsed.toNumber() : 0),
      isBlacklisted: updatedCustomer.isBlacklisted,
      isActive: updatedCustomer.isActive,
      updatedAt: updatedCustomer.updatedAt,
    };
  }

  /**
   * Soft delete customer
   * @param id - Customer ID
   * @param _userId - User ID who deleted this customer
   */
  async softDelete(id: string, _userId: string): Promise<void> {
    const customer = await this.prisma.customer.findFirst({
      where: { id, deletedAt: null },
    });

    if (!customer) {
      throw new NotFoundException('Customer not found');
    }

    // Check outstanding balance
    if (customer.creditUsed && customer.creditUsed.toNumber() > 0) {
      throw new BadRequestException(
        `Cannot delete customer with outstanding balance (Rp ${customer.creditUsed.toNumber()}). Please clear balance first.`,
      );
    }

    // IGDERP-381: buy-side delete guards moved to SuppliersService — product,
    // purchase-order and purchase-return rows point at suppliers, never here.

    // Any customer with sales/service history keeps history safe: block.
    const [txCount, soCount] = await Promise.all([
      this.prisma.salesTransaction.count({ where: { customerId: id } }).catch(() => 0),
      this.prisma.serviceOrder.count({ where: { customerId: id } }).catch(() => 0),
    ]);
    if (txCount + soCount > 0) {
      throw new BadRequestException(
        `Pelanggan tidak bisa dihapus: memiliki ${txCount} transaksi penjualan dan ${soCount} service order. Nonaktifkan saja bila perlu.`,
      );
    }

    // Soft delete
    await this.prisma.customer.update({
      where: { id },
      data: {
        deletedAt: new Date(),
        isActive: false,
      },
    });
  }

  /**
   * Get overall customer statistics (for dashboard cards)
   * @returns Overall customer statistics
   */
  async getOverallStatistics() {
    const migratedIds = await this.migratedCustomerIds();
    const migratedExclusion =
      migratedIds.length > 0 ? { id: { notIn: migratedIds } } : {};
    const totalCustomers = await this.prisma.customer.count({
      where: {
        deletedAt: null,
        isActive: true,
        ...migratedExclusion,
      },
    });

    // Get tier counts
    const customersWithTiers = await this.prisma.customer.findMany({
      where: {
        deletedAt: null,
        isActive: true,
        ...migratedExclusion,
      },
      include: {
        tier: true,
      },
    });

    const goldPlatinumCount = customersWithTiers.filter(
      (c) => c.tier && (c.tier.code === 'GOLD' || c.tier.code === 'PLATINUM'),
    ).length;

    const regularSilverCount = customersWithTiers.filter(
      (c) => c.tier && (c.tier.code === 'USER' || c.tier.code === 'SILVER'),
    ).length;

    return {
      total: totalCustomers,
      goldPlatinum: goldPlatinumCount,
      regularSilver: regularSilverCount,
    };
  }

  /**
   * Get customer statistics
   * @param customerId - Customer ID
   * @returns Customer statistics
   */
  async getStatistics(customerId: string): Promise<CustomerStatistics> {
    const salesAgg = await this.prisma.salesTransaction.aggregate({
      where: {
        customerId,
        transactionType: { not: 'service' },
        isTransferOutlet: false,
        status: { notIn: ['draft', 'cancelled', 'void', 'held', 'retur', 'written_off'] },
        paymentStatus: 'paid',
      },
      _sum: { total: true },
      _count: { _all: true },
      _min: { createdAt: true },
      _max: { createdAt: true },
    });

    const returnsAgg = await this.prisma.salesReturn.aggregate({
      where: {
        customerId,
        transaction: {
          transactionType: { not: 'service' },
          isTransferOutlet: false,
          status: { notIn: ['draft', 'cancelled', 'void', 'held', 'retur', 'written_off'] },
          paymentStatus: 'paid',
        },
      },
      _sum: { refundAmount: true },
    });

    const grossPurchases = Number(salesAgg._sum?.total ?? 0);
    const returnedAmount = Number(returnsAgg._sum?.refundAmount ?? 0);
    const totalPurchases = Math.max(0, grossPurchases - returnedAmount);
    const totalOrders = salesAgg._count?._all ?? 0;
    const averageOrderValue = totalOrders > 0 ? totalPurchases / totalOrders : 0;

    return {
      totalPurchases,
      totalOrders,
      averageOrderValue,
      lastPurchaseDate: salesAgg._max?.createdAt ?? null,
      firstPurchaseDate: salesAgg._min?.createdAt ?? null,
      lifetimeValue: totalPurchases,
    };
  }

  /**
   * Transaction bucket for the single Status pill on the customer detail
   * Riwayat tab (Stitch rework, IGDERP-375):
   * - retur: status === 'retur' takes precedence over payment/order state
   * - lunas: paymentStatus === 'paid' (either type)
   * - selesai: unpaid but order-state done (service completed/delivered,
   *   sales completed)
   * - proses: everything else (pending/partial/void/cancelled/refunded...)
   * Static so unit tests can pin the mapping without a DB.
   */
  static transactionBucket(
    type: 'sales' | 'service',
    status: string,
    paymentStatus: string,
  ): 'lunas' | 'selesai' | 'proses' | 'retur' {
    if (status === 'retur') return 'retur';
    if (paymentStatus === 'paid') return 'lunas';
    if (
      type === 'service'
        ? status === 'completed' || status === 'delivered'
        : status === 'completed'
    )
      return 'selesai';
    return 'proses';
  }

  /**
   * Get transaction history
   * @param customerId - Customer ID
   * @param query - Query parameters: page, limit, type (sales|service),
   *   status (lunas|selesai|proses, see transactionBucket), search (matches
   *   reference number, case-insensitive), dateFrom/dateTo (ISO date strings,
   *   inclusive, matched on createdAt). Invalid dates are ignored.
   * @returns Paginated transaction history (newest first)
   */
  async getTransactionHistory(customerId: string, query: any = {}) {
    const page = query.page || 1;
    const limit = query.limit || 20;
    const pageNum =
      typeof page === 'string' ? parseInt(page, 10) || 1 : page || 1;
    const limitNum = Math.min(
      100,
      Math.max(
        1,
        typeof limit === 'string' ? parseInt(limit, 10) || 20 : limit || 20,
      ),
    );

    const typeFilter = String(query.type || '').toLowerCase();
    const statusFilter = String(query.status || '').toLowerCase();
    const search = String(query.search || '').trim();

    // Inclusive createdAt range; invalid dates are ignored (no filter).
    const from = query.dateFrom ? new Date(String(query.dateFrom)) : null;
    const to = query.dateTo ? new Date(String(query.dateTo)) : null;
    const fromOk = from && !isNaN(from.getTime()) ? from : null;
    const toOk = to && !isNaN(to.getTime()) ? to : null;
    if (toOk) toOk.setHours(23, 59, 59, 999);
    const createdRange =
      fromOk || toOk
        ? { ...(fromOk ? { gte: fromOk } : {}), ...(toOk ? { lte: toOk } : {}) }
        : undefined;

    const wantSales =
      !typeFilter || typeFilter === 'sales' || typeFilter === 'penjualan';
    const wantService =
      !typeFilter || typeFilter === 'service' || typeFilter === 'servis';

    // Get sales transactions (include void/cancelled to show return history).
    // Bounded fetch-all per source (no skip/take here): the merged set is
    // paginated below, so per-source offsets can't skew pages.
    let salesTransactions: any[] = [];
    if (wantSales) {
      salesTransactions = await this.prisma.salesTransaction.findMany({
        where: {
          customerId,
          // Include all transactions including void/cancelled to show return history
          ...(createdRange ? { createdAt: createdRange } : {}),
          ...(search
            ? (buildPerWordSearch(search, ['transactionNumber']) ?? {})
            : {}),
        },
        take: 2000,
        orderBy: { createdAt: 'desc' },
        select: {
          id: true,
          transactionNumber: true,
          transactionType: true,
          status: true,
          total: true,
          paymentStatus: true,
          createdAt: true,
          branch: {
            select: {
              name: true,
              code: true,
            },
          },
        },
      });
    }

    // Get service orders. Searches phone-linked walk-in orders too, plus the
    // same createdAt/search filters as sales (top-level keys AND together).
    let serviceOrders: any[] = [];
    if (wantService) {
      // Get customer phone number for matching
      const customer = await this.prisma.customer.findUnique({
        where: { id: customerId },
        select: { phone: true, alternatePhone: true },
      });

      // Build service order where clause: match by customerId OR by phone number (for walk-in customers)
      const serviceOrderWhere: any = {
        status: { not: 'cancelled' }, // Exclude cancelled orders
        OR: [
          { customerId }, // Direct customer link
        ],
        ...(createdRange ? { createdAt: createdRange } : {}),
        ...(search
          ? (buildPerWordSearch(search, ['serviceNumber']) ?? {})
          : {}),
      };

      // If customer has phone, also match service orders by phone number (for walk-in customers that were later registered)
      if (customer?.phone) {
        serviceOrderWhere.OR.push({
          customerId: null, // Only match walk-in orders
          customerPhone: customer.phone,
        });
      }
      if (customer?.alternatePhone) {
        serviceOrderWhere.OR.push({
          customerId: null, // Only match walk-in orders
          customerPhone: customer.alternatePhone,
        });
      }

      serviceOrders = await this.prisma.serviceOrder.findMany({
        where: serviceOrderWhere,
        take: 2000,
        orderBy: { createdAt: 'desc' },
        select: {
          id: true,
          serviceNumber: true,
          status: true,
          totalPrice: true,
          paymentStatus: true,
          createdAt: true,
          branch: {
            select: {
              name: true,
              code: true,
            },
          },
        },
      });
    }

    // Combine, bucket, filter, sort by date, then paginate the merged set.
    const allTransactions = [
      ...salesTransactions.map((tx) => ({
        id: tx.id,
        type: 'sales',
        referenceNumber: tx.transactionNumber,
        status: tx.status,
        totalAmount: tx.total.toNumber(),
        paymentStatus: tx.paymentStatus,
        state: CustomersService.transactionBucket(
          'sales',
          tx.status,
          tx.paymentStatus,
        ),
        branch: tx.branch,
        createdAt: tx.createdAt,
      })),
      ...serviceOrders.map((so) => ({
        id: so.id,
        type: 'service',
        referenceNumber: so.serviceNumber,
        status: so.status,
        totalAmount: so.totalPrice ? so.totalPrice.toNumber() : 0,
        paymentStatus: so.paymentStatus,
        state: CustomersService.transactionBucket(
          'service',
          so.status,
          so.paymentStatus,
        ),
        branch: so.branch,
        createdAt: so.createdAt,
      })),
    ]
      .filter((t) => !statusFilter || t.state === statusFilter)
      .sort(
        (a, b) =>
          new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
      );

    const total = allTransactions.length;
    const data = allTransactions.slice(
      (pageNum - 1) * limitNum,
      pageNum * limitNum,
    );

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
   * Get customer visit history (walk-in intake log), newest first
   */
  async getVisitHistory(customerId: string, query: any = {}) {
    const customer = await this.prisma.customer.findFirst({
      where: { id: customerId, deletedAt: null },
      select: { id: true },
    });
    if (!customer) {
      throw new NotFoundException('Customer not found');
    }

    const page = Math.max(1, Number(query?.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(query?.limit) || 20));
    const search = String(query?.search || '').trim();

    // Inclusive createdAt range; invalid dates are ignored (no filter).
    const from = query?.dateFrom ? new Date(String(query.dateFrom)) : null;
    const to = query?.dateTo ? new Date(String(query.dateTo)) : null;
    const fromOk = from && !isNaN(from.getTime()) ? from : null;
    const toOk = to && !isNaN(to.getTime()) ? to : null;
    if (toOk) toOk.setHours(23, 59, 59, 999);
    const createdRange =
      fromOk || toOk
        ? { ...(fromOk ? { gte: fromOk } : {}), ...(toOk ? { lte: toOk } : {}) }
        : undefined;

    const where: any = {
      customerId,
      ...(createdRange ? { createdAt: createdRange } : {}),
      ...(search
        ? {
            OR: [
              { queueNumber: { contains: search, mode: 'insensitive' } },
              { deviceBrand: { contains: search, mode: 'insensitive' } },
              { deviceModel: { contains: search, mode: 'insensitive' } },
              { deviceComplaint: { contains: search, mode: 'insensitive' } },
              { infoSource: { contains: search, mode: 'insensitive' } },
              { branch: { name: { contains: search, mode: 'insensitive' } } },
            ],
          }
        : {}),
    };

    const delegate = (this.prisma as any).customerVisit;
    const [rows, total] = await Promise.all([
      delegate.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
        include: {
          branch: { select: { id: true, code: true, name: true } },
        },
      }),
      delegate.count({ where }),
    ]);

    return {
      data: rows.map((v: any) => ({
        id: v.id,
        customerId: v.customerId,
        branchId: v.branchId,
        branch: v.branch
          ? { id: v.branch.id, code: v.branch.code, name: v.branch.name }
          : null,
        queueNumber: v.queueNumber ?? null,
        hasVisitedBefore: Boolean(v.hasVisitedBefore),
        deviceBrand: v.deviceBrand,
        deviceModel: v.deviceModel,
        deviceComplaint: v.deviceComplaint ?? null,
        infoSource: v.infoSource,
        createdAt: v.createdAt,
      })),
      meta: {
        page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
    };
  }

  /**
   * Check credit limit
   * @param customerId - Customer ID
   * @param amount - Purchase amount
   * @returns True if within limit
   */
  async checkCreditLimit(customerId: string, amount: number): Promise<boolean> {
    const customer = await this.prisma.customer.findUnique({
      where: { id: customerId },
    });

    if (!customer) {
      throw new NotFoundException('Customer not found');
    }

    if (customer.isBlacklisted) {
      throw new ForbiddenException('Customer is blacklisted and cannot make purchases');
    }

    const availableCredit = (customer.creditLimit ? customer.creditLimit.toNumber() : 0) - (customer.creditUsed ? customer.creditUsed.toNumber() : 0);
    return amount <= availableCredit;
  }

  /**
   * Update credit used after transaction
   * @param customerId - Customer ID
   * @param amount - Transaction amount
   */
  async updateCreditUsed(customerId: string, amount: number): Promise<void> {
    await this.prisma.customer.update({
      where: { id: customerId },
      data: {
        creditUsed: {
          increment: amount,
        },
      },
    });
  }

  /**
   * Blacklist customer
   * @param customerId - Customer ID
   * @param blacklistDto - Blacklist data
   * @param _userId - User ID who blacklisted
   */
  async blacklistCustomer(
    customerId: string,
    blacklistDto: BlacklistCustomerDto,
    _userId: string,
  ): Promise<void> {
    const customer = await this.prisma.customer.findUnique({
      where: { id: customerId },
    });

    if (!customer) {
      throw new NotFoundException('Customer not found');
    }

    await this.prisma.customer.update({
      where: { id: customerId },
      data: {
        isBlacklisted: true,
        blacklistReason: blacklistDto.reason,
        blacklistUntil: blacklistDto.blacklistUntil
          ? new Date(blacklistDto.blacklistUntil)
          : null,
      },
    });
  }

  /**
   * Remove customer from blacklist
   * @param customerId - Customer ID
   * @param _userId - User ID who removed blacklist
   */
  async removeBlacklist(customerId: string, _userId: string): Promise<void> {
    const customer = await this.prisma.customer.findUnique({
      where: { id: customerId },
    });

    if (!customer) {
      throw new NotFoundException('Customer not found');
    }

    await this.prisma.customer.update({
      where: { id: customerId },
      data: {
        isBlacklisted: false,
        blacklistReason: null,
        blacklistUntil: null,
      },
    });
  }

  /**
   * Merge duplicate customers
   * @param mergeDto - Merge data
   * @param _userId - User ID who merged
   */
  async mergeDuplicates(mergeDto: MergeCustomersDto, _userId: string): Promise<void> {
    const keepCustomer = await this.prisma.customer.findUnique({
      where: { id: mergeDto.keepId },
    });

    if (!keepCustomer) {
      throw new NotFoundException('Customer to keep not found');
    }

    // Validate all remove customers exist
    const removeCustomers = await this.prisma.customer.findMany({
      where: {
        id: { in: mergeDto.removeIds },
      },
    });

    if (removeCustomers.length !== mergeDto.removeIds.length) {
      throw new NotFoundException('One or more customers to remove not found');
    }

    // TODO: Implement merge logic
    // 1. Transfer transactions from remove customers to keep customer
    // 2. Merge credit balances
    // 3. Update references
    // 4. Soft delete remove customers

    // For now, just soft delete remove customers
    await this.prisma.customer.updateMany({
      where: {
        id: { in: mergeDto.removeIds },
      },
      data: {
        deletedAt: new Date(),
        isActive: false,
      },
    });
  }

  /**
   * Import customers from CSV
   * @param csvContent - CSV file content as string
   * @param userId - User ID who imported
   */
  async importFromCSV(csvContent: string, userId: string): Promise<{
    success: number;
    updated: number;
    created: number;
    failed: number;
    errors: Array<{ row: number; error: string }>;
  }> {
    const lines = csvContent.split('\n').filter((line) => line.trim());
    if (lines.length < 2) {
      throw new BadRequestException('CSV file is empty or invalid');
    }

    // Detect delimiter (semicolon or comma)
    const firstLine = lines[0];
    const isSemicolonDelimited = firstLine.includes(';') && firstLine.split(';').length > firstLine.split(',').length;
    const delimiter = isSemicolonDelimited ? ';' : ',';

    // Parse header
    const headers = this.parseCSVLine(lines[0], delimiter);
    const headerMap: Record<string, number> = {};
    headers.forEach((h, i) => {
      headerMap[h.toLowerCase().trim()] = i;
    });

    // Validate required headers (name and phone in any language)
    const hasName = headerMap['nama'] !== undefined || headerMap['name'] !== undefined;
    const hasPhone = headerMap['telepon'] !== undefined || headerMap['phone'] !== undefined;
    
    if (!hasName) {
      throw new BadRequestException('Required column "Nama" or "Name" not found in CSV');
    }
    if (!hasPhone) {
      throw new BadRequestException('Required column "Telepon" or "Phone" not found in CSV');
    }

    const results = {
      success: 0,
      updated: 0,
      created: 0,
      failed: 0,
      errors: [] as Array<{ row: number; error: string }>,
    };

    // Process each row
    for (let i = 1; i < lines.length; i++) {
      const line = lines[i].trim();
      if (!line) continue;

      try {
        const values = this.parseCSVLine(line, delimiter);
        const rowData: any = {};
        headers.forEach((header, index) => {
          const value = values[index]?.trim() || '';
          rowData[header.toLowerCase().trim()] = value;
        });

        // Map CSV columns to DTO - support both Indonesian and English column names
        const customerData: any = {
          name: rowData['nama'] || rowData['name'] || '',
          phone: rowData['telepon'] || rowData['phone'] || '',
          email: rowData['email'] || undefined,
          alternatePhone: rowData['no_hp'] || rowData['alternate_phone'] || rowData['alternatephone'] || undefined,
          dateOfBirth: rowData['tanggal_lahir(dd/mm/yyyy)'] || rowData['tanggal_lahir'] || rowData['date_of_birth'] || rowData['dateofbirth'] || undefined,
          gender: rowData['jenis_kelamin(l/p)'] || rowData['jenis_kelamin'] || rowData['gender'] || undefined,
          address: rowData['alamat'] || rowData['address'] || undefined,
          subdistrict: rowData['kecamatan'] || rowData['subdistrict'] || undefined,
          city: rowData['kota'] || rowData['city'] || undefined,
          province: rowData['provinsi'] || rowData['province'] || undefined,
          postalCode: rowData['kode_pos'] || rowData['postal_code'] || rowData['postalcode'] || undefined,
          country: rowData['negara'] || rowData['country'] || 'Indonesia',
          religion: rowData['agama'] || rowData['religion'] || undefined,
          idType: rowData['jenis_identitas'] || rowData['id_type'] || rowData['idtype'] || undefined,
          idNumber: rowData['nomor_identitas'] || rowData['id_number'] || rowData['idnumber'] || undefined,
          taxId: rowData['no_npwp/ktp'] || rowData['npwp'] || rowData['tax_id'] || rowData['taxid'] || undefined,
          taxName: rowData['nama_(pajak)'] || rowData['nama_pajak'] || rowData['tax_name'] || rowData['taxname'] || undefined,
          taxIdType: rowData['jenis_identitas_pajak_(npwp/ktp)'] || rowData['jenis_identitas_pajak'] || rowData['tax_id_type'] || rowData['taxidtype'] || undefined,
          taxAddress: rowData['alamat_(pajak)'] || rowData['alamat_pajak'] || rowData['tax_address'] || rowData['taxaddress'] || undefined,
          idTKU: rowData['idtku'] || rowData['id_tku'] || undefined,
          taxTransactionDetail: rowData['detail_transaksi_pajak_(01/02/03..dst)'] || rowData['detail_transaksi_pajak'] || rowData['tax_transaction_detail'] || rowData['taxtransactiondetail'] || undefined,
          creditLimit: rowData['plafon_nilai'] || rowData['plafon'] || rowData['credit_limit'] || rowData['creditlimit'] ? parseFloat(rowData['plafon_nilai'] || rowData['plafon'] || rowData['credit_limit'] || rowData['creditlimit']) || 0 : 0,
          creditLimitNoteCount: rowData['plafon_jumlah_nota'] || rowData['credit_limit_note_count'] || rowData['creditlimitnotecount'] ? parseInt(rowData['plafon_jumlah_nota'] || rowData['credit_limit_note_count'] || rowData['creditlimitnotecount']) || 0 : 0,
          paymentTermDays: rowData['termin_pembayaran'] || rowData['payment_term_days'] || rowData['paymenttermdays'] ? parseInt(rowData['termin_pembayaran'] || rowData['payment_term_days'] || rowData['paymenttermdays']) || 0 : 0,
          notes: rowData['keterangan'] || rowData['notes'] || undefined,
        };

        // Handle tier - support both tier code and tier name, also kategori pelanggan
        const tierValue = rowData['kategori_pelanggan'] || rowData['tier'] || rowData['tier_code'] || rowData['tiercode'];
        if (tierValue) {
          const tierUpper = tierValue.toUpperCase();
          const tier = await this.prisma.customerTier.findFirst({
            where: {
              OR: [
                { code: tierUpper },
                { name: { contains: tierUpper, mode: 'insensitive' } },
              ],
            },
          });
          if (tier) {
            customerData.tierCode = tier.code;
          }
        }

        // Handle date format conversion (dd/mm/yyyy to ISO)
        if (customerData.dateOfBirth) {
          const dateMatch = customerData.dateOfBirth.match(/(\d{2})\/(\d{2})\/(\d{4})/);
          if (dateMatch) {
            const [, day, month, year] = dateMatch;
            customerData.dateOfBirth = `${year}-${month}-${day}`;
          }
        }

        // Handle gender conversion (L/P to L/P)
        if (customerData.gender) {
          const genderUpper = customerData.gender.toUpperCase();
          if (genderUpper === 'L' || genderUpper === 'LAKI-LAKI' || genderUpper === 'MALE') {
            customerData.gender = 'L';
          } else if (genderUpper === 'P' || genderUpper === 'PEREMPUAN' || genderUpper === 'FEMALE') {
            customerData.gender = 'P';
          }
        }

        // Validate required fields
        if (!customerData.name || !customerData.phone) {
          throw new BadRequestException('Nama dan Telepon wajib diisi');
        }

        // Check for duplicate phone - if exists, update instead of create
        const existing = await this.prisma.customer.findFirst({
          where: {
            phone: customerData.phone,
            deletedAt: null,
          },
        });

        if (existing) {
          // Update existing customer with new data from CSV
          await this.update(existing.id, customerData, userId);
          results.updated++;
          results.success++;
        } else {
          // Create new customer
          await this.create(customerData, userId);
          results.created++;
          results.success++;
        }
      } catch (error: any) {
        results.failed++;
        results.errors.push({
          row: i + 1,
          error: error.message || 'Unknown error',
        });
      }
    }

    return results;
  }

  /**
   * Parse CSV line handling quoted values
   */
  private parseCSVLine(line: string, delimiter: string = ','): string[] {
    const result: string[] = [];
    let current = '';
    let inQuotes = false;

    for (let i = 0; i < line.length; i++) {
      const char = line[i];
      const nextChar = line[i + 1];

      if (char === '"') {
        if (inQuotes && nextChar === '"') {
          current += '"';
          i++; // Skip next quote
        } else {
          inQuotes = !inQuotes;
        }
      } else if (char === delimiter && !inQuotes) {
        result.push(current);
        current = '';
      } else {
        current += char;
      }
    }
    result.push(current);
    return result;
  }

  /**
   * Export customers to CSV
   * @param query - Filter query
   */
  async exportToCSV(query: ListCustomersDto): Promise<string> {
    const customers = await this.findAll(query);
    const data = customers.data || [];

    // CSV Headers based on template (semicolon-separated to match template)
    const headers = [
      'Kode',
      'Nama',
      'Telepon',
      'No HP',
      'Email',
      'Alamat',
      'Tanggal Lahir(dd/mm/yyyy)',
      'Jenis Kelamin(L/P)',
      'Kategori Pelanggan',
      'Plafon Nilai',
      'Plafon Jumlah Nota',
      'Negara',
      'Provinsi',
      'Kota',
      'Kecamatan',
      'Kelurahan',
      'Agama',
      'Profesi',
      'Jenis Identitas',
      'Nomor Identitas',
      'Nama Identitas',
      'Nama (Pajak)',
      'Jenis Identitas Pajak (NPWP/KTP)',
      'No NPWP/KTP',
      'IDTKU',
      'Detail Transaksi Pajak (01/02/03..dst)',
      'Alamat (Pajak)',
      'Keterangan',
      'Status',
    ];

    // Build CSV content (semicolon-separated)
    const csvLines = [headers.join(';')];

    for (const customer of data) {
      // Format date as dd/mm/yyyy
      let formattedDate = '';
      if ((customer as any).dateOfBirth) {
        const date = new Date((customer as any).dateOfBirth);
        const day = String(date.getDate()).padStart(2, '0');
        const month = String(date.getMonth() + 1).padStart(2, '0');
        const year = date.getFullYear();
        formattedDate = `${day}/${month}/${year}`;
      }

      const row = [
        customer.customerCode || '',
        this.escapeCSV(customer.name || '', ';'),
        this.escapeCSV(customer.phone || '', ';'),
        this.escapeCSV((customer as any).alternatePhone || '', ';'),
        this.escapeCSV(customer.email || '', ';'),
        this.escapeCSV((customer as any).address || '', ';'),
        formattedDate,
        (customer as any).gender || '',
        typeof customer.tier === 'object' && customer.tier ? customer.tier.name : '',
        customer.creditLimit ? customer.creditLimit.toString() : '0',
        (customer as any).creditLimitNoteCount || '0',
        (customer as any).country || 'Indonesia',
        this.escapeCSV((customer as any).province || '', ';'),
        this.escapeCSV((customer as any).city || '', ';'),
        this.escapeCSV((customer as any).subdistrict || '', ';'),
        this.escapeCSV((customer as any).kelurahan || '', ';'),
        (customer as any).religion || '',
        this.escapeCSV((customer as any).occupation || '', ';'),
        (customer as any).idType || '',
        this.escapeCSV((customer as any).idNumber || '', ';'),
        this.escapeCSV((customer as any).idName || '', ';'),
        this.escapeCSV((customer as any).taxName || '', ';'),
        (customer as any).taxIdType || '',
        this.escapeCSV((customer as any).taxId || '', ';'),
        (customer as any).idTKU || '',
        (customer as any).taxTransactionDetail || '',
        this.escapeCSV((customer as any).taxAddress || '', ';'),
        this.escapeCSV((customer as any).notes || '', ';'),
        customer.isActive ? 'Aktif' : 'Tidak Aktif',
      ];
      csvLines.push(row.join(';'));
    }

    return csvLines.join('\n');
  }

  /**
   * Escape CSV value
   */
  private escapeCSV(value: string, delimiter: string = ','): string {
    if (!value) return '';
    // If value contains delimiter, quote, or newline, wrap in quotes and escape quotes
    if (value.includes(delimiter) || value.includes('"') || value.includes('\n')) {
      return `"${value.replace(/"/g, '""')}"`;
    }
    return value;
  }

  // ═══════════════════════════════════════════════════════════
  // Customer XLSX import: template / preview / confirm
  // Template === user template (8 cols). Files are never stored.
  // ═══════════════════════════════════════════════════════════

  async buildCustomerImportTemplate(): Promise<Buffer> {
    return buildCustomerImportTemplateWorkbook();
  }

  /**
   * Export all active non-deleted customers to XLSX with headers byte-identical
   * to the import template (22 cols, exact order). dateOfBirth renders as
   * dd/mm/yyyy ('' when absent); gender as L/P. Re-uploading the exported
   * file parses cleanly against the same validation.
   */
  async exportCustomersToXlsx(): Promise<Buffer> {
    const { buildCustomerExportWorkbook } = require('../../shared/utils/customer-import-template');
    // IGDERP-381: migrated supplier rows stay out of the customer export.
    const migratedIds = await this.migratedCustomerIds();
    const customers = await this.prisma.customer.findMany({
      where: {
        deletedAt: null,
        isActive: true,
        ...(migratedIds.length > 0 ? { id: { notIn: migratedIds } } : {}),
      },
      orderBy: { name: 'asc' },
      include: { tier: true },
    });
    const rows = (customers as any[]).map((c) => {
      let dob = '';
      if (c.dateOfBirth) {
        const d = new Date(c.dateOfBirth);
        if (!Number.isNaN(d.getTime())) {
          dob = `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`;
        }
      }
      return [
        c.customerCode || '',
        c.greeting || '',
        c.name || '',
        c.phone || '',
        c.address || '',
        c.kelurahan || '',
        c.subdistrict || '',
        c.city || '',
        c.province || '',
        c.occupation || '',
        c.religion || '',
        c.tier?.code || '',
        c.idType || '',
        c.idNumber || '',
        c.idName || '',
        c.taxId || '',
        c.taxName || '',
        dob,
        c.gender || '',
        c.creditLimit != null ? String(c.creditLimit) : '',
        c.notes || '',
      ];
    });
    return buildCustomerExportWorkbook(rows);
  }

  /**
   * Parse + validate an uploaded workbook. READ-ONLY: resolves existing
   * customers (by phone exact match, or customerCode exact match when
   * provided) only to flag preview rows as updates — no writes.
   */
  async previewCustomerImport(buffer: Buffer): Promise<{
    rows: CustomerImportPreviewRow[];
    validCount: number;
    errorCount: number;
  }> {
    let raw: RawCustomerImportRow[];
    try {
      raw = await parseCustomerImportBuffer(buffer);
    } catch (e: any) {
      throw new BadRequestException(e.message || 'File Excel tidak valid');
    }

    const phones = [...new Set(raw.map((r) => r.phone).filter((p): p is string => !!p))];
    const codes = [
      ...new Set(raw.map((r) => r.customerCode).filter((c): c is string => !!c)),
    ];
    const byPhone = new Map<string, { id: string }>();
    const byCode = new Map<string, { id: string }>();
    if (phones.length) {
      const found = await this.prisma.customer.findMany({
        where: { phone: { in: phones }, deletedAt: null },
        select: { id: true, phone: true },
      });
      for (const c of found) { if (c.phone) byPhone.set(c.phone, c); }
    }
    if (codes.length) {
      const found = await this.prisma.customer.findMany({
        where: { customerCode: { in: codes }, deletedAt: null },
        select: { id: true, customerCode: true },
      });
      for (const c of found) byCode.set(c.customerCode, c);
    }

    const unknownDistrictNames = [
      ...new Set(
        raw
          .map((r) => r.subdistrictRaw?.trim())
          .filter((v): v is string => !!v && canonicalKecamatan(v) === null),
      ),
    ];
    const nationalDistricts = await resolveNationalDistricts(
      this.prisma,
      unknownDistrictNames,
    );

    // Static enum validation for the whole file; the per-row loop is sync.
    const built: CustomerImportPreviewRow[] = raw.map((r) => {
      const errors: string[] = [];
      const name = r.name?.trim() || undefined;
      const phone = r.phone?.trim() || undefined;
      if (!name) errors.push(`Baris ${r.rowNumber}: Nama wajib diisi`);
      // Sapaan (IGDERP-360): optional, normalize variants, reject unknown.
      let greeting: string | undefined;
      if (r.greetingRaw?.trim()) {
        const normed = normalizeGreeting(r.greetingRaw);
        if (normed === null) {
          errors.push(
            `Baris ${r.rowNumber}: Sapaan harus salah satu: mas, mbak, bapak, ibu, toko`,
          );
        } else if (normed) {
          greeting = normed;
        }
      }
      if (!phone) {
        errors.push(`Baris ${r.rowNumber}: Kontak wajib diisi`);
      } else if (!CUSTOMER_PHONE_REGEX.test(phone)) {
        errors.push(
          `Baris ${r.rowNumber}: Kontak tidak valid (format +62XXXXXXXXX atau 0XXXXXXXXX, 9-12 digit)`,
        );
      }

      let dateOfBirth: string | undefined;
      if (r.dateOfBirthRaw) {
        const iso = parseCustomerDateOfBirth(r.dateOfBirthRaw);
        if (!iso) {
          errors.push(
            `Baris ${r.rowNumber}: Tanggal Lahir tidak valid (format dd/mm/yyyy)`,
          );
        } else {
          dateOfBirth = iso;
        }
      }

      let gender: string | undefined;
      if (r.genderRaw) {
        const g = r.genderRaw.trim().toUpperCase();
        if (g !== 'L' && g !== 'P') {
          errors.push(`Baris ${r.rowNumber}: Jenis Kelamin harus L atau P`);
        } else {
          gender = g;
        }
      }

      // Kecamatan: blank allowed (legacy files), filled must be a known
      // Jatim/national district or the Lain-lain sentinel.
      let subdistrict: string | undefined;
      if (r.subdistrictRaw) {
        const trimmedDistrict = r.subdistrictRaw.trim();
        const canon =
          canonicalKecamatan(r.subdistrictRaw) ??
          nationalDistricts.get(trimmedDistrict.toLowerCase()) ??
          null;
        if (!canon) {
          errors.push(
            `Baris ${r.rowNumber}: Kecamatan "${r.subdistrictRaw.trim()}" tidak dikenal (gunakan Lain-lain untuk luar Jember)`,
          );
        } else {
          subdistrict = canon;
        }
      }

      // LEVEL -> tier code (USER is base rank; legacy REGULAR spells USER). Blank = no tier change.
      let tierCode: string | undefined;
      let level: string | undefined;
      if (r.levelRaw) {
        const resolved = resolveImportTierCode(r.levelRaw);
        if (resolved === undefined) {
          errors.push(
            `Baris ${r.rowNumber}: Level harus salah satu: USER, REGULAR, SILVER, GOLD, PLATINUM`,
          );
        } else if (resolved) {
          tierCode = resolved;
          level = r.levelRaw.trim().toUpperCase();
        }
      }

      // Identity: jenis <-> nomor must be paired; nama standalone optional.
      let idType: string | undefined;
      if (r.idTypeRaw) idType = normalizeIdType(r.idTypeRaw);
      const idNumber = r.idNumber?.trim() || undefined;
      if ((idType && !idNumber) || (!idType && idNumber)) {
        errors.push(
          `Baris ${r.rowNumber}: Jenis dan Nomor Identitas harus diisi bersamaan`,
        );
      }
      const idName = r.idName?.trim() || undefined;

      // Plafon: digits only (plain 1500000).
      let creditLimit: number | undefined;
      if (r.creditLimitRaw) {
        const parsed = parseImportPlafon(r.creditLimitRaw);
        if (parsed === undefined) {
          errors.push(
            `Baris ${r.rowNumber}: Plafon Nilai harus angka polos (contoh 1500000)`,
          );
        } else if (parsed !== null) {
          creditLimit = parsed;
        }
      }

      const existing =
        (r.customerCode && byCode.get(r.customerCode)) ||
        (phone && byPhone.get(phone)) ||
        null;

      return {
        rowNumber: r.rowNumber,
        rowNumbers: [r.rowNumber],
        customerCode: r.customerCode,
        greeting,
        name,
        phone,
        address: r.address,
        kelurahan: r.kelurahan?.trim() || undefined,
        subdistrict,
        // Blank city/province preview as the effective defaults (confirm
        // stores Jember / Jawa Timur for new rows — WYSIWYG).
        city: r.cityRaw?.trim() || IMPORT_DEFAULT_CITY,
        province: r.provinceRaw?.trim() || IMPORT_DEFAULT_PROVINCE,
        occupation: r.occupation?.trim() || undefined,
        religion: r.religion?.trim() || undefined,
        tierCode,
        level,
        idType,
        idNumber,
        idName,
        taxId: r.taxId?.trim() || undefined,
        taxName: r.taxName?.trim() || undefined,
        dateOfBirth,
        gender,
        creditLimit,
        notes: r.notes,
        isUpdate: !!existing,
        errors,
      };
    });

    // Within-file duplicate phone detection: same person -> merge rowNumbers
    // into the first occurrence; different person sharing a number -> row error.
    const phoneGroups = new Map<string, number[]>();
    built.forEach((row, i) => {
      if (!row.phone) return;
      const list = phoneGroups.get(row.phone) ?? [];
      list.push(i);
      phoneGroups.set(row.phone, list);
    });
    const dropped = new Set<number>();
    for (const [phone, idxs] of phoneGroups) {
      if (idxs.length < 2) continue;
      const first = built[idxs[0]];
      for (const j of idxs.slice(1)) {
        const dup = built[j];
        const samePerson =
          (dup.name || '').toLowerCase() === (first.name || '').toLowerCase() &&
          (dup.customerCode || '') === (first.customerCode || '');
        if (samePerson) {
          first.rowNumbers = [...first.rowNumbers, dup.rowNumber];
          dropped.add(j);
        } else {
          dup.errors.push(
            `Baris ${dup.rowNumber}: Kontak ${phone} duplikat dalam file (baris ${first.rowNumbers.join(', ')}, nama berbeda)`,
          );
        }
      }
    }
    const rows = built.filter((_, i) => !dropped.has(i));

    return {
      rows,
      validCount: rows.filter((r) => r.errors.length === 0).length,
      errorCount: rows.filter((r) => r.errors.length > 0).length,
    };
  }

  /**
   * Confirm a previewed import. Rows matching an existing customer
   * (by customerCode exact match when provided, else phone exact match)
   * go through update() — unless duplicateMode is 'skip', in which case
   * they are left untouched and counted as skipped. The rest go through
   * create() (auto-generates customerCode when empty). Per-row failures
   * are reported, never thrown.
   */
  async confirmCustomerImport(
    dto: ConfirmCustomerImportDto,
    userId: string,
  ): Promise<{
    created: number;
    updated: number;
    skipped: number;
    failed: number;
    errors: Array<{ row: number; error: string }>;
    customerIds: string[];
  }> {
    if (!dto.rows || dto.rows.length === 0) {
      throw new BadRequestException('Tidak ada baris valid untuk diimport');
    }

    let created = 0;
    let updated = 0;
    let skipped = 0;
    let failed = 0;
    const errors: Array<{ row: number; error: string }> = [];
    const customerIds: string[] = [];
    const duplicateMode = dto.duplicateMode ?? 'overwrite';

    const unknownDistrictNames = [
      ...new Set(
        dto.rows
          .map((row) => row.subdistrict?.trim())
          .filter((v): v is string => !!v && canonicalKecamatan(v) === null),
      ),
    ];
    const nationalDistricts = await resolveNationalDistricts(
      this.prisma,
      unknownDistrictNames,
    );

    for (const row of dto.rows) {
      try {
        const name = row.name?.trim();
        const phone = row.phone?.trim();
        if (!name || !phone) {
          throw new BadRequestException('Nama dan Kontak wajib diisi');
        }
        if (!CUSTOMER_PHONE_REGEX.test(phone)) {
          throw new BadRequestException(
            'Kontak tidak valid (format +62XXXXXXXXX atau 0XXXXXXXXX, 9-12 digit)',
          );
        }
        // Sapaan (IGDERP-360): normalize variants, reject unknown.
        let greeting: string | undefined;
        if (row.greeting !== undefined && row.greeting !== '') {
          const normed = normalizeGreeting(row.greeting);
          if (normed === null) {
            throw new BadRequestException(
              'Sapaan harus salah satu: mas, mbak, bapak, ibu, toko',
            );
          }
          greeting = normed || undefined;
        }
        let subdistrict: string | undefined;
        if (row.subdistrict) {
          const trimmedDistrict = row.subdistrict.trim();
          const canon =
            canonicalKecamatan(row.subdistrict) ??
            nationalDistricts.get(trimmedDistrict.toLowerCase()) ??
            null;
          if (!canon) {
            throw new BadRequestException(
              `Kecamatan "${row.subdistrict.trim()}" tidak dikenal (gunakan Lain-lain untuk luar Jember)`,
            );
          }
          subdistrict = canon;
        }
        let tierCode: string | undefined;
        if (row.tierCode) {
          const t = row.tierCode.trim().toUpperCase();
          if (!['USER', 'REGULAR', 'SILVER', 'GOLD', 'PLATINUM'].includes(t)) {
            throw new BadRequestException(
              'Level harus salah satu: USER, REGULAR, SILVER, GOLD, PLATINUM',
            );
          }
          tierCode = t === 'REGULAR' ? 'USER' : t;
        } else if (row.level) {
          const resolved = resolveImportTierCode(row.level);
          if (resolved === undefined) {
            throw new BadRequestException(
              'Level harus salah satu: USER, REGULAR, SILVER, GOLD, PLATINUM',
            );
          }
          tierCode = resolved ?? undefined;
        }
        const idType = row.idType ? normalizeIdType(row.idType) : undefined;
        const idNumber = row.idNumber?.trim() || undefined;
        if ((idType && !idNumber) || (!idType && idNumber)) {
          throw new BadRequestException(
            'Jenis dan Nomor Identitas harus diisi bersamaan',
          );
        }
        if (row.creditLimit !== undefined && row.creditLimit < 0) {
          throw new BadRequestException('Plafon Nilai tidak boleh negatif');
        }
        let gender: string | undefined;
        if (row.gender) {
          const g = row.gender.trim().toUpperCase();
          if (g !== 'L' && g !== 'P') {
            throw new BadRequestException('Jenis Kelamin harus L atau P');
          }
          gender = g;
        }
        let dateOfBirth: string | undefined;
        if (row.dateOfBirth) {
          const d = new Date(row.dateOfBirth);
          if (Number.isNaN(d.getTime())) {
            throw new BadRequestException('Tanggal Lahir tidak valid');
          }
          dateOfBirth = row.dateOfBirth;
        }

        const data: any = { name, phone };
        const customerCode = row.customerCode?.trim();
        if (customerCode) data.customerCode = customerCode;
        if (greeting) data.greeting = greeting;
        if (row.address !== undefined && row.address !== '') data.address = row.address;
        if (row.kelurahan !== undefined && row.kelurahan !== '') data.kelurahan = row.kelurahan;
        if (subdistrict) data.subdistrict = subdistrict;
        // File value wins; blank falls back to Jember / Jawa Timur.
        data.city = row.city?.trim() || IMPORT_DEFAULT_CITY;
        data.province = row.province?.trim() || IMPORT_DEFAULT_PROVINCE;
        if (row.occupation !== undefined && row.occupation !== '') data.occupation = row.occupation;
        if (row.religion !== undefined && row.religion !== '') data.religion = row.religion;
        if (tierCode) data.tierCode = tierCode;
        if (idType) data.idType = idType;
        if (idNumber) data.idNumber = idNumber;
        if (row.idName !== undefined && row.idName !== '') data.idName = row.idName;
        if (row.taxId !== undefined && row.taxId !== '') data.taxId = row.taxId;
        if (row.taxName !== undefined && row.taxName !== '') data.taxName = row.taxName;
        if (gender) data.gender = gender;
        if (dateOfBirth) data.dateOfBirth = dateOfBirth;
        if (row.creditLimit !== undefined) data.creditLimit = row.creditLimit;
        if (row.notes !== undefined && row.notes !== '') data.notes = row.notes;

        let existing: { id: string } | null = null;
        if (customerCode) {
          existing = await this.prisma.customer.findFirst({
            where: { customerCode, deletedAt: null },
          });
        }
        if (!existing) {
          existing = await this.prisma.customer.findFirst({
            where: { phone, deletedAt: null },
          });
        }

        if (existing) {
          if (duplicateMode === 'skip') {
            skipped++;
            continue;
          }
          const { customerCode: _omit, ...updateData } = data;
          // On update, blank city/province in file must not clobber stored values.
          if (!row.city?.trim()) delete updateData.city;
          if (!row.province?.trim()) delete updateData.province;
          const result = await this.update(existing.id, updateData, userId);
          updated++;
          customerIds.push(result.id);
        } else {
          const result = await this.create(data, userId);
          created++;
          customerIds.push(result.id);
        }
      } catch (e: any) {
        failed++;
        errors.push({
          row: row.rowNumbers?.[0] ?? 0,
          error: e.message || 'Unknown error',
        });
      }
    }

    return { created, updated, skipped, failed, errors, customerIds };
  }
}

