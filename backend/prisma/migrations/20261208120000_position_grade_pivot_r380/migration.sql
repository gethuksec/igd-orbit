-- IGDERP-380: position-grade pivot (ditch positions.gradeId).
-- One row per title; allowed rungs live on position_grades (staff G1-G6,
-- L0-L5 G1 only). Contracts keep gradeId as the chosen-rung snapshot.
-- Prod at migration time has 0 employees / 0 contracts, but the repoint
-- steps below keep dev boxes with live data safe too.

-- CreateTable position_grades
CREATE TABLE "position_grades" (
    "id" TEXT NOT NULL,
    "position_id" TEXT NOT NULL,
    "grade_id" TEXT NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "position_grades_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "position_grades_position_id_grade_id_key" ON "position_grades"("position_id", "grade_id");
CREATE INDEX "position_grades_position_id_idx" ON "position_grades"("position_id");
CREATE INDEX "position_grades_grade_id_idx" ON "position_grades"("grade_id");

ALTER TABLE "position_grades" ADD CONSTRAINT "position_grades_position_id_fkey" FOREIGN KEY ("position_id") REFERENCES "positions"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "position_grades" ADD CONSTRAINT "position_grades_grade_id_fkey" FOREIGN KEY ("grade_id") REFERENCES "grades"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Backfill 1: every position that carries its own gradeId keeps it as a pivot row.
INSERT INTO "position_grades" ("id", "position_id", "grade_id", "is_active")
SELECT gen_random_uuid(), p."id", p."grade_id", p."is_active"
FROM "positions" p
WHERE p."grade_id" IS NOT NULL
ON CONFLICT ("position_id", "grade_id") DO NOTHING;

-- Backfill 2: staff rung rows (FAMILY-n) donate their grade to the family base.
INSERT INTO "position_grades" ("id", "position_id", "grade_id", "is_active")
SELECT gen_random_uuid(), base."id", rung."grade_id", (rung."is_active" AND base."is_active")
FROM "positions" rung
JOIN "positions" base ON base."code" = regexp_replace(rung."code", '-\d$', '')
WHERE rung."rank" = 6
  AND rung."code" ~ '-\d$'
  AND rung."grade_id" IS NOT NULL
ON CONFLICT ("position_id", "grade_id") DO NOTHING;

-- Backfill 3: staff bases with gaps get the full G1-G6 ladder.
INSERT INTO "position_grades" ("id", "position_id", "grade_id", "is_active")
SELECT gen_random_uuid(), p."id", g."id", true
FROM "positions" p
CROSS JOIN "grades" g
WHERE p."rank" = 6
  AND p."code" !~ '-\d$'
  AND p."code" NOT LIKE 'POS-%'
  AND g."is_active" = true
ON CONFLICT ("position_id", "grade_id") DO NOTHING;

-- Backfill 4: non-staff titles without a pivot get G1.
INSERT INTO "position_grades" ("id", "position_id", "grade_id", "is_active")
SELECT gen_random_uuid(), p."id", g."id", true
FROM "positions" p
JOIN "grades" g ON g."code" = 'G1'
LEFT JOIN "position_grades" pg ON pg."position_id" = p."id"
WHERE p."rank" <> 6
  AND pg."id" IS NULL
ON CONFLICT ("position_id", "grade_id") DO NOTHING;

-- Repoint employees on rung rows to the family base (grade then resolves
-- via the employee's active contract grade).
UPDATE "employees" e
SET "position_id" = base."id"
FROM "positions" rung
JOIN "positions" base ON base."code" = regexp_replace(rung."code", '-\d$', '')
WHERE e."position_id" = rung."id"
  AND rung."rank" = 6
  AND rung."code" ~ '-\d$';

-- Repoint contracts on rung rows to the family base, keeping the rung grade
-- as the snapshot when the contract has none.
UPDATE "contracts" c
SET "position_id" = base."id",
    "grade_id" = COALESCE(c."grade_id", rung."grade_id")
FROM "positions" rung
JOIN "positions" base ON base."code" = regexp_replace(rung."code", '-\d$', '')
WHERE c."position_id" = rung."id"
  AND rung."rank" = 6
  AND rung."code" ~ '-\d$';

-- Collapse: delete staff rung rows now that the base carries the pivot.
DELETE FROM "positions" rung
USING "positions" base
WHERE base."code" = regexp_replace(rung."code", '-\d$', '')
  AND rung."rank" = 6
  AND rung."code" ~ '-\d$'
  AND rung."id" <> base."id";

-- Non-seeder titles (created 2026-12-08 outside the seeder) are re-homed
-- onto proper base codes. Roles WH / CS_CR / AS and division DIV-539B1F79
-- already exist on prod; the guards below make this a no-op where present.
INSERT INTO "divisions" ("id", "code", "name", "department_id", "is_active", "created_at", "updated_at")
SELECT gen_random_uuid(), 'DIV-539B1F79', 'Service & Sales', d."id", true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
FROM "departments" d
WHERE d."code" = 'DEPT-OPS'
  AND NOT EXISTS (SELECT 1 FROM "divisions" WHERE "code" = 'DIV-539B1F79');

INSERT INTO "positions" ("id", "code", "name", "rank", "division_id", "department_id", "parent_position_id", "default_role_id", "is_active", "created_at", "updated_at")
SELECT gen_random_uuid(), 'WH', 'STAFF WAREHOUSE', 6,
       (SELECT "id" FROM "divisions" WHERE "code" = 'DIV-SUP-SC'),
       (SELECT "id" FROM "departments" WHERE "code" = 'DEPT-SUP'),
       (SELECT "id" FROM "positions" WHERE "code" = 'SPV-SC'),
       (SELECT "id" FROM "roles" WHERE "code" = 'WH'),
       true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
WHERE NOT EXISTS (SELECT 1 FROM "positions" WHERE "code" = 'WH');

INSERT INTO "positions" ("id", "code", "name", "rank", "division_id", "department_id", "parent_position_id", "default_role_id", "is_active", "created_at", "updated_at")
SELECT gen_random_uuid(), 'CS_CR', 'STAFF CUSTOMER SERVICE & CASHIER', 6,
       (SELECT "id" FROM "divisions" WHERE "code" = 'DIV-539B1F79'),
       (SELECT "id" FROM "departments" WHERE "code" = 'DEPT-OPS'),
       (SELECT "id" FROM "positions" WHERE "code" = 'HS'),
       (SELECT "id" FROM "roles" WHERE "code" = 'CS_CR'),
       true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
WHERE NOT EXISTS (SELECT 1 FROM "positions" WHERE "code" = 'CS_CR');

INSERT INTO "positions" ("id", "code", "name", "rank", "division_id", "department_id", "parent_position_id", "default_role_id", "is_active", "created_at", "updated_at")
SELECT gen_random_uuid(), 'AS', 'ASSISTANT STORE SERVICE & SALES', 5,
       (SELECT "id" FROM "divisions" WHERE "code" = 'DIV-539B1F79'),
       (SELECT "id" FROM "departments" WHERE "code" = 'DEPT-OPS'),
       (SELECT "id" FROM "positions" WHERE "code" = 'HS'),
       (SELECT "id" FROM "roles" WHERE "code" = 'AS'),
       true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
WHERE NOT EXISTS (SELECT 1 FROM "positions" WHERE "code" = 'AS');

-- Pivot rows for the re-homed bases (staff G1-G6, non-staff G1).
INSERT INTO "position_grades" ("id", "position_id", "grade_id", "is_active")
SELECT gen_random_uuid(), p."id", g."id", true
FROM "positions" p
CROSS JOIN "grades" g
WHERE p."code" IN ('WH', 'CS_CR')
  AND g."is_active" = true
ON CONFLICT ("position_id", "grade_id") DO NOTHING;

INSERT INTO "position_grades" ("id", "position_id", "grade_id", "is_active")
SELECT gen_random_uuid(), p."id", g."id", true
FROM "positions" p
JOIN "grades" g ON g."code" = 'G1'
WHERE p."code" = 'AS'
ON CONFLICT ("position_id", "grade_id") DO NOTHING;

-- Repoint any employees/contracts sitting on the old POS-% rows.
UPDATE "employees" e SET "position_id" = (SELECT "id" FROM "positions" WHERE "code" = 'WH')
FROM "positions" p
WHERE e."position_id" = p."id" AND p."name" LIKE 'STAFF WAREHOUSE%';

UPDATE "contracts" c SET "position_id" = (SELECT "id" FROM "positions" WHERE "code" = 'WH'),
    "grade_id" = COALESCE(c."grade_id", p."grade_id")
FROM "positions" p
WHERE c."position_id" = p."id" AND p."name" LIKE 'STAFF WAREHOUSE%';

UPDATE "employees" e SET "position_id" = (SELECT "id" FROM "positions" WHERE "code" = 'CS_CR')
FROM "positions" p
WHERE e."position_id" = p."id" AND p."name" LIKE 'STAFF CUSTOMER SERVICE & CASHIER%';

UPDATE "contracts" c SET "position_id" = (SELECT "id" FROM "positions" WHERE "code" = 'CS_CR'),
    "grade_id" = COALESCE(c."grade_id", p."grade_id")
FROM "positions" p
WHERE c."position_id" = p."id" AND p."name" LIKE 'STAFF CUSTOMER SERVICE & CASHIER%';

UPDATE "employees" e SET "position_id" = (SELECT "id" FROM "positions" WHERE "code" = 'AS')
FROM "positions" p
WHERE e."position_id" = p."id" AND p."name" = 'ASSISTANT STORE SERVICE & SALES';

UPDATE "contracts" c SET "position_id" = (SELECT "id" FROM "positions" WHERE "code" = 'AS'),
    "grade_id" = COALESCE(c."grade_id", p."grade_id")
FROM "positions" p
WHERE c."position_id" = p."id" AND p."name" = 'ASSISTANT STORE SERVICE & SALES';

-- Drop the POS-% duplicates now that their data lives on the new bases.
DELETE FROM "positions" WHERE "code" LIKE 'POS-%' AND ("name" LIKE 'STAFF WAREHOUSE%' OR "name" LIKE 'STAFF CUSTOMER SERVICE & CASHIER%' OR "name" = 'ASSISTANT STORE SERVICE & SALES');

-- DropColumn positions.grade_id
ALTER TABLE "positions" DROP CONSTRAINT IF EXISTS "positions_grade_id_fkey";
DROP INDEX IF EXISTS "positions_grade_id_idx";
ALTER TABLE "positions" DROP COLUMN "grade_id";
