import type { CountryCode } from "../domain.js";
import { isNegated } from "./answers.js";
import { countriesNamed } from "./places.js";
import { foldText, normaliseForMatch } from "./text.js";

/** The option a typed fact goes in: one, several that each hold it (the user picks), or none (a gap, never a guess). */
export type OptionPick =
  | { kind: "one"; option: string }
  | { kind: "several"; options: [string, string, ...string[]] }
  | { kind: "none" };

const pickOf = (options: readonly string[]): OptionPick => {
  const [first, second, ...rest] = options;
  if (first === undefined) return { kind: "none" };
  return second === undefined ? { kind: "one", option: first } : { kind: "several", options: [first, second, ...rest] };
};

type Unit = "year" | "month" | "week" | "day";
type Token =
  | { t: "n"; value: number }
  | { t: "unit"; unit: Unit; count: number }
  | { t: "lt" | "gt" | "ge" | "le" | "to" | "now" | "zero" | "more" | "less" };

// Folded forms, so Arabic alef, ya and ta marbuta variants are already one spelling.
const UNITS: [Unit, number, string[]][] = [
  ["year", 1, ["year", "years", "yr", "yrs", "سنه", "سنوات", "سنين", "عام", "اعوام", "عاما"]],
  ["year", 2, ["سنتين", "سنتان", "عامين", "عامان"]],
  ["month", 1, ["month", "months", "mo", "mos", "شهر", "اشهر", "شهور"]],
  ["month", 2, ["شهرين", "شهران"]],
  ["week", 1, ["week", "weeks", "wk", "wks", "اسبوع", "اسابيع"]],
  ["week", 2, ["اسبوعين", "اسبوعان"]],
  ["day", 1, ["day", "days", "يوم", "ايام"]],
  ["day", 2, ["يومين", "يومان"]],
];
const NUMBER_WORDS =
  "zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen twenty".split(
    " ",
  );
// Two-word phrases first; "more" and "less" read by their side of the number.
const PHRASES: [string, Token["t"]][] = [
  ["less than", "lt"],
  ["fewer than", "lt"],
  ["more than", "gt"],
  ["greater than", "gt"],
  ["اقل من", "lt"],
  ["اكثر من", "gt"],
  ["at least", "ge"],
  ["علي الاقل", "ge"],
  ["up to", "le"],
  ["at most", "le"],
  ["or more", "ge"],
  ["and more", "ge"],
  ["or above", "ge"],
  ["and above", "ge"],
  ["or over", "ge"],
  ["and over", "ge"],
  ["or higher", "ge"],
  ["او اكثر", "ge"],
  ["فما فوق", "ge"],
  ["or less", "le"],
  ["or fewer", "le"],
  ["and below", "le"],
  ["and under", "le"],
  ["no experience", "zero"],
  ["fresh graduate", "zero"],
  ["بدون خبره", "zero"],
  ["right away", "now"],
];
const WORDS: Record<string, Token["t"]> = {
  under: "lt",
  below: "lt",
  over: "gt",
  above: "gt",
  exceeding: "gt",
  more: "more",
  less: "less",
  اقل: "lt",
  اكثر: "more",
  plus: "ge",
  minimum: "ge",
  min: "ge",
  فاكثر: "ge",
  upto: "le",
  maximum: "le",
  max: "le",
  within: "le",
  حتي: "le",
  to: "to",
  and: "to",
  الي: "to",
  و: "to",
  immediate: "now",
  immediately: "now",
  now: "now",
  asap: "now",
  فوري: "now",
  فورا: "now",
  none: "zero",
  fresher: "zero",
  fresh: "zero",
};
const SYMBOLS: Record<string, Token["t"]> = {
  "+": "ge",
  "<": "lt",
  ">": "gt",
  "-": "to",
  "–": "to",
  "—": "to",
  "~": "to",
};

/** The option as tokens: numbers, units, and the words that bound them. Words that say none of these are dropped. */
function tokens(option: string): Token[] {
  const raw = foldText(option)
    .match(/\d+(?:\.\d+)?|[\p{L}]+|[+<>~\-–—]/gu)
    ?.map((w) => {
      const n = NUMBER_WORDS.indexOf(w);
      return n >= 0 ? String(n) : w;
    });
  const out: Token[] = [];
  for (let i = 0; raw && i < raw.length; i++) {
    const w = raw[i] as string;
    const pair = `${w} ${raw[i + 1] ?? ""}`;
    const phrase = PHRASES.find(([p]) => p === pair);
    if (phrase) {
      out.push({ t: phrase[1] } as Token);
      i++;
    } else if (/^\d/.test(w)) out.push({ t: "n", value: Number(w) });
    else if (SYMBOLS[w]) out.push({ t: SYMBOLS[w] } as Token);
    else if (WORDS[w]) out.push({ t: WORDS[w] } as Token);
    else {
      const unit = UNITS.find(([, , words]) => words.includes(w));
      if (unit) out.push({ t: "unit", unit: unit[0], count: unit[1] });
    }
  }
  return out;
}

type Range = { lo: number; loIn: boolean; hi: number; hiIn: boolean };
const INF = Number.POSITIVE_INFINITY;

/** The option as a range in `per` units, or null when it is not a bound on time ("Select", "Prefer not to say"). */
function rangeOf(option: string, per: Record<Unit, number>, bare: Unit, point: (v: number) => Range): Range | null {
  const ts = tokens(option);
  // A unit with no number before it is one of it ("less than a year", "شهر"); "سنتين" is two.
  const numbers: { value: number; unit: Unit | null }[] = [];
  const shape: string[] = [];
  ts.forEach((tok, i) => {
    if (tok.t === "n") {
      numbers.push({ value: tok.value, unit: null });
      shape.push("n");
    } else if (tok.t === "unit") {
      const last = numbers.at(-1);
      if (ts[i - 1]?.t === "n" && last && last.unit === null) last.unit = tok.unit;
      else if (ts[i - 1]?.t === "ge" && ts[i - 2]?.t === "n" && last && last.unit === null) last.unit = tok.unit;
      else {
        numbers.push({ value: tok.count, unit: tok.unit });
        shape.push("n");
      }
    } else shape.push(tok.t);
  });
  const unitAfter = (i: number) => numbers.slice(i).find((n) => n.unit)?.unit ?? bare;
  const v = numbers.map((n, i) => n.value * per[n.unit ?? unitAfter(i)]);
  const [a = 0, b = 0] = v;
  switch (shape.join(" ")) {
    case "now":
    case "zero":
      return { lo: 0, loIn: true, hi: 0, hiIn: true };
    case "n":
      return point(a);
    case "lt n":
    case "less n":
      return { lo: 0, loIn: true, hi: a, hiIn: false };
    case "le n":
    case "n le":
    case "n less":
      return { lo: 0, loIn: true, hi: a, hiIn: true };
    case "gt n":
    case "more n":
      return { lo: a, loIn: false, hi: INF, hiIn: false };
    case "ge n":
    case "n ge":
    case "n more":
    case "n ge ge":
      return { lo: a, loIn: true, hi: INF, hiIn: false };
    case "n to n":
      return a <= b ? { lo: a, loIn: true, hi: b, hiIn: true } : null;
    default:
      return null;
  }
}

const holds = (r: Range, x: number) => (r.loIn ? x >= r.lo : x > r.lo) && (r.hiIn ? x <= r.hi : x < r.hi);
const IN_YEARS: Record<Unit, number> = { year: 1, month: 1 / 12, week: 1 / 52, day: 1 / 365 };
const IN_DAYS: Record<Unit, number> = { year: 365, month: 30, week: 7, day: 1 };

/** Every option whose range holds the years: "3 to 5 years", "3-5", "5+", "Less than 1 year", "١٠ سنوات فأكثر". A bare number is exactly that many years. */
export function yearsOption(years: number, options: readonly string[]): OptionPick {
  const exactly = (v: number) => ({ lo: v, loIn: true, hi: v, hiIn: true });
  return pickOf(
    options.filter((o) => {
      const range = rangeOf(o, IN_YEARS, "year", exactly);
      return range !== null && holds(range, years);
    }),
  );
}

// "at least 3 years or more": the amount with the few words around it that bound it.
const AMOUNT = new RegExp(
  String.raw`(?:\S+ ){0,3}(?:\d[\d.]*|(?:${NUMBER_WORDS.join("|")})(?!\S))\S*(?: \S+){0,3}`,
  "g",
);

/** Whether the years meet the amount a yes/no question asks for: "at least 3 years", "3+ years", "3 years" as a minimum, "more than 3 years". Null when it names no one amount of time, a range, or asks in the negative. */
export function meetsYearsAsked(years: number, question: string): boolean | null {
  const amounts = foldText(question).replace(/\s+/g, " ").match(AMOUNT) ?? [];
  const [amount] = amounts;
  if (!amount || isNegated(question) || tokens(question).filter((tok) => tok.t === "n").length !== 1) return null;
  if (!tokens(amount).some((tok) => tok.t === "unit")) return null;
  // "and", "to" and "now" are bounds in an option and only words in a sentence.
  const bound = amount.replace(/(?<!\S)(?:and(?! (?:more|above|over|below|under)(?!\S))|to|و|now)(?!\S)/g, " ");
  const atLeast = (v: number) => ({ lo: v, loIn: true, hi: INF, hiIn: false });
  const range = rangeOf(bound, IN_YEARS, "year", atLeast);
  return range && holds(range, years);
}

/** The soonest option that promises no start before the notice ends: "15 Days" is "within 15 days", never a 30-day notice. */
export function noticeOption(days: number, options: readonly string[]): OptionPick {
  const within = (v: number) => ({ lo: 0, loIn: true, hi: v, hiIn: true });
  const fitting = options.flatMap((option) => {
    const range = rangeOf(option, IN_DAYS, "day", within);
    return range && holds(range, days) ? [{ option, hi: range.hi }] : [];
  });
  const soonest = Math.min(...fitting.map((f) => f.hi));
  return pickOf(fitting.filter((f) => f.hi === soonest).map((f) => f.option));
}

// Each group is one city's spellings, folded; the profile's city may be written in either.
const CITY_NAMES = [
  ["cairo", "القاهره"],
  ["giza", "الجيزه"],
  ["alexandria", "الاسكندريه"],
  ["mansoura", "المنصوره"],
  ["tanta", "طنطا"],
  ["dubai", "دبي"],
  ["abu dhabi", "ابوظبي", "ابو ظبي"],
  ["sharjah", "الشارقه"],
  ["riyadh", "الرياض"],
  ["jeddah", "جده"],
  ["dammam", "الدمام"],
  ["khobar", "al khobar", "الخبر"],
  ["doha", "الدوحه"],
  ["kuwait city", "مدينه الكويت"],
  ["manama", "المنامه"],
  ["muscat", "مسقط"],
].map((group) => group.map(normaliseForMatch));

const cityForms = (city: string) => {
  const own = normaliseForMatch(city);
  return CITY_NAMES.find((group) => group.includes(own)) ?? [own];
};

// The parts of "Cairo, Egypt", "Egypt - Cairo", "القاهرة، مصر" or "Cairo (Egypt)".
const parts = (option: string) => option.split(/\s*[,،;/|()·\-–—]\s*/).map(normaliseForMatch);

/** The option that names the profile's city as one of its parts and no other country than the profile's. */
export function placeOption(
  place: { city: string; country: CountryCode | null },
  options: readonly string[],
): OptionPick {
  const forms = cityForms(place.city);
  return pickOf(
    options.filter(
      (o) =>
        parts(o).some((p) => forms.includes(p)) &&
        (!place.country || countriesNamed(o).every((c) => c === place.country)),
    ),
  );
}

/** The options that name the country and no other one. */
export function countryOption(country: CountryCode, options: readonly string[]): OptionPick {
  return pickOf(
    options.filter((o) => {
      const named = countriesNamed(o);
      return named.length === 1 && named[0] === country;
    }),
  );
}

/** The options whose "+code" begins the phone, the longest code only (codes are prefix-free, "+1" and "+1684" are not). */
export function phoneCodeOption(phone: string, options: readonly string[]): OptionPick {
  const number = phone.replace(/\D/g, "");
  const coded = options.flatMap((option) => {
    const code = foldText(option).match(/\+\s*(\d{1,4})(?!\d)/)?.[1];
    return code && number.startsWith(code) ? [{ option, code }] : [];
  });
  const longest = Math.max(...coded.map((c) => c.code.length));
  return pickOf(coded.filter((c) => c.code.length === longest).map((c) => c.option));
}
