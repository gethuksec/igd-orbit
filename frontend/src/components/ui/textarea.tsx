import * as React from "react";
import { cn } from "@/lib/utils";
import { handleUppercaseChange, shouldForceUppercase } from "@/utils/uppercase-input";

export interface TextareaProps extends React.TextareaHTMLAttributes<HTMLTextAreaElement> {
  "data-caps"?: string;
}

const Textarea = React.forwardRef<HTMLTextAreaElement, TextareaProps>(
  ({ className, inputMode, readOnly, disabled, onChange, "data-caps": dataCaps, ...props }, ref) => {
    const forceUppercase = shouldForceUppercase({
      inputMode,
      readOnly,
      disabled,
      "data-caps": dataCaps,
    });

    return (
      <textarea
        inputMode={inputMode}
        readOnly={readOnly}
        disabled={disabled}
        data-caps={dataCaps}
        className={cn(
          "flex min-h-[80px] w-full rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50",
          forceUppercase && "uppercase",
          className,
        )}
        ref={ref}
        {...props}
        onChange={forceUppercase ? (e) => handleUppercaseChange(e, onChange) : onChange}
      />
    );
  },
);
Textarea.displayName = "Textarea";

export { Textarea };
