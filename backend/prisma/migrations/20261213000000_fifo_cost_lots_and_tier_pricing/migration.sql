-- IGDERP-385: selling/min price now derive from product_tier_prices (pivot),
-- and stock costing moves to FIFO lots (stock_lots / stock_lot_consumptions).

-- 1. Backfill rank0 (USER) price rows from products.selling_price -------------
INSERT INTO product_tier_prices (id, product_id, tier_id, price, created_at)
SELECT gen_random_uuid()::text, p.id, t.id, p.selling_price, now()
FROM products p
CROSS JOIN LATERAL (
  SELECT id FROM customer_tiers
  WHERE level = 0 AND deleted_at IS NULL
  ORDER BY created_at ASC
  LIMIT 1
) t
WHERE p.deleted_at IS NULL
  AND p.selling_price IS NOT NULL
  AND NOT EXISTS (
    SELECT 1
    FROM product_tier_prices ptp
    JOIN customer_tiers ct ON ct.id = ptp.tier_id
    WHERE ptp.product_id = p.id AND ct.level = 0 AND ct.deleted_at IS NULL
  );

-- 2. Backfill rank1 (SILVER) price rows from products.min_selling_price ------
INSERT INTO product_tier_prices (id, product_id, tier_id, price, created_at)
SELECT gen_random_uuid()::text, p.id, t.id, p.min_selling_price, now()
FROM products p
CROSS JOIN LATERAL (
  SELECT id FROM customer_tiers
  WHERE level = 1 AND deleted_at IS NULL
  ORDER BY created_at ASC
  LIMIT 1
) t
WHERE p.deleted_at IS NULL
  AND p.min_selling_price IS NOT NULL
  AND p.min_selling_price > 0
  AND NOT EXISTS (
    SELECT 1
    FROM product_tier_prices ptp
    JOIN customer_tiers ct ON ct.id = ptp.tier_id
    WHERE ptp.product_id = p.id AND ct.level = 1 AND ct.deleted_at IS NULL
  );

-- 3. Drop the now-derived product price columns -------------------------------
ALTER TABLE products DROP COLUMN IF EXISTS selling_price;
ALTER TABLE products DROP COLUMN IF EXISTS min_selling_price;

-- 4. FIFO cost layers ---------------------------------------------------------
CREATE TABLE IF NOT EXISTS stock_lots (
  id                TEXT NOT NULL DEFAULT gen_random_uuid()::text,
  product_id        TEXT NOT NULL,
  warehouse_id      TEXT NOT NULL,
  source_type       TEXT NOT NULL,
  source_id         TEXT,
  source_number     TEXT,
  supplier_id       TEXT,
  unit_cost         DECIMAL(15,2) NOT NULL,
  quantity_received DECIMAL(15,3) NOT NULL,
  quantity_remaining DECIMAL(15,3) NOT NULL,
  received_at       TIMESTAMP(3) NOT NULL,
  last_moved_at     TIMESTAMP(3),
  created_at        TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at        TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT stock_lots_pkey PRIMARY KEY (id),
  CONSTRAINT stock_lots_product_id_fkey FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT stock_lots_warehouse_id_fkey FOREIGN KEY (warehouse_id) REFERENCES warehouses(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT stock_lots_supplier_id_fkey FOREIGN KEY (supplier_id) REFERENCES suppliers(id) ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS stock_lots_product_id_warehouse_id_received_at_idx
  ON stock_lots(product_id, warehouse_id, received_at);
CREATE INDEX IF NOT EXISTS stock_lots_warehouse_id_idx ON stock_lots(warehouse_id);
CREATE INDEX IF NOT EXISTS stock_lots_source_type_source_id_idx ON stock_lots(source_type, source_id);

CREATE TABLE IF NOT EXISTS stock_lot_consumptions (
  id             TEXT NOT NULL DEFAULT gen_random_uuid()::text,
  lot_id         TEXT NOT NULL,
  product_id     TEXT NOT NULL,
  warehouse_id   TEXT NOT NULL,
  quantity       DECIMAL(15,3) NOT NULL,
  unit_cost      DECIMAL(15,2) NOT NULL,
  reference_type TEXT NOT NULL,
  reference_id   TEXT,
  created_at     TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT stock_lot_consumptions_pkey PRIMARY KEY (id),
  CONSTRAINT stock_lot_consumptions_lot_id_fkey FOREIGN KEY (lot_id) REFERENCES stock_lots(id) ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS stock_lot_consumptions_lot_id_idx ON stock_lot_consumptions(lot_id);
CREATE INDEX IF NOT EXISTS stock_lot_consumptions_product_id_warehouse_id_idx
  ON stock_lot_consumptions(product_id, warehouse_id);
CREATE INDEX IF NOT EXISTS stock_lot_consumptions_reference_type_reference_id_idx
  ON stock_lot_consumptions(reference_type, reference_id);

-- 5. Backfill historical received cost onto PURCHASE stock movements ----------
-- (GR approve used to omit unit_cost; weighted average per (receipt, product)
-- keeps the ledger useful for the origin tab without inventing lot rows.)
WITH gr_cost AS (
  SELECT
    gri.goods_receipt_id AS gr_id,
    gri.product_id,
    SUM(gri.quantity_accepted * gri.unit_price) / NULLIF(SUM(gri.quantity_accepted), 0) AS avg_cost
  FROM goods_receipt_items gri
  GROUP BY gri.goods_receipt_id, gri.product_id
)
UPDATE stock_movements sm
SET unit_cost = gc.avg_cost
FROM gr_cost gc
WHERE sm.reference_type = 'PURCHASE'
  AND sm.reference_id = gc.gr_id
  AND sm.product_id = gc.product_id
  AND sm.unit_cost IS NULL;
