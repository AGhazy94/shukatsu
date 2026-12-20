import type { ReactNode } from "react";

/** Calm and left-aligned: a 24px heading, what will appear and what to do next. No icon. */
export function EmptyState({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="grid max-w-[36em] justify-items-start gap-3 py-6">
      <h2 className="text-2xl leading-8 font-semibold">{title}</h2>
      {children}
    </div>
  );
}
