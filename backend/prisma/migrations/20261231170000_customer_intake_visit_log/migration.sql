-- Public customer intake: profile/social fields on customers + per-visit log.
ALTER TABLE "customers" ADD COLUMN IF NOT EXISTS "nickname" TEXT;
ALTER TABLE "customers" ADD COLUMN IF NOT EXISTS "info_source" TEXT;
ALTER TABLE "customers" ADD COLUMN IF NOT EXISTS "instagram" TEXT;
ALTER TABLE "customers" ADD COLUMN IF NOT EXISTS "tiktok" TEXT;
ALTER TABLE "customers" ADD COLUMN IF NOT EXISTS "facebook" TEXT;
ALTER TABLE "customers" ADD COLUMN IF NOT EXISTS "youtube" TEXT;
ALTER TABLE "customers" ADD COLUMN IF NOT EXISTS "threads" TEXT;

-- CreateTable
CREATE TABLE IF NOT EXISTS "customer_visits" (
    "id" TEXT NOT NULL,
    "customer_id" TEXT NOT NULL,
    "branch_id" TEXT NOT NULL,
    "queue_number" TEXT,
    "has_visited_before" BOOLEAN NOT NULL,
    "device_brand" TEXT NOT NULL,
    "device_model" TEXT NOT NULL,
    "device_complaint" TEXT,
    "info_source" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "customer_visits_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX IF NOT EXISTS "customer_visits_customer_id_created_at_idx" ON "customer_visits"("customer_id", "created_at");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "customer_visits_branch_id_created_at_idx" ON "customer_visits"("branch_id", "created_at");

-- AddForeignKey
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'customer_visits_customer_id_fkey') THEN
    ALTER TABLE "customer_visits" ADD CONSTRAINT "customer_visits_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'customer_visits_branch_id_fkey') THEN
    ALTER TABLE "customer_visits" ADD CONSTRAINT "customer_visits_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
END $$;
