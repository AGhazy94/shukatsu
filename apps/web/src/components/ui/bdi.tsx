import type { ReactNode } from "react";

// The first strong letter decides: Arabic or Hebrew script gets its lang, so a screen reader reads it in that voice.
const FIRST_STRONG =
  /[A-Za-z\u00C0-\u024F\u0370-\u03FF\u0400-\u04FF]|([\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF])|([\u0590-\u05FF\uFB1D-\uFB4F])/;

function langOf(text: string) {
  const match = FIRST_STRONG.exec(text);
  return match?.[1] ? "ar" : match?.[2] ? "he" : undefined;
}

/** Data in another direction or language: isolated so it cannot reorder the sentence, and tagged for screen readers. */
export function Bdi({ children }: { children: ReactNode }) {
  return <bdi lang={typeof children === "string" ? langOf(children) : undefined}>{children}</bdi>;
}
