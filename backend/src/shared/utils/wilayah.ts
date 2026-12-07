/**
 * Kemendagri wilayah lookup (IGDERP-361).
 * Bundle: shared/data/wilayah-jatim.json (666 kecamatan Jatim, generated from
 * ibnux/data-indonesia — prov/kab/kecamatan only, skip desa).
 * Jember-only legacy list stays in shared/data/kecamatan-jember.json.
 */

/** Luar-Jember sentinel shown in PoS / Smart Repair (IGDERP-361). */
export const LAIN_LAIN = 'Lain-lain';

export interface WilayahRow {
  kode: string;
  kecamatan: string;
  kabupaten: string;
  provinsi: string;
}

const rows: WilayahRow[] = (() => {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const list = require('../data/wilayah-jatim.json');
    if (Array.isArray(list) && list.length > 0) return list as WilayahRow[];
  } catch {
    /* fall through */
  }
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
