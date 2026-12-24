-- 20261224120000_contract_single_draft_active
-- Enforces the contract invariant: at most 1 draft and 1 active contract per employee.
--
-- IMPORTANT: run backend/prisma/audits/contract_single_draft_active_audit.sql first
-- and clean any existing duplicate draft/active contracts per employee.
-- This migration is intentionally expected to fail if duplicates remain.
-- Prisma schema cannot express partial unique indexes; these live in SQL only.

-- CreateIndex (idempotent: db push environments may already carry them)
CREATE UNIQUE INDEX IF NOT EXISTS "contracts_employee_id_draft_key"
  ON "contracts" ("employee_id")
  WHERE "status" = 'draft';

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "contracts_employee_id_active_key"
  ON "contracts" ("employee_id")
  WHERE "status" = 'active';
