-- Add stock-request picker eligibility flag to positions.
ALTER TABLE "positions"
ADD COLUMN IF NOT EXISTS "show_on_stock_request_picker" BOOLEAN NOT NULL DEFAULT false;

-- Backfill ASA/CS/CSO/SE titles (plus matching names) for intake outlet picker.
UPDATE "positions"
SET "show_on_stock_request_picker" = true
WHERE UPPER("code") IN ('ASA', 'CS', 'CSO', 'SE')
   OR LOWER("name") LIKE '%sales executive%'
   OR LOWER("name") LIKE '%customer service%';
