-- IGDERP-388: payment method master (canonical codes + per-surface toggles)
-- + sales return refund method column.

CREATE TABLE IF NOT EXISTS "payment_methods" (
  "id" TEXT NOT NULL,
  "code" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "is_active" BOOLEAN NOT NULL DEFAULT true,
  "is_system" BOOLEAN NOT NULL DEFAULT false,
  "show_in_pos" BOOLEAN NOT NULL DEFAULT true,
  "show_in_sr" BOOLEAN NOT NULL DEFAULT false,
  "sort_order" INTEGER NOT NULL DEFAULT 0,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "deleted_at" TIMESTAMP(3),
  CONSTRAINT "payment_methods_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "payment_methods_code_key" ON "payment_methods"("code");
CREATE INDEX IF NOT EXISTS "payment_methods_is_active_idx" ON "payment_methods"("is_active");

ALTER TABLE "sales_returns" ADD COLUMN IF NOT EXISTS "refund_method" TEXT;

-- Canonical seed rows (idempotent; admin toggles are never overwritten by
-- re-runs — update only pins the cash row as the immutable system method).
INSERT INTO "payment_methods"
  ("id", "code", "name", "is_active", "is_system", "show_in_pos", "show_in_sr", "sort_order")
VALUES
  ('b0000000-0000-4000-8000-000000000101', 'cash', 'Tunai', true, true, true, true, 0),
  ('b0000000-0000-4000-8000-000000000102', 'transfer', 'Transfer', true, false, true, true, 1),
  ('b0000000-0000-4000-8000-000000000103', 'e-wallet', 'E-Wallet', true, false, true, false, 2),
  ('b0000000-0000-4000-8000-000000000104', 'card', 'Kartu', true, false, true, false, 3),
  ('b0000000-0000-4000-8000-000000000105', 'credit', 'Kredit', true, false, false, false, 4),
  ('b0000000-0000-4000-8000-000000000106', 'deposit', 'Deposit', true, false, false, false, 5)
ON CONFLICT ("code") DO UPDATE SET "is_system" = EXCLUDED."is_system" WHERE EXCLUDED."is_system" = true;
