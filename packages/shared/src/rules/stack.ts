import type { JobSeen, NormalisedText, Stack, StackHit } from "../domain.js";
import { isHedged, phraseAt } from "./text.js";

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

// Names that are also everyday words: read as a stack only when written with a capital, and at the start of a sentence only before what follows a language's name.
const EVERYDAY = new Set(["go", "spring", "swift", "rust", "dart", "express", "ruby", "flask", "rails"]);
const AFTER_A_NAME =
  /^\s*(?:$|[,;:/|&.?!)\]–—•\r\n]|(?:and|or|programming|language|lang|boot|framework|developers?|development|engineers?|engineering|software|senior|full|front|back|backend|frontend|experience|expertise|skills|knowledge|services?|microservices|apis?|code|codebase|projects?|apps?|applications?|is|are|for|with|on)(?![\p{L}\p{N}]))/iu;
function writtenAsName(text: string, entry: string): boolean {
  const name = entry.trim().toLowerCase();
  const written = new RegExp(
    `(?<![\\p{L}\\p{N}#+.-])(?:${name[0]?.toUpperCase()}${name.slice(1)}|${name.toUpperCase()})(?![\\p{L}\\p{N}#+-])`,
    "gu",
  );
  return [...text.matchAll(written)].some((m) => {
    const after = text.slice(m.index + m[0].length);
    // Any word is capitalised at the start of a sentence, so there what follows decides.
    const starts = /(?:^|[.!?:\r\n•])[\s\-–—*•]*$/.test(text.slice(0, m.index));
    return starts ? AFTER_A_NAME.test(after) : !/^\s+\d{4}/.test(after);
  });
}
// Bare "net" is also a salary, a score and a web address.
const DOT_NET = [
  /(?<![\p{L}\p{N}.])(?:(?:asp|vb|c#|f#)\s?)?\.\s?net(?![\p{L}\p{N}])/iu,
  /(?<![\p{L}\p{N}])dot\s?net(?![\p{L}\p{N}])/iu,
  /(?<![\p{L}\p{N}])NET (?:Core|Framework|MAUI|\d)/u,
];
const names = (text: string, entry: string): boolean =>
  /^\.?net$/i.test(entry.trim()) ? DOT_NET.some((written) => written.test(text)) : namesWords(text, entry);
const namesWords = (text: string, entry: string): boolean =>
  phraseAt(stackWords(text), entryPhrase(entry)).length > 0 &&
  (!EVERYDAY.has(entry.trim().toLowerCase()) || writtenAsName(text, entry));

/** The words of a text without those of the refused entries in it, so "React Native" leaves no "React". */
function wordsOutside(text: string, refused: readonly string[]): string[] {
  const words = stackWords(text);
  const covered = new Set<number>();
  for (const entry of refused) {
    const phrase = entryPhrase(entry);
    for (const start of phraseAt(words, phrase))
      for (let i = 0; i < phrase.split(" ").length; i++) covered.add(start + i);
  }
  return words.map((word, i) => (covered.has(i) ? "" : word));
}

const BONUS_HEADING =
  /^\W*(good to have|nice to have|bonus( points| skills)?|preferred( skills| qualifications)?|a plus|pluses|desirable|optional( skills| qualifications)?)\W*$/i;
const HEADING =
  /^\W*(requirements?|must[- ]haves?|qualifications|responsibilities|required( skills| qualifications)?|key [a-z]+|skills( and [a-z]+)?|experience|what [^.]{2,40}|who [^.]{2,40}|about [^.]{2,40}|benefits|we offer|your [a-z]+|the role)\W*$/i;

/** The lines and sentences of a posting that are not a bonus: hedged ones and those under a "Good to have" heading are left out. */
function plainLines(text: string): string[] {
  const out: string[] = [];
  let bonus = false;
  for (const line of text.split(/[\r\n•]+/)) {
    if (BONUS_HEADING.test(line)) bonus = true;
    else if (HEADING.test(line)) bonus = false;
    if (!bonus) out.push(...line.split(/\.(?:\s+|$)/).filter((s) => s.trim() && !isHedged(s)));
  }
  return out;
}

/**
 * A refused stack in the title blocks, unless a wanted stack is also in the title outside it
 * ("React" in "React Native Developer" does not count), which makes it a half-and-half role to ask
 * about. A refused stack only in the posting or the form questions asks, unless the same sentence names
 * a wanted one ("React, Angular or similar") or makes it a bonus. Never reads meaning.
 */
export function matchStack(
  stack: Stack,
  job: Pick<JobSeen, "title" | "postingText" | "formQuestions">,
): { clear: StackHit[]; unclear: StackHit[] } {
  const clear: StackHit[] = [];
  const unclear: StackHit[] = [];
  const wantedIn = (text: string) => {
    const rest = wordsOutside(text, stack.refused);
    return stack.wanted.some((entry) => phraseAt(rest, entryPhrase(entry)).length);
  };
  const refusedInTitle = stack.refused.filter((entry) => names(job.title, entry));
  const halfAndHalf = wantedIn(job.title);
  for (const entry of refusedInTitle) (halfAndHalf ? unclear : clear).push({ entry, foundIn: "title" });

  const elsewhere: [StackHit["foundIn"], string[]][] = [
    ["posting", plainLines(job.postingText)],
    ["form_questions", job.formQuestions],
  ];
  for (const [foundIn, lines] of elsewhere) {
    const alone = lines.filter((line) => !wantedIn(line));
    for (const entry of stack.refused)
      if (!refusedInTitle.includes(entry) && alone.some((line) => names(line, entry))) unclear.push({ entry, foundIn });
  }
  return { clear, unclear };
}
