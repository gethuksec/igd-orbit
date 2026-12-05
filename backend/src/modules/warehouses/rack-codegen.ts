import { Decimal } from '@prisma/client/runtime/library';

/**
 * Rack codegen helpers (IGDERP-324 R1, good-stock only).
 * Pure-ish functions over a Prisma transaction client — used by GR approve
 * (auto-create + FIFO-fill). R2 (IGDERP-326) adds the -B bad-stock path.
 *
 * Code format: KATEGORI(3)+GRADE(1)+5-digit sequence, e.g. ACCA00001.
 * KATEGORI(3) = frozen Category.rackPrefix (first-3 alpha of name, fallback
 * scan on collision, pad X when short, admin-overridable, never recomputed
 * on rename). GRADE(1) = first alpha char of ProductGrade.name, falling
 * back to the product free-text `grade` column (import template), then X.
 * Sequence is per-(warehouseId, prefix), min-width 5, grows naturally
 * (ACCA100000 allowed — no cap).
 */

export const DEFAULT_RACK_CAPACITY = 30;
export const RACK_CODE_SEQUENCE_MIN_WIDTH = 5;
export const RACK_BAD_SUFFIX = '-B';
export const RACK_MARKETPLACE_SUFFIX = '-M';

/** Avalon side: good (plain codes), bad (-B), marketplace (-M). IGDERP-340. */
export type RackSide = 'good' | 'bad' | 'marketplace';

export function rackSideSuffix(side: RackSide): '' | '-B' | '-M' {
  return side === 'bad' ? RACK_BAD_SUFFIX : side === 'marketplace' ? RACK_MARKETPLACE_SUFFIX : '';
}

/** Classify an avalon code by its suffix (-B → bad, -M → marketplace, else good). */
export function rackSideOfCode(code: string | null | undefined): RackSide {
  const c = String(code ?? '');
  if (c.endsWith(RACK_BAD_SUFFIX)) return 'bad';
  if (c.endsWith(RACK_MARKETPLACE_SUFFIX)) return 'marketplace';
  return 'good';
}

/**
 * Side matcher (IGDERP-340): bad matches -B only; good matches plain codes
 * in non-marketplace warehouses; marketplace matches -M plus legacy plain
 * codes (pre -M-suffix rows already placed in the marketplace warehouse are
 * marketplace stock and must keep filling/draining, never strand).
 */
export function codeMatchesSide(code: string | null | undefined, side: RackSide, warehouseIsMarketplace: boolean): boolean {
  const s = rackSideOfCode(code);
  if (side === 'bad') return s === 'bad';
  if (side === 'marketplace') return s !== 'bad';
  return s === 'good' && !warehouseIsMarketplace;
}

/**
 * Physical rack (IGDERP-342): fixed avalon slots per physical Rak, and the
 * 4-digit zero-padded per-warehouse counter width (RAK-G0001).
 */
export const PHYSICAL_RACK_SLOTS = 7;
export const PHYSICAL_RACK_CODE_WIDTH = 4;

/**
 * Global default capacity for new racks (IGDERP-324 R3/R4, Rak tab Simpan).
 * Reads the single rack_settings row; falls back to 30 pre-migration or
 * when the row is missing/invalid. Existing racks keep their own capacity.
 */
export async function rackDefaultCapacity(tx: {
  rackSetting?: { findUnique: (args: any) => Promise<{ defaultCapacity: number } | null> };
}): Promise<number> {
  try {
    const row = await tx.rackSetting?.findUnique({ where: { id: 'global' } });
    const v = Number(row?.defaultCapacity);
    if (Number.isInteger(v) && v >= 1 && v <= 500) return v;
  } catch {
    // Pre-migration (no rack_settings table) — fall through to the default.
  }
  return DEFAULT_RACK_CAPACITY;
}

/** Minimal tx surface used by the helpers (keeps specs mock-light). */
export interface RackTx {
  rack: {
    findMany: (args: any) => Promise<any[]>;
    create: (args: any) => Promise<any>;
    update: (args: any) => Promise<any>;
  };
  rackStock: {
    findUnique: (args: any) => Promise<any | null>;
    findMany?: (args: any) => Promise<any[]>;
    create: (args: any) => Promise<any>;
    update: (args: any) => Promise<any>;
    delete?: (args: any) => Promise<any>;
  };
  category: { findUnique: (args: any) => Promise<{ rackPrefix: string | null; name: string } | null> };
  productGrade: { findUnique: (args: any) => Promise<{ name: string; code: string } | null> };
  /**
   * Physical-rack delegate (IGDERP-342). Optional so pre-migration callers
   * and legacy specs without the table degrade to link-less placement.
   */
  physicalRack?: {
    findMany: (args: any) => Promise<any[]>;
    create: (args: any) => Promise<any>;
    update: (args: any) => Promise<any>;
  };
}

export interface RackProductRef {
  productId: string;
  categoryId: string | null;
  gradeText: string | null;
  gradeId: string | null;
}

/** Keep A-Z only, uppercased. */
function alphaOnly(value: string | null | undefined): string {
  return (value ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toUpperCase()
    .replace(/[^A-Z]/g, '');
}

/** First 3 alpha chars of a category name, padded with X (HP → HPX). */
export function prefixFromCategoryName(name: string | null | undefined): string {
  return (alphaOnly(name) + 'XXX').slice(0, 3);
}

/**
 * Suggest a frozen rack prefix for a category name given taken prefixes.
 * Primary = first 3 alpha. On collision, keep the 1st letter and scan the
 * name left-to-right for the next 2 letters forming an unused combo (stays
 * in name order, stays readable: ACC taken → ACE, then AES, …).
 * Throws when the name cannot yield a free combo (admin must override).
 */
export function suggestRackPrefix(
  name: string | null | undefined,
  taken: Set<string> | string[],
): string {
  const takenSet = taken instanceof Set ? taken : new Set(taken);
  const norm = alphaOnly(name);
  const primary = (norm + 'XXX').slice(0, 3);
  if (!takenSet.has(primary)) return primary;
  for (let i = 1; i < norm.length; i++) {
    for (let j = i + 1; j < norm.length; j++) {
      const cand = norm[0] + norm[i] + norm[j];
      if (!takenSet.has(cand)) return cand;
    }
  }
  throw new Error(`Cannot suggest rack prefix for "${name ?? ''}" — all combos taken, set rackPrefix manually`);
}

/** First alphanumeric char uppercased; X when nothing usable. */
export function gradeLetter(gradeDisplay: string | null | undefined): string {
  const clean = (gradeDisplay ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  return clean ? clean[0] : 'X';
}

/** Full 4-char prefix: frozen KAT(3) + GRADE(1). */
export function rackPrefix(prefix3: string | null | undefined, gradeDisplay: string | null | undefined): string {
  return `${prefix3 ?? 'XXX'}${gradeLetter(gradeDisplay)}`;
}

export function rackCodeForSequence(prefix: string, sequence: number, isBad = false, side?: RackSide): string {
  const s: RackSide = side ?? (isBad ? 'bad' : 'good');
  const seq = String(sequence).padStart(RACK_CODE_SEQUENCE_MIN_WIDTH, '0');
  return `${prefix}${seq}${rackSideSuffix(s)}`;
}

const SEQUENCE_RE = /(\d{5,})(-[BM])?$/;

/** Highest numeric sequence among existing codes with this prefix (0 = none). */
export function maxSequenceForPrefix(codes: string[], prefix?: string, isBad?: boolean, side?: RackSide): number {
  const s: RackSide = side ?? (isBad === true ? 'bad' : isBad === false ? 'good' : 'good');
  // Marketplace counts -M plus legacy plain codes (same unique counter space).
  const warehouseIsMarketplace = s === 'marketplace';
  let max = 0;
  for (const code of codes) {
    if (prefix && !code.startsWith(prefix)) continue;
    if (isBad !== undefined || side !== undefined) {
      if (!codeMatchesSide(code, s, warehouseIsMarketplace)) continue;
    }
    const m = SEQUENCE_RE.exec(code);
    if (m) {
      const n = parseInt(m[1], 10);
      if (Number.isFinite(n) && n > max) max = n;
    }
  }
  return max;
}

export interface ResolvedRackProduct {
  categoryId: string | null;
  prefix3: string | null;
  gradeDisplay: string | null;
  productGradeId: string | null;
}

/**
 * Resolve frozen prefix + grade display for codegen. Free-text `grade`
 * wins when populated (import template); ProductGrade.name is the fallback
 * (and the source of truth post-IGDERP-333). Category.rackPrefix is used as
 * stored; when missing (pre-backfill row), derive from the category name.
 * Never throws — degrades to XXX/X prefixes instead of breaking approval.
 */
export async function resolveRackProduct(
  tx: RackTx,
  product: RackProductRef,
  cache: Map<string, ResolvedRackProduct>,
): Promise<ResolvedRackProduct> {
  const cached = cache.get(product.productId);
  if (cached) return cached;
  const resolved: ResolvedRackProduct = {
    categoryId: product.categoryId,
    prefix3: null,
    gradeDisplay: (product.gradeText ?? '').trim() || null,
    productGradeId: product.gradeId,
  };
  try {
    if (product.categoryId) {
      const category = await tx.category.findUnique({ where: { id: product.categoryId } });
      resolved.prefix3 = category?.rackPrefix ?? prefixFromCategoryName(category?.name ?? null);
    }
    if (!resolved.gradeDisplay && product.gradeId) {
      const grade = await tx.productGrade.findUnique({ where: { id: product.gradeId } });
      resolved.gradeDisplay = grade?.name ?? grade?.code ?? null;
    }
  } catch {
    // Pre-migration tables or lookup failure — keep nulls, prefix degrades.
  }
  cache.set(product.productId, resolved);
  return resolved;
}

export interface RackWarehouseDescriptor {
  type?: string | null;
  isMarketplace?: boolean | null;
}

/** Physical-rack letter for a warehouse: marketplace M, bad-stock B, else G. */
export function physicalRackLetter(warehouse?: RackWarehouseDescriptor | null): string {
  if (warehouse?.isMarketplace === true) return 'M';
  return String(warehouse?.type ?? 'GOOD').toUpperCase() === 'BAD' ? 'B' : 'G';
}

/** Physical-rack code: RAK-{letter}+4-digit seq (RAK-G0001). */
export function physicalRackCodeForSequence(letter: string, seq: number): string {
  return `RAK-${letter}${String(seq).padStart(PHYSICAL_RACK_CODE_WIDTH, '0')}`;
}

const PHYSICAL_RACK_CODE_RE = /^RAK-([GBM])(\d{4,})$/;

/** Highest physical-rack seq among RAK- codes (0 = none). Filters by letter when given. */
export function maxPhysicalRackSequence(codes: string[], letter?: string): number {
  let max = 0;
  for (const code of codes) {
    const m = PHYSICAL_RACK_CODE_RE.exec(code);
    if (!m) continue;
    if (letter && m[1] !== letter) continue;
    const n = parseInt(m[2], 10);
    if (Number.isFinite(n) && n > max) max = n;
  }
  return max;
}

/**
 * Find the earliest physical rack with a free avalon slot, auto-creating the
 * next RAK-{letter} row when all are full (or none exist yet).
 * Returns the physical rack id, or null when the delegate is unavailable
 * (legacy specs / pre-migration) — callers then place link-less.
 */
export async function ensurePhysicalRackSlot(
  tx: RackTx,
  warehouseId: string,
  letter: string,
): Promise<string | null> {
  const pr = tx.physicalRack;
  if (!pr) return null;
  try {
    const rows = await pr.findMany({
      where: { warehouseId, letter },
      orderBy: { seq: 'asc' },
    });
    const open = (rows as any[]).find(
      (r) => Number(r.slotUsed ?? 0) < (Number(r.slotCapacity ?? PHYSICAL_RACK_SLOTS) || PHYSICAL_RACK_SLOTS),
    );
    if (open) return open.id;
    const maxSeq = (rows as any[]).reduce((m: number, r: any) => Math.max(m, Number(r.seq ?? 0)), 0);
    const created = await pr.create({
      data: {
        code: physicalRackCodeForSequence(letter, maxSeq + 1),
        warehouseId,
        letter,
        seq: maxSeq + 1,
        slotCapacity: PHYSICAL_RACK_SLOTS,
        slotUsed: 0,
      },
    });
    return created.id;
  } catch {
    return null;
  }
}

export interface PlaceIntoRacksOptions {
  warehouseId: string;
  product: RackProductRef;
  /** Resolved display names (skips lookups when provided, e.g. in specs). */
  resolved?: ResolvedRackProduct;
  /** Warehouse descriptor for the physical-rack letter (M/B/G). */
  warehouse?: RackWarehouseDescriptor | null;
  quantity: number;
  capacity: number;
  /** Bad-stock path (IGDERP-326): -B suffixed codes, independent counters. */
  isBad?: boolean;
  /** Marketplace path (IGDERP-340): -M suffixed codes; derived from
   * `warehouse.isMarketplace` when not passed explicitly. */
  isMarketplace?: boolean;
  cache?: Map<string, ResolvedRackProduct>;
}

/**
 * Fill existing racks with free space (lowest code first), auto-creating new
 * ones at `capacity` pcs each until `quantity` is fully placed.
 * Rack rows carry prefix/seq/category/grade links; per-product quantities
 * live in rack_stocks (upserted per rack+product). Every auto-created avalon
 * is linked into a physical Rak slot (IGDERP-342, earliest open RAK- row,
 * auto-created when full); tandai-penuh (isMarkedFull) avalons are skipped.
 * Same-SKU consolidation (IGDERP-343): the fill pass only touches pure
 * single-SKU avalons (or empty ones, which stay pure); when stock remains,
 * X is evacuated out of mixed avalons into the new avalon(s), so mixed rows
 * resolve back to pure rows. Locked example: A = sku1-20 + sku2-10, inbound
 * sku2-5 → A = sku1-20, B = sku2-15.
 * Enhancement-only: callers wrap in try/catch so a missing table/column
 * pre-migration degrades to legacy stock-only behavior.
 */
export async function placeIntoRacks(tx: RackTx, opts: PlaceIntoRacksOptions): Promise<void> {
  let remaining = Number(opts.quantity);
  if (!Number.isFinite(remaining) || remaining <= 0) return;
  const cache = opts.cache ?? new Map<string, ResolvedRackProduct>();
  const resolved =
    opts.resolved ?? (await resolveRackProduct(tx, opts.product, cache));
  const prefix = rackPrefix(resolved.prefix3 ?? 'XXX', resolved.gradeDisplay);
  const capacity = Number(opts.capacity) > 0 ? Math.floor(Number(opts.capacity)) : DEFAULT_RACK_CAPACITY;
  const isBad = opts.isBad === true;
  // IGDERP-340: marketplace side wins over good when the warehouse is flagged
  // (explicit flag or the passed warehouse descriptor). Bad keeps precedence.
  const warehouseIsMarketplace = opts.isMarketplace === true || opts.warehouse?.isMarketplace === true;
  const side: RackSide = isBad ? 'bad' : warehouseIsMarketplace ? 'marketplace' : 'good';
  const letter = side === 'bad' ? 'B' : side === 'marketplace' ? 'M' : physicalRackLetter(opts.warehouse);
  const matchesSide = (code: string) => codeMatchesSide(code, side, warehouseIsMarketplace);

  // Existing racks for this prefix on the right side, lowest code first.
  const existing = (
    await tx.rack.findMany({
      where: { warehouseId: opts.warehouseId, prefix },
      orderBy: { code: 'asc' },
    })
  ).filter((r: any) => matchesSide(r.code));

  // Stock map for purity checks (IGDERP-343): rackId → productIds with qty > 0.
  // Null when the delegate is missing (legacy specs) → legacy fill-all behavior.
  const productId = opts.product.productId;
  let stockMap: Record<string, string[]> | null = null;
  try {
    const finder = (tx.rackStock as any)?.findMany;
    if (typeof finder === 'function' && existing.length > 0) {
      stockMap = {};
      const rows = (await finder({ where: { rackId: { in: existing.map((r: any) => r.id) } } })) ?? [];
      for (const row of rows as any[]) {
        if (Number(row?.quantity ?? 0) <= 0) continue;
        const key = String(row?.rackId ?? '');
        if (!key) continue;
        (stockMap[key] ??= []).push(String(row?.productId ?? ''));
      }
    }
  } catch {
    stockMap = null;
  }
  // Pure = holds at most this SKU (empty rows stay pure when filled with X).
  // Legacy (null map) treats every rack as pure.
  const purityOf = (rack: any): 'pure-hit' | 'pure-empty' | 'mixed' | 'other' => {
    if (!stockMap) return 'pure-hit';
    const ids = stockMap[String(rack.id)] ?? [];
    if (ids.length === 0) return 'pure-empty';
    if (ids.length === 1 && ids[0] === productId) return 'pure-hit';
    if (ids.includes(productId)) return 'mixed';
    return 'other';
  };

  for (const rack of existing) {
    if (remaining <= 0) break;
    // Tandai-penuh avalons are blocked for the next intake (IGDERP-342).
    if ((rack as any).isMarkedFull === true) continue;
    // Same-SKU priority (IGDERP-343): only pure-X (or empty) avalons are
    // filled; mixed avalons are consolidation sources, handled below.
    const purity = purityOf(rack);
    if (purity !== 'pure-hit' && purity !== 'pure-empty') continue;
    const filled = Number(rack.quantity ?? 0);
    const free = capacity - filled;
    if (free <= 0) continue;
    const put = Math.min(free, remaining);
    await tx.rack.update({
      where: { id: rack.id },
      data: { quantity: new Decimal(filled + put) },
    });
    const prev = await tx.rackStock.findUnique({
      where: { rackId_productId: { rackId: rack.id, productId: opts.product.productId } },
    });
    if (prev) {
      await tx.rackStock.update({
        where: { id: prev.id },
        data: { quantity: new Decimal(Number(prev.quantity) + put) },
      });
    } else {
      await tx.rackStock.create({
        data: { rackId: rack.id, productId: opts.product.productId, quantity: new Decimal(put) },
      });
    }
    remaining -= put;
  }

  // Same-SKU consolidation (IGDERP-343): when stock remains, evacuate X out
  // of mixed avalons (oldest first) so the pending total lands in new pure
  // avalon(s) and the sources resolve back to pure rows. Marked-full avalons
  // are never touched automatically (manual arrangement is preserved).
  if (remaining > 0 && stockMap) {
    for (const rack of existing) {
      if (purityOf(rack) !== 'mixed') continue;
      if ((rack as any).isMarkedFull === true) continue;
      const row = await tx.rackStock.findUnique({
        where: { rackId_productId: { rackId: rack.id, productId } },
      });
      const have = Number(row?.quantity ?? 0);
      if (!row || have <= 0) continue;
      if (tx.rackStock.delete) {
        await tx.rackStock.delete({ where: { id: row.id } });
      } else {
        await tx.rackStock.update({ where: { id: row.id }, data: { quantity: new Decimal(0) } });
      }
      const before = Number(rack.quantity ?? 0);
      await tx.rack.update({
        where: { id: rack.id },
        data: { quantity: new Decimal(before - have) },
      });
      rack.quantity = before - have;
      remaining += have;
    }
  }

  // Auto-create new racks until everything is placed.
  let guard = 0;
  while (remaining > 0) {
    if (++guard > 1000) throw new Error('placeIntoRacks: runaway loop guard');
    const seq = maxSequenceForPrefix(
      (
        await tx.rack.findMany({
          where: { warehouseId: opts.warehouseId, prefix },
          select: { code: true },
          orderBy: { code: 'desc' },
          take: 50,
        })
      ).map((r: any) => r.code),
      prefix,
      isBad,
      side,
    );
    const code = rackCodeForSequence(prefix, seq + 1, isBad, side);
    let rack: any;
    try {
      const physicalRackId = await ensurePhysicalRackSlot(tx, opts.warehouseId, letter);
      rack = await tx.rack.create({
        data: {
          code,
          warehouseId: opts.warehouseId,
          categoryId: resolved.categoryId,
          productGradeId: resolved.productGradeId,
          prefix,
          seq: seq + 1,
          capacity,
          quantity: new Decimal(0),
          ...(physicalRackId ? { physicalRackId } : {}),
        },
      });
      if (physicalRackId && tx.physicalRack) {
        try {
          await tx.physicalRack.update({
            where: { id: physicalRackId },
            data: { slotUsed: { increment: 1 } },
          });
        } catch {
          // Slot accounting is best-effort; placement already succeeded.
        }
      }
    } catch (err: any) {
      if (err?.code === 'P2002') continue; // concurrent approval raced us — recompute
      throw err;
    }
    const put = Math.min(capacity, remaining);
    await tx.rack.update({
      where: { id: rack.id },
      data: { quantity: new Decimal(put) },
    });
    await tx.rackStock.create({
      data: { rackId: rack.id, productId: opts.product.productId, quantity: new Decimal(put) },
    });
    remaining -= put;
  }
}

export interface RemoveFromRacksOptions {
  warehouseId: string;
  productId: string;
  quantity: number;
  /** Bad-stock side (IGDERP-326): only -B racks are touched. */
  isBad?: boolean;
  /** Marketplace side (IGDERP-340): -M plus legacy plain racks are touched. */
  isMarketplace?: boolean;
}

/**
 * Take `quantity` pcs of a product out of racks, oldest (lowest code) first.
 * Decrements rack.quantity + the per-product rack_stocks row (deleting empty
 * rows). Shortfall (racks hold less than asked) is left in place — the
 * ProductStock ledger stays the source of truth, racks are the placement
 * view. Enhancement-only like placeIntoRacks: callers wrap in try/catch.
 */
export async function removeFromRacks(
  tx: RackTx,
  opts: RemoveFromRacksOptions,
): Promise<{ taken: number }> {
  let need = Number(opts.quantity);
  if (!Number.isFinite(need) || need <= 0) return { taken: 0 };
  const isBad = opts.isBad === true;
  // IGDERP-340: marketplace drains -M plus legacy plain rows (never -B).
  const warehouseIsMarketplace = opts.isMarketplace === true;
  const side: RackSide = isBad ? 'bad' : warehouseIsMarketplace ? 'marketplace' : 'good';
  const racks = (
    await tx.rack.findMany({
      where: { warehouseId: opts.warehouseId },
      orderBy: { code: 'asc' },
    })
  ).filter((r: any) => codeMatchesSide(String(r.code ?? ''), side, warehouseIsMarketplace) && Number(r.quantity ?? 0) > 0);
  let taken = 0;
  for (const r of racks) {
    if (need <= 0) break;
    const row = await tx.rackStock.findUnique({
      where: { rackId_productId: { rackId: r.id, productId: opts.productId } },
    });
    if (!row) continue;
    const have = Number(row.quantity ?? 0);
    if (have <= 0) continue;
    const take = Math.min(have, need);
    const left = have - take;
    if (left <= 0) {
      if (tx.rackStock.delete) {
        await tx.rackStock.delete({ where: { id: row.id } });
      } else {
        await tx.rackStock.update({ where: { id: row.id }, data: { quantity: new Decimal(0) } });
      }
    } else {
      await tx.rackStock.update({ where: { id: row.id }, data: { quantity: new Decimal(left) } });
    }
    const before = Number(r.quantity ?? 0);
    await tx.rack.update({
      where: { id: r.id },
      data: { quantity: new Decimal(before - take) },
    });
    r.quantity = before - take;
    taken += take;
    need -= take;
  }
  return { taken };
}

export interface ReconcileImportPlacementOptions {
  warehouse: {
    id: string;
    scope: string | null | undefined;
    type: string | null | undefined;
    isMarketplace?: boolean | null;
  };
  product: RackProductRef;
  oldQuantity: number;
  newQuantity: number;
  capacity: number;
  cache?: Map<string, ResolvedRackProduct>;
}

export type ImportPlacementAction = 'placed' | 'removed' | 'skipped';

/**
 * Reconcile rack placement after a product-import opening-stock write
 * (IGDERP-324 follow-up, same as other intakes).
 *
 * Import confirm writes absolute `quantityAvailable` via productStock.upsert
 * (skipping zero cells); racks are the placement view and must follow the
 * delta `new − old`:
 * - delta > 0 → `placeIntoRacks` (auto-create + FIFO-fill)
 * - delta < 0 → `removeFromRacks` (FIFO, best-effort shortfall left in place)
 * - outlet warehouses (`scope !== 'SYSTEM'`) have no racks → skip.
 * `type BAD` = central-bad `-B` side, otherwise good side.
 * Enhancement-only: callers wrap in try/catch so pre-migration tables degrade
 * to stock-only behavior.
 */
export async function reconcileImportPlacement(
  tx: RackTx,
  opts: ReconcileImportPlacementOptions,
): Promise<{ delta: number; action: ImportPlacementAction; quantity: number }> {
  const warehouse = opts.warehouse as any;
  if (!warehouse || warehouse.scope !== 'SYSTEM') {
    return { delta: 0, action: 'skipped', quantity: 0 };
  }
  const oldQty = Number(opts.oldQuantity);
  const newQty = Number(opts.newQuantity);
  const delta =
    Number.isFinite(oldQty) && Number.isFinite(newQty) ? newQty - oldQty : 0;
  if (!Number.isFinite(delta) || delta === 0) {
    return { delta: 0, action: 'skipped', quantity: 0 };
  }
  const isBad = warehouse.type === 'BAD';
  const isMarketplace = (warehouse as any).isMarketplace === true;
  if (delta > 0) {
    await placeIntoRacks(tx, {
      warehouseId: warehouse.id,
      product: opts.product,
      warehouse: { type: warehouse.type ?? null, isMarketplace: warehouse.isMarketplace ?? null },
      quantity: delta,
      capacity: opts.capacity,
      isBad,
      isMarketplace,
      cache: opts.cache,
    });
    return { delta, action: 'placed', quantity: delta };
  }
  await removeFromRacks(tx, {
    warehouseId: warehouse.id,
    productId: opts.product.productId,
    quantity: -delta,
    isBad,
    isMarketplace,
  });
  return { delta, action: 'removed', quantity: -delta };
}
