import { api } from './api';
import { posCatalogCache } from '@/lib/offline-db';

// IGDERP-244: bulk catalog for offline PoS. Stored on page render (online),
// searched locally when offline. Same shapes as /pos/products + /pos/customers.

export interface PosCatalog {
  products: any[];
  customers: any[];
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

export function productT0(p: any): number | null {
  if (p?.t0 !== undefined && p?.t0 !== null) return numVal(p.t0);
  return numVal(p?.sellingPrice ?? p?.price);
}

export function productT1(p: any, tier?: { id?: string; code?: string; name?: string } | null): number | null {
  if (p?.t1 !== undefined && p?.t1 !== null) {
    const v = numVal(p.t1);
    if (v !== null) return v;
  }
  return resolveMemberPrice(p?.memberPricing, tier);
}

export function filterProducts(
  products: any[] | undefined | null,
  query: string,
  limit = 10,
): any[] {
  const q = norm(query).trim();
  if (!q || !Array.isArray(products)) return [];
  return products
    .filter(
      (p) =>
        norm(p.name).includes(q) ||
        norm(p.sku).includes(q) ||
        norm(p.barcode).includes(q),
    )
    .slice(0, limit);
}

export function filterCustomers(
  customers: any[] | undefined | null,
  query: string,
  limit = 10,
): any[] {
  const q = norm(query).trim();
  if (!q || !Array.isArray(customers)) return [];
  return customers
    .filter(
      (c) =>
        norm(c.name).includes(q) ||
        norm(c.phone).includes(q) ||
        norm(c.alternatePhone).includes(q) ||
        norm(c.kontak).includes(q) ||
        norm(c.email).includes(q) ||
        norm(c.customerCode).includes(q) ||
        norm(c.subdistrict).includes(q) ||
        norm(c.tierName).includes(q) ||
        norm(c.tier?.name).includes(q),
    )
    .slice(0, limit);
}
