import * as React from 'react';
import { cn } from '@/lib/utils';
import { handleUppercaseChange, shouldForceUppercase } from '@/utils/uppercase-input';

export interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  'data-caps'?: string;
}

const Input = React.forwardRef<HTMLInputElement, InputProps>(
  ({ className, type, inputMode, readOnly, disabled, onChange, 'data-caps': dataCaps, ...props }, ref) => {
    const forceUppercase = shouldForceUppercase({
      type,
      inputMode,
      readOnly,
      disabled,
      'data-caps': dataCaps,
    });

    return (
      <input
        type={type}
        inputMode={inputMode}
        readOnly={readOnly}
        disabled={disabled}
        data-caps={dataCaps}
        className={cn(
          'flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background file:border-0 file:bg-transparent file:text-sm file:font-medium placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50',
          forceUppercase && 'uppercase',
          className,
        )}
        ref={ref}
        {...props}
        onChange={forceUppercase ? (e) => handleUppercaseChange(e, onChange) : onChange}
      />
    );
  },
);
Input.displayName = 'Input';

export { Input };
