import * as React from 'react';
import { Check, ChevronDown } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';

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

type Item = {
  value: string;
  label: React.ReactNode;
  text: string;
  disabled?: boolean;
  group?: string;
};

function toText(node: React.ReactNode): string {
  if (node === null || node === undefined || typeof node === 'boolean') return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(toText).join('');
  if (React.isValidElement(node)) return toText((node.props as { children?: React.ReactNode }).children);
  return '';
}

function collectOptions(children: React.ReactNode): Item[] {
  const out: Item[] = [];
  const push = (child: React.ReactElement<Record<string, unknown>>, group?: string) => {
    const p = child.props as { value?: unknown; children?: React.ReactNode; disabled?: boolean };
    out.push({
      value: p.value === undefined || p.value === null ? toText(p.children) : String(p.value),
      label: p.children,
      text: toText(p.children),
      disabled: !!p.disabled,
      group,
    });
  };
  React.Children.forEach(children, (child) => {
    if (!React.isValidElement(child)) return;
    const el = child as React.ReactElement<{ label?: string; children?: React.ReactNode }>;
    if (el.type === 'optgroup') {
      const label = el.props.label ? String(el.props.label) : undefined;
      React.Children.forEach(el.props.children, (c) => {
        if (React.isValidElement(c)) push(c as React.ReactElement<Record<string, unknown>>, label);
      });
    } else {
      push(el as React.ReactElement<Record<string, unknown>>);
    }
  });
  return out;
}

/**
 * The single dropdown for IGD-Orbit (dropdown standard, 2026-12).
 *
 * Short, fixed option lists (status, tipe, ya/tidak, sapaan, bulan,
 * rows-per-page) use this. Long/growing lists (products, customers, wilayah,
 * employees) use `SearchableSelect` — both share one face: h-10 (h-8 for `sm`),
 * rounded-md, border-input, text-sm, trailing ChevronDown and the same popover
 * panel, so a form mixing the two reads as one control family.
 *
 * Renders a custom listbox instead of a native `<select>`: the closed control
 * could always be styled, but the OPEN list was drawn by the OS (macOS/Windows
 * menus, system font, 8px corners) — the one part of the UI no CSS reaches.
 * The public API is unchanged (`value` + `onChange(event)` + `onValueChange`);
 * `<option>` / `<optgroup>` children still drive the rows, so existing call
 * sites keep working untouched.
 */
export const FormSelect = React.forwardRef<HTMLSelectElement, FormSelectProps>((props, ref) => {
  const {
    className,
    children,
    placeholder,
    selectSize = 'md',
    onValueChange,
    onChange,
    wrapperClassName,
    value,
    defaultValue,
    disabled,
    id,
    name,
    'aria-label': ariaLabel,
    'aria-labelledby': ariaLabelledBy,
    title,
    tabIndex,
    autoFocus,
    onBlur,
    onFocus,
    ...rest
  } = props;

  const [open, setOpen] = React.useState(false);
  const [inner, setInner] = React.useState<string>(() =>
    defaultValue === undefined || defaultValue === null ? '' : String(defaultValue),
  );
  const [active, setActive] = React.useState(0);
  const btnRef = React.useRef<HTMLButtonElement>(null);
  const listRef = React.useRef<HTMLDivElement>(null);
  const uid = React.useId();

  const controlled = value !== undefined;
  const currentValue = controlled ? (value === null ? '' : String(value)) : inner;

  const items = React.useMemo(() => {
    const base = collectOptions(children);
    return placeholder !== undefined
      ? [{ value: '', label: placeholder, text: placeholder }, ...base]
      : base;
  }, [children, placeholder]);

  const selectedIndex = items.findIndex((i) => i.value === currentValue);
  const selected = selectedIndex >= 0 ? items[selectedIndex] : undefined;
  const isPlaceholder = !selected || selected.value === '';

  React.useImperativeHandle(
    ref,
    () => ({ focus: () => btnRef.current?.focus(), blur: () => btnRef.current?.blur() }) as unknown as HTMLSelectElement,
    [],
  );

  const commit = (item: Item) => {
    if (item.disabled) return;
    setOpen(false);
    if (!controlled) setInner(item.value);
    const synthetic = {
      target: { value: item.value, name },
      currentTarget: { value: item.value, name },
    } as unknown as React.ChangeEvent<HTMLSelectElement>;
    onChange?.(synthetic);
    onValueChange?.(item.value);
  };

  const enabledIndexes = items.map((i, idx) => (i.disabled ? -1 : idx)).filter((i) => i >= 0);

  const move = (dir: 1 | -1) => {
    if (!enabledIndexes.length) return;
    const pos = enabledIndexes.indexOf(active);
    const nextPos =
      pos === -1
        ? dir === 1
          ? 0
          : enabledIndexes.length - 1
        : (pos + dir + enabledIndexes.length) % enabledIndexes.length;
    setActive(enabledIndexes[nextPos]);
  };

  const openList = () => {
    if (disabled) return;
    const start = selectedIndex >= 0 && !items[selectedIndex]?.disabled ? selectedIndex : enabledIndexes[0] ?? 0;
    setActive(start);
    setOpen(true);
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>) => {
    if (disabled) return;
    if (!open) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        openList();
        return;
      }
    } else {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        move(1);
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        move(-1);
        return;
      }
      if (e.key === 'Home') {
        e.preventDefault();
        setActive(enabledIndexes[0] ?? 0);
        return;
      }
      if (e.key === 'End') {
        e.preventDefault();
        setActive(enabledIndexes[enabledIndexes.length - 1] ?? 0);
        return;
      }
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        const it = items[active];
        if (it) commit(it);
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        setOpen(false);
        return;
      }
      if (e.key === 'Tab') {
        setOpen(false);
        return;
      }
    }
    // type-ahead: jump to the next option starting with the typed letter
    if (e.key.length === 1 && /\S/.test(e.key)) {
      const q = e.key.toLowerCase();
      const after = [...items.keys()].filter((i) => i >= active + 1);
      const before = [...items.keys()].filter((i) => i < active + 1);
      const hit = [...after, ...before].find((i) => !items[i].disabled && items[i].text.toLowerCase().startsWith(q));
      if (hit !== undefined) {
        if (!open) openList();
        setActive(hit);
      }
    }
  };

  // keep the active row in view while arrowing
  React.useEffect(() => {
    if (!open) return;
    const node = listRef.current?.querySelector<HTMLElement>(`[data-idx="${active}"]`);
    node?.scrollIntoView({ block: 'nearest' });
  }, [open, active]);

  const rowPad = selectSize === 'sm' ? 'py-1 text-xs' : 'py-2 text-sm';
  let lastGroup: string | undefined;

  return (
    <div className={cn('relative w-full', wrapperClassName)}>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <button
            ref={btnRef}
            id={id}
            name={name}
            type="button"
            role="combobox"
            aria-expanded={open}
            aria-haspopup="listbox"
            aria-controls={open ? `${uid}-listbox` : undefined}
            aria-label={ariaLabel}
            aria-labelledby={ariaLabelledBy}
            title={title}
            tabIndex={tabIndex}
            autoFocus={autoFocus}
            disabled={disabled}
            onKeyDown={onKeyDown}
            onBlur={onBlur as unknown as React.FocusEventHandler<HTMLButtonElement>}
            onFocus={onFocus as unknown as React.FocusEventHandler<HTMLButtonElement>}
            className={cn(
              'flex w-full items-center justify-between gap-2 rounded-md border border-input bg-background px-3 text-left',
              'ring-offset-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2',
              'disabled:cursor-not-allowed disabled:opacity-50',
              selectSize === 'sm' ? 'h-8 text-xs' : 'h-10 py-2 text-sm',
              className,
            )}
            {...(rest as Record<string, unknown>)}
          >
            <span className={cn('truncate', isPlaceholder && 'text-muted-foreground')}>
              {selected ? selected.label : ' '}
            </span>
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
        <PopoverContent
          align="start"
          sideOffset={4}
          className="w-[--radix-popover-trigger-width] min-w-[8rem] overflow-hidden p-0"
          onOpenAutoFocus={(e) => e.preventDefault()}
        >
          <div
            ref={listRef}
            id={`${uid}-listbox`}
            role="listbox"
            aria-label={ariaLabel}
            className="max-h-72 overflow-y-auto p-1"
          >
            {items.map((item, idx) => {
              const header = item.group && item.group !== lastGroup ? item.group : undefined;
              lastGroup = item.group;
              const isSelected = idx === selectedIndex;
              return (
                <React.Fragment key={`${item.group ?? ''}-${item.value}-${idx}`}>
                  {header && <div className="px-2 py-1.5 text-xs font-medium text-muted-foreground">{header}</div>}
                  <button
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    aria-disabled={item.disabled || undefined}
                    data-idx={idx}
                    onMouseEnter={() => !item.disabled && setActive(idx)}
                    onClick={() => commit(item)}
                    className={cn(
                      'flex w-full items-center gap-2 rounded-sm px-2 text-left outline-none transition-colors',
                      rowPad,
                      item.disabled
                        ? 'cursor-not-allowed text-muted-foreground opacity-50'
                        : 'cursor-pointer hover:bg-accent hover:text-accent-foreground',
                      active === idx && !item.disabled && 'bg-accent text-accent-foreground',
                    )}
                  >
                    <Check
                      className={cn('h-4 w-4 shrink-0', isSelected ? 'opacity-100' : 'opacity-0')}
                      aria-hidden="true"
                    />
                    <span className="truncate">{item.label}</span>
                  </button>
                </React.Fragment>
              );
            })}
          </div>
        </PopoverContent>
      </Popover>
    </div>
  );
});
FormSelect.displayName = 'FormSelect';
