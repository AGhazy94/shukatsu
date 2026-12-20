import { type ReactNode, useEffect, useId, useRef } from "react";
import { cn } from "@/utils/cn";

/** Native modal <dialog>: the browser traps focus, handles Escape and restores focus on close. */
export function Dialog({
  open,
  onClose,
  title,
  wide,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  /** For reading: a posting or a long text. */
  wide?: boolean;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      onClose={onClose}
      aria-labelledby={titleId}
      className={cn(
        "rounded-card border-foreground bg-card text-card-foreground backdrop:bg-backdrop m-auto grid w-[min(32rem,calc(100vw-2rem))] gap-6 border p-6 not-open:hidden",
        wide && "w-[min(44rem,calc(100vw-2rem))]",
      )}
    >
      <h2 id={titleId} className="text-h2 font-semibold">
        {title}
      </h2>
      {children}
    </dialog>
  );
}

/** The dialog's buttons, right-aligned and wrapping on narrow screens. */
export function DialogActions({ children }: { children: ReactNode }) {
  return <div className="flex flex-wrap justify-end gap-2">{children}</div>;
}
