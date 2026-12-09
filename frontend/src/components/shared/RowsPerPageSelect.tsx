import { FormSelect } from '@/components/ui/form-select';

interface RowsPerPageSelectProps {
  value: number;
  onChange: (value: number) => void;
  options?: number[];
}

/**
 * Rows-per-page dropdown for list footers (approved mockup 2026-08-24).
 * Lives in the table footer next to pagination — NOT inside the filter popup.
 */
export function RowsPerPageSelect({
  value,
  onChange,
  options = [10, 25, 50, 100],
}: RowsPerPageSelectProps) {
  return (
    <div className="flex items-center gap-2 text-sm text-muted-foreground">
      <span className="whitespace-nowrap text-xs">Baris per halaman</span>
      <FormSelect
        selectSize="sm"
        wrapperClassName="w-20"
        value={String(value)}
        onChange={(e) => onChange(Number(e.target.value))}
      >
        {options.map((opt) => (
          <option key={opt} value={String(opt)}>
            {opt}
          </option>
        ))}
      </FormSelect>
    </div>
  );
}
