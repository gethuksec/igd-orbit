import { api } from './api';
import { posCatalogCache } from '@/lib/offline-db';

// IGDERP-244: bulk catalog for offline PoS. Stored on page render (online),
// searched locally when offline. Same shapes as /pos/products + /pos/customers.

export interface CachedCustomer {
  id: string;
  name?: string;
  fullName?: string;
  customerCode?: string | null;
  phone?: string | null;
  alternatePhone?: string | null;
  kontak?: string | null;
  email?: string | null;
  address?: string | null;
  subdistrict?: string | null;
  city?: string | null;
  province?: string | null;
  tierId?: string | null;
  tierCode?: string | null;
  tierName?: string | null;
  tierLevel?: number | null;
  tier?: { id?: string; code?: string; name?: string; level?: number | null } | null;
  deposit?: number | null;
  depositBalance?: number | null;
  paymentTermId?: string | null;
  linkedBranchId?: string | null;
  linkedBranchName?: string | null;
  linkedBranch?: { id?: string; name?: string } | null;
  [key: string]: any;
}

export interface PosCatalog {
  products: any[];
  customers: CachedCustomer[];
  warehouseId: string | null;
  cachedAt: string;
}

// Same 7-day default as smart-service masters (posCatalogCache pattern).
export const CATALOG_TTL_MS = 7 * 24 * 3600 * 1000;

export const catalogKey = (warehouseId?: string) =>
  `pos-catalog:${warehouseId || 'all'}`;

export async function fetchCatalog(warehouseId?: string): Promise<PosCatalog> {
  const res = await api.get('/pos/catalog', {
    params: warehouseId ? { warehouseId } : {},
  });
  const data = res.data as PosCatalog;
  await posCatalogCache.set(catalogKey(warehouseId), data);
  return data;
}

export async function getCachedCatalog(
  warehouseId?: string,
): Promise<PosCatalog | null> {
  return posCatalogCache.get<PosCatalog>(catalogKey(warehouseId), CATALOG_TTL_MS);
}

const norm = (s: any) => (s ?? '').toString().toLowerCase();

// IGDERP-392: mirror of the backend token-AND rule so offline matches
// online — every word must appear in some field (any position), then
// exact-phrase hits float to the top.
export function splitQueryWords(query: string): string[] {
  const q = norm(query).trim();
  if (!q) return [];
  return q.split(/\s+/).filter((w: string) => w.length > 0);
}

function matchesAllWords(
  texts: (string | null | undefined)[],
  words: string[],
): boolean {
  const haystacks = texts.map((t) => norm(t));
  return words.every((w) => haystacks.some((h) => h.includes(w)));
}

function rankByPhrase<T>(rows: T[], words: string[], getTexts: (row: T) => any[]): T[] {
  const phrase = words.join(' ');
  if (!phrase || rows.length < 2) return rows;
  const tierOf = (row: T): number => {
    const texts = getTexts(row).map((t) => norm(t));
    if (texts.some((t) => t === phrase)) return 0;
    if (texts.some((t) => t.startsWith(phrase))) return 1;
    if (texts.some((t) => t.includes(phrase))) return 2;
    return 3;
  };
  return rows
    .map((row, index) => ({ row, index, tier: tierOf(row) }))
    .sort((a, b) => a.tier - b.tier || a.index - b.index)
    .map((entry) => entry.row);
}

// D1–D3 (PoS dropdown): client-side mirrors of the backend resolver so the
// offline catalog shows the same T1 / kontak / tier-name shapes.
function numVal(v: any): number | null {
  if (v === null || v === undefined || v === '') return null;
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v?.toNumber === 'function') {
    const n = Number(v.toNumber());
    return Number.isFinite(n) ? n : null;
  }
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

// D1 pivot: tier price from product_tier_prices rows (sparse = T0 fallback).
// Mirrors sales-transactions.service (finite && > 0 wins).
export function resolvePivotPrice(
  tierPrices: any,
  tierId?: string | null,
): number | null {
  if (!tierId || !Array.isArray(tierPrices)) return null;
  const row = tierPrices.find((r: any) => String(r?.tierId) === String(tierId));
  if (!row) return null;
  const p = numVal((row as any)?.price);
  return p !== null && Number.isFinite(p) && p > 0 ? p : null;
}

// Legacy offline caches (pre-pivot) may still carry memberPricing blobs.
export function resolveMemberPrice(
  memberPricing: any,
  tier?: { id?: string; code?: string; name?: string } | null,
): number | null {
  if (!memberPricing || !tier) return null;
  const keys: string[] = [];
  if (tier.id) keys.push(tier.id);
  if (tier.code) keys.push(tier.code, tier.code.toLowerCase());
  if (tier.name) keys.push(tier.name, tier.name.toLowerCase());
  for (const k of keys) {
    const raw = (memberPricing as Record<string, any>)[k];
    if (raw === null || raw === undefined || raw === '') continue;
    const direct = numVal(raw);
    if (direct !== null) return direct;
    if (typeof raw === 'object') {
      for (const prop of ['price', 'discount', 'amount', 'value']) {
        const v = numVal((raw as Record<string, any>)[prop]);
        if (v !== null) return v;
      }
    }
  }
  return null;
}

// D3: kontak = phone ?? alternatePhone. D2: tier label = tier.name (DB name).
export function customerKontak(c: any): string | null {
  return c?.kontak ?? c?.phone ?? c?.alternatePhone ?? null;
}

export function customerTierName(c: any): string | null {
  return c?.tierName ?? c?.tier?.name ?? null;
}

export function customerTierCode(c: any): string | null {
  return c?.tierCode ?? c?.tier?.code ?? null;
}

export function customerTierLevel(c: any): number | null {
  return numVal(c?.tierLevel ?? c?.tier?.level);
}

export function isLowestCustomerTier(tier?: {
  id?: string;
  code?: string | null;
  name?: string | null;
  level?: number | null;
} | null): boolean {
  if (!tier?.id) return true;
  if (
    typeof tier.level === 'number' &&
    Number.isFinite(tier.level) &&
    tier.level <= 0
  ) {
    return true;
  }
  return (
    tier.level == null &&
    String(tier.code || tier.name || '').trim().toUpperCase() === 'USER'
  );
}

export function productT0(p: any): number | null {
  if (p?.t0 !== undefined && p?.t0 !== null) return numVal(p.t0);
  return numVal(p?.sellingPrice ?? p?.price);
}

export function productT1(p: any, tier?: { id?: string; code?: string; name?: string } | null): number | null {
  // Pivot rows first (post-pivot catalogs/search), legacy blob fallback, then T0.
  // Never trust a stale p.t1 shortcut: it may belong to a previous customer tier.
  const pivot = resolvePivotPrice(p?.tierPrices, tier?.id);
  if (pivot !== null) return pivot;
  const memberPrice = resolveMemberPrice(p?.memberPricing, tier);
  if (memberPrice !== null) return memberPrice;
  return productT0(p);
}

export function filterProducts(
  products: any[] | undefined | null,
  query: string,
  limit = 10,
): any[] {
  const words = splitQueryWords(query);
  if (words.length === 0 || !Array.isArray(products)) return [];
  const getTexts = (p: any) => [p.name, p.sku, p.barcode];
  const matched = products.filter((p) => matchesAllWords(getTexts(p), words));
  return rankByPhrase(matched, words, getTexts).slice(0, limit);
}

export function filterCustomers(
  customers: any[] | undefined | null,
  query: string,
  limit = 10,
): any[] {
  const words = splitQueryWords(query);
  if (words.length === 0 || !Array.isArray(customers)) return [];
  // D2/D3 fields included so offline matches the enriched online shapes.
  const getTexts = (c: any) => [
    c.name,
    c.phone,
    c.alternatePhone,
    c.kontak,
    c.email,
    c.customerCode,
    c.subdistrict,
    c.city,
    c.province,
    c.tierName,
    c.tier?.name,
  ];
  const matched = customers.filter((c) => matchesAllWords(getTexts(c), words));
  return rankByPhrase(matched, words, getTexts).slice(0, limit);
}

/**
 * Keep the offline PoS catalog in sync after a quick-add customer creation.
 * No-op when there is no cached catalog yet; the next fetch seeds it.
 */
export async function appendCustomerToCatalogCache(
  warehouseId: string | null | undefined,
  customer: CachedCustomer,
): Promise<void> {
  if (!customer?.id) return;
  const key = catalogKey(warehouseId || undefined);
  const cached = await posCatalogCache.get<PosCatalog>(key, CATALOG_TTL_MS);
  if (!cached) return;
  const customers = Array.isArray(cached.customers) ? cached.customers : [];
  const nextCustomers = [customer, ...customers.filter((c) => c.id !== customer.id)];
  await posCatalogCache.set(key, {
    ...cached,
    customers: nextCustomers,
  });
}
