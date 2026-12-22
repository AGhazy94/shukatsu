import { normaliseTitle } from "./identity.js";
import { normaliseForMatch, phraseAt } from "./text.js";

export type LinkedCv = { titles: readonly string[]; isDefault: boolean };
export type ResumeReason = { kind: "title"; words: string } | { kind: "default" };

/** The CV to send for a job title: the longest linked words found in it win, then the ones that come first; else the default. */
export function resumeForTitle<T extends LinkedCv>(
  jobTitle: string,
  cvs: readonly T[],
): { cv: T; because: ResumeReason } | null {
  // The title without its brackets and tails first, then all of it: "Specialist (LLM)".
  for (const title of [normaliseTitle(jobTitle), normaliseForMatch(jobTitle)]) {
    const words = title.split(" ");
    const [best] = cvs
      .flatMap((cv) =>
        cv.titles.flatMap((link) => {
          const phrase = normaliseTitle(link);
          const [at] = phrase ? phraseAt(words, phrase) : [];
          return at === undefined ? [] : [{ cv, link, at, size: phrase.split(" ").length }];
        }),
      )
      .sort((a, b) => b.size - a.size || a.at - b.at);
    if (best) return { cv: best.cv, because: { kind: "title", words: best.link } };
  }
  const fallback = cvs.find((cv) => cv.isDefault);
  return fallback ? { cv: fallback, because: { kind: "default" } } : null;
}
