-- ============================================================
-- Outlet Bad Stock warehouses (OUTLET/BAD, one active per outlet)
-- Apply this file BEFORE the app serves the outlet-BAD code (db-push
-- workflow: hand-SQL first; schema.prisma needs NO structural change —
-- only the CHECK constraint + unique index below change).
--
-- Extends the IGDERP-86 / IGDERP-159 warehouse invariants: BAD is no
-- longer SYSTEM-only. Each outlet may own at most one active Bad Stock
-- warehouse; SYSTEM warehouses stay outlet-less and single-active per
-- type (central-good / central-bad / marketplace).
-- Idempotent — safe to re-run.
-- ============================================================

BEGIN;

-- ---------- 1. Widen the scope/type CHECK (allow OUTLET/BAD) ----------
ALTER TABLE warehouses
  DROP CONSTRAINT IF EXISTS warehouses_scope_type_check;
ALTER TABLE warehouses
  ADD CONSTRAINT warehouses_scope_type_check CHECK (
    (scope = 'SYSTEM' AND type IN ('GOOD', 'BAD') AND outlet_id IS NULL)
    OR
    (scope = 'OUTLET' AND type IN ('GOOD', 'BAD') AND outlet_id IS NOT NULL)
  );

-- ---------- 2. One active bad stock per outlet ----------
DROP INDEX IF EXISTS warehouses_single_active_outlet_bad_key;
CREATE UNIQUE INDEX warehouses_single_active_outlet_bad_key
  ON warehouses (outlet_id)
  WHERE scope = 'OUTLET' AND type = 'BAD' AND is_active = true;

COMMIT;

-- Verify:
--   SELECT code, name, type, scope, outlet_id FROM warehouses WHERE type = 'BAD';
--   → CENTRAL-BAD (BAD/SYSTEM, NULL) + one BAD/OUTLET row per outlet (max)
