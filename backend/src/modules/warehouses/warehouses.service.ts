import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ConflictException,
} from '@nestjs/common';
import { PrismaService } from '../../shared/services';
import { CreateWarehouseDto, UpdateWarehouseDto, ListWarehousesDto } from './dto';
import { normalizeWarehouseIdentity } from './warehouse-rules';
import {
  PHYSICAL_RACK_SLOTS,
  codeMatchesSide,
  ensurePhysicalRackSlot,
  physicalRackCodeForSequence,
  rackCodeForSequence,
  rackDefaultCapacity,
  type RackSide,
} from './rack-codegen';
import { Prisma } from '@prisma/client';
import { randomBytes } from 'crypto';
import { FREEZE_BLOCKED_STATUSES } from '../inventory/opname-freeze.guard';
import { buildPerWordSearch, splitSearchWords } from '../../shared/services/search.utils';
import { normalizeWilayahPart } from '../../shared/utils/wilayah';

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

      const existing = await this.prisma.warehouse.findFirst({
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

  private outletSelect = {
    id: true,
    code: true,
    name: true,
  } as const;

  /**
   * Outlet warehouses may only come from active SALES branches; branchless
   * system warehouses (outletId null) stay visible.
   */
  private salesOutletScopeWhere(): Prisma.WarehouseWhereInput {
    return {
      OR: [
        { outletId: null },
        { outlet: { is: { type: 'SALES', isActive: true, deletedAt: null } } },
      ],
    };
  }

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
    const where: Prisma.WarehouseWhereInput = {
      deletedAt: null,
      ...this.salesOutletScopeWhere(),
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
        'subdistrict',
        'city',
      ]);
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
    const where: Prisma.WarehouseWhereInput = {
      isActive: true,
      deletedAt: null,
      ...this.salesOutletScopeWhere(),
    };

    if (outletId) {
      where.outletId = outletId;
      where.scope = 'OUTLET';
    } else if (!includeSystem) {
      // Normal outlet selectors must not silently include Central Bad Stock.
      where.scope = 'OUTLET';
    }

    const list = await this.prisma.warehouse.findMany({
      where,
      select: { id: true, code: true, name: true, outletId: true, type: true, scope: true, isMarketplace: true, showOnPos: true, showOnSr: true, sector: true },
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
    const warehouse = await this.prisma.warehouse.findFirst({
      where: { id, deletedAt: null },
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
    // IGDERP-342: marketplace is a dedicated SYSTEM warehouse (single active).
    const isMarketplace = dto.isMarketplace === true;
    if (isMarketplace && identity.scope !== 'SYSTEM') {
      throw new BadRequestException('Marketplace warehouse must be SYSTEM scope');
    }

    // Verify outlet exists and is an active sales outlet for outlet-owned warehouses.
    if (identity.outletId) {
      const outlet = await this.prisma.branch.findFirst({
        where: { id: identity.outletId, deletedAt: null },
      });
      if (!outlet) {
        throw new NotFoundException('Outlet not found');
      }
      if (outlet.isActive === false || outlet.type === 'NON_SALES') {
        throw new BadRequestException(
          'Gudang outlet hanya dapat dibuat untuk cabang penjualan (sales) yang aktif',
        );
      }
    }

    if (identity.scope === 'SYSTEM') {
      // IGDERP-340: a marketplace warehouse lives beside central-good (it is
      // not "another central-good"), so it skips the central conflict and is
      // guarded only by the single-active marketplace rule. Non-marketplace
      // creates ignore flagged marketplace rows.
      if (isMarketplace) {
        await this.assertNoActiveMarketplace(null);
      } else {
        const existingSystem = await this.prisma.warehouse.findFirst({
          where: { type: identity.type, scope: 'SYSTEM', isActive: true, isMarketplace: false, deletedAt: null },
        });
        if (existingSystem) {
          throw new ConflictException(
            identity.type === 'BAD'
              ? 'The active Central Bad Stock warehouse already exists'
              : 'The active Central Good Stock warehouse already exists',
          );
        }
      }
    }

    if (identity.scope === 'OUTLET' && identity.type === 'BAD') {
      // One bad stock per outlet — a second active OUTLET/BAD is rejected.
      const existingOutletBad = await this.prisma.warehouse.findFirst({
        where: {
          type: 'BAD',
          scope: 'OUTLET',
          outletId: identity.outletId,
          isActive: true,
          deletedAt: null,
        },
      });
      if (existingOutletBad) {
        throw new ConflictException('This outlet already has an active Bad Stock warehouse');
      }
    }

    // Generate code if not provided
    let code = dto.code;
    if (!code) {
      code = await this.generateCode();
    } else {
      const existing = await this.prisma.warehouse.findFirst({
        where: { code, deletedAt: null },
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
        deletedAt: null,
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
        isMarketplace,
        // IGDERP-393: per-warehouse PoS/SR usability + sector (client Q4)
        showOnPos: dto.showOnPos ?? true,
        showOnSr: dto.showOnSr ?? true,
        sector: this.normalizeSector(dto.sector) ?? 'GENERAL',
        subdistrict: normalizeWilayahPart(dto.subdistrict, 'district') || null,
        city: normalizeWilayahPart(dto.city, 'city') || null,
        province: normalizeWilayahPart(dto.province, 'province') || null,
        address: dto.address,
        phone: dto.phone,
        email: dto.email,
        contactPerson: dto.contactPerson,
        mobilePhone: dto.mobilePhone,
        isActive: dto.isActive !== false,
      },
    });
  }

  private normalizeSector(input: unknown, field = 'sector'): string | undefined {
    if (input === undefined) return undefined;
    const sector = String(input).toUpperCase();
    if (!['SALES', 'SERVICE', 'GENERAL'].includes(sector)) {
      throw new BadRequestException(`${field} must be one of SALES, SERVICE, GENERAL`);
    }
    return sector;
  }

  /**
   * Single-active guard for the dedicated marketplace warehouse (IGDERP-342).
   */
  private async assertNoActiveMarketplace(exceptId: string | null) {
    const existing = await this.prisma.warehouse.findFirst({
      where: {
        isMarketplace: true,
        isActive: true,
        deletedAt: null,
        ...(exceptId ? { id: { not: exceptId } } : {}),
      },
    });
    if (existing) {
      throw new ConflictException('The active Marketplace warehouse already exists');
    }
  }

  /**
   * Update warehouse
   * @param id - Warehouse ID
   * @param dto - Warehouse update data
   * @returns Updated warehouse
   */
  async update(id: string, dto: UpdateWarehouseDto) {
    const warehouse = await this.prisma.warehouse.findFirst({
      where: { id, deletedAt: null },
    });

    if (!warehouse) {
      throw new NotFoundException('Warehouse not found');
    }

    const identity = normalizeWarehouseIdentity({
      type: dto.type ?? warehouse.type,
      scope: dto.scope ?? warehouse.scope,
      outletId: dto.outletId !== undefined ? dto.outletId : warehouse.outletId,
    });

    // IGDERP-342: marketplace flag follows the same SYSTEM + single-active rules.
    const isMarketplace =
      dto.isMarketplace !== undefined ? dto.isMarketplace === true : (warehouse as any).isMarketplace === true;
    if (isMarketplace && identity.scope !== 'SYSTEM') {
      throw new BadRequestException('Marketplace warehouse must be SYSTEM scope');
    }

    if (identity.scope === 'OUTLET' && identity.outletId) {
      const outlet = await this.prisma.branch.findFirst({
        where: { id: identity.outletId, deletedAt: null },
      });
      if (!outlet) {
        throw new NotFoundException('Outlet not found');
      }
      if (outlet.isActive === false || outlet.type === 'NON_SALES') {
        throw new BadRequestException(
          'Gudang outlet hanya dapat dibuat untuk cabang penjualan (sales) yang aktif',
        );
      }
    }

    // Effective active state after this update (drives the single-active guards).
    const effectiveActive = dto.isActive !== undefined ? dto.isActive : warehouse.isActive;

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
      effectiveActive
    ) {
      // IGDERP-340: same exemption as create — flagging a row as marketplace
      // must not trip on central-good, and central rows ignore marketplace rows.
      if (isMarketplace) {
        await this.assertNoActiveMarketplace(id);
      } else {
        const existingSystem = await this.prisma.warehouse.findFirst({
          where: {
            type: identity.type,
            scope: 'SYSTEM',
            isActive: true,
            isMarketplace: false,
            deletedAt: null,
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
    }

    if (
      identity.scope === 'OUTLET' &&
      identity.type === 'BAD' &&
      effectiveActive
    ) {
      // One bad stock per outlet — reactivating or moving a second OUTLET/BAD
      // onto an outlet that already has one is rejected.
      const existingOutletBad = await this.prisma.warehouse.findFirst({
        where: {
          type: 'BAD',
          scope: 'OUTLET',
          outletId: identity.outletId,
          isActive: true,
          deletedAt: null,
          id: { not: id },
        },
      });
      if (existingOutletBad) {
        throw new ConflictException('This outlet already has an active Bad Stock warehouse');
      }
    }

    if (dto.name && dto.name !== warehouse.name) {
      const existingName = await this.prisma.warehouse.findFirst({
        where: {
          name: dto.name,
          isActive: true,
          deletedAt: null,
          id: { not: id },
        },
      });

      if (existingName) {
        throw new ConflictException('Warehouse name must be unique');
      }
    }

    if (dto.code && dto.code !== warehouse.code) {
      const existing = await this.prisma.warehouse.findFirst({
        where: { code: dto.code, deletedAt: null },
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
    if (dto.isMarketplace !== undefined) updateData.isMarketplace = dto.isMarketplace === true;
    // IGDERP-393: per-warehouse PoS/SR usability + sector (client Q4)
    if (dto.showOnPos !== undefined) updateData.showOnPos = dto.showOnPos;
    if (dto.showOnSr !== undefined) updateData.showOnSr = dto.showOnSr;
    if (dto.sector !== undefined) updateData.sector = this.normalizeSector(dto.sector);
    if (dto.subdistrict !== undefined) {
      updateData.subdistrict = normalizeWilayahPart(dto.subdistrict, 'district') || null;
    }
    if (dto.city !== undefined) {
      updateData.city = normalizeWilayahPart(dto.city, 'city') || null;
    }
    if (dto.province !== undefined) {
      updateData.province = normalizeWilayahPart(dto.province, 'province') || null;
    }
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
    const warehouse = await this.prisma.warehouse.findFirst({
      where: { id, deletedAt: null },
    });

    if (!warehouse) {
      throw new NotFoundException('Warehouse not found');
    }

    if (warehouse.type === 'BAD' && warehouse.scope === 'SYSTEM' && warehouse.isActive) {
      throw new BadRequestException(
        'Central Bad Stock cannot be deactivated while it is the active system BAD warehouse',
      );
    }

    await this.assertNoReferences(id);

    await this.prisma.warehouse.update({
      where: { id },
      data: {
        isActive: false,
        deletedAt: new Date(),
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
   * List racks (avalons) of a central warehouse with category/grade names + fill.
   * Search matches code, category name, or grade name (case-insensitive).
   * Payload carries the physical-rack link + full flags (IGDERP-342).
   */
  async listRacks(warehouseId: string, search?: string) {
    await this.assertCentralWarehouse(warehouseId);
    const racks = await this.prisma.rack.findMany({
      where: { warehouseId },
      include: {
        category: { select: { name: true } },
        productGrade: { select: { name: true } },
        physicalRack: { select: { id: true, code: true } },
      },
      orderBy: { code: 'asc' },
    });
    const words = splitSearchWords(search).map((w) => w.toLowerCase());
    return racks
      .filter((r) => {
        // IGDERP-392: flexible token-AND — every word in any of code/category/grade.
        if (words.length === 0) return true;
        const texts = [
          r.code,
          r.category?.name ?? '',
          r.productGrade?.name ?? '',
        ].map((t) => (t ?? '').toLowerCase());
        return words.every((w) => texts.some((t) => t.includes(w)));
      })
      .map((r) => {
        const filled = Number(r.quantity);
        return {
          id: r.id,
          code: r.code,
          category: r.category?.name ?? null,
          grade: r.productGrade?.name ?? null,
          filled,
          capacity: r.capacity,
          physicalRackId: (r as any).physicalRackId ?? null,
          physicalRackCode: r.physicalRack?.code ?? null,
          isMarkedFull: (r as any).isMarkedFull === true,
          // Auto-full triggers at max capacity (IGDERP-342).
          isFull: (r as any).isMarkedFull === true || filled >= r.capacity,
        };
      });
  }

  /**
   * Rack contents for the Rak modal: product rows with qty + last-fill time.
   * Payload carries the physical-rack link + full flags (IGDERP-342).
   */
  async getRack(warehouseId: string, rackId: string) {
    await this.assertCentralWarehouse(warehouseId);
    const rack = await this.prisma.rack.findFirst({
      where: { id: rackId, warehouseId },
      include: {
        category: { select: { name: true } },
        productGrade: { select: { name: true } },
        physicalRack: { select: { id: true, code: true } },
        stocks: {
          include: { product: { select: { id: true, name: true } } },
          orderBy: { updatedAt: 'desc' },
        },
      },
    });
    if (!rack) {
      throw new NotFoundException('Rack not found');
    }
    const filled = Number(rack.quantity);
    const isMarkedFull = (rack as any).isMarkedFull === true;
    return {
      id: rack.id,
      code: rack.code,
      category: rack.category?.name ?? null,
      grade: rack.productGrade?.name ?? null,
      filled,
      capacity: rack.capacity,
      physicalRackId: (rack as any).physicalRackId ?? null,
      physicalRackCode: rack.physicalRack?.code ?? null,
      isMarkedFull,
      isFull: isMarkedFull || filled >= rack.capacity,
      items: rack.stocks.map((s) => ({
        productId: s.productId,
        productName: s.product.name,
        quantity: Number(s.quantity),
        lastFilled: s.updatedAt,
      })),
    };
  }

  /**
   * Physical-rack letter for a warehouse row (IGDERP-342):
   * marketplace M, bad-stock B, else G.
   */
  private physicalLetter(warehouse: any): string {
    if (warehouse?.isMarketplace === true) return 'M';
    return String(warehouse?.type ?? 'GOOD').toUpperCase() === 'BAD' ? 'B' : 'G';
  }

  /**
   * List physical racks of a central warehouse with slot usage + fill.
   * Search matches code (case-insensitive).
   */
  async listPhysicalRacks(warehouseId: string, search?: string) {
    await this.assertCentralWarehouse(warehouseId);
    const racks = await this.prisma.physicalRack.findMany({
      where: { warehouseId },
      include: {
        avalons: {
          select: {
            id: true,
            code: true,
            quantity: true,
            capacity: true,
            isMarkedFull: true,
            stocks: {
              select: {
                productId: true,
                quantity: true,
                updatedAt: true,
                product: { select: { id: true, name: true } },
              },
              orderBy: { updatedAt: 'desc' },
            },
          },
          orderBy: { code: 'asc' },
        },
      },
      orderBy: { seq: 'asc' },
    });
    const q = (search ?? '').trim().toLowerCase();
    return racks
      .filter((r) => {
        if (!q) return true;
        return r.code.toLowerCase().includes(q);
      })
      .map((r) => {
        const filled = r.avalons.reduce((sum, a) => sum + Number(a.quantity ?? 0), 0);
        const openSlots = Math.max(0, r.slotCapacity - r.avalons.length);
        return {
          id: r.id,
          code: r.code,
          letter: r.letter,
          seq: r.seq,
          slotCapacity: r.slotCapacity,
          slotUsed: r.avalons.length,
          openSlots,
          avalonCount: r.avalons.length,
          filled,
          isFull: openSlots === 0,
          avalons: r.avalons.map((a) => ({
            id: a.id,
            code: a.code,
            filled: Number(a.quantity ?? 0),
            capacity: a.capacity,
            isMarkedFull: a.isMarkedFull === true,
            isFull: a.isMarkedFull === true || Number(a.quantity ?? 0) >= a.capacity,
            items: (a.stocks || []).map((s: any) => ({
              productId: s.productId,
              productName: s.product?.name ?? s.productId,
              quantity: Number(s.quantity),
              lastFilled: s.updatedAt,
            })),
          })),
        };
      });
  }

  /**
   * Physical-rack detail with avalons + their contents (name + qty per SKU).
   */
  async getPhysicalRack(warehouseId: string, physicalRackId: string) {
    await this.assertCentralWarehouse(warehouseId);
    const rack = await this.prisma.physicalRack.findFirst({
      where: { id: physicalRackId, warehouseId },
      include: {
        avalons: {
          include: {
            category: { select: { name: true } },
            productGrade: { select: { name: true } },
            stocks: {
              include: { product: { select: { id: true, name: true } } },
              orderBy: { updatedAt: 'desc' },
            },
          },
          orderBy: { code: 'asc' },
        },
      },
    });
    if (!rack) {
      throw new NotFoundException('Physical rack not found');
    }
    return {
      id: rack.id,
      code: rack.code,
      letter: rack.letter,
      seq: rack.seq,
      slotCapacity: rack.slotCapacity,
      slotUsed: rack.avalons.length,
      openSlots: Math.max(0, rack.slotCapacity - rack.avalons.length),
      avalons: rack.avalons.map((a) => {
        const filled = Number(a.quantity ?? 0);
        const isMarkedFull = a.isMarkedFull === true;
        return {
          id: a.id,
          code: a.code,
          category: a.category?.name ?? null,
          grade: a.productGrade?.name ?? null,
          filled,
          capacity: a.capacity,
          isMarkedFull,
          isFull: isMarkedFull || filled >= a.capacity,
          items: a.stocks.map((s) => ({
            productId: s.productId,
            productName: s.product.name,
            quantity: Number(s.quantity),
            lastFilled: s.updatedAt,
          })),
        };
      }),
    };
  }

  /**
   * Manual pre-create of an empty physical rack (IGDERP-342).
   * Code auto-increments per warehouse (RAK-{letter}+4-digit); capacity fixed
   * at 7 avalon slots.
   */
  async createPhysicalRack(warehouseId: string) {
    const warehouse = await this.assertCentralWarehouse(warehouseId);
    const letter = this.physicalLetter(warehouse);
    const latest = await this.prisma.physicalRack.findMany({
      where: { warehouseId, letter },
      select: { seq: true },
      orderBy: { seq: 'desc' },
      take: 1,
    });
    const seq = (latest[0]?.seq ?? 0) + 1;
    return this.prisma.physicalRack.create({
      data: {
        code: physicalRackCodeForSequence(letter, seq),
        warehouseId,
        letter,
        seq,
        slotCapacity: PHYSICAL_RACK_SLOTS,
        slotUsed: 0,
      },
    });
  }

  /**
   * Tandai-penuh toggle for an avalon (IGDERP-342, reversible).
   * Auto-full stays derived (filled >= capacity); this flips the manual side.
   */
  async setAvalonMarkedFull(warehouseId: string, rackId: string, isMarkedFull: boolean) {
    await this.assertCentralWarehouse(warehouseId);
    const rack = await this.prisma.rack.findFirst({
      where: { id: rackId, warehouseId },
    });
    if (!rack) {
      throw new NotFoundException('Rack not found');
    }
    const updated = await this.prisma.rack.update({
      where: { id: rackId },
      data: { isMarkedFull },
      include: { physicalRack: { select: { id: true, code: true } } },
    });
    const filled = Number(updated.quantity);
    return {
      id: updated.id,
      code: updated.code,
      filled,
      capacity: updated.capacity,
      physicalRackId: (updated as any).physicalRackId ?? null,
      physicalRackCode: updated.physicalRack?.code ?? null,
      isMarkedFull: (updated as any).isMarkedFull === true,
      isFull: (updated as any).isMarkedFull === true || filled >= updated.capacity,
    };
  }

  /**
   * Transfer stock between avalons inside one warehouse (IGDERP-344).
   * Lintas rak allowed; cross-warehouse stays on mutasi. Destination must
   * share kategori+grade with the source (or be a fresh avalon via
   * `createNew`). Marked-full / full destinations are rejected; the source
   * may be marked-full (explicit manual move, unlike auto intake).
   */
  async transferAvalonStock(
    warehouseId: string,
    sourceRackId: string,
    dto: { productId: string; quantity: number; destRackId?: string; createNew?: boolean },
  ) {
    const warehouse = await this.assertCentralWarehouse(warehouseId);
    const qty = Number(dto.quantity);
    if (!Number.isFinite(qty) || qty <= 0) {
      throw new BadRequestException('Quantity must be positive');
    }
    if (!dto.productId) {
      throw new BadRequestException('productId is required');
    }

    return this.prisma.$transaction(async (tx: any) => {
      const source = await tx.rack.findFirst({
        where: { id: sourceRackId, warehouseId },
        include: {
          category: { select: { name: true } },
          productGrade: { select: { name: true } },
        },
      });
      if (!source) throw new NotFoundException('Source avalon not found');
      const srcRow = await tx.rackStock.findUnique({
        where: { rackId_productId: { rackId: source.id, productId: dto.productId } },
      });
      const have = Number(srcRow?.quantity ?? 0);
      if (!srcRow || have < qty) {
        throw new BadRequestException('Stok avalon tidak mencukupi');
      }

      let dest: any;
      if (dto.createNew === true || !dto.destRackId) {
        // Fresh avalon under the same prefix/side (same kategori+grade by construction).
        // IGDERP-340: side follows the destination warehouse — a marketplace
        // warehouse mints -M codes (counter shared with legacy plain rows).
        const srcIsBad = String(source.code ?? '').endsWith('-B');
        const destIsMarketplace = !srcIsBad && (warehouse as any).isMarketplace === true;
        const side: RackSide = srcIsBad ? 'bad' : destIsMarketplace ? 'marketplace' : 'good';
        const letter = srcIsBad ? 'B' : this.physicalLetter(warehouse);
        const seqRows = await tx.rack.findMany({
          where: { warehouseId, prefix: source.prefix },
          select: { code: true },
          orderBy: { code: 'desc' },
          take: 50,
        });
        let seq = 0;
        for (const r of seqRows as any[]) {
          const code = String(r.code ?? '');
          const m = /(\d{5,})(-[BM])?$/.exec(code);
          if (m && codeMatchesSide(code, side, destIsMarketplace)) seq = Math.max(seq, parseInt(m[1], 10));
        }
        const physicalRackId = await ensurePhysicalRackSlot(tx, warehouseId, letter);
        dest = await tx.rack.create({
          data: {
            code: rackCodeForSequence(source.prefix, seq + 1, srcIsBad, side),
            warehouseId,
            categoryId: source.categoryId ?? null,
            productGradeId: source.productGradeId ?? null,
            prefix: source.prefix,
            seq: seq + 1,
            capacity: await rackDefaultCapacity(tx),
            quantity: 0,
            ...(physicalRackId ? { physicalRackId } : {}),
          },
        });
        if (physicalRackId) {
          try {
            await tx.physicalRack.update({
              where: { id: physicalRackId },
              data: { slotUsed: { increment: 1 } },
            });
          } catch {
            // Slot accounting is best-effort; placement already succeeded.
          }
        }
      } else {
        if (dto.destRackId === source.id) {
          throw new BadRequestException('Avalon tujuan harus berbeda');
        }
        dest = await tx.rack.findFirst({
          where: { id: dto.destRackId, warehouseId },
          include: {
            category: { select: { name: true } },
            productGrade: { select: { name: true } },
          },
        });
        if (!dest) throw new NotFoundException('Destination avalon not found');
        if ((dest.categoryId ?? null) !== (source.categoryId ?? null) || (dest.productGradeId ?? null) !== (source.productGradeId ?? null)) {
          throw new BadRequestException('Avalon tujuan harus kategori+grade yang sama');
        }
        if (dest.isMarkedFull === true) {
          throw new BadRequestException('Avalon tujuan ditandai penuh');
        }
        const destFilled = Number(dest.quantity ?? 0);
        if (destFilled + qty > dest.capacity) {
          throw new BadRequestException('Avalon tujuan tidak cukup (melebihi kapasitas)');
        }
      }

      // Move the stock.
      const destHave = await tx.rackStock.findUnique({
        where: { rackId_productId: { rackId: dest.id, productId: dto.productId } },
      });
      if (destHave) {
        await tx.rackStock.update({
          where: { id: destHave.id },
          data: { quantity: Number(destHave.quantity) + qty },
        });
      } else {
        await tx.rackStock.create({
          data: { rackId: dest.id, productId: dto.productId, quantity: qty },
        });
      }
      await tx.rack.update({
        where: { id: dest.id },
        data: { quantity: Number(dest.quantity ?? 0) + qty },
      });
      const left = have - qty;
      if (left <= 0) {
        await tx.rackStock.delete({ where: { id: srcRow.id } });
      } else {
        await tx.rackStock.update({ where: { id: srcRow.id }, data: { quantity: left } });
      }
      await tx.rack.update({
        where: { id: source.id },
        data: { quantity: Number(source.quantity ?? 0) - qty },
      });

      const summarize = (r: any, adjust: number) => {
        const filled = Number(r.quantity ?? 0) + adjust;
        const marked = r.isMarkedFull === true;
        return {
          id: r.id,
          code: r.code,
          filled,
          capacity: r.capacity,
          isMarkedFull: marked,
          isFull: marked || filled >= r.capacity,
        };
      };
      return {
        productId: dto.productId,
        quantity: qty,
        source: summarize(source, -qty),
        dest: summarize(dest, qty),
      };
    });
  }

  /**
   * Delete an empty avalon (IGDERP-345 follow-up). Only avalons with zero
   * fill can be deleted; frees one physical-rack slot when linked.
   */
  async deleteAvalon(warehouseId: string, rackId: string) {
    await this.assertCentralWarehouse(warehouseId);
    const rack = await this.prisma.rack.findFirst({
      where: { id: rackId, warehouseId },
    });
    if (!rack) {
      throw new NotFoundException('Rack not found');
    }
    const filled = Number(rack.quantity ?? 0);
    if (filled > 0) {
      throw new BadRequestException('Hanya avalon kosong yang bisa dihapus');
    }
    const leftover = await this.prisma.rackStock.findMany({
      where: { rackId },
      select: { quantity: true },
    });
    if (leftover.some((s: any) => Number(s.quantity ?? 0) > 0)) {
      throw new BadRequestException('Hanya avalon kosong yang bisa dihapus');
    }
    await this.prisma.rackStock.deleteMany({ where: { rackId } });
    await this.prisma.rack.delete({ where: { id: rackId } });
    const physicalRackId = (rack as any).physicalRackId ?? null;
    if (physicalRackId) {
      try {
        const pr = await this.prisma.physicalRack.findUnique({ where: { id: physicalRackId } });
        await this.prisma.physicalRack.update({
          where: { id: physicalRackId },
          data: { slotUsed: Math.max(0, Number((pr as any)?.slotUsed ?? 1) - 1) },
        });
      } catch {
        // Slot accounting is best-effort; placement already deleted.
      }
    }
    return { id: rack.id, code: rack.code, physicalRackId };
  }

  /**
   * Per-avalon capacity edit (IGDERP-344). Paten maks 30 (boleh kurang, tidak
   * boleh lebih); never below current fill.
   */
  async setAvalonCapacity(warehouseId: string, rackId: string, capacity: number) {
    await this.assertCentralWarehouse(warehouseId);
    if (!Number.isInteger(capacity) || capacity < 1 || capacity > 30) {
      throw new BadRequestException('Capacity must be an integer between 1 and 30');
    }
    const rack = await this.prisma.rack.findFirst({
      where: { id: rackId, warehouseId },
      include: { physicalRack: { select: { id: true, code: true } } },
    });
    if (!rack) {
      throw new NotFoundException('Rack not found');
    }
    const filled = Number(rack.quantity ?? 0);
    if (capacity < filled) {
      throw new BadRequestException('Capacity tidak boleh di bawah isi avalon');
    }
    const updated = await this.prisma.rack.update({
      where: { id: rackId },
      data: { capacity },
      include: { physicalRack: { select: { id: true, code: true } } },
    });
    const marked = (updated as any).isMarkedFull === true;
    return {
      id: updated.id,
      code: updated.code,
      filled: Number(updated.quantity ?? 0),
      capacity: updated.capacity,
      physicalRackId: (updated as any).physicalRackId ?? null,
      physicalRackCode: updated.physicalRack?.code ?? null,
      isMarkedFull: marked,
      isFull: marked || Number(updated.quantity ?? 0) >= updated.capacity,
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
      // IGDERP-339: |correction delta| above this needs approval.
      correctionThreshold: (row as any).correctionThreshold ?? 5,
      updatedBy: row.updatedBy,
      updatedAt: row.updatedAt,
    };
  }

  /**
   * Update the global rack default capacity. New racks only — existing racks
   * keep their own capacity. Audited via updatedBy/updatedAt.
   * IGDERP-339: optionally updates the correction approval threshold.
   */
  async setRackDefaultCapacity(defaultCapacity: number, userId: string, correctionThreshold?: number) {
    if (!Number.isInteger(defaultCapacity) || defaultCapacity < 1 || defaultCapacity > 500) {
      throw new BadRequestException('Capacity must be an integer between 1 and 500');
    }
    if (
      correctionThreshold !== undefined &&
      (!Number.isInteger(correctionThreshold) || correctionThreshold < 0 || correctionThreshold > 1000)
    ) {
      throw new BadRequestException('Correction threshold must be an integer between 0 and 1000');
    }
    const row = await this.prisma.rackSetting.upsert({
      where: { id: 'global' },
      create: { id: 'global', defaultCapacity, updatedBy: userId },
      update: {
        defaultCapacity,
        updatedBy: userId,
        ...(correctionThreshold !== undefined ? { correctionThreshold } : {}),
      },
    });
    return {
      defaultCapacity: row.defaultCapacity,
      correctionThreshold: (row as any).correctionThreshold ?? 5,
      updatedBy: row.updatedBy,
      updatedAt: row.updatedAt,
    };
  }
}
