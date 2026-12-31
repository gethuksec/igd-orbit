import {
  Injectable,
  Optional,
  NotFoundException,
  BadRequestException,
  Inject,
  forwardRef,
} from '@nestjs/common';
import { PrismaService } from '../../shared/services/prisma.service';
import { assertNoFreezeOpname } from '../inventory/opname-freeze.guard';
import { StorageService } from '../../shared/services/storage.service';
import { FileTokenService } from '../../shared/services/file-token.service';
import { assertFileMagic } from '../../shared/utils/file-magic';
import { recordOpenOpnameMovements } from '../inventory/opname-movement.recorder';
import type { OpenMovementEntry } from '../inventory/opname-movement.recorder';
import { BranchFilter } from '../../common/branch-access.util';
import { CreateServiceOrderDto } from './dto/create-service-order.dto';
import { UpdateStatusDto } from './dto/update-status.dto';
import { AddServiceTimeDto } from './dto/add-service-time.dto';
import { AddLayananDto } from './dto/add-layanan.dto';
import { AddPartsDto } from './dto/add-parts.dto';
import { SalesTransactionsService } from '../sales/sales-transactions.service';
import { CustomerFeedbackDto } from './dto/customer-feedback.dto';
import { AssignTechnicianDto } from './dto/assign-technician.dto';
import { UploadPhotosDto } from './dto/upload-photos.dto';
import { encryptPassword, decryptPassword } from './utils/password-encryption.util';
import { validateDeviceLock } from './utils/device-lock.util';
import { ApprovalSettingsService } from '../approval-settings/approval-settings.service';
import { extname } from 'path';
import { Decimal } from '@prisma/client/runtime/library';
import { ProcessPaymentDto } from './dto/payment.dto';
import { VoidPaymentDto } from './dto/void-payment.dto';
import {
  UpdateOrderWarrantyDto,
  UpdatePartWarrantyDto,
} from './dto/update-warranty.dto';
import { JournalEntriesService } from '../finance/services/journal-entries.service';
import { CoaResolverService } from '../finance/services/coa-resolver.service';
import { buildPerWordSearch, buildPerWordOrSearch } from '../../shared/services/search.utils';
import { MandatoryRulesService } from '../mandatory-rules/mandatory-rules.service';
import { resolvePaymentMethodOrThrow } from '../payment-methods/payment-methods.service';
import { NotificationsService, RecipientResolverService } from '../notifications';

// IGDERP-136 fix round: DD MMM YYYY HH:mm WIB (server UTC → +7 eksplisit)
const ID_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
const SERVICE_STATUS_LABELS: Record<string, string> = {
  pending: 'Menunggu',
  diagnosed: 'Diagnosa',
  'in-progress': 'Sedang Dikerjakan',
  qc: 'Quality Control',
  ready: 'Siap Diambil',
  'ready-cancel': 'Batal Siap Diambil',
  done: 'Selesai',
  cancelled: 'Dibatalkan',
};
const SERVICE_STATUS_SEARCH_ALIASES: Record<string, string[]> = {
  pending: ['menunggu', 'receive'],
  diagnosed: ['diagnosa', 'diagnose'],
  'in-progress': ['in progress', 'dikerjakan', 'sedang dikerjakan'],
  qc: ['quality control'],
  ready: ['siap diambil'],
  'ready-cancel': ['batal siap diambil', 'batal'],
  done: ['selesai', 'completed', 'delivered'],
  cancelled: ['dibatalkan', 'cancel', 'canceled'],
};
function statusCodesMatchingWord(word: string): string[] {
  const w = word.toLowerCase();
  return Object.keys(SERVICE_STATUS_LABELS).filter((code) => {
    const label = (SERVICE_STATUS_LABELS[code] || '').toLowerCase();
    const aliases = SERVICE_STATUS_SEARCH_ALIASES[code] || [];
    return (
      code.toLowerCase().includes(w) ||
      label.includes(w) ||
      aliases.some((alias) => alias.toLowerCase().includes(w))
    );
  });
}
const NOTIFY_STATUS_TRANSITIONS = new Set([
  'diagnosed',
  'in-progress',
  'qc',
  'ready',
  'ready-cancel',
  'done',
  'cancelled',
]);
function formatIdDateTime(d: Date): string {
  const wib = new Date(d.getTime() + 7 * 3600 * 1000);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${p(wib.getUTCDate())} ${ID_MONTHS[wib.getUTCMonth()]} ${wib.getUTCFullYear()} ${p(wib.getUTCHours())}:${p(wib.getUTCMinutes())}`;
}

const WIB_OFFSET_MS = 7 * 3600 * 1000;
function wibDateKey(d: Date): string {
  return new Date(d.getTime() + WIB_OFFSET_MS).toISOString().slice(0, 10);
}

export interface ServiceOrderListFilters {
  code?: string;
  customerId?: string;
  penerima?: string;
  createdBy?: string;
  deviceUnit?: string;
  partSearch?: string;
  serial?: string;
  receivedFrom?: string;
  receivedTo?: string;
}

@Injectable()
export class ServiceOrdersService {
  constructor(
    private prisma: PrismaService,
    @Inject(forwardRef(() => JournalEntriesService))
    private journalEntriesService?: JournalEntriesService,
    @Optional()
    private salesTransactionsService?: SalesTransactionsService,
    @Optional()
    private approvalSettingsService?: ApprovalSettingsService,
    @Optional()
    private readonly mandatoryRules?: MandatoryRulesService,
    @Optional()
    private readonly coaResolverService?: CoaResolverService,
    @Optional()
    private readonly notificationsService?: NotificationsService,
    @Optional()
    private readonly recipientResolver?: RecipientResolverService,
  ) {}
  // IGDERP-254: direct instances (not DI) so existing `new Service(...)`
  // specs keep working; stateless, reads env per call.
  private readonly storage = new StorageService();
  private readonly fileTokens = new FileTokenService();

  private async dispatchServiceNotification(
    input: Parameters<NotificationsService['dispatch']>[0],
  ): Promise<void> {
    if (!this.notificationsService) return;
    try {
      await this.notificationsService.dispatch(input);
    } catch (e: any) {
      console.error(
        '[notifications] dispatch failed:',
        input?.eventType,
        e?.message ?? e,
      );
    }
  }

  private async resolveBranchRoleUsers(
    roles: string[],
    branchId?: string | null,
  ): Promise<string[]> {
    if (!this.recipientResolver || !branchId) return [];
    try {
      return await this.recipientResolver.resolveUsersByRoles(roles, branchId);
    } catch (e: any) {
      console.error('[notifications] recipient resolve failed:', e?.message ?? e);
      return [];
    }
  }

  /**
   * Calculate tax amount based on tax flags (E-BE2)
   * PPN 11%, PPH22 2%, PPH23 2%
   */
  private calculateTaxAmount(
    subtotal: Decimal,
    taxPpn: boolean,
    taxPph22: boolean,
    taxPph23: boolean,
  ): Decimal {
    let tax = new Decimal(0);
    if (taxPpn) tax = tax.plus(subtotal.mul(0.11));
    if (taxPph22) tax = tax.plus(subtotal.mul(0.02));
    if (taxPph23) tax = tax.plus(subtotal.mul(0.02));
    return tax;
  }

  /**
   * Compute taxAmount + totalPrice from subtotal + tax flags (E-BE2)
   * If taxIncPpn: price already includes PPN → total = subtotal
   * Otherwise: total = subtotal + tax
   */
  private computeTaxTotals(
    subtotal: Decimal,
    taxPpn: boolean,
    taxIncPpn: boolean,
    taxPph22: boolean,
    taxPph23: boolean,
  ): { taxAmount: Decimal; totalPrice: Decimal } {
    const taxAmount = this.calculateTaxAmount(subtotal, taxPpn, taxPph22, taxPph23);
    const totalPrice = taxIncPpn ? subtotal : subtotal.plus(taxAmount);
    return { taxAmount, totalPrice };
  }

  private getWibDateCode(date = new Date()): string {
    const wib = new Date(date.getTime() + 7 * 60 * 60 * 1000);
    const year = String(wib.getUTCFullYear()).slice(-2);
    const month = String(wib.getUTCMonth() + 1).padStart(2, '0');
    const day = String(wib.getUTCDate()).padStart(2, '0');
    return `${year}${month}${day}`;
  }

  /**
   * Global WIB daily SR/Komplain sequence: SR{YY}{MM}{DD}-{NNN}.
   * Scans both serviceNumber and invoiceNumber so the day's sequence stays
   * unique across regular SR numbers and follow-up invoice numbers.
   */
  private async nextDailySrNumber(): Promise<string> {
    const dateCode = this.getWibDateCode();
    const prefix = `SR${dateCode}-`;
    let maxSequence = 0;

    if (typeof this.prisma.serviceOrder?.findMany === 'function') {
      const rows = await this.prisma.serviceOrder.findMany({
        where: {
          OR: [
            { serviceNumber: { startsWith: prefix } },
            { invoiceNumber: { startsWith: prefix } },
          ],
        },
        select: { serviceNumber: true, invoiceNumber: true },
      });
      const pattern = new RegExp(`^SR${dateCode}-(\\d{3,})$`);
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

    return `${prefix}${String(maxSequence + 1).padStart(3, '0')}`;
  }

  private async generateServiceNumber(): Promise<string> {
    return this.nextDailySrNumber();
  }

  private generateInternalNumber(): string {
    const random = Math.floor(Math.random() * 1000000)
      .toString()
      .padStart(6, '0');
    return `INT-${random}`;
  }

  private async generateInvoiceNumber(_branchId?: string): Promise<string> {
    return this.nextDailySrNumber();
  }

  /**
   * IGDERP-136 round 2: resolve a part's source gudang (cross-gudang cross-selling).
   * Omitted warehouseId falls back to the order/service warehouse; any explicit
   * warehouse must be an active GOOD OUTLET warehouse of the same branch.
   */
  private async resolvePartWarehouse(
    client: any,
    warehouseId: string | undefined,
    fallbackId: string,
    branchId: string,
  ): Promise<string> {
    if (!warehouseId) return fallbackId;
    if (warehouseId === fallbackId) return fallbackId;
    const warehouse = await client.warehouse.findUnique({ where: { id: warehouseId } });
    if (
      !warehouse ||
      !warehouse.isActive ||
      warehouse.type !== 'GOOD' ||
      warehouse.scope !== 'OUTLET' ||
      warehouse.outletId !== branchId
    ) {
      throw new BadRequestException('Part warehouse must be an active GOOD warehouse of the same outlet');
    }
    return warehouse.id;
  }

  /**
   * 05 Dec S13 (fixed warehouse seeder): service orders default to the
   * `-SPR` sparepart warehouse, fall back to the legacy `-GOOD` warehouse
   * so DBs seeded before the split keep working.
   */
  private async resolveServiceWarehouse(branchId: string) {
    const preferred = await this.prisma.warehouse.findFirst({
      where: {
        outletId: branchId,
        type: 'GOOD',
        scope: 'OUTLET',
        isActive: true,
        code: { endsWith: '-SPR' },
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

  // IGDERP-136 round 5: tag dictionary helpers. Tags stored UpperFirst
  // ("Lcd", "Layar retak") so "lcd"/"LCD"/"Lcd" collapse to one suggestion.
  static normalizeTag(raw: string): string {
    const t = raw.trim().replace(/\s+/g, ' ');
    if (!t) return '';
    return t.charAt(0).toUpperCase() + t.slice(1).toLowerCase();
  }

  static splitTags(notes?: string | null): string[] {
    if (!notes) return [];
    const out: string[] = [];
    for (const part of notes.split(',')) {
      const n = ServiceOrdersService.normalizeTag(part);
      if (n && !out.includes(n)) out.push(n);
    }
    return out;
  }

  private async recordTagUsage(names: string[], db: any = this.prisma) {
    const unique = [...new Set(names.map((n) => ServiceOrdersService.normalizeTag(n)).filter(Boolean))];
    for (const name of unique) {
      if (name.length > 60) throw new BadRequestException('Tag terlalu panjang (maks 60 karakter): ' + name);
      await db.serviceTag.upsert({
        where: { name },
        create: { name, usageCount: 1 },
        update: { usageCount: { increment: 1 } },
      });
    }
  }

  async suggestTags(q?: string, take = 5) {
    const clean = (q || '').trim();
    return this.prisma.serviceTag.findMany({
      where: clean ? { name: { contains: clean, mode: 'insensitive' } } : undefined,
      orderBy: [{ usageCount: 'desc' }, { name: 'asc' }],
      take: Math.min(Math.max(take || 5, 1), 20),
      select: { name: true, usageCount: true },
    });
  }

  async suggestDeviceUnits(q?: string, take = 20): Promise<string[]> {
    const clean = (q || '').trim();
    const parsedTake = Number(take);
    const limit = Math.min(
      Math.max(Number.isFinite(parsedTake) ? Math.trunc(parsedTake) : 20, 1),
      50,
    );
    const where: any = {
      AND: [
        { deviceUnit: { not: null } },
        { deviceUnit: { not: '' } },
        ...(clean
          ? [{ deviceUnit: { contains: clean, mode: 'insensitive' } }]
          : []),
      ],
    };
    const rows = await this.prisma.serviceOrder.groupBy({
      by: ['deviceUnit'],
      where,
      _count: { deviceUnit: true },
      orderBy: { _count: { deviceUnit: 'desc' } },
      take: limit,
    });
    const out: string[] = [];
    for (const row of rows) {
      const value =
        typeof (row as any).deviceUnit === 'string'
          ? (row as any).deviceUnit.trim()
          : '';
      if (value && !out.includes(value)) out.push(value);
    }
    return out;
  }

  async create(
    dto: CreateServiceOrderDto,
    userId: string,
    branchId: string,
    opts?: { receivedDateLocked?: boolean },
  ) {
    // IGDERP-240: idempotent replay — offline intake retries with the same
    // clientMutationId return the original order instead of double-creating.
    if (dto.clientMutationId) {
      const existing = await this.prisma.serviceOrder.findUnique({
        where: { clientMutationId: dto.clientMutationId },
      });
      if (existing) {
        return this.findById(existing.id);
      }
    }

    // Branch must be an active sales outlet.
    if (this.prisma.branch?.findUnique) {
      const branch = await this.prisma.branch.findUnique({
        where: { id: branchId },
      });
      if (!branch) {
        throw new NotFoundException('Branch not found');
      }
      if (branch.isActive === false || (branch as any).type === 'NON_SALES') {
        throw new BadRequestException(
          'Cabang non-sales atau tidak aktif tidak dapat digunakan untuk service order',
        );
      }
    }

    const {
      customerId,
      customerName,
      customerPhone,
      customerEmail,
      customerSubdistrict,
      deviceType,
      deviceUnit,
      deviceColor,
      deviceSerial,
      deviceImei,
      devicePassword,
      deviceLockType,
      deviceCondition,
      accessoriesIncluded,
      complaint,
      initialDiagnosis,
      serviceTypeId: serviceTypeIdRaw,
      layananIds,
      serviceSubType,
      estimatedCost,
      priority = 'normal',
      promisedDate,
      customerNotes,
      internalNotes,
      assignedTechnicianId,
      recipientStaffId,
      laborCost,
      otherCost,
    } = dto;

    let serviceTypeId = serviceTypeIdRaw || layananIds?.[0] || undefined;
    void serviceTypeIdRaw;

    // LOCK §5.2 (#2): biaya wajib diisi saat create (Quote dihapus) — Smart Repair flow only
    if (serviceSubType && !Number(estimatedCost) && !Number(dto.finalPrice)) {
      throw new BadRequestException('Biaya service wajib diisi saat create (Quote dihapus)');
    }

    // IGDERP-136 round 4: mandatory intake fields for Smart Repair (quick/inap)
    if ((serviceSubType === 'quick' || serviceSubType === 'inap') && !assignedTechnicianId) {
      throw new BadRequestException('Teknisi wajib dipilih untuk Smart Repair');
    }
    if ((serviceSubType === 'quick' || serviceSubType === 'inap') && !dto.deviceUnit?.trim()) {
      throw new BadRequestException('Tipe Unit wajib diisi untuk Smart Repair');
    }
    if (assignedTechnicianId) {
      await this.assertEligibleTechnician(assignedTechnicianId, branchId);
    }

    const receivedDateLocked = opts?.receivedDateLocked === true;
    const now = new Date();
    let effectiveReceivedDate: Date;
    if (receivedDateLocked) {
      if (
        dto.receivedDate !== undefined &&
        dto.receivedDate !== null &&
        String(dto.receivedDate).trim() !== ''
      ) {
        const parsed = new Date(dto.receivedDate);
        if (Number.isNaN(parsed.getTime()) || wibDateKey(parsed) !== wibDateKey(now)) {
          throw new BadRequestException('Tanggal terima terkunci hari ini');
        }
      }
      effectiveReceivedDate = now;
    } else {
      effectiveReceivedDate = dto.receivedDate ? new Date(dto.receivedDate) : now;
      if (Number.isNaN(effectiveReceivedDate.getTime())) {
        throw new BadRequestException('Tanggal terima tidak valid');
      }
    }

    // Validate or create customer
    let finalCustomerId = customerId;
    if (!customerId) {
      // For walk-in customers, we'll just use the snapshot data
      // Optionally create a customer record
    } else {
      const customer = await this.prisma.customer.findUnique({
        where: { id: customerId },
      });
      if (!customer) {
        throw new NotFoundException('Customer not found');
      }
    }

    // Get service type for SLA calculation
    let slaDueDate: Date | null = null;
    let serviceType = null;
    if (serviceTypeId) {
      serviceType = await this.prisma.serviceType.findFirst({
        where: { id: serviceTypeId, deletedAt: null },
      });
      if (!serviceType) {
        throw new NotFoundException('Service type not found');
      }

      // Calculate SLA — anchored at CS-set Tgl Terima (not server now)
      const baseSlaHours = Number(serviceType.slaHours);
      const slaHours = priority === 'urgent' ? baseSlaHours * 0.5 : baseSlaHours;
      const receivedForSla = effectiveReceivedDate;
      slaDueDate = new Date(receivedForSla.getTime() + slaHours * 60 * 60 * 1000);
    }

    // IGDERP-136: multi-layanan rows (POS-like per row; supersedes single serviceTypeId)
    let layananRows: Array<{
      serviceTypeId: string;
      name: string;
      slaHours: any;
      estimatedCost: any;
      notes?: string;
    }> = [];
    if (layananIds && layananIds.length > 0) {
      const uniqueIds = [...new Set(layananIds)];
      const types = await this.prisma.serviceType.findMany({
        where: { id: { in: uniqueIds } },
        select: { id: true, name: true, slaHours: true, basePrice: true },
      });
      const byId = new Map(types.map((t) => [t.id, t]));
      const itemById = new Map((dto.layananItems || []).map((i) => [i.serviceTypeId, i]));
      for (const tid of uniqueIds) {
        const t = byId.get(tid);
        if (!t) {
          throw new NotFoundException('Layanan tidak ditemukan: ' + tid);
        }
        const item = itemById.get(tid);
        layananRows.push({
          serviceTypeId: t.id,
          name: t.name,
          slaHours: t.slaHours,
          estimatedCost: item?.estimatedCost ?? t.basePrice,
          notes: item?.notes,
        });
      }
      // IGDERP-136 round 4: queue SLA (Σ, not max) anchored at Tgl Terima — matches FE queue
      const totalHours = layananRows.reduce((sum, r) => sum + Number(r.slaHours), 0);
      const effHours = priority === 'urgent' ? totalHours * 0.5 : totalHours;
      const receivedForQueue = effectiveReceivedDate;
      slaDueDate = new Date(receivedForQueue.getTime() + effHours * 60 * 60 * 1000);
      serviceTypeId = uniqueIds[0];
    }

    // IGDERP-169: device type strictly from master (no free "lainnya")
    const deviceTypeRow = await this.prisma.deviceType.findFirst({
      where: { code: deviceType, isActive: true },
    });
    if (!deviceTypeRow) {
      throw new BadRequestException('Jenis perangkat tidak valid (lihat master Tipe Perangkat)');
    }

    // IGDERP-185: validate lock combo, then encrypt if provided
    const lockType = validateDeviceLock(deviceLockType, devicePassword);
    const encryptedPassword = devicePassword ? encryptPassword(devicePassword) : null;

    // IGDERP-359: auto-detect warranty per part from product + customer tier (30d fallback).
    const FALLBACK_WARRANTY_DAYS = 30;
    const resolvePartWarranty = (wb: any, tier: string | null): number => {
      const t = (tier ?? '').trim().toLowerCase();
      const n = t ? Number((wb ?? {})[t]) : NaN;
      return Number.isInteger(n) && (n as number) >= 0 ? (n as number) : FALLBACK_WARRANTY_DAYS;
    };
    let orderTierCode: string | null = null;
    if (finalCustomerId) {
      const oc = await this.prisma.customer.findUnique({
        where: { id: finalCustomerId },
        select: { tier: { select: { code: true } } },
      });
      orderTierCode = (oc?.tier?.code ?? null) as string | null;
    }

    // Resolve parts: validate products exist, compute parts cost + auto finalPrice (E-FE)
    let partsCost: Decimal | null = null;
    const resolvedParts: Array<{ productId: string; quantity: number; unitPrice: number; purchaseType?: string; notes?: string; warrantyDays?: number; warehouseId?: string; costPrice: Decimal }> = [];
    if (dto.parts && dto.parts.length > 0) {
      const productIds = [...new Set(dto.parts.map((p) => p.productId))];
      const products = await this.prisma.product.findMany({
        where: { id: { in: productIds } },
        select: { id: true, costPrice: true, tierPrices: { select: { warrantyDays: true, tier: { select: { code: true } } } } },
      });
      if (products.length !== productIds.length) {
        throw new BadRequestException('One or more parts reference a non-existent product');
      }
      const costMap = new Map(products.map((p) => [p.id, p.costPrice]));
      // Pivot rework: code-keyed warranty map sourced from product_tier_prices.
      const warrantyMap = new Map(
        products.map((p) => [
          p.id,
          Object.fromEntries(
            ((p as any).tierPrices ?? [])
              .filter((r: any) => r.warrantyDays !== null && r.warrantyDays !== undefined)
              .map((r: any) => [String(r.tier?.code ?? '').toLowerCase(), Number(r.warrantyDays)]),
          ),
        ]),
      );
      partsCost = new Decimal(0);
      for (const p of dto.parts) {
        const qty = new Decimal(p.quantity);
        const unitPrice = new Decimal(p.unitPrice);
        partsCost = partsCost.plus(qty.mul(unitPrice));
        resolvedParts.push({
          productId: p.productId,
          quantity: p.quantity,
          unitPrice: p.unitPrice,
          purchaseType: p.purchaseType,
          notes: p.notes,
          warrantyDays: p.warrantyDays ?? resolvePartWarranty(warrantyMap.get(p.productId), orderTierCode),
          warehouseId: p.warehouseId,
          costPrice: costMap.get(p.productId) ?? unitPrice,
        });
      }
    }

    // Auto finalPrice from cost breakdown when not provided (Quick Service convenience)
    let finalPriceValue = dto.finalPrice;
    if (finalPriceValue === undefined && partsCost !== null) {
      finalPriceValue = partsCost
        .plus(laborCost ? new Decimal(laborCost) : new Decimal(0))
        .plus(otherCost ? new Decimal(otherCost) : new Decimal(0))
        .toNumber();
    }

    const serviceWarehouse = dto.warehouseId
      ? await this.prisma.warehouse.findUnique({ where: { id: dto.warehouseId } })
      : await this.resolveServiceWarehouse(branchId);

    if (
      !serviceWarehouse ||
      !serviceWarehouse.isActive ||
      serviceWarehouse.type !== 'GOOD' ||
      serviceWarehouse.scope !== 'OUTLET' ||
      serviceWarehouse.outletId !== branchId
    ) {
      throw new BadRequestException('An active GOOD warehouse is required for this service order outlet');
    }

    // IGDERP-393: Recipient must be an SR-eligible staffer of this outlet
    // (jabatan showOnSrPicker; no-employee fallback mirrors findStaff).
    if (recipientStaffId) {
      const recipient = await this.prisma.user.findFirst({
        where: {
          id: recipientStaffId,
          isActive: true,
          deletedAt: null,
          userBranches: { some: { branchId } },
        },
        include: {
          employee: { select: { position: { select: { showOnSrPicker: true } } } },
          userBranches: {
            where: { branchId },
            select: { role: { select: { showOnPos: true } } },
          },
        },
      });
      const recipientOk =
        !!recipient &&
        ((recipient as any).employee?.position
          ? (recipient as any).employee.position.showOnSrPicker === true
          : ((recipient as any).userBranches ?? []).some((ub: any) => ub.role?.showOnPos === true));
      if (!recipientOk) {
        throw new BadRequestException('Recipient tidak valid untuk outlet ini — pilih staff outlet yang sesuai');
      }
    }

    // IGDERP-136 round 2: resolve each part's source gudang (default = service warehouse)
    for (const part of resolvedParts) {
      part.warehouseId = await this.resolvePartWarehouse(this.prisma, part.warehouseId, serviceWarehouse.id, branchId);
    }

    const serviceNumber = await this.generateServiceNumber();

    return await this.prisma.$transaction(async (tx) => {
      let taxAmount: Decimal | null = null;
      let totalPrice: Decimal | null = null;
      if (finalPriceValue !== undefined && finalPriceValue !== null) {
        const totals = this.computeTaxTotals(
          new Decimal(finalPriceValue),
          dto.taxPpn ?? false,
          dto.taxIncPpn ?? false,
          dto.taxPph22 ?? false,
          dto.taxPph23 ?? false,
        );
        taxAmount = totals.taxAmount;
        totalPrice = totals.totalPrice;
      }

      let serviceOrder;
      try {
        serviceOrder = await tx.serviceOrder.create({
        data: {
          serviceNumber,
          internalNumber: this.generateInternalNumber(),
          // IGDERP-240: idempotency key for offline intake replays
          clientMutationId: dto.clientMutationId || null,
          branchId,
          warehouseId: serviceWarehouse.id,
          customerId: finalCustomerId,
          serviceTypeId,
          serviceSubType,
          customerName,
          customerPhone,
          customerEmail,
          customerSubdistrict,
          deviceType,
          deviceUnit,
          deviceColor,
          deviceSerial,
          deviceImei,
          devicePassword: encryptedPassword,
          deviceLockType: lockType,
          deviceCondition,
          accessoriesIncluded: accessoriesIncluded ? JSON.parse(JSON.stringify(accessoriesIncluded)) : null,
          complaint,
          initialDiagnosis,
          estimatedCost: estimatedCost ? new Decimal(estimatedCost) : null,
          quotedPrice: dto.quotedPrice !== undefined ? new Decimal(dto.quotedPrice) : null,
          finalPrice: finalPriceValue !== undefined ? new Decimal(finalPriceValue) : null,
          priority,
          promisedDate: promisedDate ? new Date(promisedDate) : null,
          slaDueDate,
          // IGDERP-136 v9: CS-settable Tgl Terima (datetime); defaults to now
          receivedDate: effectiveReceivedDate,
          status: 'pending',
          createdBy: userId,
          customerNotes,
          internalNotes: internalNotes?.trim() || undefined,
          assignedTechnicianId,
          // IGDERP-393: Recipient staff picker (client SR spec)
          recipientStaffId: recipientStaffId || null,
          layanan: layananRows.length > 0 ? { create: layananRows } : undefined,
          // Smart Repair extension (E-BE2)
          taxPpn: dto.taxPpn ?? false,
          taxIncPpn: dto.taxIncPpn ?? false,
          taxPph22: dto.taxPph22 ?? false,
          taxPph23: dto.taxPph23 ?? false,
          downPayment: dto.downPayment !== undefined ? new Decimal(dto.downPayment) : null,
          // IGDERP-184: order warranty days (plain days input; checkbox removed); undefined → schema default 30
          warrantyDays: dto.warrantyDays ?? undefined,
          laborCost: laborCost !== undefined ? new Decimal(laborCost) : null,
          partsCost: partsCost !== null ? partsCost : new Decimal(0),
          otherCost: otherCost !== undefined ? new Decimal(otherCost) : null,
          completenessItems: dto.completenessItems
            ? JSON.parse(JSON.stringify(dto.completenessItems))
            : null,
          taxAmount: taxAmount ?? new Decimal(0),
          totalPrice: totalPrice ?? undefined,
        },
        include: {
          branch: true,
          customer: true,
          serviceType: true,
          partsUsed: true,
        },
        });
      } catch (e: any) {
        // IGDERP-240: concurrent double-submit with same key — return the winner.
        if (e?.code === 'P2002' && dto.clientMutationId) {
          const winner = await tx.serviceOrder.findUnique({
            where: { clientMutationId: dto.clientMutationId },
          });
          if (winner) return this.findById(winner.id);
        }
        throw e;
      }

      // Create initial status history (catatan internal CS; default legacy)
      await tx.serviceStatusHistory.create({
        data: {
          serviceOrderId: serviceOrder.id,
          status: 'pending',
          notes: internalNotes?.trim() || 'Service order created',
          changedBy: userId,
        },
      });

      // Persist spare parts line items (E-FE Quick Service)
      if (resolvedParts.length > 0) {
        await tx.servicePartsUsed.createMany({
          data: resolvedParts.map((p) => ({
            serviceOrderId: serviceOrder.id,
            productId: p.productId,
            purchaseType: p.purchaseType ?? 'internal',
            quantity: new Decimal(p.quantity),
            unitCost: p.costPrice,
            unitPrice: new Decimal(p.unitPrice),
            totalCost: p.costPrice.mul(p.quantity),
            totalPrice: new Decimal(p.quantity).mul(p.unitPrice),
            warrantyDays: p.warrantyDays ?? null,
            warehouseId: p.warehouseId ?? null,
            notes: p.notes,
          })),
        });
      }

      return serviceOrder;
    }).then(async (order) => {
      // IGDERP-136 round 5: feed tag dictionary from used layanan tags (non-fatal)
      const tags = layananRows.flatMap((r) => ServiceOrdersService.splitTags(r.notes));
      if (tags.length > 0) await this.recordTagUsage(tags);
      if (assignedTechnicianId) {
        await this.dispatchServiceNotification({
          eventType: 'service.order.assigned',
          recipientUserIds: [assignedTechnicianId],
          actorId: userId,
          title: 'Order Servis Ditugaskan',
          body: `Anda ditugaskan menangani order servis ${order.serviceNumber}.`,
          actionUrl: `/service/orders/${order.id}`,
          entityType: 'service_order',
          entityId: order.id,
          branchId: order.branchId,
        });
      }
      return order;
    });
  }

  private buildListWhere(
    branchFilter?: BranchFilter,
    status?: string,
    technicianId?: string,
    search?: string,
    filters: ServiceOrderListFilters = {},
  ): any {
    const where: any = {};

    if (branchFilter?.branchId) {
      where.branchId = branchFilter.branchId;
    } else if (branchFilter?.branchIds?.length) {
      where.branchId = { in: branchFilter.branchIds };
    }

    if (status && status !== 'all') {
      if (status === 'active') {
        where.status = {
          notIn: ['done', 'completed', 'delivered', 'cancelled'],
        };
      } else {
        where.status = status;
      }
    }

    if (technicianId) {
      where.assignedTechnicianId = technicianId;
    }

    // Kode service: nomor service / nomor internal
    const andClauses: any[] = [];
    if (filters.code) {
      const codeFilter = buildPerWordSearch(filters.code, [
        'serviceNumber',
        'internalNumber',
      ]);
      if (codeFilter) andClauses.push(codeFilter);
    }

    // Customer (dipilih dari dropdown searchable)
    if (filters.customerId) {
      where.customerId = filters.customerId;
    }

    // Nama penerima/pengambil (diisi saat ready -> done)
    if (filters.penerima) {
      const penerimaFilter = buildPerWordSearch(filters.penerima, ['pickedUpBy']);
      if (penerimaFilter) andClauses.push(penerimaFilter);
    }

    // Nama unit perangkat
    if (filters.deviceUnit) {
      const unitFilter = buildPerWordSearch(filters.deviceUnit, ['deviceUnit']);
      if (unitFilter) andClauses.push(unitFilter);
    }

    // Penerima awal: user (CS) yang membuat service order
    if (filters.createdBy) {
      where.createdBy = filters.createdBy;
    }

    // Barcode / nama produk / SKU sparepart yang dipakai di service
    if (filters.partSearch) {
      const partFilter = buildPerWordOrSearch(filters.partSearch, (word) => [
        { barcode: { contains: word, mode: 'insensitive' } },
        { sku: { contains: word, mode: 'insensitive' } },
        { name: { contains: word, mode: 'insensitive' } },
      ]);
      where.partsUsed = {
        some: {
          product: partFilter ?? {},
        },
      };
    }

    // Serial number / IMEI perangkat
    if (filters.serial) {
      const serialFilter = buildPerWordSearch(filters.serial, [
        'deviceSerial',
        'deviceImei',
      ]);
      if (serialFilter) andClauses.push(serialFilter);
    }

    // Tanggal terima (daterange)
    if (filters.receivedFrom || filters.receivedTo) {
      where.receivedDate = {};
      if (filters.receivedFrom) {
        where.receivedDate.gte = new Date(filters.receivedFrom);
      }
      if (filters.receivedTo) {
        const to = new Date(filters.receivedTo);
        to.setHours(23, 59, 59, 999);
        where.receivedDate.lte = to;
      }
    }

    if (search) {
      const perWord = buildPerWordOrSearch(search, (word) => {
        const statusCodes = statusCodesMatchingWord(word);
        return [
          { serviceNumber: { contains: word, mode: 'insensitive' } },
          { internalNumber: { contains: word, mode: 'insensitive' } },
          { customerName: { contains: word, mode: 'insensitive' } },
          { customerPhone: { contains: word, mode: 'insensitive' } },
          { deviceUnit: { contains: word, mode: 'insensitive' } },
          { deviceColor: { contains: word, mode: 'insensitive' } },
          { deviceSerial: { contains: word, mode: 'insensitive' } },
          { deviceImei: { contains: word, mode: 'insensitive' } },
          { complaint: { contains: word, mode: 'insensitive' } },
          {
            serviceType: {
              name: { contains: word, mode: 'insensitive' },
            },
          },
          {
            layanan: {
              some: { name: { contains: word, mode: 'insensitive' } },
            },
          },
          ...(statusCodes.length > 0 ? [{ status: { in: statusCodes } }] : []),
        ];
      });
      if (perWord) {
        andClauses.push(perWord);
      }
    }
    if (andClauses.length > 0) {
      where.AND = andClauses;
    }

    return where;
  }

  async findAll(
    branchFilter?: BranchFilter,
    status?: string,
    technicianId?: string,
    search?: string,
    filters: ServiceOrderListFilters = {},
  ) {
    const where = this.buildListWhere(
      branchFilter,
      status,
      technicianId,
      search,
      filters,
    );

    const orders = await this.prisma.serviceOrder.findMany({
      where,
      include: {
        branch: true,
        customer: true,
        serviceType: true,
        assignedTechnician: {
          select: {
            id: true,
            fullName: true,
            email: true,
          },
        },
        // IGDERP-393: Recipient staff (Smart Repair staff picker, client SR spec)
        recipientStaff: {
          select: {
            id: true,
            fullName: true,
            email: true,
          },
        },
        statusHistory: {
          orderBy: { createdAt: 'desc' },
          take: 5,
        },
        parentServiceOrder: {
          select: {
            id: true,
            serviceNumber: true,
            invoiceNumber: true,
            status: true,
            completedAt: true,
            statusHistory: {
              orderBy: { createdAt: 'asc' },
              select: { status: true, createdAt: true, notes: true },
            },
          },
        },
        reServiceOrders: {
          select: {
            id: true,
            returnNumber: true,
            returnType: true,
            resolutionType: true,
            customerComplaint: true,
            resolution: true,
            resolvedAt: true,
          },
        },
        serviceReturns: {
          orderBy: { createdAt: 'desc' },
          select: {
            id: true,
            returnNumber: true,
            status: true,
            returnType: true,
            resolutionType: true,
            newServiceOrderId: true,
            createdAt: true,
            resolvedAt: true,
          },
        },
        _count: {
          select: {
            partsUsed: true,
            photos: true,
          },
        },
      },
      orderBy: { createdAt: 'desc' },
    });

    const withCreators = await this.attachCreators(orders);
    return withCreators.map((order: any) => ({
      ...order,
      reServiceOrders: order?.reServiceOrders
        ? Array.isArray(order.reServiceOrders)
          ? order.reServiceOrders
          : [order.reServiceOrders]
        : [],
    }));
  }

  async exportQueue(
    branchFilter?: BranchFilter,
    status?: string,
    technicianId?: string,
    search?: string,
    filters: ServiceOrderListFilters = {},
  ): Promise<{ buffer: Buffer; filename: string }> {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const ExcelJS = require('exceljs');
    const where = this.buildListWhere(
      branchFilter,
      status,
      technicianId,
      search,
      filters,
    );
    const orders = await this.prisma.serviceOrder.findMany({
      where,
      include: {
        branch: { select: { id: true, name: true } },
        customer: { select: { id: true, name: true, phone: true } },
        serviceType: { select: { id: true, name: true } },
        assignedTechnician: {
          select: { id: true, fullName: true },
        },
        layanan: { select: { name: true } },
      },
      orderBy: { createdAt: 'desc' },
    });

    const wb = new ExcelJS.Workbook();
    wb.creator = 'ORBIT';
    const ws = wb.addWorksheet('Antrian Service');
    ws.columns = [
      { header: 'No. Service', key: 'serviceNumber', width: 22 },
      { header: 'Tgl Terima', key: 'receivedDate', width: 22 },
      { header: 'Outlet', key: 'branchName', width: 22 },
      { header: 'Pelanggan', key: 'customerName', width: 24 },
      { header: 'No. HP', key: 'customerPhone', width: 16 },
      { header: 'Jenis Perangkat', key: 'deviceType', width: 16 },
      { header: 'Tipe Unit', key: 'deviceUnit', width: 22 },
      { header: 'Warna', key: 'deviceColor', width: 14 },
      { header: 'Serial Number', key: 'deviceSerial', width: 20 },
      { header: 'Vonis', key: 'diagnosis', width: 28 },
      { header: 'Teknisi', key: 'technicianName', width: 22 },
      { header: 'Status', key: 'status', width: 18 },
      { header: 'Estimasi Selesai', key: 'estimatedDoneAt', width: 22 },
      { header: 'Garansi (Hari)', key: 'warrantyDays', width: 14 },
      { header: 'Biaya', key: 'cost', width: 16 },
      { header: 'Status Bayar', key: 'paymentStatus', width: 16 },
    ];
    ws.getRow(1).font = { bold: true };

    const formatDate = (value: any): string => {
      if (!value) return '';
      const date = value instanceof Date ? value : new Date(value);
      if (Number.isNaN(date.getTime())) return '';
      return formatIdDateTime(date);
    };

    orders.forEach((order: any) => {
      const due = order.promisedDate ?? order.slaDueDate ?? null;
      const cost =
        order.finalPrice ?? order.totalPrice ?? order.estimatedCost ?? 0;
      ws.addRow({
        serviceNumber: order.serviceNumber ?? '',
        receivedDate: formatDate(order.receivedDate),
        branchName: order.branch?.name ?? '',
        customerName: order.customerName ?? order.customer?.name ?? '',
        customerPhone: order.customerPhone ?? order.customer?.phone ?? '',
        deviceType: order.deviceType ?? '',
        deviceUnit: order.deviceUnit ?? '',
        deviceColor: order.deviceColor ?? '',
        deviceSerial: order.deviceSerial ?? order.deviceImei ?? '',
        diagnosis:
          order.diagnosis ?? order.initialDiagnosis ?? order.complaint ?? '',
        technicianName: order.assignedTechnician?.fullName ?? '',
        status: SERVICE_STATUS_LABELS[order.status] ?? order.status ?? '',
        estimatedDoneAt: formatDate(due),
        warrantyDays: Number(order.warrantyDays ?? 0),
        cost: Number(cost ?? 0),
        paymentStatus: order.paymentStatus ?? '',
      });
    });

    const buffer = Buffer.from(await wb.xlsx.writeBuffer());
    return {
      buffer,
      filename: `antrian-service-${new Date().toISOString().slice(0, 10)}.xlsx`,
    };
  }

  /**
   * Attach creator (penerima awal / CS pembuat order) names to service orders.
   * Lookup-based instead of a Prisma relation: live rows contain created_by ids
   * with no matching user, which would break an FK constraint.
   */
  private async attachCreators<T extends { createdBy?: string | null }>(orders: T[]) {
    const ids = [...new Set(orders.map((o) => o.createdBy).filter((v): v is string => !!v))];
    if (ids.length === 0) {
      return orders.map((o) => ({ ...o, creator: null }));
    }
    const users = await this.prisma.user.findMany({
      where: { id: { in: ids } },
      select: { id: true, fullName: true, email: true },
    });
    const byId = new Map(users.map((u) => [u.id, u]));
    return orders.map((o) => ({
      ...o,
      creator: (o.createdBy && byId.get(o.createdBy)) || null,
    }));
  }

  async getOrderAccessScope(
    id: string,
  ): Promise<{
    id: string;
    branchId: string | null;
    technicianId: string | null;
    createdById: string | null;
  }> {
    const order = await this.prisma.serviceOrder.findUnique({
      where: { id },
      select: {
        id: true,
        branchId: true,
        assignedTechnicianId: true,
        createdBy: true,
      },
    });
    if (!order) {
      throw new NotFoundException('Service order not found');
    }
    return {
      id: order.id,
      branchId: order.branchId,
      technicianId: (order as any).assignedTechnicianId ?? (order as any).technicianId ?? null,
      createdById: (order as any).createdBy ?? null,
    };
  }

  async findById(id: string, includePassword = false) {
    const serviceOrder = await this.prisma.serviceOrder.findUnique({
      where: { id },
      include: {
        branch: true,
        warehouse: { select: { id: true, name: true } },
        customer: true,
        serviceType: true,
        layanan: true,
        assignedTechnician: {
          select: {
            id: true,
            fullName: true,
            email: true,
          },
        },
        // IGDERP-393: Recipient staff (Smart Repair staff picker, client SR spec)
        recipientStaff: {
          select: {
            id: true,
            fullName: true,
            email: true,
          },
        },
        statusHistory: {
          orderBy: { createdAt: 'desc' },
          include: {
            changedByUser: {
              select: {
                id: true,
                fullName: true,
                email: true,
              },
            },
          },
        },
        partsUsed: {
          include: {
            product: {
              include: {
                category: true,
                brand: true,
              },
            },
            warehouse: { select: { id: true, name: true } },
          },
        },
        photos: {
          orderBy: { createdAt: 'desc' },
        },
        parentServiceOrder: {
          select: {
            id: true,
            serviceNumber: true,
            invoiceNumber: true,
            status: true,
            completedAt: true,
            statusHistory: {
              orderBy: { createdAt: 'asc' },
              select: { status: true, createdAt: true, notes: true },
            },
          },
        },
        reServiceOrders: {
          select: {
            id: true,
            returnNumber: true,
            returnType: true,
            resolutionType: true,
            customerComplaint: true,
            resolution: true,
            resolvedAt: true,
          },
        },
        serviceReturns: {
          orderBy: { createdAt: 'desc' },
          select: {
            id: true,
            returnNumber: true,
            status: true,
            returnType: true,
            resolutionType: true,
            newServiceOrderId: true,
            createdAt: true,
            resolvedAt: true,
          },
        },
      },
    });

    if (!serviceOrder) {
      throw new NotFoundException('Service order not found');
    }

    // Decrypt password only if authorized
    if (includePassword && serviceOrder.devicePassword) {
      try {
        serviceOrder.devicePassword = decryptPassword(serviceOrder.devicePassword);
      } catch (error) {
        // If decryption fails, return null
        serviceOrder.devicePassword = null;
      }
    } else if (!includePassword) {
      // Don't expose password
      serviceOrder.devicePassword = null;
    }

    // IGDERP-254: signed bytes URLs — frontend must use these, never photoUrl.
    if (Array.isArray((serviceOrder as any).photos)) {
      (serviceOrder as any).photos = (serviceOrder as any).photos.map((p: any) => ({
        ...p,
        contentUrl: this.fileTokens.contentUrl('service-photo', p.id),
      }));
    }

    const branch = (serviceOrder as any).branch;
    if (branch) {
      const { printLogoPath, ...branchRest } = branch;
      (serviceOrder as any).branch = {
        ...branchRest,
        printLogoContentUrl: printLogoPath
          ? this.fileTokens.contentUrl('branch-logo', branch.id)
          : null,
        printHeaderTitle: branch.printHeaderTitle ?? null,
        printHeaderSubtitle: branch.printHeaderSubtitle ?? null,
      };
    }

    const [withCreator] = await this.attachCreators([serviceOrder]);
    const rawSourceReturns = (withCreator as any)?.reServiceOrders;
    return {
      ...withCreator,
      reServiceOrders: rawSourceReturns
        ? Array.isArray(rawSourceReturns)
          ? rawSourceReturns
          : [rawSourceReturns]
        : [],
    } as unknown as typeof withCreator;
  }

  async update(
    id: string,
    dto: Partial<CreateServiceOrderDto>,
    _userId: string,
    opts?: { receivedDateLocked?: boolean },
  ) {
    const serviceOrder = await this.prisma.serviceOrder.findUnique({
      where: { id },
    });

    if (!serviceOrder) {
      throw new NotFoundException('Service order not found');
    }

    // Only allow updates if status is pending or diagnosed
    if (!['pending', 'diagnosed'].includes(serviceOrder.status)) {
      throw new BadRequestException(
        `Cannot update service order with status: ${serviceOrder.status}`,
      );
    }

    if (
      dto.assignedTechnicianId &&
      dto.assignedTechnicianId !== (serviceOrder as any).assignedTechnicianId
    ) {
      await this.assertEligibleTechnician(
        dto.assignedTechnicianId,
        (serviceOrder as any).branchId,
      );
    }

    const receivedDateLocked = opts?.receivedDateLocked === true;
    const existingReceivedDate = serviceOrder.receivedDate
      ? new Date(serviceOrder.receivedDate)
      : null;
    let nextReceivedDate: Date | null = null;
    if (dto.receivedDate !== undefined) {
      const parsed = new Date(dto.receivedDate);
      if (Number.isNaN(parsed.getTime())) {
        throw new BadRequestException('Tanggal terima tidak valid');
      }
      if (receivedDateLocked) {
        if (
          !existingReceivedDate ||
          parsed.getTime() !== existingReceivedDate.getTime()
        ) {
          throw new BadRequestException('Tanggal terima terkunci hari ini');
        }
      } else {
        nextReceivedDate = parsed;
      }
    }

    const updateData: any = {};

    // IGDERP-185: lock combo changes (clear credential when type reset to none)
    if (dto.deviceLockType === 'none') {
      updateData.deviceLockType = 'none';
      updateData.devicePassword = null;
    } else if (dto.devicePassword !== undefined) {
      validateDeviceLock(
        dto.deviceLockType ?? (serviceOrder as any).deviceLockType,
        dto.devicePassword,
      );
      updateData.devicePassword = encryptPassword(dto.devicePassword);
    }

    // IGDERP-169: device type strictly from master on change
    if (dto.deviceType !== undefined) {
      const deviceTypeRow = await this.prisma.deviceType.findFirst({
        where: { code: dto.deviceType, isActive: true },
      });
      if (!deviceTypeRow) {
        throw new BadRequestException('Jenis perangkat tidak valid (lihat master Tipe Perangkat)');
      }
    }

    if (dto.estimatedCost !== undefined) {
      updateData.estimatedCost = new Decimal(dto.estimatedCost);
    }

    if (dto.accessoriesIncluded) {
      updateData.accessoriesIncluded = JSON.parse(JSON.stringify(dto.accessoriesIncluded));
    }

    // Persist completeness checklist tri-state status inside JSONB
    if (dto.completenessItems !== undefined) {
      updateData.completenessItems = JSON.parse(JSON.stringify(dto.completenessItems));
    }

    // Update other fields (exclude relation fields, special-handled fields, and non-model fields)
    const excludedFields = [
      'customerId',
      'serviceTypeId',
      'assignedTechnicianId',
      'parts',
      'completenessItems',
      'receivedDate',
    ];
    Object.keys(dto).forEach((key) => {
      if (
        key !== 'devicePassword' &&
        key !== 'estimatedCost' &&
        key !== 'accessoriesIncluded' &&
        key !== 'receivedDate' &&
        !excludedFields.includes(key) &&
        dto[key as keyof CreateServiceOrderDto] !== undefined
      ) {
        updateData[key] = dto[key as keyof CreateServiceOrderDto];
      }
    });

    // Handle relation fields separately
    if (dto.customerId) {
      updateData.customer = { connect: { id: dto.customerId } };
    }
    if (dto.serviceTypeId) {
      updateData.serviceType = { connect: { id: dto.serviceTypeId } };
    }
    if (dto.assignedTechnicianId) {
      updateData.assignedTechnician = { connect: { id: dto.assignedTechnicianId } };
    }

    // Handle date fields
    if (dto.promisedDate) {
      updateData.promisedDate = new Date(dto.promisedDate);
    }
    if (nextReceivedDate) {
      updateData.receivedDate = nextReceivedDate;
      const receivedChanged =
        !existingReceivedDate ||
        existingReceivedDate.getTime() !== nextReceivedDate.getTime();
      if (receivedChanged) {
        let slaHours: number | null = null;
        const embeddedLayanan = Array.isArray((serviceOrder as any).layanan)
          ? (serviceOrder as any).layanan
          : [];
        if (embeddedLayanan.length > 0) {
          slaHours = embeddedLayanan.reduce(
            (sum: number, row: any) => sum + Number(row.slaHours || 0),
            0,
          );
        } else if (
          typeof (this.prisma as any).serviceOrderLayanan?.findMany === 'function'
        ) {
          const rows = await (this.prisma as any).serviceOrderLayanan.findMany({
            where: { serviceOrderId: id },
            select: { slaHours: true },
          });
          if (Array.isArray(rows) && rows.length > 0) {
            slaHours = rows.reduce(
              (sum: number, row: any) => sum + Number(row.slaHours || 0),
              0,
            );
          }
        }
        if (slaHours === null) {
          const serviceTypeId =
            dto.serviceTypeId ?? (serviceOrder as any).serviceTypeId;
          if (serviceTypeId) {
            const serviceType =
              (serviceOrder as any).serviceType?.id === serviceTypeId
                ? (serviceOrder as any).serviceType
                : await this.prisma.serviceType?.findUnique?.({
                    where: { id: serviceTypeId },
                  });
            if (
              serviceType?.slaHours !== undefined &&
              serviceType?.slaHours !== null
            ) {
              slaHours = Number(serviceType.slaHours);
            }
          }
        }
        if (slaHours !== null) {
          const priority =
            dto.priority ?? (serviceOrder as any).priority ?? 'normal';
          const effectiveHours =
            priority === 'urgent' ? slaHours * 0.5 : slaHours;
          updateData.slaDueDate = new Date(
            nextReceivedDate.getTime() + effectiveHours * 3600 * 1000,
          );
        }
      }
    }

    // Handle parts replacement (E-FE): resolve cost prices, recompute partsCost
    if (dto.parts) {
      const productIds = [...new Set(dto.parts.map((p) => p.productId))];
      const products = await this.prisma.product.findMany({
        where: { id: { in: productIds } },
        select: { id: true, costPrice: true },
      });
      if (products.length !== productIds.length) {
        throw new BadRequestException('One or more parts reference a non-existent product');
      }
      const costMap = new Map(products.map((p) => [p.id, p.costPrice]));
      let newPartsCost = new Decimal(0);
      for (const p of dto.parts) {
        newPartsCost = newPartsCost.plus(new Decimal(p.quantity).mul(p.unitPrice));
      }
      updateData.partsUsed = {
        deleteMany: {},
        create: dto.parts.map((p) => ({
          productId: p.productId,
          purchaseType: p.purchaseType ?? 'internal',
          quantity: new Decimal(p.quantity),
          unitCost: costMap.get(p.productId) ?? new Decimal(p.unitPrice),
          unitPrice: new Decimal(p.unitPrice),
          totalCost: (costMap.get(p.productId) ?? new Decimal(p.unitPrice)).mul(p.quantity),
          totalPrice: new Decimal(p.quantity).mul(p.unitPrice),
          notes: p.notes,
        })),
      };
      updateData.partsCost = newPartsCost;
    }

    return this.prisma.serviceOrder.update({
      where: { id },
      data: updateData,
      include: {
        branch: true,
        customer: true,
        serviceType: true,
        assignedTechnician: true,
      },
    });
  }

  private async assertEligibleTechnician(
    technicianId: string,
    branchId?: string | null,
  ): Promise<void> {
    if (typeof this.prisma.user?.findUnique !== 'function') return;

    const technician = await this.prisma.user.findUnique({
      where: { id: technicianId },
      include: {
        employee: {
          select: { position: { select: { showOnTechnicianPicker: true } } },
        },
        userBranches: {
          select: { branchId: true, role: { select: { code: true } } },
        },
      },
    });

    if (!technician) {
      throw new NotFoundException('Technician not found');
    }

    const branches = (technician as any).userBranches ?? [];
    const hasTechnicianPosition =
      (technician as any).employee?.position?.showOnTechnicianPicker === true;
    const hasTechnicianRole = branches.some((ub: any) => ub.role?.code === 'TC');
    const inBranch =
      !branchId || branches.some((ub: any) => ub.branchId === branchId);
    const technicianOk =
      technician.isActive !== false &&
      !technician.deletedAt &&
      inBranch &&
      (hasTechnicianPosition || hasTechnicianRole);

    if (!technicianOk) {
      throw new BadRequestException('Selected user is not a technician');
    }
  }

  async assignTechnician(serviceOrderId: string, dto: AssignTechnicianDto, userId: string) {
    const serviceOrder = await this.prisma.serviceOrder.findUnique({
      where: { id: serviceOrderId },
    });

    if (!serviceOrder) {
      throw new NotFoundException('Service order not found');
    }

    // Validate technician + eligibility (jabatan showOnTechnicianPicker OR
    // TC-role fallback; active + branch check shared with create/update).
    await this.assertEligibleTechnician(dto.technicianId, serviceOrder.branchId);

    // Check technician workload (optional - can be enhanced)
    // const activeServices = await this.prisma.serviceOrder.count({
    //   where: {
    //     assignedTechnicianId: dto.technicianId,
    //     status: {
    //       in: ['diagnosed', 'in-progress', 'qc'],
    //     },
    //   },
    // });

    const updated = await this.prisma.$transaction(async (tx) => {
      const previousStatus = serviceOrder.status;
      const newStatus = serviceOrder.status === 'pending' ? 'diagnosed' : serviceOrder.status;

      const updated = await tx.serviceOrder.update({
        where: { id: serviceOrderId },
        data: {
          assignedTechnicianId: dto.technicianId,
          assignedAt: new Date(),
          status: newStatus,
          diagnosedAt: newStatus === 'diagnosed' ? new Date() : serviceOrder.diagnosedAt,
        },
        include: {
          assignedTechnician: true,
        },
      });

      // Create status history
      await tx.serviceStatusHistory.create({
        data: {
          serviceOrderId,
          status: newStatus,
          previousStatus,
          notes: dto.notes || `Assigned to technician`,
          changedBy: userId,
        },
      });

      return updated;
    });

    await this.dispatchServiceNotification({
      eventType: 'service.order.assigned',
      recipientUserIds: [dto.technicianId],
      actorId: userId,
      title: 'Order Servis Ditugaskan',
      body: `Anda ditugaskan menangani order servis ${updated.serviceNumber}.`,
      actionUrl: `/service/orders/${updated.id}`,
      entityType: 'service_order',
      entityId: updated.id,
      branchId: updated.branchId ?? serviceOrder.branchId,
    });
    return updated;
  }

  /** IGDERP-134: Tambah Waktu — extend estimasi (promised_date) + SLA due & log, In Progress only */
  async addTime(serviceOrderId: string, dto: AddServiceTimeDto, userId: string) {
    const serviceOrder = await this.prisma.serviceOrder.findUnique({
      where: { id: serviceOrderId },
    });
    if (!serviceOrder) {
      throw new NotFoundException('Service order tidak ditemukan');
    }
    if (serviceOrder.status !== 'in-progress') {
      throw new BadRequestException('Tambah waktu hanya dapat dilakukan pada status In Progress');
    }
    const notes = dto.notes.trim();
    if (!notes) {
      throw new BadRequestException('Alasan wajib diisi');
    }
    const newEstimatedAt = new Date(dto.newEstimatedAt);
    if (Number.isNaN(newEstimatedAt.getTime())) {
      throw new BadRequestException('Estimasi baru tidak valid');
    }
    const layanan = dto.serviceTypeId
      ? await this.prisma.serviceType.findFirst({ where: { id: dto.serviceTypeId, deletedAt: null } })
      : null;

    return this.prisma.$transaction(async (tx) => {
      const data: any = { promisedDate: newEstimatedAt };
      if (!serviceOrder.slaDueDate || serviceOrder.slaDueDate < newEstimatedAt) {
        data.slaDueDate = newEstimatedAt;
      }
      const updated = await tx.serviceOrder.update({ where: { id: serviceOrderId }, data });
      await tx.serviceStatusHistory.create({
        data: {
          serviceOrderId,
          status: serviceOrder.status,
          previousStatus: serviceOrder.status,
          notes: `Tambah waktu${layanan ? ' (Layanan: ' + layanan.name + ')' : ''} · ${notes} · Estimasi baru: ${formatIdDateTime(newEstimatedAt)}`,
          changedBy: userId,
        },
      });
      return updated;
    });
  }

  /** IGDERP-136: add one layanan row (POS-like), only at In Progress (CS/teknisi) */
  async addLayanan(serviceOrderId: string, dto: AddLayananDto, userId: string) {
    const serviceOrder = await this.prisma.serviceOrder.findUnique({
      where: { id: serviceOrderId },
      include: { layanan: true },
    });
    if (!serviceOrder) {
      throw new NotFoundException('Service order tidak ditemukan');
    }
    if (serviceOrder.status !== 'in-progress') {
      throw new BadRequestException('Tambah layanan hanya dapat dilakukan pada status In Progress');
    }
    if (serviceOrder.layanan.some((r) => r.serviceTypeId === dto.serviceTypeId)) {
      throw new BadRequestException('Layanan sudah terpasang pada service order ini');
    }
    const st = await this.prisma.serviceType.findFirst({ where: { id: dto.serviceTypeId, deletedAt: null } });
    if (!st) {
      throw new NotFoundException('Layanan tidak ditemukan');
    }

    return this.prisma.$transaction(async (tx) => {
      const row = await tx.serviceOrderLayanan.create({
        data: {
          serviceOrderId,
          serviceTypeId: st.id,
          name: st.name,
          slaHours: st.slaHours,
          estimatedCost: st.basePrice,
          notes: dto.notes,
        },
      });
      // IGDERP-136 round 5: feed tag dictionary from the added row's tags
      await this.recordTagUsage(ServiceOrdersService.splitTags(dto.notes), tx);
      const allHours = [...serviceOrder.layanan.map((r) => Number(r.slaHours)), Number(st.slaHours)];
      const maxHours = Math.max(...allHours);
      const effHours = serviceOrder.priority === 'urgent' ? maxHours * 0.5 : maxHours;
      const newDue = new Date(Date.now() + effHours * 60 * 60 * 1000);
      const data: any = {};
      if (!serviceOrder.slaDueDate || serviceOrder.slaDueDate < newDue) {
        data.slaDueDate = newDue;
      }
      if (Object.keys(data).length > 0) {
        await tx.serviceOrder.update({ where: { id: serviceOrderId }, data });
      }
      await tx.serviceStatusHistory.create({
        data: {
          serviceOrderId,
          status: serviceOrder.status,
          previousStatus: serviceOrder.status,
          notes: `Tambah Layanan: ${st.name} · Estimasi: Rp ${Number(st.basePrice).toLocaleString('id-ID')}`,
          changedBy: userId,
        },
      });
      return row;
    });
  }

  // IGDERP-137: final tag mapping per layanan row — Ready only (technician confirms
  // actual damage for analytics; intake/in-progress tags stay as draft notes).
  async updateLayananTags(serviceOrderId: string, rowId: string, notes: string | undefined, userId: string) {
    const serviceOrder = await this.prisma.serviceOrder.findUnique({
      where: { id: serviceOrderId },
    });
    if (!serviceOrder) {
      throw new NotFoundException('Service order tidak ditemukan');
    }
    if (serviceOrder.status !== 'ready') {
      throw new BadRequestException('Tag final hanya dapat diubah pada status Ready');
    }
    const row = await this.prisma.serviceOrderLayanan.findFirst({
      where: { id: rowId, serviceOrderId },
    });
    if (!row) {
      throw new NotFoundException('Layanan tidak ditemukan pada order ini');
    }
    const clean = (notes ?? '').trim();
    return await this.prisma.$transaction(async (tx) => {
      const updated = await tx.serviceOrderLayanan.update({
        where: { id: rowId },
        data: { notes: clean || null },
      });
      await this.recordTagUsage(ServiceOrdersService.splitTags(clean), tx);
      await tx.serviceStatusHistory.create({
        data: {
          serviceOrderId,
          status: serviceOrder.status,
          previousStatus: serviceOrder.status,
          notes: `Tag layanan ${row.name}: ${clean || '—'}`,
          changedBy: userId,
        },
      });
      return updated;
    });
  }

  // IGDERP-136 detail round: hapus layanan row (edit capability; timeline append-only —
  // deletion itself is logged, never rolled back). Frozen once done/delivered/cancelled.
  async removeLayanan(serviceOrderId: string, rowId: string, userId: string) {
    const serviceOrder = await this.prisma.serviceOrder.findUnique({
      where: { id: serviceOrderId },
      include: { layanan: true },
    });
    if (!serviceOrder) {
      throw new NotFoundException('Service order tidak ditemukan');
    }
    if (['done', 'cancelled', 'ready-cancel'].includes(serviceOrder.status)) {
      throw new BadRequestException(
        `Cannot remove layanan from service order with status: ${serviceOrder.status}`,
      );
    }
    const row = serviceOrder.layanan.find((r) => r.id === rowId);
    if (!row) {
      throw new NotFoundException('Layanan tidak ditemukan pada service order ini');
    }
    if (serviceOrder.layanan.length <= 1) {
      throw new BadRequestException('Minimal satu layanan wajib ada pada service order');
    }

    return this.prisma.$transaction(async (tx) => {
      await tx.serviceOrderLayanan.delete({ where: { id: rowId } });
      await tx.serviceStatusHistory.create({
        data: {
          serviceOrderId,
          status: serviceOrder.status,
          previousStatus: serviceOrder.status,
          notes: `Hapus Layanan: ${row.name} · Estimasi: Rp ${Number(row.estimatedCost || 0).toLocaleString('id-ID')}`,
          changedBy: userId,
        },
      });
      return { id: rowId, name: row.name };
    });
  }

  async updateStatus(serviceOrderId: string, dto: UpdateStatusDto, userId: string) {
    const serviceOrder = await this.prisma.serviceOrder.findUnique({
      where: { id: serviceOrderId },
      include: {
        partsUsed: { include: { product: true } },
      },
    });

    if (!serviceOrder) {
      throw new NotFoundException('Service order not found');
    }

    // Validate status transition
    // Smart Repair lifecycle (IGDERP-168, proposal B): pending(Receive) → diagnosed → in-progress → qc → ready → done.
    // Fast-close (05 Nov flow): pending → done — customer rejects at CS desk, CS banks data (notes + zero charges).
    // Abort-to-pickup (05 Nov flow): diagnosed/in-progress → ready-cancel → cancelled (device returned unfixed;
    // ready = fixed awaiting pickup vs ready-cancel = aborted awaiting pickup).
    // IGDERP-204 (23 Sep §1+§7): cancel window narrowed to receive → QC.
    // QC = confirm-siap-diambil and counts as pre-ready; Ready and Done can never cancel.
    const validTransitions: Record<string, string[]> = {
      pending: ['diagnosed', 'cancelled', 'done'],
      diagnosed: ['in-progress', 'cancelled', 'ready-cancel'],
      'in-progress': ['qc', 'cancelled', 'ready-cancel'],
      qc: ['ready', 'in-progress', 'cancelled'], // pass → ready, fail → back to in-progress, IGDERP-204: QC still cancellable
      ready: ['done'],
      'ready-cancel': ['cancelled'], // pickup closes the abort case
      done: [],
      cancelled: [],
    };

    const allowedStatuses = validTransitions[serviceOrder.status] || [];
    if (!allowedStatuses.includes(dto.status)) {
      throw new BadRequestException(
        `Invalid status transition from ${serviceOrder.status} to ${dto.status}`,
      );
    }

    // LOCK §5.2: cancel requires a mandatory reason (extends to ready-cancel abort;
    // the ready-cancel → cancelled pickup close reuses the banked reason, notes optional)
    if (
      (dto.status === 'cancelled' || dto.status === 'ready-cancel') &&
      !(dto.status === 'cancelled' && serviceOrder.status === 'ready-cancel') &&
      !dto.notes?.trim()
    ) {
      throw new BadRequestException('Alasan pembatalan wajib diisi');
    }

    // List-filter pickup: ready -> done wajib mencatat nama pengambil/penerima perangkat
    if (dto.status === 'done' && !dto.pickedUpBy?.trim()) {
      throw new BadRequestException('Nama pengambil/penerima wajib diisi saat serah terima');
    }

    // Fast-close guard (05 Nov flow): pending → done only with notes + zero charges
    if (serviceOrder.status === 'pending' && dto.status === 'done') {
      if (!dto.notes?.trim()) {
        throw new BadRequestException('Alasan penutupan wajib diisi');
      }
      const fastParts = (serviceOrder as any).partsUsed?.length || 0;
      if (
        fastParts > 0 ||
        Number((serviceOrder as any).partsCost || 0) > 0 ||
        Number((serviceOrder as any).laborCost || 0) > 0
      ) {
        throw new BadRequestException('Fast-close hanya untuk order tanpa barang dan jasa');
      }
    }

    // IGDERP-168: no per-status field guards — QC pass/fail is the qc → ready / qc → in-progress transition

    return await this.prisma.$transaction(async (tx) => {
      const updateData: any = {
        status: dto.status,
      };

      // Monetary fields coming from DTO (if provided)
      // Labor cost can be set after diagnosed status
      if (dto.laborCost !== undefined) {
        if (dto.status === 'diagnosed' || serviceOrder.status === 'diagnosed') {
          updateData.laborCost = new Decimal(dto.laborCost);
        }
      }

      // Discount and promo code
      if (dto.discountAmount !== undefined) {
        updateData.discountAmount = new Decimal(dto.discountAmount);
      }

      if (dto.promoCode !== undefined) {
        updateData.promoCode = dto.promoCode;
      }

      // IGDERP-168: new status machine — pending → diagnosed → in-progress → qc → ready → done
      if (dto.status === 'diagnosed') {
        updateData.diagnosedAt = new Date();
      } else if (dto.status === 'in-progress') {
        updateData.startedAt = new Date();
      } else if (dto.status === 'ready') {
        updateData.readyAt = new Date();
      } else if (dto.status === 'ready-cancel') {
        // Abort-to-pickup: device ready for customer to take back unfixed
        updateData.readyAt = new Date();
        updateData.cancellationReason = dto.notes?.trim() || null;
      } else if (dto.status === 'done') {
        const doneAt = new Date();
        updateData.completedAt = doneAt;
        updateData.pickedUpBy = dto.pickedUpBy!.trim();
        // IGDERP-185: wipe customer lock credential on handover
        updateData.devicePassword = null;
        updateData.deviceLockType = 'none';
        // IGDERP-168: warranty starts at handover (replaces legacy deliverService calc).
        // Fast-close (pending → done) did no work → no warranty.
        if (serviceOrder.status !== 'pending') {
          updateData.warrantyExpiryDate = new Date(doneAt.getTime() + Number(serviceOrder.warrantyDays ?? 30) * 86400000);
        }
      } else if (dto.status === 'cancelled') {
        updateData.cancelledAt = new Date();
        if (dto.notes?.trim()) updateData.cancellationReason = dto.notes.trim();
      }

      const updated = await tx.serviceOrder.update({
        where: { id: serviceOrderId },
        data: updateData,
        include: {
          branch: true,
          customer: true,
          serviceType: true,
          assignedTechnician: true,
        },
      });

      // Create status history
      await tx.serviceStatusHistory.create({
        data: {
          serviceOrderId,
          status: dto.status,
          previousStatus: serviceOrder.status,
          notes: dto.notes,
          changedBy: userId,
        },
      });

      // IGDERP-136 bugfix: cancel mengembalikan stok tiap barang ke gudang sumber + log.
      // Abort path restores at ready-cancel; the ready-cancel → cancelled pickup close skips it (already restored).
      const restoresStock =
        dto.status === 'ready-cancel' ||
        (dto.status === 'cancelled' && serviceOrder.status !== 'ready-cancel');
      if (restoresStock) {
        const cancelReason = dto.notes?.trim() || 'tanpa alasan';
        const restored: string[] = [];
        // IGDERP-235 (OP3): collect outlet movements for OPEN opname sessions
        const restoreMovements: OpenMovementEntry[] = [];
        for (const part of serviceOrder.partsUsed || []) {
          const restoreWarehouseId = (part as any).warehouseId || (serviceOrder as any).warehouseId;
          if (!restoreWarehouseId) continue;
          // IGDERP-233 (OP1): strict FREEZE — cancel-restore also mutates stock
          await assertNoFreezeOpname(tx, restoreWarehouseId, 'restore service parts');
          const stock = await tx.productStock.findUnique({
            where: {
              productId_warehouseId: { productId: part.productId, warehouseId: restoreWarehouseId },
            },
          });
          if (!stock) continue;
          const before = Number(stock.quantityAvailable);
          const after = before + Number(part.quantity);
          await tx.productStock.update({
            where: {
              productId_warehouseId: { productId: part.productId, warehouseId: restoreWarehouseId },
            },
            data: { quantityAvailable: new Decimal(after) },
          });
          await tx.stockMovement.create({
            data: {
              productId: part.productId,
              warehouseId: restoreWarehouseId,
              movementType: 'IN',
              referenceType: 'SERVICE',
              referenceId: serviceOrderId,
              quantityChange: new Decimal(Number(part.quantity)),
              quantityBefore: new Decimal(before),
              quantityAfter: new Decimal(after),
              batchNumber: (part as any).batchNumber,
              serialNumber: (part as any).serialNumber,
              notes: `Stock returned — service ${(serviceOrder as any).serviceNumber} ${dto.status} (${cancelReason})`,
              createdBy: userId,
            },
          });
          restoreMovements.push({
            warehouseId: restoreWarehouseId,
            productId: part.productId,
            quantityChange: Number(part.quantity),
            movementType: 'ADJUSTMENT',
            referenceType: 'SERVICE',
            referenceId: serviceOrderId,
            createdBy: userId,
          });
          restored.push(`${(part as any).product?.name || part.productId} ×${Number(part.quantity)}`);
        }
        await recordOpenOpnameMovements(tx, restoreMovements);
        if (restored.length > 0) {
          await tx.serviceStatusHistory.create({
            data: {
              serviceOrderId,
              status: dto.status,
              previousStatus: serviceOrder.status,
              notes: `Stok kembali ke gudang (batal: ${cancelReason}): ${restored.join('; ')}`,
              changedBy: userId,
            },
          });
        }
      }

      // Upload photos if provided
      if (dto.photos && dto.photos.length > 0) {
        await Promise.all(
          dto.photos.map((photoUrl) =>
            tx.servicePhoto.create({
              data: {
                serviceOrderId,
                photoUrl,
                photoType: 'repair', // Default type for status update photos
                uploadedBy: userId,
              },
            }),
          ),
        );
      }

      return updated;
    }).then(async (updated) => {
      // IGDERP-138: when Done (serah terima), auto-generate POS No Service faktur from parts
      if (dto.status === 'done') {
        try {
          await this.ensureNoServiceInvoice(serviceOrder, userId);
        } catch (e: any) {
          console.error('[IGDERP-138] No Service invoice generation failed:', e?.message, e);
        }
      }
      if (NOTIFY_STATUS_TRANSITIONS.has(dto.status)) {
        const branchId = updated.branchId ?? serviceOrder.branchId;
        const hsIds = await this.resolveBranchRoleUsers(['HS'], branchId);
        const branchHeadId = (updated as any).branch?.headOfServiceId;
        const csRecipient =
          updated.recipientStaffId ?? serviceOrder.recipientStaffId ?? updated.createdBy ?? serviceOrder.createdBy;
        const recipientUserIds = [
          csRecipient,
          updated.assignedTechnicianId,
          branchHeadId,
          ...hsIds,
        ].filter((id): id is string => typeof id === 'string' && id.length > 0);
        const previousLabel = SERVICE_STATUS_LABELS[serviceOrder.status] ?? serviceOrder.status;
        const newLabel = SERVICE_STATUS_LABELS[dto.status] ?? dto.status;
        const reason = dto.notes?.trim();
        await this.dispatchServiceNotification({
          eventType: 'service.order.status_changed',
          recipientUserIds,
          actorId: userId,
          title: 'Status Order Servis Berubah',
          body: `Order servis ${updated.serviceNumber} berubah dari ${previousLabel} ke ${newLabel}${reason ? ` — ${reason}` : ''}.`,
          actionUrl: `/service/orders/${updated.id}`,
          entityType: 'service_order',
          entityId: updated.id,
          branchId,
          metadata: {
            previousStatus: serviceOrder.status,
            status: dto.status,
            serviceNumber: updated.serviceNumber,
          },
        });
      }
      return updated;
    });
  }

  /**
   * IGDERP-138: ensure a POS No Service faktur exists for the order's parts.
   * Called at status -> done; idempotent (skips if the order already has one).
   */
  private async ensureNoServiceInvoice(serviceOrder: any, userId: string) {
    if (!this.salesTransactionsService) return;
    const parts = serviceOrder.partsUsed || [];
    if (parts.length === 0) return;

    const existing = await this.salesTransactionsService.findByServiceOrderId(
      serviceOrder.id,
    );
    if (existing) return;

    await this.salesTransactionsService.createNoServiceFromParts({
      serviceOrderId: serviceOrder.id,
      branchId: serviceOrder.branchId,
      warehouseId: serviceOrder.warehouseId || null,
      customerId: serviceOrder.customerId || null,
      userId,
      serviceNumber: serviceOrder.serviceNumber,
      parts,
      // IGDERP-387: the faktur carries the same credit term as the SR order.
      paymentTermId: serviceOrder.paymentTermId ?? null,
      paymentTermDays: serviceOrder.paymentTermDays ?? null,
      dueDate: serviceOrder.dueDate ?? null,
    });
  }

  async addParts(serviceOrderId: string, dto: AddPartsDto, userId: string) {
    const serviceOrder = await this.prisma.serviceOrder.findUnique({
      where: { id: serviceOrderId },
      include: {
        branch: true,
      },
    });

    if (!serviceOrder) {
      throw new NotFoundException('Service order not found');
    }

    if (['done', 'cancelled', 'ready-cancel'].includes(serviceOrder.status)) {
      throw new BadRequestException(
        `Cannot add parts to service order with status: ${serviceOrder.status}`,
      );
    }

    // Only internal parts require an active GOOD warehouse + stock.
    // External parts are bought outside so they must not fail when the
    // branch has no warehouse configured.
    const needsInternalWarehouse = dto.parts.some(
      (part) => (part as any).purchaseType !== 'external',
    );
    const warehouse = needsInternalWarehouse
      ? serviceOrder.warehouseId
        ? await this.prisma.warehouse.findUnique({ where: { id: serviceOrder.warehouseId } })
        : await this.prisma.warehouse.findFirst({
            where: {
              outletId: serviceOrder.branchId,
              type: 'GOOD',
              scope: 'OUTLET',
              isActive: true,
            },
            orderBy: { createdAt: 'asc' },
          })
      : null;

    if (
      needsInternalWarehouse &&
      (!warehouse ||
        !warehouse.isActive ||
        warehouse.type !== 'GOOD' ||
        warehouse.scope !== 'OUTLET' ||
        warehouse.outletId !== serviceOrder.branchId)
    ) {
      throw new BadRequestException('An active GOOD warehouse is required for this service order branch');
    }

    return await this.prisma.$transaction(async (tx) => {
      let totalPartsCost = Number(serviceOrder.partsCost);
      let totalPartsPrice = 0;

      // Process each part
      for (const part of dto.parts) {
        // Validate product exists
        const product = await tx.product.findUnique({
          where: { id: part.productId },
        });

        if (!product) {
          throw new NotFoundException(`Product ${part.productId} not found`);
        }

        const purchaseType: 'internal' | 'external' =
          (part as any).purchaseType === 'external' ? 'external' : 'internal';

        let partWarehouseId: string | null = null;
        let stock: any = null;
        let available = 0;

        if (purchaseType === 'internal') {
          if (!warehouse) {
            throw new BadRequestException('An active GOOD warehouse is required for this service order branch');
          }

          // IGDERP-136 round 2: part source gudang (default = order warehouse)
          partWarehouseId = await this.resolvePartWarehouse(
            tx,
            (part as any).warehouseId,
            warehouse.id,
            serviceOrder.branchId,
          );

          // Check stock availability
          stock = await tx.productStock.findUnique({
            where: {
              productId_warehouseId: {
                productId: part.productId,
                warehouseId: partWarehouseId,
              },
            },
          });

          if (!stock) {
            throw new BadRequestException(
              `Product ${product.name} has no stock at branch`,
            );
          }

          available = Number(stock.quantityAvailable);
          if (available < part.quantity) {
            throw new BadRequestException(
              `Insufficient stock for ${product.name}. Available: ${available}, Required: ${part.quantity}`,
            );
          }
        } else if ((part as any).warehouseId) {
          // External parts may optionally record a source warehouse, but
          // never require the branch's default warehouse to exist.
          partWarehouseId = await this.resolvePartWarehouse(
            tx,
            (part as any).warehouseId,
            warehouse?.id ?? '',
            serviceOrder.branchId,
          );
        }

        const quantity = new Decimal(part.quantity);
        const unitCost = new Decimal(part.unitCost);
        const unitPrice = new Decimal(part.unitPrice);
        const totalCost = quantity.mul(unitCost);
        const totalPrice = quantity.mul(unitPrice);

        // Create service parts used record
        await tx.servicePartsUsed.create({
          data: {
            serviceOrderId,
            productId: part.productId,
            purchaseType,
            quantity,
            unitCost,
            unitPrice,
            totalCost,
            totalPrice,
            batchNumber: part.batchNumber,
            serialNumber: part.serialNumber,
            warrantyDays: part.warrantyDays ?? null,
            warehouseId: partWarehouseId,
            notes: part.notes,
          },
        });

        // Deduct from inventory ONLY if purchase type is 'internal'
        if (purchaseType === 'internal') {
          const internalWarehouseId = partWarehouseId as string;
          // IGDERP-233 (OP1): strict FREEZE — internal parts deduct stock
          await assertNoFreezeOpname(tx, internalWarehouseId, 'use service parts');
          const quantityBefore = Number(stock.quantityAvailable);
          const quantityAfter = quantityBefore - part.quantity;

          await tx.productStock.update({
            where: {
              productId_warehouseId: {
                productId: part.productId,
                warehouseId: internalWarehouseId,
              },
            },
            data: {
              quantityAvailable: new Decimal(quantityAfter),
            },
          });

          // Create stock movement ONLY for internal purchases
          await tx.stockMovement.create({
            data: {
              productId: part.productId,
              warehouseId: internalWarehouseId,
              movementType: 'OUT',
              referenceType: 'SERVICE',
              referenceId: serviceOrderId,
              quantityChange: new Decimal(-part.quantity),
              quantityBefore: new Decimal(quantityBefore),
              quantityAfter: new Decimal(quantityAfter),
              batchNumber: part.batchNumber,
              serialNumber: part.serialNumber,
              notes: `Parts used for service ${serviceOrder.serviceNumber} (ID: ${serviceOrderId}) - Internal`,
              createdBy: userId,
            },
          });

          // IGDERP-235 (OP3): capture for OPEN opname sessions on this outlet
          await recordOpenOpnameMovements(tx, [
            {
              warehouseId: internalWarehouseId,
              productId: part.productId,
              quantityChange: -part.quantity,
              movementType: 'ADJUSTMENT',
              referenceType: 'SERVICE',
              referenceId: serviceOrderId,
              createdBy: userId,
            },
          ]);
        }

        totalPartsCost += Number(totalCost);
        totalPartsPrice += Number(totalPrice);
      }

      // Update service order with total parts price (selling price, not cost)
      // partsCost field stores the price charged to customer, not the cost
      const newPartsCost = Number(serviceOrder.partsCost) + totalPartsPrice;
      
      return tx.serviceOrder.update({
        where: { id: serviceOrderId },
        data: {
          partsCost: new Decimal(newPartsCost),
        },
        include: {
          partsUsed: {
            include: {
              product: true,
            },
          },
        },
      });
    });
  }

  async removePart(serviceOrderId: string, partId: string, userId: string) {
    const serviceOrder = await this.prisma.serviceOrder.findUnique({
      where: { id: serviceOrderId },
      include: {
        branch: true,
      },
    });

    if (!serviceOrder) {
      throw new NotFoundException('Service order not found');
    }

    if (['done', 'cancelled', 'ready-cancel'].includes(serviceOrder.status)) {
      throw new BadRequestException(
        `Cannot remove parts from service order with status: ${serviceOrder.status}`,
      );
    }

    const part = await this.prisma.servicePartsUsed.findUnique({
      where: { id: partId },
      include: {
        product: true,
      },
    });

    if (!part) {
      throw new NotFoundException('Service part not found');
    }

    if (part.serviceOrderId !== serviceOrderId) {
      throw new BadRequestException('Part does not belong to this service order');
    }

    const isExternalPart = part.purchaseType === 'external';

    const warehouse = !isExternalPart
      ? serviceOrder.warehouseId
        ? await this.prisma.warehouse.findUnique({ where: { id: serviceOrder.warehouseId } })
        : await this.prisma.warehouse.findFirst({
            where: {
              outletId: serviceOrder.branchId,
              type: 'GOOD',
              scope: 'OUTLET',
              isActive: true,
            },
            orderBy: { createdAt: 'asc' },
          })
      : null;

    if (
      !isExternalPart &&
      (!warehouse ||
        !warehouse.isActive ||
        warehouse.type !== 'GOOD' ||
        warehouse.scope !== 'OUTLET' ||
        warehouse.outletId !== serviceOrder.branchId)
    ) {
      throw new BadRequestException('An active GOOD warehouse is required for this service order branch');
    }

    return await this.prisma.$transaction(async (tx) => {
      let restoreWarehouseId: string | null = null;
      let quantityBefore = 0;
      let quantityAfter = 0;

      if (!isExternalPart) {
        // IGDERP-136 round 2: restore to the part's source gudang (fallback = order warehouse)
        const restoreId: string = (part as any).warehouseId || (warehouse as any).id;
        restoreWarehouseId = restoreId;
        // IGDERP-259: freeze — active SO warehouse cannot transact (incl part removal restore)
        await assertNoFreezeOpname(tx, restoreId, 'restore service parts');
        // Get current stock
        const stock = await tx.productStock.findUnique({
          where: {
            productId_warehouseId: {
              productId: part.productId,
              warehouseId: restoreId,
            },
          },
        });

        if (!stock) {
          throw new BadRequestException('Product stock not found');
        }

        // Restore stock
        quantityBefore = Number(stock.quantityAvailable);
        quantityAfter = quantityBefore + Number(part.quantity);

        await tx.productStock.update({
          where: {
            productId_warehouseId: {
              productId: part.productId,
              warehouseId: restoreId,
            },
          },
          data: {
            quantityAvailable: new Decimal(quantityAfter),
          },
        });

        // Create stock movement for return
        await tx.stockMovement.create({
          data: {
            productId: part.productId,
            warehouseId: restoreId,
            movementType: 'IN',
            referenceType: 'SERVICE',
            referenceId: serviceOrderId,
            quantityChange: new Decimal(Number(part.quantity)),
            quantityBefore: new Decimal(quantityBefore),
            quantityAfter: new Decimal(quantityAfter),
            batchNumber: part.batchNumber,
            serialNumber: part.serialNumber,
            notes: `Part removed from service ${serviceOrder.serviceNumber} (ID: ${serviceOrderId})`,
            createdBy: userId,
          },
        });

        // IGDERP-235 (OP3): capture for OPEN opname sessions on this outlet
        await recordOpenOpnameMovements(tx, [
          {
            warehouseId: restoreId,
            productId: part.productId,
            quantityChange: Number(part.quantity),
            movementType: 'ADJUSTMENT',
            referenceType: 'SERVICE',
            referenceId: serviceOrderId,
            createdBy: userId,
          },
        ]);
      }

      // Delete service part
      await tx.servicePartsUsed.delete({
        where: { id: partId },
      });

      // IGDERP-136 detail round: audit log on timeline (stock IN movement above is the quantity trail)
      await tx.serviceStatusHistory.create({
        data: {
          serviceOrderId,
          status: serviceOrder.status,
          previousStatus: serviceOrder.status,
          notes: isExternalPart
            ? `Hapus Barang: ${part.product?.name || part.productId} ×${Number(part.quantity)} · external (tanpa perubahan stok)`
            : `Hapus Barang: ${part.product?.name || part.productId} ×${Number(part.quantity)} · stok ${restoreWarehouseId === (warehouse as any).id ? (warehouse as any).name : restoreWarehouseId} ${quantityBefore}→${quantityAfter}`,
          changedBy: userId,
        },
      });

      // Recalculate total parts cost
      const remainingParts = await tx.servicePartsUsed.findMany({
        where: { serviceOrderId },
      });

      const newPartsCost = Math.max(
        0,
        remainingParts.reduce(
          (sum, p) => sum + Number(p.totalPrice),
          0,
        ),
      );

      // Update service order
      return tx.serviceOrder.update({
        where: { id: serviceOrderId },
        data: {
          partsCost: new Decimal(newPartsCost),
        },
        include: {
          partsUsed: {
            include: {
              product: true,
            },
          },
        },
      });
    });
  }

  async updateWarranty(
    serviceOrderId: string,
    dto: UpdateOrderWarrantyDto,
    userId: string,
  ) {
    const serviceOrder = await this.prisma.serviceOrder.findUnique({
      where: { id: serviceOrderId },
    });
    if (!serviceOrder) {
      throw new NotFoundException('Service order not found');
    }
    if (['done', 'cancelled', 'ready-cancel'].includes(serviceOrder.status)) {
      throw new BadRequestException(
        `Cannot update warranty for service order with status: ${serviceOrder.status}`,
      );
    }
    const oldWarrantyDays = Number(serviceOrder.warrantyDays ?? 0);
    const newWarrantyDays = Number(dto.warrantyDays);
    const reason = dto.reason?.trim();

    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.serviceOrder.update({
        where: { id: serviceOrderId },
        data: { warrantyDays: newWarrantyDays },
      });
      await tx.serviceStatusHistory.create({
        data: {
          serviceOrderId,
          status: serviceOrder.status,
          previousStatus: serviceOrder.status,
          notes: `Ubah Garansi: ${oldWarrantyDays} -> ${newWarrantyDays} hari${reason ? ` · Alasan: ${reason}` : ''}`,
          changedBy: userId,
        },
      });
      return updated;
    });
  }

  async updatePartWarranty(
    serviceOrderId: string,
    partId: string,
    dto: UpdatePartWarrantyDto,
    userId: string,
  ) {
    const serviceOrder = await this.prisma.serviceOrder.findUnique({
      where: { id: serviceOrderId },
    });
    if (!serviceOrder) {
      throw new NotFoundException('Service order not found');
    }
    if (['done', 'cancelled', 'ready-cancel'].includes(serviceOrder.status)) {
      throw new BadRequestException(
        `Cannot update part warranty for service order with status: ${serviceOrder.status}`,
      );
    }
    const part = await this.prisma.servicePartsUsed.findUnique({
      where: { id: partId },
      include: { product: { select: { name: true } } },
    });
    if (!part) {
      throw new NotFoundException('Service part not found');
    }
    if (part.serviceOrderId !== serviceOrderId) {
      throw new BadRequestException('Part does not belong to this service order');
    }
    const oldWarrantyDays = Number(part.warrantyDays ?? 0);
    const newWarrantyDays = Number(dto.warrantyDays);
    const productName = part.product?.name ? ` (${part.product.name})` : '';

    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.servicePartsUsed.update({
        where: { id: partId },
        data: { warrantyDays: newWarrantyDays },
      });
      await tx.serviceStatusHistory.create({
        data: {
          serviceOrderId,
          status: serviceOrder.status,
          previousStatus: serviceOrder.status,
          notes: `Ubah Garansi Part${productName}: ${oldWarrantyDays} -> ${newWarrantyDays} hari`,
          changedBy: userId,
        },
      });
      return updated;
    });
  }

  async uploadPhotos(serviceOrderId: string, dto: UploadPhotosDto, userId: string) {
    const serviceOrder = await this.prisma.serviceOrder.findUnique({
      where: { id: serviceOrderId },
    });

    if (!serviceOrder) {
      throw new NotFoundException('Service order not found');
    }

    return await this.prisma.$transaction(async (tx) => {
      const photos = await Promise.all(
        dto.photoUrls.map((photoUrl) =>
          tx.servicePhoto.create({
            data: {
              serviceOrderId,
              photoUrl,
              photoType: dto.photoType,
              description: dto.description,
              uploadedBy: userId,
            },
          }),
        ),
      );

      return {
        serviceOrderId,
        photos,
      };
    });
  }

  // IGDERP-136 detail round: direct multipart upload for per-stage documentation.
  // Files land in volume-backed ./uploads/service-photos and are served at /uploads/*.
  async uploadPhotoFiles(
    serviceOrderId: string,
    files: Array<{ originalname: string; mimetype: string; size: number; buffer: Buffer }>,
    photoType: string,
    description: string | undefined,
    userId: string,
  ) {
    const allowedType = ['intake', 'diagnosis', 'repair', 'completed'];
    if (!allowedType.includes(photoType)) {
      throw new BadRequestException('photoType wajib salah satu: ' + allowedType.join(', '));
    }
    const serviceOrder = await this.prisma.serviceOrder.findUnique({ where: { id: serviceOrderId } });
    if (!serviceOrder) {
      throw new NotFoundException('Service order not found');
    }
    if (['done', 'cancelled'].includes(serviceOrder.status) && photoType !== 'completed') {
      throw new BadRequestException('Dokumentasi tahap ini hanya dapat ditambah sebelum serah terima');
    }
    const saved: Array<{ url: string }> = [];
    for (const [i, f] of files.entries()) {
      if (!f.mimetype || !f.mimetype.startsWith('image/')) {
        throw new BadRequestException('File wajib gambar: ' + (f.originalname || `file-${i + 1}`));
      }
      if (f.size > 1024 * 1024) {
        throw new BadRequestException('Maksimal 1MB per foto: ' + (f.originalname || `file-${i + 1}`));
      }
      assertFileMagic(f.buffer, f.mimetype, f.originalname);
      const ext = (extname(f.originalname || '').toLowerCase() || '.jpg').replace(/[^a-z0-9.]/g, '') || '.jpg';
      const name = `${serviceOrderId}-${Date.now()}-${i}${ext}`;
      saved.push({ url: this.storage.save('service-photos', name, f.buffer) });
    }
    return this.prisma.$transaction(async (tx) => {
      const photos = await Promise.all(
        saved.map((s) =>
          tx.servicePhoto.create({
            data: {
              serviceOrderId,
              photoUrl: s.url,
              photoType,
              description,
              uploadedBy: userId,
            },
          }),
        ),
      );
      await tx.serviceStatusHistory.create({
        data: {
          serviceOrderId,
          status: serviceOrder.status,
          previousStatus: serviceOrder.status,
          notes: `Tambah Foto: ${photoType} ×${photos.length}`,
          changedBy: userId,
        },
      });
      return { serviceOrderId, photos };
    });
  }

  async trackService(serviceNumber: string) {
    try {
      const serviceOrder = await this.prisma.serviceOrder.findUnique({
        where: { serviceNumber },
        include: {
          statusHistory: {
            orderBy: { createdAt: 'desc' },
            select: {
              status: true,
              createdAt: true,
              notes: true,
            },
          },
        },
      });

      if (!serviceOrder) {
        throw new NotFoundException(`Service order with number ${serviceNumber} not found`);
      }

    // Return sanitized data for public tracking
    return {
      serviceNumber: serviceOrder.serviceNumber,
      deviceType: serviceOrder.deviceType,
      deviceUnit: serviceOrder.deviceUnit,
      status: serviceOrder.status,
      statusHistory: serviceOrder.statusHistory,
      receivedDate: serviceOrder.receivedDate,
      promisedDate: serviceOrder.promisedDate,
      estimatedCompletion: serviceOrder.promisedDate,
      // DO NOT expose: prices, technician names, internal notes, customer details
    };
    } catch (error) {
      console.error('Error tracking service:', serviceNumber, error);
      throw error;
    }
  }

  // IGDERP-185: reveal lock credential (role-gated by controller) + audit to history
  async revealLock(serviceOrderId: string, userId: string) {
    const serviceOrder = await this.prisma.serviceOrder.findUnique({
      where: { id: serviceOrderId },
    });

    if (!serviceOrder) {
      throw new NotFoundException('Service order not found');
    }

    if (!serviceOrder.devicePassword || serviceOrder.deviceLockType === 'none') {
      return { lockType: 'none' as const, value: null };
    }

    let value: string;
    try {
      value = decryptPassword(serviceOrder.devicePassword);
    } catch (error) {
      throw new BadRequestException('Kunci layar tidak dapat dibuka');
    }

    await this.prisma.serviceStatusHistory.create({
      data: {
        serviceOrderId,
        status: serviceOrder.status,
        previousStatus: serviceOrder.status,
        notes: 'Kunci layar dilihat',
        changedBy: userId,
      },
    });

    return { lockType: serviceOrder.deviceLockType, value };
  }

  private toAmount(value: any): number {
    if (value === null || value === undefined) return 0;
    const n = typeof value === 'number' ? value : Number(value);
    return Number.isFinite(n) ? n : 0;
  }

  private roundAmount(value: number): number {
    return Math.round(value * 100) / 100;
  }

  private getPartsRevenue(order: any): number {
    const fromOrder = this.toAmount(order?.partsCost);
    if (fromOrder > 0) return this.roundAmount(fromOrder);
    const parts = order?.partsUsed || [];
    const total = parts.reduce(
      (sum: number, p: any) =>
        sum +
        (this.toAmount(p.totalPrice) ||
          this.toAmount(p.quantity) * this.toAmount(p.unitPrice)),
      0,
    );
    return this.roundAmount(total);
  }

  private getPartsCogs(order: any): number {
    const parts = order?.partsUsed || [];
    const total = parts.reduce((sum: number, p: any) => {
      const recorded = this.toAmount(p.totalCost);
      const cost =
        recorded > 0
          ? recorded
          : this.toAmount(p.quantity) * this.toAmount(p.unitCost);
      return sum + cost;
    }, 0);
    return this.roundAmount(total);
  }

  private async postServiceDpJournal(
    tx: any,
    order: any,
    amount: number,
    paymentMethod: string,
    userId: string,
    entryDate: Date,
    referenceId: string,
  ) {
    if (!this.journalEntriesService?.postAutoEntry || !this.coaResolverService) {
      return null;
    }
    const debitAmount = this.roundAmount(amount);
    if (debitAmount <= 0) return null;
    const branchId = order.branchId;
    const settlementAccount =
      await this.coaResolverService.resolveSettlementAccount(tx, {
        branchId,
        line: 'SRV',
        paymentMethod,
      });
    const depositAccount = await this.coaResolverService.resolve(
      tx,
      'DEPOSIT_SRV',
      { branchId },
    );
    return this.journalEntriesService.postAutoEntry(tx, {
      entryDate,
      description: `Service DP/payment ${order.serviceNumber || order.id}`,
      referenceType: 'service_dp',
      referenceId,
      createdBy: userId,
      lines: [
        {
          accountId: settlementAccount.id,
          debitAmount,
          creditAmount: 0,
          lineDescription: `Service payment received (${paymentMethod})`,
          branchId,
        },
        {
          accountId: depositAccount.id,
          debitAmount: 0,
          creditAmount: debitAmount,
          lineDescription: `Customer deposit for service ${order.serviceNumber || order.id}`,
          branchId,
        },
      ],
    });
  }

  private async postServiceSettlementJournal(
    tx: any,
    order: any,
    params: {
      receivedNow: number;
      priorDeposit: number;
      arAmount: number;
      paymentMethod: string;
      userId: string;
      entryDate: Date;
      description?: string;
    },
  ) {
    if (!this.journalEntriesService?.postAutoEntry || !this.coaResolverService) {
      return null;
    }
    const branchId = order.branchId;
    const receivedNow = this.roundAmount(params.receivedNow);
    const priorDeposit = this.roundAmount(params.priorDeposit);
    const arAmount = this.roundAmount(params.arAmount);
    const discount = this.roundAmount(this.toAmount(order.discountAmount));
    const tax = this.roundAmount(this.toAmount(order.taxAmount));
    const settlementTotal = this.roundAmount(
      receivedNow + priorDeposit + arAmount,
    );
    if (settlementTotal <= 0 && discount <= 0) return null;

    const lines: Array<{
      accountId: string;
      debitAmount: number;
      creditAmount: number;
      lineDescription: string;
      branchId: string;
    }> = [];

    if (receivedNow > 0) {
      const settlementAccount =
        await this.coaResolverService.resolveSettlementAccount(tx, {
          branchId,
          line: 'SRV',
          paymentMethod: params.paymentMethod,
        });
      lines.push({
        accountId: settlementAccount.id,
        debitAmount: receivedNow,
        creditAmount: 0,
        lineDescription: `Service payment settlement (${params.paymentMethod})`,
        branchId,
      });
    }
    if (priorDeposit > 0) {
      const depositAccount = await this.coaResolverService.resolve(
        tx,
        'DEPOSIT_SRV',
        { branchId },
      );
      lines.push({
        accountId: depositAccount.id,
        debitAmount: priorDeposit,
        creditAmount: 0,
        lineDescription: `Apply service customer deposit ${order.id}`,
        branchId,
      });
    }
    if (arAmount > 0) {
      const arAccount = await this.coaResolverService.resolve(tx, 'AR', {
        branchId,
      });
      lines.push({
        accountId: arAccount.id,
        debitAmount: arAmount,
        creditAmount: 0,
        lineDescription: `Service receivable ${order.id}`,
        branchId,
      });
    }
    if (discount > 0) {
      const discountAccount = await this.coaResolverService.resolve(
        tx,
        'SALES_DISCOUNT',
        { branchId },
      );
      lines.push({
        accountId: discountAccount.id,
        debitAmount: discount,
        creditAmount: 0,
        lineDescription: `Service discount ${order.id}`,
        branchId,
      });
    }

    const grossRevenue = this.roundAmount(
      settlementTotal + discount - tax,
    );
    const partsRevenue = this.roundAmount(
      Math.min(Math.max(this.getPartsRevenue(order), 0), Math.max(grossRevenue, 0)),
    );
    const serviceRevenue = this.roundAmount(grossRevenue - partsRevenue);
    if (serviceRevenue > 0) {
      const serviceRevenueAccount = await this.coaResolverService.resolve(
        tx,
        'SERVICE_REVENUE',
        { branchId },
      );
      lines.push({
        accountId: serviceRevenueAccount.id,
        debitAmount: 0,
        creditAmount: serviceRevenue,
        lineDescription: `Service revenue ${order.id}`,
        branchId,
      });
    }
    if (partsRevenue > 0) {
      const partsRevenueAccount = await this.coaResolverService.resolve(
        tx,
        'SERVICE_PARTS_REVENUE',
        { branchId },
      );
      lines.push({
        accountId: partsRevenueAccount.id,
        debitAmount: 0,
        creditAmount: partsRevenue,
        lineDescription: `Service spareparts revenue ${order.id}`,
        branchId,
      });
    }
    if (tax > 0) {
      const taxAccount = await this.coaResolverService.resolve(tx, 'PPN_OUT', {
        branchId,
      });
      lines.push({
        accountId: taxAccount.id,
        debitAmount: 0,
        creditAmount: tax,
        lineDescription: `Service PPN output ${order.id}`,
        branchId,
      });
    }

    const cogs = this.getPartsCogs(order);
    if (cogs > 0) {
      const cogsAccount = await this.coaResolverService.resolve(tx, 'COGS', {
        branchId,
      });
      const inventoryAccount = await this.coaResolverService.resolve(
        tx,
        'INVENTORY',
        { branchId },
      );
      lines.push(
        {
          accountId: cogsAccount.id,
          debitAmount: cogs,
          creditAmount: 0,
          lineDescription: `COGS service spareparts ${order.id}`,
          branchId,
        },
        {
          accountId: inventoryAccount.id,
          debitAmount: 0,
          creditAmount: cogs,
          lineDescription: `Inventory reduction service spareparts ${order.id}`,
          branchId,
        },
      );
    }

    if (lines.length < 2) return null;
    return this.journalEntriesService.postAutoEntry(tx, {
      entryDate: params.entryDate,
      description:
        params.description ||
        `Service settlement ${order.serviceNumber || order.id}`,
      referenceType: 'service_settlement',
      referenceId: order.id,
      createdBy: params.userId,
      lines,
    });
  }

  async processPayment(serviceOrderId: string, dto: ProcessPaymentDto, userId: string, roleCodes: string[] = []) {
    const serviceOrder = await this.prisma.serviceOrder.findUnique({
      where: { id: serviceOrderId },
      include: {
        branch: true,
        partsUsed: true,
      },
    });

    if (!serviceOrder) {
      throw new NotFoundException('Service order not found');
    }

    if (serviceOrder.paymentStatus === 'paid') {
      throw new BadRequestException('Service order is already paid');
    }

    // IGDERP-387: non-Tunai term records an AR invoice (no cash payment now).
    const term = this.mandatoryRules
      ? await this.mandatoryRules.assertTermChoice(dto.paymentTermId, roleCodes)
      : null;
    if (term && !term.isSystem) {
      if (!serviceOrder.customerId) {
        throw new BadRequestException('Pelanggan wajib diisi untuk termin non-Tunai');
      }
      const invoiceDate = new Date();
      const dueDate = new Date(invoiceDate.getTime() + term.days * 86400000);
      const priorDeposit = Number(serviceOrder.downPayment || 0);
      const totalPrice = Number(serviceOrder.totalPrice || 0);
      const arAmount = Math.max(totalPrice - priorDeposit, 0);
      return await this.prisma.$transaction(async (tx) => {
        const updated = await tx.serviceOrder.update({
          where: { id: serviceOrderId },
          data: {
            paymentTermId: term.id,
            paymentTermDays: term.days,
            dueDate,
            paymentMethod: 'credit',
          },
          include: { branch: true, customer: true, partsUsed: true },
        });
        const journalOrder = {
          ...serviceOrder,
          ...updated,
          paymentMethod: 'credit',
        };
        await this.postServiceSettlementJournal(tx, journalOrder, {
          receivedNow: 0,
          priorDeposit,
          arAmount,
          paymentMethod: 'credit',
          userId,
          entryDate: invoiceDate,
          description: `Service AR settlement ${serviceOrderId}`,
        });
        return updated;
      });
    }

    const totalPrice = Number(serviceOrder.totalPrice || 0);
    if (dto.amount <= 0) {
      throw new BadRequestException('Payment amount must be greater than 0');
    }

    // IGDERP-388d: method comes from the payment_methods master (surface
    // 'service'). Legacy spellings (qris/e_wallet/credit_card/debit_card)
    // normalize to canonical codes; unknown/disabled codes 400 here.
    const method = await resolvePaymentMethodOrThrow(
      this.prisma,
      dto.paymentMethod,
      'service',
    );

    // IGDERP-136 detail round: pelunasan bertahap — DP intake dihitung (downPayment akumulatif)
    const paidBefore = Number(serviceOrder.downPayment || 0);
    const remaining = totalPrice - paidBefore;
    if (dto.amount > remaining) {
      throw new BadRequestException(
        `Payment amount cannot exceed remaining balance ${remaining.toLocaleString('id-ID', { style: 'currency', currency: 'IDR' })}`,
      );
    }
    const businessDate = new Date();

    return await this.prisma.$transaction(async (tx) => {
      // Generate invoice number if not already set
      let invoiceNumber = serviceOrder.invoiceNumber;
      if (!invoiceNumber) {
        invoiceNumber = await this.generateInvoiceNumber(serviceOrder.branchId);
      }

      // Determine payment status from cumulative payment (DP + cicilan)
      const cumulative = paidBefore + dto.amount;
      let paymentStatus: 'pending' | 'partial' | 'paid' = 'paid';
      if (cumulative < totalPrice) {
        paymentStatus = 'partial';
      }

      const updated = await tx.serviceOrder.update({
        where: { id: serviceOrderId },
        data: {
          invoiceNumber,
          downPayment: new Decimal(cumulative),
          paymentStatus,
          paymentMethod: method.code,
          paidAt: paymentStatus === 'paid' ? businessDate : serviceOrder.paidAt,
          internalNotes: serviceOrder.internalNotes
            ? `${serviceOrder.internalNotes}\n\nPayment: ${dto.amount.toLocaleString('id-ID', { style: 'currency', currency: 'IDR' })} via ${method.code}${dto.reference ? ` (Ref: ${dto.reference})` : ''}${dto.notes ? `\nNotes: ${dto.notes}` : ''}`
            : `Payment: ${dto.amount.toLocaleString('id-ID', { style: 'currency', currency: 'IDR' })} via ${method.code}${dto.reference ? ` (Ref: ${dto.reference})` : ''}${dto.notes ? `\nNotes: ${dto.notes}` : ''}`,
        },
        include: {
          branch: true,
          customer: true,
          partsUsed: {
            include: {
              product: true,
            },
          },
        },
      });

      const journalOrder = { ...serviceOrder, ...updated };
      if (paymentStatus === 'paid') {
        await this.postServiceSettlementJournal(tx, journalOrder, {
          receivedNow: dto.amount,
          priorDeposit: paidBefore,
          arAmount: 0,
          paymentMethod: method.code,
          userId,
          entryDate: businessDate,
        });
      } else {
        const paymentId =
          (dto as any).paymentId || `${serviceOrderId}:dp:${cumulative}`;
        await this.postServiceDpJournal(
          tx,
          journalOrder,
          dto.amount,
          method.code,
          userId,
          businessDate,
          paymentId,
        );
      }

      return updated;
    }).then(async (updated) => {
      // IGDERP-171: paid in full at Ready auto-flips to Done FIRST (wipe + warranty +
      // POS faktur creation run inside updateStatus), then the linked faktur is marked paid.
      let finalOrder: any = updated;
      if (updated.paymentStatus === 'paid' && updated.status === 'ready') {
        try {
          finalOrder = await this.updateStatus(
            serviceOrderId,
            {
              status: 'done',
              notes: `Terima pembayaran lunas via ${method.code}`,
              pickedUpBy: dto.pickedUpBy,
            },
            userId,
          );
        } catch (e: any) {
          console.error('[IGDERP-171] Auto-done after payment failed:', e?.message, e);
        }
      }
      // IGDERP-138: parts (POS No Service faktur) paid together at serah terima
      if (finalOrder.paymentStatus === 'paid' && this.salesTransactionsService) {
        try {
          await this.salesTransactionsService.markPaidForServiceOrder(
            serviceOrderId,
            method.code,
            userId,
          );
        } catch (e: any) {
          console.error('[IGDERP-138] Mark POS No Service faktur paid failed:', e?.message, e);
        }
      }
      return finalOrder;
    });
  }

  // IGDERP-171: void a mistaken payment — approver-only (SERVICE_PAYMENT_VOID setting),
  // reopens the order to Ready for correction. Wrong-input record is erased; the
  // history line + internal notes keep the trail. Linked auto-paid POS faktur reopens too.
  async voidPayment(
    serviceOrderId: string,
    dto: VoidPaymentDto,
    approverId: string,
    approverRoles: string[] = [],
  ) {
    const serviceOrder = await this.prisma.serviceOrder.findUnique({
      where: { id: serviceOrderId },
    });

    if (!serviceOrder) {
      throw new NotFoundException('Service order not found');
    }

    if (serviceOrder.status !== 'done' || serviceOrder.paymentStatus !== 'paid') {
      throw new BadRequestException('Hanya pembayaran lunas pada order Done yang dapat di-void');
    }

    if (this.approvalSettingsService) {
      await this.approvalSettingsService.assertApprover(
        'SERVICE_PAYMENT_VOID',
        approverId,
        approverRoles,
      );
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      const reopened = await tx.serviceOrder.update({
        where: { id: serviceOrderId },
        data: {
          status: 'ready',
          paymentStatus: 'pending',
          paidAt: null,
          paymentMethod: null,
          downPayment: new Decimal(0),
        },
      });

      await tx.serviceStatusHistory.create({
        data: {
          serviceOrderId,
          status: 'ready',
          previousStatus: 'done',
          notes: `Void pembayaran: ${dto.reason}`,
          changedBy: approverId,
        },
      });

      return reopened;
    });

    if (this.salesTransactionsService) {
      try {
        await this.salesTransactionsService.reopenForServiceOrder(serviceOrderId);
      } catch (e: any) {
        console.error('[IGDERP-171] Reopen POS faktur failed:', e?.message, e);
      }
    }

    return updated;
  }

  async collectFeedback(serviceOrderId: string, dto: CustomerFeedbackDto) {
    const serviceOrder = await this.prisma.serviceOrder.findUnique({
      where: { id: serviceOrderId },
      include: {
        assignedTechnician: true,
      },
    });

    if (!serviceOrder) {
      throw new NotFoundException('Service order not found');
    }

    if (serviceOrder.status !== 'done') {
      throw new BadRequestException('Feedback can only be collected for completed (done) services');
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      const updated = await tx.serviceOrder.update({
        where: { id: serviceOrderId },
        data: {
          customerRating: dto.rating,
          customerFeedback: dto.feedback,
          feedbackDate: new Date(),
        },
      });

      // Update technician rating (placeholder - would need aggregation)
      // This would typically update a technician performance record

      return updated;
    });

    // Flag for review if rating < 3
    if (dto.rating < 3) {
      const reviewers = await this.resolveBranchRoleUsers(
        ['HS', 'MO'],
        serviceOrder.branchId,
      );
      await this.dispatchServiceNotification({
        eventType: 'service.order.status_changed',
        recipientUserIds: reviewers,
        title: 'Perlu Review: Rating Pelanggan Rendah',
        body: `Order servis ${serviceOrder.serviceNumber} mendapat rating ${dto.rating}/5 dari pelanggan dan perlu ditinjau.`,
        actionUrl: `/service/orders/${serviceOrderId}`,
        entityType: 'service_order',
        entityId: serviceOrderId,
        branchId: serviceOrder.branchId,
        priority: 'high',
        metadata: {
          kind: 'feedback_low_rating',
          rating: dto.rating,
          serviceNumber: serviceOrder.serviceNumber,
        },
      });
    }

    return updated;
  }
}



