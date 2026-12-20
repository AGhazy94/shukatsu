import { cn } from "@/utils/cn";

export function Skeleton({ className }: { className?: string }) {
  return <div aria-hidden className={cn("bg-muted my-1.5 h-3 animate-pulse", className)} />;
}

/** A labelled loading region: screen readers hear the label, sighted users see rows shaped like the content. */
export function LoadingBlock({ label, rows = 3 }: { label: string; rows?: number }) {
  return (
    <div role="status" aria-busy="true" className="grid gap-6 py-3">
      <span className="sr-only">{label}</span>
      {Array.from({ length: rows }, (_, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: static placeholders
        <div key={i} className="grid">
          <Skeleton className="w-24" />
          <Skeleton className={["w-[70%]", "w-[55%]", "w-[62%]", "w-[48%]"][i % 4]} />
        </div>
      ))}
    </div>
  );
}
