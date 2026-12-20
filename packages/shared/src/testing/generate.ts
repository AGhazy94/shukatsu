// Hand-written generators for the rules' *.gen.test.ts files; no library, one seed per run.

export type Rng = {
  /** An integer in [0, n). */
  int(n: number): number;
  pick<T>(items: readonly T[]): T;
  chance(p: number): boolean;
};

/** mulberry32: small, fast, and the same sequence for the same seed on every machine. */
export function rng(seed: number): Rng {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const int = (n: number) => Math.floor(next() * n);
  return {
    int,
    pick: (items) => {
      if (!items.length) throw new Error("pick from an empty list");
      return items[int(items.length)] as (typeof items)[number];
    },
    chance: (p) => next() < p,
  };
}

// This package has no Node types; the tests run under Node.
const env = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {};

/** `GEN_SEED` reruns a failure; otherwise each run explores a new seed. */
export const SEED = Number(env.GEN_SEED ?? Math.floor(Math.random() * 2 ** 32));
export const RUNS = Number(env.GEN_RUNS ?? 1000);

/** Checks `property` on `RUNS` generated cases; a failure names the seed and the case so the run reproduces. */
export function forAll<T>(generate: (r: Rng) => T, property: (value: T) => void, runs = RUNS) {
  const r = rng(SEED);
  for (let i = 0; i < runs; i++) {
    const value = generate(r);
    try {
      property(value);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      throw new Error(`case ${i} of seed ${SEED} (rerun: GEN_SEED=${SEED}): ${JSON.stringify(value)}\n${message}`);
    }
  }
}

const LATIN = "abcdefghijklmnopqrstuvwxyz";
// No alef forms and no lam, waw, fa, ba or kaf: a random Arabic affix can never spell the article.
const ARABIC_SAFE = "تثجحخدذرزسشصضطظعغقمنهي";
const SEPARATORS = [
  " ",
  "  ",
  "\t",
  "\n",
  "\u00a0",
  "\u3000",
  "-",
  "_",
  ".",
  ",",
  "/",
  "!",
  "?",
  "'",
  '"',
  "…",
  "·",
  "–",
  "—",
  ";",
  "~",
  "*",
];

export const latinWord = (r: Rng, min = 2, max = 9) =>
  Array.from({ length: min + r.int(max - min + 1) }, () => r.pick([...LATIN])).join("");

export const arabicAffix = (r: Rng, min = 1, max = 4) =>
  Array.from({ length: min + r.int(max - min + 1) }, () => r.pick([...ARABIC_SAFE])).join("");

/** One to three separator characters, none a letter or digit. */
export const separator = (r: Rng) => Array.from({ length: 1 + r.int(3) }, () => r.pick(SEPARATORS)).join("") || " ";

export const randomCase = (r: Rng, text: string) =>
  [...text].map((c) => (r.chance(0.5) ? c.toUpperCase() : c.toLowerCase())).join("");

/** Swaps some ASCII letters and digits for their full-width forms, which NFKC folds back. */
export const widthForms = (r: Rng, text: string) =>
  [...text]
    .map((c) => (/[A-Za-z0-9]/.test(c) && r.chance(0.4) ? String.fromCharCode(c.charCodeAt(0) + 0xfee0) : c))
    .join("");

const HARAKAT = ["\u064B", "\u064C", "\u064D", "\u064E", "\u064F", "\u0650", "\u0651", "\u0652", "\u0670"];
const ALEF = ["ا", "أ", "إ", "آ", "ٱ"];
// Arabic presentation forms that NFKC folds to the base letter.
const PRESENTATION: Record<string, string[]> = {
  ق: ["\uFED5", "\uFED6", "\uFED7", "\uFED8"],
  م: ["\uFEE1", "\uFEE2", "\uFEE3", "\uFEE4"],
  ر: ["\uFEAD", "\uFEAE"],
  ه: ["\uFEE9", "\uFEEA", "\uFEEB", "\uFEEC"],
  ن: ["\uFEE5", "\uFEE6", "\uFEE7", "\uFEE8"],
};

/** The same Arabic word spelled another way: harakat, tatweel, any alef form, ى for final ي, ة for final ه and back, presentation forms. */
export function arabicVariant(r: Rng, word: string): string {
  const letters = [...word];
  return letters
    .map((c, i) => {
      const last = i === letters.length - 1;
      let out = c;
      if (ALEF.includes(c)) out = r.pick(ALEF);
      else if (last && (c === "ي" || c === "ى")) out = r.pick(["ي", "ى"]);
      else if (last && (c === "ه" || c === "ة")) out = r.pick(["ه", "ة"]);
      else if (PRESENTATION[c] && r.chance(0.3)) out = r.pick(PRESENTATION[c] as string[]);
      if (r.chance(0.3)) out += r.pick(HARAKAT);
      if (!last && r.chance(0.2)) out += "ـ".repeat(1 + r.int(3));
      return out;
    })
    .join("");
}

const RANGES: [number, number][] = [
  [0x20, 0x7e],
  [0xa0, 0xff],
  [0x300, 0x36f],
  [0x600, 0x6ff],
  [0xfb50, 0xfdff],
  [0xfe70, 0xfefc],
  [0xff01, 0xff5e],
  [0x2000, 0x206f],
  [0x1f600, 0x1f64f],
];

/** Any text: random code points from Latin, Arabic, presentation forms, full-width, combining marks, punctuation and emoji. */
export function anyText(r: Rng, max = 40) {
  return Array.from({ length: r.int(max + 1) }, () => {
    const [from, to] = r.pick(RANGES);
    return String.fromCodePoint(from + r.int(to - from + 1));
  }).join("");
}

export const ARABIC_WORDS = [
  "قمار",
  "مقامرة",
  "كازينو",
  "مراهنات",
  "خمور",
  "ملهى",
  "شركة",
  "مطور",
  "إدارة",
  "مستشفى",
  "برمجيات",
  "سرية",
  "أسلحة",
];

/** One to four words, Latin or Arabic, as plain text and as a random rendering of the same words. */
export function wordsAndRendering(r: Rng, sep: (r: Rng) => string = separator) {
  const words = Array.from({ length: 1 + r.int(4) }, () => (r.chance(0.6) ? latinWord(r) : r.pick(ARABIC_WORDS)));
  const shown = words.map((w) => (/[a-z]/.test(w) ? widthForms(r, randomCase(r, w)) : arabicVariant(r, w)));
  const rendered = shown.map((w, i) => (i ? sep(r) : "") + w).join("");
  const edge = () => (r.chance(0.5) ? sep(r) : "");
  return { plain: words.join(" "), rendered: edge() + rendered + edge() };
}

/** A wanted word inside a longer word: a non-empty affix of either script on at least one side, never the article. */
export function embedded(r: Rng) {
  const wanted = r.chance(0.5) ? latinWord(r, 2, 7) : r.pick(ARABIC_WORDS);
  const affix = () => (r.chance(0.5) ? latinWord(r, 1, 4) : arabicAffix(r));
  const side = r.int(3);
  const word = `${side !== 1 ? affix() : ""}${wanted}${side !== 0 ? affix() : ""}`;
  const filler = Array.from({ length: r.int(5) }, () => latinWord(r)).filter((w) => w !== wanted);
  filler.splice(r.int(filler.length + 1), 0, word);
  return { wanted, text: filler.join(" ") };
}

type Block = { p?: string; h?: string; ul?: string[] };
export type BoardJob = {
  key: string;
  site: "linkedin" | "wuzzuf" | "bayt" | "naukrigulf" | "greenhouse";
  siteId: string;
  title: string;
  company: string;
  urls: string[];
  blocks: Block[];
  traps: string[];
  expect: "apply" | "skip" | "user";
};
export type Board = { buildJobs(start: number): BoardJob[]; RULES: { avoidIndustries: string[] } };

/** The fake job board's synthetic jobs, test/fake-board/data.mjs, loaded untyped from plain JS. */
export async function loadBoard(): Promise<Board> {
  const href = new URL("../../../../test/fake-board/data.mjs", import.meta.url).href;
  return (await import(/* @vite-ignore */ href)) as Board;
}

/** A board job's posting as the AI would send it: every block's text in order. */
export const boardPostingText = (job: BoardJob) =>
  job.blocks.flatMap((b) => [b.p, b.h, ...(b.ul ?? [])].filter((t): t is string => Boolean(t))).join("\n");
