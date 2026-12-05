-- Contract import STATUS KELUARGA: family tanggungan snapshot (K-0..K-3) on employees.
-- Idempotent (IF NOT EXISTS) per repo convention; feeds TUNJ-KELUARGA later.

-- AlterTable employees: family tanggungan snapshot
ALTER TABLE "employees" ADD COLUMN IF NOT EXISTS "family_status" TEXT;
