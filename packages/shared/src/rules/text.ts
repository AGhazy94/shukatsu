import type { NormalisedText } from "../domain.js";

// Harakat, superscript alef, Quranic marks and tatweel.
const ARABIC_MARKS = /[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED\u0640]/g;

const foldLetters = (text: string) =>
  text
    .normalize("NFKC")
    .toLowerCase()
    .replace(ARABIC_MARKS, "")
    .replace(/[أإآٱ]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/ة/g, "ه")
    // A mark NFKC could not compose ("İ" lowercases to "i" plus a dot) belongs to its word, not a word break.
    .replace(/\p{M}/gu, "");

/** NFKC, case-folded, Arabic diacritics and tatweel removed, alef / ya / ta marbuta forms unified, every non-letter non-digit run turned into one space, trimmed. Idempotent. */
export function normaliseForMatch(text: string): NormalisedText {
  return foldLetters(text)
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim() as NormalisedText;
}

/** `normaliseForMatch`'s letter folding with punctuation kept and Arabic-Indic digits read as 0-9, for parsers that need "+", "-" and numbers. */
export function foldText(text: string): string {
  return foldLetters(text).replace(/[٠-٩۰-۹]/g, (d) => String((d.charCodeAt(0) - 0x0660) % 0x90));
}

/** Lines and sentences: split at line breaks, bullets, ";", "!", "?", "؟" and a full stop before a space, so "Node.js" stays whole. */
export function sentences(text: string): string[] {
  return text
    .split(/[\r\n•;!?؟]+|\.(?:\s+|$)/u)
    .map((s) => s.trim())
    .filter(Boolean);
}

const HEDGES = [
  "plus",
  "nice to have",
  "bonus",
  "advantage",
  "advantageous",
  "prefer",
  "prefers",
  "preference",
  "preferred",
  "preferable",
  "preferably",
  "ideally",
  "desirable",
  "desired",
  "asset",
  "optional",
  "beneficial",
  "not required",
  "not necessary",
  "not mandatory",
  "not a must",
  "no need",
  "not needed",
  "يفضل",
  "ميزه",
  "افضليه",
  "اختياري",
  "ليس شرطا",
  "غير مطلوب",
  "غير ضروري",
].map(normaliseForMatch);

/** True when the sentence softens what it names ("a plus", "preferred", "not required", "يفضل"): a clear rule break in it only asks. */
export function isHedged(sentence: string): boolean {
  const words = normaliseForMatch(sentence);
  return HEDGES.some((hedge) => containsWholeWords(words, hedge));
}

// The definite article and the conjunction or preposition fused to it ("القمار", "والقمار", "بالقمار").
const ARABIC_ARTICLE = /^(?:[وفبكل]?ال|لل)(?=\p{L}{2})/u;
// An entry typed with the article ("القمار") also means the bare word; only a plain "ال" is taken off it.
const ENTRY_ARTICLE = /^ال(?=\p{L}{2})/u;

function sameWord(word: string, wanted: string) {
  return word === wanted || word.replace(ARABIC_ARTICLE, "") === wanted.replace(ENTRY_ARTICLE, "");
}

/** The phrase with a plain Arabic article taken off each word: "القمار" → "قمار". For finding a phrase inside a longer word. */
export function withoutArticle(phrase: NormalisedText): NormalisedText {
  return phrase
    .split(" ")
    .map((word) => word.replace(ENTRY_ARTICLE, ""))
    .join(" ") as NormalisedText;
}

/** The word index of every place `phrase` starts in `words` as whole words, compared as `containsWholeWords` does. */
export function phraseAt(words: readonly string[], phrase: NormalisedText): number[] {
  const wanted = phrase.split(" ").filter(Boolean);
  const starts: number[] = [];
  if (!wanted.length) return starts;
  for (let start = 0; start + wanted.length <= words.length; start++) {
    if (wanted.every((word, i) => sameWord(words[start + i] ?? "", word))) starts.push(start);
  }
  return starts;
}

/** True only when every word of `phrase` appears in `haystack` in order as whole words: "bet" is not in "alphabet", "قمار" is in "ألعاب القِمار", and "القمار" matches "قمار". */
export function containsWholeWords(haystack: NormalisedText, phrase: NormalisedText): boolean {
  return phraseAt(haystack.split(" ").filter(Boolean), phrase).length > 0;
}
