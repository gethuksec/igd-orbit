-- First-login cutover (email-first flow): every non-deleted user sets their
-- own password on next login — except SUPERADMIN / OWNER role holders, who
-- keep their current passwords and are never forced.
-- Idempotent: only flips rows that are still false; re-runs are no-ops.
-- Only deleted rows are skipped (inactive users are flipped too — they set a
-- password after reactivation instead of reusing a stale one).

UPDATE "users" u
SET "must_change_password" = true
WHERE u."deleted_at" IS NULL
  AND u."must_change_password" = false
  AND NOT EXISTS (
    SELECT 1
    FROM "user_branches" ub
    JOIN "roles" r ON r."id" = ub."role_id"
    WHERE ub."user_id" = u."id"
      AND r."code" IN ('SUPERADMIN', 'OWNER')
  );
