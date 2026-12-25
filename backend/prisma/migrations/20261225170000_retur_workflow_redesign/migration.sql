UPDATE service_orders SET completed_at = delivered_at WHERE completed_at IS NULL AND delivered_at IS NOT NULL;
ALTER TABLE service_orders DROP COLUMN IF EXISTS delivered_at;

-- Service returns: refund / restock resolution fields
ALTER TABLE "service_returns" ADD COLUMN IF NOT EXISTS "refund_method" TEXT;
ALTER TABLE "service_returns" ADD COLUMN IF NOT EXISTS "coa_id" TEXT;
ALTER TABLE "service_returns" ADD COLUMN IF NOT EXISTS "restock_parts" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "service_returns" ADD COLUMN IF NOT EXISTS "restocked_part_ids" JSONB;

-- Sales returns: allow manual returns (no source invoice) + snapshot/breakdown fields
ALTER TABLE "sales_returns" ALTER COLUMN "transaction_id" DROP NOT NULL;

ALTER TABLE "sales_returns" ADD COLUMN IF NOT EXISTS "mode" TEXT NOT NULL DEFAULT 'invoice';
ALTER TABLE "sales_returns" ADD COLUMN IF NOT EXISTS "warehouse_id" TEXT;
ALTER TABLE "sales_returns" ADD COLUMN IF NOT EXISTS "sales_person_id" TEXT;
ALTER TABLE "sales_returns" ADD COLUMN IF NOT EXISTS "return_date" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;
ALTER TABLE "sales_returns" ADD COLUMN IF NOT EXISTS "reason_category" TEXT;
ALTER TABLE "sales_returns" ADD COLUMN IF NOT EXISTS "notes" TEXT;
ALTER TABLE "sales_returns" ADD COLUMN IF NOT EXISTS "is_consignment" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "sales_returns" ADD COLUMN IF NOT EXISTS "subtotal" DECIMAL(15, 2) NOT NULL DEFAULT 0;
ALTER TABLE "sales_returns" ADD COLUMN IF NOT EXISTS "shipping_refund" DECIMAL(15, 2) NOT NULL DEFAULT 0;
ALTER TABLE "sales_returns" ADD COLUMN IF NOT EXISTS "discount_adjustment" DECIMAL(15, 2) NOT NULL DEFAULT 0;
ALTER TABLE "sales_returns" ADD COLUMN IF NOT EXISTS "rounding_adjustment" DECIMAL(15, 2) NOT NULL DEFAULT 0;
ALTER TABLE "sales_returns" ADD COLUMN IF NOT EXISTS "credit_return_amount" DECIMAL(15, 2) NOT NULL DEFAULT 0;
ALTER TABLE "sales_returns" ADD COLUMN IF NOT EXISTS "cash_return_amount" DECIMAL(15, 2) NOT NULL DEFAULT 0;
ALTER TABLE "sales_returns" ADD COLUMN IF NOT EXISTS "reference_number" TEXT;
ALTER TABLE "sales_returns" ADD COLUMN IF NOT EXISTS "payment_proof_path" TEXT;

CREATE INDEX IF NOT EXISTS "sales_returns_warehouse_id_idx" ON "sales_returns"("warehouse_id");
CREATE INDEX IF NOT EXISTS "sales_returns_return_date_idx" ON "sales_returns"("return_date");

-- Sales return line items
CREATE TABLE IF NOT EXISTS "sales_return_items" (
    "id" TEXT NOT NULL,
    "sales_return_id" TEXT NOT NULL,
    "transaction_item_id" TEXT,
    "product_id" TEXT NOT NULL,
    "product_name" TEXT NOT NULL,
    "product_sku" TEXT,
    "quantity" DECIMAL(15, 4) NOT NULL,
    "unit_price" DECIMAL(15, 2) NOT NULL,
    "discount" DECIMAL(15, 2) NOT NULL DEFAULT 0,
    "subtotal" DECIMAL(15, 2) NOT NULL,
    "unit_cost" DECIMAL(15, 2) NOT NULL DEFAULT 0,
    "batch_number" TEXT,
    "serial_number" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sales_return_items_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "sales_return_items_sales_return_id_idx" ON "sales_return_items"("sales_return_id");
CREATE INDEX IF NOT EXISTS "sales_return_items_transaction_item_id_idx" ON "sales_return_items"("transaction_item_id");
CREATE INDEX IF NOT EXISTS "sales_return_items_product_id_idx" ON "sales_return_items"("product_id");

-- AddForeignKey
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'service_returns_coa_id_fkey'
  ) THEN
    ALTER TABLE "service_returns"
      ADD CONSTRAINT "service_returns_coa_id_fkey"
      FOREIGN KEY ("coa_id") REFERENCES "chart_of_accounts"("id")
      ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'sales_returns_warehouse_id_fkey'
  ) THEN
    ALTER TABLE "sales_returns"
      ADD CONSTRAINT "sales_returns_warehouse_id_fkey"
      FOREIGN KEY ("warehouse_id") REFERENCES "warehouses"("id")
      ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'sales_return_items_sales_return_id_fkey'
  ) THEN
    ALTER TABLE "sales_return_items"
      ADD CONSTRAINT "sales_return_items_sales_return_id_fkey"
      FOREIGN KEY ("sales_return_id") REFERENCES "sales_returns"("id")
      ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'sales_return_items_transaction_item_id_fkey'
  ) THEN
    ALTER TABLE "sales_return_items"
      ADD CONSTRAINT "sales_return_items_transaction_item_id_fkey"
      FOREIGN KEY ("transaction_item_id") REFERENCES "sales_transaction_items"("id")
      ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'sales_return_items_product_id_fkey'
  ) THEN
    ALTER TABLE "sales_return_items"
      ADD CONSTRAINT "sales_return_items_product_id_fkey"
      FOREIGN KEY ("product_id") REFERENCES "products"("id")
      ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
END $$;
