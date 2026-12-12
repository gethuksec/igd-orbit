-- Pivot rework: per-tier prices move from products.member_pricing /
-- warranty_by_tier JSON blobs into product_tier_prices; tiers ranked by level;
-- REGULAR renamed USER (D7); discount_percentage dropped (dead: all zeros on
-- prod, never applied at sale).
--
-- Backfill rules (locked spec): sparse rows only — price-shape values > 0 get
-- rows; 0/blank prices get no row (fallback = sellingPrice), EXCEPT when the
-- tier carries warranty days (row created with price = sellingPrice snapshot,
-- behavior-identical to the old fallback); legacy {discount} shapes are
-- dropped (C-c); unknown tier codes are skipped (stale-template rows).

-- 1. Tier rename + canonical levels (idempotent; same ids, FK-safe).
UPDATE "customer_tiers" SET "code" = 'USER', "name" = 'User',
  "description" = 'Pelanggan biasa', "level" = 0, "updated_at" = NOW()
WHERE "code" = 'REGULAR' AND "deleted_at" IS NULL
  AND NOT EXISTS (SELECT 1 FROM "customer_tiers" WHERE "code" = 'USER' AND "deleted_at" IS NULL);
UPDATE "customer_tiers" SET "level" = 1, "updated_at" = NOW()
WHERE "code" = 'SILVER' AND "deleted_at" IS NULL AND "level" IS DISTINCT FROM 1;
UPDATE "customer_tiers" SET "level" = 2, "updated_at" = NOW()
WHERE "code" = 'GOLD' AND "deleted_at" IS NULL AND "level" IS DISTINCT FROM 2;
UPDATE "customer_tiers" SET "level" = 3, "updated_at" = NOW()
WHERE "code" = 'PLATINUM' AND "deleted_at" IS NULL AND "level" IS DISTINCT FROM 3;

-- 2. Pivot table. NOTE: string (TEXT) ids — the repo uses Prisma String
-- @id (TEXT), not UUID columns. A previous revision of this migration created
-- the table with UUID columns and failed on the FK; the DROP below clears
-- that never-succeeded partial so this file stays re-runnable.
DROP TABLE IF EXISTS "product_tier_prices";
CREATE TABLE IF NOT EXISTS "product_tier_prices" (
  "id" TEXT NOT NULL DEFAULT gen_random_uuid()::text,
  "product_id" TEXT NOT NULL,
  "tier_id" TEXT NOT NULL,
  "price" DECIMAL(15, 2) NOT NULL CHECK ("price" >= 0),
  "warranty_days" INTEGER CHECK ("warranty_days" IS NULL OR "warranty_days" >= 0),
  "created_at" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updated_at" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT "product_tier_prices_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "product_tier_prices_product_id_tier_id_key"
  ON "product_tier_prices" ("product_id", "tier_id");
CREATE INDEX IF NOT EXISTS "product_tier_prices_tier_id_idx"
  ON "product_tier_prices" ("tier_id");
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'product_tier_prices_product_id_fkey'
  ) THEN
    ALTER TABLE "product_tier_prices" ADD CONSTRAINT "product_tier_prices_product_id_fkey"
      FOREIGN KEY ("product_id") REFERENCES "products" ("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'product_tier_prices_tier_id_fkey'
  ) THEN
    ALTER TABLE "product_tier_prices" ADD CONSTRAINT "product_tier_prices_tier_id_fkey"
      FOREIGN KEY ("tier_id") REFERENCES "customer_tiers" ("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
END $$;

-- 3a. Price rows: {price}-shaped values > 0, code keys mapped (regular -> USER).
INSERT INTO "product_tier_prices" ("product_id", "tier_id", "price")
SELECT p."id", t."id", (mp."value"->>'price')::numeric
FROM "products" p
CROSS JOIN LATERAL jsonb_each(p."member_pricing") AS mp("key", "value")
JOIN "customer_tiers" t
  ON t."code" = CASE WHEN UPPER(mp."key") = 'REGULAR' THEN 'USER' ELSE UPPER(mp."key") END
  AND t."deleted_at" IS NULL
WHERE p."deleted_at" IS NULL
  AND p."member_pricing" IS NOT NULL
  AND jsonb_typeof(p."member_pricing") = 'object'
  AND (mp."value"->>'price') IS NOT NULL
  AND (mp."value"->>'price') ~ '^\d+(\.\d+)?$'
  AND (mp."value"->>'price')::numeric > 0
ON CONFLICT ("product_id", "tier_id") DO NOTHING;

-- 3b. Warranty days onto rows that already exist.
UPDATE "product_tier_prices" ptp SET "warranty_days" = s.days, "updated_at" = NOW()
FROM (
  SELECT p."id" AS pid, t."id" AS tid, (wb."value"::text)::int AS days
  FROM "products" p
  CROSS JOIN LATERAL jsonb_each(p."warranty_by_tier") AS wb("key", "value")
  JOIN "customer_tiers" t
    ON t."code" = CASE WHEN UPPER(wb."key") = 'REGULAR' THEN 'USER' ELSE UPPER(wb."key") END
    AND t."deleted_at" IS NULL
  WHERE p."deleted_at" IS NULL
    AND p."warranty_by_tier" IS NOT NULL
    AND jsonb_typeof(p."warranty_by_tier") = 'object'
    AND wb."value"::text ~ '^\d+$'
) s
WHERE ptp."product_id" = s.pid AND ptp."tier_id" = s.tid;

-- 3c. Warranty-only tiers (no price row): materialize with price = sellingPrice
-- (behavior-identical to the old missing-price fallback).
INSERT INTO "product_tier_prices" ("product_id", "tier_id", "price", "warranty_days")
SELECT p."id", t."id", p."selling_price", (wb."value"::text)::int
FROM "products" p
CROSS JOIN LATERAL jsonb_each(p."warranty_by_tier") AS wb("key", "value")
JOIN "customer_tiers" t
  ON t."code" = CASE WHEN UPPER(wb."key") = 'REGULAR' THEN 'USER' ELSE UPPER(wb."key") END
  AND t."deleted_at" IS NULL
WHERE p."deleted_at" IS NULL
  AND p."warranty_by_tier" IS NOT NULL
  AND jsonb_typeof(p."warranty_by_tier") = 'object'
  AND wb."value"::text ~ '^\d+$'
  AND NOT EXISTS (
    SELECT 1 FROM "product_tier_prices" x
    WHERE x."product_id" = p."id" AND x."tier_id" = t."id"
  )
ON CONFLICT ("product_id", "tier_id") DO NOTHING;

-- 4. Drop the blob columns + dead % column (backfill above already ran).
ALTER TABLE "products" DROP COLUMN IF EXISTS "member_pricing";
ALTER TABLE "products" DROP COLUMN IF EXISTS "warranty_by_tier";
ALTER TABLE "customer_tiers" DROP COLUMN IF EXISTS "discount_percentage";
