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

  it('canonicalizes blank / sentinel / Jatim / unknown', () => {
    expect(canonicalKecamatanWilayah('')).toBeNull();
    expect(canonicalKecamatanWilayah('Lain-lain')).toBe(LAIN_LAIN);
    expect(canonicalKecamatanWilayah('sumbersari')).toBe('Sumbersari');
    expect(canonicalKecamatanWilayah('TAPEN')).toBe('Tapen'); // Jatim nasional accepted
    expect(canonicalKecamatanWilayah(' antah-berantah ')).toBeNull();
  });
});
