-- IGDERP-339: per-avalon stock corrections (append-only) + approval threshold.
-- Miscalculate fixes the avalon in place; damaged-found moves units to
-- central-bad -B racks. |new-old| above the threshold stays PENDING.

-- AlterTable rack_settings: approval threshold for corrections (pcs)
ALTER TABLE "rack_settings" ADD COLUMN "correction_threshold" INTEGER NOT NULL DEFAULT 5;

-- CreateTable stock_corrections
CREATE TABLE "stock_corrections" (
    "id" TEXT NOT NULL,
    "warehouse_id" TEXT NOT NULL,
    "rack_id" TEXT NOT NULL,
    "product_id" TEXT NOT NULL,
    "old_quantity" DECIMAL(15,3) NOT NULL,
    "new_quantity" DECIMAL(15,3) NOT NULL,
    "kind" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "notes" TEXT,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "approval_threshold" INTEGER NOT NULL,
    "requested_by" TEXT NOT NULL,
    "reviewed_by" TEXT,
    "reviewed_at" TIMESTAMP(3),
    "applied_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "stock_corrections_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "stock_corrections_warehouse_id_status_idx" ON "stock_corrections"("warehouse_id", "status");
CREATE INDEX "stock_corrections_rack_id_product_id_idx" ON "stock_corrections"("rack_id", "product_id");

-- AddForeignKey
ALTER TABLE "stock_corrections" ADD CONSTRAINT "stock_corrections_warehouse_id_fkey"
    FOREIGN KEY ("warehouse_id") REFERENCES "warehouses"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "stock_corrections" ADD CONSTRAINT "stock_corrections_rack_id_fkey"
    FOREIGN KEY ("rack_id") REFERENCES "racks"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "stock_corrections" ADD CONSTRAINT "stock_corrections_product_id_fkey"
    FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
