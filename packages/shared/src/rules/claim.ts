import type {
  ApplicationId,
  AskReason,
  BlockReason,
  CountryCode,
  DuplicateMatch,
  Employer,
  IsoDate,
  JobPay,
  JobPlace,
  JobSeen,
  NormalisedText,
  OtherRoleRule,
  PayFloor,
  ProfileFacts,
  ResolvedAsk,
  Rules,
  RuleVerdict,
  ScreeningId,
  SiteId,
  SiteJobId,
  Stage,
  TargetTitle,
  UtcDateTime,
  WarningSign,
  WorkMode,
} from "../domain.js";
import { matchAvoidList } from "./avoid.js";
import { employmentTypesIn } from "./employment.js";
import {
  isHiddenEmployer,
  leavesRoleOpen,
  normaliseCompany,
  normaliseTitle,
  roleWords,
  wholeTitle,
} from "./identity.js";
import { matchLanguages } from "./language.js";
import { remoteScopeFromText, residencyLocks } from "./places.js";
import { matchStack } from "./stack.js";
import { containsWholeWords, normaliseForMatch } from "./text.js";
import { warningSigns } from "./warning-signs.js";
import { yearsAsked } from "./years.js";

/** The target title whose name or one of whose wordings the job title contains as whole words. The brackets and tails count only when the first part names no role; "none" when no target fits. */
export function matchTargetTitle(
  titles: readonly TargetTitle[],
  jobTitle: string,
): { kind: "none" } | { kind: "matched"; target: TargetTitle } {
  const whole = roleWords(wholeTitle(jobTitle));
  const core = roleWords(normaliseTitle(jobTitle));
  // "Engineer - AI" is an AI Engineer: an open first part is also read after its tail.
  const read = (leavesRoleOpen(jobTitle) ? `${whole} ${core.split(" ").at(-1)}` : core) as NormalisedText;
  const target = titles.find((t) =>
    [t.name, ...t.wordings].some((wording) => {
      const asTyped = wholeTitle(wording);
      const tailed = asTyped !== normaliseTitle(wording);
      return containsWholeWords(tailed ? whole : read, roleWords(asTyped));
    }),
  );
  return target ? { kind: "matched", target } : { kind: "none" };
}

/** The one floor that applies to a job in this currency and period: the most specific scope wins (country + mode, then mode, then any). A monthly figure answers for a year and a yearly one for a month; "none" when no entry has that currency. Currencies and hours are never converted. */
export function pickPayFloor(
  floors: readonly PayFloor[],
  pay: Extract<JobPay, { kind: "stated" }>,
  place: JobPlace,
): { kind: "none" } | { kind: "floor"; floor: PayFloor } {
  const mode = place.kind === "remote" ? "remote" : place.kind === "in_person" ? place.mode : null;
  return floorFor(floors, pay, { mode, country: place.kind === "in_person" ? place.country : null });
}

const byPeriod = (f: PayFloor, period: PayFloor["period"]): PayFloor[] => {
  if (f.period === "month" && period === "year") return [{ ...f, period, floor: f.floor * 12, ask: f.ask * 12 }];
  if (f.period === "year" && period === "month")
    return [{ ...f, period, floor: Math.round(f.floor / 12), ask: Math.round(f.ask / 12) }];
  return [];
};

/** `pickPayFloor` by where the job is done: its work mode and country, null when the posting gives none. */
export function floorFor(
  floors: readonly PayFloor[],
  pay: Pick<PayFloor, "currency" | "period">,
  { mode, country }: { mode: WorkMode | null; country: CountryCode | null },
): { kind: "none" } | { kind: "floor"; floor: PayFloor } {
  const inCurrency = floors.filter((f) => f.currency === pay.currency);
  const exact = inCurrency.filter((f) => f.period === pay.period);
  const fits = exact.length ? exact : inCurrency.flatMap((f) => byPeriod(f, pay.period));
  const found =
    fits.find((f) => f.scope.kind === "country" && f.scope.country === country && f.scope.mode === mode) ??
    fits.find((f) => f.scope.kind === "mode" && f.scope.mode === mode) ??
    fits.find((f) => f.scope.kind === "any");
  return found ? { kind: "floor", floor: found } : { kind: "none" };
}

/** Whether the rules accept where the job is done: "yes", "no", or "unclear" when the posting does not say enough (remote with no stated scope against a country-limited rule, or an unclear place). */
export function placeAllowed(rules: Pick<Rules, "places">, place: JobPlace): "yes" | "no" | "unclear" {
  const { remote, inPerson } = rules.places;
  if (place.kind === "unclear") return "unclear";
  if (place.kind === "remote") {
    if (remote.kind === "not_wanted") return "no";
    if (remote.kind === "anywhere" || place.openTo.kind === "anywhere") return "yes";
    if (place.openTo.kind === "not_stated") return "unclear";
    return place.openTo.countries.some((c) => remote.countries.includes(c)) ? "yes" : "no";
  }
  const accepted = inPerson.find((p) => p.country === place.country && p.modes.includes(place.mode));
  if (!accepted) return "no";
  if (!accepted.cities.length) return "yes";
  const city = normaliseForMatch(place.city);
  if (!city) return "unclear";
  return accepted.cities.some((c) => containsWholeWords(city, normaliseForMatch(c))) ? "yes" : "no";
}

type Screen = { kind: "block"; reason: BlockReason } | { kind: "asks"; reasons: AskReason[] };
type Context = {
  rules: Rules;
  authorisedIn: readonly CountryCode[];
  job: JobSeen;
  today: IsoDate;
  /** The job's place, with a remote scope the posting left unstated read from its words. */
  place: JobPlace;
  placeFromWords: boolean;
};

const asks = (...reasons: AskReason[]): Screen => ({ kind: "asks", reasons });
const block = (reason: BlockReason): Screen => ({ kind: "block", reason });

function screenAvoid({ rules, job, today }: Context): Screen {
  const match = matchAvoidList(rules.avoid, job, today);
  if (match.company.kind === "listed")
    return block({ code: "company_status", company: match.company.name, status: match.company.status });
  const [hit] = match.clear;
  if (hit) return block({ code: "avoid_list", hit });
  return asks(...match.unclear.map((h): AskReason => ({ code: "field_unclear", hit: h })));
}

function screenTitle({ rules, job }: Context): Screen {
  if (matchTargetTitle(rules.targets.titles, job.title).kind === "matched") return asks();
  return asks({ code: "title_not_targeted", title: job.title });
}

function screenPlace({ rules, authorisedIn, job, place, placeFromWords }: Context): Screen {
  const reasons: AskReason[] = [];
  const allowed = placeAllowed(rules, place);
  // Scope words only settle a scope the posting left unstated; they never block on their own.
  if (allowed === "no" && !placeFromWords) return block({ code: "place", place: job.place });
  if (allowed !== "yes") reasons.push({ code: place.kind === "remote" ? "remote_scope_not_stated" : "place_unclear" });

  const stated = job.residency.kind === "requires" ? [{ ...job.residency, hedged: false }] : [];
  // Someone who looks for on-site jobs in a country has already settled how they would work there.
  const chosen = place.kind === "in_person" && allowed === "yes" ? place.country : null;
  const locks = [
    ...stated,
    ...[job.title, job.postingText, ...job.formQuestions]
      .flatMap(residencyLocks)
      .filter((lock) => !(lock.mild && chosen && lock.countries.includes(chosen))),
  ];
  const clear = new Set<CountryCode>();
  const unclear = new Set<CountryCode>();
  let unclearLock = false;
  for (const lock of locks) {
    const outside = lock.countries.length > 0 && !lock.countries.some((c) => authorisedIn.includes(c));
    if (outside && !lock.hedged) for (const c of lock.countries) clear.add(c);
    else if (outside || !lock.countries.length || lock.nationalsOnly) {
      unclearLock = true;
      for (const c of lock.countries) unclear.add(c);
    }
  }
  if (clear.size && rules.places.residencyLocked === "block") return block({ code: "residency", requires: [...clear] });
  if (clear.size || unclearLock)
    reasons.push({ code: "residency_locked", requires: [...new Set([...clear, ...unclear])].sort() });
  return asks(...reasons);
}

const NO_CASH = [
  "unpaid",
  "equity only",
  "equity based only",
  "no salary",
  "without salary",
  "commission only",
  "commission based only",
  "volunteer",
  "volunteering",
  "بدون راتب",
  "بدون اجر",
  "تطوعي",
  "تطوعيه",
].map(normaliseForMatch);

function screenPay({ rules, job, place }: Context): Screen {
  if (job.pay.kind === "not_stated") {
    const text = normaliseForMatch(`${job.title}\n${job.postingText}`);
    const phrase = NO_CASH.find((p) => containsWholeWords(text, p));
    return phrase ? asks({ code: "no_cash_pay", phrase }) : asks();
  }
  const { floors, belowFloor } = rules.pay;
  // No floor at all, or "apply" below it: pay never stops a job.
  if (!floors.length || belowFloor === "apply") return asks();
  const found = pickPayFloor(floors, job.pay, place);
  if (found.kind === "none")
    return asks({ code: "pay_currency_without_floor", currency: job.pay.currency, period: job.pay.period });
  if (job.pay.upTo >= found.floor.floor) return asks();
  const reason = { code: "pay_below_floor", stated: job.pay, floor: found.floor } as const;
  return belowFloor === "skip" ? block(reason) : asks(reason);
}

function screenStack({ rules, job }: Context): Screen {
  const match = matchStack(rules.stack, job);
  const [hit] = match.clear;
  if (hit) return block({ code: "stack_refused", hit });
  return asks(...match.unclear.map((h): AskReason => ({ code: "stack_unclear", hit: h })));
}

function screenLanguage({ rules, job }: Context): Screen {
  const match = matchLanguages(rules.languages, job);
  const [hit] = match.clear;
  if (hit) return block({ code: "language_required", ...hit });
  const reasons = match.unclear.map((h): AskReason => ({ code: "language_unclear", ...h }));
  if (match.written) reasons.push({ code: "posting_written_in", written: match.written });
  return asks(...reasons);
}

function screenYears({ rules, job }: Context): Screen {
  const { yearsAsk } = rules.targets;
  if (yearsAsk.kind === "apply_anyway") return asks();
  const all = yearsAsked([job.title, job.postingText, ...job.formQuestions].join("\n"));
  // The user can take the lowest of several levels, so only that one's years count beside the asks for everyone.
  const lowest = Math.min(...all.filter((f) => f.level).map((f) => f.asked));
  const found = all.filter((f) => !f.level || f.asked === lowest);
  const most = (hedged: boolean) => Math.max(0, ...found.filter((f) => f.hedged === hedged).map((f) => f.asked));
  if (most(false) > yearsAsk.years)
    return block({ code: "years_above_limit", asked: most(false), limit: yearsAsk.years });
  if (most(true) > yearsAsk.years)
    return asks({ code: "years_ask_above_limit", asked: most(true), limit: yearsAsk.years });
  return asks();
}

function screenEmployment({ rules, job }: Context): Screen {
  const stated = job.employment.kind === "stated" ? job.employment.types : employmentTypesIn(job);
  if (!stated.length || stated.some((type) => rules.targets.employmentTypes.includes(type))) return asks();
  return asks({ code: "employment_type_mismatch", stated: [...stated] });
}

function screenSigns({ job }: Context): Screen {
  const signs = warningSigns([job.title, job.postingText, ...job.formQuestions].join("\n"));
  return signs.length ? asks({ code: "data_collection_signs", signs }) : asks();
}

const SCREENS = [
  screenAvoid,
  screenTitle,
  screenEmployment,
  screenPlace,
  screenPay,
  screenStack,
  screenLanguage,
  screenYears,
  screenSigns,
];

/** Key order ignored, so a reason read back from the database equals the one the gate builds. */
const reasonKey = (value: unknown): string =>
  JSON.stringify(value, (_, v) =>
    v && typeof v === "object" && !Array.isArray(v)
      ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1)))
      : v,
  );

/** One ask per avoid entry, refused stack or language: the matchers list the strongest place first, and that one is kept. */
const askKey = (reason: AskReason): string => {
  if (reason.code === "field_unclear") return reasonKey([reason.code, reason.hit.list, reason.hit.entry]);
  if (reason.code === "stack_unclear") return reasonKey([reason.code, reason.hit.entry]);
  if (reason.code === "language_unclear") return reasonKey([reason.code, reason.language]);
  return reasonKey(reason);
};

/** The rules' own asks first, substring hits on the stack and avoid lists last, so the noisiest come after what matters. */
const ASK_ORDER: Record<AskReason["code"], number> = {
  possible_duplicate: 0,
  same_company_other_role: 0,
  left_for_user: 0,
  data_collection_signs: 1,
  residency_locked: 1,
  place_unclear: 2,
  remote_scope_not_stated: 2,
  pay_below_floor: 3,
  pay_currency_without_floor: 3,
  no_cash_pay: 3,
  years_ask_above_limit: 4,
  title_not_targeted: 5,
  employment_type_mismatch: 5,
  language_unclear: 6,
  posting_written_in: 6,
  stack_unclear: 7,
  field_unclear: 8,
};

/**
 * Screens one job against one rules version, in a fixed order: avoid list and company status,
 * title, employment type, place and residency, pay, stack, language, years asked, then apply mode. The first clear
 * break returns `blocked`; otherwise every unclear point is collected into `ask`, one per rule entry
 * and never cut (`ASK_REASONS_MAX` holds the worst case); otherwise `pass`. Deterministic: the same
 * rules, facts, job and day always give the same verdict, and posting text is only matched, never obeyed.
 */
export function checkRules(
  rules: Rules,
  facts: Pick<ProfileFacts, "workRights" | "skills">,
  job: JobSeen,
  today: IsoDate,
): RuleVerdict {
  let place = job.place;
  let placeFromWords = false;
  if (place.kind === "remote" && place.openTo.kind === "not_stated") {
    const openTo = remoteScopeFromText(`${job.title}\n${job.postingText}`);
    if (openTo.kind !== "not_stated") {
      place = { kind: "remote", openTo };
      placeFromWords = true;
    }
  }
  const context: Context = { rules, authorisedIn: facts.workRights.authorisedIn, job, today, place, placeFromWords };
  const reasons = new Map<string, AskReason>();
  for (const screen of SCREENS) {
    const result = screen(context);
    if (result.kind === "block") return { verdict: "blocked", reason: result.reason };
    for (const reason of result.reasons) if (!reasons.has(askKey(reason))) reasons.set(askKey(reason), reason);
  }
  if (rules.applyMode === "shortlist_only") return { verdict: "blocked", reason: { code: "shortlist_only" } };
  const asked = [...reasons.values()].sort((a, b) => ASK_ORDER[a.code] - ASK_ORDER[b.code]);
  return asked.length ? { verdict: "ask", reasons: asked } : { verdict: "pass" };
}

export type ExistingApplication = {
  id: ApplicationId;
  company: string;
  companyNorm: NormalisedText;
  employerHidden: boolean;
  title: string;
  titleNorm: NormalisedText;
  stage: Stage;
  since: UtcDateTime;
  keys: { siteId: SiteId; siteJobId: SiteJobId }[];
  urlNorms: string[];
};

export type DuplicateVerdict =
  | { kind: "none" }
  /** The same job by site job id or URL, already claimed or applied: blocks. */
  | { kind: "same_job"; matchedBy: "site_job_id" | "url"; existing: DuplicateMatch }
  /** The same normalised company and title with no shared id or URL (another site, a region copy, a repost): asks. */
  | { kind: "possible"; existing: DuplicateMatch }
  /** Same company, a different title: asks once per company in a round, unless the user's rule is to apply. */
  | { kind: "same_company_other_role"; company: NormalisedText; existing: DuplicateMatch[] };

type JobKeys = { keys: readonly { siteId: SiteId; siteJobId: SiteJobId }[]; urlNorms: readonly string[] };

const sharesId = (job: JobKeys, row: ExistingApplication) =>
  row.keys.some((k) => job.keys.some((j) => j.siteId === k.siteId && j.siteJobId === k.siteJobId));
const sharesUrl = (job: JobKeys, row: ExistingApplication) => row.urlNorms.some((u) => job.urlNorms.includes(u));

/** Every `saved` row holding one of this job's site job ids or URLs: a claim takes them over as one row. */
export function savedRowsFor(job: JobKeys, existing: readonly ExistingApplication[]): ApplicationId[] {
  return existing
    .filter((row) => row.stage === "saved" && (sharesId(job, row) || sharesUrl(job, row)))
    .map((row) => row.id);
}

/** Classifies one job against the applications past `saved` that share a key, URL or normalised company with it; `saved` rows are never duplicates and never hide one. Id and URL matches come first; a hidden employer on either side never matches by company and title. */
export function classifyDuplicate(
  job: JobKeys & { employer: Employer; title: string },
  existing: readonly ExistingApplication[],
): DuplicateVerdict {
  const asMatch = (row: ExistingApplication): DuplicateMatch => ({
    applicationId: row.id,
    company: row.company,
    title: row.title,
    stage: row.stage as DuplicateMatch["stage"],
    since: row.since,
  });
  const sent = existing.filter((row) => row.stage !== "saved");

  const byId = sent.find((row) => sharesId(job, row));
  if (byId) return { kind: "same_job", matchedBy: "site_job_id", existing: asMatch(byId) };
  const byUrl = sent.find((row) => sharesUrl(job, row));
  if (byUrl) return { kind: "same_job", matchedBy: "url", existing: asMatch(byUrl) };

  if (job.employer.kind === "hidden" || isHiddenEmployer(job.employer.name)) return { kind: "none" };
  const company = normaliseCompany(job.employer.name);
  const title = normaliseTitle(job.title);
  const sameCompany = sent.filter((row) => !row.employerHidden && row.companyNorm === company);
  // "Engineer - AI" and "Engineer - Web Development" share only the word that names no role.
  const open = leavesRoleOpen(job.title);
  const sameRole = sameCompany.find(
    (row) => row.titleNorm === title && (!open || wholeTitle(row.title) === wholeTitle(job.title)),
  );
  if (sameRole) return { kind: "possible", existing: asMatch(sameRole) };
  if (sameCompany.length)
    return { kind: "same_company_other_role", company, existing: sameCompany.slice(0, 10).map(asMatch) };
  return { kind: "none" };
}

export type ClaimDecision =
  | {
      kind: "claim";
      /** The cited asks that passed a reason; the claim writes its id into their `resolved_by`. */
      usedAsks: ScreeningId[];
    }
  | { kind: "blocked"; reason: BlockReason }
  | { kind: "ask"; reasons: AskReason[] };

/** An ask a claim earlier in this round passed, with the company of the job it was about. */
export type PassedAsk = { company: string; reasons: readonly AskReason[] };

/** Joins the duplicate verdict, the rule verdict and the site's cap into the gate's answer: any block wins, and no resolved ask lifts one; else every ask reason not deep-equal to a reason in a resolved ask is asked again; else it claims, naming the resolved asks it used. `resolved` holds only asks the caller already proved are open and for this job. Another role at a company is never asked when `otherRoleAtCompany` is `apply`, and otherwise once per round: a `same_company_other_role` reason passed earlier in the round at the same normalised company covers it. */
export function decideClaim(input: {
  duplicate: DuplicateVerdict;
  rules: RuleVerdict;
  cap: { kind: "under" } | { kind: "reached"; reason: Extract<BlockReason, { code: "daily_cap" }> };
  resolved: readonly ResolvedAsk[];
  passedInRound: readonly PassedAsk[];
  otherRoleAtCompany: OtherRoleRule;
  /** The saved row of this job that a claim of this round handed to the user. */
  leftForUser?: ApplicationId | undefined;
  /** What earlier postings of this company were asked about: the user's yes, once given, holds for the company. */
  companyWarning?: { accepted: boolean; signs: WarningSign[] } | undefined;
  /** The AI read the posting and says why the job fits though its title is not a target. */
  titleFits?: boolean;
}): ClaimDecision {
  const { duplicate, rules, cap, resolved, passedInRound, otherRoleAtCompany, leftForUser, companyWarning, titleFits } =
    input;
  if (duplicate.kind === "same_job") {
    const { matchedBy, existing } = duplicate;
    const code = existing.stage === "submitting" ? "submitted_unconfirmed" : "already_applied";
    return { kind: "blocked", reason: { code, matchedBy, existing } };
  }
  if (rules.verdict === "blocked") return { kind: "blocked", reason: rules.reason };
  if (cap.kind === "reached") return { kind: "blocked", reason: cap.reason };

  const companyPassed =
    duplicate.kind === "same_company_other_role" &&
    passedInRound.some(
      (ask) =>
        normaliseCompany(ask.company) === duplicate.company &&
        ask.reasons.some((r) => r.code === "same_company_other_role"),
    );
  // The user's yes to one job paid in a currency without a floor holds for that currency until the round ends.
  const currencyPassed = (currency: string) =>
    passedInRound.some((ask) =>
      ask.reasons.some((r) => r.code === "pay_currency_without_floor" && r.currency === currency),
    );
  const asked: AskReason[] = [
    ...(leftForUser ? [{ code: "left_for_user" as const, applicationId: leftForUser }] : []),
    ...(duplicate.kind === "possible" ? [{ code: "possible_duplicate" as const, existing: duplicate.existing }] : []),
    ...(duplicate.kind === "same_company_other_role" && otherRoleAtCompany === "ask" && !companyPassed
      ? [{ code: "same_company_other_role" as const, existing: duplicate.existing }]
      : []),
    ...(rules.verdict === "ask" ? rules.reasons : []).filter(
      (r) =>
        !(titleFits && r.code === "title_not_targeted") &&
        !(companyWarning?.accepted && r.code === "data_collection_signs") &&
        !(r.code === "pay_currency_without_floor" && currencyPassed(r.currency)),
    ),
  ];
  // Another post of a company already warned about, with none of the wording itself.
  if (companyWarning && !companyWarning.accepted && !asked.some((r) => r.code === "data_collection_signs"))
    asked.push({ code: "data_collection_signs", signs: companyWarning.signs });
  const passed = (reason: AskReason, ask: ResolvedAsk) => ask.reasons.some((r) => reasonKey(r) === reasonKey(reason));
  const open = asked.filter((reason) => !resolved.some((ask) => passed(reason, ask)));
  if (open.length) return { kind: "ask", reasons: open };
  return {
    kind: "claim",
    usedAsks: resolved.filter((ask) => asked.some((reason) => passed(reason, ask))).map((ask) => ask.screeningId),
  };
}
