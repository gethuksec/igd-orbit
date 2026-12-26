-- Backfill active retail customers with no tier to the lowest active,
-- non-deleted CustomerTier (rankTiers ordering: level ASC, then code rank
-- USER < SILVER < GOLD < PLATINUM < others, then UPPER(code)).
-- Excludes soft-deleted customers, branch-linked/OUT-% outlet customers,
-- and legacy supplier anchor rows. Idempotent: only touches tier_id IS NULL.
UPDATE "customers"
SET
  "tier_id" = (
    SELECT "id"
    FROM "customer_tiers"
    WHERE "is_active" = true
      AND "deleted_at" IS NULL
    ORDER BY
      "level" ASC,
      CASE UPPER("code")
        WHEN 'USER' THEN 0
        WHEN 'SILVER' THEN 1
        WHEN 'GOLD' THEN 2
        WHEN 'PLATINUM' THEN 3
        ELSE 4
      END ASC,
      UPPER("code") ASC
    LIMIT 1
  ),
  "updated_at" = NOW()
WHERE "tier_id" IS NULL
  AND "deleted_at" IS NULL
  AND "linked_branch_id" IS NULL
  AND "customer_code" NOT LIKE 'OUT-%'
  AND "id" NOT IN (
    SELECT "legacy_customer_id"
    FROM "suppliers"
    WHERE "legacy_customer_id" IS NOT NULL
  )
  AND EXISTS (
    SELECT 1
    FROM "customer_tiers"
    WHERE "is_active" = true
      AND "deleted_at" IS NULL
  );
