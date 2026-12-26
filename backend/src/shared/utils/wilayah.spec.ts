/**
 * Kemendagri wilayah lookup specs (IGDERP-361, pure — no DB).
 * Bundle: shared/data/wilayah-jatim.json (ibnux/data-indonesia).
 */
const {
  WILAYAH_JATIM,
  LAIN_LAIN,
  findKecamatan,
  isJemberKecamatan,
  isLainLain,
  canonicalKecamatanWilayah,
  formatKecamatan,
  normalizeWilayahPart,
} = require('./wilayah');

describe('wilayah bundle (IGDERP-361)', () => {
  it('loads the Jatim bundle with Jember fully covered', () => {
    expect(WILAYAH_JATIM.length).toBeGreaterThan(600);
    const jember = WILAYAH_JATIM.filter((r: any) => r.kabupaten === 'Kabupaten Jember');
    expect(jember).toHaveLength(31);
    for (const r of WILAYAH_JATIM) {
      expect(r.provinsi).toBe('Jawa Timur');
      expect(r.kode).toMatch(/^35/);
    }
  });

  it('finds kecamatan with kabupaten disambiguation', () => {
    const hits = findKecamatan('kaliwates');
    expect(hits.length).toBeGreaterThanOrEqual(1);
    expect(hits[0].kabupaten).toBe('Kabupaten Jember');
    expect(formatKecamatan(hits[0])).toBe('Kaliwates (Kab. Jember)');
  });

  it('detects Jember vs luar-Jember', () => {
    expect(isJemberKecamatan('Sumbersari')).toBe(true);
    expect(isJemberKecamatan('sumbersari')).toBe(true);
    expect(isJemberKecamatan('TAPEN')).toBe(false); // Bondowoso, not Jember
  });

  it('accepts the Lain-lain sentinel in all casings', () => {
    expect(isLainLain('Lain-lain')).toBe(true);
    expect(isLainLain('lain lain')).toBe(true);
    expect(isLainLain('LAIN-LAIN')).toBe(true);
    expect(isLainLain('Sumbersari')).toBe(false);
  });

  it('normalizes wilayah parts to uppercase and strips administrative prefixes', () => {
    expect(normalizeWilayahPart('  Provinsi   Jawa   Timur ', 'province')).toBe(
      'JAWA TIMUR',
    );
    expect(normalizeWilayahPart('Prov. Jawa Timur', 'province')).toBe('JAWA TIMUR');
    expect(normalizeWilayahPart('Jawa Timur', 'province')).toBe('JAWA TIMUR');
    expect(normalizeWilayahPart('Kabupaten Jember', 'city')).toBe('JEMBER');
    expect(normalizeWilayahPart('Kab. Jember', 'city')).toBe('JEMBER');
    expect(normalizeWilayahPart('Kota Surabaya', 'city')).toBe('KOTA SURABAYA');
    expect(normalizeWilayahPart('Kec. Patrang', 'district')).toBe('PATRANG');
    expect(normalizeWilayahPart('Kecamatan Patrang', 'district')).toBe('PATRANG');
    expect(normalizeWilayahPart('Patrang', 'district')).toBe('PATRANG');
    expect(normalizeWilayahPart('Lain-lain', 'district')).toBe('LAIN-LAIN');
    expect(normalizeWilayahPart('   ', 'city')).toBe('');
    expect(normalizeWilayahPart(null, 'province')).toBe('');
    expect(normalizeWilayahPart(undefined, 'district')).toBe('');
  });

  it('canonicalizes blank / sentinel / Jatim / unknown', () => {
    expect(canonicalKecamatanWilayah('')).toBeNull();
    expect(canonicalKecamatanWilayah('Lain-lain')).toBe(LAIN_LAIN);
    expect(canonicalKecamatanWilayah('sumbersari')).toBe('Sumbersari');
    expect(canonicalKecamatanWilayah('TAPEN')).toBe('Tapen'); // Jatim nasional accepted
    expect(canonicalKecamatanWilayah(' antah-berantah ')).toBeNull();
  });

  it('pins prod Jember kecamatan reported broken on prod import (Panti/Ajung)', () => {
    expect(canonicalKecamatanWilayah('Panti')).toBe('Panti');
    expect(canonicalKecamatanWilayah('Ajung')).toBe('Ajung');
  });

  it('pins the nest-cli assets pair that ships the bundle to prod dist', () => {
    // Prod incident 2026-12-13: `include: src/shared/data/*.json` copied
    // NOTHING to dist, so WILAYAH_JATIM loaded as [] in the prod image and
    // the customer import rejected every kecamatan (incl. valid Jember ones).
    // With sourceRoot `src`, include must be src-RELATIVE and outDir must be
    // `dist/src` so files land at dist/src/shared/data/*.json (the loader's
    // __dirname-adjacent candidate). This spec fails the suite if the pair
    // is ever "fixed" back to the broken absolute form.
    const fs = require('fs');
    const path = require('path');
    const cfg = JSON.parse(
      fs.readFileSync(path.join(__dirname, '../../..', 'nest-cli.json'), 'utf8'),
    );
    const assets = cfg?.compilerOptions?.assets ?? [];
    const entry = assets.find(
      (a: any) =>
        typeof a?.include === 'string' && a.include.includes('shared/data'),
    );
    expect(entry).toBeDefined();
    expect(entry.include).toBe('shared/data/*.json');
    expect(entry.outDir).toBe('dist/src');
  });
});
