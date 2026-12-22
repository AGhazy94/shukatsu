import { type ReactNode, type Ref, useEffect, useId, useRef } from "react";
import { useLocation, useNavigationType } from "react-router";
import { cn } from "@/utils/cn";

// History entries: the one last shown, the last one the user moved to, and the last whose title took focus.
const seen: { shown: string | null; moved: string | null; focused: string | null } = {
  shown: null,
  moved: null,
  focused: null,
};

/**
 * Every screen is a PageHead and a Sheet of Sections, so the logo, nav and h1 sit at the same x on every
 * screen. From 1024px section labels hang right-aligned in the margin beside one vertical ink rule.
 */
export function PageHead({ title, children }: { title: string; children?: ReactNode }) {
  const { key } = useLocation();
  const navigation = useNavigationType();
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    document.title = `${title} · Shukatsu`;
  }, [title]);
  // After a move the user made (a link, Back), the new title takes focus so a screen reader announces the screen.
  useEffect(() => {
    if (seen.shown !== null && seen.shown !== key && navigation !== "REPLACE") seen.moved = key;
    seen.shown = key;
    if (seen.moved !== key) return;
    // A frame later: a closing dialog hands focus back first, and a loading title may be swapped for the real one.
    const frame = requestAnimationFrame(() => {
      const lost = !document.activeElement || document.activeElement === document.body;
      if (seen.focused === key && !lost) return;
      seen.focused = key;
      heading.current?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [key, navigation]);
  return (
    <div className="lg:ml-margin mb-12 grid gap-3 [&_p]:max-w-[38em]">
      <h1 ref={heading} tabIndex={-1} className="text-title text-balance focus:outline-none">
        {title}
      </h1>
      {children}
    </div>
  );
}

/** The dateline under a page title: data, so set in mono. */
export function Dateline({ children }: { children: ReactNode }) {
  return <p className="text-muted-foreground font-mono text-sm">{children}</p>;
}

export function Sheet({ children }: { children: ReactNode }) {
  return (
    <div className="lg:before:left-margin-rule lg:[&>:not(section)]:ml-margin lg:before:border-foreground relative grid grid-cols-1 gap-12 lg:before:absolute lg:before:inset-y-0 lg:before:border-l lg:before:content-['']">
      {children}
    </div>
  );
}

export function Section({
  id: anchor,
  title,
  count,
  aside,
  hint,
  ref,
  children,
}: {
  /** An id other parts of the page can move to. */
  id?: string;
  title: string;
  count?: ReactNode;
  aside?: ReactNode;
  hint?: ReactNode;
  ref?: Ref<HTMLElement>;
  children: ReactNode;
}) {
  const id = useId();
  return (
    <section
      ref={ref}
      id={anchor}
      aria-labelledby={id}
      className="border-foreground grid scroll-mt-24 grid-cols-1 gap-x-10 gap-y-3 border-t pt-3 lg:grid-cols-[var(--spacing-margin-col)_minmax(0,1fr)] lg:border-t-0 lg:pt-0"
    >
      <div className="min-h-control flex flex-wrap items-center justify-between gap-x-3 lg:flex-col lg:items-end lg:justify-start lg:pt-3 lg:text-right">
        <h2 id={id} className="text-label text-foreground uppercase">
          {title}
          {/* The space keeps a screen reader from reading "Needs you5" as one word */}
          {count !== undefined && " "}
          {count !== undefined && (
            <span className="text-muted-foreground ml-0.5 font-mono font-normal tracking-normal">{count}</span>
          )}
        </h2>
        {aside}
      </div>
      {/* From 1024px a leading list's first row starts on the label's line, under the section rule alone */}
      <div className="lg:border-foreground grid grid-cols-1 gap-6 lg:border-t lg:pt-3 lg:[&>[data-list]:first-child]:border-t-0 lg:[&>[data-list]:first-child>:first-child]:pt-0">
        {hint && <p className="text-muted-foreground max-w-[36em]">{hint}</p>}
        {children}
      </div>
    </section>
  );
}

/** Rows split by hairlines, never boxed. */
export function List({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div data-list className={cn("border-border [&>*]:border-border border-t [&>*]:border-b", className)}>
      {children}
    </div>
  );
}

/** One row in a List; `roomy` gives it a whole line above and below. */
export function Item({ roomy, children, className }: { roomy?: boolean; children: ReactNode; className?: string }) {
  return (
    <div
      className={cn(
        "grid grid-cols-1",
        roomy ? "gap-3 py-6" : "gap-1.5 pt-3 pb-4",
        "duration-fast ease-standard transition-colors",
        className,
      )}
    >
      {children}
    </div>
  );
}

/** A hint under a field or a list, in soft small text. */
export function Note({ children, className }: { children: ReactNode; className?: string }) {
  return <p className={cn("text-muted-foreground max-w-[38em] text-sm", className)}>{children}</p>;
}

/** Small caps label: section names, field names, table heads. */
export function Label({ children, className }: { children: ReactNode; className?: string }) {
  return <span className={cn("text-label text-muted-foreground uppercase", className)}>{children}</span>;
}

/** Dates, counts, paths and file names, in the data face at 0.875em of the text around them. */
export function Mono({ children, className }: { children: ReactNode; className?: string }) {
  return <span className={cn("font-mono text-[0.875em] tracking-normal wrap-anywhere", className)}>{children}</span>;
}
