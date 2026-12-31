-- Wave 4: partial unique indexes (WHERE deleted_at IS NULL) for master tables.
-- Codes/SKUs/emails become reusable after soft delete.
-- Paired with schema.prisma (no @unique on these fields, plain @@index only) and
-- seed.ts findFirst+update/create refactor. Keep these indexes managed here;
-- prisma migrate dev may report drift, which is intentional.

-- 1. brands.code
ALTER TABLE "brands" DROP CONSTRAINT IF EXISTS "brands_code_key";
DROP INDEX IF EXISTS "brands_code_key";
CREATE UNIQUE INDEX IF NOT EXISTS "brands_code_key"
  ON "brands"("code") WHERE "deleted_at" IS NULL;

-- 2. categories.code, categories.rack_prefix
ALTER TABLE "categories" DROP CONSTRAINT IF EXISTS "categories_code_key";
DROP INDEX IF EXISTS "categories_code_key";
CREATE UNIQUE INDEX IF NOT EXISTS "categories_code_key"
  ON "categories"("code") WHERE "deleted_at" IS NULL;

ALTER TABLE "categories" DROP CONSTRAINT IF EXISTS "categories_rack_prefix_key";
DROP INDEX IF EXISTS "categories_rack_prefix_key";
CREATE UNIQUE INDEX IF NOT EXISTS "categories_rack_prefix_key"
  ON "categories"("rack_prefix") WHERE "deleted_at" IS NULL;

-- 3. product_grades.code, product_grades.name
ALTER TABLE "product_grades" DROP CONSTRAINT IF EXISTS "product_grades_code_key";
DROP INDEX IF EXISTS "product_grades_code_key";
CREATE UNIQUE INDEX IF NOT EXISTS "product_grades_code_key"
  ON "product_grades"("code") WHERE "deleted_at" IS NULL;

ALTER TABLE "product_grades" DROP CONSTRAINT IF EXISTS "product_grades_name_key";
DROP INDEX IF EXISTS "product_grades_name_key";
CREATE UNIQUE INDEX IF NOT EXISTS "product_grades_name_key"
  ON "product_grades"("name") WHERE "deleted_at" IS NULL;

-- 4. colors.code
ALTER TABLE "colors" DROP CONSTRAINT IF EXISTS "colors_code_key";
DROP INDEX IF EXISTS "colors_code_key";
CREATE UNIQUE INDEX IF NOT EXISTS "colors_code_key"
  ON "colors"("code") WHERE "deleted_at" IS NULL;

-- 5. units.code
ALTER TABLE "units" DROP CONSTRAINT IF EXISTS "units_code_key";
DROP INDEX IF EXISTS "units_code_key";
CREATE UNIQUE INDEX IF NOT EXISTS "units_code_key"
  ON "units"("code") WHERE "deleted_at" IS NULL;

-- 6. sizes.code
ALTER TABLE "sizes" DROP CONSTRAINT IF EXISTS "sizes_code_key";
DROP INDEX IF EXISTS "sizes_code_key";
CREATE UNIQUE INDEX IF NOT EXISTS "sizes_code_key"
  ON "sizes"("code") WHERE "deleted_at" IS NULL;

-- 7. products.sku, products.barcode
ALTER TABLE "products" DROP CONSTRAINT IF EXISTS "products_sku_key";
DROP INDEX IF EXISTS "products_sku_key";
CREATE UNIQUE INDEX IF NOT EXISTS "products_sku_key"
  ON "products"("sku") WHERE "deleted_at" IS NULL;

ALTER TABLE "products" DROP CONSTRAINT IF EXISTS "products_barcode_key";
DROP INDEX IF EXISTS "products_barcode_key";
CREATE UNIQUE INDEX IF NOT EXISTS "products_barcode_key"
  ON "products"("barcode") WHERE "deleted_at" IS NULL;

-- 8. device_types.code
ALTER TABLE "device_types" DROP CONSTRAINT IF EXISTS "device_types_code_key";
DROP INDEX IF EXISTS "device_types_code_key";
CREATE UNIQUE INDEX IF NOT EXISTS "device_types_code_key"
  ON "device_types"("code") WHERE "deleted_at" IS NULL;

-- 9. service_types.code
ALTER TABLE "service_types" DROP CONSTRAINT IF EXISTS "service_types_code_key";
DROP INDEX IF EXISTS "service_types_code_key";
CREATE UNIQUE INDEX IF NOT EXISTS "service_types_code_key"
  ON "service_types"("code") WHERE "deleted_at" IS NULL;

-- 10. customer_types.code
ALTER TABLE "customer_types" DROP CONSTRAINT IF EXISTS "customer_types_code_key";
DROP INDEX IF EXISTS "customer_types_code_key";
CREATE UNIQUE INDEX IF NOT EXISTS "customer_types_code_key"
  ON "customer_types"("code") WHERE "deleted_at" IS NULL;

-- 11. customers.customer_code, customers.linked_branch_id
ALTER TABLE "customers" DROP CONSTRAINT IF EXISTS "customers_customer_code_key";
DROP INDEX IF EXISTS "customers_customer_code_key";
CREATE UNIQUE INDEX IF NOT EXISTS "customers_customer_code_key"
  ON "customers"("customer_code") WHERE "deleted_at" IS NULL;

ALTER TABLE "customers" DROP CONSTRAINT IF EXISTS "customers_linked_branch_id_key";
DROP INDEX IF EXISTS "customers_linked_branch_id_key";
CREATE UNIQUE INDEX IF NOT EXISTS "customers_linked_branch_id_key"
  ON "customers"("linked_branch_id") WHERE "deleted_at" IS NULL;

-- 12. suppliers.supplier_code, suppliers.linked_branch_id
-- NOTE: suppliers.legacy_customer_id intentionally stays globally @unique.
ALTER TABLE "suppliers" DROP CONSTRAINT IF EXISTS "suppliers_supplier_code_key";
DROP INDEX IF EXISTS "suppliers_supplier_code_key";
CREATE UNIQUE INDEX IF NOT EXISTS "suppliers_supplier_code_key"
  ON "suppliers"("supplier_code") WHERE "deleted_at" IS NULL;

ALTER TABLE "suppliers" DROP CONSTRAINT IF EXISTS "suppliers_linked_branch_id_key";
DROP INDEX IF EXISTS "suppliers_linked_branch_id_key";
CREATE UNIQUE INDEX IF NOT EXISTS "suppliers_linked_branch_id_key"
  ON "suppliers"("linked_branch_id") WHERE "deleted_at" IS NULL;

-- 13. expeditions.code
ALTER TABLE "expeditions" DROP CONSTRAINT IF EXISTS "expeditions_code_key";
DROP INDEX IF EXISTS "expeditions_code_key";
CREATE UNIQUE INDEX IF NOT EXISTS "expeditions_code_key"
  ON "expeditions"("code") WHERE "deleted_at" IS NULL;

-- 14. payment_terms.code
ALTER TABLE "payment_terms" DROP CONSTRAINT IF EXISTS "payment_terms_code_key";
DROP INDEX IF EXISTS "payment_terms_code_key";
CREATE UNIQUE INDEX IF NOT EXISTS "payment_terms_code_key"
  ON "payment_terms"("code") WHERE "deleted_at" IS NULL;

-- 15. payment_methods.code
ALTER TABLE "payment_methods" DROP CONSTRAINT IF EXISTS "payment_methods_code_key";
DROP INDEX IF EXISTS "payment_methods_code_key";
CREATE UNIQUE INDEX IF NOT EXISTS "payment_methods_code_key"
  ON "payment_methods"("code") WHERE "deleted_at" IS NULL;

-- 16. branches.code, branches.intake_token, branches.intake_slug
ALTER TABLE "branches" DROP CONSTRAINT IF EXISTS "branches_code_key";
DROP INDEX IF EXISTS "branches_code_key";
CREATE UNIQUE INDEX IF NOT EXISTS "branches_code_key"
  ON "branches"("code") WHERE "deleted_at" IS NULL;

ALTER TABLE "branches" DROP CONSTRAINT IF EXISTS "branches_intake_token_key";
DROP INDEX IF EXISTS "branches_intake_token_key";
CREATE UNIQUE INDEX IF NOT EXISTS "branches_intake_token_key"
  ON "branches"("intake_token") WHERE "deleted_at" IS NULL;

ALTER TABLE "branches" DROP CONSTRAINT IF EXISTS "branches_intake_slug_key";
DROP INDEX IF EXISTS "branches_intake_slug_key";
CREATE UNIQUE INDEX IF NOT EXISTS "branches_intake_slug_key"
  ON "branches"("intake_slug") WHERE "deleted_at" IS NULL;

-- 17. warehouses.code
ALTER TABLE "warehouses" DROP CONSTRAINT IF EXISTS "warehouses_code_key";
DROP INDEX IF EXISTS "warehouses_code_key";
CREATE UNIQUE INDEX IF NOT EXISTS "warehouses_code_key"
  ON "warehouses"("code") WHERE "deleted_at" IS NULL;

-- 18. roles.code
ALTER TABLE "roles" DROP CONSTRAINT IF EXISTS "roles_code_key";
DROP INDEX IF EXISTS "roles_code_key";
CREATE UNIQUE INDEX IF NOT EXISTS "roles_code_key"
  ON "roles"("code") WHERE "deleted_at" IS NULL;

-- 19. working_locations.code
ALTER TABLE "working_locations" DROP CONSTRAINT IF EXISTS "working_locations_code_key";
DROP INDEX IF EXISTS "working_locations_code_key";
CREATE UNIQUE INDEX IF NOT EXISTS "working_locations_code_key"
  ON "working_locations"("code") WHERE "deleted_at" IS NULL;

-- 20. divisions.code
ALTER TABLE "divisions" DROP CONSTRAINT IF EXISTS "divisions_code_key";
DROP INDEX IF EXISTS "divisions_code_key";
CREATE UNIQUE INDEX IF NOT EXISTS "divisions_code_key"
  ON "divisions"("code") WHERE "deleted_at" IS NULL;

-- 21. departments.code
ALTER TABLE "departments" DROP CONSTRAINT IF EXISTS "departments_code_key";
DROP INDEX IF EXISTS "departments_code_key";
CREATE UNIQUE INDEX IF NOT EXISTS "departments_code_key"
  ON "departments"("code") WHERE "deleted_at" IS NULL;

-- 22. positions.code
ALTER TABLE "positions" DROP CONSTRAINT IF EXISTS "positions_code_key";
DROP INDEX IF EXISTS "positions_code_key";
CREATE UNIQUE INDEX IF NOT EXISTS "positions_code_key"
  ON "positions"("code") WHERE "deleted_at" IS NULL;

-- 23. grades.code
ALTER TABLE "grades" DROP CONSTRAINT IF EXISTS "grades_code_key";
DROP INDEX IF EXISTS "grades_code_key";
CREATE UNIQUE INDEX IF NOT EXISTS "grades_code_key"
  ON "grades"("code") WHERE "deleted_at" IS NULL;

-- 24. payroll_component_masters.code
ALTER TABLE "payroll_component_masters" DROP CONSTRAINT IF EXISTS "payroll_component_masters_code_key";
DROP INDEX IF EXISTS "payroll_component_masters_code_key";
CREATE UNIQUE INDEX IF NOT EXISTS "payroll_component_masters_code_key"
  ON "payroll_component_masters"("code") WHERE "deleted_at" IS NULL;

-- 25. leave_types.code
ALTER TABLE "leave_types" DROP CONSTRAINT IF EXISTS "leave_types_code_key";
DROP INDEX IF EXISTS "leave_types_code_key";
CREATE UNIQUE INDEX IF NOT EXISTS "leave_types_code_key"
  ON "leave_types"("code") WHERE "deleted_at" IS NULL;

-- 26. penalty_types.code
ALTER TABLE "penalty_types" DROP CONSTRAINT IF EXISTS "penalty_types_code_key";
DROP INDEX IF EXISTS "penalty_types_code_key";
CREATE UNIQUE INDEX IF NOT EXISTS "penalty_types_code_key"
  ON "penalty_types"("code") WHERE "deleted_at" IS NULL;

-- 27. shifts.code
ALTER TABLE "shifts" DROP CONSTRAINT IF EXISTS "shifts_code_key";
DROP INDEX IF EXISTS "shifts_code_key";
CREATE UNIQUE INDEX IF NOT EXISTS "shifts_code_key"
  ON "shifts"("code") WHERE "deleted_at" IS NULL;

-- 28. users.email, users.username
ALTER TABLE "users" DROP CONSTRAINT IF EXISTS "users_email_key";
DROP INDEX IF EXISTS "users_email_key";
CREATE UNIQUE INDEX IF NOT EXISTS "users_email_key"
  ON "users"("email") WHERE "deleted_at" IS NULL;

ALTER TABLE "users" DROP CONSTRAINT IF EXISTS "users_username_key";
DROP INDEX IF EXISTS "users_username_key";
CREATE UNIQUE INDEX IF NOT EXISTS "users_username_key"
  ON "users"("username") WHERE "deleted_at" IS NULL;
