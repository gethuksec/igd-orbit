-- IGDERP-340: flag the seeded central marketplace warehouse.
-- The seed upsert now writes is_marketplace=true for CENTRAL-MP, but rows
-- created by older seeds backfill here so live databases match fresh ones.
-- Single-active invariant is enforced by the service layer, not the DB.
UPDATE "warehouses" SET "is_marketplace" = true WHERE "code" = 'CENTRAL-MP';
