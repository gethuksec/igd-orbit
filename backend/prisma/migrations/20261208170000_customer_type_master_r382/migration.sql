-- IGDERP-382: reclaim customer_types as the true customer-type master.
-- The table was seeded only with POS sales types (Credit / Direct);
-- retail/wholesale/corporate never existed as rows even though
-- Customer.customerType validates against those codes.
--
-- A kind column separates the two domains sharing this table:
--   'customer' = Pelanggan/Supplier types (validated on Customer writes)
--   'sales'    = POS sales types like Credit/Direct (default, untouched)
-- Existing rows keep working via the column default ('sales') by design.
--
-- Idempotent: IF NOT EXISTS on the column, WHERE NOT EXISTS on the rows.

ALTER TABLE "customer_types" ADD COLUMN IF NOT EXISTS "kind" TEXT NOT NULL DEFAULT 'sales';

CREATE INDEX IF NOT EXISTS "customer_types_kind_idx" ON "customer_types"("kind");

-- Deterministic UUIDs (md5(seed)::uuid) so re-runs and every environment
-- converge on the same ids.
INSERT INTO "customer_types" ("id", "code", "name", "kind", "is_active", "created_at", "updated_at")
SELECT md5('customer-type:retail')::uuid::text, 'RETAIL', 'Retail', 'customer', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
WHERE NOT EXISTS (SELECT 1 FROM "customer_types" WHERE "code" = 'RETAIL');

INSERT INTO "customer_types" ("id", "code", "name", "kind", "is_active", "created_at", "updated_at")
SELECT md5('customer-type:wholesale')::uuid::text, 'WHOLESALE', 'Wholesale', 'customer', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
WHERE NOT EXISTS (SELECT 1 FROM "customer_types" WHERE "code" = 'WHOLESALE');

INSERT INTO "customer_types" ("id", "code", "name", "kind", "is_active", "created_at", "updated_at")
SELECT md5('customer-type:corporate')::uuid::text, 'CORPORATE', 'Corporate', 'customer', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
WHERE NOT EXISTS (SELECT 1 FROM "customer_types" WHERE "code" = 'CORPORATE');
