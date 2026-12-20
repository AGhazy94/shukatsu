import { CheckCircleIcon, InfoIcon, WarningCircleIcon } from "@phosphor-icons/react";
import { type ReactNode, useEffect, useRef } from "react";
import { cn } from "@/utils/cn";

const tones = {
  error: { className: "border-destructive text-destructive", Icon: WarningCircleIcon },
  success: { className: "border-success text-success", Icon: CheckCircleIcon },
  info: { className: "border-primary text-primary", Icon: InfoIcon },
} as const;

type AlertProps = {
  tone?: keyof typeof tones;
  /** Move focus here on mount, so keyboard and screen-reader users land on a form error. */
  focusOnMount?: boolean;
  children: ReactNode;
};

export function Alert({ tone = "info", focusOnMount = false, children }: AlertProps) {
  const ref = useRef<HTMLDivElement>(null);
  const { className, Icon } = tones[tone];

  useEffect(() => {
    if (focusOnMount) ref.current?.focus();
  }, [focusOnMount]);

  return (
    <div
      ref={ref}
      role={tone === "error" ? "alert" : "status"}
      tabIndex={focusOnMount ? -1 : undefined}
      className={cn(
        "focus-visible:outline-ring flex gap-2 border-l-2 py-0.5 pl-4 text-sm focus-visible:outline-2 focus-visible:outline-offset-2",
        className,
      )}
    >
      <Icon aria-hidden className="mt-0.5 size-4 shrink-0" />
      <div>{children}</div>
    </div>
  );
}
