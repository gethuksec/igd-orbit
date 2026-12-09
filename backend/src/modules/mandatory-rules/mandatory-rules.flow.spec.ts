import { MandatoryRulesService } from './mandatory-rules.service';
import { POS_REQUIRED_DEFAULTS } from './mandatory-fields.catalog';

/**
 * IGDERP-329/330 — Mandatory rules flow (in-memory Prisma double).
 * Proves the end-to-end service behavior the locked mock needs:
 * empty role renders the full 29-row catalog, four switch flips land,
 * requiredCount tracks them, other roles stay empty.
 */
describe('MandatoryRules flow (IGDERP-329/330)', () => {
  const CR = 'role-cr';
  const SE = 'role-se';

  function memoryPrisma() {
    const store = new Map<string, boolean>(); // `${roleId}|${menuKey}|${fieldKey}` -> isRequired
    return {
      role: {
        findUnique: jest.fn(async ({ where }: any) =>
          where.id === CR || where.id === SE ? { id: where.id } : null,
        ),
      },
      mandatoryRule: {
        findMany: jest.fn(async ({ where }: any) =>
          [...store.entries()]
            .filter(([k]) => k.startsWith(`${where.roleId}|${where.menuKey}|`))
            .map(([k, isRequired]) => ({ fieldKey: k.split('|')[2], isRequired })),
        ),
        upsert: jest.fn(async ({ where, create, update }: any) => {
          const w = where.roleId_menuKey_fieldKey;
          const key = `${w.roleId}|${w.menuKey}|${w.fieldKey}`;
          const isRequired = store.has(key) ? update.isRequired : create.isRequired;
          store.set(key, isRequired);
          return { id: key, roleId: w.roleId, ...create, isRequired };
        }),
      },
      $transaction: jest.fn(async (ops: any[]) => Promise.all(ops)),
    };
  }

  it('CR starts empty, four flips land, SE stays empty', async () => {
    const service = new MandatoryRulesService(memoryPrisma() as any);

    const before = await service.getRules(CR, 'pos');
    expect(before.total).toBe(29);
    expect(before.requiredCount).toBe(0);

    for (const fieldKey of POS_REQUIRED_DEFAULTS) {
      await service.toggle({ roleId: CR, menuKey: 'pos', fieldKey, isRequired: true });
    }

    const after = await service.getRules(CR, 'pos');
    expect(after.requiredCount).toBe(4);
    expect(after.items.filter((i) => i.isRequired).map((i) => i.fieldKey).sort()).toEqual(
      [...POS_REQUIRED_DEFAULTS].sort(),
    );

    const se = await service.getRules(SE, 'pos');
    expect(se.requiredCount).toBe(0);
    expect(se.total).toBe(29);
  });

  it('unflipping a switch clears required', async () => {
    const service = new MandatoryRulesService(memoryPrisma() as any);
    await service.toggle({ roleId: CR, menuKey: 'pos', fieldKey: 'pelanggan', isRequired: true });
    await service.toggle({ roleId: CR, menuKey: 'pos', fieldKey: 'pelanggan', isRequired: false });
    const res = await service.getRules(CR, 'pos');
    expect(res.requiredCount).toBe(0);
  });
});
