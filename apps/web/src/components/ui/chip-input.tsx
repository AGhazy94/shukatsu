import { PlusIcon, XIcon } from "@phosphor-icons/react";
import { type KeyboardEvent, useId, useState } from "react";
import { afterPress } from "@/utils/after-press";
import { cn } from "@/utils/cn";
import { Button } from "./button";
import { controlClass } from "./control";

type ChipInputProps = {
  label: string;
  hint?: string;
  values: string[];
  onChange: (values: string[]) => void;
  placeholder?: string;
  max?: number;
  maxLength?: number;
  /** Struck-through chips, for things the user refuses or excludes. */
  tone?: "default" | "excluded";
  /** Returns "" for input that isn't allowed; `invalidMessage` then explains why. */
  normalize?: (value: string) => string;
  invalidMessage?: string;
  suggestions?: readonly string[];
  display?: (value: string) => string;
};

/** A list of short strings: type and press Enter (or Add), remove with the chip's button. */
export function ChipInput({
  label,
  hint,
  values,
  onChange,
  placeholder,
  max = 100,
  maxLength = 100,
  tone = "default",
  normalize = (value) => value.trim(),
  invalidMessage,
  suggestions,
  display = (value) => value,
}: ChipInputProps) {
  const id = useId();
  const [draft, setDraft] = useState("");
  const [invalid, setInvalid] = useState(false);

  function add() {
    if (!draft.trim()) return;
    const value = normalize(draft);
    setInvalid(!value);
    if (!value) return;
    if (!values.some((v) => v.toLowerCase() === value.toLowerCase()) && values.length < max) {
      onChange([...values, value]);
    }
    setDraft("");
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "Enter" || event.key === ",") {
      event.preventDefault();
      add();
    } else if (event.key === "Backspace" && !draft && values.length) {
      onChange(values.slice(0, -1));
    }
  }

  const note = invalid && invalidMessage ? invalidMessage : hint;

  return (
    <div className="grid gap-2">
      <label htmlFor={id} className="text-foreground text-sm font-medium">
        {label}
      </label>
      {values.length > 0 && (
        <ul className="flex flex-wrap gap-2" aria-label={label}>
          {values.map((value) => (
            <li
              key={value}
              className="rounded-control border-rule-strong inline-flex max-w-full items-center gap-1 border py-1 pr-1 pl-3 text-sm"
            >
              <span className={cn("wrap-anywhere", tone === "excluded" && "text-muted-foreground line-through")}>
                {display(value)}
              </span>
              <button
                type="button"
                onClick={() => onChange(values.filter((v) => v !== value))}
                className="rounded-control text-muted-foreground hover:bg-muted hover:text-seal focus-visible:outline-ring inline-grid size-7 shrink-0 cursor-pointer place-items-center focus-visible:outline-2"
                aria-label={`Remove ${display(value)}`}
              >
                <XIcon aria-hidden className="size-3.5" />
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="flex gap-2">
        <input
          id={id}
          value={draft}
          maxLength={maxLength}
          placeholder={placeholder}
          list={suggestions ? `${id}-list` : undefined}
          onChange={(event) => {
            setDraft(event.target.value);
            setInvalid(false);
          }}
          onKeyDown={onKeyDown}
          onBlur={() => afterPress(add)}
          aria-invalid={invalid || undefined}
          aria-describedby={note ? `${id}-hint` : undefined}
          className={cn(controlClass, "h-control min-w-0 flex-1")}
        />
        <Button variant="secondary" onClick={add} disabled={!draft.trim()}>
          <PlusIcon aria-hidden className="size-4" />
          Add
        </Button>
      </div>
      {suggestions && (
        <datalist id={`${id}-list`}>
          {suggestions.map((suggestion) => (
            <option key={suggestion} value={suggestion} />
          ))}
        </datalist>
      )}
      {note && (
        <p id={`${id}-hint`} className={cn("text-sm", invalid ? "text-destructive" : "text-muted-foreground")}>
          {note}
        </p>
      )}
    </div>
  );
}
