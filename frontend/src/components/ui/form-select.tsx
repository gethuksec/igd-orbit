import * as React from 'react';
import { ChevronDown } from 'lucide-react';
import { cn } from '@/lib/utils';

export interface FormSelectProps extends React.SelectHTMLAttributes<HTMLSelectElement> {
  /**
   * Rendered as the first `<option value="">` — the "nothing selected" row.
   * Give it the empty-state copy ("Pilih Kategori", "Semua Status").
   */
  placeholder?: string;
  /** `sm` = filter/footer density (h-8); `md` = form-field density (h-10, matches Input). */
  selectSize?: 'sm' | 'md';
  /** Value-first alternative to `onChange` — kept so the old `ui/select` call sites migrate without a rewrite. */
  onValueChange?: (value: string) => void;
  /** Extra classes on the relative wrapper (width overrides for inline/footer use). */
  wrapperClassName?: string;
}

/**
 * The single styled-native dropdown for IGD-Orbit (dropdown standard, 2026-12).
 *
 * Use for short, fixed option lists (status, tipe, ya/tidak, sapaan, bulan,
 * rows-per-page). Long/growing lists (products, customers, wilayah, employees)
 * use `SearchableSelect` instead — same height, radius and chevron so both read
 * as one control family.
 *
 * The control mirrors `Input` exactly (h-10, rounded-md, border-input, text-sm)
 * so a select sitting beside a text input lines up; `appearance-none` plus the
 * absolutely-placed ChevronDown replaces the OS arrow that made the old
 * kecamatan select render with no arrow at all.
 */
export const FormSelect = React.forwardRef<HTMLSelectElement, FormSelectProps>(
  ({ className, children, placeholder, selectSize = 'md', onValueChange, onChange, wrapperClassName, ...props }, ref) => (
    <div className={cn('relative w-full', wrapperClassName)}>
      <select
        ref={ref}
        className={cn(
          'w-full appearance-none rounded-md border border-input bg-background pl-3 pr-9 ring-offset-background',
          'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2',
          'disabled:cursor-not-allowed disabled:opacity-50',
          selectSize === 'sm' ? 'h-8 text-xs' : 'h-10 py-2 text-sm',
          className,
        )}
        onChange={(e) => {
          onChange?.(e);
          onValueChange?.(e.target.value);
        }}
        {...props}
      >
        {placeholder !== undefined && <option value="">{placeholder}</option>}
        {children}
      </select>
      <ChevronDown
        aria-hidden="true"
        className={cn(
          'pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground',
          selectSize === 'sm' ? 'h-3.5 w-3.5' : 'h-4 w-4',
        )}
      />
    </div>
  ),
);
FormSelect.displayName = 'FormSelect';
