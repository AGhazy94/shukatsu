import { foldText, isHedged, sentences } from "./text.js";

const UNIT = "years?|yrs?|سنوات|سنه|سنين|اعوام|عاما|عام";
const RANGE = "-|–|—|to|~|الي|حتي|و";
// A number, an optional "+" or range, then a years unit: "6+ years", "5-8 yrs", "من 3 إلى 5 سنوات".
const ASK = new RegExp(
  String.raw`(?<![\d.,])(\d{1,2})\s*(\+|plus)?\s*(?:(?:${RANGE})\s*(\d{1,2})\s*\+?\s*)?(or more\s+|or above\s+)?(?:${UNIT})(?![\p{L}])`,
  "gu",
);
const EXPERIENCE = /\bexp\b|experience|expertise|خبره|خبرات/u;
const BEFORE_ANCHOR =
  /(minimum|min|at least|over|more than|no less than|not less than|لا تقل عن|لا يقل عن|اكثر من)\W*(of\s*)?$/u;
const AFTER_ANCHOR = /^\s*(or more|or above|and above|\+|علي الاقل)/u;
const NOT_EXPERIENCE_AFTER = /^\W*(ago|old|of age|مضت)/u;
const NOT_EXPERIENCE_BEFORE = /(\baged?|\bage of|منذ|عمر|العمر|سن)\s*(between|from|من|بين)?\s*$/u;
const WINDOW = 40;

const LEVELS = [
  ["junior", /\b(junior|entry[ -]level|graduate)\b/],
  ["mid", /\b(mid|middle|intermediate)([ -]?(level|senior))?\b/],
  ["senior", /\b(senior|sr)\b/],
  ["lead", /\b(lead|staff|principal)\b/],
] as const;
export type Level = (typeof LEVELS)[number][0];
/** The level a line opens with, as in "Senior Developer: 6+ years": named before the number, with a colon or dash between. */
const levelOf = (before: string): Level | undefined =>
  /[:–—-]\s*$/.test(before) ? LEVELS.find(([, pattern]) => pattern.test(before))?.[0] : undefined;

type YearsAsk = { asked: number; hedged: boolean; level?: Level };

/**
 * Every years-of-experience ask in the text, read only when anchored: a "+", a range, "or more",
 * "minimum" / "at least" before it, or an experience word within a few words. A unit other than
 * years ("3 days ago"), "ago", "old" and age wording never count. `hedged`: the sentence softens it. `level`: set when the
 * posting hires at two or more levels and this ask belongs to one of them.
 */
export function yearsAsked(text: string): YearsAsk[] {
  const found: YearsAsk[] = [];
  for (const sentence of sentences(text)) {
    const folded = foldText(sentence);
    for (const m of folded.matchAll(ASK)) {
      const start = m.index;
      const end = start + m[0].length;
      const before = folded.slice(Math.max(0, start - WINDOW), start);
      const after = folded.slice(end, end + WINDOW);
      if (NOT_EXPERIENCE_AFTER.test(after) || NOT_EXPERIENCE_BEFORE.test(before)) continue;
      const anchored =
        Boolean(m[2] || m[3] || m[4]) ||
        BEFORE_ANCHOR.test(before) ||
        AFTER_ANCHOR.test(after) ||
        EXPERIENCE.test(before) ||
        EXPERIENCE.test(after);
      const level = levelOf(folded.slice(0, start));
      if (anchored) found.push({ asked: Number(m[1]), hedged: isHedged(sentence), ...(level && { level }) });
    }
  }
  if (new Set(found.flatMap((f) => f.level ?? [])).size > 1) return found;
  return found.map(({ asked, hedged }) => ({ asked, hedged }));
}
