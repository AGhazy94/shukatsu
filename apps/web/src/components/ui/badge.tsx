import type { ReactNode } from "react";
import { cn } from "@/utils/cn";

// Full class names, not built from strings, so Tailwind can find them at build time.
const tones = {
  neutral: "bg-muted text-muted-foreground",
  saved: "bg-stage-saved/12 text-stage-saved",
  applied: "bg-stage-applied/12 text-stage-applied",
  assessment: "bg-stage-assessment/12 text-stage-assessment",
  interview: "bg-stage-interview/12 text-stage-interview",
  offer: "bg-stage-offer/12 text-stage-offer",
  rejected: "bg-stage-rejected/12 text-stage-rejected",
  withdrawn: "bg-stage-withdrawn/12 text-stage-withdrawn line-through",
} as const;

export type BadgeTone = keyof typeof tones;

export function Badge({ tone = "neutral", children }: { tone?: BadgeTone; children: ReactNode }) {
  return (
    <span className={cn("rounded-control inline-flex items-center px-2.5 py-0.5 text-xs font-medium", tones[tone])}>
      {children}
    </span>
  );
}
