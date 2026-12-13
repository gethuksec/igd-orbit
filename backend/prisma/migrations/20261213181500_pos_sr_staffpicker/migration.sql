-- IGDERP-393: PoS CS picker + SmartRepair Recipient.
-- Warehouse PoS/SR usability + sector; Position picker eligibility; ServiceOrder recipient staff.
-- Idempotent: safe to re-run and converges across migrate-deploy / db-push apply paths.

-- ── Warehouse flags ──
ALTER TABLE warehouses ADD COLUMN IF NOT EXISTS show_on_pos BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE warehouses ADD COLUMN IF NOT EXISTS show_on_sr BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE warehouses ADD COLUMN IF NOT EXISTS sector TEXT NOT NULL DEFAULT 'GENERAL';

-- BAD (central damaged-stock) is never sellable from PoS or SR.
UPDATE warehouses SET show_on_pos = FALSE, show_on_sr = FALSE WHERE type = 'BAD';

-- Sector backfill from code suffix (admin can retick afterwards).
UPDATE warehouses SET sector = 'SALES' WHERE code LIKE '%-SLS';
UPDATE warehouses SET sector = 'SERVICE' WHERE code LIKE '%-SPR';

-- ── Position picker eligibility ──
ALTER TABLE positions ADD COLUMN IF NOT EXISTS show_on_pos_picker BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE positions ADD COLUMN IF NOT EXISTS show_on_sr_picker BOOLEAN NOT NULL DEFAULT FALSE;

-- PoS Sales picker default: CS-side chain + store leadership (NOT SE — client: "bukan SE").
UPDATE positions SET show_on_pos_picker = TRUE WHERE code IN
  ('CS', 'CR', 'FL', 'HS', 'AS-SE', 'AS-SRV',
   'SPV-MKT', 'SPV-SC', 'SPV-FO', 'SPV-HRD',
   'MU', 'MM', 'MO', 'MS');

-- SR Recipient picker default: same chain + SE.
UPDATE positions SET show_on_sr_picker = TRUE WHERE code IN
  ('CS', 'CR', 'FL', 'SE', 'HS', 'AS-SE', 'AS-SRV',
   'SPV-MKT', 'SPV-SC', 'SPV-FO', 'SPV-HRD',
   'MU', 'MM', 'MO', 'MS');

-- ── ServiceOrder recipient staff ──
ALTER TABLE service_orders ADD COLUMN IF NOT EXISTS recipient_staff_id TEXT;
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'service_orders_recipient_staff_id_fkey'
  ) THEN
    ALTER TABLE service_orders
      ADD CONSTRAINT service_orders_recipient_staff_id_fkey
      FOREIGN KEY (recipient_staff_id) REFERENCES users(id) ON DELETE SET NULL;
  END IF;
END $$;
CREATE INDEX IF NOT EXISTS idx_service_orders_recipient_staff_id ON service_orders(recipient_staff_id);
