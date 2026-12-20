// ATS checks for a CV PDF with two independent extractors: unpdf, read the way read_cv reads it, and poppler.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { readPdf } from "@/modules/cv/read-pdf";

export type AtsCheck = { name: string; pass: boolean; detail: string };

/** What the CV should say, when the profile it came from is known. */
export type AtsExpected = {
  name: string;
  title: string;
  headings: string[];
  jobs: { title: string; where: string; dates: string }[];
  contact: string[];
};

export const STANDARD_HEADINGS = [
  "Summary",
  "Experience",
  "Education",
  "Skills",
  "Projects",
  "Certifications",
  "Languages",
] as const;

const BIDI = /[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g;
// Poppler gives a lam-alef ligature's two letters in reverse ("اآلن" for "الآن"), so a run of lam and alef forms compares as a set.
const LAM_ALEF_RUN = /[لاأإآ]{2,}/g;
// Fonts map an initial Arabic heh to the Urdu form drawn the same, which unpdf reports as ھ.
export const clean = (text: string) =>
  text
    .normalize("NFKC")
    .replace(BIDI, "")
    .replace(/\u00a0/g, " ")
    .replace(/ھ/g, "ه")
    .replace(LAM_ALEF_RUN, (run) => [...run].sort().join(""))
    // Poppler moves the space around an Arabic comma to its other side.
    .replace(/\s*([،,])\s*/g, "$1 ");

const ARABIC = /[\u0600-\u06ff]/;
const glyphs = (text: string) => [...text.replace(/[\s\p{P}\p{S}]/gu, "")];

/** A Latin line holds the wanted text as written; an Arabic one holds every letter of it, since poppler may reorder numbers and words inside a right-to-left line. */
function has(line: string, wanted: string): boolean {
  const w = clean(wanted);
  if (!ARABIC.test(w)) return line.includes(w);
  const bag = new Map<string, number>();
  for (const c of glyphs(line)) bag.set(c, (bag.get(c) ?? 0) + 1);
  return glyphs(w).every((c) => {
    const n = bag.get(c) ?? 0;
    bag.set(c, n - 1);
    return n > 0;
  });
}

export const lines = (text: string) =>
  clean(text)
    .split("\n")
    .map((l) => l.replace(/\s+/g, " ").trim())
    .filter(Boolean);

export const hasPoppler = () => {
  try {
    execFileSync("pdftotext", ["-v"], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
};

const poppler = (tool: string, args: string[]) => execFileSync(tool, args, { encoding: "utf8", maxBuffer: 1 << 26 });

/** unpdf's text in reading order, right-to-left runs put back as read_cv does; the first page apart for the contact check. */
export async function unpdfText(path: string) {
  const read = await readPdf(new Uint8Array(readFileSync(path)));
  if (read.kind !== "read") return { all: "", first: "" };
  const all = read.sections.flatMap((s) => [s.title, s.text]).join("\n");
  return { all: clean(all), first: clean(all.split("\n").slice(0, 12).join("\n")) };
}

/** Index of each wanted line, in order, each found after the one before; -1 once one is missing. */
function inOrder(all: string[], wanted: string[]): boolean {
  let at = -1;
  for (const w of wanted) {
    const next = all.findIndex((line, i) => i > at && has(line, w));
    if (next < 0) return false;
    at = next;
  }
  return true;
}

/** Share of layout lines that sit beside another column: two long runs on one line, or lines set in to one shared edge (a column's), not centred ones. A date or a short field set right is not a column. */
function columnShare(layout: string) {
  const raw = clean(layout)
    .split(/\n|\f/)
    .map((l) => l.trimEnd())
    // Right-to-left lines are set from the right margin.
    .filter((l) => l.trim() && !ARABIC.test(l));
  const indentOf = (l: string) => l.length - l.trimStart().length;
  const edges = new Map<number, number>();
  for (const l of raw) if (indentOf(l) >= 20) edges.set(indentOf(l), (edges.get(indentOf(l)) ?? 0) + 1);
  const beside = raw.filter((l) => {
    const cells = l.trim().split(/ {6,}/);
    if (cells.length > 2) return true;
    if (cells.length === 2) {
      const right = cells[1] ?? "";
      return !(dateFormats(right).length || /present|current/i.test(right) || right.split(" ").length <= 3);
    }
    return (edges.get(indentOf(l)) ?? 0) >= 3;
  });
  return raw.length ? beside.length / raw.length : 0;
}

const MONTH = "(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)[a-z]*\\.?";
const DATE_FORMATS: [string, RegExp][] = [
  ["Mon YYYY", new RegExp(`\\b${MONTH} (?:19|20)\\d{2}\\b`, "g")],
  ["MM/YYYY", /\b(?:0?[1-9]|1[0-2])\/(?:19|20)\d{2}\b/g],
  ["YYYY-MM", /\b(?:19|20)\d{2}-(?:0[1-9]|1[0-2])\b/g],
];
/** Which month formats the text uses; one CV should use one. */
const dateFormats = (text: string) =>
  DATE_FORMATS.filter(([, re]) => (text.match(re)?.length ?? 0) > 0).map(([n]) => n);

const HEADING_LINE = (heading: string) => new RegExp(`^${heading}$`, "i");
const EMAIL = /[^\s@|]+@[^\s@|]+\.[a-z]{2,}/i;
const PHONE = /\+?\d[\d\s().-]{7,}\d/;

/** Every check, each with a short reason; nothing here prints the CV's own text. */
export async function atsChecks(path: string, expected?: AtsExpected): Promise<AtsCheck[]> {
  const info = poppler("pdfinfo", [path]);
  const tagged = /^Tagged:\s+yes/m.test(info);
  const title = /^Title:\s+(.+)$/m.exec(info)?.[1]?.trim() ?? "";
  const pages = Number(/^Pages:\s+(\d+)/m.exec(info)?.[1] ?? 0);
  const fonts = poppler("pdffonts", [path])
    .split("\n")
    .slice(2)
    .filter((l) => l.trim());
  // Columns: name type encoding emb sub uni object; the name may hold spaces, so read from the right.
  const notEmbedded = fonts.filter((l) => l.trim().split(/\s+/).slice(-5)[0] !== "yes").length;
  const type3 = fonts.filter((l) => /Type 3/.test(l)).length;
  const images = poppler("pdfimages", ["-list", path])
    .split("\n")
    .slice(2)
    .filter((l) => l.trim()).length;
  const raw = poppler("pdftotext", ["-enc", "UTF-8", path, "-"]);
  const layout = poppler("pdftotext", ["-enc", "UTF-8", "-layout", path, "-"]);
  const popplerPages = raw.split("\f").slice(0, pages);
  const popplerLines = lines(raw.replace(/\f/g, "\n"));
  const un = await unpdfText(path);
  const unLines = lines(un.all);
  const both = [popplerLines, unLines] as const;
  const columns = columnShare(layout);
  const formats = dateFormats(popplerLines.join("\n"));
  const emptyPages = popplerPages.filter((p) => clean(p).trim().length < 20).length;
  const headingsFound = STANDARD_HEADINGS.filter((h) => both.every((ls) => ls.some((l) => HEADING_LINE(h).test(l))));
  const arabicHeadings = ["الملخص", "الخبرة", "التعليم", "المهارات", "المشاريع", "الشهادات", "اللغات"].filter((h) =>
    both.every((ls) => ls.some((l) => l === clean(h))),
  );
  const splitWords = both
    .map((ls) => ls.join("\n"))
    .reduce((n, t) => n + (t.match(/\p{L}-\n\p{Ll}/gu)?.length ?? 0) + (t.match(/\u00ad/g)?.length ?? 0), 0);
  const firstPage = [clean(popplerPages[0] ?? ""), un.first];

  const checks: AtsCheck[] = [
    { name: "tagged PDF", pass: tagged, detail: tagged ? "Tagged: yes" : "Tagged: no" },
    { name: "has a title", pass: title.length > 0, detail: title ? "title set" : "no title" },
    {
      name: "every font embedded",
      pass: fonts.length > 0 && notEmbedded === 0 && type3 === 0,
      detail: `${fonts.length} fonts, ${notEmbedded} not embedded, ${type3} Type 3`,
    },
    {
      name: "real text on every page",
      pass: pages > 0 && emptyPages === 0,
      detail: `${pages} pages, ${emptyPages} without text, ${images} images`,
    },
    {
      name: "one column",
      pass: columns < 0.1,
      detail: `${Math.round(columns * 100)}% of lines sit beside another column`,
    },
    {
      name: "dates in one format",
      pass: formats.length <= 1,
      detail: formats.length ? formats.join(", ") : "no month dates",
    },
    {
      name: "both extractors agree on the text",
      pass: agreement(popplerLines, unLines) > 0.9,
      detail: `${Math.round(agreement(popplerLines, unLines) * 100)}% of letters shared`,
    },
    {
      name: "standard headings found",
      pass: headingsFound.length + arabicHeadings.length >= 4,
      detail: `${headingsFound.length + arabicHeadings.length} of the standard headings on their own line`,
    },
    {
      name: "contact in the body",
      pass: firstPage.every((p) => EMAIL.test(p)) && firstPage.every((p) => PHONE.test(p)),
      detail: `email ${firstPage.every((p) => EMAIL.test(p)) ? "found" : "missing"}, phone ${
        firstPage.every((p) => PHONE.test(p)) ? "found" : "missing"
      } on page 1 in both extractors`,
    },
    { name: "no split words", pass: splitWords === 0, detail: `${splitWords} hyphen breaks or soft hyphens` },
  ];
  if (!expected) return checks;

  const jobsInOrder = both.map((ls) => expected.jobs.every((j) => inOrder(ls, [j.title, j.where, j.dates])));
  const sequence = expected.jobs.flatMap((j) => [j.title, j.where, j.dates]);
  return [
    ...checks,
    {
      name: "PDF title matches",
      pass: title === expected.title,
      detail: title === expected.title ? "same" : "differs",
    },
    {
      name: "every expected heading, in order",
      pass: both.every((ls) => inOrder(ls, [expected.name, ...expected.headings])),
      detail: `${expected.headings.length} headings after the name`,
    },
    {
      name: "each job's title, company and dates recovered in order",
      pass: jobsInOrder.every(Boolean) && both.every((ls) => inOrder(ls, sequence)),
      detail: `${expected.jobs.length} jobs; poppler ${jobsInOrder[0] ? "ok" : "missing"}, unpdf ${jobsInOrder[1] ? "ok" : "missing"}`,
    },
    {
      name: "every contact detail in the body",
      pass: expected.contact.every((c) => firstPage.every((p) => lines(p).some((l) => has(l, c)))),
      detail: `${expected.contact.length} contact details`,
    },
    {
      name: "the name extracts in reading order",
      pass: both.every((ls) => ls.some((l) => l === clean(expected.name))),
      detail: "name line found in both extractors",
    },
  ];
}

/** Share of one extractor's letters and digits the other also has; two readers of one text layer should agree. */
function agreement(a: string[], b: string[]) {
  const bag = new Map<string, number>();
  for (const c of glyphs(b.join(""))) bag.set(c, (bag.get(c) ?? 0) + 1);
  const left = glyphs(a.join(""));
  let shared = 0;
  for (const c of left) {
    const n = bag.get(c) ?? 0;
    if (n > 0) {
      shared++;
      bag.set(c, n - 1);
    }
  }
  return left.length ? shared / left.length : 0;
}
