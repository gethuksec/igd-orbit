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
  const getTexts = (c: any) => [c.name, c.phone, c.email, c.customerCode];
  const matched = customers.filter((c) => matchesAllWords(getTexts(c), words));
  return rankByPhrase(matched, words, getTexts).slice(0, limit);
}
