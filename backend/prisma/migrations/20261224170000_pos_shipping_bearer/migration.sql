-- 20261224170000_pos_shipping_bearer
-- Additive: persist shipping bearer mode ('BUYER' | 'NONE') on sales_transactions.
ALTER TABLE "sales_transactions" ADD COLUMN IF NOT EXISTS "shipping_bearer" TEXT;
