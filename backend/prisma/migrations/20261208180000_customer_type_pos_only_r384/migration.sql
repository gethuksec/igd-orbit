-- IGDERP-384: customer_types back to POS-only master (remove 382 customer domain).
-- Customer.customerType returns to static enum retail/wholesale/corporate;
-- customer_types keeps only POS sales channels (DIRECT/WHATSAPP/MARKETPLACE via seeder).
-- Idempotent: guarded deletes + DROP COLUMN IF EXISTS.

DELETE FROM "customer_types" WHERE "code" IN ('RETAIL', 'WHOLESALE', 'CORPORATE');

DROP INDEX IF EXISTS "customer_types_kind_idx";

ALTER TABLE "customer_types" DROP COLUMN IF EXISTS "kind";

-- Seed POS channel rows (idempotent, deterministic ids).
INSERT INTO "customer_types" ("id", "code", "name", "is_active", "created_at", "updated_at")
SELECT md5('customer-type:direct')::uuid::text, 'DIRECT', 'Direct', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
WHERE NOT EXISTS (SELECT 1 FROM "customer_types" WHERE "code" = 'DIRECT');

INSERT INTO "customer_types" ("id", "code", "name", "is_active", "created_at", "updated_at")
SELECT md5('customer-type:whatsapp')::uuid::text, 'WHATSAPP', 'Whatsapp', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
WHERE NOT EXISTS (SELECT 1 FROM "customer_types" WHERE "code" = 'WHATSAPP');

INSERT INTO "customer_types" ("id", "code", "name", "is_active", "created_at", "updated_at")
SELECT md5('customer-type:marketplace')::uuid::text, 'MARKETPLACE', 'Marketplace', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
WHERE NOT EXISTS (SELECT 1 FROM "customer_types" WHERE "code" = 'MARKETPLACE');
