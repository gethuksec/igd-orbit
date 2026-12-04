-- IGDERP-342: physical Rak entity (RAK-G/B/M + 4-digit seq per warehouse).
-- A physical rack holds up to 7 avalon slots and may mix kategori+grade.
-- Avalon rows (racks) link via physical_rack_id; is_marked_full is the manual
-- tandai-penuh toggle (auto-full stays derived: quantity >= capacity).
-- Backfill: existing avalons are grouped 7-per-rack in code order under
-- auto-created RAK-{G|B} rows (no marketplace warehouse exists yet, so no M
-- rows are backfilled; the first marketplace intake creates RAK-M0001).

-- AlterTable warehouses: dedicated marketplace flag
ALTER TABLE "warehouses" ADD COLUMN "is_marketplace" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable physical_racks
CREATE TABLE "physical_racks" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "warehouse_id" TEXT NOT NULL,
    "letter" TEXT NOT NULL,
    "seq" INTEGER NOT NULL,
    "slot_capacity" INTEGER NOT NULL DEFAULT 7,
    "slot_used" INTEGER NOT NULL DEFAULT 0,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "physical_racks_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "physical_racks_code_key" ON "physical_racks"("code");
CREATE UNIQUE INDEX "physical_racks_warehouse_id_seq_key" ON "physical_racks"("warehouse_id", "seq");
CREATE INDEX "physical_racks_warehouse_id_idx" ON "physical_racks"("warehouse_id");

-- AddForeignKey
ALTER TABLE "physical_racks" ADD CONSTRAINT "physical_racks_warehouse_id_fkey"
    FOREIGN KEY ("warehouse_id") REFERENCES "warehouses"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Backfill: one physical rack per 7 existing avalons, per warehouse.
INSERT INTO "physical_racks" ("id", "code", "warehouse_id", "letter", "seq", "slot_capacity", "slot_used", "is_active", "created_at", "updated_at")
SELECT
    md5('physical-rack-' || w."id" || '-' || s.seq)::uuid::text,
    'RAK-' || CASE WHEN w."type" = 'BAD' THEN 'B' WHEN w."is_marketplace" THEN 'M' ELSE 'G' END || LPAD(s.seq::text, 4, '0'),
    w."id",
    CASE WHEN w."type" = 'BAD' THEN 'B' WHEN w."is_marketplace" THEN 'M' ELSE 'G' END,
    s.seq,
    7,
    LEAST(7, rc.n - (s.seq - 1) * 7),
    true,
    CURRENT_TIMESTAMP,
    CURRENT_TIMESTAMP
FROM "warehouses" w
JOIN (SELECT "warehouse_id", COUNT(*)::int AS n FROM "racks" GROUP BY "warehouse_id") rc
    ON rc."warehouse_id" = w."id"
JOIN LATERAL generate_series(1, (rc.n + 6) / 7) AS s(seq) ON true;

-- AlterTable racks: physical link + manual-full toggle
ALTER TABLE "racks" ADD COLUMN "physical_rack_id" TEXT;
ALTER TABLE "racks" ADD COLUMN "is_marked_full" BOOLEAN NOT NULL DEFAULT false;

-- Assign existing avalons to the backfilled racks, 7 per rack in code order.
WITH ranked AS (
    SELECT "id", "warehouse_id",
        (((ROW_NUMBER() OVER (PARTITION BY "warehouse_id" ORDER BY "code")) - 1) / 7 + 1)::int AS gseq
    FROM "racks"
)
UPDATE "racks" r SET "physical_rack_id" = pr."id"
FROM ranked
JOIN "physical_racks" pr
    ON pr."warehouse_id" = ranked."warehouse_id" AND pr."seq" = ranked.gseq
WHERE r."id" = ranked."id";

-- CreateIndex + AddForeignKey
CREATE INDEX "racks_physical_rack_id_idx" ON "racks"("physical_rack_id");
ALTER TABLE "racks" ADD CONSTRAINT "racks_physical_rack_id_fkey"
    FOREIGN KEY ("physical_rack_id") REFERENCES "physical_racks"("id") ON DELETE SET NULL ON UPDATE CASCADE;
