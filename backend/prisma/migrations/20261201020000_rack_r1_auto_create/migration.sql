-- IGDERP-324 R1: rack auto-create on GR approval (good-stock only).
-- Racks live under the central SYSTEM/GOOD warehouse and are created by the
-- GR approve flow only (no manual add by design).
-- Category.rack_prefix is the frozen readable prefix (first-3 alpha of name,
-- fallback scan + pad X handled in application code on create/update).
-- GRADE(1) comes from ProductGrade.name (global grade, IGDERP-333).
-- Capacity default 30 pcs for new racks only; existing racks keep theirs.
-- R2 (IGDERP-326) adds the -B bad-stock path; R3 (IGDERP-325) adds FE tabs.

-- AlterTable categories: frozen readable prefix for codegen
ALTER TABLE "categories" ADD COLUMN "rack_prefix" TEXT;

-- Backfill: first-3 alpha chars of name, uppercased, padded with X.
-- Current seeds have no collisions (ELE/HAN/LAP/SPA/ACC). Future collisions
-- are resolved in application code (fallback scan) before insert/update.
UPDATE "categories"
SET "rack_prefix" = UPPER(RPAD(SUBSTRING(REGEXP_REPLACE("name", '[^A-Za-z]', '', 'g'), 1, 3), 3, 'X'))
WHERE "rack_prefix" IS NULL;

-- CreateIndex (unique, but nullable in PG allows multiple NULLs — all rows backfilled above)
CREATE UNIQUE INDEX "categories_rack_prefix_key" ON "categories"("rack_prefix");

-- CreateTable racks
CREATE TABLE "racks" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "warehouse_id" TEXT NOT NULL,
    "category_id" TEXT,
    "product_grade_id" TEXT,
    "prefix" TEXT NOT NULL,
    "seq" INTEGER NOT NULL,
    "capacity" INTEGER NOT NULL DEFAULT 30,
    "quantity" DECIMAL(15,3) NOT NULL DEFAULT 0,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "racks_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "racks_code_key" ON "racks"("code");
CREATE UNIQUE INDEX "racks_warehouse_id_prefix_seq_key" ON "racks"("warehouse_id", "prefix", "seq");
CREATE INDEX "racks_warehouse_id_idx" ON "racks"("warehouse_id");
CREATE INDEX "racks_category_id_idx" ON "racks"("category_id");
CREATE INDEX "racks_product_grade_id_idx" ON "racks"("product_grade_id");
CREATE INDEX "racks_prefix_idx" ON "racks"("prefix");

-- AddForeignKey
ALTER TABLE "racks" ADD CONSTRAINT "racks_warehouse_id_fkey"
    FOREIGN KEY ("warehouse_id") REFERENCES "warehouses"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "racks" ADD CONSTRAINT "racks_category_id_fkey"
    FOREIGN KEY ("category_id") REFERENCES "categories"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "racks" ADD CONSTRAINT "racks_product_grade_id_fkey"
    FOREIGN KEY ("product_grade_id") REFERENCES "product_grades"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- CreateTable rack_stocks
CREATE TABLE "rack_stocks" (
    "id" TEXT NOT NULL,
    "rack_id" TEXT NOT NULL,
    "product_id" TEXT NOT NULL,
    "quantity" DECIMAL(15,3) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "rack_stocks_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "rack_stocks_rack_id_product_id_key" ON "rack_stocks"("rack_id", "product_id");
CREATE INDEX "rack_stocks_rack_id_idx" ON "rack_stocks"("rack_id");
CREATE INDEX "rack_stocks_product_id_idx" ON "rack_stocks"("product_id");

-- AddForeignKey
ALTER TABLE "rack_stocks" ADD CONSTRAINT "rack_stocks_rack_id_fkey"
    FOREIGN KEY ("rack_id") REFERENCES "racks"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "rack_stocks" ADD CONSTRAINT "rack_stocks_product_id_fkey"
    FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
