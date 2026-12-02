-- IGDERP-334: capability-enforced POS dates (nullable, no backfill needed)
ALTER TABLE "sales_transactions" ADD COLUMN IF NOT EXISTS "invoice_date" DATE;
ALTER TABLE "sales_transactions" ADD COLUMN IF NOT EXISTS "due_date" DATE;
