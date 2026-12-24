-- contract_single_draft_active_audit.sql
-- Read-only audit for the contract invariant (max 1 draft + 1 active per employee).
-- Run before migration 20261224120000_contract_single_draft_active.
-- No DELETEs or UPDATEs: use these results to clean duplicates manually.

-- 1) Employees with more than one DRAFT contract (all offending rows).
WITH dup_draft AS (
  SELECT employee_id
  FROM contracts
  WHERE status = 'draft'
  GROUP BY employee_id
  HAVING COUNT(*) > 1
)
SELECT
  c.employee_id,
  e.nip,
  u.full_name,
  u.email,
  c.id AS contract_id,
  c.contract_number,
  c.type,
  c.status,
  c.start_date,
  c.end_date,
  c.created_at
FROM contracts c
JOIN dup_draft d ON d.employee_id = c.employee_id
LEFT JOIN employees e ON e.id = c.employee_id
LEFT JOIN users u ON u.id = e.user_id
WHERE c.status = 'draft'
ORDER BY c.employee_id, c.created_at, c.id;

-- 2) Employees with more than one ACTIVE contract (all offending rows).
WITH dup_active AS (
  SELECT employee_id
  FROM contracts
  WHERE status = 'active'
  GROUP BY employee_id
  HAVING COUNT(*) > 1
)
SELECT
  c.employee_id,
  e.nip,
  u.full_name,
  u.email,
  c.id AS contract_id,
  c.contract_number,
  c.type,
  c.status,
  c.start_date,
  c.end_date,
  c.created_at
FROM contracts c
JOIN dup_active d ON d.employee_id = c.employee_id
LEFT JOIN employees e ON e.id = c.employee_id
LEFT JOIN users u ON u.id = e.user_id
WHERE c.status = 'active'
ORDER BY c.employee_id, c.created_at, c.id;

-- 3) Counts summary: duplicate employees and offending contract rows per status.
SELECT
  status,
  COUNT(*) AS duplicate_employees,
  SUM(contract_count) AS offending_contract_rows
FROM (
  SELECT employee_id, status, COUNT(*) AS contract_count
  FROM contracts
  WHERE status IN ('draft', 'active')
  GROUP BY employee_id, status
  HAVING COUNT(*) > 1
) dup
GROUP BY status
ORDER BY status;
