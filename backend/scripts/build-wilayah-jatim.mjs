/**
 * Rebuild backend/src/shared/data/wilayah-jatim.json (+ frontend copy)
 * from ibnux/data-indonesia (Kemendagri codes, IGDERP-361).
 *
 * Usage: node build-wilayah-jatim.mjs [outDir]
 * Fetches: kabupaten/35.json then kecamatan/<kabId>.json for all 38
 * kab/kota in Jawa Timur. Output: [{kode, kecamatan, kabupaten, provinsi}].
 * Copy output to frontend/src/data/wilayah-jatim.json afterwards.
 * Source: https://github.com/ibnux/data-indonesia (prov/kab/kec only, skip desa).
 */
const fs = require('fs');
const path = require('path');

const BASE = 'https://raw.githubusercontent.com/ibnux/data-indonesia/master';
const PROV = '35';

async function get(p) {
  const res = await fetch(`${BASE}/${p}`);
  if (!res.ok) throw new Error(`fetch ${p}: ${res.status}`);
  return res.json();
}

async function main() {
  const outDir = process.argv[2] || path.join(__dirname, '..', 'src', 'shared', 'data');
  const kabs = await get(`kabupaten/${PROV}.json`);
  const out = [];
  for (const k of kabs) {
    const kecs = await get(`kecamatan/${k.id}.json`);
    for (const kcm of kecs) {
      out.push({ kode: kcm.id, kecamatan: kcm.nama, kabupaten: k.nama, provinsi: 'Jawa Timur' });
    }
  }
  const seen = new Set();
  const ded = out.filter((r) => {
    const key = `${r.kecamatan.toLowerCase()}|${r.kabupaten.toLowerCase()}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  fs.writeFileSync(path.join(outDir, 'wilayah-jatim.json'), JSON.stringify(ded, null, 1) + '\n');
  console.log(`wrote ${ded.length} kecamatan to ${outDir}/wilayah-jatim.json`);
}

main().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
