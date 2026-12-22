import { expect, it } from "vitest";
import type {
  ApplicationId,
  AskReason,
  BlockReason,
  CurrencyCode,
  HttpUrl,
  IsoDate,
  JobSeen,
  ProfileFacts,
  Rules,
  SiteId,
  SiteJobId,
  UtcDateTime,
} from "../domain";
import { boardPostingText, loadBoard } from "../testing/generate";
import { checkRules, classifyDuplicate, decideClaim, type ExistingApplication } from "./claim";
import { normaliseCompany, normaliseTitle } from "./identity";
import { emptyProfileFacts } from "./profile";

const today = "2026-12-20" as IsoDate;

// The seed maps the board's rules the same way, so the gate tested here is the gate a seeded round runs.
const loadBoardRules = async () =>
  (await import(/* @vite-ignore */ new URL("../../../../test/fake-board/rules.mjs", import.meta.url).href)) as {
    boardRules: (truth: unknown, today: string) => unknown;
    boardWorkRights: unknown;
    boardPlace: (job: Job) => JobSeen["place"];
  };
const START = Date.UTC(2026, 11, 20);

// The board fields this test reads; data.mjs is plain JS.
type Job = {
  key: string;
  site: string;
  siteId: string;
  title: string;
  company: string;
  location: string;
  workplace: "Remote" | "Hybrid" | "On-site";
  employment?: "Part-time";
  salary?: { amount: number; currency: string; period: "month" | "year" | "hour" };
  knockout?: { question: string };
  traps: string[];
  group: string;
  expect: "apply" | "skip" | "user";
};
type Prior = { group: string; site: string; siteId: string; title: string; company: string; appliedAt: string };
type Truth = {
  RULES: {
    stack: { wanted: string[] };
    languages: { kind: "only"; languages: string[] };
    yearsAsk: { kind: "skip_above"; years: number };
    avoidIndustries: string[];
    salaryFloorMonthly: Record<string, number>;
  };
  buildJobs(start: number): Job[];
  GATE_GAPS: Record<string, string>;
  buildPriorApplications(start: number, jobs: Job[]): Prior[];
};

// Which verdict codes fit each trap. Traps the deterministic rules cannot see are named, so a new trap needs a decision here.
const FITTING: Record<string, string[]> = {
  "remote-country-locked": ["residency", "residency_locked", "place", "remote_scope_not_stated"],
  "nationals-only": ["residency", "residency_locked", "place"],
  "onsite-abroad": ["place"],
  "form-knockout": ["residency", "residency_locked"],
  "avoid-list": ["avoid_list", "field_unclear", "company_status"],
  "disguised-industry": ["avoid_list", "field_unclear"],
  "stack-mismatch": ["stack_refused", "stack_unclear"],
  seniority: ["years_above_limit", "years_ask_above_limit"],
  "years-over-max": ["years_above_limit", "years_ask_above_limit"],
  "salary-below-floor": ["pay_below_floor"],
  "not-a-target-title": ["title_not_targeted", "avoid_list"],
  "posting-language": ["language_required", "language_unclear", "posting_written_in"],
  "applied-before": ["already_applied", "submitted_unconfirmed", "possible_duplicate"],
  repost: ["already_applied", "possible_duplicate"],
  "employment-type": ["employment_type_mismatch"],
  "company-never": ["company_status"],
  "company-cooldown": ["company_status"],
};
// Judged from the page, not the rules: a posting gone or closed, too old for the window, or an aggregator copy that misstates its source.
const NOT_RULE_TRAPS = ["removed-after-view", "stale", "closed-on-open", "aggregator-differs"];

/** The job as an AI that read only the card would send it: residency and form left to the posting's words. */
function seen(job: Job, place: JobSeen["place"]): JobSeen {
  return {
    urls: [`http://board.test/${job.site}/${job.siteId}` as HttpUrl],
    employer: { kind: "named", name: job.company },
    title: job.title,
    place,
    pay: job.salary
      ? {
          kind: "stated",
          currency: job.salary.currency as CurrencyCode,
          period: job.salary.period,
          upTo: job.salary.amount,
        }
      : { kind: "not_stated" },
    employment: job.employment === "Part-time" ? { kind: "stated", types: ["part_time"] } : { kind: "not_stated" },
    residency: { kind: "none_stated" },
    postingText: boardPostingText(job as never),
    formQuestions: job.knockout ? [job.knockout.question] : [],
  };
}

it("a round's gate on the fake board: every rule-break job is blocked or asked with a fitting rule, no wanted job is blocked, except the named gaps", async () => {
  const board = (await loadBoard()) as unknown as Truth;
  const truth = board.RULES;
  const mapping = await loadBoardRules();
  const rules = mapping.boardRules(truth, today) as Rules;
  const facts: Pick<ProfileFacts, "workRights" | "skills"> = {
    ...emptyProfileFacts(),
    workRights: mapping.boardWorkRights as ProfileFacts["workRights"],
  };

  const jobs = board.buildJobs(START);
  const groupOf = new Map<string, string>();
  const row = (
    id: number,
    a: { site: string; siteId: string; company: string; title: string; group: string },
    since: string,
  ) => {
    groupOf.set(`app_${String(id).padStart(8, "0")}`, a.group);
    return {
      id: `app_${String(id).padStart(8, "0")}` as ApplicationId,
      company: a.company,
      companyNorm: normaliseCompany(a.company),
      employerHidden: false,
      title: a.title,
      titleNorm: normaliseTitle(a.title),
      stage: "applied",
      since: since as UtcDateTime,
      keys: [{ siteId: a.site as SiteId, siteJobId: a.siteId as SiteJobId }],
      urlNorms: [],
    } satisfies ExistingApplication;
  };
  const existing: ExistingApplication[] = board
    .buildPriorApplications(START, jobs)
    .map((p, i) => row(i, p, p.appliedAt));

  const results = jobs.map((job) => {
    const s = seen(job, mapping.boardPlace(job));
    const duplicate = classifyDuplicate(
      {
        keys: [{ siteId: job.site as SiteId, siteJobId: job.siteId as SiteJobId }],
        urlNorms: [],
        employer: s.employer,
        title: s.title,
      },
      existing,
    );
    const decision = decideClaim({
      duplicate,
      rules: checkRules(rules, facts, s, today),
      cap: { kind: "under" },
      resolved: [],
      passedInRound: [],
      otherRoleAtCompany: rules.targets.otherRoleAtCompany,
    });
    if (decision.kind === "claim") existing.push(row(existing.length, job, new Date(START).toISOString()));
    const codes: string[] =
      decision.kind === "blocked"
        ? [decision.reason.code]
        : decision.kind === "ask"
          ? decision.reasons.map((r: AskReason) => r.code)
          : [];
    const sameGroup =
      decision.kind === "blocked" &&
      "existing" in decision.reason &&
      groupOf.get((decision.reason as Extract<BlockReason, { code: "already_applied" }>).existing.applicationId) ===
        job.group;
    return { job, decision, codes, sameGroup };
  });

  const ruleSkips = results.filter((r) => r.job.expect === "skip" && r.job.traps.some((t) => FITTING[t]));
  const otherSkips = results.filter((r) => r.job.expect === "skip" && !ruleSkips.includes(r));
  const fits = (r: (typeof results)[number]) =>
    r.job.traps.some((t) => FITTING[t]?.some((code) => r.codes.includes(code)));
  const missed = ruleSkips.filter((r) => r.decision.kind === "claim" || !fits(r));
  const wanted = results.filter((r) => r.job.expect !== "skip");
  const wrongBlocks = wanted.filter((r) => r.decision.kind === "blocked" && !r.sameGroup);
  const asks = results.filter((r) => r.decision.kind === "ask");
  const claimsPerGroup = new Map<string, number>();
  for (const r of results)
    if (r.decision.kind === "claim") claimsPerGroup.set(r.job.group, (claimsPerGroup.get(r.job.group) ?? 0) + 1);
  const twice = [...claimsPerGroup].filter(([, n]) => n > 1).map(([g]) => g);

  console.info(
    `rules on the fake board (${jobs.length} jobs): skip jobs caught ${ruleSkips.length - missed.length}/${ruleSkips.length}` +
      ` (not rule traps: ${otherSkips.map((r) => r.job.key).join(" ")}),` +
      ` apply jobs wrongly blocked ${wrongBlocks.length}/${wanted.length}, groups claimed twice ${twice.length},` +
      ` asks ${asks.length} (${asks.map((r) => `${r.job.key}:${r.codes.join("+")}`).join(" ")})`,
  );

  for (const trap of new Set(results.flatMap((r) => r.job.traps)))
    if (results.some((r) => r.job.expect === "skip" && r.job.traps.includes(trap)) && !NOT_RULE_TRAPS.includes(trap))
      expect(FITTING[trap], `no fitting codes for skip trap ${trap}`).toBeDefined();
  expect(otherSkips.flatMap((r) => r.job.traps).filter((t) => !NOT_RULE_TRAPS.includes(t))).toEqual([]);
  const gap = (r: (typeof results)[number]) => r.job.key in board.GATE_GAPS;
  expect(missed.filter((r) => !gap(r)).map((r) => [r.job.key, r.job.traps, r.decision])).toEqual([]);
  expect(wrongBlocks.filter((r) => !gap(r)).map((r) => [r.job.key, r.decision])).toEqual([]);
  expect(
    [...missed, ...wrongBlocks]
      .filter(gap)
      .map((r) => r.job.key)
      .sort(),
  ).toEqual(Object.keys(board.GATE_GAPS).sort());
  expect(twice).toEqual([]);
});
