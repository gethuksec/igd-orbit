import {
  Injectable,
  NotFoundException,
  BadRequestException,
  Optional,
} from '@nestjs/common';
import { PrismaService } from '../../shared/services/prisma.service';
import { CreateServiceReturnDto } from './dto/create-service-return.dto';
import { UpdateServiceReturnDto } from './dto/update-service-return.dto';
import { ApproveServiceReturnDto } from './dto/approve-service-return.dto';
import { RejectServiceReturnDto } from './dto/reject-service-return.dto';
import { CreateReServiceDto } from './dto/create-re-service.dto';
import { ResolveServiceReturnDto } from './dto/resolve-service-return.dto';
import { Decimal } from '@prisma/client/runtime/library';
import { ServiceOrdersService } from './service-orders.service';
import { JournalEntriesService } from '../finance/services/journal-entries.service';
import { CoaResolverService } from '../finance/services/coa-resolver.service';
import { CostingService } from '../costing/costing.service';
import { resolvePaymentMethodOrThrow } from '../payment-methods/payment-methods.service';
import { assertNoFreezeOpname } from '../inventory/opname-freeze.guard';
import { recordOpenOpnameMovements } from '../inventory/opname-movement.recorder';
import type { OpenMovementEntry } from '../inventory/opname-movement.recorder';
import { placeIntoRacks, rackDefaultCapacity } from '../warehouses/rack-codegen';
import { buildPerWordOrSearch } from '../../shared/services/search.utils';

@Injectable()
export class ServiceReturnsService {
  constructor(
    private prisma: PrismaService,
    private serviceOrdersService: ServiceOrdersService,
    @Optional()
    private readonly coaResolverService?: CoaResolverService,
    @Optional()
    private readonly journalEntriesService?: JournalEntriesService,
    @Optional()
    private readonly costingService?: CostingService,
  ) {}

  /**
   * Generate return number
   * Format: RET-SRV-YYYYMMDD-XXXXXX
   */
  private generateReturnNumber(): string {
    const date = new Date();
    const dateStr = date.toISOString().slice(0, 10).replace(/-/g, '');
    const random = Math.floor(Math.random() * 1000000)
      .toString()
      .padStart(6, '0');
    return `RET-SRV-${dateStr}-${random}`;
  }

  private toAmount(value: any): number {
    if (value === null || value === undefined) return 0;
    const n = typeof value === 'number' ? value : Number(value);
    return Number.isFinite(n) ? n : 0;
  }

  private roundAmount(value: number): number {
    return Math.round((value + Number.EPSILON) * 100) / 100;
  }

  private normalizeRefundAmount(value: any): number | null {
    if (value === null || value === undefined) return null;
    const n = typeof value === 'number' ? value : Number(value);
    return Number.isFinite(n) ? n : null;
  }

  private sanitizeReturn<T>(record: T): T {
    if (!record || typeof record !== 'object') return record;
    const clone: any = { ...(record as any) };

    const sanitizeOrder = (order: any) => {
      if (!order || typeof order !== 'object') return order;
      const orderClone = { ...order };
      if ('devicePassword' in orderClone) {
        orderClone.devicePassword = null;
      }
      return orderClone;
    };

    if (clone.serviceOrder) clone.serviceOrder = sanitizeOrder(clone.serviceOrder);
    if (clone.newServiceOrder) {
      clone.newServiceOrder = sanitizeOrder(clone.newServiceOrder);
    }
    clone.refundAmount = this.normalizeRefundAmount(clone.refundAmount);
    return clone as T;
  }

  private resolveWarrantyExpiry(serviceOrder: any): Date | null {
    if (serviceOrder?.warrantyExpiryDate) {
      const expiry = new Date(serviceOrder.warrantyExpiryDate);
      if (!Number.isNaN(expiry.getTime())) return expiry;
    }
    const completedAt = serviceOrder?.completedAt
      ? new Date(serviceOrder.completedAt)
      : null;
    const warrantyDays = Number(serviceOrder?.warrantyDays ?? 0);
    if (
      completedAt &&
      !Number.isNaN(completedAt.getTime()) &&
      warrantyDays > 0
    ) {
      return new Date(completedAt.getTime() + warrantyDays * 86400000);
    }
    return null;
  }

  /**
   * Dynamic warranty: use persisted warrantyExpiryDate, otherwise derive it
   * from completedAt + warrantyDays. Never assumes a 30-day window.
   */
  private isWithinWarranty(serviceOrder: any, now = new Date()): boolean {
    const expiry = this.resolveWarrantyExpiry(serviceOrder);
    if (!expiry) return false;
    return now.getTime() <= expiry.getTime();
  }

  private getOrderTotal(order: any): number {
    if (order?.finalPrice !== null && order?.finalPrice !== undefined) {
      return this.toAmount(order.finalPrice);
    }
    if (order?.totalPrice !== null && order?.totalPrice !== undefined) {
      return this.toAmount(order.totalPrice);
    }
    return 0;
  }

  private getPaidAmount(order: any): number {
    if (order?.paymentStatus === 'paid') {
      const total = this.getOrderTotal(order);
      if (total > 0) return total;
    }
    return this.toAmount(order?.downPayment);
  }

  private async getResolvedRefundTotal(
    db: any,
    serviceOrderId: string,
    fallbackAmount = 0,
  ): Promise<number> {
    const where = { serviceOrderId, status: 'resolved' };
    if (typeof db?.serviceReturn?.findMany === 'function') {
      const rows = await db.serviceReturn.findMany({
        where,
        select: { refundAmount: true },
      });
      if (Array.isArray(rows)) {
        if (rows.length === 0) return fallbackAmount;
        return rows.reduce(
          (sum: number, row: any) => sum + this.toAmount(row?.refundAmount),
          0,
        );
      }
    }
    if (typeof db?.serviceReturn?.aggregate === 'function') {
      const aggregate = await db.serviceReturn.aggregate({
        where,
        _sum: { refundAmount: true },
      });
      if (aggregate) {
        return this.toAmount(aggregate._sum?.refundAmount);
      }
    }
    return fallbackAmount;
  }

  private cloneJsonValue(value: any): any {
    if (value === null || value === undefined) return null;
    return JSON.parse(JSON.stringify(value));
  }

  private stripFollowUpSuffix(value?: string | null): string | null {
    const raw = String(value ?? '').trim();
    if (!raw) return null;
    const stripped = raw.replace(/-C\d+$/i, '');
    return stripped || null;
  }

  private async generateFollowUpNumber(
    tx: any,
    originalOrder: any,
  ): Promise<string> {
    const root =
      this.stripFollowUpSuffix(originalOrder?.serviceNumber) ||
      this.stripFollowUpSuffix(originalOrder?.invoiceNumber);
    if (!root) {
      throw new BadRequestException(
        'Nomor service asal tidak tersedia untuk membuat SR lanjutan',
      );
    }

    let maxSequence = 0;
    if (typeof tx?.serviceOrder?.findMany === 'function') {
      const rows = await tx.serviceOrder.findMany({
        where: {
          OR: [
            { serviceNumber: { startsWith: `${root}-C` } },
            { invoiceNumber: { startsWith: `${root}-C` } },
          ],
        },
        select: { serviceNumber: true, invoiceNumber: true },
      });
      const escapedRoot = root.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const pattern = new RegExp(`^${escapedRoot}-C(\\d+)$`, 'i');
      for (const row of rows ?? []) {
        for (const value of [row?.serviceNumber, row?.invoiceNumber]) {
          if (typeof value !== 'string') continue;
          const match = value.match(pattern);
          if (!match) continue;
          const seq = parseInt(match[1], 10);
          if (Number.isFinite(seq)) {
            maxSequence = Math.max(maxSequence, seq);
          }
        }
      }
    }

    return `${root}-C${maxSequence + 1}`;
  }

  private async resolveActiveFollowUpStaff(
    tx: any,
    originalOrder: any,
  ): Promise<{
    assignedTechnicianId: string | null;
    recipientStaffId: string | null;
  }> {
    let assignedTechnicianId = originalOrder?.assignedTechnicianId ?? null;
    let recipientStaffId = originalOrder?.recipientStaffId ?? null;
    const ids = [assignedTechnicianId, recipientStaffId].filter(
      (id): id is string => Boolean(id),
    );
    if (ids.length > 0 && typeof tx?.user?.findMany === 'function') {
      const users = await tx.user.findMany({
        where: { id: { in: ids }, isActive: true, deletedAt: null },
        select: { id: true },
      });
      const activeIds = new Set((users ?? []).map((u: any) => u?.id));
      if (assignedTechnicianId && !activeIds.has(assignedTechnicianId)) {
        assignedTechnicianId = null;
      }
      if (recipientStaffId && !activeIds.has(recipientStaffId)) {
        recipientStaffId = null;
      }
    }
    return { assignedTechnicianId, recipientStaffId };
  }

  private async createFollowUpOrderInTx(
    tx: any,
    serviceReturn: any,
    originalOrder: any,
    options: {
      userId: string;
      serviceTypeId?: string | null;
      priority?: 'normal' | 'urgent';
      notes?: string | null;
    },
  ): Promise<any> {
    if (!originalOrder) {
      throw new NotFoundException('Service order tidak ditemukan');
    }
    const followUpNumber = await this.generateFollowUpNumber(
      tx,
      originalOrder,
    );
    const previousReference = [
      `SR ${originalOrder.serviceNumber || '—'}`,
      originalOrder.invoiceNumber
        ? `Faktur ${originalOrder.invoiceNumber}`
        : null,
    ]
      .filter(Boolean)
      .join(' / ');
    const complaintDetail =
      String(
        serviceReturn?.customerComplaint || serviceReturn?.returnReason || '',
      ).trim() || 'Komplain lanjutan';
    const complaint = [
      `Lanjutan komplain dari retur ${serviceReturn?.returnNumber || serviceReturn?.id || '—'} — ${previousReference}.`,
      complaintDetail,
      options.notes?.trim() ? `Catatan: ${options.notes.trim()}` : null,
    ]
      .filter(Boolean)
      .join(' ');
    const staff = await this.resolveActiveFollowUpStaff(tx, originalOrder);
    const priority = options.priority ?? 'urgent';

    if (typeof tx?.serviceOrder?.create === 'function') {
      const created = await tx.serviceOrder.create({
        data: {
          serviceNumber: followUpNumber,
          invoiceNumber: followUpNumber,
          branchId: originalOrder.branchId,
          warehouseId: originalOrder.warehouseId ?? null,
          customerId: originalOrder.customerId ?? null,
          serviceTypeId: options.serviceTypeId || originalOrder.serviceTypeId || null,
          serviceSubType: originalOrder.serviceSubType ?? null,
          customerName: originalOrder.customerName,
          customerPhone: originalOrder.customerPhone,
          customerEmail: originalOrder.customerEmail ?? null,
          customerSubdistrict: originalOrder.customerSubdistrict ?? null,
          deviceType: originalOrder.deviceType,
          deviceUnit: originalOrder.deviceUnit ?? null,
          deviceColor: originalOrder.deviceColor ?? null,
          deviceSerial: originalOrder.deviceSerial ?? null,
          deviceImei: originalOrder.deviceImei ?? null,
          deviceLockType: originalOrder.deviceLockType ?? 'none',
          deviceCondition: originalOrder.deviceCondition ?? null,
          accessoriesIncluded: this.cloneJsonValue(
            originalOrder.accessoriesIncluded,
          ),
          completenessItems: this.cloneJsonValue(
            originalOrder.completenessItems,
          ),
          complaint,
          status: 'pending',
          priority,
          receivedDate: new Date(),
          estimatedCost: new Decimal(0),
          totalPrice: new Decimal(0),
          warrantyDays: originalOrder.warrantyDays ?? 30,
          parentServiceOrderId: originalOrder.id,
          assignedTechnicianId: staff.assignedTechnicianId,
          recipientStaffId: staff.recipientStaffId,
          createdBy: options.userId,
        },
      });

      if (typeof tx?.serviceStatusHistory?.create === 'function') {
        await tx.serviceStatusHistory.create({
          data: {
            serviceOrderId: created.id,
            status: 'pending',
            previousStatus: null,
            notes: `Service order lanjutan dari retur ${serviceReturn?.returnNumber || serviceReturn?.id || '—'}`,
            changedBy: options.userId,
          },
        });
      }
      return created;
    }

    // Fallback for lightweight clients/test doubles without tx.serviceOrder.
    return this.serviceOrdersService.create(
      {
        customerId: originalOrder.customerId || undefined,
        serviceTypeId:
          options.serviceTypeId || originalOrder.serviceTypeId || undefined,
        customerName: originalOrder.customerName,
        customerPhone: originalOrder.customerPhone,
        customerEmail: originalOrder.customerEmail || undefined,
        customerSubdistrict: originalOrder.customerSubdistrict || undefined,
        deviceType: originalOrder.deviceType as
          | 'handphone'
          | 'laptop'
          | 'tablet'
          | 'other',
        deviceUnit: originalOrder.deviceUnit || undefined,
        deviceColor: originalOrder.deviceColor || undefined,
        deviceSerial: originalOrder.deviceSerial || undefined,
        deviceImei: originalOrder.deviceImei || undefined,
        deviceCondition: originalOrder.deviceCondition || undefined,
        accessoriesIncluded: Array.isArray(originalOrder.accessoriesIncluded)
          ? originalOrder.accessoriesIncluded
          : undefined,
        completenessItems: Array.isArray(originalOrder.completenessItems)
          ? originalOrder.completenessItems
          : undefined,
        warehouseId: originalOrder.warehouseId || undefined,
        complaint,
        priority,
        estimatedCost: 0,
        finalPrice: 0,
        warrantyDays: originalOrder.warrantyDays ?? undefined,
        assignedTechnicianId: staff.assignedTechnicianId || undefined,
        recipientStaffId: staff.recipientStaffId || undefined,
      },
      options.userId,
      originalOrder.branchId,
    );
  }

  /**
   * Create new service return
   */
  async create(dto: CreateServiceReturnDto, userId: string) {
    const returnReason = String(dto.returnReason ?? '').trim();
    if (!returnReason) {
      throw new BadRequestException('Alasan retur wajib diisi');
    }
    const customerComplaint =
      dto.customerComplaint !== undefined && dto.customerComplaint !== null
        ? String(dto.customerComplaint).trim()
        : undefined;
    if (
      dto.customerComplaint !== undefined &&
      dto.customerComplaint !== null &&
      !customerComplaint
    ) {
      throw new BadRequestException('Komplain pelanggan tidak boleh kosong');
    }

    // Validate service order exists and is completed
    const serviceOrder = await this.prisma.serviceOrder.findUnique({
      where: { id: dto.serviceOrderId },
      include: {
        customer: true,
      },
    });

    if (!serviceOrder) {
      throw new NotFoundException('Service order tidak ditemukan');
    }

    if (serviceOrder.status !== 'done') {
      throw new BadRequestException(
        'Service order harus berstatus selesai (done) sebelum membuat retur',
      );
    }

    // Policy B1: one non-rejected return/complaint per SR invoice. Only a
    // rejected return frees the order for another submission.
    const existingReturn = await this.prisma.serviceReturn.findFirst({
      where: {
        serviceOrderId: dto.serviceOrderId,
        status: { not: 'rejected' },
      },
    });

    if (existingReturn) {
      throw new BadRequestException(
        `Service order sudah memiliki retur/komplain (${existingReturn.returnNumber}, status ${existingReturn.status}). Satu service order hanya dapat memiliki satu retur/komplain.`,
      );
    }

    const isWithinWarranty = this.isWithinWarranty(serviceOrder);
    if (!isWithinWarranty) {
      throw new BadRequestException(
        'Retur tidak dapat dibuat karena service order berada di luar masa garansi',
      );
    }

    if (
      (dto.returnType === 'complaint' || dto.returnType === 'combination') &&
      !customerComplaint
    ) {
      throw new BadRequestException(
        'Keluhan pelanggan wajib diisi untuk tipe retur complaint/combination',
      );
    }

    // Generate return number
    let returnNumber = this.generateReturnNumber();
    let isUnique = false;
    let attempts = 0;
    while (!isUnique && attempts < 10) {
      const existing = await this.prisma.serviceReturn.findUnique({
        where: { returnNumber },
      });
      if (!existing) {
        isUnique = true;
      } else {
        returnNumber = this.generateReturnNumber();
        attempts++;
      }
    }

    if (!isUnique) {
      throw new BadRequestException('Gagal membuat nomor retur yang unik');
    }

    let serviceReturn;
    try {
      serviceReturn = await this.prisma.serviceReturn.create({
        data: {
          returnNumber,
          serviceOrderId: dto.serviceOrderId,
          returnType: dto.returnType,
          returnReason,
          customerComplaint: customerComplaint || null,
          isWithinWarranty,
          isWithinReturnPeriod: isWithinWarranty,
          status: 'pending',
          returnedAt: new Date(),
          createdBy: userId,
        },
        include: {
          serviceOrder: {
            include: {
              customer: true,
              branch: true,
            },
          },
        },
      });
    } catch (error: any) {
      if (error?.code === 'P2002') {
        throw new BadRequestException(
          'Service order ini sudah memiliki retur/komplain. Satu service order hanya dapat memiliki satu retur/komplain.',
        );
      }
      throw error;
    }

    return this.sanitizeReturn(serviceReturn);
  }

  /**
   * Find all service returns with filters
   */
  async findAll(query?: {
    page?: number | string;
    limit?: number | string;
    search?: string;
    status?: string;
    returnType?: string;
    serviceOrderId?: string;
    branchId?: string;
    branchIds?: string[];
    startDate?: string;
    endDate?: string;
  }) {
    try {
      const {
        page: pageParam = 1,
        limit: limitParam = 20,
        search,
        status,
        returnType,
        serviceOrderId,
        branchId,
        branchIds,
        startDate,
        endDate,
      } = query || {};

      const rawPage =
        typeof pageParam === 'string' ? parseInt(pageParam, 10) : Number(pageParam);
      const page =
        Number.isFinite(rawPage) && rawPage > 0 ? Math.floor(rawPage) : 1;
      const rawLimit =
        typeof limitParam === 'string'
          ? parseInt(limitParam, 10)
          : Number(limitParam);
      const limit = Number.isFinite(rawLimit)
        ? Math.min(100, Math.max(1, Math.floor(rawLimit)))
        : 20;

      const skip = (page - 1) * limit;
      const where: any = {};

      // Branch constraint is always top-level so search conditions (including
      // returnNumber) cannot leak rows from other branches.
      if (branchId) {
        where.serviceOrder = { branchId };
      } else if (branchIds?.length) {
        where.serviceOrder = { branchId: { in: branchIds } };
      }

      if (serviceOrderId) {
        where.serviceOrderId = serviceOrderId;
      }

      if (search) {
        const returnFilter = buildPerWordOrSearch(search, (word) => [
          { returnNumber: { contains: word, mode: 'insensitive' } },
          {
            serviceOrder: {
              serviceNumber: { contains: word, mode: 'insensitive' },
            },
          },
          {
            serviceOrder: {
              customerName: { contains: word, mode: 'insensitive' },
            },
          },
        ]);
        if (returnFilter) where.AND = returnFilter;
      }

      if (status) {
        where.status = status;
      }

      if (returnType) {
        where.returnType = returnType;
      }

      if (startDate || endDate) {
        where.returnedAt = {};
        if (startDate) {
          where.returnedAt.gte = new Date(startDate);
        }
        if (endDate) {
          where.returnedAt.lte = new Date(endDate);
        }
      }

      const [data, total] = await Promise.all([
        this.prisma.serviceReturn.findMany({
          where,
          skip,
          take: limit,
          orderBy: { createdAt: 'desc' },
          include: {
            serviceOrder: {
              include: {
                customer: true,
                branch: true,
              },
            },
            newServiceOrder: {
              include: {
                customer: true,
              },
            },
          },
        }),
        this.prisma.serviceReturn.count({ where }),
      ]);

      return {
        data: (data ?? []).map((item) => this.sanitizeReturn(item)),
        meta: {
          total,
          page,
          limit,
          totalPages: Math.ceil(total / limit),
        },
      };
    } catch (error) {
      console.error('Error in findAll service returns:', error);
      throw error;
    }
  }

  /**
   * Find service return by ID
   */
  async findById(id: string) {
    const serviceReturn = await this.prisma.serviceReturn.findUnique({
      where: { id },
      include: {
        serviceOrder: {
          include: {
            customer: true,
            branch: true,
            serviceType: true,
            assignedTechnician: {
              select: {
                id: true,
                fullName: true,
                email: true,
              },
            },
            partsUsed: {
              include: {
                product: {
                  select: { id: true, name: true, sku: true },
                },
              },
            },
          },
        },
        newServiceOrder: {
          include: {
            customer: true,
            branch: true,
            serviceType: true,
          },
        },
        coa: { select: { id: true, code: true, name: true } },
      },
    });

    if (!serviceReturn) {
      throw new NotFoundException('Retur service tidak ditemukan');
    }

    return this.sanitizeReturn(serviceReturn);
  }

  async getReturnAccessScope(
    id: string,
  ): Promise<{ id: string; branchId: string | null }> {
    const serviceReturn = await this.prisma.serviceReturn.findUnique({
      where: { id },
      select: {
        id: true,
        serviceOrder: { select: { branchId: true } },
      },
    });
    if (!serviceReturn) {
      throw new NotFoundException('Retur service tidak ditemukan');
    }
    return {
      id: serviceReturn.id,
      branchId: serviceReturn.serviceOrder?.branchId ?? null,
    };
  }

  async getOrderAccessScope(
    serviceOrderId: string,
  ): Promise<{ id: string; branchId: string | null }> {
    const order = await this.prisma.serviceOrder.findUnique({
      where: { id: serviceOrderId },
      select: { id: true, branchId: true },
    });
    if (!order) {
      throw new NotFoundException('Service order tidak ditemukan');
    }
    return {
      id: order.id,
      branchId: order.branchId ?? null,
    };
  }

  /**
   * Update service return
   */
  async update(id: string, dto: UpdateServiceReturnDto, _userId: string) {
    const serviceReturn = await this.prisma.serviceReturn.findUnique({
      where: { id },
    });

    if (!serviceReturn) {
      throw new NotFoundException('Retur service tidak ditemukan');
    }

    if (serviceReturn.status !== 'pending') {
      throw new BadRequestException(
        'Hanya retur berstatus pending yang dapat diubah',
      );
    }

    const updateData: any = { updatedAt: new Date() };

    if (dto.returnType !== undefined) {
      updateData.returnType = dto.returnType;
    }

    if (dto.returnReason !== undefined) {
      const reason = String(dto.returnReason ?? '').trim();
      if (!reason) {
        throw new BadRequestException('Alasan retur wajib diisi');
      }
      updateData.returnReason = reason;
    }

    let mergedComplaint: string | null = serviceReturn.customerComplaint ?? null;
    if (dto.customerComplaint !== undefined) {
      const complaint = String(dto.customerComplaint ?? '').trim();
      if (!complaint) {
        throw new BadRequestException('Komplain pelanggan tidak boleh kosong');
      }
      mergedComplaint = complaint;
      updateData.customerComplaint = complaint;
    }

    const mergedType = dto.returnType ?? serviceReturn.returnType;
    if (
      (mergedType === 'complaint' || mergedType === 'combination') &&
      !(mergedComplaint && mergedComplaint.trim())
    ) {
      throw new BadRequestException(
        'Keluhan pelanggan wajib diisi untuk tipe retur complaint/combination',
      );
    }

    const updated = await this.prisma.serviceReturn.update({
      where: { id },
      data: updateData,
      include: {
        serviceOrder: {
          include: {
            customer: true,
            branch: true,
          },
        },
      },
    });

    return this.sanitizeReturn(updated);
  }

  /**
   * Approve service return
   */
  async approve(id: string, dto: ApproveServiceReturnDto, userId: string) {
    const serviceReturn = await this.prisma.serviceReturn.findUnique({
      where: { id },
      include: {
        serviceOrder: true,
      },
    });

    if (!serviceReturn) {
      throw new NotFoundException('Retur service tidak ditemukan');
    }

    if (serviceReturn.status !== 'pending') {
      throw new BadRequestException(
        'Hanya retur berstatus pending yang dapat disetujui',
      );
    }

    const resolution = String(dto.resolution ?? '').trim();
    if (!resolution) {
      throw new BadRequestException('Resolusi wajib diisi');
    }

    const order = serviceReturn.serviceOrder;
    if (!order) {
      throw new NotFoundException('Service order tidak ditemukan');
    }

    const priorResolvedRefund = await this.getResolvedRefundTotal(
      this.prisma,
      order.id,
    );
    const paidAmount = this.getPaidAmount(order);
    const remainingRefundable = this.roundAmount(
      Math.max(0, paidAmount - priorResolvedRefund),
    );
    const orderTotal = this.getOrderTotal(order);
    const remainingOrderTotal = this.roundAmount(
      Math.max(0, orderTotal - priorResolvedRefund),
    );

    const hasRefund = dto.refundAmount !== undefined && dto.refundAmount !== null;
    const refundValue = hasRefund ? Number(dto.refundAmount) : 0;
    let normalizedRefund: number | null = null;

    if (dto.resolutionType === 'refund') {
      if (!hasRefund || !Number.isFinite(refundValue) || refundValue <= 0) {
        throw new BadRequestException(
          'Jumlah refund wajib diisi dan harus lebih dari 0',
        );
      }
      if (refundValue > remainingRefundable) {
        throw new BadRequestException(
          'Jumlah refund melebihi sisa dana yang dapat dikembalikan',
        );
      }
      normalizedRefund = this.roundAmount(refundValue);
    } else if (dto.resolutionType === 'discount') {
      if (!hasRefund || !Number.isFinite(refundValue) || refundValue <= 0) {
        throw new BadRequestException(
          'Jumlah refund diskon wajib diisi dan harus lebih dari 0',
        );
      }
      if (refundValue > remainingOrderTotal) {
        throw new BadRequestException(
          'Jumlah refund diskon melebihi sisa total order',
        );
      }
      normalizedRefund = this.roundAmount(refundValue);
    } else if (
      dto.resolutionType === 're-service' ||
      dto.resolutionType === 'replacement'
    ) {
      if (hasRefund && Number.isFinite(refundValue) && refundValue > 0) {
        throw new BadRequestException(
          'Refund tidak diperbolehkan untuk resolusi re-service atau replacement',
        );
      }
      normalizedRefund = null;
    } else {
      throw new BadRequestException('Tipe resolusi tidak valid');
    }

    let refundMethod: string | null = serviceReturn.refundMethod ?? null;
    if (dto.refundMethod !== undefined) {
      const method = await resolvePaymentMethodOrThrow(
        this.prisma,
        dto.refundMethod,
        'sr',
      );
      refundMethod = method.code;
    }

    let coaId: string | null = serviceReturn.coaId ?? null;
    if (dto.coaId !== undefined && dto.coaId !== null && dto.coaId !== '') {
      const account = await this.prisma.chartOfAccount?.findFirst?.({
        where: { id: dto.coaId, isActive: true, isHeader: false },
        select: { id: true },
      });
      if (!account) {
        throw new BadRequestException(
          'Akun CoA yang dipilih tidak ditemukan, tidak aktif, atau merupakan akun header',
        );
      }
      coaId = dto.coaId;
    }

    const effectiveRestockParts =
      dto.restockParts !== undefined
        ? dto.restockParts
        : Boolean(serviceReturn.restockParts);
    const restockedPartIds =
      dto.restockedPartIds !== undefined
        ? dto.restockedPartIds
        : (serviceReturn.restockedPartIds as any) ?? null;

    const approvedAt = new Date();
    const updated = await this.prisma.serviceReturn.update({
      where: { id },
      data: {
        status: 'approved',
        resolution,
        resolutionType: dto.resolutionType,
        refundAmount: normalizedRefund !== null ? new Decimal(normalizedRefund) : null,
        refundMethod,
        coaId,
        restockParts: effectiveRestockParts,
        restockedPartIds: restockedPartIds as any,
        approvedBy: userId,
        approvedAt,
        updatedAt: approvedAt,
      },
      include: {
        serviceOrder: {
          include: {
            customer: true,
            branch: true,
          },
        },
        coa: { select: { id: true, code: true, name: true } },
      },
    });

    return this.sanitizeReturn(updated);
  }

  /**
   * Reject service return
   */
  async reject(id: string, dto: RejectServiceReturnDto, userId: string) {
    const serviceReturn = await this.prisma.serviceReturn.findUnique({
      where: { id },
    });

    if (!serviceReturn) {
      throw new NotFoundException('Retur service tidak ditemukan');
    }

    if (serviceReturn.status !== 'pending') {
      throw new BadRequestException(
        'Hanya retur berstatus pending yang dapat ditolak',
      );
    }

    const rejectionReason = String(dto.rejectionReason ?? '').trim();
    if (!rejectionReason) {
      throw new BadRequestException('Alasan penolakan wajib diisi');
    }

    const rejectedAt = new Date();
    const updated = await this.prisma.serviceReturn.update({
      where: { id },
      data: {
        status: 'rejected',
        rejectionReason,
        rejectedBy: userId,
        rejectedAt,
        updatedAt: rejectedAt,
      },
      include: {
        serviceOrder: {
          include: {
            customer: true,
            branch: true,
          },
        },
      },
    });

    return this.sanitizeReturn(updated);
  }

  /**
   * Create re-service order from approved return
   */
  async createReService(id: string, dto: CreateReServiceDto, userId: string) {
    const serviceReturn = await this.prisma.serviceReturn.findUnique({
      where: { id },
      include: {
        serviceOrder: {
          include: {
            customer: true,
            branch: true,
          },
        },
      },
    });

    if (!serviceReturn) {
      throw new NotFoundException('Retur service tidak ditemukan');
    }

    if (serviceReturn.status !== 'approved') {
      throw new BadRequestException(
        'Re-service hanya dapat dibuat dari retur berstatus approved',
      );
    }

    if (serviceReturn.resolutionType !== 're-service') {
      throw new BadRequestException(
        'Re-service hanya dapat dibuat untuk retur dengan resolusi re-service',
      );
    }

    if (serviceReturn.newServiceOrderId) {
      throw new BadRequestException('Re-service order sudah dibuat untuk retur ini');
    }

    const originalOrder = serviceReturn.serviceOrder;

    return this.prisma.$transaction(async (tx) => {
      const claim = await tx.serviceReturn.updateMany({
        where: {
          id,
          status: 'approved',
          resolutionType: 're-service',
          newServiceOrderId: null,
        },
        data: { updatedAt: new Date() },
      });
      if (!claim || claim.count === 0) {
        throw new BadRequestException(
          'Re-service order sudah dibuat untuk retur ini',
        );
      }

      const newServiceOrder = await this.createFollowUpOrderInTx(
        tx,
        serviceReturn,
        originalOrder,
        {
          userId,
          serviceTypeId: dto.serviceTypeId,
          priority: (dto.priority ?? 'urgent') as 'normal' | 'urgent',
          notes: dto.notes,
        },
      );

      const updated = await tx.serviceReturn.update({
        where: { id },
        data: {
          newServiceOrderId: newServiceOrder.id,
          updatedAt: new Date(),
        },
        include: {
          serviceOrder: {
            include: {
              customer: true,
              branch: true,
            },
          },
          newServiceOrder: {
            include: {
              customer: true,
              branch: true,
              serviceType: true,
            },
          },
        },
      });

      return this.sanitizeReturn(updated);
    });
  }

  private selectRestockParts(partsUsed: any[], requestedIds?: string[]) {
    const internalParts = (partsUsed || []).filter(
      (part) =>
        String(part.purchaseType || 'internal').toLowerCase() !== 'external' &&
        this.toAmount(part.quantity) > 0,
    );
    if (requestedIds !== undefined) {
      const allowed = new Set(requestedIds.map((id) => String(id)));
      return internalParts.filter((part) => allowed.has(String(part.id)));
    }
    return internalParts;
  }

  private async restockPartsToCentralBad(
    tx: any,
    serviceReturn: any,
    parts: any[],
    userId: string,
    entryDate: Date,
  ): Promise<number> {
    if (!tx?.warehouse?.findFirst) {
      throw new BadRequestException('Gudang BAD pusat belum dikonfigurasi');
    }
    const badWarehouse = await tx.warehouse.findFirst({
      where: {
        type: 'BAD',
        scope: 'SYSTEM',
        isActive: true,
        deletedAt: null,
      },
    });
    if (!badWarehouse) {
      throw new BadRequestException('Gudang BAD pusat belum dikonfigurasi');
    }

    await assertNoFreezeOpname(tx, badWarehouse.id, 'process a service return');

    let totalCost = 0;
    const openMovements: OpenMovementEntry[] = [];
    const rackProductCache = new Map<
      string,
      { categoryId: string | null; gradeText: string | null; gradeId: string | null }
    >();

    for (const part of parts) {
      const quantity = this.toAmount(part.quantity);
      if (quantity <= 0) continue;
      const unitCost = this.toAmount(part.unitCost);
      const recordedTotal = this.toAmount(part.totalCost);
      const cost =
        unitCost > 0
          ? this.roundAmount(unitCost * quantity)
          : this.roundAmount(recordedTotal);
      totalCost += cost;

      const existing =
        typeof tx.productStock?.findUnique === 'function'
          ? await tx.productStock.findUnique({
              where: {
                productId_warehouseId: {
                  productId: part.productId,
                  warehouseId: badWarehouse.id,
                },
              },
            })
          : null;
      const before = this.toAmount(existing?.quantityAvailable);
      const after = before + quantity;

      await tx.productStock.upsert({
        where: {
          productId_warehouseId: {
            productId: part.productId,
            warehouseId: badWarehouse.id,
          },
        },
        create: {
          productId: part.productId,
          warehouseId: badWarehouse.id,
          quantityAvailable: new Decimal(after),
        },
        update: { quantityAvailable: new Decimal(after) },
      });

      await tx.stockMovement.create({
        data: {
          productId: part.productId,
          warehouseId: badWarehouse.id,
          movementType: 'IN',
          referenceType: 'SERVICE_RETURN',
          referenceId: serviceReturn.id,
          quantityChange: new Decimal(quantity),
          quantityBefore: new Decimal(before),
          quantityAfter: new Decimal(after),
          unitCost: new Decimal(unitCost),
          batchNumber: part.batchNumber ?? null,
          serialNumber: part.serialNumber ?? null,
          notes: `Restock retur service ${serviceReturn.returnNumber || serviceReturn.id}`,
          createdBy: userId,
        },
      });

      openMovements.push({
        warehouseId: badWarehouse.id,
        productId: part.productId,
        quantityChange: quantity,
        movementType: 'INBOUND',
        referenceType: 'SERVICE_RETURN',
        referenceId: serviceReturn.id,
        createdBy: userId,
      });

      if (this.costingService?.createLot) {
        await this.costingService.createLot(tx, {
          productId: part.productId,
          warehouseId: badWarehouse.id,
          sourceType: 'SERVICE_RETURN',
          sourceId: serviceReturn.id,
          sourceNumber: serviceReturn.returnNumber ?? null,
          unitCost: new Decimal(unitCost),
          quantity: new Decimal(quantity),
          receivedAt: entryDate,
        });
      }

      try {
        let product = part.product;
        if (!product && typeof tx.product?.findUnique === 'function') {
          product = await tx.product.findUnique({
            where: { id: part.productId },
            select: { categoryId: true, grade: true, gradeId: true },
          });
        }
        let rackRef = rackProductCache.get(part.productId);
        if (!rackRef) {
          rackRef = {
            categoryId: product?.categoryId ?? null,
            gradeText: product?.grade ?? null,
            gradeId: product?.gradeId ?? null,
          };
          rackProductCache.set(part.productId, rackRef);
        }
        await placeIntoRacks(tx as any, {
          warehouseId: badWarehouse.id,
          product: { productId: part.productId, ...rackRef },
          warehouse: {
            type: badWarehouse.type ?? 'BAD',
            isMarketplace: (badWarehouse as any).isMarketplace ?? null,
          },
          quantity,
          capacity: await rackDefaultCapacity(tx as any),
          isBad: true,
        });
      } catch (rackErr: any) {
        console.warn(
          '[rack] bad placement skipped (service return continues stock-only):',
          rackErr?.message,
        );
      }
    }

    await recordOpenOpnameMovements(tx, openMovements);
    return this.roundAmount(totalCost);
  }

  private async postServiceReturnJournal(
    tx: any,
    serviceReturn: any,
    userId: string,
    entryDate: Date,
    restockCost = 0,
  ) {
    if (!this.journalEntriesService?.postAutoEntry || !this.coaResolverService) {
      return null;
    }
    const order = serviceReturn.serviceOrder;
    if (!order) return null;
    const branchId = order.branchId;
    const lines: Array<{
      accountId: string;
      debitAmount: number;
      creditAmount: number;
      lineDescription: string;
      branchId: string;
    }> = [];

    const refundAmount = this.roundAmount(
      this.toAmount(serviceReturn.refundAmount),
    );
    if (refundAmount > 0) {
      const refundAccount = await this.resolveServiceReturnRefundAccount(
        tx,
        serviceReturn,
        order,
      );
      const serviceReturnAccount = await this.coaResolverService.resolve(
        tx,
        'SERVICE_RETURN',
        { branchId },
      );

      const orderTaxAmount = this.toAmount(order.taxAmount);
      let taxPortion = 0;
      if (order.taxPpn === true && orderTaxAmount > 0) {
        const orderGross =
          this.toAmount(order.totalPrice) ||
          this.toAmount(order.finalPrice) + orderTaxAmount ||
          orderTaxAmount;
        if (orderGross > 0) {
          taxPortion = this.roundAmount(
            Math.min(
              orderTaxAmount,
              refundAmount,
              (refundAmount * orderTaxAmount) / orderGross,
            ),
          );
        }
      }
      const netRefund = this.roundAmount(refundAmount - taxPortion);

      if (netRefund > 0) {
        lines.push({
          accountId: serviceReturnAccount.id,
          debitAmount: netRefund,
          creditAmount: 0,
          lineDescription: `Service return ${serviceReturn.returnNumber || serviceReturn.id}`,
          branchId,
        });
      }
      if (taxPortion > 0) {
        const ppnAccount = await this.coaResolverService.resolve(
          tx,
          'PPN_OUT',
          { branchId },
        );
        lines.push({
          accountId: ppnAccount.id,
          debitAmount: taxPortion,
          creditAmount: 0,
          lineDescription: `Pengembalian PPN keluaran retur service ${serviceReturn.returnNumber || serviceReturn.id}`,
          branchId,
        });
      }
      lines.push({
        accountId: refundAccount.id,
        debitAmount: 0,
        creditAmount: refundAmount,
        lineDescription: `Service return refund ${serviceReturn.returnNumber || serviceReturn.id}`,
        branchId,
      });
    }

    const roundedRestockCost = this.roundAmount(restockCost);
    if (roundedRestockCost > 0) {
      const inventoryAccount = await this.coaResolverService.resolve(
        tx,
        'INVENTORY',
        { branchId },
      );
      const cogsAccount = await this.coaResolverService.resolve(tx, 'COGS', {
        branchId,
      });
      lines.push(
        {
          accountId: inventoryAccount.id,
          debitAmount: roundedRestockCost,
          creditAmount: 0,
          lineDescription: `Service return inventory restock ${serviceReturn.id}`,
          branchId,
        },
        {
          accountId: cogsAccount.id,
          debitAmount: 0,
          creditAmount: roundedRestockCost,
          lineDescription: `Service return COGS reversal ${serviceReturn.id}`,
          branchId,
        },
      );
    }

    if (lines.length < 2) return null;
    return this.journalEntriesService.postAutoEntry(tx, {
      entryDate,
      description: `Service return ${serviceReturn.returnNumber || serviceReturn.id}`,
      referenceType: 'service_return',
      referenceId: serviceReturn.id,
      createdBy: userId,
      lines,
    });
  }

  private async resolveServiceReturnRefundAccount(
    tx: any,
    serviceReturn: any,
    order: any,
  ) {
    const branchId = order.branchId;

    if (serviceReturn.coaId) {
      return this.coaResolverService!.resolve(tx, 'SERVICE_RETURN', {
        branchId,
        explicitCoaId: serviceReturn.coaId,
      });
    }

    const rawRefundMethod = String(serviceReturn.refundMethod || '')
      .trim()
      .toLowerCase();
    const resolveMethodAccount = (rawMethod: string) => {
      if (rawMethod === 'deposit' || rawMethod === 'deposit_srv') {
        return this.coaResolverService!.resolve(tx, 'DEPOSIT_SRV', { branchId });
      }
      if (
        rawMethod === 'ar' ||
        rawMethod === 'credit' ||
        rawMethod === 'piutang'
      ) {
        return this.coaResolverService!.resolve(tx, 'AR', { branchId });
      }
      return this.coaResolverService!.resolveSettlementAccount(tx, {
        branchId,
        line: 'SRV',
        paymentMethod: rawMethod || 'cash',
      });
    };

    if (rawRefundMethod) {
      return resolveMethodAccount(rawRefundMethod);
    }

    if (serviceReturn.resolutionType === 'discount') {
      return this.coaResolverService!.resolve(tx, 'AR', { branchId });
    }

    const fallbackMethod = String(order.paymentMethod || '')
      .trim()
      .toLowerCase();
    return resolveMethodAccount(fallbackMethod || 'cash');
  }

  /**
   * Resolve service return
   */
  async resolve(
    id: string,
    userIdOrDto: string | ResolveServiceReturnDto,
    dtoOrUserId?: ResolveServiceReturnDto | string,
  ) {
    const userId =
      typeof userIdOrDto === 'string'
        ? userIdOrDto
        : typeof dtoOrUserId === 'string'
          ? dtoOrUserId
          : '';
    const dto: ResolveServiceReturnDto =
      typeof userIdOrDto === 'string'
        ? dtoOrUserId && typeof dtoOrUserId === 'object'
          ? dtoOrUserId
          : {}
        : userIdOrDto ?? {};

    const serviceReturn = await this.prisma.serviceReturn.findUnique({
      where: { id },
      include: {
        serviceOrder: {
          include: {
            partsUsed: {
              include: {
                product: true,
              },
            },
          },
        },
      },
    });

    if (!serviceReturn) {
      throw new NotFoundException('Retur service tidak ditemukan');
    }

    if (serviceReturn.status !== 'approved') {
      throw new BadRequestException(
        'Hanya retur berstatus approved yang dapat diselesaikan',
      );
    }

    const effectiveRestockParts =
      dto?.restockParts !== undefined
        ? Boolean(dto.restockParts)
        : Boolean(serviceReturn.restockParts);
    const requestedPartIds =
      dto?.restockedPartIds !== undefined
        ? dto.restockedPartIds
        : Array.isArray(serviceReturn.restockedPartIds)
          ? (serviceReturn.restockedPartIds as string[])
          : undefined;

    const resolvedAt = new Date();
    return this.prisma.$transaction(async (tx) => {
      const claim = await tx.serviceReturn.updateMany({
        where: { id, status: 'approved' },
        data: {
          status: 'resolved',
          resolvedAt,
          updatedAt: resolvedAt,
          ...(dto?.restockParts !== undefined
            ? { restockParts: effectiveRestockParts }
            : {}),
          ...(dto?.restockedPartIds !== undefined
            ? { restockedPartIds: dto.restockedPartIds as any }
            : {}),
        },
      });
      if (!claim || claim.count === 0) {
        throw new BadRequestException(
          'Retur sudah diproses atau tidak berstatus approved',
        );
      }

      let createdFollowUpOrder: any = null;
      if (
        serviceReturn.resolutionType === 're-service' &&
        !serviceReturn.newServiceOrderId
      ) {
        createdFollowUpOrder = await this.createFollowUpOrderInTx(
          tx,
          serviceReturn,
          serviceReturn.serviceOrder,
          { userId, priority: 'urgent' },
        );
        if (typeof tx.serviceReturn.update === 'function') {
          await tx.serviceReturn.update({
            where: { id },
            data: {
              newServiceOrderId: createdFollowUpOrder.id,
              updatedAt: new Date(),
            },
          });
        }
      }

      const effectiveReturn = {
        ...serviceReturn,
        newServiceOrderId:
          createdFollowUpOrder?.id ?? serviceReturn.newServiceOrderId,
        restockParts: effectiveRestockParts,
        restockedPartIds: requestedPartIds ?? serviceReturn.restockedPartIds,
      };

      let restockCost = 0;
      if (
        effectiveRestockParts &&
        Array.isArray(serviceReturn.serviceOrder?.partsUsed)
      ) {
        const partsToRestock = this.selectRestockParts(
          serviceReturn.serviceOrder.partsUsed,
          requestedPartIds,
        );
        if (partsToRestock.length > 0) {
          restockCost = await this.restockPartsToCentralBad(
            tx,
            effectiveReturn,
            partsToRestock,
            userId,
            resolvedAt,
          );
        }
      }

      await this.postServiceReturnJournal(
        tx,
        effectiveReturn,
        userId,
        resolvedAt,
        restockCost,
      );

      const order = serviceReturn.serviceOrder;
      if (order?.id) {
        const cumulativeResolvedRefund = await this.getResolvedRefundTotal(
          tx,
          order.id,
          this.toAmount(serviceReturn.refundAmount),
        );
        const paidAmount = this.getPaidAmount(order);
        const orderTotal = this.getOrderTotal(order);
        const positiveBases = [paidAmount, orderTotal].filter(
          (value) => value > 0,
        );
        const threshold = positiveBases.length
          ? Math.min(...positiveBases)
          : 0;
        if (
          cumulativeResolvedRefund > 0 &&
          threshold > 0 &&
          cumulativeResolvedRefund >= threshold &&
          order.paymentStatus !== 'refunded'
        ) {
          if (tx.serviceOrder?.update) {
            await tx.serviceOrder.update({
              where: { id: order.id },
              data: { paymentStatus: 'refunded' },
            });
          }
        }
      }

      let updated: any = null;
      if (typeof tx.serviceReturn.findUnique === 'function') {
        updated = await tx.serviceReturn.findUnique({
          where: { id },
          include: {
            serviceOrder: {
              include: {
                customer: true,
                branch: true,
              },
            },
            newServiceOrder: {
              include: {
                customer: true,
                branch: true,
              },
            },
            coa: { select: { id: true, code: true, name: true } },
          },
        });
      }
      if (!updated) {
        updated = {
          ...serviceReturn,
          status: 'resolved',
          resolvedAt,
          updatedAt: resolvedAt,
          newServiceOrderId:
            createdFollowUpOrder?.id ?? serviceReturn.newServiceOrderId,
          restockParts: effectiveRestockParts,
          restockedPartIds: requestedPartIds ?? serviceReturn.restockedPartIds,
        };
      }

      return this.sanitizeReturn(updated);
    });
  }
}
