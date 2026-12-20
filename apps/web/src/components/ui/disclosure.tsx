import { CaretDownIcon } from "@phosphor-icons/react";
import type { ReactNode, Ref } from "react";
import { cn } from "@/utils/cn";

/** A native disclosure: opens on its height in `duration-base`, closes faster, and the caret turns. */
export function Disclosure({
  summary,
  children,
  defaultOpen,
  className,
  ref,
}: {
  summary: ReactNode;
  children: ReactNode;
  defaultOpen?: boolean;
  className?: string;
  ref?: Ref<HTMLDetailsElement>;
}) {
  return (
    <details ref={ref} open={defaultOpen} className={cn("group/disclosure disclosure", className)}>
      <summary className="min-h-control flex cursor-pointer list-none items-center gap-3 py-3 [&::-webkit-details-marker]:hidden">
        <span className="min-w-0 flex-1">{summary}</span>
        <CaretDownIcon
          aria-hidden
          className="text-muted-foreground duration-base ease-standard size-4 shrink-0 transition-transform group-open/disclosure:rotate-180"
        />
      </summary>
      <div className="grid grid-cols-1 gap-6 pb-6">{children}</div>
    </details>
  );
}
