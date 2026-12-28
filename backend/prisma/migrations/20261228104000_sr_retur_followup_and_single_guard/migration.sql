-- Follow-up SR chain (-C1 -> -C2) + single non-rejected return per SR invoice.
ALTER TABLE "service_orders" ADD COLUMN IF NOT EXISTS "parent_service_order_id" TEXT;

CREATE INDEX IF NOT EXISTS "service_orders_parent_service_order_id_idx"
  ON "service_orders"("parent_service_order_id");

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'service_orders_parent_service_order_id_fkey'
  ) THEN
    ALTER TABLE "service_orders"
      ADD CONSTRAINT "service_orders_parent_service_order_id_fkey"
      FOREIGN KEY ("parent_service_order_id") REFERENCES "service_orders"("id")
      ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

-- Backfill parentServiceOrderId from existing re-service returns.
UPDATE "service_orders" AS child
SET "parent_service_order_id" = sr."service_order_id"
FROM "service_returns" AS sr
WHERE sr."new_service_order_id" = child."id"
  AND child."parent_service_order_id" IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS "service_returns_new_service_order_id_key"
  ON "service_returns"("new_service_order_id")
  WHERE "new_service_order_id" IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS "service_returns_service_order_non_rejected_uidx"
  ON "service_returns"("service_order_id")
  WHERE "status" <> 'rejected';
