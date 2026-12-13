-- IGDERP-298 follow-up: rename NIP storage nik -> nip.
--
-- The employee number is the payroll NIP everywhere (labels, payloads,
-- import matching). This renames the storage to match the domain term.
-- Idempotent: safe to re-run. Requires 20261213030000 (which dropped
-- employees.employee_code) to have applied first.

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'employees' AND column_name = 'nik'
  ) THEN
    ALTER TABLE "employees" RENAME COLUMN "nik" TO "nip";
  END IF;
  IF EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'employees_nik_key') THEN
    ALTER TABLE "employees" RENAME CONSTRAINT "employees_nik_key" TO "employees_nip_key";
  END IF;
END $$;
