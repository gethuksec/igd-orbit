-- IGDERP-324 R3/R4: global rack default capacity (Rak tab Simpan control).
-- Single row (id 'global'); service get-or-creates it, so no seed row needed.

CREATE TABLE "rack_settings" (
    "id" TEXT NOT NULL DEFAULT 'global',
    "default_capacity" INTEGER NOT NULL DEFAULT 30,
    "updated_by" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "rack_settings_pkey" PRIMARY KEY ("id")
);
