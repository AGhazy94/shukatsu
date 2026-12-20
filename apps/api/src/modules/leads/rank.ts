import { normCompany, normTitle, titleTokens } from "@shukatsu/shared/rules/identity";
import type { JobLead, LeadSeniority, Profile, RankedLead, WorkMode } from "@/modules/leads/feed-types";
import { isWorldwide, regionCountries, utcOffsetHours } from "./geo";
import { DEFAULT_FX, type FxTable } from "./sources/common";

/** What ranking reads from a v2 profile, resolved once per call. */
type Criteria = {
  wordings: string[];
  skills: string[];
  dealbreakers: string[];
  levels: number[];
  stretch: boolean;
  eligible: Set<string>;
  modes: Map<WorkMode, Set<string>>;
  remoteAnywhere: boolean;
  residencyLocked: boolean;
  excludedCompanies: string[];
  excludedKeywords: string[];
  onsiteBanned: Set<string>;
  doNotReapply: { company: string; title: string }[];
  utcOffset: number | null;
  floors: Profile["salary"]["floors"];
  fx: FxTable;
};

const WEIGHTS = { title: 35, skills: 30, seniority: 10, location: 10, salary: 10, freshness: 5 } as const;

const LADDER: Record<LeadSeniority | Profile["seniority"]["levels"][number], number> = {
  intern: 0,
  entry: 1,
  junior: 1,
  mid: 2,
  senior: 3,
  staff: 4,
  lead: 4,
  manager: 4,
  principal: 5,
  director: 5,
  executive: 6,
  unknown: -1,
};

const SKILL_ALIASES: Record<string, string[]> = {
  "node.js": ["node", "nodejs"],
  node: ["node.js", "nodejs"],
  postgresql: ["postgres"],
  postgres: ["postgresql"],
  javascript: ["js"],
  typescript: ["ts"],
  react: ["react.js", "reactjs"],
  "next.js": ["nextjs"],
  kubernetes: ["k8s"],
  golang: ["go lang"],
};

function criteria(profile: Profile, now: Date, fx: FxTable): Criteria {
  const modes = new Map<WorkMode, Set<string>>();
  for (const rule of profile.locations) {
    for (const mode of rule.modes) modes.set(mode, (modes.get(mode) ?? new Set()).add(rule.country));
  }
  const wordings = profile.targets.titles.flatMap((title) => [title.name, ...title.wordings]).map(normTitle);
  return {
    wordings: [...new Set(wordings)],
    skills: profile.skills.inside.map((skill) => skill.toLowerCase()),
    dealbreakers: profile.skills.outside,
    levels: profile.seniority.levels.map((level) => LADDER[level]),
    stretch: profile.seniority.applyToStretch,
    eligible: new Set([
      ...profile.workAuthorization,
      ...(profile.homeCountry ? [profile.homeCountry] : []),
      ...profile.locations.map((rule) => rule.country),
    ]),
    modes,
    remoteAnywhere: profile.remoteWorldwide,
    residencyLocked: profile.exclusions.residencyLocked,
    excludedCompanies: profile.exclusions.companies,
    excludedKeywords: profile.exclusions.keywords,
    onsiteBanned: new Set(profile.exclusions.onsiteCountries),
    doNotReapply: profile.doNotReapply,
    utcOffset: utcOffsetHours(profile.timezone, now),
    floors: profile.salary.floors,
    fx,
  };
}

function hasWord(text: string, word: string) {
  const escaped = word.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(?<![\\p{L}\\p{N}])${escaped}(?![\\p{L}\\p{N}+#])`, "iu").test(text);
}

function titleFit(lead: JobLead, c: Criteria): { score: number; wording?: string } {
  const title = normTitle(lead.title);
  let best: { score: number; wording?: string } = { score: 0 };
  for (const wording of c.wordings) {
    const wanted = titleTokens(wording);
    const found = wanted.filter((token) => hasWord(title, token)).length;
    const score = hasWord(title, wording)
      ? 1
      : found === wanted.length
        ? 0.8
        : found >= 2 && found * 2 >= wanted.length
          ? 0.5
          : 0;
    if (score > best.score) best = { score, wording };
  }
  return best;
}

function salaryFloor(lead: JobLead, c: Criteria): number | null {
  const fitting = c.floors.filter((floor) => lead.workplace === "unknown" || floor.modes.includes(lead.workplace));
  const places = new Set([...lead.countries, ...lead.remoteRegions.flatMap(regionCountries)]);
  const floor =
    fitting.find((f) => f.region !== "default" && regionCountries(f.region).some((code) => places.has(code))) ??
    fitting.find((f) => f.region === "default");
  const rate = floor ? c.fx[floor.currency] : undefined;
  if (!floor || rate === undefined) return null;
  return floor.min * { hour: 2080, month: 12, year: 1 }[floor.period] * rate;
}

const thousands = (usd: number) => `$${Math.round(usd / 1000)}k`;

function judge(lead: JobLead, c: Criteria, now: Date): RankedLead {
  const blockers: string[] = [];
  const reasons: string[] = [];
  const gaps: string[] = [];
  const text = `${lead.title}\n${lead.descriptionText}`;

  // Hard filters: any hit removes the lead and is kept as the reason.
  if (lead.closedAt) blockers.push("posting closed");
  if (lead.expiresAt && Date.parse(lead.expiresAt) < now.getTime()) blockers.push("posting expired");
  const company = normCompany(lead.company);
  for (const name of c.excludedCompanies) if (normCompany(name) === company) blockers.push(`excluded company: ${name}`);
  for (const word of c.excludedKeywords) if (hasWord(text, word)) blockers.push(`excluded keyword: ${word}`);
  for (const skill of c.dealbreakers) {
    if (hasWord(lead.title, skill)) blockers.push(`outside your stack: ${skill}`);
    else if (hasWord(lead.descriptionText, skill)) gaps.push(`mentions ${skill}, outside your stack`);
  }
  for (const done of c.doNotReapply) {
    if (normCompany(done.company) === company && (!done.title || normTitle(done.title) === normTitle(lead.title)))
      blockers.push(`already applied at ${done.company}`);
  }

  let location = 0.5;
  if (lead.workplace === "remote") {
    if (!c.remoteAnywhere && !c.modes.has("remote")) blockers.push("remote roles not wanted");
    const allowed = c.remoteAnywhere ? null : c.modes.get("remote");
    const regions = lead.remoteRegions;
    if (regions.some(isWorldwide)) {
      location = 0.9;
      reasons.push("remote worldwide");
    } else if (!regions.length) {
      gaps.push("remote region not stated");
    } else {
      const covered = regions.flatMap(regionCountries);
      const eligible = allowed ?? c.eligible;
      if (eligible.size && !covered.some((code) => eligible.has(code))) {
        if (c.residencyLocked) blockers.push(`remote only in ${regions.join(", ")}`);
      } else if (eligible.size) {
        location = 1;
        reasons.push(`remote in ${regions.join(", ")}`);
      }
    }
  } else if (lead.workplace === "hybrid" || lead.workplace === "onsite") {
    const allowed = c.modes.get(lead.workplace);
    if (!allowed) blockers.push(`${lead.workplace} roles not wanted`);
    else if (lead.countries.length) {
      const fits = lead.countries.filter((code) => allowed.has(code) && !c.onsiteBanned.has(code));
      if (!fits.length) blockers.push(`${lead.workplace} in ${lead.countries.join(", ")}`);
      else {
        location = 1;
        reasons.push(`${lead.workplace} in ${fits.join(", ")}`);
      }
    } else reasons.push(`${lead.workplace}, location unclear`);
  }
  if (lead.timezones && c.utcOffset !== null) {
    const { minUtcOffset, maxUtcOffset } = lead.timezones;
    const distance = Math.max(0, minUtcOffset - c.utcOffset, c.utcOffset - maxUtcOffset);
    if (distance > 0) {
      location *= Math.max(0, 1 - distance / 6);
      gaps.push(`${distance}h outside the posted time zones`);
    }
  }

  let salary = 0.5;
  const floor = salaryFloor(lead, c);
  const pay = lead.salary;
  if (floor !== null && pay?.annualMaxUsd != null && pay.annualMinUsd != null) {
    const range = `${thousands(pay.annualMinUsd)}–${thousands(pay.annualMaxUsd)} a year`;
    if (pay.annualMaxUsd < floor) blockers.push(`pay ${range} is below your floor`);
    else if (pay.annualMinUsd >= floor) {
      salary = 1;
      reasons.push(`${range} meets your floor`);
    } else {
      salary = 0.7;
      gaps.push(`${range} straddles your floor`);
    }
  }

  let seniority = 0.5;
  const level = LADDER[lead.seniority];
  if (c.levels.length && level >= 0) {
    const steps = c.levels.map((wanted) => level - wanted);
    const nearest = steps.reduce((a, b) => (Math.abs(b) < Math.abs(a) ? b : a));
    const reach = c.stretch && steps.some((step) => step > 0 && step <= 2);
    if (Math.abs(nearest) > 1 && !reach) blockers.push(`${lead.seniority} level is far from yours`);
    else if (nearest === 0) seniority = 1;
    else gaps.push(`${lead.seniority} level, ${Math.abs(nearest) === 1 ? "one step" : "two steps"} from yours`);
  }

  if (blockers.length) return { lead, score: 0, reasons: [], gaps: [], blockers };

  const title = titleFit(lead, c);
  if (title.wording) reasons.unshift(`title matches "${title.wording}"`);
  if (title.score < 1) {
    const shared = c.wordings.some((w) => titleTokens(w).some((token) => hasWord(normTitle(lead.title), token)));
    gaps.unshift(shared ? "title is a partial match" : "title doesn't match your target roles");
  }
  if (!pay || pay.annualMinUsd == null) gaps.push("pay not listed");

  let skills = c.skills.length ? 0 : 0.5;
  if (c.skills.length) {
    const haystack = `${text}\n${lead.tags.join("\n")}`;
    const found = c.skills.filter((skill) =>
      [skill, ...(SKILL_ALIASES[skill] ?? [])].some((name) => hasWord(haystack, name)),
    );
    skills = found.length / c.skills.length;
    if (found.length) reasons.splice(1, 0, `matches ${found.length}/${c.skills.length} skills: ${found.join(", ")}`);
  }

  const ageDays = (now.getTime() - Date.parse(lead.postedAt)) / 86_400_000;
  const freshness = Math.min(1, Math.max(0, 1 - ageDays / 30));
  const score =
    WEIGHTS.title * title.score +
    WEIGHTS.skills * skills +
    WEIGHTS.seniority * seniority +
    WEIGHTS.location * location +
    WEIGHTS.salary * salary +
    WEIGHTS.freshness * freshness;
  return { lead, score: Math.max(1, Math.min(100, Math.round(score))), reasons, gaps, blockers };
}

/** Pure and deterministic: hard filters first (score 0 with blockers), then a weighted 1–100 score with reasons. */
export function rankLeads(leads: JobLead[], profile: Profile, now: Date, fx: FxTable = DEFAULT_FX): RankedLead[] {
  const c = criteria(profile, now, fx);
  return leads
    .map((lead) => judge(lead, c, now))
    .sort(
      (a, b) =>
        b.score - a.score ||
        Date.parse(b.lead.postedAt) - Date.parse(a.lead.postedAt) ||
        (a.lead.id < b.lead.id ? -1 : a.lead.id > b.lead.id ? 1 : 0),
    );
}
