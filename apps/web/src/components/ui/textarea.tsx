import { type TextareaHTMLAttributes, useId } from "react";
import { cn } from "@/utils/cn";
import { controlClass } from "./control";

type TextareaProps = TextareaHTMLAttributes<HTMLTextAreaElement> & {
  label: string;
  name: string;
  hint?: string;
  error?: string;
};

export function Textarea({ label, name, hint, error, id, className, rows = 4, ...props }: TextareaProps) {
  const generatedId = useId();
  const inputId = id ?? `${name}-${generatedId}`;
  const noteId = `${inputId}-note`;
  return (
    <div className="grid gap-1.5">
      <label htmlFor={inputId} className="text-foreground text-sm font-medium">
        {label}
      </label>
      <textarea
        id={inputId}
        name={name}
        rows={rows}
        aria-invalid={error ? true : undefined}
        aria-describedby={hint || error ? noteId : undefined}
        className={cn(controlClass, "py-2.5 leading-6", className)}
        {...props}
      />
      {(error || hint) && (
        <p id={noteId} className={cn("text-sm", error ? "text-destructive" : "text-muted-foreground")}>
          {error ?? hint}
        </p>
      )}
    </div>
  );
}
