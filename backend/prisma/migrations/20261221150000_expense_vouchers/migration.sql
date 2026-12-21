-- 20261221150000_expense_vouchers
-- Additive expense voucher support: optional legacy category/GL fields, tax
-- breakdown fields, receipt metadata, multi-line expense items, bank-account
-- linkage, and COA 2100-006 (Hutang PPh 23).
-- Idempotent: safe to re-run and converges across migrate-deploy / db-push apply paths.

-- ── Expenses: relax legacy NOT NULL columns ──
ALTER TABLE expenses ALTER COLUMN expense_category DROP NOT NULL;
ALTER TABLE expenses ALTER COLUMN gl_account_id DROP NOT NULL;

-- ── Expenses: additive voucher columns ──
ALTER TABLE expenses ADD COLUMN IF NOT EXISTS dpp_amount DECIMAL(15, 2) NOT NULL DEFAULT 0;
ALTER TABLE expenses ADD COLUMN IF NOT EXISTS ppn_rate DECIMAL(5, 4) NOT NULL DEFAULT 0;
ALTER TABLE expenses ADD COLUMN IF NOT EXISTS ppn_amount DECIMAL(15, 2) NOT NULL DEFAULT 0;
ALTER TABLE expenses ADD COLUMN IF NOT EXISTS pph23_rate DECIMAL(5, 4) NOT NULL DEFAULT 0;
ALTER TABLE expenses ADD COLUMN IF NOT EXISTS pph23_amount DECIMAL(15, 2) NOT NULL DEFAULT 0;
ALTER TABLE expenses ADD COLUMN IF NOT EXISTS payment_ref TEXT;
ALTER TABLE expenses ADD COLUMN IF NOT EXISTS journal_date DATE;
ALTER TABLE expenses ADD COLUMN IF NOT EXISTS receipt_path TEXT;
ALTER TABLE expenses ADD COLUMN IF NOT EXISTS receipt_file_name TEXT;
ALTER TABLE expenses ADD COLUMN IF NOT EXISTS receipt_mime_type TEXT;

-- ── Expense items ──
CREATE TABLE IF NOT EXISTS expense_items (
  id            TEXT NOT NULL,
  expense_id    TEXT NOT NULL,
  line_order    INTEGER NOT NULL DEFAULT 1,
  gl_account_id TEXT NOT NULL,
  amount        DECIMAL(15, 2) NOT NULL,
  description   TEXT,
  created_at    TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at    TIMESTAMP(3) NOT NULL,
  CONSTRAINT expense_items_pkey PRIMARY KEY (id)
);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'expense_items_expense_id_fkey'
  ) THEN
    ALTER TABLE expense_items
      ADD CONSTRAINT expense_items_expense_id_fkey
      FOREIGN KEY (expense_id) REFERENCES expenses(id) ON DELETE CASCADE;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'expense_items_gl_account_id_fkey'
  ) THEN
    ALTER TABLE expense_items
      ADD CONSTRAINT expense_items_gl_account_id_fkey
      FOREIGN KEY (gl_account_id) REFERENCES chart_of_accounts(id) ON DELETE RESTRICT;
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS expense_items_expense_id_idx ON expense_items(expense_id);
CREATE INDEX IF NOT EXISTS expense_items_gl_account_id_idx ON expense_items(gl_account_id);

-- ── Expenses: bank account relation ──
UPDATE expenses e
SET bank_account_id = NULL
WHERE e.bank_account_id IS NOT NULL
  AND NOT EXISTS (
    SELECT 1 FROM chart_of_accounts c WHERE c.id = e.bank_account_id
  );

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'expenses_bank_account_id_fkey'
  ) THEN
    ALTER TABLE expenses
      ADD CONSTRAINT expenses_bank_account_id_fkey
      FOREIGN KEY (bank_account_id) REFERENCES chart_of_accounts(id) ON DELETE SET NULL;
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS expenses_journal_date_idx ON expenses(journal_date);
CREATE INDEX IF NOT EXISTS expenses_bank_account_id_idx ON expenses(bank_account_id);

-- ── Backfill existing rows ──
UPDATE expenses
SET dpp_amount = amount
WHERE dpp_amount = 0
  AND amount > 0;

INSERT INTO expense_items (id, expense_id, line_order, gl_account_id, amount, description, created_at, updated_at)
SELECT gen_random_uuid()::text, e.id, 1, e.gl_account_id, e.amount, e.description, e.created_at, e.updated_at
FROM expenses e
WHERE e.gl_account_id IS NOT NULL
  AND NOT EXISTS (
    SELECT 1 FROM expense_items ei WHERE ei.expense_id = e.id
  );

-- ── Seed COA 2100-006 (Hutang PPh 23) under 2000 (Hutang) ──
INSERT INTO chart_of_accounts (id, code, name, account_type, account_sub_type, parent_id, is_header, is_active, created_at, updated_at)
SELECT gen_random_uuid()::text, '2100-006', 'Hutang PPh 23', 'LIABILITY', 'Hutang', p.id, false, true, NOW(), NOW()
FROM chart_of_accounts p
WHERE p.code = '2000'
  AND NOT EXISTS (
    SELECT 1 FROM chart_of_accounts c WHERE c.code = '2100-006'
  );

UPDATE chart_of_accounts SET account_sub_type = 'Hutang' WHERE code = '2100-006' AND account_sub_type IS NULL;
