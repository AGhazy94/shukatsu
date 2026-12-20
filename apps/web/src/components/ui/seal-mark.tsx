import { cn } from "@/utils/cn";

/** The seal mark: the one coloured sign, for what went out or needs the user. */
export function SealMark({ className }: { className?: string }) {
  return <span aria-hidden className={cn("bg-seal mr-2 inline-block size-2 shrink-0 align-[0.08em]", className)} />;
}
