-- IGDERP-349: ensure a Tunai (cash, 0-day) payment term exists.
-- PoS resolves form.termin='Tunai' to paymentTermId; without this row the
-- lookup misses, the payload omits paymentTermId, and every Cashier sale 400s
-- ('Termin wajib diisi untuk peran ini'). Idempotent on code='TUNAI'.
-- IGDERP-349b: id MUST be a valid UUID — CreatePosTransactionDto enforces
-- @IsUUID('4') on paymentTermId, and the earlier md5-hex id 400d live sales.
INSERT INTO "payment_terms" ("id", "code", "name", "days", "is_active", "created_at", "updated_at")
SELECT '98b65228-70e9-4c58-9308-33577b12ff4a', 'TUNAI', 'Tunai', 0, true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
WHERE NOT EXISTS (SELECT 1 FROM "payment_terms" WHERE "code" = 'TUNAI');
UPDATE "payment_terms" SET "is_active" = true, "updated_at" = CURRENT_TIMESTAMP WHERE "code" = 'TUNAI';
