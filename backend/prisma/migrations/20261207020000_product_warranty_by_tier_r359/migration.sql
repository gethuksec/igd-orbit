-- IGDERP-359: per-tier warranty days on product master (JSONB, optional). Fallback 30d at transaction.
ALTER TABLE "products" ADD COLUMN IF NOT EXISTS "warranty_by_tier" JSONB;
