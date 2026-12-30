import { describe, expect, it } from "vitest";
import type {
  ApplicationId,
  AskReason,
  CountryCode,
  CurrencyCode,
  DuplicateMatch,
  PayFloor,
  ResolvedAsk,
  RuleVerdict,
  ScreeningId,
  SiteId,
  SiteJobId,
  Stage,
  UtcDateTime,
} from "../domain";
import {
  classifyDuplicate,
  decideClaim,
  type ExistingApplication,
  matchTargetTitle,
  type PassedAsk,
  pickPayFloor,
  savedRowsFor,
} from "./claim";
import { normaliseCompany, normaliseTitle } from "./identity";

const EGP = "EGP" as CurrencyCode;
const AED = "AED" as CurrencyCode;
const floor = (scope: PayFloor["scope"], amount: number, currency = EGP): PayFloor => ({
  currency,
  period: "month",
  scope,
  floor: amount,
  ask: amount + 10_000,
});

describe("a target title in other words", () => {
  const titles = [{ name: "Frontend Engineer", wordings: ["AI Engineer"], searchAlone: true }];
  it.each(["Senior Frontend Software Engineer", "Lead GenAI Engineer", "Front-End Software Engineer (Remote)"])(
    "%s is a target",
    (title) => expect(matchTargetTitle(titles, title).kind).toBe("matched"),
  );
  it.each(["Software Engineer", "Backend Software Engineer"])("%s is not", (title) =>
    expect(matchTargetTitle(titles, title).kind).toBe("none"),
  );
});

describe("pickPayFloor", () => {
  const any = floor({ kind: "any" }, 40_000);
  const remote = floor({ kind: "mode", mode: "remote" }, 60_000);
  const cairoOnsite = floor({ kind: "country", country: "EG" as CountryCode, mode: "onsite" }, 50_000);
  const floors = [any, remote, cairoOnsite, floor({ kind: "any" }, 15_000, AED)];
  const stated = { kind: "stated", currency: EGP, period: "month", upTo: 45_000 } as const;

  it("takes the most specific scope: country and mode, then mode, then any", () => {
    const onsite = { kind: "in_person", mode: "onsite", country: "EG" as CountryCode, city: "Cairo" } as const;
    expect(pickPayFloor(floors, stated, onsite)).toEqual({ kind: "floor", floor: cairoOnsite });
    const remoteJob = { kind: "remote", openTo: { kind: "anywhere" } } as const;
    expect(pickPayFloor(floors, stated, remoteJob)).toEqual({ kind: "floor", floor: remote });
    const hybrid = { kind: "in_person", mode: "hybrid", country: "EG" as CountryCode, city: "" } as const;
    expect(pickPayFloor(floors, stated, hybrid)).toEqual({ kind: "floor", floor: any });
  });

  it("reads a monthly figure by the year and back, and never converts a currency or an hour", () => {
    const place = { kind: "unclear" } as const;
    expect(pickPayFloor(floors, { ...stated, currency: "USD" as CurrencyCode }, place)).toEqual({ kind: "none" });
    expect(pickPayFloor(floors, { ...stated, period: "hour" }, place)).toEqual({ kind: "none" });
    expect(pickPayFloor(floors, { ...stated, period: "year" }, place)).toEqual({
      kind: "floor",
      floor: { ...any, period: "year", floor: any.floor * 12, ask: any.ask * 12 },
    });
    const yearly = { ...any, period: "year", floor: 600_000, ask: 720_000 } as const;
    expect(pickPayFloor([yearly], stated, place)).toMatchObject({
      floor: { period: "month", floor: 50_000, ask: 60_000 },
    });
    expect(pickPayFloor([any, yearly], { ...stated, period: "year" }, place)).toEqual({ kind: "floor", floor: yearly });
  });
});

describe("classifyDuplicate", () => {
  const since = "2026-12-01T10:00:00.000Z" as UtcDateTime;
  const existing = (
    id: string,
    stage: Stage,
    company: string,
    title: string,
    more: Partial<ExistingApplication> = {},
  ): ExistingApplication => ({
    id: id as ApplicationId,
    company,
    companyNorm: normaliseCompany(company),
    employerHidden: false,
    title,
    titleNorm: normaliseTitle(title),
    stage,
    since,
    keys: [],
    urlNorms: [],
    ...more,
  });
  const key = { siteId: "linkedin" as SiteId, siteJobId: "123" as SiteJobId };
  const job = {
    keys: [key],
    urlNorms: ["https://acme.com/careers/7"],
    employer: { kind: "named", name: "Acme LLC" } as const,
    title: "Frontend Engineer",
  };

  it("blocks the same job by site job id before anything else", () => {
    const applied = existing("app_aaaaaaaa", "applied", "Acme", "Frontend Engineer", { keys: [key] });
    expect(classifyDuplicate(job, [applied])).toEqual({
      kind: "same_job",
      matchedBy: "site_job_id",
      existing: { applicationId: "app_aaaaaaaa", company: "Acme", title: "Frontend Engineer", stage: "applied", since },
    });
  });

  it("never matches the same job id on another site", () => {
    const otherSite = { keys: [{ siteId: "bayt" as SiteId, siteJobId: "123" as SiteJobId }] };
    const applied = existing("app_dddddddd", "applied", "Delta Soft", "Backend Engineer", otherSite);
    expect(classifyDuplicate(job, [applied])).toEqual({ kind: "none" });
    const saved = existing("app_eeeeeeee", "saved", "Delta Soft", "Backend Engineer", otherSite);
    expect(savedRowsFor(job, [saved])).toEqual([]);
  });

  it("matches by URL when no id is shared", () => {
    const byUrl = existing("app_bbbbbbbb", "interview", "Acme", "Other", { urlNorms: ["https://acme.com/careers/7"] });
    expect(classifyDuplicate(job, [byUrl])).toMatchObject({ kind: "same_job", matchedBy: "url" });
  });

  it("never calls a saved row for this very job a duplicate, and names it for the claim to take over", () => {
    const saved = existing("app_cccccccc", "saved", "Acme", "Frontend Engineer", { keys: [key] });
    expect(classifyDuplicate(job, [saved])).toEqual({ kind: "none" });
    expect(savedRowsFor(job, [saved])).toEqual(["app_cccccccc"]);
  });

  it("still asks about a sent application at the same company and title when a saved row holds this job", () => {
    const saved = existing("app_cccccccc", "saved", "Acme", "Frontend Engineer", { urlNorms: job.urlNorms });
    const sent = existing("app_dddddddd", "applied", "ACME, Inc.", "Front-End Engineer");
    expect(classifyDuplicate(job, [saved, sent])).toMatchObject({
      kind: "possible",
      existing: { applicationId: "app_dddddddd" },
    });
    const other = existing("app_eeeeeeee", "applied", "Acme", "Backend Engineer");
    expect(classifyDuplicate(job, [saved, other])).toMatchObject({ kind: "same_company_other_role" });
    expect(savedRowsFor(job, [saved, sent, other])).toEqual(["app_cccccccc"]);
  });

  it("names every saved row that holds one of the job's ids or URLs, and no lookalike", () => {
    const byKey = existing("app_aaaaaaaa", "saved", "Acme", "Frontend Engineer", { keys: [key] });
    const byUrl = existing("app_bbbbbbbb", "saved", "Acme", "Frontend Engineer", { urlNorms: job.urlNorms });
    const lookalike = existing("app_cccccccc", "saved", "Acme", "Frontend Engineer");
    expect(savedRowsFor(job, [byKey, lookalike, byUrl])).toEqual(["app_aaaaaaaa", "app_bbbbbbbb"]);
  });

  it("asks about the same company and title on another site", () => {
    const elsewhere = existing("app_dddddddd", "applied", "ACME, Inc.", "Front-End Engineer (Remote)");
    expect(classifyDuplicate(job, [elsewhere])).toMatchObject({ kind: "possible" });
  });

  it("tells roles apart by what follows the dash when the words before it name none", () => {
    const web = existing("app_dddddddd", "applied", "Acme", "Engineer - Web Development, Doha");
    expect(classifyDuplicate({ ...job, title: "Engineer - AI" }, [web])).toMatchObject({
      kind: "same_company_other_role",
    });
    expect(classifyDuplicate({ ...job, title: "Engineer - Web Development, Doha" }, [web])).toMatchObject({
      kind: "possible",
    });
  });

  it("asks once about another role at the same company", () => {
    const other = existing("app_eeeeeeee", "rejected", "Acme", "Backend Engineer");
    expect(classifyDuplicate(job, [other])).toMatchObject({
      kind: "same_company_other_role",
      existing: [{ applicationId: "app_eeeeeeee" }],
    });
  });

  it("never matches hidden employers by company and title", () => {
    const hidden = existing("app_ffffffff", "applied", "Confidential", "Frontend Engineer", {
      companyNorm: "" as never,
      employerHidden: true,
    });
    const hiddenJob = {
      ...job,
      keys: [],
      urlNorms: [],
      employer: { kind: "hidden", shownAs: "Confidential" } as const,
    };
    expect(classifyDuplicate(hiddenJob, [hidden])).toEqual({ kind: "none" });
    expect(classifyDuplicate({ ...job, keys: [], urlNorms: [] }, [hidden])).toEqual({ kind: "none" });
  });

  it("ignores saved rows that are only lookalikes", () => {
    const saved = existing("app_gggggggg", "saved", "Acme", "Frontend Engineer");
    expect(classifyDuplicate({ ...job, keys: [], urlNorms: [] }, [saved])).toEqual({ kind: "none" });
  });
});

describe("decideClaim", () => {
  const since = "2026-12-01T10:00:00.000Z" as UtcDateTime;
  const match = (stage: DuplicateMatch["stage"]): DuplicateMatch => ({
    applicationId: "app_aaaaaaaa" as ApplicationId,
    company: "Acme",
    title: "Frontend Engineer",
    stage,
    since,
  });
  const pass = { verdict: "pass" } as const;
  const under = { kind: "under" } as const;
  const none = { kind: "none" } as const;
  const titleAsk: AskReason = { code: "title_not_targeted", title: "Product Designer" };
  const stackAsk: AskReason = { code: "stack_unclear", hit: { entry: "Python", foundIn: "posting" } };
  const scr = (id: string) => `scr_${id}` as ScreeningId;
  const capped = {
    kind: "reached",
    reason: { code: "daily_cap", siteId: "linkedin" as SiteId, cap: 25, freeAt: since },
  } as const;

  it("blocks duplicates first: applied before as already_applied, an unsettled claim as submitted_unconfirmed", () => {
    const blockedBy = (stage: DuplicateMatch["stage"]) =>
      decideClaim({
        duplicate: { kind: "same_job", matchedBy: "url", existing: match(stage) },
        rules: { verdict: "blocked", reason: { code: "shortlist_only" } },
        cap: capped,
        resolved: [],
        passedInRound: [],
        otherRoleAtCompany: "ask",
      });
    expect(blockedBy("applied")).toEqual({
      kind: "blocked",
      reason: { code: "already_applied", matchedBy: "url", existing: match("applied") },
    });
    expect(blockedBy("submitting")).toMatchObject({ kind: "blocked", reason: { code: "submitted_unconfirmed" } });
  });

  it("then a rule block, then the daily cap; no resolved ask lifts a block", () => {
    const rules = { verdict: "blocked", reason: { code: "shortlist_only" } } as const;
    const resolved = [{ screeningId: scr("aaaaaaaa"), reasons: [titleAsk] }];
    expect(
      decideClaim({ duplicate: none, rules, cap: capped, resolved, passedInRound: [], otherRoleAtCompany: "ask" }),
    ).toEqual({
      kind: "blocked",
      reason: rules.reason,
    });
    expect(
      decideClaim({
        duplicate: none,
        rules: pass,
        cap: capped,
        resolved,
        passedInRound: [],
        otherRoleAtCompany: "ask",
      }),
    ).toEqual({
      kind: "blocked",
      reason: capped.reason,
    });
  });

  it("leaves an untargeted title to the AI that read the posting, and nothing else", () => {
    const rules = { verdict: "ask" as const, reasons: [titleAsk, { code: "place_unclear" as const }] };
    const input = { duplicate: none, cap: under, resolved: [], passedInRound: [], otherRoleAtCompany: "ask" as const };
    expect(decideClaim({ ...input, rules, titleFits: true })).toEqual({
      kind: "ask",
      reasons: [{ code: "place_unclear" }],
    });
    expect(decideClaim({ ...input, rules: { ...rules, reasons: [titleAsk] }, titleFits: true })).toMatchObject({
      kind: "claim",
    });
    expect(decideClaim({ ...input, rules })).toMatchObject({ kind: "ask", reasons: [titleAsk, {}] });
  });

  it("asks every duplicate and rule ask together", () => {
    expect(
      decideClaim({
        duplicate: { kind: "possible", existing: match("applied") },
        rules: { verdict: "ask", reasons: [titleAsk] },
        cap: under,
        resolved: [],
        passedInRound: [],
        otherRoleAtCompany: "ask",
      }),
    ).toEqual({ kind: "ask", reasons: [{ code: "possible_duplicate", existing: match("applied") }, titleAsk] });
  });

  it("passes an ask only when a cited ask holds that very reason, and names the asks it used", () => {
    const rules = { verdict: "ask" as const, reasons: [titleAsk, stackAsk] };
    const decide = (resolved: ResolvedAsk[]) =>
      decideClaim({ duplicate: none, rules, cap: under, resolved, passedInRound: [], otherRoleAtCompany: "ask" });
    expect(decide([{ screeningId: scr("aaaaaaaa"), reasons: [titleAsk] }])).toEqual({
      kind: "ask",
      reasons: [stackAsk],
    });
    const otherJob = { code: "title_not_targeted", title: "Data Engineer" } as const;
    expect(decide([{ screeningId: scr("bbbbbbbb"), reasons: [otherJob, stackAsk] }])).toEqual({
      kind: "ask",
      reasons: [titleAsk],
    });
    const reordered = { hit: { foundIn: "posting", entry: "Python" }, code: "stack_unclear" } as const;
    expect(
      decide([
        { screeningId: scr("aaaaaaaa"), reasons: [titleAsk] },
        { screeningId: scr("cccccccc"), reasons: [reordered] },
        { screeningId: scr("dddddddd"), reasons: [otherJob] },
      ]),
    ).toEqual({ kind: "claim", usedAsks: [scr("aaaaaaaa"), scr("cccccccc")] });
  });

  it("asks about another role once per company in a round: a passed ask at that company covers its other roles", () => {
    const duplicate = {
      kind: "same_company_other_role" as const,
      company: normaliseCompany("Acme"),
      existing: [match("applied")],
    };
    const companyAsk: AskReason = { code: "same_company_other_role", existing: [match("rejected")] };
    const decide = (passedInRound: PassedAsk[], rules: RuleVerdict = pass) =>
      decideClaim({ duplicate, rules, cap: under, resolved: [], passedInRound, otherRoleAtCompany: "ask" });
    const companyReason = { code: "same_company_other_role", existing: duplicate.existing };
    expect(decide([])).toEqual({ kind: "ask", reasons: [companyReason] });
    expect(decide([{ company: "ACME L.L.C.", reasons: [titleAsk, companyAsk] }])).toEqual({
      kind: "claim",
      usedAsks: [],
    });
    expect(decide([{ company: "Acme", reasons: [companyAsk] }], { verdict: "ask", reasons: [stackAsk] })).toEqual({
      kind: "ask",
      reasons: [stackAsk],
    });
    expect(decide([{ company: "Acme", reasons: [titleAsk] }])).toEqual({ kind: "ask", reasons: [companyReason] });
    expect(decide([{ company: "Acme Labs", reasons: [companyAsk] }])).toEqual({
      kind: "ask",
      reasons: [companyReason],
    });
  });

  it("claims another role at a company without asking when the rule says apply, and still asks everything else", () => {
    const duplicate = {
      kind: "same_company_other_role" as const,
      company: normaliseCompany("Acme"),
      existing: [match("applied")],
    };
    const base = { cap: under, resolved: [], passedInRound: [], otherRoleAtCompany: "apply" as const };
    const left = "app_bbbbbbbb" as ApplicationId;
    expect(decideClaim({ ...base, duplicate, rules: pass })).toEqual({ kind: "claim", usedAsks: [] });
    expect(decideClaim({ ...base, duplicate, rules: { verdict: "ask", reasons: [titleAsk] } })).toEqual({
      kind: "ask",
      reasons: [titleAsk],
    });
    expect(decideClaim({ ...base, duplicate, rules: pass, leftForUser: left })).toEqual({
      kind: "ask",
      reasons: [{ code: "left_for_user", applicationId: left }],
    });
    expect(decideClaim({ ...base, duplicate, rules: pass, cap: capped })).toMatchObject({ kind: "blocked" });
    expect(
      decideClaim({ ...base, duplicate: { kind: "possible", existing: match("applied") }, rules: pass }),
    ).toMatchObject({ kind: "ask", reasons: [{ code: "possible_duplicate" }] });
    expect(
      decideClaim({
        ...base,
        duplicate: { kind: "same_job", matchedBy: "url", existing: match("applied") },
        rules: pass,
      }),
    ).toMatchObject({ kind: "blocked", reason: { code: "already_applied" } });
  });

  it("claims a clean job", () => {
    expect(
      decideClaim({
        duplicate: none,
        rules: pass,
        cap: under,
        resolved: [],
        passedInRound: [],
        otherRoleAtCompany: "ask",
      }),
    ).toEqual({
      kind: "claim",
      usedAsks: [],
    });
  });
});
