import type { JobSeen, NormalisedText, Stack, StackHit } from "../domain.js";
import { phraseAt } from "./text.js";

/** Lower-cased words with "#" and "+" kept, so "C#" and "C++" stay apart and "JavaScript" never holds "Java"; ".NET" reads as "net". */
export const stackWords = (text: string) =>
  text
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}#+]+/gu, " ")
    .trim()
    .split(" ")
    .filter(Boolean);

const entryPhrase = (entry: string) => stackWords(entry).join(" ") as NormalisedText;

/**
 * A refused stack in the title blocks, unless a wanted stack is also in the title outside it
 * ("React" in "React Native Developer" does not count), which makes it a half-and-half role to ask
 * about. A refused stack only in the posting or the form questions asks. Never reads meaning.
 */
export function matchStack(
  stack: Stack,
  job: Pick<JobSeen, "title" | "postingText" | "formQuestions">,
): { clear: StackHit[]; unclear: StackHit[] } {
  const clear: StackHit[] = [];
  const unclear: StackHit[] = [];
  const title = stackWords(job.title);
  const refusedInTitle = stack.refused.filter((entry) => phraseAt(title, entryPhrase(entry)).length);
  const covered = new Set<number>();
  for (const entry of refusedInTitle) {
    const length = entryPhrase(entry).split(" ").length;
    for (const start of phraseAt(title, entryPhrase(entry))) for (let i = 0; i < length; i++) covered.add(start + i);
  }
  const rest = title.map((word, i) => (covered.has(i) ? "" : word));
  const halfAndHalf = stack.wanted.some((entry) => phraseAt(rest, entryPhrase(entry)).length);
  for (const entry of refusedInTitle) (halfAndHalf ? unclear : clear).push({ entry, foundIn: "title" });

  const elsewhere: [StackHit["foundIn"], string[]][] = [
    ["posting", stackWords(job.postingText)],
    ["form_questions", job.formQuestions.flatMap((q) => [...stackWords(q), ""])],
  ];
  for (const entry of stack.refused) {
    if (refusedInTitle.includes(entry)) continue;
    for (const [foundIn, words] of elsewhere)
      if (phraseAt(words, entryPhrase(entry)).length) unclear.push({ entry, foundIn });
  }
  return { clear, unclear };
}
