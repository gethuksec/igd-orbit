-- IGDERP-360: customer sapaan split. Optional greeting (mas, mbak, bapak, ibu, toko).
ALTER TABLE "customers" ADD COLUMN IF NOT EXISTS "greeting" TEXT;
