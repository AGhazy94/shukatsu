import { normaliseTitle, titleReadings } from "./identity.js";
import { phraseAt } from "./text.js";

export type LinkedCv = { titles: readonly string[]; isDefault: boolean };
export type ResumeReason = { kind: "title"; words: string } | { kind: "default" };

/** The CV to send for a job title: the longest linked words found in it win, then the ones that come first; else the default. */
export function resumeForTitle<T extends LinkedCv>(
  jobTitle: string,
  cvs: readonly T[],
): { cv: T; because: ResumeReason } | null {
  // The title without its brackets and tails first, then all of it: "Specialist (LLM)".
  for (const title of titleReadings(jobTitle)) {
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

/** Which of a CV's own links pick it, and which another CV wins because it holds the same words and comes first. */
export function linksThatPick<T extends LinkedCv>(
  cv: T,
  cvs: readonly T[],
): { picks: string[]; taken: { words: string; by: T }[] } {
  const picks: string[] = [];
  const taken: { words: string; by: T }[] = [];
  for (const words of cv.titles) {
    const winner = resumeForTitle(words, cvs);
    if (winner && winner.because.kind === "title" && winner.cv !== cv) taken.push({ words, by: winner.cv });
    else picks.push(words);
  }
  return { picks, taken };
}
