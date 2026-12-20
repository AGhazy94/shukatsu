import type { ToolOk } from "@shukatsu/shared/tools";
import { extractTextItems, getDocumentProxy } from "unpdf";

type Read = ToolOk<"read_cv">;
export type CvSection = Read["sections"][number];
export type CvWarning = Read["warnings"][number];
type Heading = CvSection["heading"];

export type PdfText =
  | { kind: "read"; pages: number; sections: CvSection[]; warnings: CvWarning[] }
  | { kind: "no_text"; pages: number }
  | { kind: "not_a_pdf" }
  | { kind: "locked" };

/** A run of text as PDF.js placed it: x and y in points from the bottom left. */
type Item = { str: string; x: number; y: number; width: number; fontSize: number };

/** A piece of a line, classed for putting right-to-left runs back in reading order. */
type Token = { str: string; kind: "rtl" | "ltr" | "number" | "neutral" };

const RTL_LETTER = /[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFF]/;
const LETTER = /\p{L}/u;
const NUMBER = /^[\d\s.,:/\-–—%+]*\d[\d\s.,:/\-–—%+]*$/;
// Arabic presentation forms and Latin ligatures, which PDFs carry and nobody types.
const COMPAT_FORMS = /[\uFB00-\uFB06\uFB50-\uFDFF\uFE70-\uFEFF]+/g;
// Fonts map Arabic yeh, kaf and heh to Persian or Urdu forms drawn identically, which NFKC would turn into ی, ک and ھ.
const PERSIAN_TWINS: Record<string, string> = {
  "\uFBFC": "\uFEEF",
  "\uFBFD": "\uFEF0",
  "\uFBFE": "\uFEF3",
  "\uFBFF": "\uFEF4",
  "\uFB90": "\uFEDB",
  "\uFB91": "\uFEDC",
  "\uFBAA": "\uFEE9",
  "\uFBAB": "\uFEEA",
  "\uFBAC": "\uFEEB",
  "\uFBAD": "\uFEEC",
};
const MIRROR: Record<string, string> = {
  "(": ")",
  ")": "(",
  "[": "]",
  "]": "[",
  "{": "}",
  "}": "{",
  "<": ">",
  ">": "<",
};

export async function readPdf(bytes: Uint8Array): Promise<PdfText> {
  // A PDF may carry up to 1 KB of junk before its header; anything else is another kind of file.
  if (!new TextDecoder("latin1").decode(bytes.subarray(0, 1024)).includes("%PDF-")) return { kind: "not_a_pdf" };
  let pdf: Awaited<ReturnType<typeof getDocumentProxy>>;
  try {
    // PDF.js takes ownership of the buffer it is given.
    pdf = await getDocumentProxy(bytes.slice(), { verbosity: 0 });
  } catch (error) {
    return (error as { name?: string }).name === "PasswordException" ? { kind: "locked" } : { kind: "not_a_pdf" };
  }
  try {
    const { totalPages, items } = await extractTextItems(pdf);
    const warnings = new Set<CvWarning>();
    const lines: string[] = [];
    let pagesWithText = 0;
    for (const page of items) {
      const ink = page.filter((i) => i.str.trim() !== "");
      if (ink.length === 0) continue;
      pagesWithText++;
      const blocks = columns(page.filter((i) => i.str !== ""));
      if (blocks.length > 1) warnings.add("two_columns_split");
      for (const block of blocks)
        for (const line of rows(block)) {
          const tokens = spaced(line);
          if (tokens.some((t) => t.kind === "rtl")) warnings.add("arabic_reordered");
          const text = plain(readingOrder(tokens));
          if (text) lines.push(text);
        }
    }
    if (pagesWithText === 0) return { kind: "no_text", pages: totalPages };
    if (pagesWithText < totalPages) warnings.add("some_pages_have_no_text");
    const order: CvWarning[] = ["two_columns_split", "arabic_reordered", "some_pages_have_no_text"];
    return {
      kind: "read",
      pages: totalPages,
      sections: sectionsOf(lines),
      warnings: order.filter((w) => warnings.has(w)),
    };
  } finally {
    await pdf.loadingTask.destroy();
  }
}

const median = (values: number[]) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)] ?? 0;

/** Items that share a baseline, top to bottom, each left to right. */
function rows(items: Item[]): Item[][] {
  const out: Item[][] = [];
  for (const item of [...items].sort((a, b) => b.y - a.y || a.x - b.x)) {
    const row = out.at(-1);
    const first = row?.[0];
    if (row && first && Math.abs(first.y - item.y) <= Math.max(first.fontSize, item.fontSize) * 0.4) row.push(item);
    else out.push([item]);
  }
  return out.map((row) => row.sort((a, b) => a.x - b.x));
}

/**
 * A page's blocks in reading order: one block, or a header band, the left column and the right one.
 * A gutter is an empty vertical band that no line below the header crosses, with at least three
 * lines on each side, most of the page below the header, and lines on the two sides at their own
 * heights; a role with its dates set to the right shares its line's height and is not a column.
 */
function columns(items: Item[]): Item[][] {
  const ink = items.filter((i) => i.str.trim() !== "");
  const left = Math.min(...ink.map((i) => i.x));
  const right = Math.max(...ink.map((i) => i.x + i.width));
  const minGap = median(ink.map((i) => i.fontSize)) * 1.5;
  let best: { header: Item[]; left: Item[]; right: Item[] } | null = null;
  for (const edge of new Set(ink.map((i) => i.x + i.width))) {
    if (edge < left + (right - left) * 0.15 || edge > left + (right - left) * 0.85) continue;
    const next = Math.min(...ink.filter((i) => i.x >= edge).map((i) => i.x));
    if (!(next - edge >= minGap)) continue;
    const crossing = ink.filter((i) => i.x < edge - 0.5 && i.x + i.width > edge + 0.5);
    const cut = crossing.length ? Math.min(...crossing.map((i) => i.y)) - 1 : Number.POSITIVE_INFINITY;
    const header = items.filter((i) => i.y >= cut);
    const body = items.filter((i) => i.y < cut);
    const middle = (edge + next) / 2;
    const sides = {
      left: body.filter((i) => i.x + i.width / 2 < middle),
      right: body.filter((i) => i.x + i.width / 2 >= middle),
    };
    const leftRows = rows(sides.left.filter((i) => i.str.trim() !== ""));
    const rightRows = rows(sides.right.filter((i) => i.str.trim() !== ""));
    if (leftRows.length < 3 || rightRows.length < 3) continue;
    if (body.filter((i) => i.str.trim() !== "").length < ink.length / 2) continue;
    const shared = rightRows.filter((r) => leftRows.some((l) => Math.abs((l[0]?.y ?? 0) - (r[0]?.y ?? 0)) < 1)).length;
    if (shared >= rightRows.length / 2) continue;
    if (!best || header.length < best.header.length) best = { header, ...sides };
  }
  return best ? [best.header, best.left, best.right].filter((b) => b.length) : [items];
}

/** A line's pieces left to right, with a space wherever the gap between two pieces is wider than a letter's edge. */
function spaced(row: Item[]): Token[] {
  const out: Token[] = [];
  let end: number | null = null;
  for (const item of row) {
    if (end !== null && item.x - end > item.fontSize * 0.15) out.push({ str: " ", kind: "neutral" });
    out.push({ str: item.str, kind: kindOf(item.str) });
    end = item.x + item.width;
  }
  return out;
}

function kindOf(str: string): Token["kind"] {
  if (RTL_LETTER.test(str)) return "rtl";
  if (LETTER.test(str)) return "ltr";
  return NUMBER.test(str) ? "number" : "neutral";
}

/**
 * PDF.js gives each piece in reading order but the pieces in visual order, left to right. A line
 * with any Latin letter is read as a left-to-right line, whose right-to-left runs are reversed piece
 * by piece; a line with none is reversed whole, keeping its numbers as they are. Visual order alone
 * cannot tell a mixed line's direction; Shukatsu's CVs and app are left to right.
 */
function readingOrder(tokens: Token[]): Token[] {
  if (!tokens.some((t) => t.kind === "rtl")) return tokens;
  if (!tokens.some((t) => t.kind === "ltr")) return reverseRun(tokens, (t) => t.kind === "number");
  const balance = (run: Token[]) => {
    const text = run.map((t) => t.str).join("");
    return (text.match(/[([{]/g)?.length ?? 0) - (text.match(/[)\]}]/g)?.length ?? 0);
  };
  const isBracket = (t: Token | undefined) => t?.kind === "neutral" && /^\s*[()[\]{}]\s*$/.test(t.str);
  const out: Token[] = [];
  let plain = 0;
  for (let i = 0; i < tokens.length; ) {
    const token = tokens[i] as Token;
    if (token.kind !== "rtl") {
      out.push(token);
      plain++;
      i++;
      continue;
    }
    let end = i;
    for (let j = i + 1; j < tokens.length && tokens[j]?.kind !== "ltr"; j++) if (tokens[j]?.kind === "rtl") end = j;
    const run = tokens.slice(i, end + 1);
    // A bracket pair around an Arabic phrase belongs to it, though one bracket sits outside its letters.
    if (balance(run) < 0 && plain > 0 && isBracket(out.at(-1))) run.unshift(out.pop() as Token);
    if (balance(run) > 0 && isBracket(tokens[end + 1])) run.push(tokens[++end] as Token);
    out.push(...reverseRun(run, (t) => t.kind === "number"));
    plain = 0;
    i = end + 1;
  }
  return out;
}

/** Reverses a run's pieces, keeping each stretch of `keep` pieces in its own order and mirroring brackets. */
function reverseRun(run: Token[], keep: (t: Token) => boolean): Token[] {
  const segments: Token[][] = [];
  for (let i = 0; i < run.length; ) {
    const token = run[i] as Token;
    if (keep(token)) {
      let end = i;
      for (let j = i + 1; j < run.length && run[j]?.kind !== "rtl"; j++) if (keep(run[j] as Token)) end = j;
      segments.push(run.slice(i, end + 1));
      i = end + 1;
    } else {
      segments.push([
        { ...token, str: token.kind === "neutral" ? [...token.str].map((c) => MIRROR[c] ?? c).join("") : token.str },
      ]);
      i++;
    }
  }
  return segments.reverse().flat();
}

function plain(tokens: Token[]): string {
  return tokens
    .map((t) => t.str)
    .join("")
    .replace(COMPAT_FORMS, (s) =>
      [...s]
        .map((c) => PERSIAN_TWINS[c] ?? c)
        .join("")
        .normalize("NFKC"),
    )
    .replace(/\s+/g, " ")
    .trim();
}

const HEADINGS: Record<Exclude<Heading, "other">, string[]> = {
  contact: [
    "contact",
    "contacts",
    "contact information",
    "contact info",
    "contact details",
    "personal information",
    "personal details",
  ],
  summary: [
    "summary",
    "professional summary",
    "career summary",
    "profile",
    "professional profile",
    "about",
    "about me",
    "objective",
    "career objective",
  ],
  experience: [
    "experience",
    "work experience",
    "professional experience",
    "relevant experience",
    "employment",
    "employment history",
    "work history",
    "career history",
  ],
  projects: ["projects", "personal projects", "selected projects", "side projects", "key projects"],
  education: ["education", "academic background", "education and training", "qualifications"],
  skills: [
    "skills",
    "technical skills",
    "core skills",
    "key skills",
    "competencies",
    "core competencies",
    "technologies",
    "tech stack",
    "tools",
  ],
  achievements: [
    "achievements",
    "key achievements",
    "accomplishments",
    "awards",
    "honors",
    "honours",
    "awards and achievements",
    "certifications",
    "certificates",
    "licenses and certifications",
  ],
  languages: ["languages", "language", "language skills"],
};
const OTHER = [
  "interests",
  "hobbies",
  "volunteering",
  "volunteer experience",
  "publications",
  "references",
  "courses",
  "training",
  "activities",
];

const LOOKUP = new Map<string, Heading>([
  ...Object.entries(HEADINGS).flatMap(([heading, names]) => names.map((n) => [n, heading as Heading] as const)),
  ...OTHER.map((n) => [n, "other"] as const),
]);

function headingOf(line: string): Heading | null {
  const key = line
    .toLowerCase()
    .replace(/&/g, "and")
    .replace(/[:：]\s*$/, "")
    .replace(/\s+/g, " ")
    .trim();
  return LOOKUP.get(key) ?? null;
}

/** Lines before the first heading are the contact block: the name and contact line sit at the top of a CV. */
function sectionsOf(lines: string[]): CvSection[] {
  const sections: { heading: Heading; title: string; lines: string[] }[] = [];
  let current = { heading: "contact" as Heading, title: "", lines: [] as string[] };
  for (const line of lines) {
    const heading = headingOf(line);
    if (!heading) {
      current.lines.push(line);
      continue;
    }
    const preamble = sections.length === 0 && current.title === "";
    if (preamble && heading === "contact") {
      current.title = line;
      continue;
    }
    if (!preamble || current.lines.length) sections.push(current);
    current = { heading, title: line, lines: [] };
  }
  sections.push(current);
  return sections.map((s) => ({ heading: s.heading, title: s.title, text: s.lines.join("\n") }));
}
