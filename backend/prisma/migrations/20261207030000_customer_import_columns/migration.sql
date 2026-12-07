-- Backfill columns added to schema.prisma in 7db724b (21-col Option A
-- customer import: kelurahan / occupation / idName) without a migration.
ALTER TABLE "customers" ADD COLUMN "kelurahan" TEXT,
ADD COLUMN "occupation" TEXT,
ADD COLUMN "id_name" TEXT;
