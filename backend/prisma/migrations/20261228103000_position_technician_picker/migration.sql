-- Add technician-picker eligibility flag to positions.
ALTER TABLE "positions"
ADD COLUMN IF NOT EXISTS "show_on_technician_picker" BOOLEAN NOT NULL DEFAULT false;

-- Backfill TC/Teknisi titles.
UPDATE "positions"
SET "show_on_technician_picker" = true
WHERE UPPER("code") = 'TC'
   OR LOWER("name") LIKE '%teknisi%';
