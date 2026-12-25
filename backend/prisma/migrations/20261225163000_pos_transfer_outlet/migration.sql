-- 20261225163000_pos_transfer_outlet
-- Additive: POS Transfer Outlet (Flow A) schema + default company setting.

-- CreateTable
CREATE TABLE IF NOT EXISTS "company_settings" (
    "key" TEXT NOT NULL,
    "value" JSONB NOT NULL,
    "updated_by" TEXT,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "company_settings_pkey" PRIMARY KEY ("key")
);

-- AlterTable
ALTER TABLE "branches" ADD COLUMN IF NOT EXISTS "outlet_level" INTEGER NOT NULL DEFAULT 1;

-- AlterTable
ALTER TABLE "customers" ADD COLUMN IF NOT EXISTS "linked_branch_id" TEXT;

-- AlterTable
ALTER TABLE "suppliers" ADD COLUMN IF NOT EXISTS "linked_branch_id" TEXT;

-- AlterTable
ALTER TABLE "sales_transactions" ADD COLUMN IF NOT EXISTS "is_transfer_outlet" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "sales_transactions" ADD COLUMN IF NOT EXISTS "target_branch_id" TEXT;
ALTER TABLE "sales_transactions" ADD COLUMN IF NOT EXISTS "target_warehouse_id" TEXT;
ALTER TABLE "sales_transactions" ADD COLUMN IF NOT EXISTS "is_manual_note" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "sales_transactions" ADD COLUMN IF NOT EXISTS "down_payment_amount" DECIMAL(15, 2) NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "purchase_orders" ADD COLUMN IF NOT EXISTS "is_transfer_outlet" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "purchase_orders" ADD COLUMN IF NOT EXISTS "source_sales_transaction_id" TEXT;
ALTER TABLE "purchase_orders" ADD COLUMN IF NOT EXISTS "target_warehouse_id" TEXT;

-- AlterTable
ALTER TABLE "goods_receipts" ADD COLUMN IF NOT EXISTS "warehouse_id" TEXT;
ALTER TABLE "goods_receipts" ADD COLUMN IF NOT EXISTS "is_transfer_outlet" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "purchase_returns" ADD COLUMN IF NOT EXISTS "branch_id" TEXT;
ALTER TABLE "purchase_returns" ADD COLUMN IF NOT EXISTS "warehouse_id" TEXT;
ALTER TABLE "purchase_returns" ADD COLUMN IF NOT EXISTS "source_sales_return_id" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "customers_linked_branch_id_key" ON "customers"("linked_branch_id");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "suppliers_linked_branch_id_key" ON "suppliers"("linked_branch_id");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "purchase_orders_source_sales_transaction_id_key" ON "purchase_orders"("source_sales_transaction_id");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "purchase_returns_source_sales_return_id_key" ON "purchase_returns"("source_sales_return_id");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "sales_transactions_target_branch_id_idx" ON "sales_transactions"("target_branch_id");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "sales_transactions_target_warehouse_id_idx" ON "sales_transactions"("target_warehouse_id");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "sales_transactions_is_transfer_outlet_idx" ON "sales_transactions"("is_transfer_outlet");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "purchase_orders_is_transfer_outlet_idx" ON "purchase_orders"("is_transfer_outlet");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "goods_receipts_warehouse_id_idx" ON "goods_receipts"("warehouse_id");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "purchase_returns_branch_id_idx" ON "purchase_returns"("branch_id");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "purchase_returns_warehouse_id_idx" ON "purchase_returns"("warehouse_id");

-- AddForeignKey
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'customers_linked_branch_id_fkey') THEN
    ALTER TABLE "customers" ADD CONSTRAINT "customers_linked_branch_id_fkey" FOREIGN KEY ("linked_branch_id") REFERENCES "branches"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'suppliers_linked_branch_id_fkey') THEN
    ALTER TABLE "suppliers" ADD CONSTRAINT "suppliers_linked_branch_id_fkey" FOREIGN KEY ("linked_branch_id") REFERENCES "branches"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'sales_transactions_target_branch_id_fkey') THEN
    ALTER TABLE "sales_transactions" ADD CONSTRAINT "sales_transactions_target_branch_id_fkey" FOREIGN KEY ("target_branch_id") REFERENCES "branches"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'sales_transactions_target_warehouse_id_fkey') THEN
    ALTER TABLE "sales_transactions" ADD CONSTRAINT "sales_transactions_target_warehouse_id_fkey" FOREIGN KEY ("target_warehouse_id") REFERENCES "warehouses"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'purchase_orders_source_sales_transaction_id_fkey') THEN
    ALTER TABLE "purchase_orders" ADD CONSTRAINT "purchase_orders_source_sales_transaction_id_fkey" FOREIGN KEY ("source_sales_transaction_id") REFERENCES "sales_transactions"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'purchase_orders_target_warehouse_id_fkey') THEN
    ALTER TABLE "purchase_orders" ADD CONSTRAINT "purchase_orders_target_warehouse_id_fkey" FOREIGN KEY ("target_warehouse_id") REFERENCES "warehouses"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'goods_receipts_warehouse_id_fkey') THEN
    ALTER TABLE "goods_receipts" ADD CONSTRAINT "goods_receipts_warehouse_id_fkey" FOREIGN KEY ("warehouse_id") REFERENCES "warehouses"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'purchase_returns_branch_id_fkey') THEN
    ALTER TABLE "purchase_returns" ADD CONSTRAINT "purchase_returns_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'purchase_returns_warehouse_id_fkey') THEN
    ALTER TABLE "purchase_returns" ADD CONSTRAINT "purchase_returns_warehouse_id_fkey" FOREIGN KEY ("warehouse_id") REFERENCES "warehouses"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'purchase_returns_source_sales_return_id_fkey') THEN
    ALTER TABLE "purchase_returns" ADD CONSTRAINT "purchase_returns_source_sales_return_id_fkey" FOREIGN KEY ("source_sales_return_id") REFERENCES "sales_returns"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

-- Seed default setting
INSERT INTO "company_settings" ("key", "value", "updated_at") VALUES ('pos_transfer_outlet_enabled', 'true'::jsonb, NOW()) ON CONFLICT ("key") DO NOTHING;
