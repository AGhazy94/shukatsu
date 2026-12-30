import { describe, expect, it } from "vitest";
import type {
  ApplicationId,
  AskReason,
  CountryCode,
  CurrencyCode,
  DuplicateMatch,
  HttpUrl,
  JobIdRule,
  JobSeen,
  LanguageCode,
  PayFloor,
  ProfileFacts,
  ResolvedAsk,
  Rules,
  RuleVerdict,
  ScreeningId,
  SiteId,
  SiteJobId,
  UtcDateTime,
} from "../domain";
import { forAll, latinWord, type Rng, randomCase, widthForms } from "../testing/generate";
import { sampleRules, today } from "../testing/rules";
import {
  checkRules,
  classifyDuplicate,
  type DuplicateVerdict,
  decideClaim,
  type ExistingApplication,
  matchTargetTitle,
  type PassedAsk,
  placeAllowed,
  savedRowsFor,
} from "./claim";
import { checkJobIdRules, extractSiteJobId, normaliseCompany, normaliseTitle, normaliseUrl } from "./identity";
import { emptyProfileFacts } from "./profile";
import { matchStack } from "./stack";
import { yearsAsked } from "./years";

// Words a generated filler must never be: they carry meaning for the rule under test.
const RESERVED = new Set([
  "senior",
  "junior",
  "sr",
  "jr",
  "front",
  "back",
  "end",
  "full",
  "stack",
  "years",
  "year",
  "yrs",
  "yr",
  "exp",
  "ago",
  "old",
  "age",
  "aged",
  "min",
  "over",
  "plus",
  "or",
  "to",
  "co",
]);
const word = (r: Rng, min = 3, max = 8) => {
  for (;;) {
    const w = latinWord(r, min, max);
    if (!RESERVED.has(w)) return w;
  }
};
const words = (r: Rng, n: number) => Array.from({ length: n }, () => word(r));
const subset = <T>(r: Rng, items: readonly T[]) => items.filter(() => r.chance(0.4));

const POOL = ["EG", "GB", "PL", "AE", "SA", "DE", "US"] as CountryCode[];
const EG = "EG" as CountryCode;
const facts: Pick<ProfileFacts, "workRights" | "skills"> = {
  ...emptyProfileFacts(),
  workRights: { authorisedIn: [EG], sponsorshipAnswer: "always_no", relocation: "no" },
};
const job = (over: Partial<JobSeen> = {}): JobSeen => ({
  urls: ["https://jobs.example.com/1" as HttpUrl],
  employer: { kind: "named", name: "Nile Loop" },
  title: "Frontend Developer",
  place: { kind: "remote", openTo: { kind: "anywhere" } },
  pay: { kind: "not_stated" },
  employment: { kind: "not_stated" },
  residency: { kind: "none_stated" },
  postingText: "React work.",
  formQuestions: [],
  ...over,
});
const open = (over: Partial<Rules> = {}): Rules =>
  sampleRules({
    targets: {
      titles: [{ name: "Frontend Developer", wordings: [], searchAlone: true }],
      employmentTypes: ["full_time"],
      yearsAsk: { kind: "apply_anyway" },
      otherRoleAtCompany: "ask",
    },
    places: { remote: { kind: "anywhere" }, inPerson: [], residencyLocked: "block", remoteSearchIn: [] },
    ...over,
  });

describe("matchTargetTitle, generated", () => {
  const DECORATIONS = ["", " (Remote)", " - Cairo", " | React/Node", " [Hybrid]", " @ Acme"];
  const render = (r: Rng, ws: string[]) =>
    ws.map((w) => widthForms(r, randomCase(r, w))).join(r.pick([" ", "  ", "_", "."]));

  it("matches a target however the posting spells and decorates it", () => {
    forAll(
      (r) => {
        const target = words(r, 1 + r.int(3));
        const title = `${r.chance(0.5) ? `${word(r)} ` : ""}${render(r, target)}${r.chance(0.5) ? ` ${word(r)}` : ""}${r.pick(DECORATIONS)}`;
        return { target: target.join(" "), title };
      },
      ({ target, title }) => {
        expect(matchTargetTitle([{ name: target, wordings: [], searchAlone: true }], title).kind).toBe("matched");
      },
    );
  });

  it("never matches a target whose level word the title lacks or swaps", () => {
    forAll(
      (r) => {
        const core = words(r, 1 + r.int(2));
        const [level, other] = r.chance(0.5) ? ["Senior", "Junior"] : ["Junior", "Senior"];
        const title = `${r.pick([other, "", "Lead"])} ${render(r, core)}`.trim();
        return { target: `${level} ${core.join(" ")}`, title };
      },
      ({ target, title }) => {
        expect(matchTargetTitle([{ name: target, wordings: [], searchAlone: true }], title)).toEqual({ kind: "none" });
      },
    );
  });
});

describe("placeAllowed, generated", () => {
  it("allows remote exactly when the posting is open to a country the rule names", () => {
    forAll(
      (r) => ({ ruled: [r.pick(POOL), ...subset(r, POOL)], posted: [r.pick(POOL), ...subset(r, POOL)] }),
      ({ ruled, posted }) => {
        const places = { ...open().places, remote: { kind: "open_to" as const, countries: ruled } };
        const want = posted.some((c) => ruled.includes(c)) ? "yes" : "no";
        expect(placeAllowed({ places }, { kind: "remote", openTo: { kind: "countries", countries: posted } })).toBe(
          want,
        );
      },
    );
  });

  it("allows on-site and hybrid exactly where the rule lists that country and mode", () => {
    forAll(
      (r) => ({
        inPerson: subset(r, POOL).map((country) => ({
          country,
          modes: r.pick([["hybrid"], ["onsite"], ["hybrid", "onsite"]] as ("hybrid" | "onsite")[][]),
          cities: [],
        })),
        country: r.pick(POOL),
        mode: r.pick(["hybrid", "onsite"] as const),
      }),
      ({ inPerson, country, mode }) => {
        const want = inPerson.some((p) => p.country === country && p.modes.includes(mode)) ? "yes" : "no";
        const places = { ...open().places, inPerson };
        expect(placeAllowed({ places }, { kind: "in_person", mode, country, city: word(rngless) })).toBe(want);
      },
    );
  });
});
const rngless: Rng = { int: () => 0, pick: (items) => items[0] as never, chance: () => false };

describe("pay, generated", () => {
  const CURRENCIES = ["EGP", "SAR", "AED", "USD", "EUR"] as CurrencyCode[];
  it("compares with the floor of the same currency, a monthly one read by the year and back, never another currency", () => {
    forAll(
      (r) => {
        const floors: PayFloor[] = [];
        for (const currency of subset(r, CURRENCIES))
          for (const period of subset(r, ["month", "year"] as const))
            floors.push({ currency, period, scope: { kind: "any" }, floor: 1 + r.int(100_000), ask: 0 });
        const pay = {
          kind: "stated" as const,
          currency: r.pick(CURRENCIES),
          period: r.pick(["month", "year"] as const),
          upTo: r.int(120_000),
        };
        return { floors, pay };
      },
      ({ floors, pay }) => {
        const rules = open({ pay: { ...open().pay, floors, belowFloor: "skip" } });
        const verdict = checkRules(rules, facts, job({ pay }), today);
        const same = floors.filter((f) => f.currency === pay.currency);
        const [other] = same;
        const converted = other && {
          ...other,
          period: pay.period,
          floor: pay.period === "year" ? other.floor * 12 : Math.round(other.floor / 12),
        };
        const floor = same.find((f) => f.period === pay.period) ?? converted;
        if (!floors.length) expect(verdict).toEqual({ verdict: "pass" });
        else if (!floor)
          expect(verdict).toEqual({
            verdict: "ask",
            reasons: [{ code: "pay_currency_without_floor", currency: pay.currency, period: pay.period }],
          });
        else if (pay.upTo < floor.floor)
          expect(verdict).toEqual({ verdict: "blocked", reason: { code: "pay_below_floor", stated: pay, floor } });
        else expect(verdict).toEqual({ verdict: "pass" });
      },
    );
  });
});

describe("yearsAsked, generated", () => {
  const ARABIC_DIGITS = "٠١٢٣٤٥٦٧٨٩";
  const arabic = (n: number) => [...String(n)].map((d) => ARABIC_DIGITS[Number(d)]).join("");
  const filler = (r: Rng) => (r.chance(0.5) ? `${words(r, 1 + r.int(5)).join(" ")}.\n` : "");

  it("reads the fewest years an anchored ask names, in any form, anywhere in the posting", () => {
    forAll(
      (r) => {
        const n = 1 + r.int(15);
        const m = n + 1 + r.int(5);
        const forms = [
          `${n}+ years`,
          `${n} + yrs of hands-on work`,
          `minimum of ${n} years`,
          `At least ${n} years`,
          `${n}-${m} years`,
          `${n} – ${m} years`,
          `${n} to ${m} years of experience`,
          `${n} years of experience`,
          `${n} or more years`,
          `خبرة ${arabic(n)} سنوات`,
          `خبرة من ${arabic(n)} إلى ${arabic(m)} سنوات`,
          `${arabic(n)}+ سنوات`,
        ];
        return { n, text: `${filler(r)}${randomCase(r, r.pick(forms))}${r.chance(0.5) ? "." : ""}\n${filler(r)}` };
      },
      ({ n, text }) => {
        expect(yearsAsked(text)).toEqual([{ asked: n, hedged: false }]);
      },
    );
  });

  it("never reads a posting age, an age limit or an unanchored number as a years ask", () => {
    forAll(
      (r) => {
        const n = 1 + r.int(30);
        const forms = [
          `${n} days ago`,
          `Posted ${n} hours ago`,
          `${n} weeks ago`,
          `${n} years ago`,
          `Founded ${n} years ago by experienced engineers`,
          `${n} months ago`,
          `under ${n} years old`,
          `aged ${n}-${n + 5} years`,
          `${n} years`,
          `منذ ${arabic(n)} أيام`,
          `منذ ${arabic(n)} سنوات`,
        ];
        return `${filler(r)}${randomCase(r, r.pick(forms))}\n${filler(r)}`;
      },
      (text) => {
        expect(yearsAsked(text)).toEqual([]);
      },
    );
  });
});

describe("matchStack, generated", () => {
  it("blocks a refused stack named in the title as whole words, never one inside a longer word", () => {
    forAll(
      (r) => {
        // Ends in "q", so it is never an everyday word such as "go".
        const entry = `${word(r, 2, 5)}q`;
        const affix = word(r, 1, 3);
        const inside = r.chance(0.5) ? `${affix}${entry}` : `${entry}${affix}`;
        const pad = () => words(r, r.int(3)).filter((w) => w !== entry);
        const around = (w: string) => [...pad(), w, ...pad()].join(r.pick([" ", "/", " - ", ", "]));
        return { entry, whole: around(randomCase(r, entry)), inside: around(inside) };
      },
      ({ entry, whole, inside }) => {
        const stack = { wanted: [], refused: [entry] };
        const posting = { postingText: "", formQuestions: [] };
        expect(matchStack(stack, { ...posting, title: whole })).toEqual({
          clear: [{ entry, foundIn: "title" }],
          unclear: [],
        });
        expect(matchStack(stack, { ...posting, title: inside })).toEqual({ clear: [], unclear: [] });
      },
    );
  });
});

describe("language, generated", () => {
  const OTHER = ["German", "French", "Spanish", "Dutch", "Italian", "Turkish", "Russian", "Japanese"];
  const rules = open({ languages: { kind: "only", languages: ["en", "ar"] as LanguageCode[] } });
  it("blocks a plain requirement of another language and only asks when the sentence hedges it", () => {
    forAll(
      (r) => {
        const name = randomCase(r, r.pick(OTHER));
        const required = r.pick([`Fluent ${name} required`, `Must speak ${name}`, `${name} (C1) is mandatory`]);
        const hedge = r.pick(["is a plus", "preferred", "nice to have"]);
        const pad = words(r, r.int(4)).join(" ");
        return { clear: `${pad}. ${required}. ${pad}`, hedged: `${pad}. ${name} ${hedge}. ${pad}` };
      },
      ({ clear, hedged }) => {
        expect(checkRules(rules, facts, job({ postingText: clear }), today)).toMatchObject({
          verdict: "blocked",
          reason: { code: "language_required" },
        });
        expect(checkRules(rules, facts, job({ postingText: hedged }), today)).toMatchObject({
          verdict: "ask",
          reasons: [{ code: "language_unclear" }],
        });
      },
    );
  });
});

describe("classifyDuplicate, generated", () => {
  const since = "2026-12-01T10:00:00.000Z" as UtcDateTime;
  const HIDDEN = ["Confidential", "Confidential Company", "Stealth Startup", "Our client", "شركة سرية", "Undisclosed"];
  const row = (over: Partial<ExistingApplication>): ExistingApplication => ({
    id: "app_aaaaaaaa" as ApplicationId,
    company: "x",
    companyNorm: normaliseCompany("x"),
    employerHidden: false,
    title: "x",
    titleNorm: normaliseTitle("x"),
    stage: "applied",
    since,
    keys: [],
    urlNorms: [],
    ...over,
  });

  it("finds the same job by any one of its site keys or URLs", () => {
    forAll(
      (r) => {
        const keys = Array.from({ length: 1 + r.int(4) }, () => ({
          siteId: r.pick(["linkedin", "bayt", "wuzzuf"]) as SiteId,
          siteJobId: String(r.int(1e9)) as SiteJobId,
        }));
        const urls = Array.from({ length: 1 + r.int(4) }, () => `https://${word(r)}.com/${r.int(1e6)}`);
        const byKey = r.chance(0.5);
        return { keys, urls, byKey, shared: byKey ? r.pick(keys) : r.pick(urls) };
      },
      ({ keys, urls, byKey, shared }) => {
        const existing = row(byKey ? { keys: [shared as (typeof keys)[number]] } : { urlNorms: [shared as string] });
        const verdict = classifyDuplicate(
          { keys, urlNorms: urls, employer: { kind: "named", name: "Other Co" }, title: "Other" },
          [existing],
        );
        expect(verdict).toMatchObject({ kind: "same_job", matchedBy: byKey ? "site_job_id" : "url" });
      },
    );
  });

  it("never lets a saved row for the job hide a sent application at the same company and title, for any URL form or spelling", () => {
    // normaliseUrl keeps the scheme, so every form here is https.
    const urlForm = (r: Rng, host: string, path: string) =>
      `https://${randomCase(r, `${r.chance(0.5) ? "www." : ""}${host}`)}${path}${
        r.chance(0.5) ? "/" : ""
      }${r.chance(0.5) ? `?utm_source=${word(r)}&trk=${word(r)}` : ""}${r.chance(0.3) ? `#${word(r)}` : ""}`;
    const spelling = (r: Rng, base: string) =>
      widthForms(r, randomCase(r, base)) + r.pick(["", " Inc.", ", LLC", " Ltd", " L.L.C.", " GmbH", " FZ-LLC"]);
    forAll(
      (r) => {
        const base = `${word(r, 4, 8)} ${word(r, 4, 8)}`;
        const title = words(r, 2).join(" ");
        const path = `/careers/${r.int(1e6)}`;
        const label = word(r);
        const host = `${label === "www" ? "web" : label}.com`;
        const jobForms = Array.from({ length: 1 + r.int(3) }, () => urlForm(r, host, path));
        const savedCount = 1 + r.int(3);
        return {
          applied: spelling(r, base),
          seen: spelling(r, base),
          savedSpelling: spelling(r, base),
          title,
          jobForms,
          savedForms: Array.from({ length: savedCount }, () => urlForm(r, host, path)),
          sentUrl: `https://${word(r)}.org/jobs/${r.int(1e6)}`,
        };
      },
      ({ applied, seen, savedSpelling, title, jobForms, savedForms, sentUrl }) => {
        const sent = row({
          id: "app_sent0000" as ApplicationId,
          company: applied,
          companyNorm: normaliseCompany(applied),
          title,
          titleNorm: normaliseTitle(title),
          urlNorms: [normaliseUrl(sentUrl as HttpUrl)],
        });
        const saved = savedForms.map((url, i) =>
          row({
            id: `app_saved00${i}` as ApplicationId,
            company: savedSpelling,
            companyNorm: normaliseCompany(savedSpelling),
            title,
            titleNorm: normaliseTitle(title),
            stage: "saved",
            urlNorms: [normaliseUrl(url as HttpUrl)],
          }),
        );
        const job = {
          keys: [],
          urlNorms: jobForms.map((u) => normaliseUrl(u as HttpUrl)),
          employer: { kind: "named" as const, name: seen },
          title,
        };
        expect(classifyDuplicate(job, [...saved, sent])).toMatchObject({
          kind: "possible",
          existing: { applicationId: "app_sent0000" },
        });
        expect(savedRowsFor(job, [...saved, sent])).toEqual(saved.map((s) => s.id));
        const withSentUrl = { ...job, urlNorms: [...job.urlNorms, normaliseUrl(sentUrl as HttpUrl)] };
        expect(classifyDuplicate(withSentUrl, [...saved, sent])).toMatchObject({ kind: "same_job", matchedBy: "url" });
      },
    );
  });

  it("never matches a hidden employer on company and title alone", () => {
    forAll(
      (r) => ({
        shown: randomCase(r, r.pick(HIDDEN)),
        other: r.pick(HIDDEN),
        title: words(r, 2).join(" "),
        // A row typed in the app may carry the name without the hidden flag.
        flagged: r.chance(0.5),
      }),
      ({ shown, other, title, flagged }) => {
        const existing = row({
          company: other,
          companyNorm: normaliseCompany(other),
          employerHidden: flagged,
          title,
          titleNorm: normaliseTitle(title),
        });
        for (const employer of [
          { kind: "named" as const, name: shown },
          { kind: "hidden" as const, shownAs: shown },
        ])
          expect(classifyDuplicate({ keys: [], urlNorms: [], employer, title }, [existing])).toEqual({ kind: "none" });
      },
    );
  });
});

describe("decideClaim, generated", () => {
  const since = "2026-12-01T10:00:00.000Z" as UtcDateTime;
  const match = (stage: DuplicateMatch["stage"]): DuplicateMatch => ({
    applicationId: "app_aaaaaaaa" as ApplicationId,
    company: "Acme",
    title: "Frontend",
    stage,
    since,
  });
  const ASKS: AskReason[] = [
    { code: "title_not_targeted", title: "Designer" },
    { code: "place_unclear" },
    { code: "stack_unclear", hit: { entry: "Python", foundIn: "posting" } },
    { code: "language_unclear", language: "de" as LanguageCode, foundIn: "posting" },
    { code: "years_ask_above_limit", asked: 8, limit: 6 },
  ];
  const DUPLICATES: DuplicateVerdict[] = [
    { kind: "none" },
    { kind: "same_job", matchedBy: "site_job_id", existing: match("applied") },
    { kind: "same_job", matchedBy: "url", existing: match("submitting") },
    { kind: "possible", existing: match("interview") },
    { kind: "same_company_other_role", company: normaliseCompany("Acme"), existing: [match("rejected")] },
  ];
  const companyAsk: AskReason = { code: "same_company_other_role", existing: [match("applied")] };
  const dupAsk = (d: DuplicateVerdict): AskReason[] =>
    d.kind === "possible"
      ? [{ code: "possible_duplicate", existing: d.existing }]
      : d.kind === "same_company_other_role"
        ? [{ code: "same_company_other_role", existing: d.existing }]
        : [];

  it("lets any block win, and claims only when every ask was passed by a cited ask", () => {
    forAll(
      (r) => {
        const duplicate = r.pick(DUPLICATES);
        const ruleAsks = subset(r, ASKS);
        const rules: RuleVerdict = r.chance(0.2)
          ? { verdict: "blocked", reason: { code: "shortlist_only" } }
          : ruleAsks.length
            ? { verdict: "ask", reasons: ruleAsks }
            : { verdict: "pass" };
        const passedInRound: PassedAsk[] = Array.from({ length: r.int(3) }, () => ({
          company: r.pick(["Acme", "ACME LLC", "Beta"]),
          reasons: [r.pick([...ASKS, companyAsk])],
        }));
        const companyYes =
          duplicate.kind === "same_company_other_role" &&
          passedInRound.some((p) => p.company !== "Beta" && p.reasons.includes(companyAsk));
        const otherRoleAtCompany = r.pick(["ask", "apply"] as const);
        const companyFree = duplicate.kind === "same_company_other_role" && otherRoleAtCompany === "apply";
        const all = [...(companyYes || companyFree ? [] : dupAsk(duplicate)), ...ruleAsks];
        const resolved: ResolvedAsk[] = Array.from({ length: r.int(4) }, (_, i) => ({
          screeningId: `scr_${String(i).padStart(8, "0")}` as ScreeningId,
          reasons: [r.pick([...ASKS, ...all])],
        }));
        const cap = r.chance(0.2)
          ? ({
              kind: "reached",
              reason: { code: "daily_cap", siteId: "bayt" as SiteId, cap: 5, freeAt: since },
            } as const)
          : ({ kind: "under" } as const);
        return { duplicate, rules, cap, resolved, passedInRound, otherRoleAtCompany, all };
      },
      ({ duplicate, rules, cap, resolved, passedInRound, otherRoleAtCompany, all }) => {
        const decision = decideClaim({ duplicate, rules, cap, resolved, passedInRound, otherRoleAtCompany });
        const passed = (a: AskReason) =>
          resolved.some((x) => x.reasons.some((y) => JSON.stringify(y) === JSON.stringify(a)));
        if (duplicate.kind === "same_job")
          expect(decision).toMatchObject({
            kind: "blocked",
            reason: { code: duplicate.existing.stage === "submitting" ? "submitted_unconfirmed" : "already_applied" },
          });
        else if (rules.verdict === "blocked" || cap.kind === "reached") expect(decision.kind).toBe("blocked");
        else if (all.every(passed)) {
          expect(decision).toMatchObject({ kind: "claim" });
          const used = decision.kind === "claim" ? decision.usedAsks : [];
          expect(used.every((id) => resolved.some((x) => x.screeningId === id))).toBe(true);
          expect(used.length > 0).toBe(all.length > 0);
        } else expect(decision).toEqual({ kind: "ask", reasons: all.filter((a) => !passed(a)) });
      },
    );
  });

  const SUFFIX_SPELLINGS = ["LLC", "L.L.C.", "FZ-LLC", "FZ LLC", "W.L.L.", "S.A.E.", "Inc.", "Ltd", "GmbH", "ش.م.م"];
  const spell = (r: Rng, base: string) =>
    widthForms(
      r,
      randomCase(r, r.chance(0.6) ? `${base}${r.pick([" ", ", ", " - "])}${r.pick(SUFFIX_SPELLINGS)}` : base),
    );

  it("covers another role at a company the user said yes to this round, however each page spells the company", () => {
    forAll(
      (r) => {
        const base = `${word(r, 4, 8)} ${word(r, 4, 8)}`;
        let other = base;
        while (normaliseCompany(other) === normaliseCompany(base)) other = `${word(r, 4, 8)} ${word(r, 4, 8)}`;
        const same = r.chance(0.5);
        return { applied: spell(r, base), seen: spell(r, base), asked: spell(r, same ? base : other), same };
      },
      ({ applied, seen, asked, same }) => {
        const existing: ExistingApplication = {
          id: "app_aaaaaaaa" as ApplicationId,
          company: applied,
          companyNorm: normaliseCompany(applied),
          employerHidden: false,
          title: "Backend Engineer",
          titleNorm: normaliseTitle("Backend Engineer"),
          stage: "applied",
          since,
          keys: [],
          urlNorms: [],
        };
        const duplicate = classifyDuplicate(
          { keys: [], urlNorms: [], employer: { kind: "named", name: seen }, title: "Frontend Engineer" },
          [existing],
        );
        expect(duplicate.kind).toBe("same_company_other_role");
        const decision = decideClaim({
          duplicate,
          rules: { verdict: "pass" },
          cap: { kind: "under" },
          resolved: [],
          passedInRound: [{ company: asked, reasons: [companyAsk] }],
          otherRoleAtCompany: "ask",
        });
        expect(decision.kind).toBe(same ? "claim" : "ask");
      },
    );
  });
});

describe("checkJobIdRules, generated", () => {
  it("accepts a fixed token inside a segment and reads the id through it", () => {
    forAll(
      (r) => {
        const token = word(r, 3, 6);
        const digits = 6 + r.int(8);
        const id = Array.from({ length: digits }, () => r.int(10)).join("");
        const slug = words(r, 1 + r.int(4)).join("-");
        return {
          token,
          digits,
          id,
          url: `https://www.board.example/${slug}-${token}-${id}${r.chance(0.5) ? "/" : ""}`,
        };
      },
      ({ token, digits, id, url }) => {
        const rule: JobIdRule = {
          hosts: ["board.example"],
          extractors: [{ kind: "path_pattern", pattern: `^/[^/]*-${token}-(\\d{${digits}})/?$` }],
          examples: [{ url: url as HttpUrl, siteJobId: id as SiteJobId }],
        };
        expect(checkJobIdRules(rule)).toEqual([]);
        expect(extractSiteJobId(rule, url as HttpUrl)).toEqual({ kind: "found", siteJobId: id });
      },
    );
  });

  it("refuses a pattern built only from classes, wildcards, optional letters and separators", () => {
    const PIECES = [
      "[^/]*",
      "[^/]+",
      ".*",
      "\\w+",
      "\\d*",
      "-",
      "/",
      "_",
      "x?",
      "(?:abc)?",
      "(?:ab|cd)",
      "[a-z]+",
      "\\/",
    ];
    forAll(
      (r) => {
        const piece = () => r.pick(PIECES);
        const head = Array.from({ length: r.int(5) }, piece).join("");
        const tail = Array.from({ length: r.int(3) }, piece).join("");
        return `^/${head}(\\d+)${tail}$`;
      },
      (pattern) => {
        const rule: JobIdRule = { hosts: ["x.example"], extractors: [{ kind: "path_pattern", pattern }], examples: [] };
        expect(checkJobIdRules(rule)).toEqual([{ kind: "bad_pattern", extractor: 0, reason: "no_literal_segment" }]);
      },
    );
  });
});
