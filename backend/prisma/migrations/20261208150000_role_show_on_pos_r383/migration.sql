-- IGDERP-383: per-role PoS sales visibility trigger (replaces the hardcoded
-- ['CSO','SPV','HS','SMO','CS'] list in listSalesPersons — CSO/bare SPV are
-- retired codes, SMO holds no users, and the real sales team (SE/AS-SE) was
-- excluded while service-chain CS filled the dropdown).
-- Safe default false; backfill the agreed visible set below so existing
-- databases (incl. production) converge without an admin clicking through
-- 28 roles. Fresh seeds get the same set via org-tree showOnPos (create-only,
-- so reseed never clobbers an admin's later toggle).
ALTER TABLE "roles" ADD COLUMN "show_on_pos" BOOLEAN NOT NULL DEFAULT false;

-- Backfill: sales chain (SE, AS-SE) + counter/store roles (CS, HS).
UPDATE "roles" SET "show_on_pos" = true WHERE "code" IN ('SE', 'AS-SE', 'CS', 'HS');
