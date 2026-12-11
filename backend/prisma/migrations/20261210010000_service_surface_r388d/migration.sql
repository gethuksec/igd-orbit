-- IGDERP-388d: service surface toggle for payment methods (Smart Repair payments).
-- Additive + idempotent: new nullable-by-default column, then backfill the
-- methods the service "Terima Pembayaran" dialog offered before the master
-- (cash / transfer / e-wallet incl. legacy qris alias).
ALTER TABLE "payment_methods"
  ADD COLUMN IF NOT EXISTS "show_in_service" BOOLEAN NOT NULL DEFAULT false;

UPDATE "payment_methods"
SET "show_in_service" = true
WHERE "code" IN ('cash', 'transfer', 'e-wallet')
  AND "deleted_at" IS NULL;
