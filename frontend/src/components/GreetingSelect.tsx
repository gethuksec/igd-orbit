import { FormSelect } from '@/components/ui/form-select';

export const SAPAAN_OPTIONS = ['Mas', 'Mbak', 'Bapak', 'Ibu', 'Toko'];

/** Capitalize greeting for display/selects — backend still stores lowercase. */
export const formatSapaan = (g?: string | null) =>
  g ? g.charAt(0).toUpperCase() + g.slice(1) : '';

interface GreetingSelectProps {
  value: string;
  onChange: (v: string) => void;
}

/** Shared sapaan dropdown (IGDERP-360 values, first letter uppercase). */
export default function GreetingSelect({ value, onChange }: GreetingSelectProps) {
  return (
    <FormSelect value={formatSapaan(value)} onChange={(e) => onChange(e.target.value)}>
      <option value="">—</option>
      {SAPAAN_OPTIONS.map((s) => (
        <option key={s} value={s}>
          {s}
        </option>
      ))}
    </FormSelect>
  );
}
