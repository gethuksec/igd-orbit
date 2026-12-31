import {
  Injectable,
  NotFoundException,
  ConflictException,
  BadRequestException,
  Optional,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../shared/services/prisma.service';
import { StorageService } from '../../shared/services/storage.service';
import { FileTokenService } from '../../shared/services/file-token.service';
import { assertFileMagic } from '../../shared/utils/file-magic';
import { CreateBranchDto } from './dto/create-branch.dto';
import { UpdateBranchDto } from './dto/update-branch.dto';
import { LinkInternalEntitiesDto } from './dto/link-internal-entities.dto';
import { randomBytes } from 'crypto';
import { buildPerWordSearch } from '../../shared/services/search.utils';
import { normalizeWilayahPart } from '../../shared/utils/wilayah';

const PRINT_LOGO_MAX_BYTES = 2 * 1024 * 1024;
const PRINT_LOGO_EXTENSIONS: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
};

/** URL-safe base slug from a branch name, e.g. "Jember Pusat" -> "jember-pusat". */
export function slugifyBranchName(name: string): string {
  const base = (name || '')
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .replace(/-+/g, '-')
    .slice(0, 40)
    .replace(/-+$/g, '');
  return base || 'outlet';
}

/** 4 lowercase base36 chars, e.g. "x7k2". */
export function shortToken(): string {
  const n = randomBytes(4).readUInt32BE(0) % 36 ** 4;
  return n.toString(36).padStart(4, '0');
}

/** Unguessable 48-char hex intake token. */
export function generateIntakeToken(): string {
  return randomBytes(24).toString('hex');
}

@Injectable()
export class BranchesService {
  constructor(
    private prisma: PrismaService,
    @Optional() private readonly storage?: StorageService,
    @Optional() private readonly fileTokens?: FileTokenService,
  ) {}

  private get storageService(): StorageService {
    return this.storage ?? new StorageService();
  }

  private get fileTokenService(): FileTokenService {
    return this.fileTokens ?? new FileTokenService();
  }

  private printBrandingResponse(branch: {
    id: string;
    printLogoPath?: string | null;
    printHeaderTitle?: string | null;
    printHeaderSubtitle?: string | null;
  }) {
    return {
      printHeaderTitle: branch.printHeaderTitle ?? null,
      printHeaderSubtitle: branch.printHeaderSubtitle ?? null,
      printLogoContentUrl: branch.printLogoPath
        ? this.fileTokenService.contentUrl('branch-logo', branch.id)
        : null,
    };
  }

  /**
   * Generate unique branch code
   * Format: BR-{random}
   * @returns Generated code string
   */
  async generateCode(): Promise<string> {
    let code: string;
    let isUnique = false;
    let attempts = 0;
    const maxAttempts = 10;

    while (!isUnique && attempts < maxAttempts) {
      const random = randomBytes(4).toString('hex').toUpperCase();
      code = `BR-${random}`;

      const existing = await this.prisma.branch.findFirst({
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
   * Generate a unique unguessable intake token (48 hex chars) with retries.
   */
  async generateUniqueIntakeToken(maxAttempts = 10): Promise<string> {
    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      const intakeToken = generateIntakeToken();
      const existing = await this.prisma.branch.findFirst({
        where: { intakeToken, deletedAt: null },
      });
      if (!existing) return intakeToken;
    }
    throw new BadRequestException('Failed to generate unique intake token after multiple attempts');
  }

  /**
   * Generate a unique human-friendly intake slug
   * (slugify(name)+'-'+4-char base36 suffix, e.g. jember-pusat-x7k2) with retries.
   */
  async generateUniqueIntakeSlug(name: string, maxAttempts = 10): Promise<string> {
    const base = slugifyBranchName(name);
    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      const intakeSlug = `${base}-${shortToken()}`;
      const existing = await this.prisma.branch.findFirst({
        where: { intakeSlug, deletedAt: null },
      });
      if (!existing) return intakeSlug;
    }
    throw new BadRequestException('Failed to generate unique intake slug after multiple attempts');
  }

  /**
   * Backfill intake identity for existing outlets missing token and/or slug.
   * Fills only null fields — never rotates existing values.
   */
  async backfillIntakeIdentities(): Promise<{ processed: number; backfilled: number }> {
    const missing = await this.prisma.branch.findMany({
      where: {
        type: 'SALES',
        deletedAt: null,
        OR: [{ intakeToken: null }, { intakeSlug: null }],
      },
      select: { id: true, name: true, intakeToken: true, intakeSlug: true },
    });
    let backfilled = 0;
    for (const outlet of missing) {
      const data: { intakeToken?: string; intakeSlug?: string } = {};
      if (!outlet.intakeToken) data.intakeToken = await this.generateUniqueIntakeToken();
      if (!outlet.intakeSlug) data.intakeSlug = await this.generateUniqueIntakeSlug(outlet.name);
      if (Object.keys(data).length > 0) {
        await this.prisma.branch.update({ where: { id: outlet.id }, data });
        backfilled++;
      }
    }
    return { processed: missing.length, backfilled };
  }

  /**
   * Idempotently ensure a sales outlet has an intake token and slug.
   * Fills only missing fields — never rotates existing values.
   */
  async ensureIntakeIdentity(id: string) {
    const branch = await this.prisma.branch.findUnique({
      where: { id },
      select: {
        id: true,
        code: true,
        name: true,
        type: true,
        deletedAt: true,
        intakeToken: true,
        intakeSlug: true,
      },
    });

    if (!branch || branch.deletedAt) {
      throw new NotFoundException('Branch not found');
    }

    if (branch.type === 'NON_SALES') {
      throw new BadRequestException(
        'Tautan request hanya dapat dibuat untuk cabang penjualan (sales).',
      );
    }

    if (branch.intakeToken && branch.intakeSlug) {
      return {
        branchId: branch.id,
        branchCode: branch.code,
        branchName: branch.name,
        intakeToken: branch.intakeToken,
        intakeSlug: branch.intakeSlug,
        intakePath: `/r/${branch.intakeSlug}`,
        created: false,
      };
    }

    const data: { intakeToken?: string; intakeSlug?: string } = {};
    if (!branch.intakeToken) data.intakeToken = await this.generateUniqueIntakeToken();
    if (!branch.intakeSlug) data.intakeSlug = await this.generateUniqueIntakeSlug(branch.name);

    await this.prisma.branch.update({ where: { id: branch.id }, data });

    const intakeToken = data.intakeToken ?? branch.intakeToken!;
    const intakeSlug = data.intakeSlug ?? branch.intakeSlug!;

    return {
      branchId: branch.id,
      branchCode: branch.code,
      branchName: branch.name,
      intakeToken,
      intakeSlug,
      intakePath: `/r/${intakeSlug}`,
      created: true,
    };
  }

  /**
   * Find all branches with pagination
   */
  async findAll(
    page: number = 1,
    limit: number = 20,
    search?: string,
    includeInactive?: boolean,
    status?: string,
    type?: string,
  ) {
    const skip = (page - 1) * limit;
    const where: any = { deletedAt: null };

    if (status === 'inactive') {
      where.isActive = false;
    } else if (status === 'active') {
      where.isActive = true;
    } else if (status === 'all') {
      // no isActive filter
    } else if (!includeInactive) {
      where.isActive = true;
    }

    if (type === 'SALES' || type === 'NON_SALES') {
      where.type = type;
    }

    if (search && search.trim().length > 0) {
      where.AND = buildPerWordSearch(search, [
        'name',
        'code',
        'subdistrict',
        'city',
        'province',
      ]);
    }

    const [branches, total] = await Promise.all([
      this.prisma.branch.findMany({
        where,
        include: {
          headOfService: {
            select: {
              id: true,
              fullName: true,
              email: true,
            },
          },
          _count: {
            select: {
              userBranches: true,
              salesTransactions: true,
              serviceOrders: true,
            },
          },
        },
        orderBy: { name: 'asc' },
        skip,
        take: limit,
      }),
      this.prisma.branch.count({ where }),
    ]);

    // ProductStock.branchId is dead (NULL); resolve outlet stock via warehouse.outletId.
    const branchIds = branches.map((branch) => branch.id);
    const outletWarehouses = branchIds.length
      ? await this.prisma.warehouse.findMany({
          where: { outletId: { in: branchIds } },
          select: { id: true, outletId: true },
        })
      : [];
    const warehouseOutlet = new Map(
      outletWarehouses.map((warehouse) => [warehouse.id, warehouse.outletId]),
    );
    const warehouseIds = outletWarehouses.map((warehouse) => warehouse.id);
    const stockGroups = warehouseIds.length
      ? await this.prisma.productStock.groupBy({
          by: ['warehouseId'],
          where: { warehouseId: { in: warehouseIds } },
          _count: { _all: true },
        })
      : [];
    const productStockCountByOutlet = new Map<string, number>();
    for (const group of stockGroups) {
      const outletId = warehouseOutlet.get(group.warehouseId);
      if (!outletId) continue;
      productStockCountByOutlet.set(
        outletId,
        (productStockCountByOutlet.get(outletId) ?? 0) + (group._count._all ?? 0),
      );
    }

    return {
      data: branches.map((branch) => ({
        id: branch.id,
        code: branch.code,
        name: branch.name,
        group: branch.group,
        phone: branch.phone,
        email: branch.email,
        address: branch.address,
        subdistrict: branch.subdistrict,
        city: branch.city,
        province: branch.province,
        director: branch.director,
        contactPerson: branch.contactPerson,
        mobilePhone: branch.mobilePhone,
        ...this.printBrandingResponse(branch as any),
        headOfServiceId: branch.headOfServiceId,
        headOfService: branch.headOfService
          ? {
              id: branch.headOfService.id,
              name: branch.headOfService.fullName || branch.headOfService.email,
              email: branch.headOfService.email,
            }
          : null,
        isActive: branch.isActive,
        type: branch.type,
        outletLevel: branch.outletLevel ?? 1,
        operatingHours: branch.operatingHours,
        latitude: branch.latitude ?? null,
        longitude: branch.longitude ?? null,
        attendanceRadiusM: branch.attendanceRadiusM,
        userCount: branch._count.userBranches,
        productStockCount: productStockCountByOutlet.get(branch.id) ?? 0,
        salesTransactionCount: branch._count.salesTransactions,
        serviceOrderCount: branch._count.serviceOrders,
        createdAt: branch.createdAt,
        updatedAt: branch.updatedAt,
      })),
      meta: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  /**
   * Find branch by ID
   */
  async findById(id: string) {
    const branch = await this.prisma.branch.findFirst({
      where: { id, deletedAt: null },
      include: {
        linkedCustomers: {
          select: { id: true, customerCode: true, name: true },
          take: 1,
        },
        linkedSuppliers: {
          select: { id: true, supplierCode: true, name: true },
          take: 1,
        },
        headOfService: {
          select: {
            id: true,
            fullName: true,
            email: true,
            phone: true,
          },
        },
        _count: {
          select: {
            userBranches: true,
            salesTransactions: true,
            serviceOrders: true,
            employees: true,
          },
        },
      },
    });

    if (!branch) {
      throw new NotFoundException('Branch not found');
    }

    // ProductStock.branchId and the branch stock relations are dead; use outlet warehouses.
    const outletWarehouses = await this.prisma.warehouse.findMany({
      where: { outletId: id },
      select: { id: true },
    });
    const warehouseIds = outletWarehouses.map((warehouse) => warehouse.id);
    const [
      productStockCount,
      stockMovementCount,
      stockTransferFromCount,
      stockTransferToCount,
      stockOpnameCount,
    ] = warehouseIds.length
      ? await Promise.all([
          this.prisma.productStock.count({ where: { warehouseId: { in: warehouseIds } } }),
          this.prisma.stockMovement.count({ where: { warehouseId: { in: warehouseIds } } }),
          this.prisma.stockTransfer.count({
            where: { fromWarehouseId: { in: warehouseIds } },
          }),
          this.prisma.stockTransfer.count({ where: { toWarehouseId: { in: warehouseIds } } }),
          this.prisma.stockOpname.count({ where: { warehouseId: { in: warehouseIds } } }),
        ])
      : [0, 0, 0, 0, 0];

    return {
      id: branch.id,
      code: branch.code,
      name: branch.name,
      group: branch.group,
      phone: branch.phone,
      email: branch.email,
      address: branch.address,
      subdistrict: branch.subdistrict,
      city: branch.city,
      province: branch.province,
      director: branch.director,
      contactPerson: branch.contactPerson,
      mobilePhone: branch.mobilePhone,
      ...this.printBrandingResponse(branch as any),
      headOfServiceId: branch.headOfServiceId,
      headOfService: branch.headOfService
        ? {
            id: branch.headOfService.id,
            name: branch.headOfService.fullName || branch.headOfService.email,
            email: branch.headOfService.email,
            phone: branch.headOfService.phone,
          }
        : null,
      isActive: branch.isActive,
      type: branch.type,
      outletLevel: branch.outletLevel ?? 1,
      operatingHours: branch.operatingHours,
      latitude: branch.latitude ?? null,
      longitude: branch.longitude ?? null,
      attendanceRadiusM: branch.attendanceRadiusM,
      intakeToken: (branch as any).intakeToken ?? null,
      intakeSlug: (branch as any).intakeSlug ?? null,
      intakePath: (branch as any).intakeSlug ? `/r/${(branch as any).intakeSlug}` : null,
      linkedCustomer: branch.linkedCustomers?.[0] ?? null,
      linkedSupplier: branch.linkedSuppliers?.[0] ?? null,
      userCount: branch._count.userBranches,
      productStockCount,
      salesTransactionCount: branch._count.salesTransactions,
      serviceOrderCount: branch._count.serviceOrders,
      stockMovementCount,
      stockTransferFromCount,
      stockTransferToCount,
      stockOpnameCount,
      employeeCount: branch._count.employees,
      createdAt: branch.createdAt,
      updatedAt: branch.updatedAt,
    };
  }

  /**
   * Create new branch
   */
  async create(createBranchDto: CreateBranchDto) {
    // Generate code if not provided
    let code: string | undefined = undefined;
    if (!createBranchDto.code) {
      code = await this.generateCode();
    } else {
      // Check code uniqueness
      const existing = await this.prisma.branch.findFirst({
        where: { code: createBranchDto.code, deletedAt: null },
      });

      if (existing) {
        throw new ConflictException('Branch code already exists');
      }
      code = createBranchDto.code;
    }

    // Check name uniqueness
    const existingName = await this.prisma.branch.findFirst({
      where: {
        name: createBranchDto.name,
        isActive: true,
        deletedAt: null,
      },
    });

    if (existingName) {
      throw new ConflictException('Branch name must be unique');
    }

    // Verify headOfServiceId exists and has HS role
    if (createBranchDto.headOfServiceId) {
      const headOfService = await this.prisma.user.findFirst({
        where: { id: createBranchDto.headOfServiceId, deletedAt: null },
        include: {
          userBranches: {
            include: {
              role: true,
            },
          },
        },
      });

      if (!headOfService) {
        throw new NotFoundException('Head of Service user not found');
      }

      const hasHSRole = headOfService.userBranches.some((ur) => ur.role.code === 'HS');
      if (!hasHSRole) {
        throw new BadRequestException('Selected user must have HS (Head of Store) role');
      }
    }

    const branchType = createBranchDto.type ?? 'SALES';
    let intakeToken: string | null = null;
    let intakeSlug: string | null = null;
    if (branchType !== 'NON_SALES') {
      [intakeToken, intakeSlug] = await Promise.all([
        this.generateUniqueIntakeToken(),
        this.generateUniqueIntakeSlug(createBranchDto.name),
      ]);
    }

    const branch = await this.prisma.branch.create({
      data: {
        code,
        name: createBranchDto.name,
        type: branchType,
        outletLevel: createBranchDto.outletLevel ?? 1,
        intakeToken,
        intakeSlug,
        group: createBranchDto.group || null,
        phone: createBranchDto.phone || null,
        email: createBranchDto.email || null,
        address: createBranchDto.address || null,
        subdistrict: createBranchDto.subdistrict
          ? normalizeWilayahPart(createBranchDto.subdistrict, 'district') || null
          : null,
        city: createBranchDto.city
          ? normalizeWilayahPart(createBranchDto.city, 'city') || null
          : null,
        province: createBranchDto.province
          ? normalizeWilayahPart(createBranchDto.province, 'province') || null
          : null,
        director: createBranchDto.director || null,
        contactPerson: createBranchDto.contactPerson || null,
        mobilePhone: createBranchDto.mobilePhone || null,
        printHeaderTitle: createBranchDto.printHeaderTitle || null,
        printHeaderSubtitle: createBranchDto.printHeaderSubtitle || null,
        headOfServiceId: createBranchDto.headOfServiceId,
        isActive: createBranchDto.isActive !== undefined ? createBranchDto.isActive : true,
        latitude: createBranchDto.latitude ?? null,
        longitude: createBranchDto.longitude ?? null,
        ...(createBranchDto.attendanceRadiusM !== undefined
          ? { attendanceRadiusM: createBranchDto.attendanceRadiusM }
          : {}),
        operatingHours: createBranchDto.operatingHours
          ? (createBranchDto.operatingHours as Prisma.InputJsonValue)
          : Prisma.JsonNull,
      } as any,
      include: {
        headOfService: {
          select: {
            id: true,
            fullName: true,
            email: true,
          },
        },
      },
    });

    return {
      id: branch.id,
      code: branch.code,
      name: branch.name,
      group: branch.group,
      phone: branch.phone,
      email: branch.email,
      address: branch.address,
      subdistrict: branch.subdistrict,
      city: branch.city,
      province: branch.province,
      director: branch.director,
      contactPerson: branch.contactPerson,
      mobilePhone: branch.mobilePhone,
      ...this.printBrandingResponse(branch as any),
      headOfServiceId: branch.headOfServiceId,
      headOfService: branch.headOfService
        ? {
            id: branch.headOfService.id,
            name: branch.headOfService.fullName || branch.headOfService.email,
            email: branch.headOfService.email,
          }
        : null,
      isActive: branch.isActive,
      type: branch.type,
      outletLevel: branch.outletLevel ?? 1,
      operatingHours: branch.operatingHours,
      latitude: branch.latitude ?? null,
      longitude: branch.longitude ?? null,
      attendanceRadiusM: branch.attendanceRadiusM,
      intakeToken: branch.intakeToken,
      intakeSlug: branch.intakeSlug,
      intakePath: branch.intakeSlug ? `/r/${branch.intakeSlug}` : null,
      createdAt: branch.createdAt,
      updatedAt: branch.updatedAt,
    };
  }

  /**
   * Update branch
   */
  async update(id: string, updateBranchDto: UpdateBranchDto) {
    const branch = await this.prisma.branch.findFirst({
      where: { id, deletedAt: null },
    });

    if (!branch) {
      throw new NotFoundException('Branch not found');
    }

    // Check code uniqueness if updating code
    if (updateBranchDto.code && updateBranchDto.code !== branch.code) {
      const existing = await this.prisma.branch.findFirst({
        where: { code: updateBranchDto.code, deletedAt: null },
      });

      if (existing) {
        throw new ConflictException('Branch code already exists');
      }
    }

    // Check name uniqueness if updating name
    if (updateBranchDto.name && updateBranchDto.name !== branch.name) {
      const existingName = await this.prisma.branch.findFirst({
        where: {
          name: updateBranchDto.name,
          isActive: true,
          deletedAt: null,
          id: { not: id },
        },
      });

      if (existingName) {
        throw new ConflictException('Branch name must be unique');
      }
    }

    // Verify headOfServiceId exists and has HS role
    if (updateBranchDto.headOfServiceId) {
      const headOfService = await this.prisma.user.findFirst({
        where: { id: updateBranchDto.headOfServiceId, deletedAt: null },
        include: {
          userBranches: {
            include: {
              role: true,
            },
          },
        },
      });

      if (!headOfService) {
        throw new NotFoundException('Head of Service user not found');
      }

      const hasHSRole = headOfService.userBranches.some((ur) => ur.role.code === 'HS');
      if (!hasHSRole) {
        throw new BadRequestException('Selected user must have HS (Head of Store) role');
      }
    }

    const updateData: any = {};

    const currentType = (branch as any).type ?? 'SALES';
    if (updateBranchDto.type !== undefined) {
      if (updateBranchDto.type !== currentType) {
        if (updateBranchDto.type === 'NON_SALES') {
          const [salesCount, serviceCount, warehouseCount] = await Promise.all([
            this.prisma.salesTransaction.count({ where: { branchId: id } }),
            this.prisma.serviceOrder.count({ where: { branchId: id } }),
            this.prisma.warehouse.count({ where: { outletId: id } }),
          ]);
          if (salesCount > 0 || serviceCount > 0) {
            throw new BadRequestException(
              'Cabang yang sudah memiliki transaksi penjualan/servis tidak dapat diubah ke Non-Sales',
            );
          }
          if (warehouseCount > 0) {
            throw new BadRequestException(
              'Cabang yang masih memiliki gudang tidak dapat diubah ke Non-Sales',
            );
          }
        } else if (updateBranchDto.type === 'SALES') {
          if (!branch.intakeToken) {
            updateData.intakeToken = await this.generateUniqueIntakeToken();
          }
          if (!branch.intakeSlug) {
            updateData.intakeSlug = await this.generateUniqueIntakeSlug(
              updateBranchDto.name ?? branch.name,
            );
          }
        }
      }
      updateData.type = updateBranchDto.type;
    }

    if (updateBranchDto.code !== undefined) {
      updateData.code = updateBranchDto.code;
    }
    if (updateBranchDto.name !== undefined) {
      updateData.name = updateBranchDto.name;
    }
    if (updateBranchDto.group !== undefined) {
      updateData.group = updateBranchDto.group || null;
    }
    if (updateBranchDto.phone !== undefined) {
      updateData.phone = updateBranchDto.phone || null;
    }
    if (updateBranchDto.email !== undefined) {
      updateData.email = updateBranchDto.email || null;
    }
    if (updateBranchDto.address !== undefined) {
      updateData.address = updateBranchDto.address || null;
    }
    if (updateBranchDto.subdistrict !== undefined) {
      updateData.subdistrict = updateBranchDto.subdistrict
        ? normalizeWilayahPart(updateBranchDto.subdistrict, 'district') || null
        : null;
    }
    if (updateBranchDto.city !== undefined) {
      updateData.city = updateBranchDto.city
        ? normalizeWilayahPart(updateBranchDto.city, 'city') || null
        : null;
    }
    if (updateBranchDto.province !== undefined) {
      updateData.province = updateBranchDto.province
        ? normalizeWilayahPart(updateBranchDto.province, 'province') || null
        : null;
    }
    if (updateBranchDto.director !== undefined) {
      updateData.director = updateBranchDto.director || null;
    }
    if (updateBranchDto.contactPerson !== undefined) {
      updateData.contactPerson = updateBranchDto.contactPerson || null;
    }
    if (updateBranchDto.mobilePhone !== undefined) {
      updateData.mobilePhone = updateBranchDto.mobilePhone || null;
    }
    if (updateBranchDto.printHeaderTitle !== undefined) {
      updateData.printHeaderTitle = updateBranchDto.printHeaderTitle || null;
    }
    if (updateBranchDto.printHeaderSubtitle !== undefined) {
      updateData.printHeaderSubtitle = updateBranchDto.printHeaderSubtitle || null;
    }
    if (updateBranchDto.headOfServiceId !== undefined) {
      updateData.headOfServiceId = updateBranchDto.headOfServiceId || null;
    }
    if (updateBranchDto.isActive !== undefined) {
      updateData.isActive = updateBranchDto.isActive;
    }
    if (updateBranchDto.latitude !== undefined) {
      updateData.latitude = updateBranchDto.latitude;
    }
    if (updateBranchDto.longitude !== undefined) {
      updateData.longitude = updateBranchDto.longitude;
    }
    if (updateBranchDto.attendanceRadiusM !== undefined) {
      updateData.attendanceRadiusM = updateBranchDto.attendanceRadiusM;
    }
    if (updateBranchDto.outletLevel !== undefined) {
      updateData.outletLevel = updateBranchDto.outletLevel;
    }
    if (updateBranchDto.operatingHours !== undefined) {
      updateData.operatingHours = updateBranchDto.operatingHours
        ? (updateBranchDto.operatingHours as Prisma.InputJsonValue)
        : Prisma.JsonNull;
    }

    const updated = await this.prisma.branch.update({
      where: { id },
      data: updateData,
      include: {
        headOfService: {
          select: {
            id: true,
            fullName: true,
            email: true,
          },
        },
      },
    });

    return {
      id: updated.id,
      code: updated.code,
      name: updated.name,
      group: updated.group,
      phone: updated.phone,
      email: updated.email,
      address: updated.address,
      subdistrict: updated.subdistrict,
      city: updated.city,
      province: updated.province,
      director: updated.director,
      contactPerson: updated.contactPerson,
      mobilePhone: updated.mobilePhone,
      ...this.printBrandingResponse(updated as any),
      headOfServiceId: updated.headOfServiceId,
      headOfService: updated.headOfService
        ? {
            id: updated.headOfService.id,
            name: updated.headOfService.fullName || updated.headOfService.email,
            email: updated.headOfService.email,
          }
        : null,
      isActive: updated.isActive,
      type: updated.type,
      outletLevel: updated.outletLevel ?? 1,
      operatingHours: updated.operatingHours,
      latitude: updated.latitude ?? null,
      longitude: updated.longitude ?? null,
      attendanceRadiusM: updated.attendanceRadiusM,
      intakeToken: (updated as any).intakeToken ?? null,
      intakeSlug: (updated as any).intakeSlug ?? null,
      intakePath: (updated as any).intakeSlug ? `/r/${(updated as any).intakeSlug}` : null,
      createdAt: updated.createdAt,
      updatedAt: updated.updatedAt,
    };
  }

  /**
   * Upload/replace the outlet's SR faktur logo (PNG/JPEG, max 2MB).
   * Raw path is stored internally only; clients get a signed contentUrl.
   */
  async uploadPrintLogo(
    id: string,
    file: {
      originalname?: string;
      mimetype: string;
      size?: number;
      buffer: Buffer;
    },
  ) {
    const branch = await this.prisma.branch.findUnique({ where: { id } });
    if (!branch || (branch as any).deletedAt) {
      throw new NotFoundException('Branch not found');
    }
    if (!file || !file.buffer) {
      throw new BadRequestException('Logo file is required');
    }
    if ((file.size ?? file.buffer.length) > PRINT_LOGO_MAX_BYTES) {
      throw new BadRequestException('Logo file must be 2MB or smaller');
    }
    const ext = PRINT_LOGO_EXTENSIONS[file.mimetype];
    if (!ext) {
      throw new BadRequestException('Logo must be PNG or JPEG');
    }
    assertFileMagic(file.buffer, file.mimetype, file.originalname || 'logo');

    const filename = `${id}-${Date.now()}-${Math.floor(Math.random() * 1e6)}.${ext}`;
    const storedPath = this.storageService.save(
      'branch-logos',
      filename,
      file.buffer,
    );
    const oldPath = (branch as any).printLogoPath as string | null | undefined;

    const updated = await this.prisma.branch.update({
      where: { id },
      data: { printLogoPath: storedPath } as any,
    });

    if (oldPath && oldPath !== storedPath) {
      try {
        this.storageService.remove(oldPath);
      } catch {
        // best-effort cleanup
      }
    }

    const updatedBranch = updated as any;
    return {
      id: updatedBranch.id ?? id,
      ...this.printBrandingResponse({
        ...updatedBranch,
        id: updatedBranch.id ?? id,
      }),
    };
  }

  /** Remove the outlet's SR faktur logo (falls back to default logo on print). */
  async deletePrintLogo(id: string) {
    const branch = await this.prisma.branch.findUnique({ where: { id } });
    if (!branch || (branch as any).deletedAt) {
      throw new NotFoundException('Branch not found');
    }

    const oldPath = (branch as any).printLogoPath as string | null | undefined;
    const updated = await this.prisma.branch.update({
      where: { id },
      data: { printLogoPath: null } as any,
    });

    if (oldPath) {
      try {
        this.storageService.remove(oldPath);
      } catch {
        // best-effort cleanup
      }
    }

    const updatedBranch = updated as any;
    return {
      id: updatedBranch.id ?? id,
      ...this.printBrandingResponse({
        ...updatedBranch,
        id: updatedBranch.id ?? id,
      }),
    };
  }

  /**
   * Link internal customer/supplier to a branch, or auto-create outlet entities.
   */
  async linkInternalEntities(id: string, dto: LinkInternalEntitiesDto) {
    const branch = await this.prisma.branch.findUnique({ where: { id } });
    if (!branch || branch.deletedAt) {
      throw new NotFoundException('Branch not found');
    }

    return this.prisma.$transaction(async (tx) => {
      let linkedCustomer:
        | { id: string; customerCode: string; name: string }
        | null
        | undefined;

      if (dto.autoCreateCustomer === true) {
        const existing = await tx.customer.findFirst({
          where: { linkedBranchId: branch.id },
          select: { id: true, customerCode: true, name: true },
        });
        if (existing) {
          linkedCustomer = existing;
        } else {
          const baseCode = `OUT-${branch.code}`;
          const byCode = await tx.customer.findFirst({
            where: { customerCode: baseCode, deletedAt: null },
            select: {
              id: true,
              customerCode: true,
              name: true,
              linkedBranchId: true,
            },
          });
          if (
            byCode &&
            (!byCode.linkedBranchId || byCode.linkedBranchId === branch.id)
          ) {
            linkedCustomer = await tx.customer.update({
              where: { id: byCode.id },
              data: {
                linkedBranchId: branch.id,
                isActive: true,
                deletedAt: null,
              },
              select: { id: true, customerCode: true, name: true },
            });
          } else {
            const customerCode =
              byCode && byCode.linkedBranchId !== branch.id
                ? `${baseCode}-${branch.id.slice(0, 6).toUpperCase()}`
                : baseCode;
            linkedCustomer = await tx.customer.create({
              data: {
                name: branch.name,
                customerCode,
                phone: branch.phone || '-',
                linkedBranchId: branch.id,
                isActive: true,
              },
              select: { id: true, customerCode: true, name: true },
            });
          }
        }
      } else if (dto.customerId !== undefined) {
        if (dto.customerId === null) {
          await tx.customer.updateMany({
            where: { linkedBranchId: branch.id },
            data: { linkedBranchId: null },
          });
          linkedCustomer = null;
        } else {
          const customer = await tx.customer.findUnique({
            where: { id: dto.customerId },
            select: {
              id: true,
              customerCode: true,
              name: true,
              linkedBranchId: true,
              deletedAt: true,
            },
          });
          if (!customer || customer.deletedAt) {
            throw new NotFoundException('Customer not found');
          }
          if (
            customer.linkedBranchId &&
            customer.linkedBranchId !== branch.id
          ) {
            throw new ConflictException(
              'Customer is already linked to another branch',
            );
          }
          await tx.customer.updateMany({
            where: { linkedBranchId: branch.id, id: { not: customer.id } },
            data: { linkedBranchId: null },
          });
          await tx.customer.update({
            where: { id: customer.id },
            data: { linkedBranchId: branch.id },
          });
          linkedCustomer = {
            id: customer.id,
            customerCode: customer.customerCode,
            name: customer.name,
          };
        }
      } else {
        linkedCustomer =
          (await tx.customer.findFirst({
            where: { linkedBranchId: branch.id },
            select: { id: true, customerCode: true, name: true },
          })) ?? null;
      }

      let linkedSupplier:
        | { id: string; supplierCode: string; name: string }
        | null
        | undefined;

      if (dto.autoCreateSupplier === true) {
        const existing = await tx.supplier.findFirst({
          where: { linkedBranchId: branch.id },
          select: { id: true, supplierCode: true, name: true },
        });
        if (existing) {
          linkedSupplier = existing;
        } else {
          const baseCode = `SUP-OUT-${branch.code}`;
          const byCode = await tx.supplier.findFirst({
            where: { supplierCode: baseCode, deletedAt: null },
            select: {
              id: true,
              supplierCode: true,
              name: true,
              linkedBranchId: true,
            },
          });
          if (
            byCode &&
            (!byCode.linkedBranchId || byCode.linkedBranchId === branch.id)
          ) {
            linkedSupplier = await tx.supplier.update({
              where: { id: byCode.id },
              data: {
                linkedBranchId: branch.id,
                isActive: true,
                deletedAt: null,
              },
              select: { id: true, supplierCode: true, name: true },
            });
          } else {
            const supplierCode =
              byCode && byCode.linkedBranchId !== branch.id
                ? `${baseCode}-${branch.id.slice(0, 6).toUpperCase()}`
                : baseCode;
            linkedSupplier = await tx.supplier.create({
              data: {
                name: branch.name,
                supplierCode,
                phone: branch.phone || '-',
                linkedBranchId: branch.id,
                isActive: true,
              },
              select: { id: true, supplierCode: true, name: true },
            });
          }
        }
      } else if (dto.supplierId !== undefined) {
        if (dto.supplierId === null) {
          await tx.supplier.updateMany({
            where: { linkedBranchId: branch.id },
            data: { linkedBranchId: null },
          });
          linkedSupplier = null;
        } else {
          const supplier = await tx.supplier.findUnique({
            where: { id: dto.supplierId },
            select: {
              id: true,
              supplierCode: true,
              name: true,
              linkedBranchId: true,
              deletedAt: true,
            },
          });
          if (!supplier || supplier.deletedAt) {
            throw new NotFoundException('Supplier not found');
          }
          if (
            supplier.linkedBranchId &&
            supplier.linkedBranchId !== branch.id
          ) {
            throw new ConflictException(
              'Supplier is already linked to another branch',
            );
          }
          await tx.supplier.updateMany({
            where: { linkedBranchId: branch.id, id: { not: supplier.id } },
            data: { linkedBranchId: null },
          });
          await tx.supplier.update({
            where: { id: supplier.id },
            data: { linkedBranchId: branch.id },
          });
          linkedSupplier = {
            id: supplier.id,
            supplierCode: supplier.supplierCode,
            name: supplier.name,
          };
        }
      } else {
        linkedSupplier =
          (await tx.supplier.findFirst({
            where: { linkedBranchId: branch.id },
            select: { id: true, supplierCode: true, name: true },
          })) ?? null;
      }

      return {
        branchId: branch.id,
        linkedCustomer: linkedCustomer ?? null,
        linkedSupplier: linkedSupplier ?? null,
      };
    });
  }

  /**
   * Get detailed statistics for a branch
   */
  async getDetailedStats(id: string) {
    const branch = await this.prisma.branch.findUnique({
      where: { id },
    });

    if (!branch) {
      throw new NotFoundException('Branch not found');
    }

    const outletWarehouses = await this.prisma.warehouse.findMany({
      where: { outletId: id },
      select: { id: true },
    });
    const warehouseIds = outletWarehouses.map((warehouse) => warehouse.id);

    // Total stock quantity (sum of quantityAvailable - quantityReserved)
    const stockAggregation = await this.prisma.productStock.aggregate({
      where: { warehouseId: { in: warehouseIds } },
      _sum: {
        quantityAvailable: true,
        quantityReserved: true,
        quantityDamaged: true,
      },
      _count: {
        id: true,
      },
    });

    const totalStockQuantity =
      (stockAggregation._sum.quantityAvailable?.toNumber() || 0) -
      (stockAggregation._sum.quantityReserved?.toNumber() || 0);
    const totalAvailableStock = stockAggregation._sum.quantityAvailable?.toNumber() || 0;
    const totalReservedStock = stockAggregation._sum.quantityReserved?.toNumber() || 0;
    const totalDamagedStock = stockAggregation._sum.quantityDamaged?.toNumber() || 0;
    const totalProductStockRecords = stockAggregation._count.id || 0;

    // Sales transactions statistics
    const salesStats = await this.prisma.salesTransaction.aggregate({
      where: { branchId: id },
      _count: {
        id: true,
      },
      _sum: {
        total: true,
        subtotal: true,
        discountAmount: true,
        taxAmount: true,
      },
    });

    const completedSalesStats = await this.prisma.salesTransaction.aggregate({
      where: {
        branchId: id,
        status: 'completed',
      },
      _count: {
        id: true,
      },
      _sum: {
        total: true,
      },
    });

    // Service orders statistics
    const serviceStats = await this.prisma.serviceOrder.aggregate({
      where: { branchId: id },
      _count: {
        id: true,
      },
      _sum: {
        totalPrice: true,
        laborCost: true,
        partsCost: true,
        discountAmount: true,
        taxAmount: true,
      },
    });

    const completedServiceStats = await this.prisma.serviceOrder.aggregate({
      where: {
        branchId: id,
        status: { in: ['completed', 'delivered'] },
      },
      _count: {
        id: true,
      },
      _sum: {
        totalPrice: true,
      },
    });

    // Stock movements count
    const stockMovementCount = await this.prisma.stockMovement.count({
      where: { warehouseId: { in: warehouseIds } },
    });

    // Stock transfers (from and to)
    const stockTransferFromCount = await this.prisma.stockTransfer.count({
      where: { fromWarehouseId: { in: warehouseIds } },
    });

    const stockTransferToCount = await this.prisma.stockTransfer.count({
      where: { toWarehouseId: { in: warehouseIds } },
    });

    // Stock opnames count
    const stockOpnameCount = await this.prisma.stockOpname.count({
      where: { warehouseId: { in: warehouseIds } },
    });

    // Employees count
    const employeeCount = await this.prisma.employee.count({
      where: { branchId: id },
    });

    // User roles count
    const userRoleCount = await this.prisma.userBranch.count({
      where: { branchId: id },
    });

    return {
      stock: {
        totalQuantity: totalStockQuantity,
        totalAvailable: totalAvailableStock,
        totalReserved: totalReservedStock,
        totalDamaged: totalDamagedStock,
        productStockRecords: totalProductStockRecords,
      },
      sales: {
        totalTransactions: salesStats._count.id || 0,
        completedTransactions: completedSalesStats._count.id || 0,
        totalRevenue: salesStats._sum.total?.toNumber() || 0,
        completedRevenue: completedSalesStats._sum.total?.toNumber() || 0,
        totalSubtotal: salesStats._sum.subtotal?.toNumber() || 0,
        totalDiscount: salesStats._sum.discountAmount?.toNumber() || 0,
        totalTax: salesStats._sum.taxAmount?.toNumber() || 0,
      },
      service: {
        totalOrders: serviceStats._count.id || 0,
        completedOrders: completedServiceStats._count.id || 0,
        totalRevenue: serviceStats._sum.totalPrice?.toNumber() || 0,
        completedRevenue: completedServiceStats._sum.totalPrice?.toNumber() || 0,
        totalLaborCost: serviceStats._sum.laborCost?.toNumber() || 0,
        totalPartsCost: serviceStats._sum.partsCost?.toNumber() || 0,
        totalDiscount: serviceStats._sum.discountAmount?.toNumber() || 0,
        totalTax: serviceStats._sum.taxAmount?.toNumber() || 0,
      },
      inventory: {
        stockMovements: stockMovementCount,
        stockTransfersFrom: stockTransferFromCount,
        stockTransfersTo: stockTransferToCount,
        stockOpnames: stockOpnameCount,
      },
      users: {
        userBranches: userRoleCount,
        employees: employeeCount,
      },
    };
  }

  /**
   * Get users with HS (Head of Service) role
   * Used for dropdown selection in branch form
   */
  async getHSUsers() {
    const hsUsers = await this.prisma.user.findMany({
      where: {
        userBranches: {
          some: {
            role: {
              code: 'HS',
            },
          },
        },
        deletedAt: null, // Only active users
      },
      select: {
        id: true,
        fullName: true,
        email: true,
        phone: true,
      },
      orderBy: {
        fullName: 'asc',
      },
    });

    return hsUsers.map((user) => ({
      id: user.id,
      name: user.fullName || user.email, // Use fullName or fallback to email
      email: user.email,
      phone: user.phone || undefined,
    }));
  }

  /**
   * Delete branch (soft delete)
   */
  async delete(id: string) {
    const branch = await this.prisma.branch.findFirst({
      where: { id, deletedAt: null },
      include: {
        _count: {
          select: {
            userBranches: true,
            salesTransactions: true,
            serviceOrders: true,
          },
        },
      },
    });

    if (!branch) {
      throw new NotFoundException('Branch not found');
    }

    // ProductStock.branchId is dead (NULL); resolve outlet stock via warehouse.outletId.
    const productStockDelegate = (this.prisma as any).productStock;
    const productStockCount =
      typeof productStockDelegate?.count === 'function'
        ? await productStockDelegate.count({ where: { warehouse: { outletId: id } } })
        : 0;

    // Check if has related data
    const hasRelatedData =
      branch._count.userBranches > 0 ||
      productStockCount > 0 ||
      branch._count.salesTransactions > 0 ||
      branch._count.serviceOrders > 0;

    if (hasRelatedData) {
      throw new BadRequestException(
        'Cannot delete branch with existing users, stock, transactions, or service orders. Please reassign or remove related data first.',
      );
    }

    // Soft delete (set isActive to false and stamp deletedAt)
    return this.prisma.branch.update({
      where: { id },
      data: { isActive: false, deletedAt: new Date() },
    });
  }
}

