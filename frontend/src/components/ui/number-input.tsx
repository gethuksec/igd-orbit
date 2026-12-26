import * as React from 'react';
import { Input } from '@/components/ui/input';
import type { InputProps } from '@/components/ui/input';
import { formatNumberDraft, sanitizeNumberInput } from '@/utils/numberInput';

export interface NumberInputProps
  extends Omit<InputProps, 'value' | 'defaultValue' | 'onChange' | 'type'> {
  value: number | null | undefined;
  onValueChange: (value: number | null) => void;
  integer?: boolean;
  allowNegative?: boolean;
  min?: number;
  max?: number;
}

export const NumberInput = React.forwardRef<HTMLInputElement, NumberInputProps>(
  (
    {
      value,
      onValueChange,
      integer = true,
      allowNegative = false,
      onBlur,
      ...props
    },
    ref,
  ) => {
    const [draft, setDraft] = React.useState<string | null>(null);
    const prevValueRef = React.useRef(value);

    React.useEffect(() => {
      if (Object.is(prevValueRef.current, value)) return;

      prevValueRef.current = value;
      setDraft((currentDraft) => {
        if (currentDraft === null) return null;

        const { parsed } = sanitizeNumberInput(currentDraft, { integer, allowNegative });
        const valueIsEmpty = value === null || value === undefined || Number.isNaN(value);

        if (parsed === null && valueIsEmpty) return currentDraft;
        if (parsed !== null && !valueIsEmpty && parsed === value) return currentDraft;

        return null;
      });
    }, [value, integer, allowNegative]);

    const handleChange = (event: React.ChangeEvent<HTMLInputElement>) => {
      const { display, parsed } = sanitizeNumberInput(event.target.value, {
        integer,
        allowNegative,
      });

      setDraft(display);
      onValueChange(parsed);
    };

    const handleBlur = (event: React.FocusEvent<HTMLInputElement>) => {
      onBlur?.(event);
      setDraft(null);
    };

    const display = draft !== null ? draft : formatNumberDraft(value);

    return (
      <Input
        ref={ref}
        {...props}
        type="text"
        inputMode={integer ? 'numeric' : 'decimal'}
        value={display}
        onChange={handleChange}
        onBlur={handleBlur}
      />
    );
  },
);

NumberInput.displayName = 'NumberInput';
