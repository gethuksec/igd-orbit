import {
  Injectable,
  BadRequestException,
  NotFoundException,
  Optional,
  Logger,
} from '@nestjs/common';
import { PrismaService } from '../../shared/services';
import { resolveProductPriceView } from '../../shared/utils/tier-pricing';
import { outletOnlyWhere } from '../../shared/utils/outlet-scope';
import { assertNoFreezeOpname, FREEZE_BLOCKED_STATUSES } from '../inventory/opname-freeze.guard';
import { recordOpenOpnameMovements } from '../inventory/opname-movement.recorder';
import type { OpenMovementEntry } from '../inventory/opname-movement.recorder';
import { CreatePosTransactionDto } from './dto/create-pos-transaction.dto';
import { PosTransferOutletService } from './pos-transfer-outlet.service';
import {
  BranchFilter,
  toPrismaBranchWhere,
} from '../../common/branch-access.util';
import { MandatoryRulesService } from '../mandatory-rules/mandatory-rules.service';
import {
  nextSalesInvoiceNumber,
  retryOnUniqueCollision,
} from '../sales/invoice-number.util';
import { resolvePaymentMethodOrThrow } from '../payment-methods/payment-methods.service';
import { CoaResolverService } from '../finance/services/coa-resolver.service';
import {
  JournalEntriesService,
  PostAutoEntryLineInput,
} from '../finance/services/journal-entries.service';
import { CostingService } from '../costing/costing.service';
import { CustomersService } from '../customers/customers.service';
import {
  buildPerWordSearch,
  rankByPhrase,
} from '../../shared/services/search.utils';
import {
  buildStaffPickerWhere,
  GLOBAL_STAFF_ROLE_CODES,
  isStaffPickerEligible,
} from './pos-staff-eligibility';

const POS_MANUAL_PRICE_NOTE = '__pos_manual_price__';

@Injectable()
export class PosService {
  private readonly logger = new Logger(PosService.name);

  constructor(
    private prisma: PrismaService,
    @Optional() private readonly mandatoryRules?: MandatoryRulesService,
    @Optional() private readonly coaResolver?: CoaResolverService,
    @Optional() private readonly journalEntries?: JournalEntriesService,
    @Optional() private readonly costing?: CostingService,
    @Optional() private readonly transferOutlet?: PosTransferOutletService,
    @Optional() private readonly customersService?: CustomersService,
  ) {}

  private async maybeCheckCustomerTierUpgrade(tx: {
    status?: string;
    paymentStatus?: string;
    isTransferOutlet?: boolean;
    transactionType?: string;
    customerId?: string | null;
  }): Promise<void> {
    if (
      !this.customersService ||
      !tx.customerId ||
      tx.status !== 'completed' ||
      tx.paymentStatus !== 'paid' ||
      tx.isTransferOutlet ||
      tx.transactionType === 'service'
    ) {
      return;
    }
    try {
      await this.customersService.checkAndUpgradeTier(tx.customerId);
    } catch (error) {
      this.logger.warn(
        `Failed to check customer tier upgrade for ${tx.customerId}: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  }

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

    // Branch must be an active sales outlet.
    if (this.prisma.branch?.findUnique) {
      const branch = await this.prisma.branch.findUnique({
        where: { id: dto.branchId },
      });
      if (branch === null) {
        throw new BadRequestException('Cabang tidak ditemukan');
      }
      if (branch && (branch.isActive === false || (branch as any).type === 'NON_SALES')) {
        throw new BadRequestException(
          'Cabang non-sales atau tidak aktif tidak dapat digunakan untuk transaksi POS',
        );
      }
    }

    // IGDERP-334: capability gate — configured roles only (zero rows = legacy).
    let resolved: {
      configured: boolean;
      legacy?: boolean;
      caps: Record<string, boolean>;
    } | null = null;
    if (
      !roleCodes.includes('SUPERADMIN') &&
      typeof this.mandatoryRules?.resolveForRequest === 'function'
    ) {
      resolved = (await this.mandatoryRules.resolveForRequest(roleCodes, 'pos')) ?? null;
      if (resolved?.configured) {
        const status = dto.status || (dto.payment ? 'completed' : 'pending');
        if (typeof this.mandatoryRules.assertPosCapabilities === 'function') {
          this.mandatoryRules.assertPosCapabilities(dto, resolved.caps, {
            completed: status === 'completed' || status === 'held',
          });
        }
      }
    }
    this.checkTransferOutletRoleCapability(dto, resolved, roleCodes);

    // IGDERP-387: term gate — system Tunai always allowed; non-Tunai needs the
    // role in the term's allow-list (term master is the single source of truth).
    const term = this.mandatoryRules
      ? await this.mandatoryRules.assertTermChoice(dto.paymentTermId, roleCodes)
      : await this.lookupPaymentTerm(this.prisma, dto.paymentTermId);
    const isTransferOutlet = dto.isTransferOutlet === true;
    if (term && !term.isSystem && dto.payment && !isTransferOutlet) {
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
      include: {
        productStocks: { where: { warehouseId: stockWarehouseId } },
        tierPrices: { include: { tier: { select: { level: true, code: true } } } },
      },
    });
    const productMap = new Map(products.map((p) => [p.id, p]));
    for (const item of dto.items) {
      if (!productMap.has(item.productId)) {
        throw new BadRequestException(`Product ${item.productId} not found`);
      }
    }
    const customerTierId = await this.resolveCustomerTierId(
      this.prisma,
      dto.customerId,
    );
    this.assertItemPrices(dto.items as any, productMap, customerTierId);

    // Shipping consistency: shipping fields only when isShipped is enabled.
    const isShipped = Boolean(dto.isShipped);
    const trimmedTracking = dto.trackingNumber?.trim() || null;
    const trimmedAddress = dto.shippingAddress?.trim() || null;
    const rawShippingCost = dto.shippingCost ?? 0;
    if (
      !isShipped &&
      (dto.expeditionId ||
        dto.shippingBearer ||
        rawShippingCost > 0 ||
        trimmedTracking ||
        trimmedAddress)
    ) {
      throw new BadRequestException(
        'Aktifkan Barang Dikirim untuk mengisi data pengiriman',
      );
    }
    if (isShipped) {
      if (!dto.expeditionId) {
        throw new BadRequestException(
          'Ekspedisi wajib dipilih jika barang dikirim',
        );
      }
      const expedition = await this.prisma.expedition.findFirst({
        where: { id: dto.expeditionId, isActive: true, deletedAt: null },
        select: { id: true },
      });
      if (!expedition) {
        throw new BadRequestException('Ekspedisi tidak ditemukan atau tidak aktif');
      }
      if (dto.shippingBearer !== 'BUYER' && dto.shippingBearer !== 'NONE') {
        throw new BadRequestException(
          'Ongkir wajib dipilih jika barang dikirim',
        );
      }
      if (dto.shippingBearer === 'NONE' && rawShippingCost > 0) {
        throw new BadRequestException(
          'Nominal ongkir harus 0 jika Tanpa Ongkir',
        );
      }
    }
    const shippingCost =
      isShipped && dto.shippingBearer === 'BUYER' ? rawShippingCost : 0;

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
    const total = subtotalAfterDiscount + taxAmount + shippingCost;

    // Transfer Outlet (Flow A): DP is optional on non-system credit terms and
    // must be strictly smaller than the grand total.
    let dpAmount = 0;
    const isCreditTerm = !!(term && !term.isSystem);
    if (isTransferOutlet && dto.payment) {
      dpAmount = Number(dto.payment.amount ?? 0);
      if (!Number.isFinite(dpAmount) || dpAmount < 0 || dpAmount >= total) {
        throw new BadRequestException(
          'Uang muka (DP) untuk Transfer Outlet Kredit harus lebih kecil dari total transaksi',
        );
      }
    }
    const paymentStatus = isTransferOutlet
      ? isCreditTerm
        ? dpAmount > 0
          ? 'partial'
          : 'pending'
        : dto.payment
          ? 'paid'
          : 'pending'
      : term && !term.isSystem
        ? 'pending'
        : dto.payment
          ? 'paid'
          : 'pending';

    // T21: draft saves (status 'held') have no payment; completed otherwise
    const status = dto.status || (dto.payment ? 'completed' : 'pending');

    // IGDERP-387: due date is derived from the term — Tunai carries none.
    const invoiceDate = dto.invoiceDate ? new Date(dto.invoiceDate) : new Date();
    const derivedDueDate =
      term && !term.isSystem
        ? new Date(invoiceDate.getTime() + term.days * 86400000)
        : null;

    const result = await retryOnUniqueCollision(async () => {
      const transactionNumber = await nextSalesInvoiceNumber(this.prisma);
      return this.prisma.$transaction(async (tx) => {
      let transferValidation: any = null;
      if (isTransferOutlet) {
        if (!this.transferOutlet) {
          throw new BadRequestException('Layanan Transfer Outlet tidak tersedia');
        }
        transferValidation = await this.transferOutlet.validateTransferOutlet(
          tx as any,
          {
            branchId: dto.branchId,
            customerId: dto.customerId || null,
            paymentTermId: dto.paymentTermId || null,
            paymentTerm: term,
            isManualNote: dto.isManualNote === true,
            targetWarehouseId: dto.targetWarehouseId || null,
            dpAmount,
            grandTotal: total,
            items: dto.items,
            products,
            requireStock: status !== 'draft',
            sourceWarehouseId: stockWarehouseId,
          },
        );
      }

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
          isShipped,
          expeditionId: isShipped ? dto.expeditionId! : null,
          shippingBearer: isShipped ? dto.shippingBearer! : null,
          shippingCost,
          trackingNumber: isShipped ? trimmedTracking : null,
          shippingAddress: isShipped ? trimmedAddress : null,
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
          paymentStatus: status === 'draft' ? 'pending' : paymentStatus,
          receiptNotes: dto.receiptNotes || null,
          internalNotes: dto.internalNotes || dto.keterangan || null,
          isTransferOutlet,
          targetBranchId: transferValidation?.targetBranch?.id ?? null,
          targetWarehouseId: isTransferOutlet ? dto.targetWarehouseId || null : null,
          isManualNote: dto.isManualNote === true,
          downPaymentAmount: dpAmount,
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
                batchNumber: item.batchNumber ?? null,
                serialNumber: item.serialNumber ?? null,
                notes:
                  status === 'draft' || status === 'held'
                    ? this.withManualPriceNote(null, item.isManualPrice === true)
                    : null,
              };
            }),
          },
        },
        include: {
          items: {
            include: {
              product: {
                select: {
                  id: true,
                  name: true,
                  sku: true,
                  barcode: true,
                  tierPrices: {
                    include: { tier: { select: { level: true, code: true } } },
                  },
                },
              },
            },
          },
          customer: {
            include: {
              tier: { select: { id: true, code: true, name: true, level: true } },
            },
          },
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

      // True POS draft: persist header + items only. No stock, FIFO, payment,
      // GL, or buyer PO/GR side effects until finalize.
      if (status === 'draft') {
        return {
          ...(transaction as any),
          items: Array.isArray((transaction as any)?.items)
            ? (transaction as any).items.map((item: any) =>
                this.serializeDraftItem(item),
              )
            : (transaction as any)?.items,
        };
      }

      const transferCredit = isTransferOutlet && isCreditTerm;
      const paymentRows: Array<{
        method: string;
        amount: number;
        details?: any;
      }> = transferCredit
        ? dpAmount > 0 && dto.payment
          ? [
              {
                method: dto.payment.method,
                amount: dpAmount,
                details: dto.payment.details,
              },
            ]
          : []
        : Array.isArray(dto.payments) && dto.payments.length > 0
          ? dto.payments
          : dto.payment
            ? [dto.payment]
            : [];

      await this.finalizeTransaction(tx as any, {
        transaction,
        items: dto.items.map((item) => ({
          productId: item.productId,
          quantity: item.quantity,
          unitPrice: item.unitPrice,
          discountAmount: item.discountAmount || 0,
          batchNumber: item.batchNumber ?? null,
          serialNumber: item.serialNumber ?? null,
        })),
        productMap,
        warehouseId: stockWarehouseId,
        branchId: dto.branchId,
        term,
        subtotal,
        discountValue,
        taxAmount,
        shippingCost,
        total,
        isTransferOutlet,
        dpAmount,
        dpMethod: transferCredit ? dto.payment?.method ?? null : null,
        paymentRows,
        settlementComponents: this.resolveSettlementComponents(dto),
        userId,
        status,
        transferValidation,
      });

      return transaction;
      });
    });
    await this.maybeCheckCustomerTierUpgrade(result);
    return result;
  }

  private checkTransferOutletRoleCapability(
    dto: { isTransferOutlet?: boolean; targetWarehouseId?: string },
    resolved: { legacy?: boolean; caps?: Record<string, boolean> } | null,
    roleCodes: string[],
  ): void {
    const wantsTransfer =
      dto.isTransferOutlet === true ||
      Boolean(dto.targetWarehouseId && dto.targetWarehouseId.trim());
    if (!wantsTransfer) return;
    if (roleCodes.includes('SUPERADMIN') || resolved?.legacy === true) return;
    if (resolved && resolved.caps?.transfer_outlet !== true) {
      throw new BadRequestException(
        'Transfer Outlet tidak diizinkan untuk peran ini',
      );
    }
  }

  private async lookupPaymentTerm(db: any, paymentTermId?: string | null): Promise<any> {
    if (!paymentTermId || !db?.paymentTerm) return null;
    if (typeof db.paymentTerm.findUnique === 'function') {
      return db.paymentTerm.findUnique({ where: { id: paymentTermId } });
    }
    if (typeof db.paymentTerm.findFirst === 'function') {
      return db.paymentTerm.findFirst({ where: { id: paymentTermId } });
    }
    return null;
  }

  private async finalizeTransaction(
    tx: any,
    ctx: {
      transaction: any;
      items: Array<{
        productId: string;
        quantity: number;
        unitPrice: number;
        discountAmount?: number;
        subtotal?: number;
        batchNumber?: string | null;
        serialNumber?: string | null;
      }>;
      productMap: Map<string, any>;
      warehouseId: string;
      branchId: string;
      term: any;
      subtotal: number;
      discountValue: number;
      taxAmount: number;
      shippingCost: number;
      total: number;
      isTransferOutlet: boolean;
      dpAmount: number;
      dpMethod?: string | null;
      paymentRows: Array<{ method: string; amount: number; details?: any }>;
      settlementComponents: Array<{ method: string; amount: number }>;
      userId: string;
      status: string;
      transferValidation?: any;
    },
  ) {
    const {
      transaction,
      items,
      productMap,
      warehouseId: stockWarehouseId,
      branchId,
      term,
      subtotal,
      discountValue,
      taxAmount,
      shippingCost,
      total,
      isTransferOutlet,
      dpAmount,
      userId,
    } = ctx;

    // Deduct stock + create OUT/SALE movement (mirror sales-transactions.service.ts)
    // IGDERP-235 (OP3): collect outlet movements for OPEN opname sessions
    const openMovements: OpenMovementEntry[] = [];
    let totalCogs = 0;
    for (const item of items) {
      const product = productMap.get(item.productId)!;
      const stock = product.productStocks?.[0];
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

      // IGDERP-385: consume oldest cost lots so COGS matches FIFO (falls back
      // to Harga Modal when no cost layer backs the sale).
      const fifo = this.costing
        ? await this.costing.consumeFifo(tx as any, {
            productId: item.productId,
            warehouseId: stock.warehouseId,
            quantity: item.quantity,
            referenceType: 'SALE',
            referenceId: transaction.id,
            fallbackUnitCost: (product as any).costPrice ?? 0,
          })
        : null;
      const unitCost = fifo
        ? this.num(fifo.unitCost) ?? 0
        : this.num((product as any).costPrice) ?? 0;
      totalCogs += unitCost * item.quantity;

      await tx.stockMovement.create({
        data: {
          productId: item.productId,
          warehouseId: stock.warehouseId,
          movementType: 'OUT',
          referenceType: 'SALE',
          referenceId: transaction.id,
          quantityChange: -item.quantity,
          quantityBefore,
          quantityAfter,
          unitCost: fifo ? fifo.unitCost : null,
          batchNumber: item.batchNumber ?? null,
          serialNumber: item.serialNumber ?? null,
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

    // Handle payment(s)
    for (const payment of ctx.paymentRows) {
      await tx.payment.create({
        data: {
          transactionId: transaction.id,
          paymentMethod: payment.method,
          amount: payment.amount,
          paymentDetails: payment.details || undefined,
          status: 'completed',
          paidAt: new Date(),
        },
      });
    }

    // Atomic CoA posting: errors propagate so the whole sale rolls back.
    if (this.coaResolver && this.journalEntries) {
      const subtotalCents = this.toCents(
        this.num((transaction as any).subtotal) ?? subtotal,
      );
      const discountCents = this.toCents(
        this.num((transaction as any).discountAmount) ?? discountValue,
      );
      const taxCents = this.toCents(
        this.num((transaction as any).taxAmount) ?? taxAmount,
      );
      const shippingCents = this.toCents(
        this.num((transaction as any).shippingCost) ?? shippingCost,
      );
      const netCents =
        subtotalCents - discountCents + taxCents + shippingCents;
      const cogsCents = this.toCents(totalCogs);

      const lines: PostAutoEntryLineInput[] = [];
      const settlementByAccount = new Map<string, number>();
      const addSettlement = async (
        paymentMethod: string,
        amountCents: number,
        isCreditTerm: boolean,
      ) => {
        if (amountCents <= 0) return;
        const account = await this.coaResolver!.resolveSettlementAccount(tx, {
          branchId,
          line: 'SPP',
          paymentMethod,
          isCreditTerm,
        });
        settlementByAccount.set(
          account.id,
          (settlementByAccount.get(account.id) ?? 0) + amountCents,
        );
      };

      const creditTerm = !!(term && !term.isSystem);
      const components = ctx.settlementComponents;
      const dpCents = this.toCents(dpAmount);
      let remainingCents = netCents;
      if (remainingCents > 0) {
        if (creditTerm) {
          if (isTransferOutlet && dpCents > 0) {
            const takeDp = Math.min(dpCents, remainingCents);
            await addSettlement(
              ctx.dpMethod ?? components[0]?.method ?? 'cash',
              takeDp,
              false,
            );
            remainingCents -= takeDp;
          }
          if (remainingCents > 0) {
            await addSettlement('credit', remainingCents, true);
            remainingCents = 0;
          }
        } else if (components.length === 0) {
          await addSettlement('credit', remainingCents, true);
          remainingCents = 0;
        } else {
          for (const component of components) {
            if (remainingCents <= 0) break;
            const componentCents = this.toCents(component.amount);
            if (componentCents <= 0) continue;
            const take = Math.min(componentCents, remainingCents);
            await addSettlement(
              component.method,
              take,
              component.method === 'credit',
            );
            remainingCents -= take;
          }
          if (remainingCents > 0) {
            await addSettlement('credit', remainingCents, true);
            remainingCents = 0;
          }
        }
      }

      const reference = transaction.transactionNumber ?? transaction.id;
      for (const [accountId, cents] of settlementByAccount) {
        lines.push({
          accountId,
          debitAmount: this.fromCents(cents),
          creditAmount: 0,
          lineDescription: `Settlement for POS sale ${reference}`,
          branchId,
        });
      }

      if (discountCents > 0) {
        const discountAccount = await this.coaResolver.resolve(
          tx,
          'SALES_DISCOUNT',
          { branchId },
        );
        lines.push({
          accountId: discountAccount.id,
          debitAmount: this.fromCents(discountCents),
          creditAmount: 0,
          lineDescription: `Sales discount for POS sale ${reference}`,
          branchId,
        });
      }

      const revenueAccount = await this.coaResolver.resolve(
        tx,
        'SALES_REVENUE_SPP',
        { branchId },
      );
      if (subtotalCents > 0) {
        lines.push({
          accountId: revenueAccount.id,
          debitAmount: 0,
          creditAmount: this.fromCents(subtotalCents),
          lineDescription: `Sales revenue for POS sale ${reference}`,
          branchId,
        });
      }

      if (taxCents > 0) {
        const taxAccount = await this.coaResolver.resolve(tx, 'PPN_OUT', {
          branchId,
        });
        lines.push({
          accountId: taxAccount.id,
          debitAmount: 0,
          creditAmount: this.fromCents(taxCents),
          lineDescription: `Output VAT for POS sale ${reference}`,
          branchId,
        });
      }

      if (shippingCents > 0) {
        const shippingAccount = await this.coaResolver.resolve(
          tx,
          'SALES_SHIPPING',
          { branchId },
        );
        lines.push({
          accountId: shippingAccount.id,
          debitAmount: 0,
          creditAmount: this.fromCents(shippingCents),
          lineDescription: `Shipping revenue for POS sale ${reference}`,
          branchId,
        });
      }

      if (cogsCents > 0) {
        const cogsAccount = await this.coaResolver.resolve(tx, 'COGS', {
          branchId,
        });
        const inventoryAccount = await this.coaResolver.resolve(
          tx,
          'INVENTORY',
          { branchId },
        );
        lines.push({
          accountId: cogsAccount.id,
          debitAmount: this.fromCents(cogsCents),
          creditAmount: 0,
          lineDescription: `COGS for POS sale ${reference}`,
          branchId,
        });
        lines.push({
          accountId: inventoryAccount.id,
          debitAmount: 0,
          creditAmount: this.fromCents(cogsCents),
          lineDescription: `Inventory reduction for POS sale ${reference}`,
          branchId,
        });
      }

      if (lines.length >= 2) {
        await this.journalEntries.postAutoEntry(tx, {
          entryDate: (transaction as any).transactionDate ?? new Date(),
          description: `POS sale ${reference}`,
          referenceType: 'pos_sale',
          referenceId: transaction.id,
          createdBy: userId,
          lines,
        });
      }
    }

    if (
      isTransferOutlet &&
      ctx.status === 'completed' &&
      this.transferOutlet &&
      ctx.transferValidation
    ) {
      await this.transferOutlet.executeOnFinalize(tx, {
        sale: transaction,
        sellerBranch: ctx.transferValidation.sellerBranch,
        targetBranch: ctx.transferValidation.targetBranch,
        sellerSupplier: ctx.transferValidation.sellerSupplier,
        targetWarehouse: ctx.transferValidation.targetWarehouse,
        paymentTerm: term,
        items: items.map((item) => {
          const quantity = Number(item.quantity);
          const unitPrice = Number(item.unitPrice ?? 0);
          const itemDiscount = Number(item.discountAmount ?? 0);
          const itemSubtotal =
            item.subtotal !== undefined && item.subtotal !== null
              ? Number(item.subtotal)
              : unitPrice * quantity - itemDiscount;
          return {
            productId: item.productId,
            quantity,
            unitPrice,
            discountAmount: itemDiscount,
            subtotal: itemSubtotal,
            itemNetUnitPrice: quantity > 0 ? itemSubtotal / quantity : unitPrice,
            batchNumber: item.batchNumber ?? null,
            serialNumber: item.serialNumber ?? null,
          };
        }),
        subtotal,
        discountAmount: discountValue,
        taxAmount,
        shippingCost,
        totalAmount: total,
        dpAmount,
        dpMethod: ctx.dpMethod ?? ctx.paymentRows[0]?.method ?? null,
        userId,
      });
    }
  }

  // ════════════════════════════════════════════
  // TRUE POS DRAFTS
  // ════════════════════════════════════════════

  private branchScopeWhere(
    branchFilter?: BranchFilter,
  ): string | { in: string[] } | undefined {
    if (!branchFilter) return undefined;
    return branchFilter.branchId ?? toPrismaBranchWhere(branchFilter);
  }

  async getDraftAccessScope(
    id: string,
  ): Promise<{ id: string; branchId: string | null }> {
    const draft = await this.prisma.salesTransaction.findUnique({
      where: { id },
      select: { id: true, branchId: true },
    });
    if (!draft) throw new NotFoundException('Draft transaksi tidak ditemukan');
    return { id: draft.id, branchId: draft.branchId ?? null };
  }

  async getWarehouseBranchId(warehouseId: string): Promise<string | null> {
    const warehouse = await this.prisma.warehouse.findUnique({
      where: { id: warehouseId },
      select: { outletId: true },
    });
    return warehouse?.outletId ?? null;
  }

  async listDrafts(branchFilter?: BranchFilter) {
    const branchWhere = this.branchScopeWhere(branchFilter);
    const drafts = await this.prisma.salesTransaction.findMany({
      where: {
        status: 'draft',
        ...(branchWhere !== undefined ? { branchId: branchWhere } : {}),
      },
      include: {
        items: {
          include: {
            product: {
              select: {
                id: true,
                name: true,
                sku: true,
                barcode: true,
                tierPrices: {
                  include: { tier: { select: { level: true, code: true } } },
                },
              },
            },
          },
        },
        customer: {
          include: {
            tier: { select: { id: true, code: true, name: true, level: true } },
          },
        },
        branch: true,
        warehouse: true,
        targetBranch: true,
        targetWarehouse: true,
      },
      orderBy: { updatedAt: 'desc' },
    });
    const termIds = Array.from(
      new Set<string>(
        drafts
          .map((d: any) => d.paymentTermId)
          .filter((id: any): id is string => typeof id === 'string' && id.length > 0),
      ),
    );
    const terms = termIds.length
      ? await this.prisma.paymentTerm.findMany({
          where: { id: { in: termIds } },
        })
      : [];
    const termById = new Map<string, any>(terms.map((t: any) => [t.id, t]));
    return {
      data: drafts.map((d: any) => ({
        ...d,
        items: Array.isArray(d.items)
          ? d.items.map((item: any) => this.serializeDraftItem(item))
          : d.items,
        paymentTerm: d.paymentTermId ? termById.get(d.paymentTermId) ?? null : null,
      })),
    };
  }

  async getDraft(id: string) {
    const draft = await this.prisma.salesTransaction.findUnique({
      where: { id },
      include: {
        items: {
          include: {
            product: {
              select: {
                id: true,
                name: true,
                sku: true,
                barcode: true,
                tierPrices: {
                  include: { tier: { select: { level: true, code: true } } },
                },
              },
            },
          },
        },
        payments: true,
        customer: {
          include: {
            tier: { select: { id: true, code: true, name: true, level: true } },
          },
        },
        branch: true,
        warehouse: true,
        targetBranch: true,
        targetWarehouse: true,
      },
    });
    if (!draft) throw new NotFoundException('Draft transaksi tidak ditemukan');
    if ((draft as any).status !== 'draft') {
      throw new BadRequestException('Transaksi ini bukan draft');
    }
    const paymentTerm = (draft as any).paymentTermId
      ? await this.prisma.paymentTerm.findUnique({
          where: { id: (draft as any).paymentTermId },
        })
      : null;
    return {
      ...(draft as any),
      items: Array.isArray((draft as any).items)
        ? (draft as any).items.map((item: any) => this.serializeDraftItem(item))
        : (draft as any).items,
      paymentTerm,
    };
  }

  async updateDraft(
    id: string,
    dto: CreatePosTransactionDto,
    _userId: string,
    roleCodes: string[] = [],
  ) {
    return this.prisma.$transaction(async (tx) => {
      const existing: any = await tx.salesTransaction.findUnique({
        where: { id },
        include: { items: true },
      });
      if (!existing) throw new NotFoundException('Draft transaksi tidak ditemukan');
      if (existing.status !== 'draft') {
        throw new BadRequestException(
          'Hanya transaksi berstatus draft yang dapat diubah',
        );
      }

      const isTransferOutlet =
        dto.isTransferOutlet !== undefined
          ? dto.isTransferOutlet === true
          : existing.isTransferOutlet === true;
      const effectiveTargetWarehouseIdForGate =
        dto.targetWarehouseId !== undefined
          ? dto.targetWarehouseId
          : existing.targetWarehouseId;
      let resolved: {
        configured?: boolean;
        legacy?: boolean;
        caps?: Record<string, boolean>;
      } | null = null;
      if (
        !roleCodes.includes('SUPERADMIN') &&
        typeof this.mandatoryRules?.resolveForRequest === 'function'
      ) {
        resolved =
          (await this.mandatoryRules.resolveForRequest(roleCodes, 'pos')) ?? null;
      }
      this.checkTransferOutletRoleCapability(
        {
          isTransferOutlet,
          targetWarehouseId: effectiveTargetWarehouseIdForGate ?? undefined,
        },
        resolved,
        roleCodes,
      );
      if (resolved?.configured === true && resolved.caps?.draf !== true) {
        throw new BadRequestException(
          'Simpan draf tidak diizinkan untuk peran ini',
        );
      }

      if (
        existing.isTransferOutlet === true &&
        dto.isTransferOutlet !== false &&
        dto.paymentTermId !== undefined &&
        dto.paymentTermId !== existing.paymentTermId
      ) {
        throw new BadRequestException(
          'Termin tidak boleh diganti setelah transaksi memakai Transfer Outlet',
        );
      }

      const branchId = dto.branchId ?? existing.branchId;
      const branch = await tx.branch.findUnique({ where: { id: branchId } });
      if (
        !branch ||
        branch.isActive === false ||
        branch.type === 'NON_SALES'
      ) {
        throw new BadRequestException(
          'Cabang non-sales atau tidak aktif tidak dapat digunakan untuk transaksi POS',
        );
      }

      const effectivePaymentTermId =
        dto.paymentTermId !== undefined
          ? dto.paymentTermId
          : existing.paymentTermId;
      const term = this.mandatoryRules
        ? await this.mandatoryRules.assertTermChoice(
            effectivePaymentTermId ?? null,
            roleCodes,
          )
        : await this.lookupPaymentTerm(tx as any, effectivePaymentTermId);

      const effectiveWarehouseId =
        dto.warehouseId !== undefined ? dto.warehouseId : existing.warehouseId;
      const warehouse = effectiveWarehouseId
        ? await tx.warehouse.findUnique({ where: { id: effectiveWarehouseId } })
        : await tx.warehouse.findFirst({
            where: {
              outletId: branchId,
              type: 'GOOD',
              scope: 'OUTLET',
              isActive: true,
            },
            orderBy: { createdAt: 'asc' },
          });
      if (
        !warehouse ||
        warehouse.isActive === false ||
        warehouse.type !== 'GOOD' ||
        warehouse.outletId !== branchId
      ) {
        throw new BadRequestException(
          'An active GOOD warehouse belonging to the sale outlet is required',
        );
      }
      const warehouseId = warehouse.id;

      const customerId =
        dto.customerId !== undefined ? dto.customerId : existing.customerId;
      const itemInputs = dto.items
        ? dto.items.map((item) => ({
            productId: item.productId,
            quantity: Number(item.quantity),
            unitPrice: Number(item.unitPrice),
            discountAmount: Number(item.discountAmount ?? 0),
            batchNumber: item.batchNumber ?? null,
            serialNumber: item.serialNumber ?? null,
            notes: (item as any).notes ?? null,
            isManualPrice: item.isManualPrice === true,
          }))
        : (existing.items ?? []).map((item: any) => ({
            productId: item.productId,
            quantity: Number(item.quantity),
            unitPrice: Number(item.unitPrice),
            discountAmount: Number(item.discountAmount ?? 0),
            batchNumber: item.batchNumber ?? null,
            serialNumber: item.serialNumber ?? null,
            notes: item.notes ?? null,
            isManualPrice:
              item.isManualPrice === true || this.isManualPriceFromNotes(item.notes),
          }));
      if (itemInputs.length === 0) {
        throw new BadRequestException('Transaction must have at least one item');
      }

      const productIds = [...new Set(itemInputs.map((item: any) => item.productId))];
      const productDelegate = (tx as any).product ?? this.prisma.product;
      const products: any[] = productDelegate?.findMany
        ? await productDelegate.findMany({
            where: { id: { in: productIds } },
            include: {
              tierPrices: { include: { tier: { select: { level: true, code: true } } } },
            },
          })
        : [];
      const productMap = new Map(products.map((p: any) => [p.id, p]));
      for (const item of itemInputs) {
        if (!productMap.has(item.productId)) {
          throw new BadRequestException(`Product ${item.productId} not found`);
        }
      }
      const customerTierId = await this.resolveCustomerTierId(
        (tx as any).customer?.findUnique ? tx : this.prisma,
        customerId,
      );
      this.assertItemPrices(itemInputs, productMap, customerTierId);

      const isShipped =
        dto.isShipped !== undefined
          ? Boolean(dto.isShipped)
          : Boolean(existing.isShipped);
      const expeditionId =
        dto.expeditionId !== undefined ? dto.expeditionId : existing.expeditionId;
      const shippingBearer =
        dto.shippingBearer !== undefined
          ? dto.shippingBearer
          : existing.shippingBearer;
      const trimmedTracking =
        dto.trackingNumber !== undefined
          ? dto.trackingNumber?.trim() || null
          : existing.trackingNumber ?? null;
      const trimmedAddress =
        dto.shippingAddress !== undefined
          ? dto.shippingAddress?.trim() || null
          : existing.shippingAddress ?? null;
      const rawShippingCost =
        dto.shippingCost !== undefined
          ? dto.shippingCost ?? 0
          : this.num(existing.shippingCost) ?? 0;
      if (
        !isShipped &&
        (expeditionId ||
          shippingBearer ||
          rawShippingCost > 0 ||
          trimmedTracking ||
          trimmedAddress)
      ) {
        throw new BadRequestException(
          'Aktifkan Barang Dikirim untuk mengisi data pengiriman',
        );
      }
      if (isShipped) {
        if (!expeditionId) {
          throw new BadRequestException(
            'Ekspedisi wajib dipilih jika barang dikirim',
          );
        }
        const expeditionDelegate =
          (tx as any).expedition ?? this.prisma.expedition;
        const expedition = expeditionDelegate?.findFirst
          ? await expeditionDelegate.findFirst({
              where: { id: expeditionId, isActive: true, deletedAt: null },
              select: { id: true },
            })
          : null;
        if (!expedition) {
          throw new BadRequestException(
            'Ekspedisi tidak ditemukan atau tidak aktif',
          );
        }
        if (shippingBearer !== 'BUYER' && shippingBearer !== 'NONE') {
          throw new BadRequestException(
            'Ongkir wajib dipilih jika barang dikirim',
          );
        }
        if (shippingBearer === 'NONE' && rawShippingCost > 0) {
          throw new BadRequestException(
            'Nominal ongkir harus 0 jika Tanpa Ongkir',
          );
        }
      }
      const shippingCost =
        isShipped && shippingBearer === 'BUYER' ? rawShippingCost : 0;

      const subtotal = itemInputs.reduce(
        (sum: number, item: any) =>
          sum + item.quantity * item.unitPrice - item.discountAmount,
        0,
      );
      const discountValue =
        dto.discountAmount !== undefined
          ? dto.discountAmount
          : dto.discountPercentage !== undefined
            ? subtotal * (dto.discountPercentage / 100)
            : this.num(existing.discountAmount) ?? 0;
      const taxPercentage =
        dto.taxPercentage !== undefined
          ? dto.taxPercentage
          : this.num(existing.taxPercentage) ?? 11;
      const taxAmount = (subtotal - discountValue) * (taxPercentage / 100);
      const total = subtotal - discountValue + taxAmount + shippingCost;

      let dpAmount = isTransferOutlet
        ? this.num(existing.downPaymentAmount) ?? 0
        : 0;
      if (isTransferOutlet && dto.payment) {
        const amount = Number(dto.payment.amount ?? 0);
        if (!Number.isFinite(amount) || amount < 0 || amount >= total) {
          throw new BadRequestException(
            'Uang muka (DP) untuk Transfer Outlet Kredit harus lebih kecil dari total transaksi',
          );
        }
        await resolvePaymentMethodOrThrow(
          this.prisma,
          dto.payment.method,
          'pos',
        );
        dpAmount = amount;
      }

      const isManualNote =
        dto.isManualNote !== undefined
          ? dto.isManualNote === true
          : existing.isManualNote === true;
      const effectiveTargetWarehouseId =
        dto.targetWarehouseId !== undefined
          ? dto.targetWarehouseId
          : existing.targetWarehouseId;
      let transferValidation: any = null;
      if (isTransferOutlet) {
        if (!this.transferOutlet) {
          throw new BadRequestException('Layanan Transfer Outlet tidak tersedia');
        }
        transferValidation = await this.transferOutlet.validateTransferOutlet(
          tx as any,
          {
            branchId,
            customerId,
            paymentTermId: effectivePaymentTermId ?? null,
            paymentTerm: term,
            isManualNote,
            targetWarehouseId: effectiveTargetWarehouseId,
            dpAmount,
            grandTotal: total,
            items: itemInputs,
            products,
            requireStock: false,
            sourceWarehouseId: warehouseId,
          },
        );
      }

      const invoiceDate = dto.invoiceDate
        ? new Date(dto.invoiceDate)
        : existing.invoiceDate;
      const derivedDueDate =
        term && !term.isSystem
          ? invoiceDate
            ? new Date(
                new Date(invoiceDate).getTime() + term.days * 86400000,
              )
            : null
          : dto.dueDate
            ? new Date(dto.dueDate)
            : existing.dueDate;

      const updated = await tx.salesTransaction.update({
        where: { id },
        data: {
          branchId,
          customerId: customerId || null,
          paymentTermId: effectivePaymentTermId || null,
          salesPersonId:
            dto.salesPersonId !== undefined
              ? dto.salesPersonId || null
              : existing.salesPersonId,
          warehouseId,
          customerTypeId:
            dto.customerTypeId !== undefined
              ? dto.customerTypeId || null
              : existing.customerTypeId,
          isShipped,
          expeditionId: isShipped ? expeditionId! : null,
          shippingBearer: isShipped ? shippingBearer! : null,
          shippingCost,
          trackingNumber: isShipped ? trimmedTracking : null,
          shippingAddress: isShipped ? trimmedAddress : null,
          invoiceDate: invoiceDate ?? null,
          dueDate: derivedDueDate ?? null,
          status: 'draft',
          subtotal,
          discountAmount: discountValue,
          discountPercentage:
            dto.discountPercentage !== undefined
              ? dto.discountPercentage
              : this.num(existing.discountPercentage),
          taxAmount,
          taxPercentage,
          total,
          paymentStatus: 'pending',
          receiptNotes:
            dto.receiptNotes !== undefined
              ? dto.receiptNotes || null
              : existing.receiptNotes,
          internalNotes:
            dto.internalNotes !== undefined || dto.keterangan !== undefined
              ? dto.internalNotes ?? dto.keterangan ?? null
              : existing.internalNotes,
          isTransferOutlet,
          targetBranchId: isTransferOutlet
            ? transferValidation?.targetBranch?.id ?? null
            : null,
          targetWarehouseId: isTransferOutlet
            ? effectiveTargetWarehouseId ?? null
            : null,
          isManualNote,
          downPaymentAmount: dpAmount,
          items: {
            deleteMany: {},
            create: itemInputs.map((item: any) => {
              const product = productMap.get(item.productId)!;
              const itemSubtotal =
                item.quantity * item.unitPrice - item.discountAmount;
              return {
                productId: item.productId,
                productName: product.name,
                productSku: product.sku,
                quantity: item.quantity,
                unitPrice: item.unitPrice,
                discountAmount: item.discountAmount ?? 0,
                discountPercentage: null,
                subtotal: itemSubtotal,
                batchNumber: item.batchNumber ?? null,
                serialNumber: item.serialNumber ?? null,
                notes: this.withManualPriceNote(
                  (item as any).notes,
                  item.isManualPrice === true,
                ),
              };
            }),
          },
        },
        include: {
          items: {
            include: {
              product: {
                select: {
                  id: true,
                  name: true,
                  sku: true,
                  barcode: true,
                  tierPrices: {
                    include: { tier: { select: { level: true, code: true } } },
                  },
                },
              },
            },
          },
          customer: {
            include: {
              tier: { select: { id: true, code: true, name: true, level: true } },
            },
          },
          branch: true,
          warehouse: true,
          targetBranch: true,
          targetWarehouse: true,
        },
      });
      const termDelegate = (tx as any).paymentTerm ?? this.prisma.paymentTerm;
      const paymentTerm = (updated as any).paymentTermId
        ? await termDelegate?.findUnique({
            where: { id: (updated as any).paymentTermId },
          })
        : null;
      return {
        ...(updated as any),
        items: Array.isArray((updated as any)?.items)
          ? (updated as any).items.map((item: any) =>
              this.serializeDraftItem(item),
            )
          : (updated as any)?.items,
        paymentTerm,
      };
    });
  }

  async deleteDraft(id: string) {
    return this.prisma.$transaction(async (tx) => {
      const draft = await tx.salesTransaction.findUnique({ where: { id } });
      if (!draft) throw new NotFoundException('Draft transaksi tidak ditemukan');
      if (draft.status !== 'draft') {
        throw new BadRequestException(
          'Hanya transaksi berstatus draft yang dapat dihapus',
        );
      }
      await tx.salesTransactionItem.deleteMany({
        where: { transactionId: id },
      });
      await tx.salesTransaction.delete({ where: { id } });
      return { message: 'Draft transaksi berhasil dihapus' };
    });
  }

  async finalizeDraft(
    id: string,
    body:
      | {
          payment?: {
            method: string;
            amount: number;
            details?: Record<string, any>;
          };
        }
      | undefined,
    userId: string,
    roleCodes: string[] = [],
  ) {
    const result = await this.prisma.$transaction(async (tx) => {
      const draft: any = await tx.salesTransaction.findUnique({
        where: { id },
        include: { items: true, payments: true },
      });
      if (!draft) throw new NotFoundException('Draft transaksi tidak ditemukan');
      if (draft.status !== 'draft') {
        throw new BadRequestException(
          'Hanya transaksi berstatus draft yang dapat difinalisasi',
        );
      }

      let resolved: {
        configured?: boolean;
        legacy?: boolean;
        caps?: Record<string, boolean>;
      } | null = null;
      if (
        !roleCodes.includes('SUPERADMIN') &&
        typeof this.mandatoryRules?.resolveForRequest === 'function'
      ) {
        resolved =
          (await this.mandatoryRules.resolveForRequest(roleCodes, 'pos')) ?? null;
      }
      this.checkTransferOutletRoleCapability(
        {
          isTransferOutlet: draft.isTransferOutlet === true,
          targetWarehouseId: draft.targetWarehouseId ?? undefined,
        },
        resolved,
        roleCodes,
      );
      if (resolved?.configured === true) {
        if (typeof this.mandatoryRules?.assertPosCapabilities === 'function') {
          this.mandatoryRules.assertPosCapabilities(
            {
              branchId: draft.branchId ?? undefined,
              warehouseId: draft.warehouseId ?? undefined,
              paymentTermId: draft.paymentTermId ?? undefined,
              customerId: draft.customerId ?? undefined,
              salesPersonId: draft.salesPersonId ?? undefined,
              customerTypeId: draft.customerTypeId ?? undefined,
              items: (draft.items ?? []).map((item: any) => ({
                quantity: Number(item.quantity),
                unitPrice: Number(item.unitPrice),
                discountAmount: Number(item.discountAmount ?? 0),
              })),
              discountAmount: this.num(draft.discountAmount) ?? 0,
              discountPercentage:
                this.num(draft.discountPercentage) ?? undefined,
              internalNotes: draft.internalNotes ?? undefined,
              receiptNotes: draft.receiptNotes ?? undefined,
              payment: body?.payment ?? null,
              invoiceDate: draft.invoiceDate
                ? new Date(draft.invoiceDate).toISOString()
                : undefined,
              dueDate: draft.dueDate
                ? new Date(draft.dueDate).toISOString()
                : undefined,
              isShipped: draft.isShipped === true,
              expeditionId: draft.expeditionId ?? undefined,
              shippingCost: this.num(draft.shippingCost) ?? 0,
              trackingNumber: draft.trackingNumber ?? undefined,
              shippingAddress: draft.shippingAddress ?? undefined,
              shippingBearer: draft.shippingBearer ?? undefined,
              isTransferOutlet: draft.isTransferOutlet === true,
              targetWarehouseId: draft.targetWarehouseId ?? undefined,
            },
            resolved.caps ?? {},
            { completed: true },
          );
        }
      }

      const branch = await tx.branch.findUnique({
        where: { id: draft.branchId },
      });
      if (
        !branch ||
        branch.isActive === false ||
        branch.type === 'NON_SALES'
      ) {
        throw new BadRequestException(
          'Cabang non-sales atau tidak aktif tidak dapat digunakan untuk transaksi POS',
        );
      }

      const warehouse = draft.warehouseId
        ? await tx.warehouse.findUnique({ where: { id: draft.warehouseId } })
        : await tx.warehouse.findFirst({
            where: {
              outletId: draft.branchId,
              type: 'GOOD',
              scope: 'OUTLET',
              isActive: true,
            },
            orderBy: { createdAt: 'asc' },
          });
      if (
        !warehouse ||
        warehouse.isActive === false ||
        warehouse.type !== 'GOOD' ||
        warehouse.outletId !== draft.branchId
      ) {
        throw new BadRequestException(
          'An active GOOD warehouse belonging to the sale outlet is required',
        );
      }
      await assertNoFreezeOpname(tx as any, warehouse.id, 'complete a sale');

      const items = (draft.items ?? []).map((item: any) => {
        const quantity = Number(item.quantity);
        const unitPrice = Number(item.unitPrice);
        const discountAmount = Number(item.discountAmount ?? 0);
        return {
          id: item.id,
          productId: item.productId,
          quantity,
          unitPrice,
          discountAmount,
          subtotal:
            item.subtotal !== undefined && item.subtotal !== null
              ? Number(item.subtotal)
              : quantity * unitPrice - discountAmount,
          batchNumber: item.batchNumber ?? null,
          serialNumber: item.serialNumber ?? null,
          notes: item.notes ?? null,
          isManualPrice:
            item.isManualPrice === true || this.isManualPriceFromNotes(item.notes),
        };
      });
      if (items.length === 0) {
        throw new BadRequestException('Transaction must have at least one item');
      }

      const productIds: string[] = Array.from(
        new Set<string>(items.map((item: any) => item.productId)),
      );
      const products: any[] = await tx.product.findMany({
        where: { id: { in: productIds } },
        include: {
          productStocks: { where: { warehouseId: warehouse.id } },
          tierPrices: { include: { tier: { select: { level: true, code: true } } } },
        },
      });
      const productMap = new Map(products.map((p: any) => [p.id, p]));
      for (const item of items) {
        if (!productMap.has(item.productId)) {
          throw new BadRequestException(`Product ${item.productId} not found`);
        }
      }
      const customerTierId = await this.resolveCustomerTierId(
        (tx as any).customer?.findUnique ? tx : this.prisma,
        draft.customerId,
      );
      this.assertItemPrices(items, productMap, customerTierId);

      // Finalized transactions must not retain the internal manual-price marker.
      for (const item of items) {
        if (item.id && this.isManualPriceFromNotes(item.notes)) {
          const itemDelegate = (tx as any).salesTransactionItem;
          if (itemDelegate?.update) {
            await itemDelegate.update({
              where: { id: item.id },
              data: { notes: this.withManualPriceNote(item.notes, false) },
            });
          }
        }
      }

      const subtotal = this.num(draft.subtotal) ?? 0;
      const discountValue = this.num(draft.discountAmount) ?? 0;
      const taxAmount = this.num(draft.taxAmount) ?? 0;
      const shippingCost = this.num(draft.shippingCost) ?? 0;
      const total =
        this.num(draft.total) ??
        (subtotal - discountValue + taxAmount + shippingCost);

      const term = this.mandatoryRules
        ? await this.mandatoryRules.assertTermChoice(
            draft.paymentTermId,
            roleCodes,
          )
        : await this.lookupPaymentTerm(tx as any, draft.paymentTermId);
      const isTransferOutlet = draft.isTransferOutlet === true;
      const isCreditTerm = !!(term && !term.isSystem);

      let bodyPayment: {
        method: string;
        amount: number;
        details?: Record<string, any>;
      } | null = null;
      if (body?.payment) {
        const method = await resolvePaymentMethodOrThrow(
          tx as any,
          body.payment.method,
          'pos',
        );
        bodyPayment = { ...body.payment, method: method.code };
      }
      if (!isTransferOutlet && isCreditTerm && bodyPayment) {
        throw new BadRequestException(
          'Termin non-Tunai tidak boleh disertai pembayaran',
        );
      }

      let dpAmount = 0;
      let dpMethod: string | null = null;
      let paymentStatus = 'pending';
      let paymentRows: Array<{
        method: string;
        amount: number;
        details?: any;
      }> = [];
      let settlementComponents: Array<{ method: string; amount: number }> = [];
      if (isTransferOutlet) {
        if (bodyPayment) {
          dpAmount = Number(bodyPayment.amount ?? 0);
          dpMethod = bodyPayment.method;
        } else {
          dpAmount = this.num(draft.downPaymentAmount) ?? 0;
          if (dpAmount > 0) {
            const cash = await resolvePaymentMethodOrThrow(
              tx as any,
              'cash',
              'pos',
            );
            dpMethod = cash.code;
          }
        }
        if (!Number.isFinite(dpAmount) || dpAmount < 0 || dpAmount >= total) {
          throw new BadRequestException(
            'Uang muka (DP) untuk Transfer Outlet Kredit harus lebih kecil dari total transaksi',
          );
        }
        paymentStatus = dpAmount > 0 ? 'partial' : 'pending';
        if (dpAmount > 0) {
          paymentRows = [
            {
              method: dpMethod!,
              amount: dpAmount,
              details: bodyPayment?.details,
            },
          ];
        }
      } else if (bodyPayment) {
        paymentStatus = isCreditTerm ? 'pending' : 'paid';
        paymentRows = [
          {
            method: bodyPayment.method,
            amount: Number(bodyPayment.amount),
            details: bodyPayment.details,
          },
        ];
        settlementComponents = this.resolveSettlementComponents({
          payment: bodyPayment,
        } as any);
      }

      let transferValidation: any = null;
      if (isTransferOutlet) {
        if (!this.transferOutlet) {
          throw new BadRequestException('Layanan Transfer Outlet tidak tersedia');
        }
        transferValidation = await this.transferOutlet.validateTransferOutlet(
          tx as any,
          {
            branchId: draft.branchId,
            customerId: draft.customerId,
            paymentTermId: draft.paymentTermId,
            paymentTerm: term,
            isManualNote: draft.isManualNote === true,
            targetWarehouseId: draft.targetWarehouseId,
            dpAmount,
            grandTotal: total,
            items,
            products,
            requireStock: true,
            sourceWarehouseId: warehouse.id,
          },
        );
      }

      const transaction = await tx.salesTransaction.update({
        where: { id },
        data: {
          status: 'completed',
          paymentStatus,
          downPaymentAmount: dpAmount,
        },
        include: { items: true, payments: true },
      });

      await this.finalizeTransaction(tx as any, {
        transaction,
        items,
        productMap,
        warehouseId: warehouse.id,
        branchId: draft.branchId,
        term,
        subtotal,
        discountValue,
        taxAmount,
        shippingCost,
        total,
        isTransferOutlet,
        dpAmount,
        dpMethod,
        paymentRows,
        settlementComponents,
        userId,
        status: 'completed',
        transferValidation,
      });

      return transaction;
    });
    await this.maybeCheckCustomerTierUpgrade(result);
    return result;
  }

  // ════════════════════════════════════════════
  // SUPPORTING LISTS
  // ════════════════════════════════════════════

  private isManualPriceFromNotes(notes: any): boolean {
    if (typeof notes !== 'string' || !notes) return false;
    return notes
      .split(/\r?\n/)
      .some((line) => line.trim() === POS_MANUAL_PRICE_NOTE);
  }

  private withManualPriceNote(notes: any, isManual: boolean): string | null {
    const lines =
      typeof notes === 'string' && notes.length > 0
        ? notes
            .split(/\r?\n/)
            .filter((line) => line.trim() !== POS_MANUAL_PRICE_NOTE)
        : [];
    if (isManual) lines.push(POS_MANUAL_PRICE_NOTE);
    const result = lines.join('\n');
    return result.length > 0 ? result : null;
  }

  private serializeDraftItem(item: any) {
    const isManualPrice =
      item?.isManualPrice === true || this.isManualPriceFromNotes(item?.notes);
    const hasNotes =
      item !== null && Object.prototype.hasOwnProperty.call(item, 'notes');
    const product = item?.product;
    return {
      ...item,
      isManualPrice,
      ...(hasNotes
        ? { notes: this.withManualPriceNote(item?.notes, false) }
        : {}),
      ...(product && typeof product === 'object'
        ? {
            basePrice: resolveProductPriceView(product).sellingPrice,
            tierPrices: Array.isArray(product.tierPrices)
              ? product.tierPrices
              : [],
          }
        : {}),
    };
  }

  private async resolveCustomerTierId(
    client: any,
    customerId?: string | null,
  ): Promise<string | null> {
    if (!customerId || typeof client?.customer?.findUnique !== 'function') {
      return null;
    }
    const customer = await client.customer.findUnique({
      where: { id: customerId },
      select: {
        tierId: true,
        tier: { select: { isActive: true, deletedAt: true } },
      },
    });
    if (!customer?.tierId) return null;
    const tier = (customer as any).tier;
    if (tier && (tier.isActive === false || tier.deletedAt != null)) {
      return null;
    }
    return customer.tierId;
  }

  private resolveExpectedUnitPrice(
    product: any,
    customerTierId?: string | null,
  ): number | null {
    const tierPrice = this.pivotPrice(product?.tierPrices, customerTierId);
    if (tierPrice !== null) return tierPrice;
    const hasTierPrices =
      Array.isArray(product?.tierPrices) && product.tierPrices.length > 0;
    const hasSelling =
      product?.sellingPrice !== null && product?.sellingPrice !== undefined;
    const hasPrice = product?.price !== null && product?.price !== undefined;
    if (!hasTierPrices && !hasSelling && !hasPrice) return null;
    const t0 = resolveProductPriceView(product).sellingPrice;
    const n = this.num(t0);
    return n !== null && Number.isFinite(n) ? n : null;
  }

  private assertItemPrices(
    items: Array<{
      productId: string;
      unitPrice: number;
      isManualPrice?: boolean;
    }>,
    productMap: Map<string, any>,
    customerTierId: string | null,
  ): void {
    for (const item of items) {
      if (item.isManualPrice === true) continue;
      const product = productMap.get(item.productId);
      const expected = this.resolveExpectedUnitPrice(product, customerTierId);
      if (expected === null) continue;
      if (this.toCents(Number(item.unitPrice)) !== this.toCents(expected)) {
        throw new BadRequestException(
          `Harga ${product?.name ?? 'barang'} tidak sesuai harga saat ini (diharapkan ${expected}, diterima ${Number(item.unitPrice)})`,
        );
      }
    }
  }

  // D1 (PoS dropdown): pivot-sourced tier price (product_tier_prices).
  // Sparse rows — no row for the tier means fallback to sellingPrice (T0).
  // Mirrors sales-transactions.service (tierRow.price finite && > 0 wins).
  private pivotPrice(tierPrices: any, tierId?: string | null): number | null {
    if (!tierId || !Array.isArray(tierPrices)) return null;
    const row = tierPrices.find((r: any) => String(r?.tierId) === String(tierId));
    if (!row) return null;
    const n = this.num((row as any).price);
    return n !== null && Number.isFinite(n) && n > 0 ? n : null;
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

  private toCents(value: number): number {
    return Math.round((Number(value || 0) + Number.EPSILON) * 100);
  }

  private fromCents(cents: number): number {
    return cents / 100;
  }

  /**
   * Normalize single/split POS payment input into settlement components.
   * Supports top-level payments[], payment.details.payments[], and the legacy
   * deposit payload (payment.details.depositAmount + cashAmount).
   */
  private resolveSettlementComponents(
    dto: CreatePosTransactionDto,
  ): Array<{ method: string; amount: number }> {
    const raw = dto as any;
    const paymentList: any[] =
      Array.isArray(raw.payments) && raw.payments.length > 0
        ? raw.payments
        : raw.payment
          ? [raw.payment]
          : [];
    const components: Array<{ method: string; amount: number }> = [];

    for (const payment of paymentList) {
      if (!payment) continue;
      const method = String(payment.method ?? payment.paymentMethod ?? '')
        .trim()
        .toLowerCase();
      const amount = this.num(payment.amount) ?? 0;
      const details = payment.details ?? {};

      if (Array.isArray(details.payments) && details.payments.length > 0) {
        for (const split of details.payments) {
          const splitMethod = String(
            split?.method ?? split?.paymentMethod ?? '',
          )
            .trim()
            .toLowerCase();
          const splitAmount = this.num(split?.amount) ?? 0;
          if (splitMethod && splitAmount > 0) {
            components.push({ method: splitMethod, amount: splitAmount });
          }
        }
        continue;
      }

      if (method === 'deposit') {
        const depositAmount = this.num(details.depositAmount);
        const cashAmount = this.num(details.cashAmount);
        if (depositAmount !== null || cashAmount !== null) {
          const cash = cashAmount ?? 0;
          const deposit = depositAmount ?? Math.max(0, amount - cash);
          if (deposit > 0) {
            components.push({ method: 'deposit', amount: deposit });
          }
          if (cash > 0) {
            components.push({ method: 'cash', amount: cash });
          }
          continue;
        }
      }

      if (method && amount > 0) {
        components.push({ method, amount });
      }
    }

    return components;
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
        tierPrices: { include: { tier: { select: { level: true, code: true } } } },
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
    // D1: pivot price resolves against the selected customer tier (sparse → T0 fallback client-side).
    const ranked = rankByPhrase(rows, query, (r: any) => [r.name, r.sku, r.barcode]);
    return ranked.map((r: any) => {
      const t0 = resolveProductPriceView(r).sellingPrice;
      const t1 = this.pivotPrice(r.tierPrices, tierId);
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
        address: true,
        subdistrict: true,
        city: true,
        province: true,
        tierId: true, // IGDERP-187: satu nota follows customer tier
        depositBalance: true,
        linkedBranchId: true,
        linkedBranch: { select: { name: true } },
        tier: { select: { id: true, code: true, name: true, level: true } },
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
    return ranked.map((r: any) => {
      const { linkedBranch, ...rest } = r;
      return {
        ...rest,
        city: (r as any).city ?? null,
        province: (r as any).province ?? null,
        linkedBranchId: r.linkedBranchId ?? null,
        linkedBranchName: linkedBranch?.name ?? null,
        tierName: r.tier?.name ?? null,
        tierCode: r.tier?.code ?? null,
        tierLevel: r.tier?.level ?? null,
        kontak: r.phone ?? r.alternatePhone ?? null,
        deposit: this.num((r as any).depositBalance),
      };
    });
  }

  async listWarehouses(
    outletId?: string,
    usage?: 'pos' | 'sr',
    branchFilter?: BranchFilter,
  ) {
    // D1: warehouses now live in their own table (were branches with isWarehouse=true)
    // D5: optional outlet filter — per-page explicit branch model (no global context)
    // Outlet BAD warehouses are stored stock classification only — PoS/Smart
    // Repair can only sell from GOOD (submit path enforces it), so the
    // dropdown must not offer BAD in the first place.
    // IGDERP-393: usage filter — per-warehouse showOnPos/showOnSr toggles
    // (client Q4). Sector is exposed for the HS sector-first flow.
    const usageFilter =
      usage === 'pos' ? { showOnPos: true } : usage === 'sr' ? { showOnSr: true } : {};
    const outletBranchWhere =
      outletId ?? this.branchScopeWhere(branchFilter);
    const list = await this.prisma.warehouse.findMany({
      where: {
        isActive: true,
        type: 'GOOD',
        ...usageFilter,
        ...(outletBranchWhere !== undefined
          ? { outletId: outletBranchWhere }
          : {}),
        OR: [
          { outletId: null },
          { outlet: { is: { type: 'SALES', isActive: true } } },
        ],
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
        OR: [
          { userBranches: { some: { branchId: outletId } } },
          {
            userBranches: {
              some: { role: { code: { in: [...GLOBAL_STAFF_ROLE_CODES] } } },
            },
          },
        ],
      },
      include: {
        employee: { select: { position: { select: { showOnPosPicker: true } } } },
        userBranches: {
          select: {
            branchId: true,
            role: { select: { code: true, showOnPos: true } },
          },
        },
      },
    });
    if (!user) return false;
    return isStaffPickerEligible(user, {
      outletId,
      flagKey: 'showOnPosPicker',
    });
  }

  async listSalesPersons(outletId?: string, branchFilter?: BranchFilter) {
    // IGDERP-393: jabatan-level eligibility (Position.showOnPosPicker, client Q2).
    // Global-role staff are eligible for every outlet when their position/role
    // is PoS-eligible; other users stay outlet-scoped via UserBranch (D5).
    const outletBranchWhere =
      outletId ?? this.branchScopeWhere(branchFilter);
    const outletFilter =
      outletBranchWhere !== undefined
        ? { branchId: outletBranchWhere }
        : {};
    return this.prisma.user.findMany({
      where: {
        isActive: true,
        deletedAt: null,
        ...buildStaffPickerWhere('showOnPosPicker', outletFilter),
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

  async listExpeditions() {
    return this.prisma.expedition.findMany({
      where: { isActive: true, deletedAt: null },
      select: { id: true, code: true, name: true },
      orderBy: { name: 'asc' },
    });
  }

  async listCustomerTypes() {
    return this.prisma.customerType.findMany({
      where: { isActive: true },
      select: { id: true, name: true, code: true },
      orderBy: { name: 'asc' },
    });
  }

  async listTransferOutletWarehouses(targetBranchId: string) {
    if (!targetBranchId) return [];
    return this.prisma.warehouse.findMany({
      where: {
        isActive: true,
        type: 'GOOD',
        scope: 'OUTLET',
        outletId: targetBranchId,
      },
      select: {
        id: true,
        name: true,
        code: true,
        outletId: true,
      },
      orderBy: { name: 'asc' },
    });
  }

  async listBranches(branchFilter?: BranchFilter) {
    const branchWhere = this.branchScopeWhere(branchFilter);
    const rows: any[] = await this.prisma.branch.findMany({
      where: {
        ...outletOnlyWhere(),
        ...(branchWhere !== undefined ? { id: branchWhere } : {}),
      },
      select: {
        id: true,
        name: true,
        code: true,
        outletLevel: true,
        printHeaderTitle: true,
        printHeaderSubtitle: true,
        linkedSuppliers: {
          where: { isActive: true },
          select: { id: true },
        },
      },
      orderBy: { name: 'asc' },
    });
    return rows.map((row: any) => {
      const { linkedSuppliers, ...branch } = row;
      return {
        ...branch,
        outletLevel: branch.outletLevel,
        hasLinkedSupplier: (linkedSuppliers ?? []).length > 0,
      };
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
        tierPrices: { include: { tier: { select: { level: true, code: true } } } },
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
        address: true,
        subdistrict: true,
        city: true,
        province: true,
        tierId: true,
        depositBalance: true,
        linkedBranchId: true,
        linkedBranch: { select: { name: true } },
        tier: { select: { id: true, code: true, name: true, level: true } },
      },
      take: 5000,
      orderBy: { name: 'asc' },
    });
    return {
      products: products.map((r: any) => ({
        ...r,
        t0: resolveProductPriceView(r).sellingPrice,
        // t1 resolved client-side against the selected customer tier
        // (catalog is tier-agnostic); pivot rows ship raw for offline.
        t1: null,
        available:
          warehouseId && Array.isArray(r.productStocks) && r.productStocks.length > 0
            ? Number(r.productStocks[0].quantityAvailable)
            : null,
        productStocks: undefined,
      })),
      customers: customers.map((r: any) => {
        const { linkedBranch, ...rest } = r;
        return {
          ...rest,
          city: (r as any).city ?? null,
          province: (r as any).province ?? null,
          linkedBranchId: r.linkedBranchId ?? null,
          linkedBranchName: linkedBranch?.name ?? null,
          tierName: r.tier?.name ?? null,
          tierCode: r.tier?.code ?? null,
          tierLevel: r.tier?.level ?? null,
          kontak: r.phone ?? r.alternatePhone ?? null,
          deposit: this.num((r as any).depositBalance),
        };
      }),
      warehouseId: warehouseId ?? null,
      cachedAt: new Date().toISOString(),
    };
  }
}
