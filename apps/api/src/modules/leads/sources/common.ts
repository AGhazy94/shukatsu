import type { EmploymentType, JobLead, LeadSeniority, Salary, Workplace } from "@/modules/leads/feed-types";
import { isWorldwide, parseLocations } from "../geo";

/** An adapter's output: a lead before the service gives it a key, a row id and fetch times. */
export type LeadDraft = Omit<JobLead, "id" | "dedupeKey" | "fetchedAt" | "closedAt"> & { board: string | null };

export type Fetch = typeof fetch;

/** US dollars per unit of each currency. Injected so ranking and tests never fetch rates. */
export type FxTable = Record<string, number>;

// Approximate rates (2026-12); salary filters only need the right order of magnitude.
export const DEFAULT_FX: FxTable = {
  USD: 1,
  EUR: 1.08,
  GBP: 1.27,
  CAD: 0.73,
  AUD: 0.66,
  NZD: 0.6,
  CHF: 1.13,
  SEK: 0.095,
  NOK: 0.093,
  DKK: 0.145,
  PLN: 0.25,
  INR: 0.012,
  AED: 0.272,
  SAR: 0.267,
  EGP: 0.02,
  SGD: 0.74,
  JPY: 0.0067,
  BRL: 0.18,
  MXN: 0.055,
};

const DESCRIPTION_CAP = 20_000;
const USER_AGENT = "shukatsu/0.1 (+job leads)";

export async function getJson(fetchImpl: Fetch, url: string): Promise<unknown> {
  const response = await fetchImpl(url, {
    headers: { Accept: "application/json", "User-Agent": USER_AGENT },
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) throw new Error(`${new URL(url).host} returned ${response.status}`);
  return response.json();
}

const ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  hellip: "…",
  mdash: "—",
  ndash: "–",
  rsquo: "'",
  lsquo: "'",
  rdquo: '"',
  ldquo: '"',
  bull: "•",
};

export function decodeEntities(text: string) {
  return text.replace(/&(#x[\da-f]+|#\d+|[a-z]+);/gi, (whole, code: string) => {
    if (code[0] === "#") {
      const point = code[1]?.toLowerCase() === "x" ? Number.parseInt(code.slice(2), 16) : Number(code.slice(1));
      return Number.isFinite(point) && point <= 0x10ffff ? String.fromCodePoint(point) : whole;
    }
    return ENTITIES[code.toLowerCase()] ?? whole;
  });
}

/** Plain text from posting HTML, including HTML that arrives entity-encoded (Greenhouse). */
export function htmlToText(html: string | null | undefined) {
  if (!html) return "";
  const markup = /&lt;\/?[a-z]/i.test(html) ? decodeEntities(html) : html;
  const text = markup
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|h\d|li|ul|ol|tr)>/gi, "\n")
    .replace(/<li[^>]*>/gi, "• ")
    .replace(/<[^>]+>/g, " ");
  return decodeEntities(text)
    .replace(/[ \t\f\v\u00a0]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
    .slice(0, DESCRIPTION_CAP);
}

const PERIOD_FACTOR = { hour: 2080, day: 260, month: 12, year: 1 } as const;
type Period = keyof typeof PERIOD_FACTOR;

export function salary(
  input: {
    min?: number | null;
    max?: number | null;
    currency?: string | null;
    period?: Period | null;
    raw?: string | null;
  },
  fx: FxTable,
): Salary | null {
  const min = input.min && input.min > 0 ? input.min : null;
  const max = input.max && input.max > 0 ? input.max : null;
  if (min === null && max === null && !input.raw) return null;
  const currency = input.currency?.toUpperCase() ?? null;
  const period = input.period ?? null;
  const rate = currency ? fx[currency] : undefined;
  const annual = (value: number | null) =>
    value !== null && rate !== undefined && period ? Math.round(value * PERIOD_FACTOR[period] * rate) : null;
  return {
    min,
    max,
    currency,
    period,
    annualMinUsd: annual(min ?? max),
    annualMaxUsd: annual(max ?? min),
    raw: input.raw ?? null,
  };
}

export function period(value: string | null | undefined): Period | null {
  const key = value?.toLowerCase() ?? "";
  if (/hour/.test(key)) return "hour";
  if (/day|daily/.test(key)) return "day";
  if (/month/.test(key)) return "month";
  if (/year|annual/.test(key)) return "year";
  return null;
}

const SENIORITY_RULES: [RegExp, LeadSeniority][] = [
  [/\bintern(ship)?\b/, "intern"],
  [/\b(vp|vice president|chief|c[a-z]o)\b/, "executive"],
  [/\b(director|head of)\b/, "director"],
  [/\bprincipal\b|\bstaff\b/, "staff"],
  [/\b(lead|tech lead)\b/, "lead"],
  [/\bmanager\b/, "manager"],
  [/\b(senior|sr\.?)\b/, "senior"],
  [/\b(mid|mid-level|midweight|intermediate)\b/, "mid"],
  [/\b(junior|jr\.?)\b/, "junior"],
  [/\b(entry|entry-level|graduate|associate)\b/, "entry"],
];

/** The board's own level wins; the title is read only when the board gives none. */
export function seniority(value: string | null | undefined, title = ""): LeadSeniority {
  for (const text of [value ?? "", title]) {
    const found = SENIORITY_RULES.find(([pattern]) => pattern.test(text.toLowerCase()))?.[1];
    if (found) return found;
  }
  return "unknown";
}

export function employmentType(value: string | null | undefined): EmploymentType {
  const key = value?.toLowerCase().replace(/[\s_-]/g, "") ?? "";
  if (key.includes("fulltime") || key === "permanent") return "full_time";
  if (key.includes("parttime")) return "part_time";
  if (key.includes("contract") || key.includes("freelance")) return "contract";
  if (key.includes("intern")) return "internship";
  if (key.includes("temp")) return "temporary";
  return "unknown";
}

export function iso(value: number | string | null | undefined): string | null {
  if (value === null || value === undefined || value === "") return null;
  const date = typeof value === "number" ? new Date(value < 1e12 ? value * 1000 : value) : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

export function slug(value: string) {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

/** Workplace, countries and remote limits from free-text locations; a board's explicit workplace wins. */
export function place(locations: string[], workplace?: Workplace) {
  const parsed = parseLocations(locations);
  const resolved: Workplace =
    workplace ?? (parsed.remote ? "remote" : parsed.hybrid ? "hybrid" : parsed.countries.length ? "onsite" : "unknown");
  const limits = [...parsed.remoteRegions.filter((region) => !isWorldwide(region)), ...parsed.countries];
  return {
    workplace: resolved,
    countries: parsed.countries,
    remoteRegions:
      resolved !== "remote" ? [] : limits.length ? limits : parsed.remoteRegions.some(isWorldwide) ? ["Worldwide"] : [],
  };
}
