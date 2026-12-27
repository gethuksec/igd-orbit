/**
 * IGDERP-376: nasional wilayah seed (ibnux/data-indonesia, Kemendagri codes).
 * Source: prisma/seeds/wilayah-id.csv (level,code,parent_code,name).
 * Idempotent: createMany + skipDuplicates, safe to re-run.
 * Run: npx tsx prisma/seeds/wilayah.seed.ts  (DATABASE_URL must be set)
 */
import { PrismaClient } from '@prisma/client';
import * as fs from 'fs';
import * as path from 'path';

const MIN_PROVINCES = 38;
const MIN_REGENCIES = 514;
const MIN_DISTRICTS = 7285;

function parseCsv(text: string): Array<{ level: string; code: string; parent: string; name: string }> {
  const lines = text.split('\n');
  const rows: Array<{ level: string; code: string; parent: string; name: string }> = [];
  for (let i = 1; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;
    // name is last field and may contain commas/quotes — split from the left (3 commas max)
    const parts = line.split(',');
    if (parts.length < 4) continue;
    const [level, code, parent, ...rest] = parts;
    let name = rest.join(',').trim();
    if (name.startsWith('"') && name.endsWith('"')) {
      name = name.slice(1, -1).replace(/""/g, '"');
    }
    rows.push({ level: level.trim(), code: code.trim(), parent: parent.trim(), name });
  }
  return rows;
}

export async function seedWilayah(
  prisma: PrismaClient,
): Promise<{ provinces: number; regencies: number; districts: number }> {
  const [existingProvinces, existingRegencies, existingDistricts] = await Promise.all([
    prisma.province.count(),
    prisma.regency.count(),
    prisma.district.count(),
  ]);
  if (
    existingProvinces >= MIN_PROVINCES &&
    existingRegencies >= MIN_REGENCIES &&
    existingDistricts >= MIN_DISTRICTS
  ) {
    return {
      provinces: existingProvinces,
      regencies: existingRegencies,
      districts: existingDistricts,
    };
  }

  const csvPath = path.join(__dirname, 'wilayah-id.csv');
  const rows = parseCsv(fs.readFileSync(csvPath, 'utf8'));
  console.log(`Loaded ${rows.length} wilayah rows`);

  const chunk = <T>(arr: T[], n: number): T[][] => {
    const out: T[][] = [];
    for (let i = 0; i < arr.length; i += n) out.push(arr.slice(i, i + n));
    return out;
  };

  for (const r of chunk(rows.filter((x) => x.level === 'province'), 100)) {
    await prisma.province.createMany({
      data: r.map((x) => ({ code: x.code, name: x.name })),
      skipDuplicates: true,
    });
  }
  for (const r of chunk(rows.filter((x) => x.level === 'regency'), 500)) {
    await prisma.regency.createMany({
      data: r.map((x) => ({ code: x.code, provinceId: x.parent, name: x.name })),
      skipDuplicates: true,
    });
  }
  for (const r of chunk(rows.filter((x) => x.level === 'district'), 500)) {
    await prisma.district.createMany({
      data: r.map((x) => ({ code: x.code, regencyId: x.parent, name: x.name })),
      skipDuplicates: true,
    });
  }

  const [provinces, regencies, districts] = await Promise.all([
    prisma.province.count(),
    prisma.regency.count(),
    prisma.district.count(),
  ]);
  console.log(`Done. provinces=${provinces} regencies=${regencies} districts=${districts}`);
  return { provinces, regencies, districts };
}

if (require.main === module) {
  const prisma = new PrismaClient();
  seedWilayah(prisma)
    .catch((e) => {
      console.error(e);
      process.exit(1);
    })
    .finally(() => prisma.$disconnect());
}
