import { useEffect, useState } from "react";
import { cn } from "@/utils/cn";

/** Monospace text on the sunk ground with Copy; "Copied" holds for 2 s and the text flashes once. */
export function CopyField({ value, label }: { value: string; label: string }) {
  const [copied, setCopied] = useState(0);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(0), 2000);
    return () => clearTimeout(timer);
  }, [copied]);

  async function copy() {
    await navigator.clipboard?.writeText(value).catch(() => {});
    setCopied(Date.now());
  }

  return (
    <div className="rounded-control border-rule-strong bg-muted flex max-w-xl items-stretch border">
      <code
        key={copied}
        className={cn(
          "min-w-0 flex-1 self-center px-3 py-2.5 font-mono text-sm wrap-anywhere",
          copied && "animate-[copied_400ms_steps(1,end)]",
        )}
      >
        <span className="sr-only">{label}: </span>
        {value}
      </code>
      <button
        type="button"
        onClick={copy}
        className="min-h-control border-rule-strong bg-card duration-fast ease-standard hover:bg-primary hover:text-on-primary active:bg-primary-press active:text-on-primary active:duration-press text-control min-w-22 cursor-pointer border-l px-4 font-medium transition-colors focus-visible:-outline-offset-4"
      >
        <span key={copied ? "copied" : "copy"} aria-live="polite" className={cn(copied && "animate-fade-in")}>
          {copied ? "Copied" : "Copy"}
        </span>
      </button>
    </div>
  );
}
