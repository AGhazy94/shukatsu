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

/**
 * Every years-of-experience ask in the text, read only when anchored: a "+", a range, "or more",
 * "minimum" / "at least" before it, or an experience word within a few words. A unit other than
 * years ("3 days ago"), "ago", "old" and age wording never count. `hedged`: the sentence softens it.
 */
export function yearsAsked(text: string): { asked: number; hedged: boolean }[] {
  const found: { asked: number; hedged: boolean }[] = [];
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
      if (anchored) found.push({ asked: Number(m[1]), hedged: isHedged(sentence) });
    }
  }
  return found;
}
