import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ForbiddenException,
  Optional,
} from '@nestjs/common';
import { PrismaService } from '../../../shared/services/prisma.service';
import { buildPerWordOrSearch } from '../../../shared/services/search.utils';
import { outletOnlyWhere } from '../../../shared/utils/outlet-scope';
import { CreatePurchaseOrderDto } from '../dto/create-purchase-order.dto';
import { UpdatePurchaseOrderDto } from '../dto/update-purchase-order.dto';
import { ApprovePurchaseOrderDto } from '../dto/approve-purchase-order.dto';
import { RejectPurchaseOrderDto } from '../dto/reject-purchase-order.dto';
import {
  computeEffectivePermissions,
  hasUserPermission,
  isPermissionWithinDefaults,
} from '../../../shared/utils/permissions.util';
import {
  assertBranchAllowed,
  isGlobalBranchUser,
  resolveBranchFilter,
} from '../../../common/branch-access.util';
import { Decimal } from '@prisma/client/runtime/library';
import { NotificationsService, RecipientResolverService } from '../../notifications';

/**
 * S2 (cda254f1): overdue = due date has passed and the PO is still live.
 * Uses the WIB calendar day; payment tracking arrives with the finance round
 * (v1 = visual flag only).
 */
export function isPurchaseOrderOverdue(
  dueDate: Date | null | undefined,
  status: string,
): boolean {
  if (!dueDate) return false;
  if (status === 'cancelled' || status === 'rejected') return false;
  const todayWib = new Date(Date.now() + 7 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const dueStr = new Date(dueDate).toISOString().slice(0, 10);
  return dueStr < todayWib;
}

@Injectable()
export class PurchaseOrdersService {
  constructor(
    private prisma: PrismaService,
    @Optional() private notifications?: NotificationsService,
    @Optional() private recipientResolver?: RecipientResolverService,
  ) {}

  private formatAmount(val: any): string {
    const amount = typeof val?.toNumber === 'function' ? val.toNumber() : Number(val ?? 0);
    return amount.toLocaleString('id-ID');
  }

  private async safeNotify(
    input: {
      eventType: string;
      title: string;
      body: string;
      po: { id: string; branchId: string };
      actorId: string;
      recipientUserIds?: string[];
      priority?: 'normal' | 'high';
      metadata?: Record<string, any>;
    },
    resolveRecipients?: (resolver: RecipientResolverService) => Promise<string[]>,
  ) {
    const notifications = this.notifications;
    const resolver = this.recipientResolver;
    if (!notifications) return;
    try {
      let recipientUserIds = input.recipientUserIds ?? [];
      if (resolveRecipients) {
        if (!resolver) return;
        recipientUserIds = await resolveRecipients(resolver);
      }
      await notifications.dispatch({
        eventType: input.eventType,
        recipientUserIds,
        actorId: input.actorId,
        title: input.title,
        body: input.body,
        actionUrl: `/purchasing/po/${input.po.id}`,
        mobileUrl: `/m/po/${input.po.id}`,
        entityType: 'purchase_order',
        entityId: input.po.id,
        branchId: input.po.branchId,
        priority: input.priority,
        metadata: input.metadata,
      });
    } catch (error: any) {
      console.warn(
        `[notifications] PO ${input.eventType} skipped:`,
        error?.message ?? error,
      );
    }
  }

  /**
   * Generate PO number: PO-YYYYMMDD-XXXXXX
   */
  private generatePONumber(): string {
    const date = new Date();
    const dateStr = date.toISOString().slice(0, 10).replace(/-/g, '');
    const random = Math.floor(Math.random() * 1000000)
      .toString()
      .padStart(6, '0');
    return `PO-${dateStr}-${random}`;
  }

  /**
   * IGDERP-79 (8 Sep): due date = supplier invoice date + payment term days.
   */
  private computeDueDate(
    invoiceDate: Date | null | undefined,
    termDays?: number | null,
  ): Date | null {
    if (!invoiceDate || !termDays || termDays <= 0) {
      return null;
    }
    return new Date(invoiceDate.getTime() + termDays * 24 * 60 * 60 * 1000);
  }

  /** IGDERP-82 (S3): edit-after-approval gate — SUPERADMIN bypass, else the
   *  user's effective permissions must cover `purchasing.edit_after_approval`. */
  private async canEditAfterApproval(userId: string): Promise<boolean> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        userBranches: {
          select: {
            deniedPermissions: true,
            role: { select: { code: true, defaultPermissions: true } },
          },
        },
      },
    });
    const rows = (user?.userBranches || []) as any[];
    if (rows.some((r) => r.role?.code === 'SUPERADMIN')) return true;
    const effective = computeEffectivePermissions(rows);
    return isPermissionWithinDefaults('purchasing.edit_after_approval', effective);
  }

  /** IGDERP-82 (S3): JSON-safe audit snapshot (decimals/dates as strings). */
  private buildEditSnapshot(po: any) {
    const dec = (v: any) => (v == null ? null : v.toString());
    const dt = (v: any) => (v == null ? null : new Date(v).toISOString());
    return {
      status: po.status,
      invoiceNumber: po.invoiceNumber ?? null,
      invoiceDate: dt(po.invoiceDate),
      dueDate: dt(po.dueDate),
      orderDate: dt(po.orderDate),
      expectedDeliveryDate: dt(po.expectedDeliveryDate),
      paymentTerms: po.paymentTerms ?? null,
      paymentTermDays: po.paymentTermDays ?? null,
      subtotal: dec(po.subtotal),
      discountAmount: dec(po.discountAmount),
      taxAmount: dec(po.taxAmount),
      shippingCost: dec(po.shippingCost),
      totalAmount: dec(po.totalAmount),
      notes: po.notes ?? null,
      items: (po.items || []).map((i: any) => ({
        productId: i.productId,
        quantityOrdered: dec(i.quantityOrdered),
        quantityReceived: dec(i.quantityReceived),
        unitPrice: dec(i.unitPrice),
        discountPercent: dec(i.discountPercent),
        subtotal: dec(i.subtotal),
      })),
    };
  }

  /**
   * Get required approvers based on total amount
   */
  private getRequiredApprovers(totalAmount: number): string[] {
    if (totalAmount < 5000000) {
      return ['CSO']; // < Rp 5M: CSO only
    } else if (totalAmount <= 50000000) {
      return ['CSO', 'CFO']; // Rp 5M - 50M: CSO + CFO
    } else {
      return ['CSO', 'CFO', 'OWNER']; // > Rp 50M: CSO + CFO + Owner notification
    }
  }

  /**
   * Create purchase order (submitted = pending; no draft anymore)
   */
  async create(dto: CreatePurchaseOrderDto, userId: string, req?: any) {
    // Validate supplier (IGDERP-381: suppliers live in their own table)
    const supplier = await this.prisma.supplier.findUnique({
      where: { id: dto.supplier_id },
    });

    if (!supplier || supplier.deletedAt) {
      throw new NotFoundException('Supplier not found');
    }

    // IGDERP-79 (8 Sep): supplier invoice no. + date are mandatory at creation
    if (!dto.invoice_number || !dto.invoice_number.trim()) {
      throw new BadRequestException('Nomor invoice supplier wajib diisi');
    }
    if (!dto.invoice_date) {
      throw new BadRequestException('Tanggal invoice supplier wajib diisi');
    }
    if (!dto.expected_delivery_date) {
      throw new BadRequestException('Perkiraan barang diterima wajib diisi');
    }

    // Destination is always central-good (27 Aug §9) — the outlet selector was
    // removed from the UI (8 Sep). If the client still sends branch_id we honor
    // it; otherwise fall back to the creator's branch (operator = logged-in
    // account), then to any active branch for global users without assignments.
    let branchId = dto.branch_id;
    if (branchId) {
      const branch = await this.prisma.branch.findUnique({
        where: { id: branchId },
      });

      if (!branch) {
        throw new BadRequestException('Cabang tidak ditemukan');
      }
      if (branch.isActive === false || branch.type === 'NON_SALES') {
        throw new BadRequestException(
          'Cabang non-sales atau tidak aktif tidak dapat digunakan untuk purchase order',
        );
      }
    } else {
      const userBranch = await this.prisma.userBranch.findFirst({
        where: { userId, branch: outletOnlyWhere() },
        orderBy: { isPrimary: 'desc' },
        select: { branchId: true },
      });
      branchId = userBranch?.branchId;
      if (!branchId) {
        const fallbackBranch = await this.prisma.branch.findFirst({
          where: outletOnlyWhere(),
          orderBy: { createdAt: 'asc' },
          select: { id: true },
        });
        branchId = fallbackBranch?.id;
      }
      if (!branchId) {
        throw new BadRequestException('Tidak ada cabang aktif — hubungi administrator');
      }
    }

    if (req) {
      assertBranchAllowed(req, branchId);
    }

    // Validate products
    for (const item of dto.items) {
      const product = await this.prisma.product.findUnique({
        where: { id: item.product_id },
      });

      if (!product) {
        throw new NotFoundException(`Product ${item.product_id} not found`);
      }
    }

    // Calculate totals
    let subtotal = new Decimal(0);
    const itemsData = dto.items.map((item) => {
      const unitPrice = new Decimal(item.unit_price);
      const quantity = new Decimal(item.quantity_ordered);
      const discountPercent = new Decimal(item.discount_percent || 0);
      const discountAmount = unitPrice
        .times(quantity)
        .times(discountPercent)
        .dividedBy(100);
      const itemSubtotal = unitPrice.times(quantity).minus(discountAmount);

      subtotal = subtotal.plus(itemSubtotal);

      return {
        productId: item.product_id,
        quantityOrdered: quantity,
        unitPrice,
        discountPercent,
        discountAmount,
        subtotal: itemSubtotal,
        notes: item.notes,
      };
    });

    const discountAmount = new Decimal(dto.discount_amount || 0);
    const taxAmount = new Decimal(dto.tax_amount || 0);
    const shippingCost = new Decimal(dto.shipping_cost || 0);
    const totalAmount = subtotal.minus(discountAmount).plus(taxAmount).plus(shippingCost);

    if (totalAmount.lessThanOrEqualTo(0)) {
      throw new BadRequestException('Total amount must be greater than 0');
    }

    // Create PO
    const po = await this.prisma.purchaseOrder.create({
      data: {
        poNumber: this.generatePONumber(),
        supplierId: dto.supplier_id,
        branchId,
        status: 'pending',
        invoiceNumber: dto.invoice_number.trim(),
        invoiceDate: new Date(dto.invoice_date),
        dueDate: this.computeDueDate(new Date(dto.invoice_date), dto.payment_term_days),
        orderDate: new Date(dto.order_date),
        expectedDeliveryDate: dto.expected_delivery_date
          ? new Date(dto.expected_delivery_date)
          : null,
        paymentTerms: dto.payment_terms,
        paymentTermDays: dto.payment_term_days,
        subtotal,
        discountAmount,
        taxAmount,
        shippingCost,
        totalAmount,
        notes: dto.notes,
        createdBy: userId,
        items: {
          create: itemsData,
        },
      },
      include: {
        supplier: true,
        branch: true,
        items: {
          include: {
            product: {
              include: {
                category: true,
                brand: true,
              },
            },
          },
        },
      },
    });

    await this.safeNotify(
      {
        eventType: 'purchasing.po.submitted',
        title: `Purchase Order ${po.poNumber} Diajukan`,
        body: `PO ${po.poNumber} senilai Rp ${this.formatAmount(po.totalAmount)} menunggu persetujuan.`,
        po,
        actorId: userId,
      },
      (resolver) => resolver.resolveApprovalSettingUsers('PURCHASE_ORDER', po.branchId),
    );

    return po;
  }

  /**
   * List purchase orders
   */
  async findAll(params: {
    page?: number;
    limit?: number;
    search?: string;
    status?: string;
    supplierId?: string;
    branchId?: string;
    branchIds?: string[];
    startDate?: string;
    endDate?: string;
  }, req?: any) {
    if (req) {
      const filter = resolveBranchFilter(req, params.branchId);
      params.branchId = filter.branchId;
      params.branchIds = filter.all ? undefined : filter.branchIds;
    }
    const page = params.page || 1;
    const limit = Math.min(params.limit || 20, 100);
    const skip = (page - 1) * limit;

    const where: any = {};

    if (params.search) {
      const poFilter = buildPerWordOrSearch(params.search, (word) => [
        { poNumber: { contains: word, mode: 'insensitive' } },
        { supplier: { name: { contains: word, mode: 'insensitive' } } },
        { supplier: { supplierCode: { contains: word, mode: 'insensitive' } } },
      ]);
      if (poFilter) where.AND = poFilter;
    }

    if (params.status && params.status !== 'all') {
      where.status = params.status;
    }

    if (params.supplierId) {
      where.supplierId = params.supplierId;
    }

    if (params.branchId) {
      where.branchId = params.branchId;
    } else if (params.branchIds?.length) {
      // "Semua Cabang" → user's accessible branches only
      where.branchId = { in: params.branchIds };
    }

    if (params.startDate || params.endDate) {
      where.orderDate = {};
      if (params.startDate) {
        where.orderDate.gte = new Date(params.startDate);
      }
      if (params.endDate) {
        where.orderDate.lte = new Date(params.endDate);
      }
    }

    const [data, total] = await Promise.all([
      this.prisma.purchaseOrder.findMany({
        where,
        skip,
        take: limit,
        include: {
          supplier: {
            select: {
              id: true,
              supplierCode: true,
              name: true,
              phone: true,
              email: true,
            },
          },
          branch: {
            select: {
              id: true,
              code: true,
              name: true,
            },
          },
          sourceSalesTransaction: {
            select: { id: true, transactionNumber: true },
          },
          targetWarehouse: {
            select: { id: true, code: true, name: true },
          },
          items: {
            include: {
              product: {
                select: {
                  id: true,
                  sku: true,
                  name: true,
                },
              },
            },
          },
        },
        orderBy: { createdAt: 'desc' },
      }),
      this.prisma.purchaseOrder.count({ where }),
    ]);

    return {
      data: data.map((po) => ({
        ...po,
        isOverdue: isPurchaseOrderOverdue(po.dueDate, po.status),
        subtotal: po.subtotal.toNumber(),
        discountAmount: po.discountAmount.toNumber(),
        taxAmount: po.taxAmount.toNumber(),
        shippingCost: po.shippingCost.toNumber(),
        totalAmount: po.totalAmount.toNumber(),
        items: po.items.map((item) => ({
          ...item,
          quantityOrdered: item.quantityOrdered.toNumber(),
          quantityReceived: item.quantityReceived.toNumber(),
          unitPrice: item.unitPrice.toNumber(),
          discountPercent: item.discountPercent.toNumber(),
          discountAmount: item.discountAmount.toNumber(),
          subtotal: item.subtotal.toNumber(),
        })),
      })),
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
    };
  }

  /**
   * Get purchase order by ID
   */
  async findById(id: string, req?: any) {
    const po = await this.prisma.purchaseOrder.findUnique({
      where: { id },
      include: {
        supplier: true,
        branch: true,
        sourceSalesTransaction: {
          select: { id: true, transactionNumber: true },
        },
        targetWarehouse: {
          select: { id: true, code: true, name: true },
        },
        items: {
          include: {
            product: {
              include: {
                category: true,
                brand: true,
              },
            },
          },
        },
        goodsReceipts: {
          include: {
            items: {
              include: {
                product: {
                  select: {
                    id: true,
                    sku: true,
                    name: true,
                  },
                },
              },
            },
          },
        },
      },
    });

    if (!po) {
      throw new NotFoundException('Purchase order not found');
    }

    if (req) {
      assertBranchAllowed(req, po.branchId);
    }

    return {
      ...po,
      isOverdue: isPurchaseOrderOverdue(po.dueDate, po.status),
      subtotal: po.subtotal.toNumber(),
      discountAmount: po.discountAmount.toNumber(),
      taxAmount: po.taxAmount.toNumber(),
      shippingCost: po.shippingCost.toNumber(),
      totalAmount: po.totalAmount.toNumber(),
      items: po.items.map((item) => ({
        ...item,
        quantityOrdered: item.quantityOrdered.toNumber(),
        quantityReceived: item.quantityReceived.toNumber(),
        unitPrice: item.unitPrice.toNumber(),
        discountPercent: item.discountPercent.toNumber(),
        discountAmount: item.discountAmount.toNumber(),
        subtotal: item.subtotal.toNumber(),
      })),
    };
  }

  /**
   * Update purchase order (only if draft)
   */
  async update(id: string, dto: UpdatePurchaseOrderDto, userId: string, req?: any) {
    const po = await this.prisma.purchaseOrder.findUnique({
      where: { id },
      include: { items: true },
    });

    if (!po) {
      throw new NotFoundException('Purchase order not found');
    }

    if (req) {
      assertBranchAllowed(req, po.branchId);
    }

    // IGDERP-82 (S3) status guard matrix —
    //   pending  → normal corrections by the purchasing team (no extra gate)
    //   rejected → "revisi": edit then resubmit (flips back to pending)
    //   approved/ordered → post-approval edit: permission + mandatory reason + audit log
    //   received/partially_received/cancelled → locked
    const EDITABLE_STATUSES = ['draft', 'pending', 'rejected'];
    const POST_APPROVAL_STATUSES = ['approved', 'ordered'];
    const isPostApproval = POST_APPROVAL_STATUSES.includes(po.status);
    if (!EDITABLE_STATUSES.includes(po.status) && !isPostApproval) {
      throw new BadRequestException(`Cannot update purchase order with status: ${po.status}`);
    }
    if (isPostApproval) {
      if (!dto.reason || !dto.reason.trim()) {
        throw new BadRequestException('Alasan revisi wajib diisi untuk PO yang sudah di-approve');
      }
      const allowed = await this.canEditAfterApproval(userId);
      if (!allowed) {
        throw new ForbiddenException(
          'Tidak berwenang mengedit PO setelah approve (butuh permission purchasing.edit_after_approval)',
        );
      }
    }

    if (dto.invoice_number !== undefined && !dto.invoice_number.trim()) {
      throw new BadRequestException('Nomor invoice supplier wajib diisi');
    }

    // If items are provided, recalculate totals
    let subtotal = po.subtotal;
    let itemsData = undefined;

    if (dto.items && dto.items.length > 0) {
      // Validate products
      for (const item of dto.items) {
        const product = await this.prisma.product.findUnique({
          where: { id: item.product_id },
        });

        if (!product) {
          throw new NotFoundException(`Product ${item.product_id} not found`);
        }
      }

      // Recalculate
      subtotal = new Decimal(0);
      itemsData = dto.items.map((item) => {
        const unitPrice = new Decimal(item.unit_price);
        const quantity = new Decimal(item.quantity_ordered);
        const discountPercent = new Decimal(item.discount_percent || 0);
        const discountAmount = unitPrice
          .times(quantity)
          .times(discountPercent)
          .dividedBy(100);
        const itemSubtotal = unitPrice.times(quantity).minus(discountAmount);

        subtotal = subtotal.plus(itemSubtotal);

        return {
          productId: item.product_id,
          quantityOrdered: quantity,
          unitPrice,
          discountPercent,
          discountAmount,
          subtotal: itemSubtotal,
          notes: item.notes,
        };
      });
    }

    const discountAmount = new Decimal(dto.discount_amount ?? po.discountAmount);
    const taxAmount = new Decimal(dto.tax_amount ?? po.taxAmount);
    const shippingCost = new Decimal(dto.shipping_cost ?? po.shippingCost);
    const totalAmount = subtotal.minus(discountAmount).plus(taxAmount).plus(shippingCost);

    const beforeSnapshot = this.buildEditSnapshot(po);

    return await this.prisma.$transaction(async (tx) => {
      // Delete existing items if new items provided
      if (itemsData) {
        await tx.purchaseOrderItem.deleteMany({
          where: { purchaseOrderId: id },
        });
      }

      // Update PO
      const updated = await tx.purchaseOrder.update({
        where: { id },
        data: {
          expectedDeliveryDate: dto.expected_delivery_date
            ? new Date(dto.expected_delivery_date)
            : po.expectedDeliveryDate,
          invoiceNumber: dto.invoice_number?.trim() ?? po.invoiceNumber,
          invoiceDate: dto.invoice_date ? new Date(dto.invoice_date) : po.invoiceDate,
          dueDate: this.computeDueDate(
            dto.invoice_date ? new Date(dto.invoice_date) : po.invoiceDate,
            dto.payment_term_days ?? po.paymentTermDays,
          ),
          paymentTerms: dto.payment_terms ?? po.paymentTerms,
          paymentTermDays: dto.payment_term_days ?? po.paymentTermDays,
          subtotal,
          discountAmount,
          taxAmount,
          shippingCost,
          totalAmount,
          notes: dto.notes ?? po.notes,
          // S3: a revised (rejected) PO goes back to the approval queue.
          ...(po.status === 'rejected' ? { status: 'pending' } : {}),
          ...(itemsData && {
            items: {
              create: itemsData,
            },
          }),
        },
        include: {
          supplier: true,
          branch: true,
          items: {
            include: {
              product: {
                include: {
                  category: true,
                  brand: true,
                },
              },
            },
          },
        },
      });

      if (isPostApproval) {
        // S3: post-approval edits are audited — mandatory reason + old/new snapshot.
        await tx.purchaseOrderEditLog.create({
          data: {
            poId: id,
            actorId: userId,
            reason: dto.reason!.trim(),
            before: beforeSnapshot as any,
            after: this.buildEditSnapshot(updated) as any,
          },
        });
      }

      return {
        ...updated,
        subtotal: updated.subtotal.toNumber(),
        discountAmount: updated.discountAmount.toNumber(),
        taxAmount: updated.taxAmount.toNumber(),
        shippingCost: updated.shippingCost.toNumber(),
        totalAmount: updated.totalAmount.toNumber(),
        items: updated.items.map((item) => ({
          ...item,
          quantityOrdered: item.quantityOrdered.toNumber(),
          quantityReceived: item.quantityReceived.toNumber(),
          unitPrice: item.unitPrice.toNumber(),
          discountPercent: item.discountPercent.toNumber(),
          discountAmount: item.discountAmount.toNumber(),
          subtotal: item.subtotal.toNumber(),
        })),
      };
    });
  }

  /**
   * Approve purchase order
   */
  async approve(
    id: string,
    dto: ApprovePurchaseOrderDto,
    userId: string,
    userRoles: string[],
    user?: any,
    req?: any,
  ) {
    const po = await this.prisma.purchaseOrder.findUnique({
      where: { id },
      include: { items: true },
    });

    if (!po) {
      throw new NotFoundException('Purchase order not found');
    }

    if (req) {
      assertBranchAllowed(req, po.branchId);
    }

    if (po.status !== 'draft' && po.status !== 'pending') {
      throw new BadRequestException(`Cannot approve purchase order with status: ${po.status}`);
    }

    // 8 Sep decision (a4353fe9): the supplier invoice document is required
    // before approval. Reuses Approval Settings (category PURCHASE_INVOICE);
    // default ON — only an explicit OFF toggle disables it.
    const invoiceSetting = await this.prisma.approvalSetting.findUnique({
      where: { category: 'PURCHASE_INVOICE' },
    });
    const invoiceMandatory = invoiceSetting?.mandatoryInvoice ?? true;
    if (invoiceMandatory) {
      const invoiceCount = await this.prisma.purchaseAttachment.count({
        where: { entityType: 'PURCHASE_ORDER', entityId: id, documentType: 'INVOICE' },
      });
      if (invoiceCount === 0) {
        throw new BadRequestException(
          'Invoice wajib diunggah sebelum approve (sesuai pengaturan persetujuan)',
        );
      }
    }

    const totalAmount = po.totalAmount.toNumber();
    const requiredApprovers = this.getRequiredApprovers(totalAmount);
    const actor = user ?? { roles: userRoles };
    const actorRoles = Array.isArray(userRoles) ? userRoles : actor.roles ?? [];
    const isSuper = actorRoles.includes('SUPERADMIN') || isGlobalBranchUser(actor);
    const hasApprovePermission = hasUserPermission(actor, 'purchasing.po.approve');
    const canFullyApprove = isSuper || isGlobalBranchUser(actor) || hasApprovePermission;
    const hasAuthority =
      hasApprovePermission ||
      isGlobalBranchUser(actor) ||
      requiredApprovers.some((role) => actorRoles.includes(role)) ||
      actorRoles.includes('SUPERADMIN');

    if (!hasAuthority) {
      throw new ForbiddenException('You do not have authority to approve this purchase order');
    }

    // Check approval level
    const isCSO = actorRoles.includes('CSO');
    const isCFO = actorRoles.includes('CFO');

    // First approval (CSO) — SUPERADMIN/global/approve-permission bypasses tiers
    if (!po.approvedBy && (isCSO || canFullyApprove)) {
      if (canFullyApprove) {
        const label = isSuper ? 'Admin Approval' : 'Approval';
        const updated = await this.prisma.purchaseOrder.update({
          where: { id },
          data: {
            status: 'approved',
            approvedBy: userId,
            approvedAt: new Date(),
            notes: dto.notes ? `${po.notes || ''}\n[${label}] ${dto.notes}`.trim() : po.notes,
          },
          include: {
            supplier: true,
            branch: true,
            items: {
              include: {
                product: {
                  include: {
                    category: true,
                    brand: true,
                  },
                },
              },
            },
          },
        });
        await this.safeNotify({
          eventType: 'purchasing.po.decided',
          title: `Purchase Order ${updated.poNumber} Disetujui`,
          body: `PO ${updated.poNumber} telah disetujui.`,
          po: updated,
          actorId: userId,
          recipientUserIds: updated.createdBy ? [updated.createdBy] : [],
        });
        return updated;
      }
      if (totalAmount >= 5000000 && totalAmount <= 50000000) {
        // Needs CFO approval too
        return await this.prisma.purchaseOrder.update({
          where: { id },
          data: {
            status: 'pending', // Still pending for CFO approval
            approvedBy: userId,
            approvedAt: new Date(),
            notes: dto.notes
              ? `${po.notes || ''}\n[CSO Approval] ${dto.notes}`.trim()
              : po.notes,
          },
          include: {
            supplier: true,
            branch: true,
            items: {
              include: {
                product: {
                  include: {
                    category: true,
                    brand: true,
                  },
                },
              },
            },
          },
        });
      } else if (totalAmount > 50000000) {
        // Needs CFO and Owner notification
        const updated = await this.prisma.purchaseOrder.update({
          where: { id },
          data: {
            status: 'pending', // Still pending for CFO approval
            approvedBy: userId,
            approvedAt: new Date(),
            notes: dto.notes
              ? `${po.notes || ''}\n[CSO Approval] ${dto.notes}\n[Owner Notification Required]`.trim()
              : po.notes,
          },
          include: {
            supplier: true,
            branch: true,
            items: {
              include: {
                product: {
                  include: {
                    category: true,
                    brand: true,
                  },
                },
              },
            },
          },
        });
        await this.safeNotify(
          {
            eventType: 'purchasing.po.owner_escalated',
            title: `Purchase Order ${updated.poNumber} Perlu Persetujuan Owner`,
            body: `PO ${updated.poNumber} senilai Rp ${this.formatAmount(updated.totalAmount)} memerlukan persetujuan CFO/Owner.`,
            po: updated,
            actorId: userId,
            priority: 'high',
          },
          (resolver) => resolver.resolveUsersByRoles(['CFO', 'OWNER']),
        );
        return updated;
      } else {
        // < 5M: CSO can fully approve
        const updated = await this.prisma.purchaseOrder.update({
          where: { id },
          data: {
            status: 'approved',
            approvedBy: userId,
            approvedAt: new Date(),
            notes: dto.notes
              ? `${po.notes || ''}\n[CSO Approval] ${dto.notes}`.trim()
              : po.notes,
          },
          include: {
            supplier: true,
            branch: true,
            items: {
              include: {
                product: {
                  include: {
                    category: true,
                    brand: true,
                  },
                },
              },
            },
          },
        });
        await this.safeNotify({
          eventType: 'purchasing.po.decided',
          title: `Purchase Order ${updated.poNumber} Disetujui`,
          body: `PO ${updated.poNumber} telah disetujui.`,
          po: updated,
          actorId: userId,
          recipientUserIds: updated.createdBy ? [updated.createdBy] : [],
        });
        return updated;
      }
    }

    // Second approval (CFO / permission holder)
    if (po.approvedBy && !po.approvedBy2 && (isCFO || canFullyApprove)) {
      const updated = await this.prisma.purchaseOrder.update({
        where: { id },
        data: {
          status: 'approved',
          approvedBy2: userId,
          approvedAt: new Date(),
          notes: dto.notes
            ? `${po.notes || ''}\n[CFO Approval] ${dto.notes}`.trim()
            : po.notes,
        },
        include: {
          supplier: true,
          branch: true,
          items: {
            include: {
              product: {
                include: {
                  category: true,
                  brand: true,
                },
              },
            },
          },
        },
      });
      await this.safeNotify({
        eventType: 'purchasing.po.decided',
        title: `Purchase Order ${updated.poNumber} Disetujui`,
        body: `PO ${updated.poNumber} telah disetujui.`,
        po: updated,
        actorId: userId,
        recipientUserIds: updated.createdBy ? [updated.createdBy] : [],
      });
      return updated;
    }

    throw new BadRequestException('Purchase order is already fully approved or cannot be approved');
  }

  /**
   * Reject purchase order (approver denies a pending PO)
   */
  async reject(
    id: string,
    dto: RejectPurchaseOrderDto,
    userId: string,
    userRoles: string[],
    user?: any,
    req?: any,
  ) {
    const po = await this.prisma.purchaseOrder.findUnique({
      where: { id },
    });

    if (!po) {
      throw new NotFoundException('Purchase order not found');
    }

    if (req) {
      assertBranchAllowed(req, po.branchId);
    }

    if (po.status !== 'pending') {
      throw new BadRequestException(`Cannot reject purchase order with status: ${po.status}`);
    }

    const totalAmount = po.totalAmount.toNumber();
    const requiredApprovers = this.getRequiredApprovers(totalAmount);
    const actor = user ?? { roles: userRoles };
    const actorRoles = Array.isArray(userRoles) ? userRoles : actor.roles ?? [];
    const hasAuthority =
      hasUserPermission(actor, 'purchasing.po.approve') ||
      isGlobalBranchUser(actor) ||
      requiredApprovers.some((role) => actorRoles.includes(role)) ||
      actorRoles.includes('SUPERADMIN');

    if (!hasAuthority) {
      throw new ForbiddenException('You do not have authority to reject this purchase order');
    }

    const updated = await this.prisma.purchaseOrder.update({
      where: { id },
      data: {
        status: 'rejected',
        rejectedBy: userId,
        rejectedAt: new Date(),
        rejectionReason: dto.reason,
      },
      include: {
        supplier: true,
        branch: true,
        items: {
          include: {
            product: {
              include: {
                category: true,
                brand: true,
              },
            },
          },
        },
      },
    });

    await this.safeNotify({
      eventType: 'purchasing.po.decided',
      title: `Purchase Order ${updated.poNumber} Ditolak`,
      body: `PO ${updated.poNumber} ditolak. Alasan: ${dto.reason}`,
      po: updated,
      actorId: userId,
      recipientUserIds: updated.createdBy ? [updated.createdBy] : [],
    });

    return updated;
  }

}

