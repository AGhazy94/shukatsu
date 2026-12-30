import type {
  HttpUrl,
  JobIdRule,
  JobIdRuleProblem,
  NormalisedText,
  SiteId,
  SiteJobId,
  SiteJobIdResult,
} from "../domain.js";
import { isPlaceOrMode } from "./places.js";
import { normaliseForMatch } from "./text.js";

// Matched as whole words after single letters are joined, so "W.L.L." is "wll", "F.Z.-L.L.C." is "fzllc" and "ذ.م.م" is "ذمم".
const COMPANY_SUFFIXES = new Set([
  "fzllc",
  "fzco",
  "fze",
  "fzc",
  "fz",
  "wll",
  "sae",
  "llc",
  "ltd",
  "limited",
  "inc",
  "incorporated",
  "gmbh",
  "corp",
  "corporation",
  "plc",
  "co",
  "شمم",
  "ذمم",
  "شمل",
  "شمع",
]);

/** The words of a name with each run of single letters or digits joined: "j p morgan" is "jp morgan", "s a e" is "sae". */
function joinInitials(words: string[]) {
  const joined: { word: string; initials: boolean }[] = [];
  let inRun = false;
  for (const word of words) {
    const single = [...word].length === 1;
    const last = joined[joined.length - 1];
    if (single && inRun && last) last.word += word;
    else joined.push({ word, initials: single });
    inRun = single;
  }
  return joined;
}

/** `normaliseForMatch` with runs of initials joined and legal suffixes dropped, Latin and Arabic, including FZ-LLC, FZE, FZCO, W.L.L., S.A.E., L.L.C., LLC, Ltd, Inc, GmbH, ش.م.م, ذ.م.م; "&" reads as "and". Never returns "" for a non-empty name. */
export function normaliseCompany(name: string): NormalisedText {
  const full = joinInitials(normaliseForMatch(name.replace(/&/g, " and ")).split(" ").filter(Boolean));
  const words = full.map((w) => ({ ...w }));
  while (words.length) {
    const last = words[words.length - 1] as { word: string; initials: boolean };
    if (COMPANY_SUFFIXES.has(last.word)) {
      words.pop();
      continue;
    }
    // Two dotted suffixes in a row join into one run of initials: "S.A.E. L.L.C." is "saellc".
    const tail = last.initials ? [...COMPANY_SUFFIXES].find((suffix) => last.word.endsWith(suffix)) : undefined;
    if (!tail) break;
    last.word = last.word.slice(0, -tail.length);
  }
  const kept = (words.length ? words : full).map((w) => w.word).join(" ");
  return (kept || name.trim().toLowerCase()) as NormalisedText;
}

const HIDDEN_EMPLOYER = [
  /^confidential( company| employer| client)?\b/,
  /^(a |an )?stealth (startup|start up|company|mode)\b/,
  /^(our|my) client\b/,
  /^(undisclosed|anonymous|unnamed)( company| employer| client)?\b/,
  /^(leading|reputable|well known|a leading) (company|employer|client)$/,
  /^شركه سريه/,
  /^شركه (غير|مجهوله)/,
  /^عميلنا/,
  /^سري$/,
];

/** True for names that hide the employer ("Confidential", "Confidential Company", "Stealth Startup", "شركة سرية", a recruiter's "our client"). Such a name never equals another by company. */
export function isHiddenEmployer(name: string): boolean {
  const n = normaliseForMatch(name);
  return HIDDEN_EMPLOYER.some((pattern) => pattern.test(n));
}

// Joined before decorations are cut, so "Front - End" is not read as "Front" decorated with "End".
const SPACED_VARIANTS = /\b(front|back)[\s-]*end\b|\bfull[\s-]*stack\b/g;
// Run again on the normalised words, where any punctuation between the halves is one space.
const WORD_VARIANTS: [RegExp, string][] = [
  [/(?<![\p{L}\p{N}])sr(?![\p{L}\p{N}])/gu, "senior"],
  [/(?<![\p{L}\p{N}])jr(?![\p{L}\p{N}])/gu, "junior"],
  [/(?<![\p{L}\p{N}])(front|back) ?end(?![\p{L}\p{N}])/gu, "$1end"],
  [/(?<![\p{L}\p{N}])full ?stack(?![\p{L}\p{N}])/gu, "fullstack"],
];

/** `normaliseForMatch` plus city, country, work-mode and stack decorations dropped ("- Cairo", ", Dubai", "(Remote)", "| React/Node") and common variants unified (sr → senior, front-end → frontend). Level words stay: senior and junior are different jobs. */
export function normaliseTitle(title: string): NormalisedText {
  const t = title
    .normalize("NFKC")
    .toLowerCase()
    .replace(SPACED_VARIANTS, (m) => m.replace(/[\s-]+/g, ""));
  // Bracketed and separated tails are decorations: "(Remote)", "- Cairo", "| React/Node", "@ Acme".
  const core = t
    .replace(/\([^)]*\)|\[[^\]]*\]/g, " ")
    .replace(/\s[-–—|:@،]\s.*$/u, " ")
    .replace(/\s\|.*$/, " ");
  const parts = core.split(/[,،]/);
  while (parts.length > 1 && isPlaceOrMode(parts.at(-1) as string)) parts.pop();
  return unifyWords(normaliseForMatch(parts.join(" ")) || normaliseForMatch(t));
}

const unifyWords = (words: string) =>
  WORD_VARIANTS.reduce((text, [pattern, word]) => text.replace(pattern, word), words) as NormalisedText;

/** The role a title names, for matching a target or a CV: "GenAI" holds "AI", and a "Frontend Software Engineer" is a Frontend Engineer. */
export const roleWords = (title: NormalisedText): NormalisedText =>
  title
    .replace(/\bgenai\b/g, "gen ai")
    .replace(
      /\b(frontend|backend|fullstack|web|mobile|ai) software (engineer|developer)\b/g,
      "$1 $2",
    ) as NormalisedText;

/** A title with its brackets and tails kept, spelled as `normaliseTitle` spells it. */
export const wholeTitle = (title: string): NormalisedText => unifyWords(normaliseForMatch(title));

/** A title as `normaliseTitle` reads it, then whole: the role can sit in the tail ("Senior Engineer - Frontend"). */
export const titleReadings = (title: string): NormalisedText[] => [normaliseTitle(title), wholeTitle(title)];

// Words that say a level or a kind of worker and leave the role open.
const OPEN_ROLE = new Set(
  "junior mid middle senior lead staff principal head chief level engineer developer programmer specialist consultant expert professional member technical مهندس مطور مبرمج اخصائي".split(
    " ",
  ),
);
/** The words after a title's first part: "ai" in "Engineer - AI" and "Senior Engineer (AI)"; "" when it has no tail. */
export function titleTail(title: string): NormalisedText {
  const [core, whole] = [normaliseTitle(title), wholeTitle(title)];
  return (whole.startsWith(`${core} `) ? whole.slice(core.length + 1) : "") as NormalisedText;
}

/** True when the title's first part names no role of its own, as in "Senior Engineer - Frontend" but not "Technical Recruiter - Frontend". */
export const leavesRoleOpen = (title: string): boolean =>
  normaliseTitle(title)
    .split(" ")
    .every((word) => OPEN_ROLE.has(word));

const TRACKING = new Set(["trk", "ref", "refid", "trackingid", "from", "src"]);

/** Lower-cased host without "www.", fragment and tracking parameters (utm_*, trk, ref, refId, trackingId, from, src) removed, remaining parameters sorted, trailing slash removed. Used only as a lookup key, never opened. */
export function normaliseUrl(url: HttpUrl): string {
  const u = new URL(url);
  const host = u.hostname.toLowerCase().replace(/^www\./, "");
  const params = [...u.searchParams.entries()]
    .filter(([key]) => !key.toLowerCase().startsWith("utm_") && !TRACKING.has(key.toLowerCase()))
    .sort(([a, x], [b, y]) => (a === b ? (x < y ? -1 : x > y ? 1 : 0) : a < b ? -1 : 1));
  const query = new URLSearchParams(params).toString();
  const path = u.pathname.replace(/\/+$/, "");
  const port = u.port ? `:${u.port}` : "";
  return `${u.protocol}//${host}${port}${path}${query ? `?${query}` : ""}`;
}

const LOOPBACK_ENTRY = /^(127\.0\.0\.1|localhost|\[::1\]):(\d+)((?:\/[^/]+)*)$/;

/** Whether a URL lies on one of a site's hosts: a host suffix, or a loopback origin whose port matches exactly and whose path is the prefix or under it. */
export function hostsCover(hosts: readonly string[], url: string): boolean {
  const u = new URL(url);
  const host = u.hostname.toLowerCase();
  const port = u.port || (u.protocol === "https:" ? "443" : "80");
  return hosts.some((entry) => {
    const local = LOOPBACK_ENTRY.exec(entry);
    if (!local) return host === entry || host.endsWith(`.${entry}`);
    const [, localHost, localPort, prefix = ""] = local;
    return (
      host === localHost &&
      port === localPort &&
      (!prefix || u.pathname === prefix || u.pathname.startsWith(`${prefix}/`))
    );
  });
}

/** The host entry a site's home URL stands for: its bare host, or on this computer its origin and path prefix. */
export function homeHostEntry(homeUrl: string): string {
  const u = new URL(homeUrl);
  const host = u.hostname.toLowerCase();
  if (!/^(127\.0\.0\.1|localhost|\[::1\])$/.test(host)) return host.replace(/^www\./, "");
  const port = u.port || (u.protocol === "https:" ? "443" : "80");
  return `${host}:${port}${u.pathname.replace(/\/+$/, "")}`;
}

/** Reads the site's own job id from any URL form of one job, trying the rule's extractors in order: every LinkedIn form (`/jobs/view/<id>`, `/jobs/view/slug-<id>`, `?currentJobId=<id>`) gives the same id. A `path_pattern` runs on the path only. */
export function extractSiteJobId(rule: JobIdRule, url: HttpUrl): SiteJobIdResult {
  const u = new URL(url);
  if (!hostsCover(rule.hosts, url)) return { kind: "other_site" };
  for (const extractor of rule.extractors) {
    const id =
      extractor.kind === "query_param"
        ? u.searchParams.get(extractor.name)
        : (compile(extractor.pattern)?.exec(u.pathname)?.[1] ?? null);
    if (id) return { kind: "found", siteJobId: id as SiteJobId };
  }
  return { kind: "no_id" };
}

function compile(pattern: string) {
  try {
    return new RegExp(pattern, "u");
  } catch {
    return null;
  }
}

/** Finds which known site each URL belongs to and its job id there; URLs of no known site, or with no id, are returned in `unkeyed`. The same (site, id) appears once. */
export function keysForUrls(
  rules: readonly { siteId: SiteId; rule: JobIdRule }[],
  urls: readonly HttpUrl[],
): { keys: { siteId: SiteId; siteJobId: SiteJobId }[]; unkeyed: HttpUrl[] } {
  const keys = new Map<string, { siteId: SiteId; siteJobId: SiteJobId }>();
  const unkeyed: HttpUrl[] = [];
  for (const url of urls) {
    let keyed = false;
    for (const { siteId, rule } of rules) {
      const found = extractSiteJobId(rule, url);
      if (found.kind !== "found") continue;
      keys.set(JSON.stringify([siteId, found.siteJobId]), { siteId, siteJobId: found.siteJobId });
      keyed = true;
      break;
    }
    if (!keyed) unkeyed.push(url);
  }
  return { keys: [...keys.values()], unkeyed };
}

/** The pattern's own capture groups: "(" not escaped, not in a class, and not "(?:", "(?=", "(?!", "(?<=", "(?<!". */
function captureGroups(pattern: string) {
  let count = 0;
  let inClass = false;
  for (let i = 0; i < pattern.length; i++) {
    const c = pattern[i];
    if (c === "\\") {
      i++;
      continue;
    }
    if (inClass) {
      if (c === "]") inClass = false;
      continue;
    }
    if (c === "[") inClass = true;
    else if (c === "(" && (pattern[i + 1] !== "?" || /^\?<[A-Za-z]/.test(pattern.slice(i + 1, i + 4)))) count++;
  }
  return count;
}

// A quantified group whose body is itself quantified: (a+)+, (\d*)*, ((x)+){2,}.
const NESTED_QUANTIFIER = /\((?:[^()\\]|\\.|\([^()]*\))*[+*}]\)\s*[+*{]/;

/** The literal runs every match must contain: outside groups and classes, with optional or repeated characters left out; none at all when the pattern has a top-level `|`. */
function requiredLiterals(pattern: string): string[] {
  const runs: string[] = [];
  let run = "";
  let depth = 0;
  const end = () => {
    if (run) runs.push(run);
    run = "";
  };
  for (let i = 0; i < pattern.length; i++) {
    const c = pattern[i] as string;
    const next = pattern[i + 1] ?? "";
    if (c === "\\") {
      i++;
      if (depth === 0 && /[^A-Za-z0-9]/.test(next)) run += next;
      else end();
    } else if (c === "[") {
      end();
      for (i++; i < pattern.length && pattern[i] !== "]"; i++) if (pattern[i] === "\\") i++;
    } else if (c === "(") {
      end();
      depth++;
    } else if (c === ")") {
      end();
      depth--;
    } else if (c === "|" && depth === 0) {
      return [];
    } else if (/[?*+{]/.test(c)) {
      // The character before a quantifier may be absent or repeated, so it anchors nothing.
      run = run.slice(0, -1);
      end();
      if (c === "{") while (i < pattern.length && pattern[i] !== "}") i++;
      if (pattern[i + 1] === "?") i++;
    } else if (depth === 0 && /[A-Za-z0-9_\-/]/.test(c)) {
      run += c;
    } else end();
  }
  end();
  return runs;
}

// A whole path segment ("/view/", "/p/") or a fixed token of three letters inside one ("-jid-").
const anchors = (pattern: string) =>
  requiredLiterals(pattern).some((run) => /\/_*[A-Za-z0-9][A-Za-z0-9_]*\//.test(run) || /[A-Za-z]{3}/.test(run));

/** Every reason a guide's job-id rule cannot be saved; empty means it can. Each `path_pattern` must compile, have exactly one capture group, no nested quantifier (`(a+)+`, `(a*)*`: guide patterns come from web research) and a literal anchor every match must contain: a whole path segment or a fixed token inside one; then every example URL must give its own id through `extractSiteJobId`. */
export function checkJobIdRules(rule: JobIdRule): JobIdRuleProblem[] {
  const problems: JobIdRuleProblem[] = [];
  rule.extractors.forEach((extractor, index) => {
    if (extractor.kind !== "path_pattern") return;
    const bad = (reason: Extract<JobIdRuleProblem, { kind: "bad_pattern" }>["reason"]) =>
      problems.push({ kind: "bad_pattern", extractor: index, reason });
    const { pattern } = extractor;
    if (!compile(pattern)) bad("does_not_compile");
    else if (captureGroups(pattern) !== 1) bad("not_one_capture_group");
    else if (NESTED_QUANTIFIER.test(pattern)) bad("nested_quantifier");
    else if (!anchors(pattern)) bad("no_literal_segment");
  });
  if (problems.length) return problems;
  for (const example of rule.examples) {
    const got = extractSiteJobId(rule, example.url);
    if (got.kind !== "found" || got.siteJobId !== example.siteJobId)
      problems.push({ kind: "example_failed", example, got });
  }
  return problems;
}

const LEGAL_SUFFIXES =
  /\b(inc|incorporated|llc|ltd|limited|gmbh|corp|corporation|co|plc|ag|sa|sas|bv|oy|ab|pty|srl|spa|the)\b/g;

export function normCompany(company: string) {
  return company
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(LEGAL_SUFFIXES, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Lowercase title with location decoration removed and common spelling variants unified. */
export function normTitle(title: string) {
  return title
    .toLowerCase()
    .replace(/\([^)]*\b(remote|hybrid|on-?site)\b[^)]*\)/g, " ")
    .replace(/\s[-–—|:]\s.*\b(remote|hybrid|on-?site)\b.*$/, " ")
    .replace(/\bsr\b\.?/g, "senior")
    .replace(/\bjr\b\.?/g, "junior")
    .replace(/\bfront[\s-]+end\b/g, "frontend")
    .replace(/\bback[\s-]+end\b/g, "backend")
    .replace(/\bfull[\s-]+stack\b/g, "fullstack")
    .replace(/[^\p{L}\p{N}+#.\s]/gu, " ")
    .replace(/(?<!\p{L})\.|\.(?!\p{L})/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const TITLE_STOP_WORDS = new Set([
  "senior",
  "junior",
  "lead",
  "staff",
  "principal",
  "mid",
  "level",
  "the",
  "and",
  "of",
  "i",
  "ii",
  "iii",
]);

/** The words of a normalized title that say what the job is, without level words. */
export function titleTokens(normalized: string) {
  return normalized.split(" ").filter((token) => token && !TITLE_STOP_WORDS.has(token));
}
