import type {
  AvoidCompany,
  AvoidEntry,
  CompanyStatus,
  IsoDate,
  PayFloor,
  RuleChange,
  RuleChangeKind,
  Rules,
} from "../domain.js";
import { floorFor } from "./claim.js";
import { normaliseCompany, normaliseTitle } from "./identity.js";
import { normaliseForMatch } from "./text.js";

type EntryList = "titles" | "fields" | "keywords";

const sameEntry = (a: string, b: string) => normaliseForMatch(a) === normaliseForMatch(b);
const sameCompany = (a: string, b: string) => normaliseCompany(a) === normaliseCompany(b);

function addEntry(entries: readonly AvoidEntry[], text: string, note: string, today: IsoDate): AvoidEntry[] {
  const at = entries.findIndex((e) => sameEntry(e.text, text));
  if (at < 0) return [...entries, { text, note, addedOn: today }];
  return entries.map((e, i) => (i === at ? { ...e, note } : e));
}

function addCompany(
  companies: readonly AvoidCompany[],
  name: string,
  status: CompanyStatus,
  note: string,
  today: IsoDate,
): AvoidCompany[] {
  const at = companies.findIndex((c) => sameCompany(c.name, name));
  if (at < 0) return [...companies, { name, status, note, addedOn: today }];
  return companies.map((c, i) => (i === at ? { ...c, status, note } : c));
}

function applyOne(rules: Rules, change: RuleChange, today: IsoDate): Rules | string {
  switch (change.change) {
    case "set_targets":
      return { ...rules, targets: change.value };
    case "set_avoid":
      return { ...rules, avoid: change.value };
    case "set_places":
      return { ...rules, places: change.value };
    case "set_pay":
      return { ...rules, pay: change.value };
    case "set_stack":
      return { ...rules, stack: change.value };
    case "set_languages":
      return { ...rules, languages: change.value };
    case "set_writing":
      return { ...rules, writing: change.value };
    case "set_apply_mode":
      return { ...rules, applyMode: change.value };
    case "avoid_add":
      return {
        ...rules,
        avoid: { ...rules.avoid, [change.list]: addEntry(rules.avoid[change.list], change.text, change.note, today) },
      };
    case "avoid_add_company":
      return {
        ...rules,
        avoid: {
          ...rules.avoid,
          companies: addCompany(rules.avoid.companies, change.name, change.status, change.note, today),
        },
      };
    case "avoid_remove": {
      if (change.list === "companies") {
        const kept = rules.avoid.companies.filter((c) => !sameCompany(c.name, change.text));
        if (kept.length === rules.avoid.companies.length)
          return `"${change.text}" is not in the avoid list's companies`;
        return { ...rules, avoid: { ...rules.avoid, companies: kept } };
      }
      const list: EntryList = change.list;
      const kept = rules.avoid[list].filter((e) => !sameEntry(e.text, change.text));
      if (kept.length === rules.avoid[list].length) return `"${change.text}" is not in the avoid list's ${list}`;
      return { ...rules, avoid: { ...rules.avoid, [list]: kept } };
    }
  }
}

/** The next rules after the changes, applied in order; an added entry that already exists after normalisation updates it instead of duplicating, and removing a missing entry is an error naming it. Never mutates `rules`. */
export function applyRuleChanges(
  rules: Rules,
  changes: readonly RuleChange[],
  today: IsoDate,
): { ok: true; rules: Rules } | { ok: false; problem: string } {
  let next = rules;
  for (const change of changes) {
    const result = applyOne(next, change, today);
    if (typeof result === "string") return { ok: false, problem: result };
    next = result;
  }
  return { ok: true, rules: next };
}

/** Higher blocks more; a cooldown that ends later blocks more than one that ends sooner. */
function statusStrength(status: CompanyStatus): [number, string] {
  if (status.kind === "never") return [3, ""];
  if (status.kind === "cooldown") return [2, status.until];
  return [1, ""];
}

const weaker = (before: CompanyStatus, after: CompanyStatus) => {
  const [b, bUntil] = statusStrength(before);
  const [a, aUntil] = statusStrength(after);
  return a < b || (a === b && aUntil < bUntil);
};

const PERMISSION = { never: 0, ask_each_time: 1, always: 2 } as const;
const APPLY_MODE = { shortlist_only: 0, ask_before_each_submit: 1, submit_when_rules_match: 2 } as const;
const BELOW_FLOOR = { skip: 0, ask: 1, apply: 2 } as const;

function avoidLoosens(before: Rules["avoid"], after: Rules["avoid"]) {
  const lists: EntryList[] = ["titles", "fields", "keywords"];
  if (lists.some((list) => before[list].some((b) => !after[list].some((a) => sameEntry(a.text, b.text))))) return true;
  return before.companies.some((b) => {
    const a = after.companies.find((c) => sameCompany(c.name, b.name));
    return !a || weaker(b.status, a.status);
  });
}

function targetsLoosen(before: Rules["targets"], after: Rules["targets"]) {
  const wordings = (t: Rules["targets"]) =>
    new Set(t.titles.flatMap((title) => [title.name, ...title.wordings]).map(normaliseTitle));
  const old = wordings(before);
  if ([...wordings(after)].some((w) => !old.has(w))) return true;
  if (after.employmentTypes.some((type) => !before.employmentTypes.includes(type))) return true;
  if (before.otherRoleAtCompany === "ask" && after.otherRoleAtCompany === "apply") return true;
  if (before.yearsAsk.kind === "skip_above")
    return after.yearsAsk.kind === "apply_anyway" || after.yearsAsk.years > before.yearsAsk.years;
  return false;
}

function placesLoosen(before: Rules["places"], after: Rules["places"]) {
  const remoteReach = (r: Rules["places"]["remote"]) =>
    r.kind === "not_wanted" ? new Set<string>() : r.kind === "anywhere" ? null : new Set<string>(r.countries);
  const b = remoteReach(before.remote);
  const a = remoteReach(after.remote);
  if (b !== null && (a === null || [...a].some((c) => !b.has(c)))) return true;
  for (const place of after.inPerson) {
    const old = before.inPerson.find((p) => p.country === place.country);
    if (!old) return true;
    if (place.modes.some((m) => !old.modes.includes(m))) return true;
    if (
      old.cities.length &&
      (!place.cities.length || place.cities.some((c) => !old.cities.some((o) => sameEntry(o, c))))
    )
      return true;
  }
  return before.residencyLocked === "block" && after.residencyLocked === "ask";
}

/** The least a job in this currency and period, done here, must state to pass on pay: -Infinity when pay never stops a job, Infinity when it is always asked (no floor in its currency). */
function passBar(pay: Rules["pay"], kind: Pick<PayFloor, "currency" | "period">, where: Where): number {
  if (!pay.floors.length || pay.belowFloor === "apply") return Number.NEGATIVE_INFINITY;
  const found = floorFor(pay.floors, kind, where);
  return found.kind === "floor" ? found.floor.floor : Number.POSITIVE_INFINITY;
}

type Where = Parameters<typeof floorFor>[2];

// Every place a floor can tell apart: an unclear place, remote, and each in-person mode in each scoped country or none.
function wheres(floors: readonly PayFloor[]): Where[] {
  const countries = [...new Set(floors.flatMap((f) => (f.scope.kind === "country" ? [f.scope.country] : [])))];
  return [
    { mode: null, country: null },
    { mode: "remote", country: null },
    ...(["hybrid", "onsite"] as const).flatMap((mode) => [null, ...countries].map((country) => ({ mode, country }))),
  ];
}

function payLoosens(before: Rules["pay"], after: Rules["pay"]) {
  if (BELOW_FLOOR[after.belowFloor] > BELOW_FLOOR[before.belowFloor]) return true;
  const floors = [...before.floors, ...after.floors];
  const kinds = [...new Map(floors.map((f) => [`${f.currency} ${f.period}`, f])).values()];
  return kinds.some((kind) =>
    wheres(floors).some((where) => passBar(after, kind, where) < passBar(before, kind, where)),
  );
}

const gained = (before: readonly string[], after: readonly string[]) =>
  after.some((a) => !before.some((b) => sameEntry(a, b)));

// A wanted stack beside a refused one in the title turns a block into an ask.
const stackLoosens = (before: Rules["stack"], after: Rules["stack"]) =>
  gained(after.refused, before.refused) || gained(before.wanted, after.wanted);

function languagesLoosen(before: Rules["languages"], after: Rules["languages"]) {
  if (before.kind === "any") return false;
  return after.kind === "any" || after.languages.some((code) => !before.languages.includes(code));
}

/** "loosens" when any job the old rules blocked or asked about could pass the new ones: an avoid entry gone or a company status weakened, a title, place, employment type, wanted stack or posting language added, a refused stack gone, a lower pay bar for any currency and place (a floor lowered, added where none applied, or a stricter one dropped), longer letters, a writing permission or the apply mode made freer, another role at a company applied to without asking. Everything else, including no change, is "tightens". */
export function classifyRuleChange(before: Rules, after: Rules): Exclude<RuleChangeKind, "first"> {
  const loosens =
    avoidLoosens(before.avoid, after.avoid) ||
    targetsLoosen(before.targets, after.targets) ||
    placesLoosen(before.places, after.places) ||
    payLoosens(before.pay, after.pay) ||
    stackLoosens(before.stack, after.stack) ||
    languagesLoosen(before.languages, after.languages) ||
    PERMISSION[after.writing.coverLetters] > PERMISSION[before.writing.coverLetters] ||
    PERMISSION[after.writing.essayAnswers] > PERMISSION[before.writing.essayAnswers] ||
    after.writing.maxLetterWords > before.writing.maxLetterWords ||
    APPLY_MODE[after.applyMode] > APPLY_MODE[before.applyMode];
  return loosens ? "loosens" : "tightens";
}
