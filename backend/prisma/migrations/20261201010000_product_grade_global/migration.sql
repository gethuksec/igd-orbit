-- IGDERP-333: Grade goes global (product_grades); per-category CategoryGrade
-- scoping dropped. Products relink by grade name (case-insensitive);
-- legacy free-text grades are promoted; A/B are seeded when absent.

-- CreateTable
CREATE TABLE "product_grades" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "product_grades_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "product_grades_code_key" ON "product_grades"("code");
CREATE UNIQUE INDEX "product_grades_name_key" ON "product_grades"("name");
CREATE INDEX "product_grades_code_idx" ON "product_grades"("code");
CREATE INDEX "product_grades_is_active_idx" ON "product_grades"("is_active");

-- Backfill: one global row per distinct legacy grade name (case-insensitive).
-- Codes are md5-derived (hex uppercased => always matches ^[A-Z0-9]{10}$)
-- and deterministic, so the migration is safely re-runnable.
INSERT INTO "product_grades" ("id", "code", "name", "is_active", "created_at", "updated_at")
SELECT
    gen_random_uuid(),
    UPPER(SUBSTRING(md5('product-grade|' || LOWER(TRIM(g."name"))) FROM 1 FOR 10)),
    TRIM(g."name"),
    true,
    CURRENT_TIMESTAMP,
    CURRENT_TIMESTAMP
FROM (
    SELECT DISTINCT ON (LOWER(TRIM("name"))) TRIM("name") AS "name"
    FROM "category_grades"
    WHERE "name" IS NOT NULL AND TRIM("name") <> ''
    ORDER BY LOWER(TRIM("name")), TRIM("name")
) g
ON CONFLICT ("name") DO NOTHING;

-- Promote legacy free-text grades never linked to a CategoryGrade row
-- (wipe-era rows written by the xlsx template before IGDERP-317).
INSERT INTO "product_grades" ("id", "code", "name", "is_active", "created_at", "updated_at")
SELECT
    gen_random_uuid(),
    UPPER(SUBSTRING(md5('product-grade|' || LOWER(TRIM(p."grade"))) FROM 1 FOR 10)),
    TRIM(p."grade"),
    true,
    CURRENT_TIMESTAMP,
    CURRENT_TIMESTAMP
FROM (
    SELECT DISTINCT ON (LOWER(TRIM("grade"))) TRIM("grade") AS "grade"
    FROM "products"
    WHERE "grade" IS NOT NULL AND TRIM("grade") <> ''
    ORDER BY LOWER(TRIM("grade")), TRIM("grade")
) p
WHERE NOT EXISTS (
    SELECT 1 FROM "product_grades" pg WHERE LOWER(pg."name") = LOWER(p."grade")
)
ON CONFLICT ("name") DO NOTHING;

-- Ensure A/B exist (acceptance: backfill A/B once). Deterministic codes in
-- the 10-char master format; skipped when a legacy row already owns the name.
INSERT INTO "product_grades" ("id", "code", "name", "is_active", "created_at", "updated_at")
VALUES
    (gen_random_uuid(), 'AAAAAAAAAA', 'A', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
    (gen_random_uuid(), 'BBBBBBBBBB', 'B', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
ON CONFLICT ("name") DO NOTHING;

-- Drop the scoped FK BEFORE relinking: the new ids live in product_grades,
-- which the old category_grades-bound constraint would reject.
ALTER TABLE "products" DROP CONSTRAINT "products_grade_id_fkey";

-- Relink: products pointing at a CategoryGrade row follow its name globally
-- (case-insensitive); grade text is canonicalized to the global name.
UPDATE "products" p
SET "grade_id" = pg."id",
    "grade" = pg."name"
FROM "category_grades" cg
JOIN "product_grades" pg ON LOWER(pg."name") = LOWER(TRIM(cg."name"))
WHERE p."grade_id" = cg."id";

-- Relink: free-text-only products (no grade_id) match by text.
UPDATE "products" p
SET "grade_id" = pg."id",
    "grade" = pg."name"
FROM "product_grades" pg
WHERE p."grade_id" IS NULL
  AND p."grade" IS NOT NULL AND TRIM(p."grade") <> ''
  AND LOWER(pg."name") = LOWER(TRIM(p."grade"));

-- Drop the scoped table, then re-point the FK at the global master.
DROP TABLE "category_grades";
ALTER TABLE "products" ADD CONSTRAINT "products_grade_id_fkey"
    FOREIGN KEY ("grade_id") REFERENCES "product_grades"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
