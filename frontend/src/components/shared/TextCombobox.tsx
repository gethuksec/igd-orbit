import { useEffect, useMemo, useState } from 'react';
import { Input } from '@/components/ui/input';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { cn } from '@/lib/utils';

export interface TextComboboxProps {
  value: string;
  onChange: (value: string) => void;
  suggestions?: string[];
  suggestFn?: (q: string) => Promise<any[]>;
  placeholder?: string;
  disabled?: boolean;
  id?: string;
  className?: string;
  inputClassName?: string;
  maxSuggestions?: number;
}

/**
 * Compact shadcn Popover + Input free-text combobox. Shows static and/or
 * async suggestions while still allowing any typed value (Input inherits the
 * global CAPSLOCK rule).
 */
export function TextCombobox({
  value,
  onChange,
  suggestions = [],
  suggestFn,
  placeholder,
  disabled,
  id,
  className,
  inputClassName,
  maxSuggestions = 8,
}: TextComboboxProps) {
  const [open, setOpen] = useState(false);
  const [remote, setRemote] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!suggestFn || !open) {
      if (!suggestFn) setRemote([]);
      return;
    }
    let active = true;
    setLoading(true);
    const timer = setTimeout(async () => {
      try {
        const rows = await suggestFn(value.trim());
        if (active) {
          setRemote(
            (Array.isArray(rows) ? rows : [])
              .map((r: any) =>
                typeof r === 'string'
                  ? r
                  : r?.name ?? r?.label ?? r?.deviceUnit ?? r?.value ?? '',
              )
              .filter(Boolean),
          );
        }
      } catch {
        if (active) setRemote([]);
      } finally {
        if (active) setLoading(false);
      }
    }, 200);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [open, value, suggestFn]);

  const merged = useMemo(() => {
    const q = value.trim().toLowerCase();
    const seen = new Set<string>();
    const out: string[] = [];
    for (const raw of [...remote, ...suggestions]) {
      const text = String(raw ?? '').trim();
      if (!text) continue;
      const key = text.toLowerCase();
      if (seen.has(key)) continue;
      if (q && !key.includes(q)) continue;
      seen.add(key);
      out.push(text);
      if (out.length >= maxSuggestions) break;
    }
    return out;
  }, [remote, suggestions, value, maxSuggestions]);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Input
          id={id}
          value={value}
          disabled={disabled}
          placeholder={placeholder}
          autoComplete="off"
          className={cn(inputClassName)}
          onChange={(e) => {
            onChange(e.target.value);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') setOpen(false);
          }}
        />
      </PopoverTrigger>
      {open && (merged.length > 0 || loading) && (
        <PopoverContent
          align="start"
          sideOffset={4}
          className={cn('w-[--radix-popover-trigger-width] p-0', className)}
          onOpenAutoFocus={(e) => e.preventDefault()}
        >
          <div className="max-h-56 overflow-y-auto py-1">
            {merged.map((s) => (
              <button
                key={s}
                type="button"
                className="block w-full px-3 py-1.5 text-left text-sm hover:bg-muted"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  onChange(s);
                  setOpen(false);
                }}
              >
                {s}
              </button>
            ))}
            {loading && merged.length === 0 && (
              <div className="px-3 py-2 text-xs text-muted-foreground">Mencari…</div>
            )}
          </div>
        </PopoverContent>
      )}
    </Popover>
  );
}

export default TextCombobox;
