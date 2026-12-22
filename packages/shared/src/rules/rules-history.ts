import type {
  ApplyMode,
  AvoidCompany,
  AvoidList,
  CompanyStatus,
  OtherRoleRule,
  PayFloor,
  Places,
  RuleChange,
  Rules,
  WritingPermission,
} from "../domain.js";
import { normaliseCompany } from "./identity.js";
import { normaliseForMatch } from "./text.js";

export const APPLY_MODE_LABELS: Record<ApplyMode, string> = {
  shortlist_only: "Shortlist only",
  ask_before_each_submit: "Ask before each submit",
  submit_when_rules_match: "Submit when every rule matches",
};

export const WRITING_LABELS: Record<WritingPermission, string> = {
  never: "Never",
  ask_each_time: "Ask each time",
  always: "Always",
};

const OTHER_ROLE_LABELS: Record<OtherRoleRule, string> = {
  ask: "ask once per company in a round",
  apply: "apply without asking",
};

export const AVOID_LIST_LABELS = {
  titles: "titles",
  fields: "fields and industries",
  keywords: "keywords",
  companies: "companies",
} as const;

export function companyStatusText(status: CompanyStatus): string {
  if (status.kind === "cooldown") return `cooldown until ${status.until}`;
  return status.kind === "never" ? "never" : "former employer";
}

export function remoteText(remote: Places["remote"]): string {
  if (remote.kind === "open_to") return `open to ${remote.countries.join(", ")}`;
  return remote.kind === "anywhere" ? "anywhere" : "not wanted";
}

const number = (n: number) => n.toLocaleString("en-US");
const quoted = (text: string) => `“${text}”`;
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const floorKey = (f: PayFloor) => JSON.stringify([f.currency, f.period, f.scope]);
const floorName = (f: PayFloor) => {
  const scope =
    f.scope.kind === "any"
      ? ""
      : f.scope.kind === "mode"
        ? `, ${f.scope.mode}`
        : `, ${f.scope.mode} in ${f.scope.country}`;
  return `${f.currency} a ${f.period}${scope}`;
};

/** Entries in `after` and not in `before`, and the reverse, compared as `key` sees them. */
function diff<T>(before: readonly T[], after: readonly T[], key: (item: T) => string) {
  const had = new Set(before.map(key));
  const has = new Set(after.map(key));
  return { added: after.filter((x) => !had.has(key(x))), removed: before.filter((x) => !has.has(key(x))) };
}

function payLines(before: Rules["pay"], after: Rules["pay"]): string[] {
  const lines: string[] = [];
  const old = new Map(before.floors.map((f) => [floorKey(f), f]));
  for (const f of after.floors) {
    const was = old.get(floorKey(f));
    if (!was) lines.push(`Pay floor for ${floorName(f)} set at ${number(f.floor)}`);
    else if (was.floor !== f.floor)
      lines.push(
        `Pay floor for ${floorName(f)} ${f.floor > was.floor ? "raised" : "lowered"} from ${number(was.floor)} to ${number(f.floor)}`,
      );
    if (was && was.ask !== f.ask)
      lines.push(`Pay to ask for ${floorName(f)} changed from ${number(was.ask)} to ${number(f.ask)}`);
  }
  for (const f of diff(before.floors, after.floors, floorKey).removed)
    lines.push(`Pay floor for ${floorName(f)} removed`);
  if (before.belowFloor !== after.belowFloor) lines.push(`Pay below the floor: now ${after.belowFloor}`);
  if (before.optionalSalaryFields !== after.optionalSalaryFields)
    lines.push(`Optional salary fields: now ${after.optionalSalaryFields === "fill" ? "filled" : "left blank"}`);
  if (!same(before.currentSalary, after.currentSalary)) lines.push("Current salary changed");
  return lines;
}

function avoidLines(before: AvoidList, after: AvoidList): string[] {
  const lines: string[] = [];
  for (const list of ["titles", "fields", "keywords"] as const) {
    const { added, removed } = diff(before[list], after[list], (e) => normaliseForMatch(e.text));
    for (const e of removed) lines.push(`${quoted(e.text)} removed from avoided ${AVOID_LIST_LABELS[list]}`);
    for (const e of added) lines.push(`${quoted(e.text)} added to avoided ${AVOID_LIST_LABELS[list]}`);
  }
  const old = new Map(before.companies.map((c) => [normaliseCompany(c.name), c]));
  for (const c of after.companies) {
    const was = old.get(normaliseCompany(c.name));
    if (!was) lines.push(`${quoted(c.name)} added to avoided companies: ${companyStatusText(c.status)}`);
    else if (!same(was.status, c.status)) lines.push(`${quoted(c.name)} changed to ${companyStatusText(c.status)}`);
  }
  for (const c of diff(before.companies, after.companies, (x) => normaliseCompany(x.name)).removed)
    lines.push(`${quoted(c.name)} removed from avoided companies`);
  return lines;
}

/** One plain sentence per thing that differs between two rules versions; `before` is null for the first. */
export function describeRulesChange(before: Rules | null, after: Rules): string[] {
  if (!before) return ["First rules saved"];
  const lines: string[] = [];
  const titles = diff(before.targets.titles, after.targets.titles, (t) => normaliseForMatch(t.name));
  for (const t of titles.added) lines.push(`${quoted(t.name)} added to titles`);
  for (const t of titles.removed) lines.push(`${quoted(t.name)} removed from titles`);
  if (!titles.added.length && !titles.removed.length && !same(before.targets.titles, after.targets.titles))
    lines.push("Title wordings changed");
  if (!same(before.targets.employmentTypes, after.targets.employmentTypes))
    lines.push(`Employment types changed to ${after.targets.employmentTypes.join(", ").replaceAll("_", "-")}`);
  if (!same(before.targets.yearsAsk, after.targets.yearsAsk))
    lines.push(
      after.targets.yearsAsk.kind === "apply_anyway"
        ? "Jobs asking for more years: apply anyway"
        : `Jobs asking for over ${after.targets.yearsAsk.years} years: skip`,
    );
  if (before.targets.otherRoleAtCompany !== after.targets.otherRoleAtCompany)
    lines.push(`Another role at a company you applied to: ${OTHER_ROLE_LABELS[after.targets.otherRoleAtCompany]}`);
  if (!same(before.places.remote, after.places.remote))
    lines.push(`Remote changed to ${remoteText(after.places.remote)}`);
  if (!same(before.places.inPerson, after.places.inPerson)) lines.push("Hybrid and on-site places changed");
  if (!same(before.places.remoteSearchIn, after.places.remoteSearchIn))
    lines.push(`Remote jobs now looked for in ${after.places.remoteSearchIn.join(", ") || "your own countries"}`);
  if (before.places.residencyLocked !== after.places.residencyLocked)
    lines.push(`Postings for residents only: now ${after.places.residencyLocked}`);
  lines.push(...payLines(before.pay, after.pay));
  lines.push(...avoidLines(before.avoid, after.avoid));
  for (const list of ["wanted", "refused"] as const) {
    const { added, removed } = diff(before.stack[list], after.stack[list], normaliseForMatch);
    for (const s of removed) lines.push(`${quoted(s)} removed from ${list} stacks`);
    for (const s of added) lines.push(`${quoted(s)} added to ${list} stacks`);
  }
  if (!same(before.languages, after.languages))
    lines.push(
      after.languages.kind === "any"
        ? "Posting languages: any"
        : `Posting languages changed to ${after.languages.languages.join(", ")}`,
    );
  for (const [field, label] of [
    ["coverLetters", "Cover letters"],
    ["essayAnswers", "Essay answers"],
  ] as const)
    if (before.writing[field] !== after.writing[field])
      lines.push(
        `${label} changed from ${quoted(WRITING_LABELS[before.writing[field]])} to ${quoted(WRITING_LABELS[after.writing[field]])}`,
      );
  if (before.writing.maxLetterWords !== after.writing.maxLetterWords)
    lines.push(`Cover letter limit changed to ${after.writing.maxLetterWords} words`);
  if (before.applyMode !== after.applyMode)
    lines.push(
      `Apply mode changed from ${quoted(APPLY_MODE_LABELS[before.applyMode])} to ${quoted(APPLY_MODE_LABELS[after.applyMode])}`,
    );
  return lines.length ? lines : ["No change"];
}

/** The single-entry changes that turn `before` into `after`, so an edit never resends, or drops, the rest of the list. */
export function avoidEdits(before: AvoidList, after: AvoidList): RuleChange[] {
  const changes: RuleChange[] = [];
  for (const list of ["titles", "fields", "keywords"] as const) {
    const { added, removed } = diff(before[list], after[list], (e) => normaliseForMatch(e.text));
    for (const e of removed) changes.push({ change: "avoid_remove", list, text: e.text });
    for (const e of added) changes.push({ change: "avoid_add", list, text: e.text, note: e.note });
  }
  const old = new Map(before.companies.map((c): [string, AvoidCompany] => [normaliseCompany(c.name), c]));
  for (const c of diff(before.companies, after.companies, (x) => normaliseCompany(x.name)).removed)
    changes.push({ change: "avoid_remove", list: "companies", text: c.name });
  for (const c of after.companies) {
    const was = old.get(normaliseCompany(c.name));
    if (!was || !same(was.status, c.status) || was.note !== c.note)
      changes.push({ change: "avoid_add_company", name: c.name, status: c.status, note: c.note });
  }
  return changes;
}
