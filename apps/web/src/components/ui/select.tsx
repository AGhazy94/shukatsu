import { type SelectHTMLAttributes, useId } from "react";
import { cn } from "@/utils/cn";
import { controlClass } from "./control";

type SelectProps = SelectHTMLAttributes<HTMLSelectElement> & {
  label: string;
  hideLabel?: boolean;
  labelClassName?: string;
  options: readonly { value: string; label: string }[];
};

export function Select({ label, hideLabel, labelClassName, options, id, className, ...props }: SelectProps) {
  const generatedId = useId();
  const inputId = id ?? generatedId;
  return (
    <div className="grid gap-1.5">
      <label
        htmlFor={inputId}
        className={cn("text-foreground text-sm font-medium", hideLabel && "sr-only", labelClassName)}
      >
        {label}
      </label>
      <select id={inputId} className={cn(controlClass, "h-control cursor-pointer", className)} {...props}>
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </div>
  );
}
