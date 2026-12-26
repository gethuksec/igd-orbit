// Tier-price rank + normalization helpers (pivot rework).
//
// Rank = level asc, tie-break canonical code order, then code asc —
// deterministic even when levels tie (fresh installs seed 0/1/2/3).
// All product prices resolve through here on write (create/update/import),
// so exactly one shape ever reaches product_tier_prices.

export async function findLowestActiveTierId(
  prisma: { customerTier?: { findMany?: (...args: any[]) => Promise<any[]> } },
): Promise<string | null> {
  if (typeof prisma?.customerTier?.findMany !== 'function') return null;
  const activeTiers = await prisma.customerTier.findMany({
    where: { isActive: true, deletedAt: null },
    select: { id: true, code: true, level: true },
  });
  const ranked = rankTiers(activeTiers);
  return ranked[0]?.id ?? null;
}

export interface RankedTier {
  id: string;
  code: string;
  level: number;
}

const CANONICAL_ORDER = ['USER', 'SILVER', 'GOLD', 'PLATINUM'];

function canonicalIndex(code: string): number {
  const i = CANONICAL_ORDER.indexOf(String(code).toUpperCase());
  return i === -1 ? CANONICAL_ORDER.length : i;
}

export function rankTiers(tiers: Array<{ id: string; code: string; level?: number | null }>): RankedTier[] {
  return [...tiers]
    .map((t) => ({ id: String(t.id), code: String(t.code).toUpperCase(), level: Number(t.level ?? 0) }))
    .sort((a, b) => a.level - b.level || canonicalIndex(a.code) - canonicalIndex(b.code) || (a.code < b.code ? -1 : a.code > b.code ? 1 : 0));
}

/** Absolute-price map keyed by tier id: { [tierId]: { price } }. */
export function toTierPriceMap(
  rows: Array<{ tierId: string; price: number | string; warrantyDays?: number | null }>,
): Record<string, { price: number }> {
  const out: Record<string, { price: number }> = {};
  for (const r of rows) {
    if (!r || !r.tierId) continue;
    const n = Number((r as any).price);
    if (Number.isFinite(n) && n > 0) out[String(r.tierId)] = { price: n };
  }
  return out;
}

export interface NormalizedTierPrices {
  /** Validated rows ready for product_tier_prices writes. */
  rows: Array<{ tierId: string; price: number; warrantyDays?: number }>;
  /** Row-level errors (unknown tier / non-numeric / negative). */
  errors: string[];
}

/**
 * Normalize a memberPricing-style input ({ [tierIdOrCode]: number | {price} })
 * against live tiers. Legacy {discount} shapes and unknown tiers are errors,
 * never silently stored. Empty/zero/blank values are skipped (sparse rows).
 * `label` names the column family for messages (e.g. 'Harga').
 */
export function normalizeTierPrices(
  input: Record<string, any> | null | undefined,
  liveTiers: Array<{ id: string; code: string; level?: number | null }>,
  label = 'Harga',
): NormalizedTierPrices {
  const rows: NormalizedTierPrices['rows'] = [];
  const errors: string[] = [];
  if (!input || typeof input !== 'object') return { rows, errors };
  const byId = new Map(liveTiers.map((t) => [String(t.id), t]));
  const byCode = new Map(liveTiers.map((t) => [String(t.code).toUpperCase(), t]));
  for (const [rawKey, rawVal] of Object.entries(input)) {
    if (rawVal === '' || rawVal === null || rawVal === undefined) continue;
    const tier = byId.get(String(rawKey)) ?? byCode.get(String(rawKey).toUpperCase());
    if (!tier) {
      errors.push(`Tier '${rawKey}' tidak dikenal — unduh template terbaru dari menu Import`);
      continue;
    }
    const v: any = typeof rawVal === 'object' ? (rawVal.price ?? rawVal) : rawVal;
    if (typeof rawVal === 'object' && rawVal !== null && !('price' in rawVal)) {
      errors.push(`${label} ${tier.code} harus berupa angka`);
      continue;
    }
    const n = Number(v);
    if (!Number.isFinite(n) || n < 0) {
      errors.push(`${label} ${tier.code} harus berupa angka`);
      continue;
    }
    if (n === 0) continue; // sparse: 0 = no override, falls back to sellingPrice
    const wRaw = (rawVal as any)?.warrantyDays ?? (rawVal as any)?.warranty;
    const row: NormalizedTierPrices['rows'][number] = { tierId: String((tier as any).id), price: n };
    if (wRaw !== undefined && wRaw !== null && wRaw !== '') {
      const w = Number(wRaw);
      if (!Number.isInteger(w) || w < 0) errors.push(`Masa Garansi ${tier.code} harus berupa angka >= 0`);
      else row.warrantyDays = w;
    }
    rows.push(row);
  }
  return { rows, errors };
}

/**
 * Enforce the ladder: rankN+1 price must not exceed rankN price.
 * Returns error strings (empty = ladder holds). Missing ranks are skipped.
 */
export function ladderErrors(
  pricesByTierId: Record<string, number>,
  ranked: RankedTier[],
  label = 'Harga',
): string[] {
  const errs: string[] = [];
  const ordered = ranked.filter((t) => pricesByTierId[t.id] !== undefined);
  for (let i = 1; i < ordered.length; i++) {
    const prev = ordered[i - 1];
    const cur = ordered[i];
    if (pricesByTierId[cur.id] > pricesByTierId[prev.id]) {
      errs.push(
        `${label} ${cur.code} (${pricesByTierId[cur.id]}) tidak boleh lebih besar dari ${label} ${prev.code} (${pricesByTierId[prev.id]})`,
      );
    }
  }
  return errs;
}

/** Derive read-only mirrors: selling = rank0, minimum = rank1 (fallback rank0). */
export function deriveMirrors(
  pricesByTierId: Record<string, number>,
  ranked: RankedTier[],
  baseFallback: number,
): { sellingPrice: number; minSellingPrice: number } {
  const rank0 = ranked[0] ? pricesByTierId[ranked[0].id] : undefined;
  const rank1 = ranked[1] ? pricesByTierId[ranked[1].id] : undefined;
  return {
    sellingPrice: rank0 ?? baseFallback,
    minSellingPrice: rank1 ?? rank0 ?? baseFallback,
  };
}

/**
 * Product-level price view: prefer tier rows, fall back to the legacy scalar
 * fields (mock fixtures / pre-migration snapshots) so callers stay tolerant.
 */
export function resolveProductPriceView(product: any): {
  sellingPrice: number;
  minSellingPrice: number;
} {
  const rows = product?.tierPrices;
  if (Array.isArray(rows) && rows.length) return priceViewFromTierRows(rows);
  const selling = Number(product?.sellingPrice ?? 0);
  const min = Number(product?.minSellingPrice ?? selling);
  return { sellingPrice: selling, minSellingPrice: min };
}
export function priceViewFromTierRows(
  rows:
    | Array<{
        price: number | string | { toString(): string };
        tier?: { level?: number | null; code?: string | null } | null;
        tierId?: string | null;
      }>
    | null
    | undefined,
): { sellingPrice: number; minSellingPrice: number } {
  const rankedRows = (rows ?? [])
    .filter((r) => r && r.price !== null && r.price !== undefined)
    .map((r) => ({
      price: Number(r.price),
      level: Number(r.tier?.level ?? 0),
      code: String(r.tier?.code ?? ''),
    }))
    .filter((r) => Number.isFinite(r.price))
    .sort(
      (a, b) =>
        a.level - b.level ||
        canonicalIndex(a.code) - canonicalIndex(b.code) ||
        (a.code < b.code ? -1 : a.code > b.code ? 1 : 0),
    );
  const rank0 = rankedRows[0]?.price;
  const rank1 = rankedRows[1]?.price;
  return {
    sellingPrice: rank0 ?? 0,
    minSellingPrice: rank1 ?? rank0 ?? 0,
  };
}
