-- Enable SE (Sales Executive) positions in the PoS Sales picker.
-- Matches both the stable title code and any custom Sales Executive title name.
UPDATE positions
SET show_on_pos_picker = true
WHERE UPPER(code) = 'SE'
   OR LOWER(name) LIKE '%sales executive%';
