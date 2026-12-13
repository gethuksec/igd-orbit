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

  async searchProducts(query: string, limit: number = 20, warehouseId?: string) {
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
        unitId: true,
        productStocks: warehouseId
          ? { where: { warehouseId }, select: { quantityAvailable: true } }
          : false,
      },
      take: limit,
      orderBy: { name: 'asc' },
    });
    // IGDERP-136 v9: warehouse-scoped stock signal for SR intake (CS has no /products/:id/stock role)
    // IGDERP-392: exact-phrase hits float to the top.
    const ranked = rankByPhrase(rows, query, (r: any) => [r.name, r.sku, r.barcode]);
    return ranked.map((r: any) => ({
      ...r,
      available:
        warehouseId && Array.isArray(r.productStocks) && r.productStocks.length > 0
          ? Number(r.productStocks[0].quantityAvailable)
          : null,
      productStocks: undefined,
    }));
  }

  async searchCustomers(query: string, limit: number = 20) {
    if (!query || query.length < 1) return [];

    const rows = await this.prisma.customer.findMany({
      where: {
        ...(buildPerWordSearch(query, ['name', 'phone', 'email', 'customerCode']) ?? {}),
      },
      select: {
        id: true,
        customerCode: true,
        name: true,
        phone: true,
        email: true,
        subdistrict: true,
        tierId: true, // IGDERP-187: satu nota follows customer tier
      },
      take: limit,
      orderBy: { name: 'asc' },
    });
    // IGDERP-392: exact-phrase hits float to the top.
    return rankByPhrase(rows, query, (r: any) => [
      r.name,
      r.phone,
      r.email,
      r.customerCode,
    ]);
  }

  async listWarehouses(outletId?: string) {
    // D1: warehouses now live in their own table (were branches with isWarehouse=true)
    // D5: optional outlet filter — per-page explicit branch model (no global context)
    // Outlet BAD warehouses are stored stock classification only — PoS/Smart
    // Repair can only sell from GOOD (submit path enforces it), so the
    // dropdown must not offer BAD in the first place.
    const list = await this.prisma.warehouse.findMany({
      where: {
        isActive: true,
        type: 'GOOD',
        ...(outletId ? { outletId } : {}),
      },
      select: { id: true, name: true, code: true, outletId: true },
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

  async listSalesPersons(outletId?: string) {
    // IGDERP-383: per-role PoS visibility trigger (roles.showOnPos, toggled in
    // Roles admin). Replaces the hardcoded ['CSO','SPV','HS','SMO','CS'] list —
    // CSO/bare SPV are retired codes, SMO holds no users, and the sales team
    // (SE/AS-SE) was excluded while service-chain CS filled the dropdown.
    // Outlet scoping (D5: UserBranch filter) is unchanged.
    return this.prisma.user.findMany({
      where: {
        isActive: true,
        deletedAt: null,
        userBranches: {
          some: {
            role: {
              showOnPos: true,
            },
            ...(outletId ? { branchId: outletId } : {}),
          },
        },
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
        email: true,
        subdistrict: true,
        tierId: true,
      },
      take: 5000,
      orderBy: { name: 'asc' },
    });
    return {
      products: products.map((r: any) => ({
        ...r,
        available:
          warehouseId && Array.isArray(r.productStocks) && r.productStocks.length > 0
            ? Number(r.productStocks[0].quantityAvailable)
            : null,
        productStocks: undefined,
      })),
      customers,
      warehouseId: warehouseId ?? null,
      cachedAt: new Date().toISOString(),
    };
  }
}
