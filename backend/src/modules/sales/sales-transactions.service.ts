import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ForbiddenException,
  ServiceUnavailableException,
  Inject,
  Optional,
  forwardRef,
  Logger,
} from '@nestjs/common';
import { PrismaService } from '../../shared/services';
import { assertNoFreezeOpname } from '../inventory/opname-freeze.guard';
import { recordOpenOpnameMovements } from '../inventory/opname-movement.recorder';
import type { OpenMovementEntry } from '../inventory/opname-movement.recorder';
import { BranchFilter } from '../../common/branch-access.util';
import { FileTokenService } from '../../shared/services/file-token.service';
import { CreateSalesTransactionDto, VoidTransactionDto, HoldTransactionDto } from './dto';
import { CustomersService } from '../customers/customers.service';
import { CustomerDepositsService } from './customer-deposits.service';
import { JournalEntriesService } from '../finance/services/journal-entries.service';
import { CoaResolverService } from '../finance/services/coa-resolver.service';
import { MandatoryRulesService } from '../mandatory-rules/mandatory-rules.service';
import { CostingService } from '../costing/costing.service';
import { resolvePaymentMethodOrThrow } from '../payment-methods/payment-methods.service';
import { Decimal } from '@prisma/client/runtime/library';
import { buildSalesReceiptHtml } from './receipt-html';
import { outletOnlyWhere } from '../../shared/utils/outlet-scope';
import {
  nextSalesInvoiceNumber,
  retryOnUniqueCollision,
} from './invoice-number.util';

/**
 * Transaction Calculation Result
 */
interface TransactionCalculation {
  subtotal: number;
  discount: number;
  tax: number;
  total: number;
}

/**
 * Sales Transactions Service
 * Handles POS transaction operations
 */
@Injectable()
export class SalesTransactionsService {
  private readonly logger = new Logger(SalesTransactionsService.name);
  // IGDERP-254: direct instance (not DI) so existing `new Service(...)` specs keep working.
  private readonly fileTokens = new FileTokenService();

  constructor(
    private prisma: PrismaService,
    private customersService: CustomersService,
    private customerDepositsService: CustomerDepositsService,
    @Inject(forwardRef(() => JournalEntriesService))
    private journalEntriesService?: JournalEntriesService,
    @Optional() private readonly mandatoryRules?: MandatoryRulesService,
    @Optional() private readonly costing?: CostingService,
    @Optional() private readonly coaResolver?: CoaResolverService,
  ) {}

  /**
   * Generate unique transaction number.
   * Format: SP{YY}{MM}{DD}-{NNN} (global WIB daily sequence).
   * @param _userId - Kept for backward-compatible callers/spies.
   */
  async generateTransactionNumber(_userId?: string): Promise<string> {
    return nextSalesInvoiceNumber(this.prisma);
  }

  /**
   * Calculate transaction totals
   * @param items - Transaction items
   * @param discountPercent - Transaction discount percentage
   * @param discountAmount - Transaction discount amount
   * @param taxPercent - Tax percentage
   * @returns Calculation result
   */
  calculateTransaction(
    items: Array<{
      quantity: number;
      unitPrice: number;
      discountPercentage?: number;
      discountAmount?: number;
    }>,
    discountPercent?: number,
    discountAmount?: number,
    taxPercent: number = 11,
  ): TransactionCalculation {
    // Calculate subtotal from items
    let subtotal = 0;
    for (const item of items) {
      const itemSubtotal = item.quantity * item.unitPrice;
      const itemDiscount = item.discountAmount || itemSubtotal * ((item.discountPercentage || 0) / 100);
      subtotal += itemSubtotal - itemDiscount;
    }

    // Calculate transaction discount
    const transactionDiscount = discountAmount || subtotal * ((discountPercent || 0) / 100);
    const subtotalAfterDiscount = subtotal - transactionDiscount;

    // Calculate tax
    const tax = subtotalAfterDiscount * (taxPercent / 100);
    const total = subtotalAfterDiscount + tax;

    // Validate total is not negative
    if (total < 0) {
      throw new BadRequestException('Discount cannot make total negative');
    }

    return {
      subtotal,
      discount: transactionDiscount,
      tax,
      total,
    };
  }

  /**
   * 05 Dec S13 (fixed warehouse seeder): prefer the split warehouse for this
   * lane (`-SLS` sales / `-SPR` sparepart), fall back to the legacy `-GOOD`
   * warehouse so DBs seeded before the split keep working. Explicit
   * warehouseId (validated by the caller) always wins.
   */
  private async resolveOutletWarehouse(branchId: string, suffix: 'SLS' | 'SPR') {
    const preferred = await this.prisma.warehouse.findFirst({
      where: {
        outletId: branchId,
        type: 'GOOD',
        scope: 'OUTLET',
        isActive: true,
        code: { endsWith: `-${suffix}` },
      },
      orderBy: { createdAt: 'asc' },
    });
    if (preferred) return preferred;
    return this.prisma.warehouse.findFirst({
      where: {
        outletId: branchId,
        type: 'GOOD',
        scope: 'OUTLET',
        isActive: true,
      },
      orderBy: { createdAt: 'asc' },
    });
  }

  /**
   * Create POS transaction
   * @param createDto - Transaction creation data
   * @param userId - Cashier user ID
   * @param branchId - Branch ID (from user context or request)
   * @returns Created transaction
   */
  async create(createDto: CreateSalesTransactionDto, userId: string, branchId: string, roleCodes: string[] = [], opts?: {
    bypassDepositBalance?: boolean;
    bypassStockCheck?: boolean;
    transactionNumberOverride?: string;
    skipJournal?: boolean;
    /** Import Master-Data CoA override for the journal DR line. */
    paymentAccountId?: string;
  }) {
    // Validate items not empty
    if (!createDto.items || createDto.items.length === 0) {
      throw new BadRequestException('Transaction must have at least one item');
    }

    // IGDERP-388: payment method comes from the payment_methods master —
    // legacy aliases accepted, canonical code stored. The POS surface gate
    // applies to pos-type sales; order/pre-order accept any active row.
    if (createDto.payment) {
      const method = await resolvePaymentMethodOrThrow(
        this.prisma,
        createDto.payment.method,
        createDto.transactionType === 'pos' ? 'pos' : null,
      );
      createDto.payment.method = method.code;
    }

    // IGDERP-239: idempotent replay — offline outbox retries with the same
    // clientMutationId return the original transaction instead of double-selling.
    if (createDto.clientMutationId) {
      const existing = await this.prisma.salesTransaction.findUnique({
        where: { clientMutationId: createDto.clientMutationId },
      });
      if (existing) {
        return this.findById(existing.id);
      }
    }

    // IGDERP-334: capability gate — configured roles only (zero rows = legacy).
    let resolved: { caps: Record<string, boolean>; configured: boolean } | null = null;
    if (!roleCodes.includes('SUPERADMIN') && this.mandatoryRules) {
      resolved = await this.mandatoryRules.resolveForRequest(roleCodes, 'pos');
      if (resolved.configured) {
        this.mandatoryRules.assertPosCapabilities(createDto, resolved.caps, { completed: true });
      }
    }

    // Shipping (Ekspedisi) validation — data only allowed when marked shipped.
    const isShipped = createDto.isShipped === true;
    const shippingCost = Number(createDto.shippingCost ?? 0) || 0;
    const hasShippingDetails =
      !!createDto.expeditionId ||
      !!createDto.shippingBearer ||
      !!String(createDto.trackingNumber ?? '').trim() ||
      !!String(createDto.shippingAddress ?? '').trim() ||
      shippingCost > 0;
    if (!isShipped && hasShippingDetails) {
      throw new BadRequestException('Aktifkan Barang Dikirim untuk mengisi data pengiriman');
    }
    if (isShipped) {
      if (!createDto.expeditionId) {
        throw new BadRequestException('Ekspedisi wajib dipilih jika barang dikirim');
      }
      const expedition = await (this.prisma as any).expedition?.findFirst({
        where: {
          id: createDto.expeditionId,
          isActive: true,
          deletedAt: null,
        },
      });
      if (!expedition) {
        throw new BadRequestException('Ekspedisi tidak ditemukan atau tidak aktif');
      }
      if (
        createDto.shippingBearer !== 'BUYER' &&
        createDto.shippingBearer !== 'NONE'
      ) {
        throw new BadRequestException('Ongkir wajib dipilih jika barang dikirim');
      }
      if (createDto.shippingBearer === 'NONE' && shippingCost > 0) {
        throw new BadRequestException('Nominal ongkir harus 0 jika Tanpa Ongkir');
      }
    }
    const trimmedTracking = createDto.trackingNumber?.trim() || null;
    const trimmedAddress = createDto.shippingAddress?.trim() || null;
    const normalizedShippingCost =
      isShipped && createDto.shippingBearer === 'BUYER' ? shippingCost : 0;

    // IGDERP-387: term gate — same rule as the PoS sale path.
    const term = this.mandatoryRules
      ? await this.mandatoryRules.assertTermChoice(createDto.paymentTermId, roleCodes)
      : null;
    if (term && !term.isSystem && createDto.payment?.method !== 'credit') {
      throw new BadRequestException('Termin non-Tunai wajib memakai metode pembayaran kredit');
    }

    // Validate customer if provided
    if (createDto.customerId) {
      const customer = await this.prisma.customer.findUnique({
        where: { id: createDto.customerId },
      });
      if (!customer) {
        throw new NotFoundException('Customer not found');
      }
      if (customer.isBlacklisted) {
        throw new ForbiddenException('Customer is blacklisted and cannot make purchases');
      }
    }

    // Validate customer required for credit transactions
    if (createDto.payment.method === 'credit' && !createDto.customerId) {
      throw new BadRequestException('Customer is required for credit transactions');
    }

    // Look up customer tier for tier-based pricing
    let customerTierId: string | null = null;
    if (createDto.customerId) {
      const customerWithTier = await this.prisma.customer.findUnique({
        where: { id: createDto.customerId },
        select: { tierId: true },
      });
      customerTierId = customerWithTier?.tierId || null;
    }

    // Validate branch
    const branch = await this.prisma.branch.findUnique({
      where: { id: branchId },
    });
    if (!branch) {
      throw new NotFoundException('Branch not found');
    }
    if (branch.isActive === false || (branch as any).type === 'NON_SALES') {
      throw new BadRequestException(
        'Cabang non-sales atau tidak aktif tidak dapat digunakan untuk transaksi penjualan',
      );
    }

    const warehouse = createDto.warehouseId
      ? await this.prisma.warehouse.findUnique({ where: { id: createDto.warehouseId } })
      : await this.resolveOutletWarehouse(branchId, 'SLS');

    if (!warehouse || !warehouse.isActive || warehouse.type !== 'GOOD' || warehouse.outletId !== branchId) {
      throw new BadRequestException('An active GOOD warehouse belonging to the sale branch is required');
    }

    // IGDERP-233 (OP1): strict FREEZE — no sales while a FREEZE opname covers this warehouse
    await assertNoFreezeOpname(this.prisma, warehouse.id, 'complete a sale');

    // Validate all products exist and have stock
    const productIds = createDto.items.map((item) => item.productId);
    const products = await this.prisma.product.findMany({
      where: {
        id: { in: productIds },
        deletedAt: null,
        isActive: true,
      },
      include: {
        productStocks: {
          where: { warehouseId: warehouse.id },
        },
        tierPrices: { select: { tierId: true, price: true } },
      },
    });

    if (products.length !== productIds.length) {
      throw new NotFoundException('One or more products not found');
    }

    // Check stock availability and validate serial/batch
    for (const item of createDto.items) {
      const product = products.find((p) => p.id === item.productId);
      if (!product) {
        throw new NotFoundException(`Product ${item.productId} not found`);
      }

      const stock = product.productStocks[0];
      if (!stock) {
        if (!opts?.bypassStockCheck) {
          throw new BadRequestException(`Product ${product.name} has no stock in warehouse ${warehouse.id}`);
        }
        // bypass: stock row will be created as negative at write time
        continue;
      }

      const availableStock = stock.quantityAvailable.toNumber() - stock.quantityReserved.toNumber();
      if (item.quantity > availableStock && !opts?.bypassStockCheck) {
        throw new BadRequestException(
          `Insufficient stock for ${product.name}. Available: ${availableStock}, Requested: ${item.quantity}`,
        );
      }

      // Validate serial/batch for tracked items (soft prompt, not hard block)
      if (product.trackSerial && !item.serialNumber) {
        // Serial number is optional — allows adding products without serial even if trackSerial is set
      }
      if (product.trackBatch && !item.batchNumber) {
        throw new BadRequestException(`Batch number is required for ${product.name}`);
      }
    }

    // Calculate transaction totals (shipping is non-taxable and added to total)
    const calculation = this.calculateTransaction(
      createDto.items,
      createDto.discountPercentage,
      createDto.discountAmount,
      createDto.taxPercentage,
    );
    const grandTotal = calculation.total + normalizedShippingCost;

    // Check credit limit if credit payment
    if (createDto.payment.method === 'credit' && createDto.customerId) {
      const canPurchase = await this.customersService.checkCreditLimit(
        createDto.customerId,
        grandTotal,
      );
      if (!canPurchase) {
        throw new BadRequestException('Insufficient credit limit');
      }
    }

    // Validate deposit payment
    if (createDto.payment.method === 'deposit') {
      if (!createDto.customerId) {
        throw new BadRequestException('Customer is required for deposit payment');
      }
      const depositAmount = createDto.payment.details?.depositAmount || createDto.payment.amount;
      if (depositAmount <= 0) {
        throw new BadRequestException('Deposit amount must be greater than 0');
      }
      if (!opts?.bypassDepositBalance) {
        const depositBalance = await this.customerDepositsService.getDepositBalance(
          createDto.customerId,
        );
        if (depositAmount > depositBalance) {
          throw new BadRequestException(
            `Insufficient deposit balance. Available: ${depositBalance}, Required: ${depositAmount}`,
          );
        }
      }
      if (depositAmount > grandTotal) {
        throw new BadRequestException('Deposit amount cannot exceed the total');
      }
    }

    // IGDERP-387: due date derived from the term (Tunai carries none).
    const invoiceDate = createDto.invoiceDate ? new Date(createDto.invoiceDate) : new Date();
    const derivedDueDate =
      term && !term.isSystem
        ? new Date(invoiceDate.getTime() + term.days * 86400000)
        : createDto.dueDate
          ? new Date(createDto.dueDate)
          : null;

    // Start database transaction (import may override No Faktur; retry on sequence collision)
    const result = await retryOnUniqueCollision(async () => {
      const transactionNumber =
        opts?.transactionNumberOverride ||
        (await this.generateTransactionNumber(userId));
      return this.prisma.$transaction(async (tx) => {
      // Create sales transaction
      let transaction;
      try {
        transaction = await tx.salesTransaction.create({
          data: {
            transactionNumber,
            transactionType: createDto.transactionType,
            branchId,
            customerId: createDto.customerId || null,
            // IGDERP-239: idempotency key for offline outbox replays
            clientMutationId: createDto.clientMutationId || null,
            cashierId: userId,
          warehouseId: warehouse.id,
          // IGDERP-334: capability-enforced refs + dates (were dropped/never sent)
          paymentTermId: createDto.paymentTermId || null,
          salesPersonId: createDto.salesPersonId || null,
          customerTypeId: createDto.customerTypeId || null,
          invoiceDate: createDto.invoiceDate ? new Date(createDto.invoiceDate) : null,
          dueDate: derivedDueDate,
          status: 'completed', // All transactions are completed once created (pending is for held transactions)
          subtotal: calculation.subtotal,
          discountAmount: calculation.discount,
          discountPercentage: createDto.discountPercentage || null,
          taxAmount: calculation.tax,
          taxPercentage: createDto.taxPercentage || 11,
          total: grandTotal,
          isShipped,
          shippingBearer: isShipped ? createDto.shippingBearer! : null,
          expeditionId: isShipped ? createDto.expeditionId || null : null,
          shippingCost: normalizedShippingCost,
          trackingNumber: isShipped ? trimmedTracking : null,
          shippingAddress: isShipped ? trimmedAddress : null,
          paymentStatus:
            (term && !term.isSystem) || createDto.payment.method === 'credit'
              ? 'pending'
              : 'paid',
          receiptNotes: createDto.receiptNotes || null,
          internalNotes: createDto.internalNotes || null,
        },
      });
      } catch (e: any) {
        // IGDERP-239: concurrent double-submit with same key — return the winner.
        if (e?.code === 'P2002' && createDto.clientMutationId) {
          const winner = await tx.salesTransaction.findUnique({
            where: { clientMutationId: createDto.clientMutationId },
          });
          if (winner) return this.findById(winner.id);
        }
        throw e;
      }

      // Create transaction items
      const items = [];
      // IGDERP-385: per-item FIFO cost booked for COGS (falls back to Harga Modal).
      const consumedCosts: Array<{ itemId: string; unitCost: number }> = [];
      // IGDERP-235 (OP3): collect outlet movements for OPEN opname sessions
      const openMovements: OpenMovementEntry[] = [];
      for (const itemDto of createDto.items) {
        const product = products.find((p) => p.id === itemDto.productId)!;

        // Apply tier pricing if customer has a tier (pivot: product_tier_prices).
        let effectiveUnitPrice = itemDto.unitPrice;
        if (customerTierId) {
          const tierRow = ((product as any).tierPrices ?? []).find((r: any) => String(r.tierId) === String(customerTierId));
          if (tierRow !== undefined) {
            const tierPrice = Number(tierRow.price);
            if (Number.isFinite(tierPrice) && tierPrice > 0) effectiveUnitPrice = tierPrice;
          }
        }

        const itemSubtotal = itemDto.quantity * effectiveUnitPrice;
        const itemDiscount =
          itemDto.discountAmount || itemSubtotal * ((itemDto.discountPercentage || 0) / 100);
        const itemTotal = itemSubtotal - itemDiscount;

        // Store the effective unit price (tier price if applied)
        itemDto.unitPrice = effectiveUnitPrice;

        const item = await tx.salesTransactionItem.create({
          data: {
            transactionId: transaction.id,
            productId: itemDto.productId,
            productName: product.name,
            productSku: product.sku,
            quantity: itemDto.quantity,
            unitPrice: itemDto.unitPrice,
            discountAmount: itemDiscount,
            discountPercentage: itemDto.discountPercentage || null,
            subtotal: itemTotal,
            batchNumber: itemDto.batchNumber || null,
            serialNumber: itemDto.serialNumber || null,
            notes: itemDto.notes || null,
          },
        });
        items.push(item);

        // Deduct stock (import bypass allows missing/negative stock for historical data)
        let stock = product.productStocks[0];
        if (!stock) {
          if (!opts?.bypassStockCheck) {
            throw new BadRequestException(`Product ${product.name} has no stock in warehouse ${warehouse.id}`);
          }
          stock = await tx.productStock.create({
            data: {
              productId: itemDto.productId,
              warehouseId: warehouse.id,
              quantityAvailable: 0,
              quantityReserved: 0,
            },
          }) as any;
        }
        const quantityBefore = new Decimal((stock as any).quantityAvailable as any).toNumber();
        const quantityAfter = quantityBefore - itemDto.quantity;

        await tx.productStock.update({
          where: { id: (stock as any).id },
          data: {
            quantityAvailable: quantityAfter,
          },
        });

        // IGDERP-385: consume oldest cost lots for this sale line.
        const fifo = this.costing
          ? await this.costing.consumeFifo(tx as any, {
              productId: itemDto.productId,
              warehouseId: (stock as any).warehouseId,
              quantity: itemDto.quantity,
              referenceType: 'SALE',
              referenceId: transaction.id,
              fallbackUnitCost: (product as any).costPrice ?? 0,
            })
          : null;
        if (fifo) {
          consumedCosts.push({ itemId: item.id, unitCost: Number(fifo.unitCost) });
        }

        // Create stock movement
        await tx.stockMovement.create({
          data: {
            productId: itemDto.productId,
            warehouseId: (stock as any).warehouseId,
            movementType: 'OUT',
            referenceType: 'SALE',
            referenceId: transaction.id,
            quantityChange: -itemDto.quantity,
            quantityBefore,
            quantityAfter,
            unitCost: fifo ? fifo.unitCost : null,
            batchNumber: itemDto.batchNumber || null,
            serialNumber: itemDto.serialNumber || null,
            notes: `Sale: ${transaction.transactionNumber} - ${product.name} (${itemDto.quantity} unit)`,
            createdBy: userId,
          },
        });

        openMovements.push({
          warehouseId: (stock as any).warehouseId,
          productId: itemDto.productId,
          quantityChange: -itemDto.quantity,
          movementType: 'SOLD',
          referenceType: 'SALE',
          referenceId: transaction.id,
          createdBy: userId,
        });
      }
      await recordOpenOpnameMovements(tx, openMovements);

      // Create deposit payment record
      await tx.payment.create({
        data: {
          transactionId: transaction.id,
          paymentMethod: createDto.payment.method,
          amount: grandTotal,
          paymentDetails: createDto.payment.details ? (createDto.payment.details as any) : undefined,
          status: createDto.payment.method === 'credit' ? 'pending' : 'completed',
          paidAt: createDto.payment.method === 'credit' ? null : new Date(),
        },
      });

      // Create additional cash payment for remaining if deposit doesn't cover full total
      const cashAmount = createDto.payment.details?.cashAmount as number | undefined;
      if (createDto.payment.method === 'deposit' && cashAmount && cashAmount > 0) {
        await tx.payment.create({
          data: {
            transactionId: transaction.id,
            paymentMethod: 'cash',
            amount: cashAmount,
            status: 'completed',
            paidAt: new Date(),
          },
        });
      }

      // Deduct deposit balance if payment method is deposit
      if (createDto.payment.method === 'deposit' && createDto.customerId) {
        const depositAmount = createDto.payment.details?.depositAmount || createDto.payment.amount;
        if (opts?.bypassDepositBalance) {
          // Historical import: record usage without balance check (may go negative), flagged for audit.
          await tx.customerDeposit.create({
            data: {
              customerId: createDto.customerId,
              amount: -depositAmount,
              type: 'payment_used',
              referenceId: transaction.id,
              notes: `Import bypass — deposit used for ${transaction.transactionNumber}`,
            },
          });
          await tx.customer.update({
            where: { id: createDto.customerId },
            data: { depositBalance: { decrement: depositAmount } },
          });
        } else {
          await this.customerDepositsService.useDeposit(
            createDto.customerId,
            depositAmount,
            transaction.id,
          );
        }
      }

      // Update customer statistics if customer provided
      if (createDto.customerId) {
        if (createDto.payment.method === 'credit') {
          // Update credit used
          await this.customersService.updateCreditUsed(createDto.customerId, grandTotal);
        }
        // TODO: Update customer statistics (total_purchases, last_purchase)
        // This will be implemented when we have transaction aggregation
      }

      // Generate receipt
      const receiptUrl = await this.generateReceipt(transaction.id);

      // Update transaction with receipt URL
      const updatedTransaction = await tx.salesTransaction.update({
        where: { id: transaction.id },
        data: { receiptUrl },
        include: {
          branch: true,
          customer: {
            include: {
              tier: true,
            },
          },
          cashier: {
            select: {
              id: true,
              fullName: true,
              email: true,
            },
          },
          items: {
            include: {
              product: true,
            },
          },
          payments: true,
        },
      });

      // CoA Wave 2: atomic auto-journal posting inside the same Prisma tx.
      if (!opts?.skipJournal && this.journalEntriesService && this.coaResolver) {
        const entryDate =
          (transaction as any).transactionDate ??
          (transaction as any).invoiceDate ??
          transaction.createdAt ??
          new Date();
        const num = (value: any) => Number(value ?? 0);
        const grossRevenue = num(calculation.subtotal);
        const discount = num(calculation.discount);
        const tax = num(calculation.tax);
        const total = num(grandTotal);
        const trxLabel = transaction.transactionNumber || transaction.id;

        const lines: Array<{
          accountId: string;
          debitAmount: number;
          creditAmount: number;
          lineDescription?: string;
          branchId?: string | null;
        }> = [];

        // DR settlement account(s) — Excel import may pin one explicit CoA.
        if (opts?.paymentAccountId) {
          const settlement = await this.coaResolver.resolveSettlementAccount(tx as any, {
            branchId,
            line: 'SPP',
            paymentMethod: createDto.payment.method,
            explicitCoaId: opts.paymentAccountId,
          });
          lines.push({
            accountId: settlement.id,
            debitAmount: total,
            creditAmount: 0,
            lineDescription: `Penyelesaian penjualan ${trxLabel}`,
            branchId,
          });
        } else if (createDto.payment.method === 'deposit' && total > 0) {
          const rawDeposit = num(
            createDto.payment.details?.depositAmount ??
              createDto.payment.amount ??
              total,
          );
          const depositPart = Math.max(0, Math.min(rawDeposit, total));
          const cashPart = total - depositPart;
          if (depositPart > 0) {
            const depositAccount = await this.coaResolver.resolveSettlementAccount(tx as any, {
              branchId,
              line: 'SPP',
              paymentMethod: 'deposit',
            });
            lines.push({
              accountId: depositAccount.id,
              debitAmount: depositPart,
              creditAmount: 0,
              lineDescription: `Penyelesaian deposit penjualan ${trxLabel}`,
              branchId,
            });
          }
          if (cashPart > 0) {
            const cashAccount = await this.coaResolver.resolveSettlementAccount(tx as any, {
              branchId,
              line: 'SPP',
              paymentMethod: 'cash',
            });
            lines.push({
              accountId: cashAccount.id,
              debitAmount: cashPart,
              creditAmount: 0,
              lineDescription: `Penyelesaian tunai penjualan ${trxLabel}`,
              branchId,
            });
          }
        } else {
          const settlement = await this.coaResolver.resolveSettlementAccount(tx as any, {
            branchId,
            line: 'SPP',
            paymentMethod: createDto.payment.method,
          });
          lines.push({
            accountId: settlement.id,
            debitAmount: total,
            creditAmount: 0,
            lineDescription: `Penyelesaian penjualan ${trxLabel}`,
            branchId,
          });
        }

        // DR sales discount (if any)
        if (discount > 0) {
          const discountAccount = await this.coaResolver.resolve(
            tx as any,
            'SALES_DISCOUNT',
            { branchId },
          );
          lines.push({
            accountId: discountAccount.id,
            debitAmount: discount,
            creditAmount: 0,
            lineDescription: `Potongan penjualan ${trxLabel}`,
            branchId,
          });
        }

        // CR gross revenue
        if (grossRevenue > 0) {
          const revenueAccount = await this.coaResolver.resolve(
            tx as any,
            'SALES_REVENUE_SPP',
            { branchId },
          );
          lines.push({
            accountId: revenueAccount.id,
            debitAmount: 0,
            creditAmount: grossRevenue,
            lineDescription: `Pendapatan penjualan ${trxLabel}`,
            branchId,
          });
        }

        // CR shipping revenue (non-taxable, if any)
        if (normalizedShippingCost > 0) {
          const shippingAccount = await this.coaResolver.resolve(
            tx as any,
            'SALES_SHIPPING',
            { branchId },
          );
          lines.push({
            accountId: shippingAccount.id,
            debitAmount: 0,
            creditAmount: normalizedShippingCost,
            lineDescription: `Pendapatan pengiriman ${trxLabel}`,
            branchId,
          });
        }

        // CR PPN keluaran (if any)
        if (tax > 0) {
          const ppnAccount = await this.coaResolver.resolve(tx as any, 'PPN_OUT', {
            branchId,
          });
          lines.push({
            accountId: ppnAccount.id,
            debitAmount: 0,
            creditAmount: tax,
            lineDescription: `PPN keluaran ${trxLabel}`,
            branchId,
          });
        }

        // DR COGS / CR INVENTORY (if cost > 0)
        const totalCOGS = items.reduce((sum, item) => {
          const qty = num(item.quantity);
          const consumed = consumedCosts.find((c) => c.itemId === item.id);
          const fallbackCost = num(
            (products.find((p) => p.id === item.productId) as any)?.costPrice ?? 0,
          );
          return sum + qty * (consumed?.unitCost ?? fallbackCost);
        }, 0);
        if (totalCOGS > 0) {
          const [cogsAccount, inventoryAccount] = await Promise.all([
            this.coaResolver.resolve(tx as any, 'COGS', { branchId }),
            this.coaResolver.resolve(tx as any, 'INVENTORY', { branchId }),
          ]);
          lines.push(
            {
              accountId: cogsAccount.id,
              debitAmount: totalCOGS,
              creditAmount: 0,
              lineDescription: `HPP penjualan ${trxLabel}`,
              branchId,
            },
            {
              accountId: inventoryAccount.id,
              debitAmount: 0,
              creditAmount: totalCOGS,
              lineDescription: `Pengurangan persediaan ${trxLabel}`,
              branchId,
            },
          );
        }

        if (lines.length >= 2) {
          await this.journalEntriesService.postAutoEntry(tx as any, {
            entryDate,
            description: `Auto-generated from sales transaction ${transaction.id}`,
            referenceType: 'sales_transaction',
            referenceId: transaction.id,
            createdBy: userId,
            lines,
          });
        }
      }

      return updatedTransaction;
      });
    });

    const customerId = result
      ? ('customerId' in result ? result.customerId : result.customer?.id) ?? null
      : null;
    const isTransferOutlet =
      result && 'isTransferOutlet' in result ? Boolean(result.isTransferOutlet) : false;

    if (
      result &&
      customerId &&
      result.status === 'completed' &&
      result.paymentStatus === 'paid' &&
      result.transactionType !== 'service' &&
      !isTransferOutlet
    ) {
      try {
        await this.customersService.checkAndUpgradeTier(customerId);
      } catch (error) {
        this.logger.warn(
          `Failed to check/upgrade tier for customer ${customerId}: ${
            error instanceof Error ? error.message : String(error)
          }`,
        );
      }
    }

    return result;
  }

  /** IGDERP-138: find the POS No Service faktur linked to a service order (if any) */
  async findByServiceOrderId(serviceOrderId: string) {
    return this.prisma.salesTransaction.findFirst({
      where: { serviceOrderId },
      include: { items: { include: { product: true } } },
    });
  }

  /**
   * IGDERP-138: create a POS No Service faktur from a service order's parts.
   * Called when the order reaches Done; idempotent via findByServiceOrderId guard.
   * transactionType 'service' + receiptNotes mark it as No Service; paymentStatus 'pending'
   * until paid together at serah terima (service payment flow marks it paid).
   */
  async createNoServiceFromParts(args: {
    serviceOrderId: string;
    branchId: string;
    warehouseId?: string | null;
    customerId?: string | null;
    userId: string;
    serviceNumber?: string | null;
    parts: any[];
    paymentTermId?: string | null; // IGDERP-387
    paymentTermDays?: number | null;
    dueDate?: Date | null;
  }) {
    const { serviceOrderId, branchId, warehouseId, customerId, userId, serviceNumber, parts } = args;

    const items = parts.map((p) => {
      const quantity = new Decimal(p.quantity);
      const unitPrice = new Decimal(p.unitPrice);
      return {
        productId: p.productId,
        productName: p.product?.name || 'Produk',
        productSku: (p.product?.sku || null) as string | null,
        quantity,
        unitPrice,
        discountAmount: new Decimal(0),
        subtotal: quantity.mul(unitPrice),
        serialNumber: p.serialNumber || null,
        notes: p.notes || null,
      };
    });

    const subtotal = items.reduce((sum, i) => sum.add(i.subtotal), new Decimal(0));

    return retryOnUniqueCollision(async () => {
      const transactionNumber = await this.generateTransactionNumber(userId);
      return this.prisma.salesTransaction.create({
        data: {
          transactionNumber,
          transactionType: 'service',
          branchId,
          customerId: customerId || null,
          cashierId: userId,
          warehouseId: warehouseId || null,
          serviceOrderId,
          status: 'pending',
          subtotal,
          discountAmount: new Decimal(0),
          taxAmount: new Decimal(0),
          taxPercentage: new Decimal(0),
          total: subtotal,
          paymentStatus: 'pending',
          // IGDERP-387: credit term carried from the SR order (Tunai = null).
          paymentTermId: args.paymentTermId ?? null,
          dueDate: args.dueDate ?? null,
          receiptNotes: `No Service — Smart Repair (${serviceNumber || serviceOrderId})`,
          internalNotes: `Auto-generated from service order ${serviceNumber || serviceOrderId} at Done (IGDERP-138)`,
          items: { create: items as any },
        },
        include: { items: true },
      });
    });
  }

  /** IGDERP-171: reverse the auto-paid POS faktur when a service payment is voided.
   * Only reverses a clean auto-payment (single completed payment == total);
   * manual POS payments must be voided in POS first. */
  async reopenForServiceOrder(serviceOrderId: string) {
    const tx = await this.findByServiceOrderId(serviceOrderId);
    if (!tx || tx.paymentStatus !== 'paid') return null;
    const payments = await this.prisma.payment.findMany({
      where: { transactionId: tx.id, status: 'completed' },
    });
    const autoOnly =
      payments.length === 1 && Number(payments[0].amount) === Number((tx as any).total);
    if (!autoOnly) {
      throw new BadRequestException('Faktur POS memiliki pembayaran manual — void manual di POS');
    }
    return this.prisma.$transaction(async (prismaTx) => {
      await prismaTx.payment.deleteMany({ where: { transactionId: tx.id } });
      return prismaTx.salesTransaction.update({
        where: { id: tx.id },
        data: { paymentStatus: 'pending' },
      });
    });
  }
  /** IGDERP-138: mark the linked POS No Service faktur paid (parts paid at serah terima) */
  async markPaidForServiceOrder(serviceOrderId: string, paymentMethod: string, _userId: string) {
    const tx = await this.findByServiceOrderId(serviceOrderId);
    if (!tx) return null;
    if (tx.paymentStatus === 'paid') return tx;

    return this.prisma.$transaction(async (prismaTx) => {
      await prismaTx.payment.create({
        data: {
          transactionId: tx.id,
          paymentMethod,
          amount: tx.total,
          status: 'completed',
          paidAt: new Date(),
        },
      });
      return prismaTx.salesTransaction.update({
        where: { id: tx.id },
        data: { paymentStatus: 'paid' },
      });
    });
  }

  /**
   * Generate receipt PDF
   * @param transactionId - Transaction ID
   * @returns Receipt URL
   */
  async generateReceipt(transactionId: string): Promise<string> {
    // TODO: Implement PDF generation using puppeteer or pdfkit
    // For now, return placeholder URL
    return `/uploads/receipts/${transactionId}.pdf`;
  }

  /**
   * IGDERP-241 (D5): render the 80mm thermal receipt to PDF via Gotenberg,
   * generate-on-download — nothing is stored. 503 when Gotenberg is down.
   * @param transactionId - Sales transaction ID
   * @returns PDF bytes + suggested filename
   */
  async generateReceiptPdf(transactionId: string): Promise<{ pdf: Buffer; filename: string }> {
    const tx = await this.findById(transactionId);
    const payments = (tx as any).payments ?? [];
    const payment = payments[0] ?? {};
    const paid = Number(payment.amount ?? 0);
    const total = Number((tx as any).total ?? 0);
    // Resolve bare-FK display names (no Prisma relations on these columns).
    const [salesPerson, paymentTerm] = await Promise.all([
      (tx as any).salesPersonId
        ? this.prisma.user.findUnique({
            where: { id: (tx as any).salesPersonId },
            select: { fullName: true },
          })
        : null,
      (tx as any).paymentTermId
        ? this.prisma.paymentTerm.findUnique({
            where: { id: (tx as any).paymentTermId },
            select: { name: true },
          })
        : null,
    ]);
    const html = buildSalesReceiptHtml({
      storeName: 'IGD PONSEL',
      branchName: (tx as any).branch?.name,
      branchAddress: (tx as any).branch?.address,
      branchPhone: (tx as any).branch?.phone,
      transactionNumber: (tx as any).transactionNumber,
      createdAt: (tx as any).createdAt,
      cashierName: (tx as any).cashier?.fullName,
      salespersonName: salesPerson?.fullName ?? (tx as any).cashier?.fullName,
      termName: paymentTerm?.name,
      customerName: (tx as any).customer?.greeting
        ? `${(tx as any).customer.greeting}, ${(tx as any).customer?.name}`
        : (tx as any).customer?.name,
      customerCode: (tx as any).customer?.customerCode,
      customerTier: (tx as any).customer?.tier?.name,
      items: ((tx as any).items ?? []).map((i: any) => ({
        name: i.product?.name ?? i.productName ?? 'Item',
        sku: i.product?.sku ?? i.productSku,
        quantity: Number(i.quantity ?? 0),
        unitPrice: Number(i.unitPrice ?? 0),
        discountAmount: Number(i.discountAmount ?? 0),
      })),
      subtotal: Number((tx as any).subtotal ?? 0),
      discountAmount: Number((tx as any).discountAmount ?? 0),
      taxAmount: Number((tx as any).taxAmount ?? 0),
      total,
      paymentMethod: payment.method,
      paidAmount: paid,
      changeAmount: paid > 0 ? paid - total : 0,
      isPaid: (tx as any).paymentStatus === 'paid' || (tx as any).status === 'completed',
      receiptNotes: (tx as any).receiptNotes,
      isShipped: (tx as any).isShipped,
      shippingBearer: (tx as any).shippingBearer ?? null,
      expeditionName: (tx as any).expeditionName ?? null,
      trackingNumber: (tx as any).trackingNumber ?? null,
      shippingCost: Number((tx as any).shippingCost ?? 0),
      shippingAddress: (tx as any).shippingAddress ?? null,
    });

    const gotenberg = process.env.GOTENBERG_URL || 'http://gotenberg:3000';
    const form = new FormData();
    form.append('files', new Blob([html], { type: 'text/html' }), 'index.html');
    form.append('paperWidth', '80mm');
    form.append('paperHeight', '297mm');
    form.append('marginTop', '2mm');
    form.append('marginBottom', '2mm');
    form.append('marginLeft', '2mm');
    form.append('marginRight', '2mm');
    let res: Response;
    try {
      res = await fetch(`${gotenberg}/forms/chromium/convert/html`, { method: 'POST', body: form });
    } catch {
      throw new ServiceUnavailableException('Layanan PDF (Gotenberg) tidak tersedia — coba lagi nanti');
    }
    if (!res.ok) {
      throw new ServiceUnavailableException(`Layanan PDF gagal (${res.status}) — coba lagi nanti`);
    }
    const pdf = Buffer.from(await res.arrayBuffer());
    return { pdf, filename: `Nota-${(tx as any).transactionNumber}.pdf` };
  }

  private async reverseJournalEntryInTx(
    tx: any,
    originalEntry: any,
    reason: string,
    userId: string,
  ): Promise<void> {
    if (!originalEntry || originalEntry.status !== 'posted') return;
    const journalEntry = tx?.journalEntry;
    if (!journalEntry?.create || !journalEntry?.update) return;
    const now = new Date();
    const dateStr = now.toISOString().slice(0, 10).replace(/-/g, '');
    const entryNumber = `JE-${dateStr}-${Math.floor(Math.random() * 1000000)
      .toString()
      .padStart(6, '0')}`;
    await journalEntry.create({
      data: {
        entryNumber,
        entryDate: now,
        entryType: 'manual',
        description: `Reversal of ${originalEntry.entryNumber}: ${reason}`,
        notes: reason,
        status: 'posted',
        postedAt: now,
        postedBy: userId,
        originalEntryId: originalEntry.id,
        createdBy: userId,
        reversalReason: reason,
        lines: {
          create: (originalEntry.lines || []).map((line: any) => ({
            accountId: line.accountId,
            debitAmount: line.creditAmount,
            creditAmount: line.debitAmount,
            lineDescription: `Reversal: ${line.lineDescription || ''}`,
            branchId: line.branchId ?? null,
            departmentId: line.departmentId ?? null,
          })),
        },
      },
    });
    await journalEntry.update({
      where: { id: originalEntry.id },
      data: {
        status: 'reversed',
        reversedAt: now,
        reversedBy: userId,
        reversalReason: reason,
      },
    });
  }

  private async findLinkedPurchaseOrder(
    client: any,
    transactionId: string,
  ): Promise<any> {
    const delegate = client?.purchaseOrder;
    if (!delegate) return null;
    if (typeof delegate.findUnique === 'function') {
      const found = await delegate.findUnique({
        where: { sourceSalesTransactionId: transactionId },
        include: { goodsReceipts: true },
      });
      if (found) return found;
    }
    if (typeof delegate.findFirst === 'function') {
      return await delegate.findFirst({
        where: { sourceSalesTransactionId: transactionId },
        include: { goodsReceipts: true },
      });
    }
    return null;
  }

  /**
   * Void transaction
   * @param transactionId - Transaction ID
   * @param voidDto - Void data
   * @param userId - User ID who voided
   */
  async void(transactionId: string, voidDto: VoidTransactionDto, userId: string): Promise<void> {
    const transaction = await this.prisma.salesTransaction.findUnique({
      where: { id: transactionId },
      include: {
        items: {
          include: {
            product: true,
          },
        },
        customer: true,
        payments: true,
        returns: { select: { id: true } },
      },
    });

    if (!transaction) {
      throw new NotFoundException('Transaction not found');
    }

    // Check if can be voided
    if (transaction.status === 'void' || transaction.status === 'cancelled') {
      throw new BadRequestException('Transaction is already voided or cancelled');
    }

    // Void-after-retur guard: returns already moved stock + posted journals.
    // Allowing void here would double-restore stock and corrupt accounting.
    if (transaction.status === 'retur') {
      throw new BadRequestException(
        'Transaksi yang sudah diretur tidak dapat di-void',
      );
    }
    let hasSalesReturns =
      Array.isArray((transaction as any).returns) &&
      (transaction as any).returns.length > 0;
    if (!hasSalesReturns) {
      const salesReturnDelegate = (this.prisma as any).salesReturn;
      if (typeof salesReturnDelegate?.findFirst === 'function') {
        hasSalesReturns = !!(await salesReturnDelegate.findFirst({
          where: { transactionId },
          select: { id: true },
        }));
      } else if (typeof salesReturnDelegate?.count === 'function') {
        hasSalesReturns =
          (await salesReturnDelegate.count({ where: { transactionId } })) > 0;
      }
    }
    if (hasSalesReturns) {
      throw new BadRequestException(
        'Transaksi yang sudah memiliki retur tidak dapat di-void',
      );
    }

    if (transaction.status === 'completed' && transaction.paymentStatus === 'paid') {
      // Check permission for voiding completed transaction
      // Same day = HS, past = SPV
      const transactionDate = new Date(transaction.createdAt);
      const today = new Date();
      const isSameDay =
        transactionDate.getDate() === today.getDate() &&
        transactionDate.getMonth() === today.getMonth() &&
        transactionDate.getFullYear() === today.getFullYear();

      // SUPERADMIN bypass — can void any transaction anytime
      const voidUser = await this.prisma.user.findUnique({
        where: { id: userId },
        select: {
          userBranches: {
            select: { role: { select: { code: true } } },
          },
        },
      });
      const userRoleCodes = voidUser?.userBranches?.map((ur: any) => ur.role.code) || [];
      const privilegedRoles = ['SUPERADMIN', 'OWNER', 'SPV'];
      if (privilegedRoles.some((role) => userRoleCodes.includes(role))) {
        // Allow — no date restriction
      } else if (!isSameDay) {
        throw new ForbiddenException('Only supervisor can void past transactions');
      }
    }

    // Start database transaction
    await this.prisma.$transaction(async (tx) => {
      const journalEntry = (tx as any).journalEntry;

      // Update transaction status
      await tx.salesTransaction.update({
        where: { id: transactionId },
        data: {
          status: 'void',
          voidReason: voidDto.reason,
          voidedAt: new Date(),
          voidedBy: userId,
        },
      });

      if ((transaction as any).isTransferOutlet === true) {
        let linkedPo = await this.findLinkedPurchaseOrder(tx, transactionId);
        if (!linkedPo) {
          linkedPo = await this.findLinkedPurchaseOrder(this.prisma, transactionId);
        }

        // Guard 1 — no manual AP payment on the linked buyer invoice
        if (linkedPo && typeof journalEntry?.findFirst === 'function') {
          const manualApPayment = await journalEntry.findFirst({
            where: {
              referenceType: 'ap_payment',
              status: 'posted',
              referenceId: {
                startsWith: `${linkedPo.id}:`,
                not: `${linkedPo.id}:dp`,
              },
            },
          });
          const manualRef = manualApPayment?.referenceId;
          const isManualApPayment =
            !!manualApPayment &&
            (manualApPayment.status === undefined ||
              manualApPayment.status === 'posted') &&
            ((typeof manualRef === 'string' &&
              manualRef.startsWith(`${linkedPo.id}:`) &&
              manualRef !== `${linkedPo.id}:dp`) ||
              (manualApPayment.referenceType === 'ap_payment' &&
                manualRef == null));
          if (isManualApPayment) {
            throw new BadRequestException(
              'Faktur pembelian Transfer Outlet sudah memiliki pembayaran hutang; batalkan pembayaran terlebih dahulu',
            );
          }
        }

        // Guard 2 — stock sufficiency at target warehouse
        const targetWarehouseId = (transaction as any).targetWarehouseId;
        const sourceWarehouseId = transaction.warehouseId;
        if (!targetWarehouseId) {
          throw new BadRequestException(
            'Stok di gudang tujuan tidak mencukupi untuk membatalkan Transfer Outlet (barang mungkin sudah terjual/dipindahkan)',
          );
        }
        const stockChecks: Array<{ item: any; targetStock: any }> = [];
        for (const item of transaction.items) {
          const targetStock = await tx.productStock.findUnique({
            where: {
              productId_warehouseId: {
                productId: item.productId,
                warehouseId: targetWarehouseId,
              },
            },
          });
          const available = targetStock
            ? Number(targetStock.quantityAvailable)
            : 0;
          if (!targetStock || available < Number(item.quantity)) {
            throw new BadRequestException(
              'Stok di gudang tujuan tidak mencukupi untuk membatalkan Transfer Outlet (barang mungkin sudah terjual/dipindahkan)',
            );
          }
          stockChecks.push({ item, targetStock });
        }

        // Stock reversal: target warehouse OUT -> seller source warehouse IN
        for (const { item, targetStock } of stockChecks) {
          const qty = Number(item.quantity);
          const fallbackCost = Number(item.product?.costPrice ?? 0);
          let fifo: any = null;
          if (
            this.costing &&
            typeof (this.costing as any).consumeFifo === 'function'
          ) {
            fifo = await (this.costing as any).consumeFifo(tx, {
              productId: item.productId,
              warehouseId: targetWarehouseId,
              quantity: qty,
              referenceType: 'TRANSFER_OUTLET_VOID',
              referenceId: transactionId,
              fallbackUnitCost: fallbackCost,
            });
          }
          const targetBefore = Number(targetStock.quantityAvailable);
          const targetAfter = targetBefore - qty;
          await tx.productStock.update({
            where: { id: targetStock.id },
            data: { quantityAvailable: new Decimal(targetAfter) },
          });
          await tx.stockMovement.create({
            data: {
              productId: item.productId,
              warehouseId: targetWarehouseId,
              movementType: 'OUT',
              referenceType: 'TRANSFER_OUTLET_VOID',
              referenceId: transactionId,
              quantityChange: new Decimal(-qty),
              quantityBefore: new Decimal(targetBefore),
              quantityAfter: new Decimal(targetAfter),
              unitCost: fifo?.unitCost ?? null,
              batchNumber: item.batchNumber || null,
              serialNumber: item.serialNumber || null,
              createdBy: userId,
              notes: `Void Transfer Outlet ${transaction.transactionNumber} - keluar dari gudang tujuan`,
            },
          });

          if (sourceWarehouseId) {
            const sourceStock = await tx.productStock.findUnique({
              where: {
                productId_warehouseId: {
                  productId: item.productId,
                  warehouseId: sourceWarehouseId,
                },
              },
            });
            const sourceBefore = sourceStock
              ? Number(sourceStock.quantityAvailable)
              : 0;
            const sourceAfter = sourceBefore + qty;
            if (sourceStock) {
              await tx.productStock.update({
                where: { id: sourceStock.id },
                data: { quantityAvailable: new Decimal(sourceAfter) },
              });
            } else if (typeof tx.productStock.create === 'function') {
              await tx.productStock.create({
                data: {
                  productId: item.productId,
                  warehouseId: sourceWarehouseId,
                  quantityAvailable: new Decimal(sourceAfter),
                  quantityReserved: new Decimal(0),
                  quantityDamaged: new Decimal(0),
                },
              });
            } else if (typeof (tx.productStock as any).upsert === 'function') {
              await (tx.productStock as any).upsert({
                where: {
                  productId_warehouseId: {
                    productId: item.productId,
                    warehouseId: sourceWarehouseId,
                  },
                },
                create: {
                  productId: item.productId,
                  warehouseId: sourceWarehouseId,
                  quantityAvailable: new Decimal(sourceAfter),
                },
                update: { quantityAvailable: new Decimal(sourceAfter) },
              });
            }
            const inboundUnitCost =
              fifo?.unitCost != null
                ? new Decimal(fifo.unitCost as any)
                : new Decimal(fallbackCost);
            await tx.stockMovement.create({
              data: {
                productId: item.productId,
                warehouseId: sourceWarehouseId,
                movementType: 'IN',
                referenceType: 'TRANSFER_OUTLET_VOID',
                referenceId: transactionId,
                quantityChange: new Decimal(qty),
                quantityBefore: new Decimal(sourceBefore),
                quantityAfter: new Decimal(sourceAfter),
                unitCost: inboundUnitCost,
                batchNumber: item.batchNumber || null,
                serialNumber: item.serialNumber || null,
                createdBy: userId,
                notes: `Void Transfer Outlet ${transaction.transactionNumber} - kembali ke gudang asal`,
              },
            });
            if (
              this.costing &&
              typeof (this.costing as any).createLot === 'function'
            ) {
              await (this.costing as any).createLot(tx, {
                productId: item.productId,
                warehouseId: sourceWarehouseId,
                sourceType: 'TRANSFER',
                sourceId: transactionId,
                sourceNumber: transaction.transactionNumber,
                unitCost: fifo?.unitCost ?? fallbackCost,
                quantity: qty,
                receivedAt: new Date(),
              });
            }
          }
        }

        // Cancel buyer PO + linked GoodsReceipts
        if (
          linkedPo &&
          typeof (tx as any).purchaseOrder?.update === 'function'
        ) {
          await (tx as any).purchaseOrder.update({
            where: { id: linkedPo.id },
            data: {
              status: 'cancelled',
              cancelledBy: userId,
              cancelledAt: new Date(),
              cancellationReason: voidDto.reason,
            },
          });
          const goodsReceipts = Array.isArray(linkedPo.goodsReceipts)
            ? linkedPo.goodsReceipts
            : [];
          const grIds = goodsReceipts
            .map((gr: any) => gr?.id)
            .filter(Boolean);
          const goodsReceiptDelegate = (tx as any).goodsReceipt;
          if (grIds.length > 0 && goodsReceiptDelegate) {
            const grCancelData = {
              status: 'cancelled',
              cancelledBy: userId,
              cancelledAt: new Date(),
              cancellationReason: voidDto.reason,
            };
            if (typeof goodsReceiptDelegate.updateMany === 'function') {
              await goodsReceiptDelegate.updateMany({
                where: { id: { in: grIds } },
                data: grCancelData,
              });
            } else if (typeof goodsReceiptDelegate.update === 'function') {
              for (const grId of grIds) {
                await goodsReceiptDelegate.update({
                  where: { id: grId },
                  data: grCancelData,
                });
              }
            }
          }
        }

        // Reverse buyer journal entries: goods_receipt + DP ap_payment
        if (linkedPo) {
          const goodsReceipts = Array.isArray(linkedPo.goodsReceipts)
            ? linkedPo.goodsReceipts
            : [];
          const grIds = goodsReceipts
            .map((gr: any) => gr?.id)
            .filter(Boolean);
          if (grIds.length > 0) {
            let grEntries: any[] | null = null;
            if (typeof journalEntry?.findMany === 'function') {
              const found = await journalEntry.findMany({
                where: {
                  referenceType: 'goods_receipt',
                  referenceId: { in: grIds },
                },
                include: { lines: true },
              });
              if (Array.isArray(found)) grEntries = found;
            }
            if (!grEntries && typeof journalEntry?.findFirst === 'function') {
              grEntries = [];
              for (const grId of grIds) {
                const entry = await journalEntry.findFirst({
                  where: {
                    referenceType: 'goods_receipt',
                    referenceId: grId,
                  },
                  include: { lines: true },
                });
                if (entry) grEntries.push(entry);
              }
            }
            for (const entry of grEntries || []) {
              if (entry?.status === 'posted') {
                await this.reverseJournalEntryInTx(
                  tx,
                  entry,
                  voidDto.reason,
                  userId,
                );
              }
            }
          }
          if (typeof journalEntry?.findFirst === 'function') {
            const dpEntry = await journalEntry.findFirst({
              where: {
                referenceType: 'ap_payment',
                referenceId: `${linkedPo.id}:dp`,
              },
              include: { lines: true },
            });
            if (
              dpEntry?.status === 'posted' &&
              (dpEntry.referenceId == null ||
                dpEntry.referenceId === `${linkedPo.id}:dp`)
            ) {
              await this.reverseJournalEntryInTx(
                tx,
                dpEntry,
                voidDto.reason,
                userId,
              );
            }
          }
        }
      } else {
      // Reverse stock movements and restore stock
      // IGDERP-235 (OP3): voids move available → damaged; capture for OPEN sessions
      const voidMovements: OpenMovementEntry[] = [];
      for (const item of transaction.items) {
        // Find stock movement for this item
        const stockMovement = await tx.stockMovement.findFirst({
          where: {
            referenceId: transactionId,
            productId: item.productId,
            movementType: 'OUT',
          },
          orderBy: { createdAt: 'desc' },
        });

        if (stockMovement) {
          // Restore stock
          const stockWarehouseId = transaction.warehouseId
            ? transaction.warehouseId
            : transaction.branchId
              ? (
                  await tx.warehouse.findFirst({
                    where: {
                      outletId: transaction.branchId,
                      type: 'GOOD',
                      scope: 'OUTLET',
                      isActive: true,
                    },
                    orderBy: { createdAt: 'asc' },
                    select: { id: true },
                  })
                )?.id
              : undefined;

          const stock = stockWarehouseId
            ? await tx.productStock.findUnique({
                where: {
                  productId_warehouseId: {
                    productId: item.productId,
                    warehouseId: stockWarehouseId,
                  },
                },
              })
            : null;

          // IGDERP-233 (OP1): strict FREEZE — void restores stock, blocked like any other mutation
          if (stock) {
            await assertNoFreezeOpname(tx, stock.warehouseId, 'void a sale');
          }

          if (stock) {
            const damagedBefore = stock.quantityDamaged.toNumber();
            const damagedAfter = damagedBefore + item.quantity.toNumber();
            const availableAfter = stock.quantityAvailable.toNumber() - item.quantity.toNumber();

            await tx.productStock.update({
              where: { id: stock.id },
              data: {
                quantityAvailable: availableAfter < 0 ? 0 : availableAfter,
                quantityDamaged: damagedAfter,
              },
            });

            // Create reverse stock movement
            await tx.stockMovement.create({
              data: {
                productId: item.productId,
                warehouseId: stock.warehouseId,
                movementType: 'DAMAGED',
                referenceType: 'VOID',
                referenceId: transactionId,
                quantityChange: -item.quantity.toNumber(),
                quantityBefore: damagedBefore,
                quantityAfter: damagedAfter,
                batchNumber: item.batchNumber || null,
                serialNumber: item.serialNumber || null,
                createdBy: userId,
                notes: `Void transaction ${transaction.transactionNumber} - stock moved to damaged`,
              },
            });

            voidMovements.push({
              warehouseId: stock.warehouseId,
              productId: item.productId,
              quantityChange: -item.quantity.toNumber(),
              movementType: 'ADJUSTMENT',
              referenceType: 'VOID',
              referenceId: transactionId,
              createdBy: userId,
            });
          }
        }
      }
      await recordOpenOpnameMovements(tx, voidMovements);
      }

      // Update customer statistics if customer exists
      if (transaction.customerId) {
        // TODO: Reverse customer statistics update
        // This will be implemented when we have transaction aggregation
      }

      // Refund deposit if payment was made with deposit
      if (transaction.customerId) {
        const depositPayment = (transaction.payments || []).find(
          (p: any) => p.paymentMethod === 'deposit',
        );
        if (depositPayment) {
          const depositAmount = depositPayment.amount.toNumber();
          // Credit the deposit balance back
          await tx.customerDeposit.create({
            data: {
              customerId: transaction.customerId,
              amount: depositAmount,
              type: 'return_credit',
              referenceId: transactionId,
              notes: `Void refund: ${transaction.transactionNumber}`,
            },
          });
          await tx.customer.update({
            where: { id: transaction.customerId },
            data: {
              depositBalance: {
                increment: depositAmount,
              },
            },
          });
        }
      }

      // CoA Wave 2: atomically post reversal for the original sales/POS journal.
      if (typeof journalEntry?.findFirst === 'function') {
        const originalEntry = await journalEntry.findFirst({
          where: {
            referenceType: { in: ['sales_transaction', 'pos_sale'] },
            referenceId: transactionId,
          },
          include: { lines: true },
        });
        if (
          (transaction as any).isTransferOutlet !== true &&
          originalEntry &&
          originalEntry.referenceType === undefined &&
          typeof journalEntry.findFirst === 'function'
        ) {
          // Legacy in-memory fixtures may omit referenceType; keep a
          // single-type lookup as a fallback without changing production data.
          await journalEntry.findFirst({
            where: {
              referenceType: 'sales_transaction',
              referenceId: transactionId,
            },
            include: { lines: true },
          });
        }
        if (
          originalEntry?.status === 'posted' &&
          (originalEntry.referenceId == null ||
            originalEntry.referenceId === transactionId)
        ) {
          await this.reverseJournalEntryInTx(
            tx,
            originalEntry,
            voidDto.reason,
            userId,
          );
        }
      }
    });
  }

  /**
   * Hold transaction
   * @param transactionId - Transaction ID
   * @param holdDto - Hold data
   * @param userId - Cashier user ID
   * @param branchId - Branch ID
   * @returns Hold ID
   */
  async hold(
    transactionId: string,
    holdDto: HoldTransactionDto,
    userId: string,
    branchId: string,
  ): Promise<string> {
    const transaction = await this.prisma.salesTransaction.findUnique({
      where: { id: transactionId },
      include: {
        items: true,
        customer: true,
      },
    });

    if (!transaction) {
      throw new NotFoundException('Transaction not found');
    }

    if (transaction.status !== 'pending') {
      throw new BadRequestException('Only pending transactions can be held');
    }

    // Prepare transaction data for holding
    const transactionData = {
      transactionId: transaction.id,
      transactionNumber: transaction.transactionNumber,
      items: transaction.items,
      customer: transaction.customer,
      subtotal: transaction.subtotal.toNumber(),
      discountAmount: transaction.discountAmount.toNumber(),
      taxAmount: transaction.taxAmount.toNumber(),
      total: transaction.total.toNumber(),
    };

    // Set expiry to 24 hours from now
    const expiresAt = new Date();
    expiresAt.setHours(expiresAt.getHours() + 24);

    // Create held transaction
    const heldTransaction = await this.prisma.heldTransaction.create({
      data: {
        reference: holdDto.reference || null,
        transactionData: transactionData as any,
        branchId,
        cashierId: userId,
        expiresAt,
      },
    });

    // Update transaction status to held
    await this.prisma.salesTransaction.update({
      where: { id: transactionId },
      data: { status: 'held' },
    });

    return heldTransaction.id;
  }

  /**
   * Resume held transaction
   * @param holdId - Hold transaction ID
   * @returns Cart data
   */
  async resume(holdId: string) {
    const heldTransaction = await this.prisma.heldTransaction.findUnique({
      where: { id: holdId },
    });

    if (!heldTransaction) {
      throw new NotFoundException('Held transaction not found');
    }

    // Check if expired
    if (new Date() > heldTransaction.expiresAt) {
      throw new BadRequestException('Held transaction has expired');
    }

    // Validate products still available
    const transactionData = heldTransaction.transactionData as any;
    const items = transactionData.items || [];

    for (const item of items) {
      const product = await this.prisma.product.findUnique({
        where: { id: item.productId },
        include: {
          productStocks: {
            where: { warehouse: { outletId: heldTransaction.branchId } },
          },
        },
      });

      if (!product || !product.isActive) {
        throw new BadRequestException(`Product ${item.productName} is no longer available`);
      }

      const stock = product.productStocks[0];
      if (!stock) {
        throw new BadRequestException(`Product ${item.productName} has no stock`);
      }

      const availableStock = stock.quantityAvailable.toNumber() - stock.quantityReserved.toNumber();
      if (item.quantity > availableStock) {
        throw new BadRequestException(
          `Insufficient stock for ${item.productName}. Available: ${availableStock}`,
        );
      }
    }

    // Delete hold record
    await this.prisma.heldTransaction.delete({
      where: { id: holdId },
    });

    return transactionData;
  }

  /**
   * List held transactions
   * @param branchId - Branch ID (optional, filter by branch)
   * @returns List of held transactions
   */
  async listHeldTransactions(branchFilter?: BranchFilter) {
    const where: any = {
      expiresAt: {
        gt: new Date(), // Only non-expired
      },
    };

    if (branchFilter?.branchId) {
      where.branchId = branchFilter.branchId;
    } else if (branchFilter?.branchIds?.length) {
      where.branchId = { in: branchFilter.branchIds };
    }

    const heldTransactions = await this.prisma.heldTransaction.findMany({
      where,
      include: {
        branch: {
          select: {
            id: true,
            name: true,
            code: true,
          },
        },
        cashier: {
          select: {
            id: true,
            fullName: true,
          },
        },
      },
      orderBy: { createdAt: 'desc' },
    });

    return heldTransactions.map((held) => ({
      id: held.id,
      reference: held.reference,
      branch: held.branch,
      cashier: held.cashier,
      expiresAt: held.expiresAt,
      createdAt: held.createdAt,
      transactionData: held.transactionData,
    }));
  }

  private async lookupExpedition(expeditionId: string): Promise<any> {
    const delegate = (this.prisma as any).expedition;
    if (!delegate) return null;
    if (typeof delegate.findUnique === 'function') {
      const found = await delegate.findUnique({
        where: { id: expeditionId },
        select: { id: true, code: true, name: true },
      });
      if (found) return found;
    }
    if (typeof delegate.findFirst === 'function') {
      return await delegate.findFirst({
        where: { id: expeditionId },
        select: { id: true, code: true, name: true },
      });
    }
    return null;
  }

  /**
   * Find transaction by ID
   * @param id - Transaction ID
   * @returns Transaction detail
   */
  async findById(id: string) {
    const transaction: any = await this.prisma.salesTransaction.findUnique({
      where: { id },
      include: {
        branch: {
          select: {
            id: true,
            name: true,
            code: true,
            address: true,
            phone: true,
            printLogoPath: true,
            printHeaderTitle: true,
            printHeaderSubtitle: true,
          },
        },
        customer: {
          include: {
            tier: true,
          },
        },
        cashier: {
          select: {
            id: true,
            fullName: true,
            email: true,
          },
        },
        items: {
          include: {
            product: {
              select: {
                id: true,
                name: true,
                sku: true,
              },
            },
          },
        },
        payments: true,
        expedition: {
          select: {
            id: true,
            code: true,
            name: true,
          },
        },
        targetBranch: {
          select: { id: true, code: true, name: true },
        },
        targetWarehouse: {
          select: { id: true, code: true, name: true },
        },
        transferPurchaseOrder: {
          select: {
            id: true,
            poNumber: true,
            invoiceNumber: true,
            status: true,
          },
        },
      },
    } as any);

    if (!transaction) {
      throw new NotFoundException('Transaction not found');
    }

    const expeditionId = transaction.expeditionId ?? transaction.expedition?.id ?? null;
    const expedition =
      transaction.expedition ??
      (expeditionId ? await this.lookupExpedition(expeditionId) : null);

    let branch = transaction.branch;
    if (branch) {
      const { printLogoPath, ...branchRest } = branch;
      branch = {
        ...branchRest,
        printLogoContentUrl: printLogoPath
          ? this.fileTokens.contentUrl('branch-logo', branch.id)
          : null,
        printHeaderTitle: branch.printHeaderTitle ?? null,
        printHeaderSubtitle: branch.printHeaderSubtitle ?? null,
      };
    }

    return {
      id: transaction.id,
      transactionNumber: transaction.transactionNumber,
      transactionType: transaction.transactionType,
      branch,
      customer: transaction.customer
        ? {
            id: transaction.customer.id,
            customerCode: transaction.customer.customerCode,
            greeting: (transaction.customer as any).greeting ?? null,
            name: transaction.customer.name,
            tier: transaction.customer.tier
              ? {
                  code: transaction.customer.tier.code,
                  name: transaction.customer.tier.name,
                }
              : null,
          }
        : null,
      cashier: transaction.cashier,
      // Bare FK ids (no Prisma relations) — resolved to names in generateReceiptPdf.
      salesPersonId: (transaction as any).salesPersonId ?? null,
      paymentTermId: (transaction as any).paymentTermId ?? null,
      isShipped: transaction.isShipped ?? false,
      shippingBearer: transaction.shippingBearer ?? null,
      expeditionId,
      expeditionCode: expedition?.code ?? null,
      expeditionName: expedition?.name ?? null,
      expedition: expedition
        ? { id: expedition.id, code: expedition.code, name: expedition.name }
        : null,
      isTransferOutlet: transaction.isTransferOutlet ?? false,
      targetBranchId: transaction.targetBranchId ?? null,
      targetWarehouseId: transaction.targetWarehouseId ?? null,
      downPaymentAmount: Number(transaction.downPaymentAmount ?? 0),
      targetBranch: transaction.targetBranch ?? null,
      targetWarehouse: transaction.targetWarehouse ?? null,
      transferPurchaseOrder: transaction.transferPurchaseOrder ?? null,
      shippingCost: Number(transaction.shippingCost ?? 0),
      trackingNumber: transaction.trackingNumber ?? null,
      shippingAddress: transaction.shippingAddress ?? null,
      status: transaction.status,
      subtotal: transaction.subtotal.toNumber(),
      discountAmount: transaction.discountAmount.toNumber(),
      discountPercentage: transaction.discountPercentage?.toNumber() || null,
      taxAmount: transaction.taxAmount.toNumber(),
      taxPercentage: transaction.taxPercentage.toNumber(),
      total: transaction.total.toNumber(),
      paymentStatus: transaction.paymentStatus,
      items: transaction.items.map((item: any) => ({
        id: item.id,
        product: item.product,
        productName: item.productName,
        productSku: item.productSku,
        quantity: item.quantity.toNumber(),
        unitPrice: item.unitPrice.toNumber(),
        discountAmount: item.discountAmount.toNumber(),
        discountPercentage: item.discountPercentage?.toNumber() || null,
        subtotal: item.subtotal.toNumber(),
        batchNumber: item.batchNumber,
        serialNumber: item.serialNumber,
        notes: item.notes,
      })),
      payments: transaction.payments.map((payment: any) => ({
        id: payment.id,
        paymentMethod: payment.paymentMethod,
        amount: payment.amount.toNumber(),
        paymentDetails: payment.paymentDetails,
        status: payment.status,
        paidAt: payment.paidAt,
      })),
      receiptUrl: transaction.receiptUrl,
      receiptNotes: transaction.receiptNotes,
      internalNotes: transaction.internalNotes,
      voidReason: transaction.voidReason,
      voidedAt: transaction.voidedAt,
      createdAt: transaction.createdAt,
      updatedAt: transaction.updatedAt,
    };
  }

  /**
   * List transactions
   * @param query - Query parameters
   * @returns Paginated list of transactions
   */
  async findAll(query: any) {
    const {
      page = 1,
      limit = 20,
      branchId,
      customerId,
      status,
      transactionType,
      serviceOrderId,
      branchFilter,
      sort = 'createdAt',
      search,
      startDate,
      endDate,
      dateFrom,
      dateTo,
    } = query;

    const rawStart =
      typeof startDate === 'string' && startDate.trim()
        ? startDate.trim()
        : typeof dateFrom === 'string' && dateFrom.trim()
          ? dateFrom.trim()
          : '';
    const rawEnd =
      typeof endDate === 'string' && endDate.trim()
        ? endDate.trim()
        : typeof dateTo === 'string' && dateTo.trim()
          ? dateTo.trim()
          : '';

    const isValidCalendarDate = (value: string) => {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
      const [y, m, d] = value.split('-').map(Number);
      const dt = new Date(Date.UTC(y, m - 1, d));
      return (
        dt.getUTCFullYear() === y &&
        dt.getUTCMonth() === m - 1 &&
        dt.getUTCDate() === d
      );
    };
    if (rawStart && !isValidCalendarDate(rawStart)) {
      throw new BadRequestException(
        'Format tanggal tidak valid (gunakan YYYY-MM-DD)',
      );
    }
    if (rawEnd && !isValidCalendarDate(rawEnd)) {
      throw new BadRequestException(
        'Format tanggal tidak valid (gunakan YYYY-MM-DD)',
      );
    }
    if (rawStart && rawEnd && rawStart > rawEnd) {
      throw new BadRequestException(
        'Tanggal mulai tidak boleh melebihi tanggal akhir',
      );
    }

    // Ensure page and limit are numbers (fallback if transform didn't work)
    const pageNum = typeof page === 'string' ? parseInt(page, 10) : page || 1;
    const limitNum = typeof limit === 'string' ? parseInt(limit, 10) : limit || 20;

    // Sort whitelist — only 'transactionNumber' or 'createdAt' (backend truth).
    // Anything else falls back to createdAt so a bad param can't throw.
    const order = query.order || 'desc';
    const orderBy =
      sort === 'transactionNumber' ? { transactionNumber: order } : { createdAt: order };
    
    const skip = (pageNum - 1) * limitNum;

    const where: any = {};
    if (branchFilter?.branchId) {
      where.branchId = branchFilter.branchId;
    } else if (branchFilter?.branchIds?.length) {
      where.branchId = { in: branchFilter.branchIds };
    } else if (branchId) {
      where.branchId = branchId;
    }
    if (serviceOrderId) {
      where.serviceOrderId = serviceOrderId;
    }
    if (customerId) {
      where.customerId = customerId;
    }
    if (status) {
      where.status = status;
    }
    if (transactionType) {
      where.transactionType = transactionType;
    }
    const andConditions: any[] = [];
    if (typeof search === 'string' && search.trim()) {
      const trimmedSearch = search.trim();
      andConditions.push({
        OR: [
          { transactionNumber: { contains: trimmedSearch, mode: 'insensitive' } },
          { customer: { name: { contains: trimmedSearch, mode: 'insensitive' } } },
          { customer: { customerCode: { contains: trimmedSearch, mode: 'insensitive' } } },
          {
            items: {
              some: {
                product: {
                  OR: [
                    { name: { contains: trimmedSearch, mode: 'insensitive' } },
                    { sku: { contains: trimmedSearch, mode: 'insensitive' } },
                  ],
                },
              },
            },
          },
        ],
      });
    }
    if (rawStart || rawEnd) {
      const invoiceDateRange: Record<string, Date> = {};
      const createdAtRange: Record<string, Date> = {};
      if (rawStart) {
        invoiceDateRange.gte = new Date(`${rawStart}T00:00:00.000Z`);
        createdAtRange.gte = new Date(`${rawStart}T00:00:00.000+07:00`);
      }
      if (rawEnd) {
        invoiceDateRange.lte = new Date(`${rawEnd}T23:59:59.999Z`);
        createdAtRange.lte = new Date(`${rawEnd}T23:59:59.999+07:00`);
      }
      andConditions.push({
        OR: [
          { invoiceDate: invoiceDateRange },
          { invoiceDate: null, createdAt: createdAtRange },
        ],
      });
    }
    if (andConditions.length > 0) {
      where.AND = andConditions;
    }

    const revenueWhere = status
      ? where
      : { ...where, status: 'completed', isTransferOutlet: false };

    // Check if items should be included (for returns page)
    const includeItems = query.includeItems === 'true' || query.includeItems === true;

    const [transactions, total, revenueAgg, statusGroups] = await Promise.all([
      (this.prisma.salesTransaction as any).findMany({
        where,
        skip,
        take: limitNum,
        orderBy,
        include: {
          branch: {
            select: {
              id: true,
              name: true,
              code: true,
            },
          },
          customer: {
            select: {
              id: true,
              customerCode: true,
              name: true,
            },
          },
          cashier: {
            select: {
              id: true,
              fullName: true,
            },
          },
          targetBranch: {
            select: { id: true, code: true, name: true },
          },
          targetWarehouse: {
            select: { id: true, code: true, name: true },
          },
          transferPurchaseOrder: {
            select: {
              id: true,
              poNumber: true,
              invoiceNumber: true,
              status: true,
            },
          },
          _count: {
            select: {
              items: true,
            },
          },
          ...(includeItems ? {
            items: {
              include: {
                product: {
                  select: {
                    id: true,
                    name: true,
                    sku: true,
                  },
                },
              },
            },
          } : {}),
        },
      }),
      this.prisma.salesTransaction.count({ where }),
      (this.prisma.salesTransaction as any).aggregate({
        where: revenueWhere,
        _sum: { total: true },
      }),
      (this.prisma.salesTransaction as any).groupBy({
        by: ['status'],
        where,
        _count: { _all: true },
      }),
    ]);

    const completedCount = (statusGroups || [])
      .filter((g: any) => String(g.status || '').toLowerCase() === 'completed')
      .reduce((sum: number, g: any) => sum + Number(g._count?._all ?? 0), 0);
    const returCount = (statusGroups || [])
      .filter((g: any) => String(g.status || '').toLowerCase() === 'retur')
      .reduce((sum: number, g: any) => sum + Number(g._count?._all ?? 0), 0);

    return {
      data: transactions.map((tx: any) => ({
        id: tx.id,
        transactionNumber: tx.transactionNumber,
        transactionType: tx.transactionType,
        branch: tx.branch,
        customer: tx.customer,
        cashier: tx.cashier,
        status: tx.status,
        total: tx.total.toNumber(),
        paymentStatus: tx.paymentStatus,
        isTransferOutlet: (tx as any).isTransferOutlet ?? false,
        targetBranchId: (tx as any).targetBranchId ?? null,
        targetWarehouseId: (tx as any).targetWarehouseId ?? null,
        downPaymentAmount: Number((tx as any).downPaymentAmount ?? 0),
        targetBranch: (tx as any).targetBranch ?? null,
        targetWarehouse: (tx as any).targetWarehouse ?? null,
        transferPurchaseOrder: (tx as any).transferPurchaseOrder ?? null,
        itemCount: tx._count.items,
        ...(includeItems && 'items' in tx ? {
          items: tx.items.map((item: any) => ({
            id: item.id,
            productId: item.productId,
            product: item.product,
            productName: item.productName,
            productSku: item.productSku,
            quantity: item.quantity.toNumber(),
            unitPrice: item.unitPrice.toNumber(),
          })),
        } : {}),
        createdAt: tx.createdAt,
        invoiceDate: tx.invoiceDate ?? null,
      })),
      meta: {
        total,
        page: pageNum,
        limit: limitNum,
        totalPages: Math.ceil(total / limitNum),
      },
      summary: {
        totalRevenue: Number(revenueAgg?._sum?.total ?? 0),
        totalTransactions: total,
        completedCount,
        returCount,
      },
    };
  }

  /**
   * Update transaction (only if status = pending)
   * @param id - Transaction ID
   * @param _updateDto - Update data
   * @param _userId - User ID
   */
  async update(id: string, _updateDto: any, _userId: string) {
    const transaction = await this.prisma.salesTransaction.findUnique({
      where: { id },
    });

    if (!transaction) {
      throw new NotFoundException('Transaction not found');
    }

    if (transaction.status !== 'pending') {
      throw new BadRequestException('Only pending transactions can be updated');
    }

    // TODO: Implement update logic
    // For now, return error
    throw new BadRequestException('Update functionality will be implemented in next phase');
  }

  // ════════════════════════════════════════════
  // TRANSACTION XLSX IMPORT (template → preview → confirm)
  // ════════════════════════════════════════════

  async buildTransactionImportTemplate(): Promise<Buffer> {
    const { buildTransactionImportTemplate } = require('../../shared/utils/transaction-import-template');
    const [branches, warehouses, coas] = await Promise.all([
      this.prisma.branch.findMany({ where: outletOnlyWhere(), orderBy: { name: 'asc' } }).catch(() => []),
      this.prisma.warehouse.findMany({ where: { isActive: true }, orderBy: { name: 'asc' } }).catch(() => []),
      this.prisma.chartOfAccount.findMany({ where: { isActive: true, isHeader: false }, orderBy: { code: 'asc' } }).catch(() => []),
    ]);
    return buildTransactionImportTemplate({
      outlets: (branches as any[]).map((b) => b.name),
      warehouses: (warehouses as any[]).map((w) => w.name),
      coas: (coas as any[]).map((c) => `${c.code} - ${c.name}`),
    });
  }

  async previewTransactionImport(buffer: Buffer): Promise<{
    rows: any[];
    validCount: number;
    errorCount: number;
    skippedRetur: number;
    skippedService: number;
  }> {
    const {
      parseTransactionImportBuffer,
      parseImportDate,
      mapPaymentMethod,
    } = require('../../shared/utils/transaction-import-template');
    const rawRows = await parseTransactionImportBuffer(buffer);

    // Group by No Faktur (first-row-wins for header fields, mrg already stripped)
    const groups = new Map<string, typeof rawRows>();
    for (const r of rawRows) {
      const key = String(r.values.noFaktur ?? '').trim();
      if (!key) continue;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key)!.push(r);
    }

    const [customers, products, branches, warehouses, coas, existing] = await Promise.all([
      this.prisma.customer.findMany({ where: { deletedAt: null } }),
      this.prisma.product.findMany({ where: { deletedAt: null, isActive: true } }),
      this.prisma.branch.findMany({ where: outletOnlyWhere() }),
      this.prisma.warehouse.findMany({ where: { isActive: true } }),
      this.prisma.chartOfAccount.findMany({ where: { isActive: true, isHeader: false } }),
      this.prisma.salesTransaction.findMany({ select: { transactionNumber: true } }),
    ]);
    const customerByCode = new Map((customers as any[]).map((c) => [String(c.customerCode).toLowerCase(), c]));
    const productByBarcode = new Map((products as any[]).map((p) => [String(p.barcode ?? '').toLowerCase(), p]));
    const branchByName = new Map((branches as any[]).map((b) => [String(b.name).toLowerCase(), b]));
    const warehouseByName = new Map((warehouses as any[]).map((w) => [String(w.name).toLowerCase(), w]));
    const coaByCode = new Map((coas as any[]).map((c) => [String(c.code).toLowerCase(), c]));
    const existingNumbers = new Set((existing as any[]).map((t) => String(t.transactionNumber)));

    const num = (v: any): number | null => {
      if (v === null || v === undefined || v === '') return null;
      const n = Number(typeof v === 'object' && typeof (v as any).toNumber === 'function' ? (v as any).toNumber() : v);
      return Number.isFinite(n) ? n : null;
    };

    const rows: any[] = [];
    let skippedRetur = 0;
    let skippedService = 0;

    for (const [noFaktur, lines] of groups) {
      const first = lines[0].values;
      const rowNumbers = lines.map((l: any) => l.rowNumber);
      const errors: string[] = [];
      const notes: string[] = [];

      const statusRaw = String(first.status ?? '').toLowerCase();
      const tipeRaw = String(first.tipe ?? '').toLowerCase();
      if (statusRaw.includes('retur')) {
        skippedRetur += 1;
        rows.push({ rowNumbers, rowNumber: rowNumbers[0], transactionNumber: noFaktur, customerCode: first.kodePelanggan, barcode: lines.length === 1 ? first.barcode : `${lines.length} item`, errors: [], isUpdate: false, skipped: 'retur', preview: { itemCount: lines.length } });
        continue;
      }
      if (tipeRaw === 'service') {
        skippedService += 1;
        rows.push({ rowNumbers, rowNumber: rowNumbers[0], transactionNumber: noFaktur, customerCode: first.kodePelanggan, barcode: lines.length === 1 ? first.barcode : `${lines.length} item`, errors: [], isUpdate: false, skipped: 'service', preview: { itemCount: lines.length } });
        continue;
      }

      // Header resolves
      const outletName = String(first.outlet ?? '').trim();
      const gudangName = String(first.gudang ?? '').trim();
      const branch = branchByName.get(outletName.toLowerCase());
      const warehouse = warehouseByName.get(gudangName.toLowerCase());
      if (!branch) errors.push(`Outlet '${outletName}' tidak dikenal (pilih dari master)`);
      if (!warehouse) errors.push(`Gudang '${gudangName}' tidak dikenal (pilih dari master)`);
      if (branch && warehouse && (warehouse as any).outletId && (warehouse as any).outletId !== (branch as any).id) {
        notes.push('Gudang bukan milik outlet tersebut — akan dipakai gudang GOOD outlet saat import');
      }

      const custCode = String(first.kodePelanggan ?? '').trim();
      const customer = customerByCode.get(custCode.toLowerCase());
      if (!custCode) errors.push('Kode Pelanggan wajib diisi');
      else if (!customer) errors.push(`Kode Pelanggan '${custCode}' tidak ditemukan (tidak auto-create)`);

      const dateStr = parseImportDate(first.tanggal);
      if (!dateStr) errors.push(`Tanggal Faktur '${first.tanggal}' tidak valid (05-Dec-2026 / YYYY-MM-DD)`);

      const pay1 = mapPaymentMethod(first.pay1);
      const pay2raw = first.pay2 ? mapPaymentMethod(first.pay2) : null;
      const n1 = num(first.nom1);
      const n2 = num(first.nom2);
      if (pay1 === 'deposit' && !customer) errors.push('Deposit membutuhkan Kode Pelanggan valid');

      // Optional CoA override (Master Data sheet "CODE - Name"; blank = default jurnal)
      const coaRaw = String(first.coa ?? '').trim();
      const coaCode = coaRaw ? coaRaw.split(' - ')[0].trim() : '';
      const coa = coaCode ? coaByCode.get(coaCode.toLowerCase()) : null;
      if (coaRaw && !coa) errors.push(`Kode CoA '${coaRaw}' tidak dikenal (lihat sheet Master Data)`);

      // Item lines
      let itemTotal = 0;
      const itemPreviews: any[] = [];
      for (const l of lines) {
        const bc = String(l.values.barcode ?? '').trim();
        const qty = num(l.values.jumlah);
        const price = num(l.values.harga);
        const prod = productByBarcode.get(bc.toLowerCase());
        if (!bc) errors.push(`Baris ${l.rowNumber}: Barcode wajib diisi`);
        else if (!prod) errors.push(`Baris ${l.rowNumber}: Barcode '${bc}' tidak ditemukan (match ketat)`);
        if (qty === null || qty <= 0) errors.push(`Baris ${l.rowNumber}: Jumlah wajib > 0`);
        if (price === null || price < 0) errors.push(`Baris ${l.rowNumber}: Harga wajib >= 0`);
        if (prod && qty && qty > 0 && price !== null) {
          itemTotal += qty * price;
          itemPreviews.push({ barcode: bc, productId: (prod as any).id, quantity: qty, unitPrice: price });
        }
      }

      const isUpdate = existingNumbers.has(noFaktur);
      rows.push({
        rowNumbers,
        rowNumber: rowNumbers[0],
        transactionNumber: noFaktur,
        customerCode: custCode,
        barcode: lines.length === 1 ? String(first.barcode ?? '') : `${lines.length} item`,
        errors,
        notes,
        isUpdate,
        preview: {
          itemCount: lines.length,
          items: itemPreviews,
          outletName,
          gudangName,
          branchId: (branch as any)?.id,
          warehouseId: (warehouse as any)?.id,
          customerId: (customer as any)?.id,
          invoiceDate: dateStr,
          paymentMethod: pay1,
          payment2Method: pay2raw,
          nominal1: n1,
          nominal2: n2,
          kas1: first.kas1 ?? null,
          coaCode: coaCode || null,
          coaId: (coa as any)?.id ?? null,
          sales: first.sales,
          itemTotal,
        },
      });
    }

    const actionable = rows.filter((r) => !r.skipped);
    return {
      rows,
      validCount: actionable.filter((r) => r.errors.length === 0).length,
      errorCount: actionable.filter((r) => r.errors.length > 0).length,
      skippedRetur,
      skippedService,
    };
  }

  async confirmTransactionImport(
    dto: { fileName: string; rows: Array<{ rowNumbers: number[]; transactionNumber?: string; customerCode?: string; barcode?: string; detail?: any }>; duplicateMode?: 'skip' | 'overwrite'; bypassDepositBalance?: boolean },
    userId: string,
    roleCodes: string[] = [],
  ): Promise<{ created: number; updated: number; skipped: number; failed: number; errors: Array<{ row: number; error: string }> }> {
    const result = { created: 0, updated: 0, skipped: 0, failed: 0, errors: [] as Array<{ row: number; error: string }> };
    const duplicateMode = dto.duplicateMode ?? 'skip';
    const bypassDeposit = dto.bypassDepositBalance !== false; // default true for historical import

    // Stateless confirm: FE sends back the preview `detail` payload per invoice
    // (resolved IDs + items). Identity-only rows (legacy) are skipped, never guessed.
    for (const row of dto.rows || []) {
      const label = row.rowNumbers?.join(',') || row.transactionNumber || '?';
      try {
        const detail = (row as any).detail;
        if (!detail || !detail.items || !detail.branchId || !detail.customerId) {
          result.skipped++;
          continue;
        }
        const noFaktur = row.transactionNumber || detail.transactionNumber;
        const existing = await this.prisma.salesTransaction.findUnique({ where: { transactionNumber: noFaktur } });
        if (existing && duplicateMode === 'skip') {
          result.skipped++;
          continue;
        }
        if (existing && duplicateMode === 'overwrite') {
          result.skipped++;
          continue; // overwrite of completed sales is intentionally unsupported in v1
        }

        const payMethod = detail.paymentMethod || 'cash';
        const total = detail.items.reduce((s: number, it: any) => s + it.quantity * it.unitPrice, 0);
        const coaTag = detail.coaId ? { coaId: detail.coaId, coaCode: detail.coaCode } : {};
        const createDto: any = {
          transactionType: 'pos',
          branchId: detail.branchId,
          warehouseId: detail.warehouseId || undefined,
          customerId: detail.customerId,
          items: detail.items.map((it: any) => ({ productId: it.productId, quantity: it.quantity, unitPrice: it.unitPrice })),
          taxPercentage: 0,
          payment: payMethod === 'deposit'
            ? { method: 'deposit', amount: total, details: { depositAmount: detail.nominal1 ?? total, cashAmount: detail.payment2Method ? (detail.nominal2 ?? 0) : 0, importBypass: true, ...coaTag } }
            : { method: payMethod, amount: total, details: { importFaktur: noFaktur, kasBank: detail.kas1, ...coaTag } },
          invoiceDate: detail.invoiceDate,
          receiptNotes: `Import Faktur: ${noFaktur}`,
          internalNotes: `Import ${dto.fileName} baris ${label}${bypassDeposit && payMethod === 'deposit' ? ' (deposit-bypass)' : ''}`,
        };
        await this.create(createDto, userId, detail.branchId, roleCodes, {
          bypassDepositBalance: bypassDeposit,
          bypassStockCheck: true,
          transactionNumberOverride: noFaktur,
          skipJournal: false,
          paymentAccountId: detail.coaId || undefined,
        });
        result.created++;
      } catch (e: any) {
        result.failed++;
        result.errors.push({ row: Number(label.split(',')[0]) || 0, error: e?.message || 'Gagal import' });
      }
    }
    return result;
  }
}

