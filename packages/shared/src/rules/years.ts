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
  ["junior", "junior|entry[ -]level|graduate"],
  ["mid", "(?:mid|middle|intermediate)(?:[ -]?(?:level|senior))?"],
  ["senior", "senior|sr"],
  ["lead", "lead|staff|principal"],
] as const;
export type Level = (typeof LEVELS)[number][0];
// A level and the role it belongs to: "mid-level", "senior full-stack developer". "Senior frontend experience" is not one.
const LEVEL_NAME = `(${LEVELS.map(([, words]) => words).join("|")})(?:[ -]+(?:level|software|web|mobile|front[ -]?end|back[ -]?end|full[ -]?stack|product|ai|react|node|engineer|developer|role|position|opening|candidate)s?){0,5}`;
const LEVEL_BEFORE = new RegExp(
  String.raw`(?:^|[,:(.)/]|\b(?:and|or)\b)\W*${LEVEL_NAME}\s*\)?\s*[:–—(-]\s*(?:minimum|min|at least|over|more than|no less than|not less than)?\s*(?:of\s*)?$`,
);
const LEVEL_AFTER = new RegExp(
  String.raw`^\s*(?:[a-z]+\s+){0,3}?(?:for\s+|\()(?:an?\s+|the\s+|our\s+)?${LEVEL_NAME}\s*(?:$|[,.);:]|and\b)`,
);
const LEVEL_HEADING = new RegExp(String.raw`^\W*${LEVEL_NAME}\W*$`);
const levelIn = (pattern: RegExp, text: string): Level | undefined => {
  const word = pattern.exec(text)?.[1];
  return word === undefined ? undefined : LEVELS.find(([, words]) => new RegExp(`^(?:${words})$`).test(word))?.[0];
};
/** Two or more levels whose years rise with the level; "Senior: 8+" beside "Lead: 2+" is one job's list. */
function hiresAtLevels(found: readonly YearsAsk[]): boolean {
  const lowest = LEVELS.flatMap(([name]) => {
    const asks = found.filter((f) => f.level === name).map((f) => f.asked);
    return asks.length ? [Math.min(...asks)] : [];
  });
  return lowest.length > 1 && lowest.every((n, i) => i === 0 || n >= (lowest[i - 1] ?? 0));
}

type YearsAsk = { asked: number; hedged: boolean; level?: Level };

/**
 * Every years-of-experience ask in the text, read only when anchored: a "+", a range, "or more",
 * "minimum" / "at least" before it, or an experience word within a few words. A unit other than
 * years ("3 days ago"), "ago", "old" and age wording never count. `hedged`: the sentence softens it. `level`: set when the
 * posting hires at two or more levels and this ask belongs to one of them.
 */
export function yearsAsked(text: string): YearsAsk[] {
  const found: YearsAsk[] = [];
  let heading: Level | undefined;
  for (const sentence of sentences(text)) {
    const folded = foldText(sentence);
    let read = 0;
    heading = levelIn(LEVEL_HEADING, folded) ?? heading;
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
      const own = levelIn(LEVEL_BEFORE, folded.slice(read, start)) ?? levelIn(LEVEL_AFTER, folded.slice(end));
      if (own) heading = undefined;
      read = end;
      const level = own ?? heading;
      if (anchored) found.push({ asked: Number(m[1]), hedged: isHedged(sentence), ...(level && { level }) });
    }
  }
  if (hiresAtLevels(found)) return found;
  return found.map(({ asked, hedged }) => ({ asked, hedged }));
}
