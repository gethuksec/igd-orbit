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
    const role = await (this.prisma as any).role.findUnique({ where: { id: roleId } });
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
}
