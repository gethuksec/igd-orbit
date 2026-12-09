-- Dropdown standardisation: Warehouse gains kecamatan + provinsi so the
-- warehouse address uses the same provinsi → kabupaten/kota → kecamatan
-- cascade as Customer, Supplier and Branch.
-- Nullable + additive: existing rows keep working, backfill is opt-in.

ALTER TABLE "warehouses" ADD COLUMN IF NOT EXISTS "subdistrict" TEXT;
ALTER TABLE "warehouses" ADD COLUMN IF NOT EXISTS "province" TEXT;
