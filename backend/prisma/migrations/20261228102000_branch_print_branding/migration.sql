-- Per-outlet print branding for SR faktur (kop title/subtitle + logo).
ALTER TABLE "branches" ADD COLUMN IF NOT EXISTS "print_logo_path" TEXT;
ALTER TABLE "branches" ADD COLUMN IF NOT EXISTS "print_header_title" TEXT;
ALTER TABLE "branches" ADD COLUMN IF NOT EXISTS "print_header_subtitle" TEXT;
