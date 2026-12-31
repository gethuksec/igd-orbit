import {
  BadRequestException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { randomBytes } from 'crypto';
import { PrismaService } from '../../shared/services/prisma.service';
import { outletOnlyWhere } from '../../shared/utils/outlet-scope';
import { slugifyBranchName, shortToken } from '../branches/branches.service';
import { NotificationsService, RecipientResolverService } from '../notifications';
import { CreateStockRequestDto } from './dto/create-stock-request.dto';
import { UpdateStockRequestStatusDto } from './dto/update-stock-request-status.dto';
import {
  INTAKE_WA_PATTERN,
  QuickAddIntakeCustomerDto,
} from './dto/intake-customer.dto';
import {
  buildPerWordOrSearch,
  buildPerWordSearch,
  rankByPhrase,
} from '../../shared/services/search.utils';
import { WilayahService } from '../wilayah/wilayah.service';
import {
  isLainLain,
  LAIN_LAIN,
  normalizeWilayahPart,
} from '../../shared/utils/wilayah';
import { findLowestActiveTierId } from '../../shared/utils/tier-pricing';
import {
  assertBranchAllowed,
  resolveBranchFilter,
} from '../../common/branch-access.util';

/** Forward chain; REJECTED only from SUBMITTED, CANCELLED from any non-terminal. */
const NEXT_STEP: Record<string, string> = {
  SUBMITTED: 'APPROVED',
  APPROVED: 'WAITING_FOR_PO',
  WAITING_FOR_PO: 'CHECKOUT',
  CHECKOUT: 'KEEP_RESERVED',
  KEEP_RESERVED: 'IN_TRANSIT',
  IN_TRANSIT: 'RECEIVED',
};

const TERMINAL_STATUS = new Set(['RECEIVED', 'REJECTED', 'CANCELLED']);

/** Staff roles shown on the public intake dropdown (outlet-scoped). */
const INTAKE_STAFF_ROLES = ['ASA', 'CS', 'CSO', 'SE'];
const INVENTORY_ALERT_ROLES = ['SODO', 'HS', 'SPV-SC', 'MP', 'SPV', 'MGR'];

@Injectable()
export class StockRequestsService {
  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly notifications?: NotificationsService,
    @Optional() private readonly recipientResolver?: RecipientResolverService,
    @Optional() private readonly wilayah?: WilayahService,
  ) {}

  private async notifyStockRequestCreated(
    req: any,
    branch: { id: string; name: string },
  ) {
    if (!this.notifications || !this.recipientResolver) return;
    try {
      const recipientUserIds = await this.recipientResolver.resolveUsersByRoles(
        INVENTORY_ALERT_ROLES,
        req.branchId,
      );
      if (!recipientUserIds.length) return;
      await this.notifications.dispatch({
        eventType: 'inventory.stock_request.created',
        recipientUserIds,
        title: 'Request Stok Baru',
        body: `Request stok ${req.requestNumber} dari ${branch.name} menunggu tindak lanjut.`,
        actionUrl: '/inventory/requests',
        entityType: 'stock_request',
        entityId: req.id,
        branchId: req.branchId,
      });
    } catch {
      // Notification failures must not break stock request creation.
    }
  }

  private async notifyStockRequestDecided(
    req: any,
    status: string,
    reason: string,
    decidedBy?: string,
  ) {
    if (!this.notifications || !req?.staffUserId) return;
    try {
      const statusLabel =
        status === 'APPROVED'
          ? 'disetujui'
          : status === 'REJECTED'
            ? 'ditolak'
            : status === 'CANCELLED'
              ? 'dibatalkan'
              : `diperbarui menjadi ${status}`;
      const reasonSuffix =
        reason && (status === 'REJECTED' || status === 'CANCELLED') ? `: ${reason}` : '';
      await this.notifications.dispatch({
        eventType: 'inventory.stock_request.decided',
        recipientUserIds: [req.staffUserId],
        actorId: decidedBy ?? null,
        title: 'Keputusan Request Stok',
        body: `Request stok ${req.requestNumber} telah ${statusLabel}${reasonSuffix}.`,
        actionUrl: '/inventory/requests',
        entityType: 'stock_request',
        entityId: req.id,
        branchId: req.branchId,
      });
    } catch {
      // Notification failures must not break stock request updates.
    }
  }

  // ─── Public intake ───

  private async requireBranchByToken(token: string) {
    if (!token) {
      throw new NotFoundException('Tautan request tidak valid.');
    }
    // Hybrid C: accept either the unguessable intakeToken or the friendly intakeSlug.
    const branch =
      (await this.prisma.branch.findFirst({
        where: { intakeSlug: token, deletedAt: null },
        select: { id: true, code: true, name: true, isActive: true, type: true },
      })) ||
      (await this.prisma.branch.findFirst({
        where: { intakeToken: token, deletedAt: null },
        select: { id: true, code: true, name: true, isActive: true, type: true },
      }));
    if (!branch || branch.isActive === false || branch.type === 'NON_SALES') {
      throw new NotFoundException('Tautan request tidak valid.');
    }
    return branch;
  }

  async getIntakeContext(token: string) {
    const branch = await this.requireBranchByToken(token);
    const outletFilter = { branchId: branch.id };
    const where: any = {
      isActive: true,
      deletedAt: null,
      userBranches: { some: { ...outletFilter } },
      OR: [
        { employee: { position: { showOnStockRequestPicker: true } } },
        {
          OR: [
            { employee: null },
            { employee: { positionId: null } },
          ],
          userBranches: {
            some: {
              role: { code: { in: INTAKE_STAFF_ROLES }, isActive: true },
              ...outletFilter,
            },
          },
        },
      ],
    };
    const [staff, categories] = await Promise.all([
      this.prisma.user.findMany({
        where,
        select: { id: true, fullName: true, username: true },
        orderBy: { fullName: 'asc' },
      }),
      this.prisma.category.findMany({
        where: { isActive: true },
        select: { id: true, code: true, name: true },
        orderBy: { name: 'asc' },
        take: 200,
      }),
    ]);
    return {
      outlet: { id: branch.id, code: branch.code, name: branch.name },
      staff: staff.map((u: any) => ({ id: u.id, name: u.fullName || u.username || 'Tanpa nama' })),
      categories,
    };
  }

  async searchIntakeProducts(token: string, query?: string, limit = 15) {
    const branch = await this.requireBranchByToken(token);
    const q = (query || '').trim();
    const take = Math.min(Math.max(limit || 15, 1), 30);
    // Empty query (field focused, nothing typed): return top active products
    // so the intake form can show a default dropdown.
    const products = await this.prisma.product.findMany({
      where: q
        ? {
            isActive: true,
            deletedAt: null,
            ...(buildPerWordSearch(q, ['name', 'sku', 'barcode']) ?? {}),
          }
        : { isActive: true, deletedAt: null },
      select: {
        id: true,
        name: true,
        sku: true,
        barcode: true,
        categoryId: true,
        category: { select: { id: true, name: true } },
      },
      orderBy: { name: 'asc' },
      take,
    });
    const withStock = await Promise.all(
      products.map(async (p: any) => {
        const agg = await this.prisma.productStock.aggregate({
          _sum: { quantityAvailable: true },
          where: { productId: p.id, warehouse: { outletId: branch.id } },
        });
        return {
          id: p.id,
          name: p.name,
          sku: p.sku,
          barcode: p.barcode,
          category: p.category,
          available: Number(agg._sum.quantityAvailable || 0),
        };
      }),
    );
    // IGDERP-392: exact-phrase hits float to the top.
    return rankByPhrase(withStock, q, (p: any) => [p.name, p.sku, p.barcode]);
  }

  /** Exact member-number check (no fuzzy search — customer PII stays unenumerable). */
  async verifyIntakeMember(token: string, code?: string) {
    await this.requireBranchByToken(token);
    const memberCode = (code || '').trim();
    if (!memberCode) {
      throw new BadRequestException('Nomor member wajib diisi.');
    }
    const member = await this.prisma.customer.findFirst({
      where: { customerCode: memberCode, deletedAt: null },
      select: { id: true, name: true, customerCode: true, isActive: true },
    });
    if (!member || member.isActive === false) {
      throw new NotFoundException('Member tidak ditemukan. Periksa nomor member.');
    }
    return { id: member.id, name: member.name, customerCode: member.customerCode };
  }

  /** Public token-gated district search across all Indonesia (multi-field). */
  async searchIntakeDistricts(token: string, query?: string, limit = 20) {
    await this.requireBranchByToken(token);
    const q = (query || '').trim();
    if (q.length < 2) return [];
    if (this.wilayah) {
      return this.wilayah.searchDistricts(q, limit);
    }
    const take = Math.min(Math.max(limit || 20, 1), 50);
    const rows = await this.prisma.district.findMany({
      where:
        buildPerWordOrSearch(q, (word) => [
          { name: { contains: word, mode: 'insensitive' } },
          { regency: { name: { contains: word, mode: 'insensitive' } } },
          { regency: { province: { name: { contains: word, mode: 'insensitive' } } } },
        ]) ?? {},
      include: { regency: { include: { province: true } } },
      orderBy: { name: 'asc' },
      take,
    });
    const hits = rows.map((d: any) => ({
      code: d.code,
      name: d.name,
      regencyCode: d.regency.code,
      regencyName: d.regency.name,
      provinceName: d.regency.province.name,
    }));
    return rankByPhrase(hits, q, (h) => [h.name, h.regencyName, h.provinceName]);
  }

  /** Name/WA search across all active customers (PII-light: id/name/phone/subdistrict + city/province). */
  async searchIntakeCustomers(token: string, query?: string, limit = 15) {
    await this.requireBranchByToken(token);
    const q = (query || '').trim();
    if (!q) return [];
    const take = Math.min(Math.max(limit || 15, 1), 15);
    const rows = await this.prisma.customer.findMany({
      where: {
        isActive: true,
        deletedAt: null,
        ...(buildPerWordSearch(q, ['name', 'phone']) ?? {}),
      },
      select: {
        id: true,
        name: true,
        phone: true,
        subdistrict: true,
        city: true,
        province: true,
      },
      orderBy: { name: 'asc' },
      take,
    });
    // IGDERP-392: exact-phrase hits float to the top.
    return rankByPhrase(rows, q, (c: any) => [c.name, c.phone]);
  }

  /** Public quick-add: creates a retail Customer master row, returns the picker row. */
  async quickAddIntakeCustomer(token: string, dto: QuickAddIntakeCustomerDto) {
    await this.requireBranchByToken(token);
    const { normalizeGreeting } = require('../../shared/utils/customer-import-template');
    const name = dto.name?.trim() || '';
    const phone = dto.phone?.trim() || '';
    const rawSubdistrict = dto.subdistrict?.trim() || '';
    const city = normalizeWilayahPart(dto.city, 'city') || null;
    const province = normalizeWilayahPart(dto.province, 'province') || null;
    if (!name) {
      throw new BadRequestException('Nama wajib diisi.');
    }
    // Sapaan IGDERP-360: optional, normalize variants, reject unknown.
    let greeting: string | null = null;
    if ((dto.greeting ?? '').trim()) {
      const normed = normalizeGreeting(dto.greeting);
      if (normed === null) {
        throw new BadRequestException('Sapaan harus salah satu: mas, mbak, bapak, ibu, toko');
      }
      greeting = normed || null;
    }
    if (phone && !INTAKE_WA_PATTERN.test(phone)) {
      throw new BadRequestException('No. WA tidak valid. Format: 08… atau +62…');
    }
    let subdistrict: string;
    if (isLainLain(rawSubdistrict)) {
      subdistrict = normalizeWilayahPart(LAIN_LAIN, 'district');
    } else {
      const district = await this.findIndonesiaDistrict(
        normalizeWilayahPart(rawSubdistrict, 'district'),
        city,
        province,
      );
      if (!district) {
        throw new BadRequestException('Kecamatan tidak valid.');
      }
      subdistrict = normalizeWilayahPart(district.name, 'district');
    }
    const customerCode = await this.generateIntakeCustomerCode();
    const tierId = await findLowestActiveTierId(this.prisma);
    return this.prisma.customer.create({
      data: {
        customerCode,
        greeting,
        name,
        phone: phone || null,
        subdistrict,
        city,
        province,
        ...(tierId ? { tierId } : {}),
      },
      select: {
        id: true,
        greeting: true,
        name: true,
        phone: true,
        subdistrict: true,
        city: true,
        province: true,
      },
    });
  }

  private async findIndonesiaDistrict(
    name: string,
    city: string | null,
    province: string | null,
  ): Promise<{ name: string } | null> {
    if (!name) return null;
    const delegate = (this.prisma as any).district;
    if (!delegate || (typeof delegate.findFirst !== 'function' && typeof delegate.findMany !== 'function')) {
      return null;
    }
    const normalizedName = normalizeWilayahPart(name, 'district');
    const where: any = {
      name: { equals: normalizedName || name, mode: 'insensitive' },
    };
    const regencyWhere: any = {};
    const cityTerm = normalizeWilayahPart(city, 'city');
    const provinceTerm = normalizeWilayahPart(province, 'province');
    if (cityTerm) regencyWhere.name = { contains: cityTerm, mode: 'insensitive' };
    if (provinceTerm) {
      regencyWhere.province = { name: { contains: provinceTerm, mode: 'insensitive' } };
    }
    if (Object.keys(regencyWhere).length > 0) where.regency = regencyWhere;
    if (typeof delegate.findFirst === 'function') {
      const row = await delegate.findFirst({
        where,
        select: { name: true },
        orderBy: { name: 'asc' },
      });
      if (row) return row;
    }
    if (typeof delegate.findMany === 'function') {
      const rows = await delegate.findMany({
        where,
        select: { name: true },
        orderBy: { name: 'asc' },
        take: 1,
      });
      return rows?.[0] ?? null;
    }
    return null;
  }

  private async generateIntakeCustomerCode(): Promise<string> {
    for (let attempt = 0; attempt < 8; attempt++) {
      const code = `CUST-${randomBytes(4).toString('hex').toUpperCase()}`;
      const existing = await this.prisma.customer.findFirst({
        where: { customerCode: code, deletedAt: null },
        select: { id: true },
      });
      if (!existing) return code;
    }
    throw new BadRequestException('Gagal membuat kode customer, coba lagi.');
  }

  async createIntake(token: string, dto: CreateStockRequestDto) {
    const branch = await this.requireBranchByToken(token);
    if (!dto.items || dto.items.length === 0) {
      throw new BadRequestException('Minimal 1 barang.');
    }
    if (dto.items.length > 50) {
      throw new BadRequestException('Maksimal 50 barang per request.');
    }
    // requestType mandatory: EXIT (tidak jadi beli) | LIMIT (stok habis).
    const requestType = (dto.requestType || '').toUpperCase();
    if (requestType !== 'EXIT' && requestType !== 'LIMIT') {
      throw new BadRequestException('requestType must be EXIT or LIMIT.');
    }
    // Customer resolution: customerId preferred (picker); free-text customerName;
    // nama non-mandatory — neither is also allowed. Legacy customerType/memberRef kept for compat.
    let memberId: string | null = null;
    let memberRef: string | null = null;
    let customerName: string | null = dto.customerName?.trim() || null;
    let customerType: string;
    if (dto.customerId) {
      const customer = await this.prisma.customer.findUnique({
        where: { id: dto.customerId },
        select: { id: true, name: true, isActive: true },
      });
      if (!customer || customer.isActive === false) {
        throw new BadRequestException('Customer tidak ditemukan.');
      }
      memberId = customer.id;
      memberRef = customer.name;
      customerName = customer.name;
      customerType = 'MEMBER';
    } else if (customerName) {
      memberRef = customerName;
      customerType = 'USER';
    } else {
      customerType = (dto.customerType || '').toUpperCase();
      if (!dto.customerType && !dto.memberRef) {
        // Nama non-mandatory: no customer info at all is allowed.
        customerType = 'USER';
      } else {
        if (customerType !== 'USER' && customerType !== 'MEMBER') {
          throw new BadRequestException('customerType must be USER or MEMBER.');
        }
      }
      // Member resolution on exact code match (non-blocking — ref text always stored).
      memberRef = dto.memberRef?.trim() || null;
      if (customerType === 'MEMBER') {
        if (!memberRef) {
          throw new BadRequestException('Referensi member wajib diisi untuk tipe Member.');
        }
        const member = await this.prisma.customer.findFirst({
          where: { customerCode: memberRef, deletedAt: null },
          select: { id: true, isActive: true },
        });
        if (member && member.isActive !== false) memberId = member.id;
      }
    }

    // Best-effort staff resolution (non-blocking — name is always stored).
    let staffUserId: string | null = null;
    try {
      const match = await this.prisma.user.findFirst({
        where: {
          isActive: true,
          fullName: { equals: dto.staffName.trim(), mode: 'insensitive' },
          userBranches: {
            some: {
              branchId: branch.id,
              role: { code: { in: INTAKE_STAFF_ROLES }, isActive: true },
            },
          },
        },
        select: { id: true },
      });
      staffUserId = match?.id ?? null;
    } catch {
      staffUserId = null;
    }

    const rows: any[] = [];
    for (let i = 0; i < dto.items.length; i++) {
      const item = dto.items[i];
      const n = i + 1;
      const listing = (item.listing || '').toUpperCase();
      if (listing !== 'EXIST' && listing !== 'NEW') {
        throw new BadRequestException(`Barang #${n}: listing harus EXIST atau NEW.`);
      }
      const barcode = item.barcode?.trim() || null;
      if (!barcode) {
        throw new BadRequestException(`Barang #${n}: barcode wajib diisi.`);
      }
      let productId: string | null = null;
      let productName: string;
      let categoryId: string | null = null;
      let categoryName: string;
      if (listing === 'EXIST') {
        if (!item.productId) {
          throw new BadRequestException(`Barang #${n}: pilih produk dari master.`);
        }
        const product: any = await this.prisma.product.findUnique({
          where: { id: item.productId },
          include: { category: { select: { id: true, name: true } } },
        });
        if (!product || product.isActive === false || product.deletedAt) {
          throw new BadRequestException(`Barang #${n}: produk tidak ditemukan di master.`);
        }
        productId = product.id;
        productName = item.productName?.trim() || product.name;
        if (item.categoryId) {
          const cat = await this.prisma.category.findUnique({
            where: { id: item.categoryId },
            select: { id: true, name: true },
          });
          if (!cat) throw new BadRequestException(`Barang #${n}: kategori tidak valid.`);
          categoryId = cat.id;
          categoryName = item.categoryName?.trim() || cat.name;
        } else {
          categoryId = product.categoryId ?? null;
          categoryName = item.categoryName?.trim() || product.category?.name || '';
        }
      } else {
        productName = item.productName?.trim() || '';
        if (!productName) {
          throw new BadRequestException(`Barang #${n}: nama produk baru wajib diisi.`);
        }
        categoryName = item.categoryName?.trim() || '';
        // Category is optional for new products — resolve the id only when given.
        if (item.categoryId || categoryName) {
          if (item.categoryId) {
            const cat = await this.prisma.category.findUnique({
              where: { id: item.categoryId },
              select: { id: true, name: true },
            });
            if (!cat) throw new BadRequestException(`Barang #${n}: kategori tidak valid.`);
            categoryId = cat.id;
            categoryName = categoryName || cat.name;
          } else {
            const cat = await this.prisma.category.findFirst({
              where: { name: { equals: categoryName, mode: 'insensitive' }, isActive: true },
              select: { id: true },
            });
            if (cat) categoryId = cat.id;
          }
        }
      }
      rows.push({
        barcode,
        listing,
        productId,
        productName,
        categoryId,
        categoryName,
        quantity: item.quantity,
        note: item.note?.trim() || null,
        sortOrder: i,
      });
    }

    const requestNumber = await this.generateRequestNumber();
    const created: any = await this.prisma.stockRequest.create({
      data: {
        requestNumber,
        branchId: branch.id,
        staffName: dto.staffName.trim(),
        staffUserId,
        requestType,
        customerName,
        customerType,
        memberId,
        memberRef,
        status: 'SUBMITTED',
        items: { create: rows },
      },
      include: { items: { orderBy: { sortOrder: 'asc' } } },
    });
    void this.notifyStockRequestCreated(created, branch);
    return {
      ...created,
      outlet: { id: branch.id, code: branch.code, name: branch.name },
    };
  }

  private async generateRequestNumber(): Promise<string> {
    const dateStr = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    for (let attempt = 0; attempt < 8; attempt++) {
      const random = Math.floor(Math.random() * 1000000)
        .toString()
        .padStart(6, '0');
      const candidate = `REQ-${dateStr}-${random}`;
      const existing = await this.prisma.stockRequest.findUnique({
        where: { requestNumber: candidate },
        select: { id: true },
      });
      if (!existing) return candidate;
    }
    // Fallback: timestamp suffix guarantees uniqueness.
    return `REQ-${dateStr}-${Date.now().toString().slice(-6)}`;
  }

  // ─── SODO review (guarded) ───

  async getStats(branchIds?: string[]) {
    const monthStart = new Date();
    monthStart.setDate(1);
    monthStart.setHours(0, 0, 0, 0);
    const branchWhere = branchIds?.length ? { branchId: { in: branchIds } } : {};
    const [waiting, inProgress, received] = await Promise.all([
      this.prisma.stockRequest.count({ where: { ...branchWhere, status: 'SUBMITTED' } }),
      this.prisma.stockRequest.count({
        where: {
          ...branchWhere,
          status: {
            in: ['APPROVED', 'WAITING_FOR_PO', 'CHECKOUT', 'KEEP_RESERVED', 'IN_TRANSIT'],
          },
        },
      }),
      this.prisma.stockRequest.count({
        where: { ...branchWhere, status: 'RECEIVED', createdAt: { gte: monthStart } },
      }),
    ]);
    return { waiting, inProgress, receivedThisMonth: received };
  }

  async findAll(query: {
    page?: number;
    limit?: number;
    search?: string;
    status?: string;
    branchId?: string;
    branchIds?: string[];
    requestType?: string;
  }, req?: any) {
    const page = Math.max(query.page || 1, 1);
    const limit = Math.min(Math.max(query.limit || 20, 1), 100);
    let branchId = query.branchId;
    let branchIds = query.branchIds;
    if (req) {
      const filter = resolveBranchFilter(req, query.branchId);
      branchId = filter.branchId;
      branchIds = filter.all ? undefined : filter.branchIds;
    }
    const where: any = {};
    if (query.status) where.status = query.status.toUpperCase();
    if (branchId) where.branchId = branchId;
    else if (branchIds?.length) where.branchId = { in: branchIds };
    if (query.requestType) where.requestType = query.requestType.toUpperCase();
    const search = (query.search || '').trim();
    if (search) {
      where.AND = buildPerWordSearch(search, [
        'requestNumber',
        'staffName',
        'customerName',
        'memberRef',
        'poNumber',
      ]);
    }
    const [total, docs] = await Promise.all([
      this.prisma.stockRequest.count({ where }),
      this.prisma.stockRequest.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
        include: { _count: { select: { items: true } } },
      }),
    ]);
    const docBranchIds = [...new Set(docs.map((d: any) => d.branchId))];
    const branches = docBranchIds.length
      ? await this.prisma.branch.findMany({
          where: { id: { in: docBranchIds } },
          select: { id: true, code: true, name: true },
        })
      : [];
    const byId = new Map(branches.map((b: any) => [b.id, b]));
    return {
      data: docs.map((d: any) => {
        const { _count, ...rest } = d;
        const outlet = byId.get(d.branchId) || null;
        return { ...rest, itemCount: _count?.items ?? 0, outlet };
      }),
      meta: { total, page, limit, totalPages: Math.ceil(total / limit) },
    };
  }

  async findById(id: string, authReq?: any) {
    const doc: any = await this.prisma.stockRequest.findUnique({
      where: { id },
      include: { items: { orderBy: { sortOrder: 'asc' } } },
    });
    if (!doc) throw new NotFoundException('Request tidak ditemukan.');
    if (authReq) {
      assertBranchAllowed(authReq, doc.branchId);
    }
    const outlet = await this.prisma.branch.findUnique({
      where: { id: doc.branchId },
      select: { id: true, code: true, name: true },
    });
    return { ...doc, outlet };
  }

  async approve(id: string, decidedBy?: string, authReq?: any) {
    return this.updateStatus(id, { status: 'APPROVED' } as UpdateStockRequestStatusDto, decidedBy, authReq);
  }

  async updateStatus(id: string, dto: UpdateStockRequestStatusDto, decidedBy?: string, authReq?: any) {
    const req: any = await this.prisma.stockRequest.findUnique({ where: { id } });
    if (!req) throw new NotFoundException('Request tidak ditemukan.');
    if (authReq) {
      assertBranchAllowed(authReq, req.branchId);
    }
    const current = req.status;
    const target = (dto.status || '').toUpperCase();
    if (TERMINAL_STATUS.has(current)) {
      throw new BadRequestException(`Request sudah ${current}, tidak bisa diubah.`);
    }
    const reason = dto.reason?.trim() || '';
    if (target === 'REJECTED') {
      if (current !== 'SUBMITTED') {
        throw new BadRequestException('Hanya request Submitted yang bisa ditolak.');
      }
      if (!reason) {
        throw new BadRequestException('Alasan penolakan wajib diisi.');
      }
    } else if (target === 'CANCELLED') {
      if (!reason) {
        throw new BadRequestException('Alasan pembatalan wajib diisi.');
      }
    } else {
      if (NEXT_STEP[current] !== target) {
        throw new BadRequestException(`Transisi ${current} → ${target} tidak diizinkan.`);
      }
      if (target === 'CHECKOUT' && !(req.poNumber || dto.poNumber?.trim())) {
        throw new BadRequestException('Nomor PO wajib diisi sebelum Checkout.');
      }
    }
    const poNumber = dto.poNumber?.trim() || undefined;
    const updated: any = await this.prisma.stockRequest.update({
      where: { id },
      data: {
        status: target,
        ...(poNumber ? { poNumber } : {}),
        ...(target === 'REJECTED' || target === 'CANCELLED' ? { cancelReason: reason } : {}),
        ...(decidedBy ? { decidedBy } : {}),
      },
      include: { items: { orderBy: { sortOrder: 'asc' } } },
    });
    void this.notifyStockRequestDecided(updated, target, reason, decidedBy);
    return updated;
  }

  async rotateIntakeToken(branchId: string, req?: any) {
    if (req) {
      assertBranchAllowed(req, branchId);
    }
    const branch = await this.prisma.branch.findUnique({
      where: { id: branchId },
      select: { id: true, code: true, name: true, intakeSlug: true, type: true },
    });
    if (!branch) throw new NotFoundException('Outlet tidak ditemukan.');
    if (branch.type === 'NON_SALES') {
      throw new BadRequestException(
        'Tautan request hanya dapat dibuat untuk cabang penjualan (sales).',
      );
    }
    const intakeToken = randomBytes(24).toString('hex');
    // Slug is stable across rotations; backfill it when missing on legacy outlets.
    const data: any = { intakeToken };
    let intakeSlug = branch.intakeSlug;
    if (!intakeSlug) {
      for (let attempt = 0; attempt < 10; attempt++) {
        const candidate = `${slugifyBranchName(branch.name)}-${shortToken()}`;
        const clash = await this.prisma.branch.findFirst({
          where: { intakeSlug: candidate, deletedAt: null },
          select: { id: true },
        });
        if (!clash) {
          intakeSlug = candidate;
          break;
        }
      }
      if (!intakeSlug) throw new BadRequestException('Gagal membuat slug outlet, coba lagi.');
      data.intakeSlug = intakeSlug;
    }
    await this.prisma.branch.update({
      where: { id: branchId },
      data,
    });
    return {
      branchId: branch.id,
      branchCode: branch.code,
      branchName: branch.name,
      intakeToken,
      intakeSlug,
      intakePath: intakeSlug ? `/r/${intakeSlug}` : null,
    };
  }

  /** Active outlet intake links for the SODO review page (tokens stay server-side until here). */
  async listIntakeLinks(branchIds?: string[], req?: any) {
    let scopeIds = branchIds;
    if (req) {
      const filter = resolveBranchFilter(req);
      if (!filter.all) scopeIds = filter.branchIds;
    }
    const branches = await this.prisma.branch.findMany({
      where: outletOnlyWhere(
        scopeIds?.length ? { id: { in: scopeIds } } : {},
      ),
      select: { id: true, code: true, name: true, intakeToken: true, intakeSlug: true },
      orderBy: { code: 'asc' },
    });
    return branches.map((b) => ({
      branchId: b.id,
      branchCode: b.code,
      branchName: b.name,
      intakeToken: b.intakeToken,
      intakeSlug: b.intakeSlug,
      intakePath: b.intakeSlug ? `/r/${b.intakeSlug}` : null,
    }));
  }
}
