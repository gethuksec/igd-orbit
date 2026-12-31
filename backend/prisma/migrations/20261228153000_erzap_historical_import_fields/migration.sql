-- Historical import fields for sales transactions, items, and returns.
ALTER TABLE "sales_transaction_items"
  ADD COLUMN IF NOT EXISTS "unit_cost" DECIMAL(15, 2);

ALTER TABLE "sales_transactions"
  ADD COLUMN IF NOT EXISTS "import_batch_id" TEXT;

ALTER TABLE "sales_returns"
  ADD COLUMN IF NOT EXISTS "import_batch_id" TEXT;

CREATE INDEX IF NOT EXISTS "sales_transactions_import_batch_id_idx"
  ON "sales_transactions"("import_batch_id");

CREATE INDEX IF NOT EXISTS "sales_returns_import_batch_id_idx"
  ON "sales_returns"("import_batch_id");
