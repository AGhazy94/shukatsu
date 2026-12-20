import { normCompany, normTitle } from "@shukatsu/shared/rules/identity";
import type { JobLead } from "@/modules/leads/feed-types";

type Keyed = Pick<
  JobLead,
  "source" | "sourceId" | "applyUrl" | "company" | "title" | "workplace" | "countries" | "locations"
>;

const ATS_URLS: [RegExp, string][] = [
  [/^https:\/\/(?:job-)?boards(?:-api)?\.greenhouse\.io\/[^/]+\/jobs\/(\d+)/, "greenhouse"],
  [/^https:\/\/jobs\.(?:eu\.)?lever\.co\/[^/]+\/([0-9a-f-]{36})/, "lever"],
  [/^https:\/\/jobs\.ashbyhq\.com\/[^/]+\/([0-9a-f-]{36})/, "ashby"],
];

/** An exact ATS job id beats the fuzzy company|title|place hash. */
export async function dedupeKey(lead: Keyed) {
  if (lead.source === "greenhouse" || lead.source === "lever" || lead.source === "ashby")
    return `ats:${lead.source}:${lead.sourceId}`;
  for (const [pattern, ats] of ATS_URLS) {
    const id = lead.applyUrl.match(pattern)?.[1];
    if (id) return `ats:${ats}:${id}`;
  }
  const place =
    lead.workplace === "remote"
      ? "remote"
      : (lead.locations[0]?.split(",")[0]?.trim().toLowerCase() ?? lead.countries[0] ?? "unknown");
  const text = [normCompany(lead.company), normTitle(lead.title), place].join("|");
  const digest = await crypto.subtle.digest("SHA-1", new TextEncoder().encode(text));
  return `sha1:${[...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("")}`;
}

type Mergeable = Pick<
  JobLead,
  | "attribution"
  | "descriptionText"
  | "tags"
  | "postedAt"
  | "salary"
  | "seniority"
  | "employmentType"
  | "workplace"
  | "countries"
  | "remoteRegions"
  | "timezones"
  | "expiresAt"
>;

/** One role seen on several boards: keep the stored identity, take the richest of each field. */
export function mergeLeads<T extends Mergeable>(stored: T, incoming: Mergeable): T {
  const salaryWeight = (lead: Mergeable) =>
    lead.salary ? Number(lead.salary.annualMinUsd !== null) * 2 + Number(lead.salary.raw !== null) : -1;
  return {
    ...stored,
    attribution: [
      ...stored.attribution,
      ...incoming.attribution.filter((a) => !stored.attribution.some((s) => s.url === a.url)),
    ],
    descriptionText:
      incoming.descriptionText.length > stored.descriptionText.length
        ? incoming.descriptionText
        : stored.descriptionText,
    tags: [...new Set([...stored.tags, ...incoming.tags])],
    postedAt: Date.parse(incoming.postedAt) < Date.parse(stored.postedAt) ? incoming.postedAt : stored.postedAt,
    salary: salaryWeight(incoming) > salaryWeight(stored) ? incoming.salary : stored.salary,
    seniority: stored.seniority === "unknown" ? incoming.seniority : stored.seniority,
    employmentType: stored.employmentType === "unknown" ? incoming.employmentType : stored.employmentType,
    workplace: stored.workplace === "unknown" ? incoming.workplace : stored.workplace,
    countries: stored.countries.length ? stored.countries : incoming.countries,
    remoteRegions: stored.remoteRegions.length ? stored.remoteRegions : incoming.remoteRegions,
    timezones: stored.timezones ?? incoming.timezones,
    expiresAt: stored.expiresAt ?? incoming.expiresAt,
  };
}
