-- IGDERP-385: drop Customer.customerType column (type lives on POS now).
-- Customer create/update/list/import/export no longer read or write it.
-- Idempotent: DROP COLUMN IF EXISTS (drops the backing index with it).

ALTER TABLE "customers" DROP COLUMN IF EXISTS "customer_type";
