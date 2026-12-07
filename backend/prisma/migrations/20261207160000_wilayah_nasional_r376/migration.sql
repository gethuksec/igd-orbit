-- IGDERP-376: nasional wilayah tables (ibnux/data-indonesia codes).
-- Data loaded separately by prisma/seeds/wilayah.seed.ts (idempotent).
CREATE TABLE IF NOT EXISTS "provinces" (
  "code" TEXT NOT NULL PRIMARY KEY,
  "name" TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS "provinces_name_idx" ON "provinces"("name");

CREATE TABLE IF NOT EXISTS "regencies" (
  "code" TEXT NOT NULL PRIMARY KEY,
  "province_id" TEXT NOT NULL REFERENCES "provinces"("code") ON DELETE RESTRICT ON UPDATE CASCADE,
  "name" TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS "regencies_province_id_idx" ON "regencies"("province_id");
CREATE INDEX IF NOT EXISTS "regencies_name_idx" ON "regencies"("name");

CREATE TABLE IF NOT EXISTS "districts" (
  "code" TEXT NOT NULL PRIMARY KEY,
  "regency_id" TEXT NOT NULL REFERENCES "regencies"("code") ON DELETE RESTRICT ON UPDATE CASCADE,
  "name" TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS "districts_regency_id_idx" ON "districts"("regency_id");
CREATE INDEX IF NOT EXISTS "districts_name_idx" ON "districts"("name");
