-- 20261224143000_branch_type_non_sales
-- Additive: Branch.type defaults to SALES; NON_SALES branches are non-selling.

ALTER TABLE "branches" ADD COLUMN IF NOT EXISTS "type" TEXT NOT NULL DEFAULT 'SALES';
CREATE INDEX IF NOT EXISTS "branches_type_idx" ON "branches"("type");
