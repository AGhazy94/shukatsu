import { CircleNotchIcon } from "@phosphor-icons/react";
import type { ButtonHTMLAttributes, ReactNode } from "react";
import { cn } from "@/utils/cn";

// Hover and press only change colour, never size; `not-disabled:` keeps a disabled button still.
const variants = {
  primary:
    "border-primary bg-primary text-on-primary not-disabled:hover:border-primary-hover not-disabled:hover:bg-primary-hover not-disabled:active:border-primary-press not-disabled:active:bg-primary-press",
  secondary:
    "border-primary text-foreground not-disabled:hover:bg-primary not-disabled:hover:text-on-primary not-disabled:active:bg-primary-press not-disabled:active:text-on-primary",
  text: "border-transparent px-2 text-foreground underline decoration-1 underline-offset-[0.2em] hover:decoration-2 active:bg-muted",
  seal: "border-seal bg-seal text-on-seal not-disabled:hover:border-seal-hover not-disabled:hover:bg-seal-hover not-disabled:active:border-seal-press not-disabled:active:bg-seal-press",
  "seal-text":
    "border-transparent px-2 text-seal underline decoration-1 underline-offset-[0.2em] hover:decoration-2 active:bg-muted",
  icon: "w-control border-transparent px-0 text-muted-foreground hover:text-foreground active:bg-muted",
} as const;

export type ButtonVariant = keyof typeof variants;

/** The button look, for router links that act as buttons. */
export function buttonClass(variant: ButtonVariant = "primary", className?: string) {
  return cn(
    "rounded-control min-h-control duration-fast ease-standard active:duration-press text-control inline-flex cursor-pointer items-center justify-center gap-2 border px-4.5 font-medium no-underline transition-colors disabled:cursor-not-allowed disabled:opacity-40",
    variants[variant],
    className,
  );
}

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: ButtonVariant;
  /** Set to show work in progress; with `busyLabel` the two labels share one grid cell, so the width never changes. */
  busy?: boolean;
  busyLabel?: ReactNode;
};

export function Button({
  variant = "primary",
  busy,
  busyLabel,
  disabled,
  className,
  children,
  type = "button",
  ...props
}: ButtonProps) {
  const holdsBusy = busyLabel !== undefined;
  return (
    <button
      type={type}
      disabled={disabled || busy}
      aria-busy={busy || undefined}
      className={buttonClass(
        variant,
        cn(
          holdsBusy && "inline-grid justify-items-center",
          "aria-busy:cursor-progress aria-busy:opacity-100",
          className,
        ),
      )}
      {...props}
    >
      {holdsBusy ? (
        <>
          <span className={cn("col-start-1 row-start-1 inline-flex items-center gap-2", busy && "invisible")}>
            {children}
          </span>
          <span
            aria-hidden={!busy}
            className={cn("col-start-1 row-start-1 inline-flex items-center gap-2", !busy && "invisible")}
          >
            <CircleNotchIcon aria-hidden className="size-4 animate-spin" />
            {busyLabel}
          </span>
        </>
      ) : (
        children
      )}
    </button>
  );
}
