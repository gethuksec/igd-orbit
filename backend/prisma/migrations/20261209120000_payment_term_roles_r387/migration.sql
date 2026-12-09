-- IGDERP-387: term-level role access, immutable system Tunai, supplier/SR term fields.

ALTER TABLE "payment_terms" ADD COLUMN IF NOT EXISTS "is_system" BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS "payment_term_roles" (
  "id" TEXT NOT NULL,
  "payment_term_id" TEXT NOT NULL,
  "role_id" TEXT NOT NULL,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "payment_term_roles_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "payment_term_roles_payment_term_id_role_id_key"
  ON "payment_term_roles"("payment_term_id", "role_id");
CREATE INDEX IF NOT EXISTS "payment_term_roles_role_id_idx" ON "payment_term_roles"("role_id");

ALTER TABLE "payment_term_roles" DROP CONSTRAINT IF EXISTS "payment_term_roles_payment_term_id_fkey";
ALTER TABLE "payment_term_roles" ADD CONSTRAINT "payment_term_roles_payment_term_id_fkey"
  FOREIGN KEY ("payment_term_id") REFERENCES "payment_terms"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "payment_term_roles" DROP CONSTRAINT IF EXISTS "payment_term_roles_role_id_fkey";
ALTER TABLE "payment_term_roles" ADD CONSTRAINT "payment_term_roles_role_id_fkey"
  FOREIGN KEY ("role_id") REFERENCES "roles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "suppliers" ADD COLUMN IF NOT EXISTS "payment_term_id" TEXT;
ALTER TABLE "suppliers" ADD COLUMN IF NOT EXISTS "payment_term_days" INTEGER;
ALTER TABLE "suppliers" DROP CONSTRAINT IF EXISTS "suppliers_payment_term_id_fkey";
ALTER TABLE "suppliers" ADD CONSTRAINT "suppliers_payment_term_id_fkey"
  FOREIGN KEY ("payment_term_id") REFERENCES "payment_terms"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "service_orders" ADD COLUMN IF NOT EXISTS "payment_term_id" TEXT;
ALTER TABLE "service_orders" ADD COLUMN IF NOT EXISTS "payment_term_days" INTEGER;
ALTER TABLE "service_orders" ADD COLUMN IF NOT EXISTS "due_date" DATE;
ALTER TABLE "service_orders" DROP CONSTRAINT IF EXISTS "service_orders_payment_term_id_fkey";
ALTER TABLE "service_orders" ADD CONSTRAINT "service_orders_payment_term_id_fkey"
  FOREIGN KEY ("payment_term_id") REFERENCES "payment_terms"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Tunai is the immutable system term: the 0-day fallback PoS resolves cash
-- sales against (IGDERP-349). Never edited, deactivated or deleted.
UPDATE "payment_terms" SET "is_system" = true WHERE "code" = 'TUNAI';

-- Default role matrix: non-Tunai terms accessible to AS-SE, AS-SRV, HS only.
-- (Tunai is implicitly allowed to every role via is_system.)
INSERT INTO "payment_term_roles" ("id", "payment_term_id", "role_id")
SELECT md5(t."id" || r."id"), t."id", r."id"
FROM "payment_terms" t
JOIN "roles" r ON r."code" IN ('AS-SE', 'AS-SRV', 'HS')
WHERE t."code" <> 'TUNAI' AND t."deleted_at" IS NULL
ON CONFLICT ("payment_term_id", "role_id") DO NOTHING;
