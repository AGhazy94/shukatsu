import { type ButtonVariant, buttonClass } from "./button";

/** A file picker that looks like a button; picking the same file again still counts. */
export function FileButton({
  children,
  accept,
  variant = "primary",
  disabled,
  onPick,
}: {
  children: string;
  accept: string;
  variant?: ButtonVariant;
  disabled?: boolean;
  onPick: (file: File) => void;
}) {
  return (
    <label
      className={buttonClass(
        variant,
        "has-focus-visible:outline-ring has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-disabled:cursor-not-allowed has-disabled:opacity-40",
      )}
    >
      {children}
      <input
        type="file"
        accept={accept}
        disabled={disabled}
        className="sr-only"
        onChange={(event) => {
          const file = event.target.files?.[0];
          if (file) onPick(file);
          event.target.value = "";
        }}
      />
    </label>
  );
}

export const PDF = "application/pdf,.pdf";
