-- AlterTable
ALTER TABLE "sales_transactions" ADD COLUMN IF NOT EXISTS "is_shipped" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "sales_transactions" ADD COLUMN IF NOT EXISTS "expedition_id" TEXT;
ALTER TABLE "sales_transactions" ADD COLUMN IF NOT EXISTS "shipping_cost" DECIMAL(15, 2) NOT NULL DEFAULT 0;
ALTER TABLE "sales_transactions" ADD COLUMN IF NOT EXISTS "tracking_number" TEXT;
ALTER TABLE "sales_transactions" ADD COLUMN IF NOT EXISTS "shipping_address" TEXT;

-- CreateIndex
CREATE INDEX IF NOT EXISTS "sales_transactions_expedition_id_idx" ON "sales_transactions"("expedition_id");

-- AddForeignKey
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'sales_transactions_expedition_id_fkey'
  ) THEN
    ALTER TABLE "sales_transactions"
      ADD CONSTRAINT "sales_transactions_expedition_id_fkey"
      FOREIGN KEY ("expedition_id") REFERENCES "expeditions"("id")
      ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

-- Seed COA 8100-002 (Pendapatan Pengiriman / Ongkir) under 8000 (Pendapatan Lain-lain)
INSERT INTO "chart_of_accounts" (
  "id", "code", "name", "account_type", "account_sub_type", "parent_id",
  "is_header", "is_active", "description", "created_at", "updated_at"
)
SELECT
  gen_random_uuid()::text,
  '8100-002',
  'Pendapatan Pengiriman / Ongkir',
  'REVENUE',
  'Pendapatan lain-lain',
  (SELECT "id" FROM "chart_of_accounts" WHERE "code" = '8000' LIMIT 1),
  false,
  true,
  'pendapatan ongkos kirim penjualan',
  NOW(),
  NOW()
WHERE NOT EXISTS (
  SELECT 1 FROM "chart_of_accounts" WHERE "code" = '8100-002'
);

-- Seed global CoA mapping SALES_SHIPPING
INSERT INTO "coa_mappings" (
  "id", "mapping_key", "scope_key", "module", "label", "description",
  "branch_id", "coa_id", "allowed_account_types", "is_system",
  "created_at", "updated_at"
)
SELECT
  gen_random_uuid()::text,
  'SALES_SHIPPING',
  'GLOBAL',
  'SALES_POS',
  'Pendapatan Pengiriman / Ongkir',
  'Akun kredit untuk ongkir yang ditagihkan ke pelanggan pada transaksi POS/Penjualan',
  NULL,
  (SELECT "id" FROM "chart_of_accounts" WHERE "code" = '8100-002' LIMIT 1),
  ARRAY['REVENUE', 'LIABILITY']::text[],
  true,
  NOW(),
  NOW()
WHERE EXISTS (
  SELECT 1 FROM "chart_of_accounts" WHERE "code" = '8100-002'
)
AND NOT EXISTS (
  SELECT 1 FROM "coa_mappings" WHERE "mapping_key" = 'SALES_SHIPPING' AND "scope_key" = 'GLOBAL'
);
