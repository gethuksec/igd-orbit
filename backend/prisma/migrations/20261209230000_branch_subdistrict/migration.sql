-- Dropdown standardisation: Branch gains kecamatan so Supplier, Branch and
-- Customer all capture the same provinsi → kabupaten/kota → kecamatan cascade.
-- Nullable + additive: existing rows keep working, backfill is opt-in.

ALTER TABLE "branches" ADD COLUMN IF NOT EXISTS "subdistrict" TEXT;
