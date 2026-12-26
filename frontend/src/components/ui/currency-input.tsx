import * as React from 'react';
import { Input } from '@/components/ui/input';
import type { InputProps } from '@/components/ui/input';
import { formatDotInteger, parseDotInteger } from '@/utils/numberInput';

export interface CurrencyInputProps
  extends Omit<InputProps, 'value' | 'defaultValue' | 'onChange' | 'type'> {
  value: number | null | undefined;
  onValueChange: (value: number | null) => void;
  allowNegative?: boolean;
  max?: number;
  min?: number;
}

function formatCurrencyValue(value: number | null | undefined, allowNegative: boolean): string {
  if (value === null || value === undefined || Number.isNaN(value) || !Number.isFinite(value)) {
    return '';
  }
  return formatDotInteger(value, { allowNegative });
}

function caretPosition(formatted: string, digitCount: number, includeMinus: boolean): number {
  let start = 0;

  if (includeMinus && formatted.startsWith('-')) {
    start = 1;
    if (digitCount === 0) return 1;
  }

  if (digitCount === 0) return 0;

  let seenDigits = 0;
  for (let i = start; i < formatted.length; i += 1) {
    const code = formatted.charCodeAt(i);
    if (code >= 48 && code <= 57) {
      seenDigits += 1;
      if (seenDigits === digitCount) return i + 1;
    }
  }

  return formatted.length;
}

export const CurrencyInput = React.forwardRef<HTMLInputElement, CurrencyInputProps>(
  ({ value, onValueChange, allowNegative = false, onBlur, ...props }, ref) => {
    const inputRef = React.useRef<HTMLInputElement | null>(null);
    const setRefs = React.useCallback(
      (node: HTMLInputElement | null) => {
        inputRef.current = node;
        if (typeof ref === 'function') {
          ref(node);
        } else if (ref) {
          ref.current = node;
        }
      },
      [ref],
    );

    const [bareMinus, setBareMinus] = React.useState(false);
    const [caretTick, setCaretTick] = React.useState(0);
    const caretRef = React.useRef<{ digits: number; includeMinus: boolean } | null>(null);

    const isEmpty =
      value === null ||
      value === undefined ||
      Number.isNaN(value) ||
      !Number.isFinite(value);
    const display =
      allowNegative && bareMinus && isEmpty ? '-' : formatCurrencyValue(value, allowNegative);

    React.useEffect(() => {
      if (!allowNegative || !isEmpty) {
        setBareMinus(false);
      }
    }, [allowNegative, isEmpty]);

    React.useLayoutEffect(() => {
      if (caretTick === 0) return;

      const pending = caretRef.current;
      const element = inputRef.current;
      caretRef.current = null;

      if (!pending || !element || document.activeElement !== element) return;

      if (element.value !== display) {
        element.value = display;
      }

      const position = caretPosition(display, pending.digits, pending.includeMinus);
      element.setSelectionRange(position, position);
    }, [caretTick, display]);

    const handleChange = (event: React.ChangeEvent<HTMLInputElement>) => {
      const raw = event.target.value;
      const caret = event.target.selectionStart ?? raw.length;
      const rawBeforeCaret = raw.slice(0, caret);
      const digitsBeforeCaret = (rawBeforeCaret.match(/\d/g) ?? []).length;
      const includeMinusBeforeCaret =
        allowNegative && rawBeforeCaret.trimStart().startsWith('-');
      const hasLeadingMinus = allowNegative && raw.trimStart().startsWith('-');
      const digits = raw.replace(/\D/g, '');

      if (digits === '') {
        setBareMinus(hasLeadingMinus);
        caretRef.current = { digits: 0, includeMinus: hasLeadingMinus };
        setCaretTick((tick) => tick + 1);
        onValueChange(null);
        return;
      }

      const parsed = parseDotInteger(raw, { allowNegative });

      setBareMinus(false);
      caretRef.current = { digits: digitsBeforeCaret, includeMinus: includeMinusBeforeCaret };
      setCaretTick((tick) => tick + 1);
      onValueChange(parsed);
    };

    const handleBlur = (event: React.FocusEvent<HTMLInputElement>) => {
      onBlur?.(event);

      if (bareMinus) {
        setBareMinus(false);
      }
    };

    return (
      <Input
        ref={setRefs}
        {...props}
        type="text"
        inputMode={allowNegative ? 'text' : 'numeric'}
        value={display}
        onChange={handleChange}
        onBlur={handleBlur}
      />
    );
  },
);

CurrencyInput.displayName = 'CurrencyInput';
