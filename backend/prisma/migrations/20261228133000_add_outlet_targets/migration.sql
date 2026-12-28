-- 20261228133000_add_outlet_targets
-- Additive: outlet target per branch/year/month/stream/metric and yearly config.
-- Idempotent: safe to re-run.

-- CreateTable
CREATE TABLE IF NOT EXISTS "outlet_targets" (
    "id" TEXT NOT NULL,
    "branch_id" TEXT NOT NULL,
    "year" INTEGER NOT NULL,
    "month" INTEGER NOT NULL,
    "stream" TEXT NOT NULL,
    "metric" TEXT NOT NULL,
    "target" DECIMAL(15, 2) NOT NULL DEFAULT 0,
    "kontribusi" DECIMAL(6, 2) NOT NULL DEFAULT 0,
    "updated_by" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "outlet_targets_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "outlet_target_configs" (
    "id" TEXT NOT NULL,
    "branch_id" TEXT NOT NULL,
    "year" INTEGER NOT NULL,
    "shift_count" INTEGER NOT NULL DEFAULT 2,
    "days_per_month" INTEGER NOT NULL DEFAULT 30,
    "cs_omzet_factor" DECIMAL(5, 2) NOT NULL DEFAULT 1.20,
    "cs_trx_factor" DECIMAL(5, 2) NOT NULL DEFAULT 1.20,
    "cs_rating_factor" DECIMAL(5, 2) NOT NULL DEFAULT 0.50,
    "se_omzet_factor" DECIMAL(5, 2) NOT NULL DEFAULT 1.20,
    "se_trx_factor" DECIMAL(5, 2) NOT NULL DEFAULT 1.20,
    "tc_done_factor" DECIMAL(5, 2) NOT NULL DEFAULT 0.85,
    "expected_srv_pct" DECIMAL(6, 2) NOT NULL DEFAULT 50.00,
    "expected_sls_pct" DECIMAL(6, 2) NOT NULL DEFAULT 50.00,
    "updated_by" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "outlet_target_configs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "outlet_targets_branch_id_year_month_stream_metric_key" ON "outlet_targets"("branch_id", "year", "month", "stream", "metric");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "outlet_targets_branch_id_year_idx" ON "outlet_targets"("branch_id", "year");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "outlet_target_configs_branch_id_year_key" ON "outlet_target_configs"("branch_id", "year");

-- AddForeignKey
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'outlet_targets_branch_id_fkey') THEN
    ALTER TABLE "outlet_targets" ADD CONSTRAINT "outlet_targets_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

-- AddForeignKey
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'outlet_target_configs_branch_id_fkey') THEN
    ALTER TABLE "outlet_target_configs" ADD CONSTRAINT "outlet_target_configs_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;
