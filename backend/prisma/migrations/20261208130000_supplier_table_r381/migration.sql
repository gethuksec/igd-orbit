-- IGDERP-381: supplier split — dedicated suppliers table (supplier-only terminology).
-- Suppliers are the buy-side party (product sourcing, purchase orders,
-- purchase returns, stock-in). Sell-side bulk buyers stay on customers
-- with customerType='wholesale'.
--
-- Classifier (which wholesale rows become suppliers): a wholesale customer
-- row is backfilled into suppliers when it owns at least one buy-side
-- reference — products.supplier_id, purchase_orders.supplier_id,
-- purchase_returns.supplier_id, or stock_ins.supplier_id. Wholesale rows
-- with only sell-side history (or nothing) stay customers untouched.
--
-- Legacy customer rows are KEPT (they anchor sales/service history) and are
-- excluded from /customers at query time via suppliers.legacy_customer_id.
-- The supplier row is the live record after migration.
--
-- Idempotent: the backfill skips customers already mapped, and the repoint
-- UPDATEs only match legacy customer UUIDs (never new supplier UUIDs).
--
-- Downgrade (no data loss): reverse the repoint UPDATEs via
-- suppliers.legacy_customer_id, drop the suppliers-targeted FKs, re-add
-- FKs against customers(id), then DELETE FROM suppliers. The commented
-- statements at the bottom of this file perform exactly that.

-- CreateTable suppliers
CREATE TABLE "suppliers" (
    "id" TEXT NOT NULL,
    "supplier_code" TEXT NOT NULL,
    "legacy_customer_id" TEXT,
    "name" TEXT NOT NULL,
    "contact_person" TEXT,
    "phone" TEXT,
    "alternate_phone" TEXT,
    "email" TEXT,
    "address" TEXT,
    "subdistrict" TEXT,
    "city" TEXT,
    "province" TEXT,
    "postal_code" TEXT,
    "country" TEXT DEFAULT 'Indonesia',
    "id_type" TEXT,
    "id_number" TEXT,
    "tax_id" TEXT,
    "tax_name" TEXT,
    "tax_id_type" TEXT,
    "tax_address" TEXT,
    "id_tku" TEXT,
    "tax_transaction_detail" TEXT,
    "notes" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deleted_at" TIMESTAMP(3),

    CONSTRAINT "suppliers_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "suppliers_supplier_code_key" ON "suppliers"("supplier_code");
CREATE UNIQUE INDEX "suppliers_legacy_customer_id_key" ON "suppliers"("legacy_customer_id");
CREATE INDEX "suppliers_supplier_code_idx" ON "suppliers"("supplier_code");
CREATE INDEX "suppliers_legacy_customer_id_idx" ON "suppliers"("legacy_customer_id");
CREATE INDEX "suppliers_is_active_idx" ON "suppliers"("is_active");
CREATE INDEX "suppliers_deleted_at_idx" ON "suppliers"("deleted_at");

-- Backfill: wholesale customers with buy-side references become suppliers.
-- isActive/deletedAt carry over 1:1; codes carry over (same 10-char scheme).
INSERT INTO "suppliers" (
    "id", "supplier_code", "legacy_customer_id", "name",
    "phone", "alternate_phone", "email", "address", "subdistrict",
    "city", "province", "postal_code", "country",
    "id_type", "id_number", "tax_id", "tax_name", "tax_id_type",
    "tax_address", "id_tku", "tax_transaction_detail", "notes",
    "is_active", "created_at", "updated_at", "deleted_at"
)
SELECT
    gen_random_uuid(), c."customer_code", c."id", c."name",
    c."phone", c."alternate_phone", c."email", c."address", c."subdistrict",
    c."city", c."province", c."postal_code", c."country",
    c."id_type", c."id_number", c."tax_id", c."tax_name", c."tax_id_type",
    c."tax_address", c."id_tku", c."tax_transaction_detail", c."notes",
    c."is_active", c."created_at", c."updated_at", c."deleted_at"
FROM "customers" c
WHERE c."customer_type" = 'wholesale'
  AND (
    EXISTS (SELECT 1 FROM "products" p WHERE p."supplier_id" = c."id")
    OR EXISTS (SELECT 1 FROM "purchase_orders" po WHERE po."supplier_id" = c."id")
    OR EXISTS (SELECT 1 FROM "purchase_returns" pr WHERE pr."supplier_id" = c."id")
    OR EXISTS (SELECT 1 FROM "stock_ins" si WHERE si."supplier_id" = c."id")
  )
  AND NOT EXISTS (SELECT 1 FROM "suppliers" s WHERE s."legacy_customer_id" = c."id");

-- Repoint buy-side FKs from legacy customer UUIDs to new supplier UUIDs.
-- Each UPDATE only matches legacy customer ids, so re-runs are no-ops.
--
-- Orphan guard: every remaining buy-side supplier_id must resolve to a
-- migrated supplier row (by fresh id on re-runs, by legacy id on first run).
-- Fails loudly with a count instead of a raw FK error at constraint time;
-- map the stragglers into suppliers first, then re-run (backfill is idempotent).
DO $$
DECLARE
  v_orphans integer;
BEGIN
  SELECT COUNT(*) INTO v_orphans
  FROM (
    SELECT p.supplier_id AS sid FROM products p WHERE p.supplier_id IS NOT NULL
    UNION ALL
    SELECT po.supplier_id FROM purchase_orders po
    UNION ALL
    SELECT pr.supplier_id FROM purchase_returns pr
  ) refs
  WHERE NOT EXISTS (
    SELECT 1 FROM suppliers s WHERE s.id = refs.sid OR s.legacy_customer_id = refs.sid
  );
  IF v_orphans > 0 THEN
    RAISE EXCEPTION 'IGDERP-381: % buy-side rows reference customers that were not migrated to suppliers. Map them into suppliers first, then re-run.', v_orphans;
  END IF;
END $$;

-- FK SWAP FIRST: drop the customers-bound constraints before repointing.
-- The repoint writes fresh supplier UUIDs the old FK would reject, and the
-- new FK would reject the legacy customer UUIDs — so the swap straddles
-- the repoint (drop → repoint → add). Runs in one transaction.
ALTER TABLE "products" DROP CONSTRAINT IF EXISTS "products_supplier_id_fkey";
ALTER TABLE "purchase_orders" DROP CONSTRAINT IF EXISTS "purchase_orders_supplier_id_fkey";
ALTER TABLE "purchase_returns" DROP CONSTRAINT IF EXISTS "purchase_returns_supplier_id_fkey";

UPDATE "products" p
SET "supplier_id" = s."id"
FROM "suppliers" s
WHERE s."legacy_customer_id" = p."supplier_id";

UPDATE "purchase_orders" po
SET "supplier_id" = s."id"
FROM "suppliers" s
WHERE s."legacy_customer_id" = po."supplier_id";

UPDATE "purchase_returns" pr
SET "supplier_id" = s."id"
FROM "suppliers" s
WHERE s."legacy_customer_id" = pr."supplier_id";

UPDATE "stock_ins" si
SET "supplier_id" = s."id"
FROM "suppliers" s
WHERE s."legacy_customer_id" = si."supplier_id";

-- Retarget FK constraints from customers(id) to suppliers(id).
-- The repoint above ran unconstrained; the new FKs now validate every row.
ALTER TABLE "products" ADD CONSTRAINT "products_supplier_id_fkey"
  FOREIGN KEY ("supplier_id") REFERENCES "suppliers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "purchase_orders" ADD CONSTRAINT "purchase_orders_supplier_id_fkey"
  FOREIGN KEY ("supplier_id") REFERENCES "suppliers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "purchase_returns" ADD CONSTRAINT "purchase_returns_supplier_id_fkey"
  FOREIGN KEY ("supplier_id") REFERENCES "suppliers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- ---------------------------------------------------------------------------
-- DOWNGRADE (run manually, in this order; no data loss — supplier rows and
-- their codes survive in the suppliers table until the final DELETE).
-- Same straddle rule as the upgrade: drop the suppliers-bound FKs FIRST
-- (the legacy customer UUIDs would violate them), repoint, then re-add
-- the customers-bound FKs:
--
-- ALTER TABLE "products" DROP CONSTRAINT "products_supplier_id_fkey";
-- ALTER TABLE "purchase_orders" DROP CONSTRAINT "purchase_orders_supplier_id_fkey";
-- ALTER TABLE "purchase_returns" DROP CONSTRAINT "purchase_returns_supplier_id_fkey";
--
-- UPDATE "products" p SET "supplier_id" = s."legacy_customer_id"
-- FROM "suppliers" s WHERE s."id" = p."supplier_id";
-- UPDATE "purchase_orders" po SET "supplier_id" = s."legacy_customer_id"
-- FROM "suppliers" s WHERE s."id" = po."supplier_id";
-- UPDATE "purchase_returns" pr SET "supplier_id" = s."legacy_customer_id"
-- FROM "suppliers" s WHERE s."id" = pr."supplier_id";
-- UPDATE "stock_ins" si SET "supplier_id" = s."legacy_customer_id"
-- FROM "suppliers" s WHERE s."id" = si."supplier_id";
-- ALTER TABLE "products" ADD CONSTRAINT "products_supplier_id_fkey"
--   FOREIGN KEY ("supplier_id") REFERENCES "customers"("id") ON DELETE SET NULL ON UPDATE CASCADE;
-- ALTER TABLE "purchase_orders" ADD CONSTRAINT "purchase_orders_supplier_id_fkey"
--   FOREIGN KEY ("supplier_id") REFERENCES "customers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
-- ALTER TABLE "purchase_returns" ADD CONSTRAINT "purchase_returns_supplier_id_fkey"
--   FOREIGN KEY ("supplier_id") REFERENCES "customers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
-- DELETE FROM "suppliers";
-- ---------------------------------------------------------------------------
