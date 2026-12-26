-- ============================================================
-- Phase 2 — Option C + global product-level minStock
--
-- Run this file in two steps (or together during a maintenance window):
--   Step 1: ADD COLUMN products.min_stock — run BEFORE deploying Phase 2 code.
--   Step 2: DROP redundant branch/stock columns — run AFTER Phase 2 code is live.
--
-- The repository intentionally has no Prisma migration history. This script is
-- idempotent and safe to re-run. The product_stock.min_stock backfill is guarded
-- by a column-existence check so re-runs after the column is dropped do not fail.
-- ============================================================

BEGIN;

-- ---------- 1. Global product-level minStock (run before Phase 2 deploy) ----------
ALTER TABLE products
  ADD COLUMN IF NOT EXISTS min_stock DECIMAL(15, 3);

-- Best-effort backfill: roll any existing per-branch minimum up to the product
-- level (MAX across branches) before the per-branch column is dropped. Only
-- fills products that do not already have a global min_stock.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = current_schema()
      AND table_name = 'product_stock'
      AND column_name = 'min_stock'
  ) THEN
    EXECUTE '
      UPDATE products p
      SET min_stock = agg.max_min_stock
      FROM (
        SELECT product_id, MAX(min_stock) AS max_min_stock
        FROM product_stock
        WHERE min_stock IS NOT NULL
        GROUP BY product_id
      ) agg
      WHERE p.id = agg.product_id
        AND p.min_stock IS NULL
    ';
  END IF;
END $$;

-- ---------- 2. Drop redundant stock branch/minStock columns (run after Phase 2 deploy) ----------
-- product_stock
ALTER TABLE product_stock
  DROP CONSTRAINT IF EXISTS product_stock_branch_id_fkey;
DROP INDEX IF EXISTS product_stock_branch_id_idx;
DROP INDEX IF EXISTS product_stock_reorder_point_idx;
ALTER TABLE product_stock
  DROP COLUMN IF EXISTS branch_id,
  DROP COLUMN IF EXISTS min_stock,
  DROP COLUMN IF EXISTS reorder_point;

-- stock_movements
ALTER TABLE stock_movements
  DROP CONSTRAINT IF EXISTS stock_movements_branch_id_fkey;
DROP INDEX IF EXISTS stock_movements_branch_id_idx;
ALTER TABLE stock_movements
  DROP COLUMN IF EXISTS branch_id;

-- stock_transfers
ALTER TABLE stock_transfers
  DROP CONSTRAINT IF EXISTS stock_transfers_from_branch_id_fkey,
  DROP CONSTRAINT IF EXISTS stock_transfers_to_branch_id_fkey;
DROP INDEX IF EXISTS stock_transfers_from_branch_id_idx;
DROP INDEX IF EXISTS stock_transfers_to_branch_id_idx;
ALTER TABLE stock_transfers
  DROP COLUMN IF EXISTS from_branch_id,
  DROP COLUMN IF EXISTS to_branch_id;

-- stock_opname
ALTER TABLE stock_opname
  DROP CONSTRAINT IF EXISTS stock_opname_branch_id_fkey;
DROP INDEX IF EXISTS stock_opname_branch_id_idx;
ALTER TABLE stock_opname
  DROP COLUMN IF EXISTS branch_id;

COMMIT;
