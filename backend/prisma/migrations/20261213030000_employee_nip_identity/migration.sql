-- IGDERP-298 (option C): NIP is the ONLY employee number.
--
-- Before: employees.employee_code carried the payroll NIP for imported staff
-- and an auto-generated EMP-XXXX for hand-created staff, while employees.nik
-- was a second, frequently-empty NIP column. Now employee_code disappears and
-- nik is the single identity used by contract import matching, approvals,
-- payroll/KPI/attendance displays and the employee PWA.
--
-- Idempotent: safe to re-run.
-- Pre-flight (already applied on prod 2026-12-13): every employee that had a
-- payroll code got nik = employee_code before this migration.

ALTER TABLE "employees" DROP COLUMN IF EXISTS "employee_code";
