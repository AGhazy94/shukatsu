import type { FieldLimit, TextKind } from "@shukatsu/shared/domain";
import { checkText } from "@shukatsu/shared/rules/writing";

export type TextToStore = { field: string; text: string; kind?: TextKind; limit?: FieldLimit; maxLetterWords?: number };

/** `text_rules_failed` naming every text that fails check_text, or null when all pass; an empty note has nothing to check. */
export function refuseFailingTexts(texts: readonly TextToStore[]) {
  const failed = texts
    .filter((t) => t.text.trim())
    .map((t) => ({
      field: t.field,
      check: checkText({
        text: t.text,
        kind: t.kind ?? "body",
        limit: t.limit ?? { kind: "none" },
        maxLetterWords: t.maxLetterWords,
      }),
    }))
    .filter((f) => !f.check.passes);
  if (!failed.length) return null;
  return {
    error: {
      code: "text_rules_failed" as const,
      message:
        "Some text breaks Shukatsu's writing rules, so nothing was saved. Rewrite each text named in `texts` until check_text passes, then call again.",
      texts: failed,
    },
  };
}
