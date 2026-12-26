import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ForbiddenException,
  Optional,
} from '@nestjs/common';
import { PrismaService } from '../../../shared/services/prisma.service';
import { buildPerWordOrSearch } from '../../../shared/services/search.utils';
import { ApprovalSettingsService } from '../../approval-settings/approval-settings.service';
import { LabelPrintingService } from '../../label-printing/label-printing.service';
import { CostingService } from '../../costing/costing.service';
import { CreateGoodsReceiptDto } from '../dto/create-goods-receipt.dto';
import { ApproveGoodsReceiptDto } from '../dto/approve-goods-receipt.dto';
import { RevisitGoodsReceiptDto, UpdateReceivingDto } from '../dto/receiving.dto';
import { Decimal } from '@prisma/client/runtime/library';
import { assertNoFreezeOpname } from '../../inventory/opname-freeze.guard';
import { placeIntoRacks, rackDefaultCapacity } from '../../warehouses/rack-codegen';
import { JournalEntriesService } from '../../finance/services/journal-entries.service';
import { CoaResolverService } from '../../finance/services/coa-resolver.service';
import { NotificationsService, RecipientResolverService } from '../../notifications';
import {
  assertBranchAllowed,
  isGlobalBranchUser,
  resolveBranchFilter,
} from '../../../common/branch-access.util';
import { hasUserPermission } from '../../../shared/utils/permissions.util';

@Injectable()
export class GoodsReceiptsService {
  constructor(
    private prisma: PrismaService,
    private approval: ApprovalSettingsService,
    private labelPrinting: LabelPrintingService,
    @Optional() private costing?: CostingService,
    @Optional() private journalEntriesService?: JournalEntriesService,
    @Optional() private coaResolver?: CoaResolverService,
    @Optional() private notifications?: NotificationsService,
    @Optional() private recipientResolver?: RecipientResolverService,
  ) {}

  private async safeNotify(
    input: {
      eventType: string;
      title: string;
      body: string;
      gr: { id: string; branchId: string };
      actorId: string;
      recipientUserIds?: string[];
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
        actionUrl: `/purchasing/gr/${input.gr.id}`,
        mobileUrl: `/m/gr/${input.gr.id}`,
        entityType: 'goods_receipt',
        entityId: input.gr.id,
        branchId: input.gr.branchId,
      });
    } catch (error: any) {
      console.warn(
        `[notifications] GR ${input.eventType} skipped:`,
        error?.message ?? error,
      );
    }
  }

  /** Append-only lifecycle event row (IGDERP-80 audit trail). */
  private async grEvent(
    tx: { goodsReceiptEvent: any },
    goodsReceiptId: string,
    action: string,
    actorId: string,
    note?: string | null,
  ) {
    return tx.goodsReceiptEvent.create({
      data: { goodsReceiptId, action, actorId, note: note ?? undefined },
    });
  }

  /**
   * Generate GR number: GR-YYYYMMDD-XXXXXX
   */
  private generateGRNumber(): string {
    const date = new Date();
    const dateStr = date.toISOString().slice(0, 10).replace(/-/g, '');
    const random = Math.floor(Math.random() * 1000000)
      .toString()
      .padStart(6, '0');
    return `GR-${dateStr}-${random}`;
  }

  /**
   * Create goods receipt (draft)
   */
  async create(dto: CreateGoodsReceiptDto, userId: string, req?: any) {
    // Validate branch
    const branch = await this.prisma.branch.findUnique({
      where: { id: dto.branch_id },
    });

    if (!branch) {
      throw new BadRequestException('Cabang tidak ditemukan');
    }
    if (branch.isActive === false || branch.type === 'NON_SALES') {
      throw new BadRequestException(
        'Cabang non-sales atau tidak aktif tidak dapat digunakan untuk goods receipt',
      );
    }
    if (req) {
      assertBranchAllowed(req, branch.id);
    }

    // Validate PO if provided
    let purchaseOrder = null;
    if (dto.purchase_order_id) {
      purchaseOrder = await this.prisma.purchaseOrder.findUnique({
        where: { id: dto.purchase_order_id },
        include: { items: true },
      });

      if (!purchaseOrder) {
        throw new NotFoundException('Purchase order not found');
      }

      if (purchaseOrder.status === 'cancelled') {
        throw new BadRequestException('Cannot receive goods from cancelled purchase order');
      }
      if (req) {
        assertBranchAllowed(req, purchaseOrder.branchId);
      }
    }

    // Validate products
    for (const item of dto.items) {
      const product = await this.prisma.product.findUnique({
        where: { id: item.product_id },
      });

      if (!product) {
        throw new NotFoundException(`Product ${item.product_id} not found`);
      }

      // If linked to PO item, validate
      if (item.purchase_order_item_id && purchaseOrder) {
        const poItem = purchaseOrder.items.find(
          (i) => i.id === item.purchase_order_item_id,
        );
        if (!poItem) {
          throw new NotFoundException(
            `Purchase order item ${item.purchase_order_item_id} not found`,
          );
        }
      }
    }

    // IGDERP-80/82: cap PO-linked quantities at remaining (ordered - already received)
    if (purchaseOrder) {
      const requestedByPoItem = new Map<string, Decimal>();
      for (const item of dto.items) {
        if (!item.purchase_order_item_id) continue;
        requestedByPoItem.set(
          item.purchase_order_item_id,
          (requestedByPoItem.get(item.purchase_order_item_id) ?? new Decimal(0)).plus(
            new Decimal(item.quantity_received),
          ),
        );
      }
      for (const [poItemId, requested] of requestedByPoItem) {
        const poItem = purchaseOrder.items.find((i) => i.id === poItemId);
        if (!poItem) continue;
        const remaining = new Decimal(poItem.quantityOrdered).minus(
          poItem.quantityReceived ?? new Decimal(0),
        );
        if (requested.greaterThan(remaining)) {
          throw new BadRequestException(
            `Quantitas melebihi sisa PO (sisa ${remaining.toString()})`,
          );
        }
      }
    }

    // Create GR
    const gr = await this.prisma.goodsReceipt.create({
      data: {
        grNumber: this.generateGRNumber(),
        purchaseOrderId: dto.purchase_order_id,
        branchId: dto.branch_id,
        receiptDate: new Date(dto.receipt_date),
        status: 'draft',
        internalNotes: dto.notes,
        receivedBy: userId,
        items: {
          create: dto.items.map((item) => ({
            purchaseOrderItemId: item.purchase_order_item_id,
            productId: item.product_id,
            quantityReceived: new Decimal(item.quantity_received),
            quantityAccepted: new Decimal(item.quantity_received), // Initially all accepted
            quantityRejected: new Decimal(0),
            unitPrice: new Decimal(item.unit_price),
            batchNumber: item.batch_number,
            serialNumber: item.serial_number,
            expiryDate: item.expiry_date ? new Date(item.expiry_date) : null,
            inspectionStatus: 'pending',
            notes: item.notes,
          })),
        },
      },
      include: {
        purchaseOrder: {
          include: {
            supplier: true,
            items: true,
          },
        },
        branch: true,
        items: {
          include: {
            product: {
              include: {
                category: true,
                brand: true,
              },
            },
            purchaseOrderItem: true,
          },
        },
      },
    });

    // IGDERP-80: audit trail event
    await this.prisma.goodsReceiptEvent.create({
      data: { goodsReceiptId: gr.id, action: 'created', actorId: userId, note: 'GR dibuat' },
    });

    await this.safeNotify(
      {
        eventType: 'purchasing.gr.submitted',
        title: `Goods Receipt ${gr.grNumber} Diajukan`,
        body: `Goods Receipt ${gr.grNumber} menunggu persetujuan.`,
        gr,
        actorId: userId,
      },
      (resolver) => resolver.resolveApprovalSettingUsers('GOODS_RECEIPT', gr.branchId),
    );

    return gr;
  }

  /**
   * List goods receipts
   */
  async findAll(params: {
    page?: number;
    limit?: number;
    search?: string;
    status?: string;
    purchaseOrderId?: string;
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
      const grFilter = buildPerWordOrSearch(params.search, (word) => [
        { grNumber: { contains: word, mode: 'insensitive' } },
        {
          purchaseOrder: {
            poNumber: { contains: word, mode: 'insensitive' },
          },
        },
      ]);
      if (grFilter) where.AND = grFilter;
    }

    if (params.status && params.status !== 'all') {
      where.status = params.status;
    }

    if (params.purchaseOrderId) {
      where.purchaseOrderId = params.purchaseOrderId;
    }

    if (params.branchId) {
      where.branchId = params.branchId;
    } else if (params.branchIds?.length) {
      // "Semua Cabang" → user's accessible branches only
      where.branchId = { in: params.branchIds };
    }

    if (params.startDate || params.endDate) {
      where.receiptDate = {};
      if (params.startDate) {
        where.receiptDate.gte = new Date(params.startDate);
      }
      if (params.endDate) {
        where.receiptDate.lte = new Date(params.endDate);
      }
    }

    const [data, total] = await Promise.all([
      this.prisma.goodsReceipt.findMany({
        where,
        skip,
        take: limit,
        include: {
          purchaseOrder: {
            select: {
              id: true,
              poNumber: true,
              isTransferOutlet: true,
              sourceSalesTransactionId: true,
              supplier: {
                select: {
                  id: true,
                  name: true,
                },
              },
            },
          },
          branch: {
            select: {
              id: true,
              code: true,
              name: true,
            },
          },
          warehouse: {
            select: {
              id: true,
              code: true,
              name: true,
            },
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
      this.prisma.goodsReceipt.count({ where }),
    ]);

    return {
      data: data.map((gr) => ({
        ...gr,
        items: gr.items.map((item) => ({
          ...item,
          quantityReceived: item.quantityReceived.toNumber(),
          quantityAccepted: item.quantityAccepted.toNumber(),
          quantityRejected: item.quantityRejected.toNumber(),
          unitPrice: item.unitPrice.toNumber(),
        })),
      })),
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
    };
  }

  /**
   * Get goods receipt by ID
   */
  async findById(id: string, req?: any) {
    const gr = await this.prisma.goodsReceipt.findUnique({
      where: { id },
      include: {
        purchaseOrder: {
          include: {
            supplier: true,
            items: true,
          },
        },
        branch: true,
        warehouse: {
          select: {
            id: true,
            code: true,
            name: true,
          },
        },
        events: {
          orderBy: { createdAt: 'asc' },
          include: {
            actor: { select: { id: true, fullName: true, email: true } },
          },
        },
        items: {
          include: {
            product: {
              include: {
                category: true,
                brand: true,
              },
            },
            purchaseOrderItem: {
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

    if (!gr) {
      throw new NotFoundException('Goods receipt not found');
    }
    if (req) {
      assertBranchAllowed(req, gr.branchId);
    }

    return {
      ...gr,
      variancePercent: gr.variancePercent ? gr.variancePercent.toNumber() : null,
      items: gr.items.map((item) => ({
        ...item,
        quantityReceived: item.quantityReceived.toNumber(),
        quantityAccepted: item.quantityAccepted.toNumber(),
        quantityRejected: item.quantityRejected.toNumber(),
        unitPrice: item.unitPrice.toNumber(),
      })),
    };
  }

  /**
   * Approve goods receipt (with stock update and variance check)
   */
  async approve(
    id: string,
    dto: ApproveGoodsReceiptDto,
    userId: string,
    userRoles: string[],
    req?: any,
  ) {
    const gr = await this.prisma.goodsReceipt.findUnique({
      where: { id },
      include: {
        purchaseOrder: {
          include: { items: true },
        },
        items: {
          include: {
            product: {
              include: { tierPrices: { include: { tier: { select: { level: true, code: true } } } } },
            },
            purchaseOrderItem: true,
          },
        },
        branch: true,
      },
    });

    if (!gr) {
      throw new NotFoundException('Goods receipt not found');
    }
    if (req) {
      assertBranchAllowed(req, gr.branchId);
    }

    if (gr.status !== 'draft' && gr.status !== 'received' && gr.status !== 'inspected') {
      throw new BadRequestException(`Cannot approve goods receipt with status: ${gr.status}`);
    }

    // Check if user has approval authority (default HS/SPV/CSO/OWNER, configurable via approval-settings)
    await this.approval.assertApprover('GOODS_RECEIPT', userId, userRoles);

    // IGDERP-81: mandatory-invoice gate when enabled in approval settings
    const grSetting = await this.approval.getRow('GOODS_RECEIPT');
    if (grSetting?.mandatoryInvoice) {
      const invoiceCount = await this.prisma.purchaseAttachment.count({
        where: { entityType: 'GOODS_RECEIPT', entityId: id, documentType: 'INVOICE' },
      });
      if (invoiceCount === 0) {
        throw new BadRequestException(
          'Invoice wajib diunggah sebelum approve (sesuai pengaturan persetujuan)',
        );
      }
    }

    // Calculate variance if linked to PO
    let variancePercent: Decimal | null = null;
    if (gr.purchaseOrder) {
      const poItems = gr.purchaseOrder.items;
      let totalOrdered = new Decimal(0);
      let totalReceived = new Decimal(0);

      for (const grItem of gr.items) {
        if (grItem.purchaseOrderItemId) {
          const poItem = poItems.find((i) => i.id === grItem.purchaseOrderItemId);
          if (poItem) {
            totalOrdered = totalOrdered.plus(poItem.quantityOrdered);
            totalReceived = totalReceived.plus(grItem.quantityAccepted);
          }
        }
      }

      if (totalOrdered.greaterThan(0)) {
        const variance = totalReceived.minus(totalOrdered);
        variancePercent = variance.dividedBy(totalOrdered).times(100);
      }
    }

    // Check variance < 2% (warning if > 2%)
    if (variancePercent && Math.abs(variancePercent.toNumber()) > 2) {
      // Log warning but allow approval (business rule: variance < 2% acceptable, but can be approved with notes)
    }

    // ── Receiving lands in central-good (SYSTEM/GOOD) — 27 Aug §9 decision ──
    // All PO stock enters the system-wide central-good warehouse; distribution
    // to outlet warehouses happens via Mutasi (IGDERP-140) / Transfer (IGDERP-139).
    const warehouse = await this.prisma.warehouse.findFirst({
      where: {
        type: 'GOOD',
        scope: 'SYSTEM',
        isActive: true,
        // IGDERP-340: the flagged marketplace warehouse is not central-good.
        isMarketplace: false,
      },
      orderBy: { createdAt: 'asc' },
    });

    if (!warehouse) {
      throw new BadRequestException(
        'Central Good Stock warehouse not found — apply prisma/inventory-central-good.sql',
      );
    }

    // Rejected-at-receiving lands in central-bad (SYSTEM/BAD) — both warehouses coexist
    const badWarehouse = await this.prisma.warehouse.findFirst({
      where: { type: 'BAD', scope: 'SYSTEM', isActive: true },
      orderBy: { createdAt: 'asc' },
    });

    // Update stock and create movements
    // IGDERP-259: freeze — active SO warehouse cannot transact (PO receiving)
    await assertNoFreezeOpname(this.prisma, warehouse.id, 'receive stock');
    if (badWarehouse) {
      await assertNoFreezeOpname(this.prisma, badWarehouse.id, 'receive stock');
    }
    const result = await this.prisma.$transaction(async (tx) => {
      // Update stock for each item
      for (const item of gr.items) {
        if (item.quantityAccepted.lessThanOrEqualTo(0)) {
          continue; // Skip items with no accepted quantity
        }

        // Get or create product stock
        let stock = await tx.productStock.findUnique({
          where: {
            productId_warehouseId: {
              productId: item.productId,
              warehouseId: warehouse.id,
            },
          },
        });

        if (!stock) {
          stock = await tx.productStock.create({
            data: {
              productId: item.productId,
              warehouseId: warehouse.id,
              quantityAvailable: new Decimal(0),
              quantityReserved: new Decimal(0),
              quantityDamaged: new Decimal(0),
            },
          });
        }

        const quantityBefore = Number(stock.quantityAvailable);
        const quantityAfter = quantityBefore + item.quantityAccepted.toNumber();

        // Update stock
        await tx.productStock.update({
          where: {
            productId_warehouseId: {
              productId: item.productId,
              warehouseId: warehouse.id,
            },
          },
          data: {
            quantityAvailable: new Decimal(quantityAfter),
          },
        });

        // Create stock movement (PURCHASE, IN) at central-good
        await tx.stockMovement.create({
          data: {
            productId: item.productId,
            warehouseId: warehouse.id,
            movementType: 'IN',
            referenceType: 'PURCHASE',
            referenceId: gr.id,
            quantityChange: item.quantityAccepted,
            quantityBefore: new Decimal(quantityBefore),
            quantityAfter: new Decimal(quantityAfter),
            unitCost: item.unitPrice, // IGDERP-385: received cost on the ledger
            batchNumber: item.batchNumber,
            serialNumber: item.serialNumber,
            notes: `Goods receipt ${gr.grNumber} - ${item.product.name} (${item.quantityAccepted.toNumber()} unit)`,
            createdBy: userId,
          },
        });

        // IGDERP-385: one FIFO cost lot per received line (GR price wins over PO).
        await this.costing?.createLot(tx as any, {
          productId: item.productId,
          warehouseId: warehouse.id,
          sourceType: 'GR',
          sourceId: gr.id,
          sourceNumber: gr.grNumber,
          supplierId: gr.purchaseOrder?.supplierId ?? null,
          unitCost: item.unitPrice,
          quantity: item.quantityAccepted,
          receivedAt: gr.receiptDate,
        });

        // IGDERP-324 R1: auto-create + FIFO-fill good-stock racks for accepted qty.
        // Enhancement-only — pre-migration (missing racks table) degrades to
        // legacy stock-only behavior instead of failing the approval.
        try {
          await placeIntoRacks(tx as any, {
            warehouseId: warehouse.id,
            product: {
              productId: item.productId,
              categoryId: item.product?.categoryId ?? null,
              gradeText: item.product?.grade ?? null,
              gradeId: item.product?.gradeId ?? null,
            },
            warehouse: { type: warehouse.type ?? null, isMarketplace: (warehouse as any).isMarketplace ?? null },
            quantity: item.quantityAccepted.toNumber(),
            capacity: await rackDefaultCapacity(tx as any),
          });
        } catch (rackErr) {
          console.warn('[rack] placement skipped (GR approve continues stock-only):', (rackErr as Error)?.message);
        }

        // Update PO item quantityReceived if linked
        if (item.purchaseOrderItemId) {
          const poItem = await tx.purchaseOrderItem.findUnique({
            where: { id: item.purchaseOrderItemId },
          });

          if (poItem) {
            const newQuantityReceived = poItem.quantityReceived.plus(item.quantityAccepted);

            await tx.purchaseOrderItem.update({
              where: { id: item.purchaseOrderItemId },
              data: {
                quantityReceived: newQuantityReceived,
              },
            });

            // Update PO status based on received quantities
            const po = await tx.purchaseOrder.findUnique({
              where: { id: poItem.purchaseOrderId },
              include: { items: true },
            });

            if (po) {
              const allReceived = po.items.every(
                (i) => i.quantityReceived.greaterThanOrEqualTo(i.quantityOrdered),
              );
              const partiallyReceived = po.items.some(
                (i) => i.quantityReceived.greaterThan(0),
              );

              let newStatus = po.status;
              // 8 Sep: the manual "send order" step was dropped — receiving can
              // proceed straight from an approved PO (legacy 'ordered' rows too);
              // partially-received POs accept additional GRs until fulfilled.
              const receivingEligible =
                po.status === 'ordered' ||
                po.status === 'approved' ||
                po.status === 'partially_received';
              if (allReceived && receivingEligible) {
                newStatus = 'received';
              } else if (partiallyReceived && receivingEligible) {
                newStatus = 'partially_received';
              }

              if (newStatus !== po.status) {
                await tx.purchaseOrder.update({
                  where: { id: po.id },
                  data: { status: newStatus },
                });
              }
            }
          }
        }
        if (item.quantityRejected.greaterThan(0)) {
          if (!badWarehouse) {
            throw new BadRequestException(
              'Central Bad Stock warehouse not found — apply prisma/inventory-warehouse-stock.sql',
            );
          }
          // Rejected at receiving goes STRAIGHT to central-bad (never enters central-good)
          let badStock = await tx.productStock.findUnique({
            where: {
              productId_warehouseId: {
                productId: item.productId,
                warehouseId: badWarehouse.id,
              },
            },
          });
          if (!badStock) {
            badStock = await tx.productStock.create({
              data: {
                productId: item.productId,
                warehouseId: badWarehouse.id,
                quantityAvailable: new Decimal(0),
                quantityReserved: new Decimal(0),
                quantityDamaged: new Decimal(0),
              },
            });
          }
          const badBefore = Number(badStock.quantityAvailable);
          const badAfter = badBefore + item.quantityRejected.toNumber();
          await tx.productStock.update({
            where: {
              productId_warehouseId: {
                productId: item.productId,
                warehouseId: badWarehouse.id,
              },
            },
            data: { quantityAvailable: new Decimal(badAfter) },
          });
          await tx.stockMovement.create({
            data: {
              productId: item.productId,
              warehouseId: badWarehouse.id,
              movementType: 'IN',
              referenceType: 'PURCHASE',
              referenceId: gr.id,
              quantityChange: item.quantityRejected,
              quantityBefore: new Decimal(badBefore),
              quantityAfter: new Decimal(badAfter),
              batchNumber: item.batchNumber,
              serialNumber: item.serialNumber,
              notes: `Goods receipt ${gr.grNumber} - rejected at receiving (${item.quantityRejected.toNumber()} unit)`,
              createdBy: userId,
            },
          });

          // IGDERP-326 R2: rejected qty lands in -B bad racks (same numbering,
          // independent per-warehouse counters). Enhancement-only — pre-migration
          // degrades to stock-only.
          try {
            await placeIntoRacks(tx as any, {
              warehouseId: badWarehouse.id,
              product: {
                productId: item.productId,
                categoryId: item.product?.categoryId ?? null,
                gradeText: item.product?.grade ?? null,
                gradeId: item.product?.gradeId ?? null,
              },
              warehouse: { type: badWarehouse.type ?? null, isMarketplace: (badWarehouse as any).isMarketplace ?? null },
              quantity: item.quantityRejected.toNumber(),
              capacity: await rackDefaultCapacity(tx as any),
              isBad: true,
            });
          } catch (rackErr) {
            console.warn('[rack] bad placement skipped (GR continues stock-only):', (rackErr as Error)?.message);
          }
        }
      }

      // S5 (fc7b9d65): queue barcode labels for every accepted unit (prints on the label page).
      const labelJobs = this.labelPrinting.buildJobsForReceipt(gr, gr.items);
      if (labelJobs.length > 0) {
        await tx.labelPrintJob.createMany({ data: labelJobs });
      }

      // IGDERP-80: audit trail event
      await this.grEvent(
        tx,
        id,
        'approved',
        userId,
        dto.notes ? `Approval notes: ${dto.notes}` : dto.inspection_notes || null,
      );

      // Update GR status
      const updated = await tx.goodsReceipt.update({
        where: { id },
        data: {
          status: 'approved',
          inspectionStatus: dto.inspection_status || 'passed',
          inspectionNotes: dto.inspection_notes,
          variancePercent,
          inspectedBy: userId,
          inspectedAt: new Date(),
          approvedBy: userId,
          approvedAt: new Date(),
          internalNotes: dto.notes
            ? `${gr.internalNotes || ''}\n[Approval] ${dto.notes}`.trim()
            : gr.internalNotes,
        },
        include: {
          purchaseOrder: {
            include: {
              supplier: true,
              items: true,
            },
          },
          branch: true,
          items: {
            include: {
              product: {
                include: {
                  category: true,
                  brand: true,
                },
              },
              purchaseOrderItem: true,
            },
          },
        },
      });

      // Atomic CoA posting: DR Inventory (+ PPN Input), CR AP (+ Purchase Discount)
      if (this.journalEntriesService && this.coaResolver) {
        const inventoryValue = gr.items.reduce(
          (sum, item) =>
            sum +
            item.quantityAccepted.toNumber() * Number(item.unitPrice ?? 0),
          0,
        );
        if (inventoryValue > 0) {
          const po: any = gr.purchaseOrder;
          let discount = 0;
          let tax = 0;
          if (po) {
            const poSubtotal = Number(po.subtotal ?? 0);
            const ratio = poSubtotal > 0 ? Math.min(1, inventoryValue / poSubtotal) : 1;
            discount = Math.round(Number(po.discountAmount ?? 0) * ratio * 100) / 100;
            tax = Math.round(Number(po.taxAmount ?? 0) * ratio * 100) / 100;
          }
          const branchId = gr.branchId ?? null;
          const inventoryAccount = await this.coaResolver.resolve(tx as any, 'INVENTORY', { branchId });
          const apAccount = await this.coaResolver.resolve(tx as any, 'AP', { branchId });
          const lines: Array<{ accountId: string; debitAmount: number; creditAmount: number; lineDescription?: string; branchId?: string | null }> = [
            {
              accountId: inventoryAccount.id,
              debitAmount: inventoryValue,
              creditAmount: 0,
              lineDescription: `Persediaan ${gr.grNumber}`,
              branchId,
            },
          ];
          if (tax > 0) {
            const ppnInAccount = await this.coaResolver.resolve(tx as any, 'PPN_IN', { branchId });
            lines.push({
              accountId: ppnInAccount.id,
              debitAmount: tax,
              creditAmount: 0,
              lineDescription: `PPN Masukan ${gr.grNumber}`,
              branchId,
            });
          }
          const apAmount = Math.round((inventoryValue + tax - discount) * 100) / 100;
          lines.push({
            accountId: apAccount.id,
            debitAmount: 0,
            creditAmount: apAmount,
            lineDescription: `Hutang Pembelian ${gr.grNumber}`,
            branchId,
          });
          if (discount > 0) {
            const discountAccount = await this.coaResolver.resolve(tx as any, 'PURCHASE_DISCOUNT', { branchId });
            lines.push({
              accountId: discountAccount.id,
              debitAmount: 0,
              creditAmount: discount,
              lineDescription: `Potongan Pembelian ${gr.grNumber}`,
              branchId,
            });
          }
          const journalEntry = await this.journalEntriesService.postAutoEntry(tx as any, {
            entryDate: gr.receiptDate ?? new Date(),
            description: `Goods Receipt ${gr.grNumber}`,
            referenceType: 'goods_receipt',
            referenceId: gr.id,
            createdBy: userId,
            notes: po?.invoiceNumber ? `Invoice ${po.invoiceNumber}` : undefined,
            lines,
          });
          if (po?.id && !po.journalEntryId) {
            await tx.purchaseOrder.update({
              where: { id: po.id },
              data: { journalEntryId: journalEntry.id },
            });
          }
        }
      }

      return {
        ...updated,
        variancePercent: updated.variancePercent ? updated.variancePercent.toNumber() : null,
        items: updated.items.map((item) => ({
          ...item,
          quantityReceived: item.quantityReceived.toNumber(),
          quantityAccepted: item.quantityAccepted.toNumber(),
          quantityRejected: item.quantityRejected.toNumber(),
          unitPrice: item.unitPrice.toNumber(),
        })),
      };
    });

    await this.safeNotify({
      eventType: 'purchasing.gr.decided',
      title: `Goods Receipt ${gr.grNumber} Disetujui`,
      body: `Goods Receipt ${gr.grNumber} telah disetujui.`,
      gr,
      actorId: userId,
      recipientUserIds: gr.receivedBy ? [gr.receivedBy] : [],
    });

    return result;
  }

  /**
   * Reject goods receipt
   */
  async reject(id: string, userId: string, reason: string, userRoles: string[], req?: any) {
    const gr = await this.prisma.goodsReceipt.findUnique({
      where: { id },
    });

    if (!gr) {
      throw new NotFoundException('Goods receipt not found');
    }
    if (req) {
      assertBranchAllowed(req, gr.branchId);
    }

    if (gr.status === 'approved' || gr.status === 'rejected' || gr.status === 'cancelled') {
      throw new BadRequestException(`Cannot reject goods receipt with status: ${gr.status}`);
    }

    // Check authority (default HS/SPV/CSO/OWNER, configurable via approval-settings)
    await this.approval.assertApprover('GOODS_RECEIPT', userId, userRoles);

    const result = await this.prisma.$transaction(async (tx) => {
      const updated = await tx.goodsReceipt.update({
        where: { id },
        data: {
          status: 'rejected',
          rejectedBy: userId,
          rejectedAt: new Date(),
          rejectionReason: reason,
        },
        include: {
          purchaseOrder: {
            include: {
              supplier: true,
              items: true,
            },
          },
          branch: true,
          items: {
            include: {
              product: {
                include: {
                  category: true,
                  brand: true,
                },
              },
              purchaseOrderItem: true,
            },
          },
        },
      });
      await this.grEvent(tx, id, 'rejected', userId, reason);
      return updated;
    });

    await this.safeNotify({
      eventType: 'purchasing.gr.decided',
      title: `Goods Receipt ${gr.grNumber} Ditolak`,
      body: `Goods Receipt ${gr.grNumber} ditolak. Alasan: ${reason}`,
      gr,
      actorId: userId,
      recipientUserIds: gr.receivedBy ? [gr.receivedBy] : [],
    });

    return result;
  }

  /**
   * Cancel goods receipt
   */
  async cancel(id: string, userId: string, reason?: string, req?: any) {
    const gr = await this.prisma.goodsReceipt.findUnique({
      where: { id },
    });

    if (!gr) {
      throw new NotFoundException('Goods receipt not found');
    }
    if (req) {
      assertBranchAllowed(req, gr.branchId);
    }

    if (gr.status === 'approved' || gr.status === 'cancelled') {
      throw new BadRequestException(`Cannot cancel goods receipt with status: ${gr.status}`);
    }

    return await this.prisma.$transaction(async (tx) => {
      const updated = await tx.goodsReceipt.update({
        where: { id },
        data: {
          status: 'cancelled',
          cancelledBy: userId,
          cancelledAt: new Date(),
          cancellationReason: reason,
        },
        include: {
          purchaseOrder: {
            include: {
              supplier: true,
              items: true,
            },
          },
          branch: true,
          items: {
            include: {
              product: {
                include: {
                  category: true,
                  brand: true,
                },
              },
              purchaseOrderItem: true,
            },
          },
        },
      });
      await this.grEvent(tx, id, 'cancelled', userId, reason);
      return updated;
    });
  }

  /**
   * IGDERP-80: approver returns the GR to the processor (SODO) for edits.
   * Audit-trailed, append-only; inspection records are preserved.
   */
  async revisit(id: string, dto: RevisitGoodsReceiptDto, userId: string, userRoles: string[], req?: any) {
    const gr = await this.prisma.goodsReceipt.findUnique({ where: { id } });
    if (!gr) throw new NotFoundException('Goods receipt not found');
    if (req) {
      assertBranchAllowed(req, gr.branchId);
    }
    // Matches approve()'s allowed statuses — a draft can be returned to the processor too
    if (gr.status !== 'draft' && gr.status !== 'received' && gr.status !== 'inspected') {
      throw new BadRequestException(`Cannot revisit goods receipt with status: ${gr.status}`);
    }
    await this.approval.assertApprover('GOODS_RECEIPT', userId, userRoles);

    return await this.prisma.$transaction(async (tx) => {
      const updated = await tx.goodsReceipt.update({
        where: { id },
        data: {
          status: 'revisit',
          revisitBy: userId,
          revisitAt: new Date(),
          revisitReason: dto.reason,
        },
        include: {
          purchaseOrder: { include: { supplier: true, items: true } },
          branch: true,
          items: { include: { product: true, purchaseOrderItem: true } },
        },
      });
      await this.grEvent(tx, id, 'revisit', userId, dto.reason);
      return updated;
    });
  }

  /**
   * IGDERP-80: processor (SODO) edits per-item receiving quantities while the GR is
   * draft/received/revisit. Accepted = received - rejected, variance recomputed.
   * Re-submission from 'revisit' flips status back to 'received' (admission to approval).
   */
  async updateReceiving(id: string, dto: UpdateReceivingDto, userId: string, userRoles: string[], req?: any) {
    const gr = await this.prisma.goodsReceipt.findUnique({
      where: { id },
      include: { items: true, purchaseOrder: { include: { items: true } } },
    });
    if (!gr) throw new NotFoundException('Goods receipt not found');
    if (req) {
      assertBranchAllowed(req, gr.branchId);
    }
    if (!['draft', 'received', 'revisit'].includes(gr.status)) {
      throw new BadRequestException(`Cannot update receiving with status: ${gr.status}`);
    }

    // Processor: the receiver/creator, a receive-permission holder, or a global user.
    const actor = req?.user;
    const isProcessor =
      gr.receivedBy === userId ||
      (actor
        ? hasUserPermission(actor, 'purchasing.po.receive') ||
          isGlobalBranchUser(actor)
        : ['SODO', 'HS', 'SPV', 'SUPERADMIN', 'OWNER', 'CFO', 'MGR'].some((r) =>
            userRoles.includes(r),
          ));
    if (!isProcessor) {
      throw new ForbiddenException('Only the receiving team (SODO) can update receiving quantities');
    }

    for (const item of dto.items) {
      const grItem = gr.items.find((i) => i.id === item.id);
      if (!grItem) {
        throw new BadRequestException(`Goods receipt item ${item.id} not found`);
      }
      if (item.quantity_received < 0) {
        throw new BadRequestException('quantity_received must be >= 0');
      }
      const rejected = item.quantity_rejected ?? grItem.quantityRejected.toNumber();
      if (rejected > item.quantity_received) {
        throw new BadRequestException(`Rejected quantity cannot exceed received quantity: ${item.id}`);
      }
      // IGDERP-80/82: cap at PO remaining (ordered - already approved-received)
      if (grItem.purchaseOrderItemId && gr.purchaseOrder) {
        const poItem = gr.purchaseOrder.items.find(
          (i) => i.id === grItem.purchaseOrderItemId,
        );
        if (poItem) {
          const remaining = new Decimal(poItem.quantityOrdered).minus(
            poItem.quantityReceived ?? new Decimal(0),
          );
          if (new Decimal(item.quantity_received).greaterThan(remaining)) {
            throw new BadRequestException(
              `Quantitas melebihi sisa PO (sisa ${remaining.toString()})`,
            );
          }
        }
      }
    }

    // Recompute variance vs PO (same contract as approve)
    let variancePercent: Decimal | null = null;
    if (gr.purchaseOrder) {
      let totalOrdered = new Decimal(0);
      let totalAccepted = new Decimal(0);
      for (const it of dto.items) {
        const grItem = gr.items.find((i) => i.id === it.id);
        if (grItem?.purchaseOrderItemId) {
          const poItem = gr.purchaseOrder.items.find((i) => i.id === grItem.purchaseOrderItemId);
          if (poItem) {
            totalOrdered = totalOrdered.plus(poItem.quantityOrdered);
            totalAccepted = totalAccepted.plus(new Decimal(it.quantity_received - (it.quantity_rejected ?? 0)));
          }
        }
      }
      if (totalOrdered.greaterThan(0)) {
        variancePercent = totalAccepted.minus(totalOrdered).dividedBy(totalOrdered).times(100);
      }
    }

    const wasRevisit = gr.status === 'revisit';
    return await this.prisma.$transaction(async (tx) => {
      for (const item of dto.items) {
        const grItem = gr.items.find((i) => i.id === item.id)!;
        const rejected = item.quantity_rejected ?? grItem.quantityRejected.toNumber();
        const accepted = item.quantity_received - rejected;
        await tx.goodsReceiptItem.update({
          where: { id: item.id },
          data: {
            quantityReceived: new Decimal(item.quantity_received),
            quantityAccepted: new Decimal(accepted),
            quantityRejected: new Decimal(rejected),
            batchNumber: item.batch_number ?? grItem.batchNumber,
            serialNumber: item.serial_number ?? grItem.serialNumber,
            expiryDate: item.expiry_date ? new Date(item.expiry_date) : grItem.expiryDate,
            notes: item.notes ?? grItem.notes,
          },
        });
      }
      const updated = await tx.goodsReceipt.update({
        where: { id },
        data: {
          variancePercent,
          status: wasRevisit ? 'received' : gr.status,
        },
        include: {
          purchaseOrder: { include: { supplier: true, items: true } },
          branch: true,
          items: { include: { product: true, purchaseOrderItem: true } },
        },
      });
      await this.grEvent(
        tx,
        id,
        wasRevisit ? 'received' : 'received',
        userId,
        wasRevisit ? 'Re-submitted after revisit — receiving quantities confirmed' : 'Receiving quantities updated',
      );
      return updated;
    });
  }
}

