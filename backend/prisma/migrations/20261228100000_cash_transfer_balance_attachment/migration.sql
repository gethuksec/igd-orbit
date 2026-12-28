-- 20261228100000_cash_transfer_balance_attachment
-- Cash transfer feedback: authoritative before/after account balance snapshots
-- on journal entry lines, plus optional transfer document metadata on the
-- journal entry header. Additive + idempotent.

ALTER TABLE journal_entry_lines
  ADD COLUMN IF NOT EXISTS balance_before DECIMAL(15, 2);

ALTER TABLE journal_entry_lines
  ADD COLUMN IF NOT EXISTS balance_after DECIMAL(15, 2);

ALTER TABLE journal_entries
  ADD COLUMN IF NOT EXISTS attachment_path TEXT;

ALTER TABLE journal_entries
  ADD COLUMN IF NOT EXISTS attachment_file_name TEXT;

ALTER TABLE journal_entries
  ADD COLUMN IF NOT EXISTS attachment_mime_type TEXT;
