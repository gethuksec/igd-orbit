import { useState } from 'react';
import { Check, ChevronDown } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from '@/components/ui/command';

export interface SearchOption {
  value: string;
  label: string;
  /** Right-aligned muted hint (code, kode wilayah, tier…). */
  sub?: string;
}

interface SingleProps {
  multiple?: false;
  value: string;
  onChange: (value: string) => void;
}

interface MultiProps {
  multiple: true;
  value: string[];
  onChange: (value: string[]) => void;
}

interface BaseProps {
  options: SearchOption[];
  placeholder?: string;
  searchPlaceholder?: string;
  emptyText?: string;
  disabled?: boolean;
  className?: string;
  /** `sm` = filter/footer density (h-8); `md` = form-field density (h-10, matches Input). */
  selectSize?: 'sm' | 'md';
  /** id of the trigger, so a <Label htmlFor> can point at it. */
  id?: string;
}

/**
 * The single searchable dropdown for IGD-Orbit (dropdown standard, 2026-12).
 *
 * Use for long/growing option lists — products, customers, suppliers, wilayah
 * (provinsi → kabupaten → kecamatan), employees, positions, warehouses, racks.
 * Short fixed enums use `FormSelect` instead. Both share the same trigger
 * geometry (h-10, rounded-md, border-input, text-sm, trailing ChevronDown) so a
 * form mixing the two reads as one control family.
 */
export default function SearchableSelect(props: BaseProps & (SingleProps | MultiProps)) {
  const [open, setOpen] = useState(false);
  const {
    options,
    placeholder = 'Pilih…',
    searchPlaceholder = 'Cari…',
    emptyText = 'Tidak ada hasil',
    disabled,
    className,
    selectSize = 'md',
    id,
  } = props;

  const byValue = new Map(options.map((o) => [o.value, o]));

  const singleValue = props.multiple ? '' : props.value;
  const hasValue = props.multiple ? props.value.length > 0 : !!props.value;

  const display = props.multiple
    ? props.value.length === 0
      ? placeholder
      : props.value.length === 1
        ? (byValue.get(props.value[0])?.label ?? props.value[0])
        : `${byValue.get(props.value[0])?.label ?? props.value[0]} +${props.value.length - 1}`
    : singleValue
      ? (byValue.get(singleValue)?.label ?? singleValue)
      : placeholder;

  const isSelected = (v: string) =>
    props.multiple ? props.value.includes(v) : props.value === v;

  const pick = (v: string) => {
    if (props.multiple) {
      const next = props.value.includes(v)
        ? props.value.filter((x) => x !== v)
        : [...props.value, v];
      props.onChange(next);
    } else {
      props.onChange(v);
      setOpen(false);
    }
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          id={id}
          type="button"
          role="combobox"
          aria-expanded={open}
          disabled={disabled}
          className={cn(
            'flex w-full items-center justify-between gap-2 rounded-md border border-input bg-background px-3 text-left',
            'ring-offset-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2',
            'disabled:cursor-not-allowed disabled:opacity-50',
            selectSize === 'sm' ? 'h-8 text-xs' : 'h-10 py-2 text-sm',
            className,
          )}
        >
          <span className={cn('truncate', !hasValue && 'text-muted-foreground')}>{display}</span>
          <ChevronDown
            aria-hidden="true"
            className={cn(
              'shrink-0 text-muted-foreground transition-transform',
              selectSize === 'sm' ? 'h-3.5 w-3.5' : 'h-4 w-4',
              open && 'rotate-180',
            )}
          />
        </button>
      </PopoverTrigger>
      <PopoverContent className="w-[--radix-popover-trigger-width] p-0" align="start">
        <Command>
          <CommandInput placeholder={searchPlaceholder} />
          <CommandList>
            <CommandEmpty>{emptyText}</CommandEmpty>
            <CommandGroup>
              {options.map((o) => (
                <CommandItem
                  key={o.value}
                  value={`${o.label} ${o.sub ?? ''} ${o.value}`}
                  onSelect={() => pick(o.value)}
                >
                  <Check
                    className={cn('mr-2 h-4 w-4 shrink-0', isSelected(o.value) ? 'opacity-100' : 'opacity-0')}
                  />
                  <span className="truncate">{o.label}</span>
                  {o.sub && (
                    <span className="ml-auto pl-2 text-xs text-muted-foreground">{o.sub}</span>
                  )}
                </CommandItem>
              ))}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
