/**
 * Kemendagri wilayah lookup (IGDERP-361).
 * Bundle: shared/data/wilayah-jatim.json (666 kecamatan Jatim, generated from
 * ibnux/data-indonesia — prov/kab/kecamatan only, skip desa).
 * Jember-only legacy list stays in shared/data/kecamatan-jember.json.
 */

import * as fs from 'fs';
import * as path from 'path';

/**
 * Load a bundled JSON data file (IGDERP-361).
 * `nest start --watch` (tsc builder) does NOT copy `assets` — only
 * `nest build` does — so dist-relative require fails on watch-run
 * containers. Resolve with fallbacks: dist-adjacent, then the bind-mounted
 * source tree (cwd-aware for local runs from backend/ or repo root).
 * Prod fix (2026-12-13): a broken nest-cli assets pair once shipped dist
 * WITHOUT shared/data, so WILAYAH_JATIM loaded as [] and prod rejected
 * every kecamatan (incl. valid Jember ones like Panti/Ajung). Candidates
 * below cover the correct dist layout, the legacy flat dist layout, and
 * both cwd source layouts; an empty bundle now warns loudly in logs.
 */
export function loadSharedDataJson<T>(fileName: string): T | null {
  const candidates = [
    path.join(__dirname, '../data', fileName),
    path.join(__dirname, '../../shared/data', fileName),
    path.join(__dirname, '..', fileName),
    path.join(process.cwd(), 'dist/src/shared/data', fileName),
    path.join(process.cwd(), 'src/shared/data', fileName),
    path.join(process.cwd(), 'backend/src/shared/data', fileName),
    path.join(process.cwd(), 'backend/dist/src/shared/data', fileName),
  ];
  for (const p of candidates) {
    try {
      if (!fs.existsSync(p)) continue;
      const parsed = JSON.parse(fs.readFileSync(p, 'utf8'));
      return parsed as T;
    } catch {
      /* try next */
    }
  }
  return null;
}

/** Luar-Jember sentinel shown in PoS / Smart Repair (IGDERP-361). */
export const LAIN_LAIN = 'Lain-lain';

export type WilayahPartKind = 'province' | 'city' | 'district';

/**
 * Normalize a wilayah name part for storage: trim, collapse whitespace,
 * strip the administrative prefix (keeping KOTA), then uppercase.
 */
export function normalizeWilayahPart(
  raw: string | null | undefined,
  kind: WilayahPartKind,
): string {
  if (raw == null) return '';
  let value = String(raw).trim().replace(/\s+/g, ' ');
  if (!value) return '';
  if (kind === 'province') {
    value = value.replace(/^(?:provinsi|prov\.?)\s+/i, '');
  } else if (kind === 'city') {
    value = value.replace(/^(?:kabupaten|kab\.?)\s+/i, '');
  } else if (kind === 'district') {
    value = value.replace(/^(?:kecamatan|kec\.?)\s+/i, '');
  }
  return value.toUpperCase();
}

export interface WilayahRow {
  kode: string;
  kecamatan: string;
  kabupaten: string;
  provinsi: string;
}

const rows: WilayahRow[] = (() => {
  const list = loadSharedDataJson<WilayahRow[]>('wilayah-jatim.json');
  if (Array.isArray(list) && list.length > 0) return list;
  console.warn(
    '[wilayah] WILAYAH_JATIM empty — shared/data bundle not found. ' +
      'Customer import will reject every kecamatan. Check nest-cli assets + Dockerfile data copy.',
  );
  return [];
})();

export const WILAYAH_JATIM: WilayahRow[] = rows;

/** Case-insensitive exact match on kecamatan name; returns all kab hits. */
export function findKecamatan(name: string): WilayahRow[] {
  const t = name.trim().toLowerCase();
  if (!t) return [];
  return rows.filter((r) => r.kecamatan.toLowerCase() === t);
}

/** True when the name is a Jember kecamatan (Kabupaten Jember). */
export function isJemberKecamatan(name: string): boolean {
  const t = name.trim().toLowerCase();
  return rows.some(
    (r) => r.kabupaten === 'Kabupaten Jember' && r.kecamatan.toLowerCase() === t,
  );
}

/** True for the Lain-lain sentinel (case/space-insensitive). */
export function isLainLain(name: string): boolean {
  return name.trim().toLowerCase().replace(/[\s_-]+/g, '') === 'lainlain';
}

/**
 * Canonical kecamatan resolution for imports/forms:
 * - blank -> null (caller applies Jember default)
 * - Lain-lain -> LAIN_LAIN sentinel
 * - Jember or other Jatim kecamatan -> canonical spelling
 * - unknown -> null (caller errors)
 */
export function canonicalKecamatanWilayah(raw: string): string | null {
  const t = raw.trim();
  if (!t) return null;
  if (isLainLain(t)) return LAIN_LAIN;
  const hits = findKecamatan(t);
  if (hits.length === 0) return null;
  const jember = hits.find((h) => h.kabupaten === 'Kabupaten Jember');
  return (jember ?? hits[0]).kecamatan;
}

/** Display with kabupaten disambiguation: "Kaliwates (Kab. Jember)". */
export function formatKecamatan(row: WilayahRow): string {
  const kab = row.kabupaten.replace(/^Kabupaten\s+/i, 'Kab. ').replace(/^Kota\s+/i, 'Kota ');
  return `${row.kecamatan} (${kab})`;
}
