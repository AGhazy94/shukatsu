import { type InputHTMLAttributes, useId } from "react";
import { cn } from "@/utils/cn";

type FieldProps = InputHTMLAttributes<HTMLInputElement> & {
  label: string;
  labelClassName?: string;
  name: string;
  hint?: string;
  error?: string;
};

export function Field({ label, labelClassName, name, hint, error, id, className, ...props }: FieldProps) {
  const generatedId = useId();
  const inputId = id ?? `${name}-${generatedId}`;
  const hintId = hint ? `${inputId}-hint` : undefined;
  const errorId = error ? `${inputId}-error` : undefined;

  return (
    <div className="grid gap-1.5">
      <label htmlFor={inputId} className={cn("text-foreground text-sm font-medium", labelClassName)}>
        {label}
      </label>
      <input
        id={inputId}
        name={name}
        aria-invalid={error ? true : undefined}
        aria-describedby={[hintId, errorId].filter(Boolean).join(" ") || undefined}
        className={cn(
          "h-control rounded-control border-rule-strong bg-card text-card-foreground duration-fast ease-standard placeholder:text-muted-foreground focus-visible:border-foreground focus-visible:inset-ring-foreground min-w-0 border px-3 text-base transition-colors focus-visible:inset-ring focus-visible:outline-hidden motion-reduce:transition-none",
          error && "border-destructive",
          className,
        )}
        {...props}
      />
      {hint && !error && (
        <p id={hintId} className="text-muted-foreground text-sm">
          {hint}
        </p>
      )}
      {error && (
        <p id={errorId} className="text-destructive text-sm">
          {error}
        </p>
      )}
    </div>
  );
}
