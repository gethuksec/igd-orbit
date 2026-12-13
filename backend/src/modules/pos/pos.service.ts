import {
  Injectable,
  BadRequestException,
  Optional,
} from '@nestjs/common';
import { PrismaService } from '../../shared/services';
import { outletOnlyWhere } from '../../shared/utils/outlet-scope';
import { assertNoFreezeOpname, FREEZE_BLOCKED_STATUSES } from '../inventory/opname-freeze.guard';
import { recordOpenOpnameMovements } from '../inventory/opname-movement.recorder';
import type { OpenMovementEntry } from '../inventory/opname-movement.recorder';
import { CreatePosTransactionDto } from './dto/create-pos-transaction.dto';
import { randomBytes } from 'crypto';
import { MandatoryRulesService } from '../mandatory-rules/mandatory-rules.service';
import { resolvePaymentMethodOrThrow } from '../payment-methods/payment-methods.service';
import {
  buildPerWordSearch,
  rankByPhrase,
} from '../../shared/services/search.utils';

@Injectable()
export class PosService {
  constructor(
    private prisma: PrismaService,
    @Optional() private readonly mandatoryRules?: MandatoryRulesService,
  ) {}

  // ════════════════════════════════════════════
  // TRANSACTION
  // ════════════════════════════════════════════

  async createTransaction(dto: CreatePosTransactionDto, userId: string, roleCodes: string[] = []) {
    // Validate items
    if (!dto.items || dto.items.length === 0) {
      throw new BadRequestException('Transaction must have at least one item');
    }

    // IGDERP-239: idempotent replay — offline outbox retries with the same
    // clientMutationId return the original transaction instead of double-selling.
    if (dto.clientMutationId) {
      const existing = await this.prisma.salesTransaction.findUnique({
        where: { clientMutationId: dto.clientMutationId },
        include: { items: true, payments: true },
      });
      if (existing) return existing;
    }

    // IGDERP-334: capability gate — configured roles only (zero rows = legacy).
    let resolved: { caps: Record<string, boolean>; configured: boolean } | null = null;
    if (!roleCodes.includes('SUPERADMIN') && this.mandatoryRules) {
      resolved = await this.mandatoryRules.resolveForRequest(roleCodes, 'pos');
      if (resolved.configured) {
        const status = dto.status || (dto.payment ? 'completed' : 'pending');
        this.mandatoryRules.assertPosCapabilities(dto, resolved.caps, {
          completed: status === 'completed' || status === 'held',
        });
      }
    }

    // IGDERP-387: term gate — system Tunai always allowed; non-Tunai needs the
    // role in the term's allow-list (term master is the single source of truth).
    const term = this.mandatoryRules
      ? await this.mandatoryRules.assertTermChoice(dto.paymentTermId, roleCodes)
      : null;
    if (term && !term.isSystem && dto.payment) {
      throw new BadRequestException('Termin non-Tunai tidak boleh disertai pembayaran');
    }

    // IGDERP-388: metode bayar comes from the payment_methods master
    // (surface 'pos') — legacy aliases accepted, canonical code stored.
    if (dto.payment) {
      const method = await resolvePaymentMethodOrThrow(
        this.prisma,
        dto.payment.method,
        'pos',
      );
      dto.payment.method = method.code;
    }

    // Resolve the outlet-owned GOOD warehouse. Legacy callers may still send
    // only branchId; new callers should send warehouseId explicitly.
    const warehouse = dto.warehouseId
      ? await this.prisma.warehouse.findUnique({ where: { id: dto.warehouseId } })
      : await this.prisma.warehouse.findFirst({
          where: {
            outletId: dto.branchId,
            type: 'GOOD',
            scope: 'OUTLET',
            isActive: true,
          },
          orderBy: { createdAt: 'asc' },
        });

    if (!warehouse || !warehouse.isActive || warehouse.type !== 'GOOD' || warehouse.outletId !== dto.branchId) {
      throw new BadRequestException('An active GOOD warehouse belonging to the sale outlet is required');
    }

    // IGDERP-393: the submit path only sells from PoS-enabled warehouses
    // (client Q4 — per-warehouse showOnPos toggle).
    if (!(warehouse as any).showOnPos) {
      throw new BadRequestException('Gudang ini tidak aktif untuk PoS');
    }

    // IGDERP-393: salesPersonId is outlet- + eligibility-scoped (client R1/R5).
    // Must be an active user assigned to the sale outlet whose jabatan is
    // PoS-picker eligible (users without an employee row fall back to the
    // legacy role.showOnPos trigger, mirroring listSalesPersons).
    if (dto.salesPersonId) {
      const eligible = await this.assertSalesPersonEligible(dto.salesPersonId, dto.branchId);
      if (!eligible) {
        throw new BadRequestException('Sales tidak valid untuk outlet ini — pilih staff CS outlet yang sesuai');
      }
    }

    // IGDERP-233 (OP1): strict FREEZE — no sales while a FREEZE opname covers this warehouse
    await assertNoFreezeOpname(this.prisma, warehouse.id, 'complete a sale');

    const stockWarehouseId = warehouse.id;
    const productIds = dto.items.map((i) => i.productId);
    const products = await this.prisma.product.findMany({
      where: { id: { in: productIds } },
      include: { productStocks: { where: { warehouseId: stockWarehouseId } } },
    });
    const productMap = new Map(products.map((p) => [p.id, p]));
    for (const item of dto.items) {
      if (!productMap.has(item.productId)) {
        throw new BadRequestException(`Product ${item.productId} not found`);
      }
    }

    // Calculate totals
    const subtotal = dto.items.reduce(
      (sum, item) => sum + item.quantity * item.unitPrice - (item.discountAmount || 0),
      0,
    );

    const discountValue =
      dto.discountAmount ||
      (dto.discountPercentage ? subtotal * (dto.discountPercentage / 100) : 0);

    const taxPercentage = dto.taxPercentage ?? 11;
    const subtotalAfterDiscount = subtotal - discountValue;
    const taxAmount = subtotalAfterDiscount * (taxPercentage / 100);
    const total = subtotalAfterDiscount + taxAmount;

    // Generate transaction number
    const today = new Date();
    const dateStr = today.toISOString().slice(0, 10).replace(/-/g, '');
    const seq = randomBytes(3).toString('hex').toUpperCase();
    const transactionNumber = `TRX-${dateStr}-${seq}`;

    // T21: draft saves (status 'held') have no payment; completed otherwise
    const status = dto.status || (dto.payment ? 'completed' : 'pending');

    // IGDERP-387: due date is derived from the term — Tunai carries none.
    const invoiceDate = dto.invoiceDate ? new Date(dto.invoiceDate) : new Date();
    const derivedDueDate =
      term && !term.isSystem
        ? new Date(invoiceDate.getTime() + term.days * 86400000)
        : null;

    return this.prisma.$transaction(async (tx) => {
      // Create the transaction with items (snapshot real product name/sku)
      let transaction;
      try {
        transaction = await tx.salesTransaction.create({
          data: {
            transactionNumber,
            transactionType: 'pos',
            branchId: dto.branchId,
            customerId: dto.customerId || null,
            // IGDERP-239: idempotency key for offline outbox replays
            clientMutationId: dto.clientMutationId || null,
            cashierId: userId,
          paymentTermId: dto.paymentTermId || null,
          salesPersonId: dto.salesPersonId || null,
          warehouseId: warehouse.id,
          customerTypeId: dto.customerTypeId || null,
          // IGDERP-334: capability-enforced dates
          invoiceDate: dto.invoiceDate ? new Date(dto.invoiceDate) : null,
          dueDate: derivedDueDate,
          status,
          subtotal,
          discountAmount: discountValue,
          discountPercentage: dto.discountPercentage || null,
          taxAmount,
          taxPercentage,
          total,
          paymentStatus: term && !term.isSystem ? 'pending' : dto.payment ? 'paid' : 'pending',
          receiptNotes: dto.receiptNotes || null,
          internalNotes: dto.internalNotes || dto.keterangan || null,
          items: {
            create: dto.items.map((item) => {
              const product = productMap.get(item.productId)!;
              const itemSubtotal = item.quantity * item.unitPrice - (item.discountAmount || 0);
              return {
                productId: item.productId,
                productName: product.name,
                productSku: product.sku,
                quantity: item.quantity,
                unitPrice: item.unitPrice,
                discountAmount: item.discountAmount || 0,
                discountPercentage: null,
                subtotal: itemSubtotal,
              };
            }),
          },
        },
        include: {
          items: true,
          payments: true,
        },
        });
      } catch (e: any) {
        // IGDERP-239: concurrent double-submit with same key — return the winner.
        if (e?.code === 'P2002' && dto.clientMutationId) {
          const winner = await tx.salesTransaction.findUnique({
            where: { clientMutationId: dto.clientMutationId },
            include: { items: true, payments: true },
          });
          if (winner) return winner;
        }
        throw e;
      }

      // Deduct stock + create OUT/SALE movement (mirror sales-transactions.service.ts)
      // IGDERP-235 (OP3): collect outlet movements for OPEN opname sessions
      const openMovements: OpenMovementEntry[] = [];
      for (const item of dto.items) {
        const product = productMap.get(item.productId)!;
        const stock = product.productStocks[0];
        if (!stock) {
          // Parity with sales-transactions.service.ts: never sell without a stock row
          throw new BadRequestException(
            `Product ${product.name} has no stock in warehouse ${stockWarehouseId}`,
          );
        }

        const quantityBefore = stock.quantityAvailable.toNumber();
        const quantityAfter = quantityBefore - item.quantity;

        await tx.productStock.update({
          where: { id: stock.id },
          data: {
            quantityAvailable: quantityAfter,
          },
        });

        await tx.stockMovement.create({
          data: {
            productId: item.productId,
            warehouseId: stock.warehouseId,
            branchId: stock.branchId, // actual row's outlet, not dto.branchId
            movementType: 'OUT',
            referenceType: 'SALE',
            referenceId: transaction.id,
            quantityChange: -item.quantity,
            quantityBefore,
            quantityAfter,
            notes: `Sale: ${transaction.transactionNumber} - ${product.name} (${item.quantity} unit)`,
            createdBy: userId,
          },
        });

        openMovements.push({
          warehouseId: stock.warehouseId,
          productId: item.productId,
          quantityChange: -item.quantity,
          movementType: 'SOLD',
          referenceType: 'SALE',
          referenceId: transaction.id,
          createdBy: userId,
        });
      }
      await recordOpenOpnameMovements(tx, openMovements);

      // Handle payment if provided
      if (dto.payment) {
        await tx.payment.create({
          data: {
            transactionId: transaction.id,
            paymentMethod: dto.payment.method,
            amount: dto.payment.amount,
            paymentDetails: dto.payment.details || undefined,
            status: 'completed',
            paidAt: new Date(),
          },
        });
      }

      return transaction;
    });
  }

  // ════════════════════════════════════════════
  // SUPPORTING LISTS
  // ════════════════════════════════════════════

  // D1–D3 (PoS dropdown): resolve tiered member price from the messy
  // memberPricing shapes in the wild:
  // - { [tierId]: number | { price } } (sales-transactions path)
  // - { [tierCode|tierName lower]: { discount: price } } (product import path)
  private resolveMemberPrice(memberPricing: any, tier?: { id?: string; code?: string; name?: string } | null): number | null {
    if (!memberPricing || !tier) return null;
    const candidates: string[] = [];
    if (tier.id) candidates.push(tier.id);
    if (tier.code) {
      candidates.push(tier.code);
      candidates.push(tier.code.toLowerCase());
    }
    if (tier.name) {
      candidates.push(tier.name);
      candidates.push(tier.name.toLowerCase());
    }
    for (const key of candidates) {
      const raw = (memberPricing as Record<string, any>)[key];
      if (raw === null || raw === undefined || raw === '') continue;
      if (typeof raw === 'number' && Number.isFinite(raw)) return raw;
      if (typeof raw === 'string' && raw.trim() !== '' && Number.isFinite(Number(raw))) return Number(raw);
      if (typeof raw === 'object') {
        for (const prop of ['price', 'discount', 'amount', 'value']) {
          const v = (raw as Record<string, any>)[prop];
          if (typeof v === 'number' && Number.isFinite(v)) return v;
          if (typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v))) return Number(v);
        }
      }
    }
    return null;
  }

  private num(v: any): number | null {
    if (v === null || v === undefined) return null;
    if (typeof v === 'number') return Number.isFinite(v) ? v : null;
    if (typeof (v as any)?.toNumber === 'function') {
      const n = Number((v as any).toNumber());
      return Number.isFinite(n) ? n : null;
    }
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  }

  async searchProducts(query: string, limit: number = 20, warehouseId?: string, tierId?: string) {
    if (!query || query.length < 1) return [];

    const rows = await this.prisma.product.findMany({
      where: {
        ...(buildPerWordSearch(query, ['name', 'sku', 'barcode']) ?? {}),
      },
      select: {
        id: true,
        name: true,
        sku: true,
        barcode: true,
        sellingPrice: true,
        memberPricing: true,
        unitId: true,
        productStocks: warehouseId
          ? { where: { warehouseId }, select: { quantityAvailable: true } }
          : false,
      },
      take: limit,
      orderBy: { name: 'asc' },
    });
    // D1: membership price resolves against the selected customer tier.
    let tier: { id: string; code: string; name: string } | null = null;
    if (tierId) {
      try {
        tier = await this.prisma.customerTier.findUnique({
          where: { id: tierId },
          select: { id: true, code: true, name: true },
        });
      } catch {
        tier = null;
      }
    }
    // IGDERP-136 v9: warehouse-scoped stock signal for SR intake (CS has no /products/:id/stock role)
    // IGDERP-392: exact-phrase hits float to the top.
    // D1: membership price resolves against the selected customer tier.
    const ranked = rankByPhrase(rows, query, (r: any) => [r.name, r.sku, r.barcode]);
    return ranked.map((r: any) => {
      const t0 = this.num(r.sellingPrice);
      const t1 = this.resolveMemberPrice(r.memberPricing, tier);
      return {
        ...r,
        t0,
        t1,
        available:
          warehouseId && Array.isArray(r.productStocks) && r.productStocks.length > 0
            ? Number(r.productStocks[0].quantityAvailable)
            : null,
        productStocks: undefined,
      };
    });
  }

  async searchCustomers(query: string, limit: number = 20) {
    if (!query || query.length < 1) return [];

    const rows = await this.prisma.customer.findMany({
      where: {
        ...(buildPerWordSearch(query, ['name', 'phone', 'alternatePhone', 'email', 'customerCode']) ?? {}),
      },
      select: {
        id: true,
        customerCode: true,
        name: true,
        phone: true,
        alternatePhone: true,
        email: true,
        subdistrict: true,
        tierId: true, // IGDERP-187: satu nota follows customer tier
        depositBalance: true,
        tier: { select: { id: true, code: true, name: true } },
      },
      take: limit,
      orderBy: { name: 'asc' },
    });
    // IGDERP-392: exact-phrase hits float to the top.
    // D2: FE shows tier.name (DB name); D3: kontak = phone ?? alternatePhone.
    const ranked = rankByPhrase(rows, query, (r: any) => [
      r.name,
      r.phone,
      r.alternatePhone,
      r.email,
      r.customerCode,
    ]);
    return ranked.map((r: any) => ({
      ...r,
      tierName: r.tier?.name ?? null,
      kontak: r.phone ?? r.alternatePhone ?? null,
      deposit: this.num((r as any).depositBalance),
    }));
  }

  async listWarehouses(outletId?: string, usage?: 'pos' | 'sr') {
    // D1: warehouses now live in their own table (were branches with isWarehouse=true)
    // D5: optional outlet filter — per-page explicit branch model (no global context)
    // Outlet BAD warehouses are stored stock classification only — PoS/Smart
    // Repair can only sell from GOOD (submit path enforces it), so the
    // dropdown must not offer BAD in the first place.
    // IGDERP-393: usage filter — per-warehouse showOnPos/showOnSr toggles
    // (client Q4). Sector is exposed for the HS sector-first flow.
    const usageFilter =
      usage === 'pos' ? { showOnPos: true } : usage === 'sr' ? { showOnSr: true } : {};
    const list = await this.prisma.warehouse.findMany({
      where: {
        isActive: true,
        type: 'GOOD',
        ...usageFilter,
        ...(outletId ? { outletId } : {}),
      },
      select: { id: true, name: true, code: true, outletId: true, sector: true, showOnPos: true, showOnSr: true },
      orderBy: { name: 'asc' },
    });
    // IGDERP-260: flag warehouses locked by an unresolved FREEZE session so
    // PoS / Smart Repair dropdowns can disable them (OPEN never freezes).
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
   * IGDERP-393: shared PoS picker-eligibility check for one user id.
   * True when the user is active, assigned to the outlet, and either holds a
   * PoS-picker-flagged jabatan or (no employee row) a showOnPos branch role.
   */
  async assertSalesPersonEligible(userId: string, outletId: string): Promise<boolean> {
    const user = await this.prisma.user.findFirst({
      where: {
        id: userId,
        isActive: true,
        deletedAt: null,
        userBranches: { some: { branchId: outletId } },
      },
      include: {
        employee: { select: { position: { select: { showOnPosPicker: true } } } },
        userBranches: {
          where: { branchId: outletId },
          select: { role: { select: { showOnPos: true } } },
        },
      },
    });
    if (!user) return false;
    if ((user as any).employee?.position) {
      return (user as any).employee.position.showOnPosPicker === true;
    }
    return ((user as any).userBranches ?? []).some((ub: any) => ub.role?.showOnPos === true);
  }

  async listSalesPersons(outletId?: string) {
    // IGDERP-393: jabatan-level eligibility (Position.showOnPosPicker, client Q2)
    // replaces the role.showOnPos trigger for the PoS Sales picker — the client
    // wants CS-side staff, not SE. Users without an employee row fall back to
    // the legacy role.showOnPos trigger (IGDERP-383) so nobody vanishes.
    // Outlet scoping (D5: UserBranch filter) is unchanged.
    const outletFilter = outletId ? { branchId: outletId } : {};
    return this.prisma.user.findMany({
      where: {
        isActive: true,
        deletedAt: null,
        userBranches: {
          some: { ...outletFilter },
        },
        OR: [
          { employee: { position: { showOnPosPicker: true } } },
          {
            employee: null,
            userBranches: { some: { role: { showOnPos: true }, ...outletFilter } },
          },
        ],
      },
      select: {
        id: true,
        fullName: true,
        email: true,
        username: true,
      },
      orderBy: { fullName: 'asc' },
    });
  }

  async listPaymentTerms() {
    return this.prisma.paymentTerm.findMany({
      where: { isActive: true },
      select: { id: true, name: true, days: true, code: true },
      orderBy: { name: 'asc' },
    });
  }

  // IGDERP-388: POS Metode Bayar dropdown — live master rows enabled for POS.
  async listPaymentMethods() {
    return this.prisma.paymentMethod.findMany({
      where: { isActive: true, deletedAt: null, showInPos: true },
      select: { id: true, code: true, name: true },
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
    });
  }

  async listCustomerTypes() {
    return this.prisma.customerType.findMany({
      where: { isActive: true },
      select: { id: true, name: true, code: true },
      orderBy: { name: 'asc' },
    });
  }

  async listBranches() {
    return this.prisma.branch.findMany({
      where: outletOnlyWhere(),
      select: { id: true, name: true, code: true },
      orderBy: { name: 'asc' },
    });
  }

  // IGDERP-244: bulk catalog for offline PoS (stored on page render, searched
  // locally when offline). Same drop-in shapes as searchProducts/searchCustomers.
  // No pagination — outlet catalogs are small (tens of rows); hard cap as guard.
  async getCatalog(warehouseId?: string) {
    const products = await this.prisma.product.findMany({
      where: { isActive: true },
      select: {
        id: true,
        name: true,
        sku: true,
        barcode: true,
        sellingPrice: true,
        memberPricing: true,
        unitId: true,
        productStocks: warehouseId
          ? { where: { warehouseId }, select: { quantityAvailable: true } }
          : false,
      },
      take: 5000,
      orderBy: { name: 'asc' },
    });
    const customers = await this.prisma.customer.findMany({
      where: { isActive: true },
      select: {
        id: true,
        customerCode: true,
        name: true,
        phone: true,
        alternatePhone: true,
        email: true,
        subdistrict: true,
        tierId: true,
        depositBalance: true,
        tier: { select: { id: true, code: true, name: true } },
      },
      take: 5000,
      orderBy: { name: 'asc' },
    });
    return {
      products: products.map((r: any) => ({
        ...r,
        t0: this.num(r.sellingPrice),
        // t1 resolved client-side against the selected customer tier
        // (catalog is tier-agnostic); memberPricing ships raw for offline.
        t1: null,
        available:
          warehouseId && Array.isArray(r.productStocks) && r.productStocks.length > 0
            ? Number(r.productStocks[0].quantityAvailable)
            : null,
        productStocks: undefined,
      })),
      customers: customers.map((r: any) => ({
        ...r,
        tierName: r.tier?.name ?? null,
        kontak: r.phone ?? r.alternatePhone ?? null,
        deposit: this.num((r as any).depositBalance),
      })),
      warehouseId: warehouseId ?? null,
      cachedAt: new Date().toISOString(),
    };
  }
}
