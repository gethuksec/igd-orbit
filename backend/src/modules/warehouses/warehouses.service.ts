import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ConflictException,
} from '@nestjs/common';
import { PrismaService } from '../../shared/services';
import { CreateWarehouseDto, UpdateWarehouseDto, ListWarehousesDto } from './dto';
import { normalizeWarehouseIdentity } from './warehouse-rules';
import { Prisma } from '@prisma/client';
import { randomBytes } from 'crypto';
import { FREEZE_BLOCKED_STATUSES } from '../inventory/opname-freeze.guard';

/**
 * Warehouses Service
 * Handles warehouse management operations (D2 — outlet-owned warehouses)
 */
@Injectable()
export class WarehousesService {
  constructor(private prisma: PrismaService) {}

  /**
   * Generate unique warehouse code
   * Format: WH-{random}
   * @returns Generated code string
   */
  async generateCode(): Promise<string> {
    let code: string;
    let isUnique = false;
    let attempts = 0;
    const maxAttempts = 10;

    while (!isUnique && attempts < maxAttempts) {
      const random = randomBytes(4).toString('hex').toUpperCase();
      code = `WH-${random}`;

      const existing = await this.prisma.warehouse.findUnique({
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

  private outletSelect = {
    id: true,
    code: true,
    name: true,
  } as const;

  /**
   * Find all warehouses with search and pagination
   * @param query - Query parameters
   * @returns Paginated list of warehouses (with outlet info)
   */
  async findAll(query: ListWarehousesDto) {
    const { page = 1, limit = 20, search, includeInactive, status, outletId, type, scope } = query;

    const pageNum = typeof page === 'string' ? parseInt(page, 10) : page || 1;
    const limitNum = typeof limit === 'string' ? parseInt(limit, 10) : limit || 20;

    const skip = (pageNum - 1) * limitNum;
    const where: Prisma.WarehouseWhereInput = {};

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
      where.OR = [
        { name: { contains: search, mode: 'insensitive' } },
        { code: { contains: search, mode: 'insensitive' } },
        { city: { contains: search, mode: 'insensitive' } },
      ];
    }

    // Outlet filter
    if (outletId) {
      where.outletId = outletId;
    }

    if (type) {
      where.type = type;
    }

    if (scope) {
      where.scope = scope;
    }

    const [data, total] = await Promise.all([
      this.prisma.warehouse.findMany({
        where,
        skip,
        take: limitNum,
        orderBy: { name: 'asc' },
        include: { outlet: { select: this.outletSelect } },
      }),
      this.prisma.warehouse.count({ where }),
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
   * Find active warehouses (flat list for POS/Smart Repair dropdowns — D2)
   * @param outletId - Optional filter by parent outlet
   * @param includeSystem - Explicitly include the centralized BAD warehouse
   */
  async findActive(outletId?: string, includeSystem = false) {
    const where: Prisma.WarehouseWhereInput = { isActive: true };

    if (outletId) {
      where.outletId = outletId;
      where.scope = 'OUTLET';
    } else if (!includeSystem) {
      // Normal outlet selectors must not silently include Central Bad Stock.
      where.scope = 'OUTLET';
    }

    const list = await this.prisma.warehouse.findMany({
      where,
      select: { id: true, code: true, name: true, outletId: true, type: true, scope: true },
      orderBy: { name: 'asc' },
    });
    // IGDERP-259: flag warehouses locked by an unresolved FREEZE session
    // (draft/counting/completed-pending-approval). OPEN sessions never freeze,
    // so parallel same-warehouse sessions stay selectable.
    const frozen =
      list.length > 0
        ? await this.prisma.stockOpname.findMany({
            where: {
              warehouseId: { in: list.map((w: any) => w.id) },
              opnameType: 'FREEZE',
              status: { in: FREEZE_BLOCKED_STATUSES },
            },
            select: { warehouseId: true, opnameNumber: true, code: true },
          })
        : [];
    const frozenByWarehouse = new Map(frozen.map((f: any) => [f.warehouseId, f.opnameNumber ?? f.code ?? '']));
    return list.map((w: any) => ({
      ...w,
      hasActiveOpname: frozenByWarehouse.has(w.id),
      activeOpnameNumber: frozenByWarehouse.get(w.id) ?? null,
    }));
  }

  /**
   * Find warehouse by ID
   * @param id - Warehouse ID
   * @returns Warehouse detail (with outlet info)
   */
  async findById(id: string) {
    const warehouse = await this.prisma.warehouse.findUnique({
      where: { id },
      include: { outlet: { select: this.outletSelect } },
    });

    if (!warehouse) {
      throw new NotFoundException('Warehouse not found');
    }

    return warehouse;
  }

  /**
   * Create new warehouse
   * @param dto - Warehouse creation data
   * @returns Created warehouse
   */
  async create(dto: CreateWarehouseDto) {
    const identity = normalizeWarehouseIdentity(dto);

    // Verify outlet exists only for outlet-owned GOOD warehouses.
    if (identity.outletId) {
      const outlet = await this.prisma.branch.findUnique({
        where: { id: identity.outletId },
      });
      if (!outlet) {
        throw new NotFoundException('Outlet not found');
      }
    }

    if (identity.scope === 'SYSTEM') {
      const existingSystem = await this.prisma.warehouse.findFirst({
        where: { type: identity.type, scope: 'SYSTEM', isActive: true },
      });
      if (existingSystem) {
        throw new ConflictException(
          identity.type === 'BAD'
            ? 'The active Central Bad Stock warehouse already exists'
            : 'The active Central Good Stock warehouse already exists',
        );
      }
    }

    // Generate code if not provided
    let code = dto.code;
    if (!code) {
      code = await this.generateCode();
    } else {
      const existing = await this.prisma.warehouse.findUnique({
        where: { code },
      });
      if (existing) {
        throw new ConflictException('Warehouse code already exists');
      }
    }

    // Check name uniqueness (among active warehouses)
    const existingName = await this.prisma.warehouse.findFirst({
      where: {
        name: dto.name,
        isActive: true,
      },
    });

    if (existingName) {
      throw new ConflictException('Warehouse name must be unique');
    }

    return this.prisma.warehouse.create({
      data: {
        code,
        name: dto.name,
        type: identity.type,
        scope: identity.scope,
        outletId: identity.outletId,
        city: dto.city,
        address: dto.address,
        phone: dto.phone,
        email: dto.email,
        contactPerson: dto.contactPerson,
        mobilePhone: dto.mobilePhone,
        isActive: dto.isActive !== false,
      },
    });
  }

  /**
   * Update warehouse
   * @param id - Warehouse ID
   * @param dto - Warehouse update data
   * @returns Updated warehouse
   */
  async update(id: string, dto: UpdateWarehouseDto) {
    const warehouse = await this.prisma.warehouse.findUnique({
      where: { id },
    });

    if (!warehouse) {
      throw new NotFoundException('Warehouse not found');
    }

    const identity = normalizeWarehouseIdentity({
      type: dto.type ?? warehouse.type,
      scope: dto.scope ?? warehouse.scope,
      outletId: dto.outletId !== undefined ? dto.outletId : warehouse.outletId,
    });

    if (identity.outletId && identity.outletId !== warehouse.outletId) {
      const outlet = await this.prisma.branch.findUnique({
        where: { id: identity.outletId },
      });
      if (!outlet) {
        throw new NotFoundException('Outlet not found');
      }
    }

    if (
      warehouse.scope === 'SYSTEM' &&
      warehouse.isActive &&
      dto.isActive === false
    ) {
      throw new BadRequestException(
        warehouse.type === 'BAD'
          ? 'Central Bad Stock cannot be deactivated while it is the active system BAD warehouse'
          : 'Central Good Stock cannot be deactivated while it is the active system GOOD warehouse',
      );
    }

    // D8 — deactivating a warehouse that is referenced by stock/movements/transactions
    // is blocked with the same rule as delete (soft-deactivate must not hide a live warehouse)
    if (dto.isActive === false && warehouse.isActive === true) {
      await this.assertNoReferences(id);
    }

    if (
      identity.scope === 'SYSTEM' &&
      warehouse.isActive
    ) {
      const existingSystem = await this.prisma.warehouse.findFirst({
        where: {
          type: identity.type,
          scope: 'SYSTEM',
          isActive: true,
          id: { not: id },
        },
      });
      if (existingSystem) {
        throw new ConflictException(
          identity.type === 'BAD'
            ? 'The active Central Bad Stock warehouse already exists'
            : 'The active Central Good Stock warehouse already exists',
        );
      }
    }

    if (dto.name && dto.name !== warehouse.name) {
      const existingName = await this.prisma.warehouse.findFirst({
        where: {
          name: dto.name,
          isActive: true,
          id: { not: id },
        },
      });

      if (existingName) {
        throw new ConflictException('Warehouse name must be unique');
      }
    }

    if (dto.code && dto.code !== warehouse.code) {
      const existing = await this.prisma.warehouse.findUnique({
        where: { code: dto.code },
      });
      if (existing) {
        throw new ConflictException('Warehouse code already exists');
      }
    }

    const updateData: Prisma.WarehouseUpdateInput = {
      type: identity.type,
      scope: identity.scope,
      outlet:
        identity.outletId === null
          ? { disconnect: true }
          : { connect: { id: identity.outletId } },
    };

    if (dto.name !== undefined) updateData.name = dto.name;
    if (dto.code !== undefined) updateData.code = dto.code;
    if (dto.city !== undefined) updateData.city = dto.city;
    if (dto.address !== undefined) updateData.address = dto.address;
    if (dto.phone !== undefined) updateData.phone = dto.phone;
    if (dto.email !== undefined) updateData.email = dto.email;
    if (dto.contactPerson !== undefined) updateData.contactPerson = dto.contactPerson;
    if (dto.mobilePhone !== undefined) updateData.mobilePhone = dto.mobilePhone;
    if (dto.isActive !== undefined) updateData.isActive = dto.isActive;

    return this.prisma.warehouse.update({
      where: { id },
      data: updateData,
    });
  }

  /**
   * Soft delete warehouse
   * @param id - Warehouse ID
   */
  async delete(id: string): Promise<void> {
    const warehouse = await this.prisma.warehouse.findUnique({
      where: { id },
    });

    if (!warehouse) {
      throw new NotFoundException('Warehouse not found');
    }

    if (warehouse.type === 'BAD' && warehouse.isActive) {
      throw new BadRequestException(
        'Central Bad Stock cannot be deactivated while it is the active system BAD warehouse',
      );
    }

    await this.assertNoReferences(id);

    await this.prisma.warehouse.update({
      where: { id },
      data: {
        isActive: false,
      },
    });
  }

  /**
   * D8 — Warehouse ↔ stock delete guard.
   * A warehouse referenced by stock, movements, transfers, opname, stock in/out,
   * sales transactions, or service orders must NOT be deleted or deactivated.
   * The error message lists every blocking reference so the UI can surface it verbatim.
   */
  private async assertNoReferences(id: string): Promise<void> {
    const [
      stockCount,
      movementCount,
      transferFromCount,
      transferToCount,
      opnameCount,
      stockInCount,
      stockOutCount,
      txCount,
      soCount,
    ] = await Promise.all([
      this.prisma.productStock.count({ where: { warehouseId: id } }),
      this.prisma.stockMovement.count({ where: { warehouseId: id } }),
      this.prisma.stockTransfer.count({ where: { fromWarehouseId: id } }),
      this.prisma.stockTransfer.count({ where: { toWarehouseId: id } }),
      this.prisma.stockOpname.count({ where: { warehouseId: id } }),
      this.prisma.stockIn.count({ where: { warehouseId: id } }),
      this.prisma.stockOut.count({ where: { warehouseId: id } }),
      this.prisma.salesTransaction.count({ where: { warehouseId: id } }),
      this.prisma.serviceOrder.count({ where: { warehouseId: id } }),
    ]);

    const blocking: string[] = [];
    if (stockCount > 0) blocking.push(`${stockCount} stok produk`);
    if (movementCount > 0) blocking.push(`${movementCount} pergerakan stok`);
    if (transferFromCount + transferToCount > 0)
      blocking.push(`${transferFromCount + transferToCount} transfer stok`);
    if (opnameCount > 0) blocking.push(`${opnameCount} stock opname`);
    if (stockInCount > 0) blocking.push(`${stockInCount} stok masuk`);
    if (stockOutCount > 0) blocking.push(`${stockOutCount} stok keluar`);
    if (txCount > 0) blocking.push(`${txCount} transaksi penjualan`);
    if (soCount > 0) blocking.push(`${soCount} service order`);

    if (blocking.length > 0) {
      throw new BadRequestException(
        `Gudang memiliki referensi dan tidak dapat dihapus: ${blocking.join(', ')}`,
      );
    }
  }

  /**
   * Ensure a SYSTEM central warehouse (IGDERP-324 R3).
   * Rak tabs exist on Central Good / Central Bad only — outlets have no racks.
   */
  private async assertCentralWarehouse(id: string) {
    const warehouse = await this.prisma.warehouse.findUnique({ where: { id } });
    if (!warehouse) {
      throw new NotFoundException('Warehouse not found');
    }
    if (warehouse.scope !== 'SYSTEM') {
      throw new BadRequestException('Rak hanya tersedia di gudang Central (SYSTEM)');
    }
    return warehouse;
  }

  /**
   * List racks of a central warehouse with category/grade names + fill.
   * Search matches code, category name, or grade name (case-insensitive).
   */
  async listRacks(warehouseId: string, search?: string) {
    await this.assertCentralWarehouse(warehouseId);
    const racks = await this.prisma.rack.findMany({
      where: { warehouseId },
      include: {
        category: { select: { name: true } },
        productGrade: { select: { name: true } },
      },
      orderBy: { code: 'asc' },
    });
    const q = (search ?? '').trim().toLowerCase();
    return racks
      .filter((r) => {
        if (!q) return true;
        return (
          r.code.toLowerCase().includes(q) ||
          (r.category?.name ?? '').toLowerCase().includes(q) ||
          (r.productGrade?.name ?? '').toLowerCase().includes(q)
        );
      })
      .map((r) => ({
        id: r.id,
        code: r.code,
        category: r.category?.name ?? null,
        grade: r.productGrade?.name ?? null,
        filled: Number(r.quantity),
        capacity: r.capacity,
      }));
  }

  /**
   * Rack contents for the Rak modal: product rows with qty + last-fill time.
   */
  async getRack(warehouseId: string, rackId: string) {
    await this.assertCentralWarehouse(warehouseId);
    const rack = await this.prisma.rack.findFirst({
      where: { id: rackId, warehouseId },
      include: {
        category: { select: { name: true } },
        productGrade: { select: { name: true } },
        stocks: {
          include: { product: { select: { id: true, name: true } } },
          orderBy: { updatedAt: 'desc' },
        },
      },
    });
    if (!rack) {
      throw new NotFoundException('Rack not found');
    }
    return {
      id: rack.id,
      code: rack.code,
      category: rack.category?.name ?? null,
      grade: rack.productGrade?.name ?? null,
      filled: Number(rack.quantity),
      capacity: rack.capacity,
      items: rack.stocks.map((s) => ({
        productId: s.productId,
        productName: s.product.name,
        quantity: Number(s.quantity),
        lastFilled: s.updatedAt,
      })),
    };
  }

  /**
   * Global rack default capacity (IGDERP-324 R3/R4). Get-or-creates the single
   * row so fresh installs work without a seed run.
   */
  async getRackDefaultCapacity() {
    const row = await this.prisma.rackSetting.upsert({
      where: { id: 'global' },
      create: { id: 'global', defaultCapacity: 30 },
      update: {},
    });
    return {
      defaultCapacity: row.defaultCapacity,
      updatedBy: row.updatedBy,
      updatedAt: row.updatedAt,
    };
  }

  /**
   * Update the global rack default capacity. New racks only — existing racks
   * keep their own capacity. Audited via updatedBy/updatedAt.
   */
  async setRackDefaultCapacity(defaultCapacity: number, userId: string) {
    if (!Number.isInteger(defaultCapacity) || defaultCapacity < 1 || defaultCapacity > 500) {
      throw new BadRequestException('Capacity must be an integer between 1 and 500');
    }
    const row = await this.prisma.rackSetting.upsert({
      where: { id: 'global' },
      create: { id: 'global', defaultCapacity, updatedBy: userId },
      update: { defaultCapacity, updatedBy: userId },
    });
    return {
      defaultCapacity: row.defaultCapacity,
      updatedBy: row.updatedBy,
      updatedAt: row.updatedAt,
    };
  }
}
