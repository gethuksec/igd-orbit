import { Injectable, NotFoundException, BadRequestException } from '@nestjs/common';
import { PrismaService } from '../../shared/services';
import {
  MANDATORY_FIELDS_BY_MENU,
  MANDATORY_MENUS,
} from './mandatory-fields.catalog';
import { ToggleMandatoryRuleDto, UpdateMandatoryRulesDto } from './dto/update-mandatory-rules.dto';

/**
 * IGDERP-329/330 — Mandatory (wajib-isi) rules per role per menu.
 * Reads merge the static field catalog with stored isRequired overrides so
 * roles/menus without rows yet still render the full list (Belum ada aturan).
 * Every switch flip auto-saves via toggle().
 */
@Injectable()
export class MandatoryRulesService {
  constructor(private readonly prisma: PrismaService) {}

  listMenus() {
    return MANDATORY_MENUS.map((m) => ({
      ...m,
      totalFields: (MANDATORY_FIELDS_BY_MENU[m.key] ?? []).length,
    }));
  }

  private assertKnownField(menuKey: string, fieldKey: string) {
    const fields = MANDATORY_FIELDS_BY_MENU[menuKey] ?? [];
    if (!fields.some((f) => f.key === fieldKey)) {
      throw new BadRequestException(`Field '${fieldKey}' tidak dikenal untuk menu '${menuKey}'`);
    }
  }

  private async assertRoleExists(roleId: string) {
    const role = await (this.prisma as any).role.findUnique({
      where: { id: roleId, deletedAt: null },
    });
    if (!role) throw new NotFoundException('Role tidak ditemukan');
    return role;
  }

  async getRules(roleId: string, menuKey: string) {
    const fields = MANDATORY_FIELDS_BY_MENU[menuKey];
    if (!fields) throw new BadRequestException(`Menu '${menuKey}' tidak dikenal`);
    await this.assertRoleExists(roleId);
    const rows: Array<{ fieldKey: string; isRequired: boolean }> = await (
      this.prisma as any
    ).mandatoryRule.findMany({ where: { roleId, menuKey } });
    const byKey = new Map(rows.map((r) => [r.fieldKey, r.isRequired]));
    const items = fields.map((f, i) => ({
      fieldKey: f.key,
      label: f.label,
      sortOrder: i,
      isRequired: byKey.get(f.key) ?? false,
    }));
    return {
      roleId,
      menuKey,
      total: items.length,
      requiredCount: items.filter((i) => i.isRequired).length,
      items,
    };
  }

  async toggle(dto: ToggleMandatoryRuleDto) {
    this.assertKnownField(dto.menuKey, dto.fieldKey);
    await this.assertRoleExists(dto.roleId);
    return (this.prisma as any).mandatoryRule.upsert({
      where: {
        roleId_menuKey_fieldKey: {
          roleId: dto.roleId,
          menuKey: dto.menuKey,
          fieldKey: dto.fieldKey,
        },
      },
      create: {
        roleId: dto.roleId,
        menuKey: dto.menuKey,
        fieldKey: dto.fieldKey,
        isRequired: dto.isRequired,
      },
      update: { isRequired: dto.isRequired },
    });
  }

  async bulkUpdate(dto: UpdateMandatoryRulesDto) {
    await this.assertRoleExists(dto.roleId);
    for (const item of dto.items) this.assertKnownField(dto.menuKey, item.fieldKey);
    const ops = dto.items.map((item) =>
      (this.prisma as any).mandatoryRule.upsert({
        where: {
          roleId_menuKey_fieldKey: {
            roleId: dto.roleId,
            menuKey: dto.menuKey,
            fieldKey: item.fieldKey,
          },
        },
        create: {
          roleId: dto.roleId,
          menuKey: dto.menuKey,
          fieldKey: item.fieldKey,
          isRequired: item.isRequired,
        },
        update: { isRequired: item.isRequired },
      }),
    );
    return (this.prisma as any).$transaction(ops);
  }

  // ════════════════════════════════════════════
  // IGDERP-334 — enforcement (capabilities model)
  // ON = role has the capability (data field required when set);
  // OFF = input locked at default (hook ignores it).
  // Roles with zero rows for the menu are "not configured" → legacy
  // behavior (no capability checks) so deploy day breaks nothing.
  // SUPERADMIN bypasses the hook and uses legacy behavior in FE.
  // ════════════════════════════════════════════

  async resolveForRequest(
    roleCodes: string[],
    menuKey: string,
  ): Promise<{ menuKey: string; configured: boolean; legacy: boolean; caps: Record<string, boolean> }> {
    const fields = MANDATORY_FIELDS_BY_MENU[menuKey] ?? [];
    const caps: Record<string, boolean> = Object.fromEntries(fields.map((f) => [f.key, false]));
    const codes = (roleCodes ?? []).filter(Boolean);
    if (codes.includes('SUPERADMIN')) {
      return { menuKey, configured: false, legacy: true, caps };
    }
    if (codes.length === 0 || fields.length === 0) {
      return { menuKey, configured: false, legacy: false, caps };
    }
    const roles: Array<{ id: string }> = await (this.prisma as any).role.findMany({
      where: { code: { in: codes } },
      select: { id: true },
    });
    if (roles.length === 0) {
      return { menuKey, configured: false, legacy: false, caps };
    }
    const rows: Array<{ fieldKey: string; isRequired: boolean }> = await (
      this.prisma as any
    ).mandatoryRule.findMany({
      where: { roleId: { in: roles.map((r) => r.id) }, menuKey },
    });
    for (const row of rows) {
      if (row.fieldKey in caps && row.isRequired) caps[row.fieldKey] = true;
    }
    return { menuKey, configured: rows.length > 0, legacy: false, caps };
  }

  /**
   * Enforce the resolved capability set against a POS/sales create payload.
   * ON + missing → 400 naming the field. OFF + non-default value sent →
   * 400 for fields with no server-side default (diskon, catatan, non-Tunai).
   * Fields with server defaults (gudang, termin, tanggal, pelanggan, sales,
   * tipe, jumlah, harga) are simply not validated when OFF — FE locks them.
   */
  assertPosCapabilities(
    dto: {
      branchId?: string;
      warehouseId?: string;
      paymentTermId?: string;
      customerId?: string;
      salesPersonId?: string;
      customerTypeId?: string;
      items?: Array<{ quantity?: number; unitPrice?: number; discountAmount?: number }>;
      discountAmount?: number;
      discountPercentage?: number;
      internalNotes?: string;
      keterangan?: string;
      receiptNotes?: string;
      payment?: { method?: string; amount?: number } | null;
      invoiceDate?: string;
      dueDate?: string;
      isShipped?: boolean;
      expeditionId?: string;
      shippingCost?: number;
      trackingNumber?: string;
      shippingAddress?: string;
      shippingBearer?: string;
      isTransferOutlet?: boolean;
      targetWarehouseId?: string;
      status?: string;
    },
    caps: Record<string, boolean>,
    opts?: { completed?: boolean },
  ): void {
    const on = (k: string) => caps[k] === true;
    const empty = (v: unknown) =>
      v === undefined || v === null || (typeof v === 'string' && v.trim() === '');
    const need = (k: string, v: unknown, label: string) => {
      if (on(k) && empty(v)) {
        throw new BadRequestException(`${label} wajib diisi untuk peran ini`);
      }
    };
    need('outlet', dto.branchId, 'Outlet');
    need('gudang', dto.warehouseId, 'Gudang');
    need('termin', dto.paymentTermId, 'Termin');
    need('tanggal_faktur', dto.invoiceDate, 'Tanggal faktur');
    need('tanggal_jatuh_tempo', dto.dueDate, 'Tanggal jatuh tempo');
    need('pelanggan', dto.customerId, 'Pelanggan');
    need('sales', dto.salesPersonId, 'Sales');
    need('tipe_pelanggan', dto.customerTypeId, 'Tipe pelanggan');
    if (on('daftar_barang') && (!dto.items || dto.items.length === 0)) {
      throw new BadRequestException('Daftar barang wajib diisi untuk peran ini');
    }
    if (on('jumlah') && (dto.items ?? []).some((i) => (i.quantity ?? 0) < 1)) {
      throw new BadRequestException('Jumlah wajib diisi (minimal 1) untuk peran ini');
    }
    if (
      on('harga') &&
      (dto.items ?? []).some((i) => i.unitPrice === undefined || i.unitPrice === null)
    ) {
      throw new BadRequestException('Harga wajib diisi untuk peran ini');
    }
    if (!on('diskon') && ((dto.discountAmount ?? 0) > 0 || (dto.discountPercentage ?? 0) > 0)) {
      throw new BadRequestException('Diskon tidak diizinkan untuk peran ini');
    }
    const internalNotes = dto.internalNotes ?? dto.keterangan;
    if (!on('catatan_internal') && !empty(internalNotes)) {
      throw new BadRequestException('Catatan internal tidak diizinkan untuk peran ini');
    }
    if (!on('catatan_struk') && !empty(dto.receiptNotes)) {
      throw new BadRequestException('Catatan struk tidak diizinkan untuk peran ini');
    }
    if (
      !on('pengiriman') &&
      (dto.isShipped === true ||
        !empty(dto.expeditionId) ||
        (dto.shippingCost ?? 0) > 0 ||
        !empty(dto.trackingNumber) ||
        !empty(dto.shippingAddress) ||
        !empty(dto.shippingBearer))
    ) {
      throw new BadRequestException('Pengiriman tidak diizinkan untuk peran ini');
    }
    if (
      !on('transfer_outlet') &&
      (dto.isTransferOutlet === true || !empty(dto.targetWarehouseId))
    ) {
      throw new BadRequestException(
        'Transfer Outlet tidak diizinkan untuk peran ini',
      );
    }
    if (!on('draf') && dto.status === 'draft') {
      throw new BadRequestException('Simpan draf tidak diizinkan untuk peran ini');
    }
    if (
      !on('metode_bayar') &&
      opts?.completed &&
      dto.payment &&
      (dto.payment.method ?? '') !== 'cash'
    ) {
      throw new BadRequestException('Metode pembayaran dikunci Tunai untuk peran ini');
    }
  }

  /**
   * Strictly opt-in transfer_outlet gate: unconfigured roles are denied
   * unless SUPERADMIN or legacy resolution applies.
   */
  assertTransferOutletCapability(
    dto: { isTransferOutlet?: boolean; targetWarehouseId?: string },
    resolved: { legacy: boolean; caps: Record<string, boolean> },
    roleCodes: string[] = [],
  ): void {
    const empty = (v: unknown) =>
      v === undefined || v === null || (typeof v === 'string' && v.trim() === '');
    if (dto.isTransferOutlet !== true && empty(dto.targetWarehouseId)) return;
    if (roleCodes.includes('SUPERADMIN') || resolved.legacy === true) return;
    if (resolved.caps?.transfer_outlet !== true) {
      throw new BadRequestException(
        'Transfer Outlet tidak diizinkan untuk peran ini',
      );
    }
  }

  /**
   * IGDERP-387: gate a term choice for the caller's roles.
   * System terms (Tunai) are always allowed; SUPERADMIN/OWNER bypass.
   * Any other term needs a row in payment_term_roles for one of the
   * caller's roles — the term master is the single source of truth
   * (no per-menu switch). Returns the term so callers can derive
   * the due date from its days.
   */
  async assertTermChoice(
    paymentTermId: string | null | undefined,
    roleCodes: string[],
  ): Promise<{
    id: string;
    code: string;
    name: string;
    days: number;
    isSystem: boolean;
  } | null> {
    if (!paymentTermId) return null;

    const term = await (this.prisma as any).paymentTerm.findFirst({
      where: { id: paymentTermId, deletedAt: null },
      select: { id: true, code: true, name: true, days: true, isSystem: true },
    });
    if (!term) {
      throw new BadRequestException('Termin tidak ditemukan');
    }
    if (term.isSystem || (roleCodes ?? []).includes('SUPERADMIN') || (roleCodes ?? []).includes('OWNER')) {
      return term;
    }

    const roles = (roleCodes ?? []).length
      ? await (this.prisma as any).role.findMany({
          where: { code: { in: roleCodes.filter(Boolean) } },
          select: { id: true },
        })
      : [];
    const allowed = roles.length
      ? await (this.prisma as any).paymentTermRole.count({
          where: {
            paymentTermId: term.id,
            roleId: { in: roles.map((role: any) => role.id) },
          },
        })
      : 0;
    if (!allowed) {
      throw new BadRequestException(`Termin ${term.name} tidak tersedia untuk peran ini`);
    }
    return term;
  }
}
