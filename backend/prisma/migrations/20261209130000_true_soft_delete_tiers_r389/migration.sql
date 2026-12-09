-- dev2-389 Task 2: true soft delete foundation (A + C now, B pilot on customer_tiers).
--
-- A) deletedAt is the source of truth (NULL = alive); isActive stays as a
--    separate deactivate toggle. C) deleted rows are hidden everywhere — every
--    read filters deleted_at IS NULL — with no restore endpoint (hidden forever).
--
-- This migration:
--   1. ADDs deleted_at to the 14 master tables that lacked it (idempotent,
--      backward-compatible: existing rows stay NULL = alive). Follow-up service
--      sweeps will flip each table's delete() to set deleted_at and scope all
--      reads/uniqueness checks to non-deleted rows, one table (or group) at a time.
--   2. Converts customer_tiers.code to a PARTIAL unique index (B pilot: codes
--      reusable after soft delete). The Prisma schema no longer marks
--      CustomerTier.code @unique (plain @@index only) — do NOT re-add @unique
--      or `prisma migrate` will fight this index. Future `migrate dev` runs may
--      report this partial index as drift; keep it, it is intentional and managed here.
--   3. Follow-up migrations convert the remaining tables' unique indexes the
--      same way (DROP INDEX <name>_key; CREATE UNIQUE INDEX <name>_key ...
--      WHERE deleted_at IS NULL), paired with their service sweep.

ALTER TABLE "brands" ADD COLUMN IF NOT EXISTS "deleted_at" TIMESTAMP(3);
ALTER TABLE "categories" ADD COLUMN IF NOT EXISTS "deleted_at" TIMESTAMP(3);
ALTER TABLE "product_grades" ADD COLUMN IF NOT EXISTS "deleted_at" TIMESTAMP(3);
ALTER TABLE "warehouses" ADD COLUMN IF NOT EXISTS "deleted_at" TIMESTAMP(3);
ALTER TABLE "branches" ADD COLUMN IF NOT EXISTS "deleted_at" TIMESTAMP(3);
ALTER TABLE "roles" ADD COLUMN IF NOT EXISTS "deleted_at" TIMESTAMP(3);
ALTER TABLE "working_locations" ADD COLUMN IF NOT EXISTS "deleted_at" TIMESTAMP(3);
ALTER TABLE "service_checkpoints" ADD COLUMN IF NOT EXISTS "deleted_at" TIMESTAMP(3);
ALTER TABLE "divisions" ADD COLUMN IF NOT EXISTS "deleted_at" TIMESTAMP(3);
ALTER TABLE "departments" ADD COLUMN IF NOT EXISTS "deleted_at" TIMESTAMP(3);
ALTER TABLE "positions" ADD COLUMN IF NOT EXISTS "deleted_at" TIMESTAMP(3);
ALTER TABLE "grades" ADD COLUMN IF NOT EXISTS "deleted_at" TIMESTAMP(3);
ALTER TABLE "customer_tiers" ADD COLUMN IF NOT EXISTS "deleted_at" TIMESTAMP(3);
ALTER TABLE "device_types" ADD COLUMN IF NOT EXISTS "deleted_at" TIMESTAMP(3);

-- B pilot: customer_tiers.code reusable after soft delete.
DROP INDEX IF EXISTS "customer_tiers_code_key";
CREATE UNIQUE INDEX IF NOT EXISTS "customer_tiers_code_key"
  ON "customer_tiers"("code") WHERE "deleted_at" IS NULL;
