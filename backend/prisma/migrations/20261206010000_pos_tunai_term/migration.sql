-- IGDERP-349: ensure a Tunai (cash, 0-day) payment term exists.
-- PoS resolves form.termin='Tunai' to paymentTermId; without this row the
-- lookup misses, the payload omits paymentTermId, and every Cashier sale 400s
-- ('Termin wajib diisi untuk peran ini'). Idempotent on code='TUNAI'.
INSERT INTO "payment_terms" ("id", "code", "name", "days", "is_active", "created_at", "updated_at")
SELECT md5('tunai-cash-term')::text, 'TUNAI', 'Tunai', 0, true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
WHERE NOT EXISTS (SELECT 1 FROM "payment_terms" WHERE "code" = 'TUNAI');
UPDATE "payment_terms" SET "is_active" = true, "updated_at" = CURRENT_TIMESTAMP WHERE "code" = 'TUNAI';
