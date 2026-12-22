import { describe, expect, it } from "vitest";
import type {
  CountryCode,
  CurrencyCode,
  IsoDate,
  JobPlace,
  JobSeen,
  LanguageCode,
  PayFloor,
  ProfileFacts,
  RuleChange,
  Rules,
} from "../domain";
import { forAll, type Rng } from "../testing/generate";
import { sampleRules, today } from "../testing/rules";
import { checkRules } from "./claim";
import { emptyProfileFacts } from "./profile";
import { applyRuleChanges, classifyRuleChange } from "./rule-changes";

const withAvoid = (avoid: Partial<Rules["avoid"]>): Rules => {
  const base = sampleRules();
  return { ...base, avoid: { ...base.avoid, ...avoid } };
};
const entry = (text: string) => ({ text, note: "", addedOn: "2026-01-01" as IsoDate });

describe("applyRuleChanges", () => {
  it("adds avoid entries dated today and updates one that already exists after normalisation", () => {
    const before = withAvoid({ fields: [entry("Gambling")] });
    const result = applyRuleChanges(
      before,
      [
        { change: "avoid_add", list: "fields", text: "Alcohol", note: "" },
        { change: "avoid_add", list: "fields", text: "GAMBLING", note: "sports betting too" },
      ],
      today,
    );
    expect(result).toEqual({
      ok: true,
      rules: withAvoid({
        fields: [
          { text: "Gambling", note: "sports betting too", addedOn: "2026-01-01" as IsoDate },
          { ...entry("Alcohol"), addedOn: today },
        ],
      }),
    });
  });

  it("adds and updates companies by normalised name", () => {
    const result = applyRuleChanges(
      sampleRules(),
      [
        { change: "avoid_add_company", name: "Acme LLC", status: { kind: "never" }, note: "" },
        { change: "avoid_add_company", name: "ACME", status: { kind: "former_employer" }, note: "worked there" },
      ],
      today,
    );
    expect(result.ok && result.rules.avoid.companies).toEqual([
      { name: "Acme LLC", status: { kind: "former_employer" }, note: "worked there", addedOn: today },
    ]);
  });

  it("replaces a whole section with set_*", () => {
    const result = applyRuleChanges(sampleRules(), [{ change: "set_apply_mode", value: "shortlist_only" }], today);
    expect(result.ok && result.rules.applyMode).toBe("shortlist_only");
  });

  it("refuses to remove an entry that is not there, naming it, and never mutates the input", () => {
    const before = withAvoid({ keywords: [entry("crypto")] });
    const copy = structuredClone(before);
    expect(applyRuleChanges(before, [{ change: "avoid_remove", list: "keywords", text: "casino" }], today)).toEqual({
      ok: false,
      problem: expect.stringContaining("casino"),
    });
    const removed = applyRuleChanges(before, [{ change: "avoid_remove", list: "keywords", text: "Crypto" }], today);
    expect(removed.ok && removed.rules.avoid.keywords).toEqual([]);
    expect(before).toEqual(copy);
  });
});

describe("classifyRuleChange", () => {
  const base = sampleRules();
  it("calls no change and added limits tightening", () => {
    expect(classifyRuleChange(base, base)).toBe("tightens");
    expect(classifyRuleChange(base, withAvoid({ fields: [entry("gambling")] }))).toBe("tightens");
    expect(classifyRuleChange(base, { ...base, applyMode: "shortlist_only" })).toBe("tightens");
  });

  it("calls a removed avoid entry or a weaker company status loosening", () => {
    expect(classifyRuleChange(withAvoid({ fields: [entry("gambling")] }), base)).toBe("loosens");
    const never = withAvoid({ companies: [{ ...entry("x"), name: "Acme", status: { kind: "never" } }] });
    const cooldown = withAvoid({
      companies: [{ ...entry("x"), name: "Acme", status: { kind: "cooldown", until: "2027-01-01" as IsoDate } }],
    });
    expect(classifyRuleChange(never, cooldown)).toBe("loosens");
    expect(classifyRuleChange(cooldown, never)).toBe("tightens");
  });

  it("calls a new title, place, lower floor or freer permission loosening", () => {
    const titles = [...base.targets.titles, { name: "Backend Engineer", wordings: [], searchAlone: true }];
    expect(classifyRuleChange(base, { ...base, targets: { ...base.targets, titles } })).toBe("loosens");
    const inPerson = [
      ...base.places.inPerson,
      { country: "AE" as CountryCode, modes: ["onsite" as const], cities: [] },
    ];
    expect(classifyRuleChange(base, { ...base, places: { ...base.places, inPerson } })).toBe("loosens");
    const floor = {
      currency: "EGP" as CurrencyCode,
      period: "month" as const,
      scope: { kind: "any" as const },
      ask: 0,
    };
    const high = { ...base, pay: { ...base.pay, floors: [{ ...floor, floor: 50_000 }] } };
    const low = { ...base, pay: { ...base.pay, floors: [{ ...floor, floor: 40_000 }] } };
    expect(classifyRuleChange(high, low)).toBe("loosens");
    expect(classifyRuleChange(low, high)).toBe("tightens");
    expect(classifyRuleChange(base, { ...base, writing: { ...base.writing, coverLetters: "always" } })).toBe("loosens");
    expect(classifyRuleChange(base, { ...base, applyMode: "submit_when_rules_match" })).toBe("loosens");
  });

  it("calls a refused stack added tightening and a wanted one added loosening", () => {
    const stack = (wanted: string[], refused: string[]): Rules => ({ ...base, stack: { wanted, refused } });
    expect(classifyRuleChange(stack([], []), stack([], ["PHP"]))).toBe("tightens");
    expect(classifyRuleChange(stack([], []), stack(["React"], []))).toBe("loosens");
    expect(classifyRuleChange(stack([], ["php"]), stack([], []))).toBe("loosens");
    expect(classifyRuleChange(stack(["React"], []), stack([], []))).toBe("tightens");
    expect(classifyRuleChange(stack([], ["PHP"]), stack([], ["php"]))).toBe("tightens");
  });

  it("calls a posting language added, or any language, loosening", () => {
    const only = (...codes: string[]): Rules => ({
      ...base,
      languages: { kind: "only", languages: codes as LanguageCode[] },
    });
    expect(classifyRuleChange(only("en"), only("en", "ar"))).toBe("loosens");
    expect(classifyRuleChange(only("en"), { ...base, languages: { kind: "any" } })).toBe("loosens");
    expect(classifyRuleChange(only("en", "ar"), only("en"))).toBe("tightens");
    expect(classifyRuleChange({ ...base, languages: { kind: "any" } }, only("en"))).toBe("tightens");
  });

  const company = (status: Rules["avoid"]["companies"][number]["status"]) =>
    withAvoid({ companies: [{ ...entry("x"), name: "Acme", status }] });
  const places = (change: Partial<Rules["places"]>): Rules => ({ ...base, places: { ...base.places, ...change } });
  const inEgypt = (modes: ("hybrid" | "onsite")[], cities: string[]) =>
    places({ inPerson: [{ country: "EG" as CountryCode, modes, cities }] });
  const EGYPT = ["EG" as CountryCode];
  const egp = { currency: "EGP" as CurrencyCode, period: "month" as const, scope: { kind: "any" as const }, ask: 0 };
  const belowFloor = (rule: Rules["pay"]["belowFloor"]): Rules => ({
    ...base,
    pay: { ...base.pay, floors: [{ ...egp, floor: 40_000 }], belowFloor: rule },
  });
  it.each<[string, Rules, Rules]>([
    ["an avoid company removed", company({ kind: "never" }), base],
    [
      "a company cooldown that ends sooner",
      company({ kind: "cooldown", until: "2027-06-01" as IsoDate }),
      company({ kind: "cooldown", until: "2027-01-01" as IsoDate }),
    ],
    [
      "an employment type added",
      base,
      { ...base, targets: { ...base.targets, employmentTypes: ["full_time", "contract"] } },
    ],
    [
      "a higher years limit",
      { ...base, targets: { ...base.targets, yearsAsk: { kind: "skip_above", years: 5 } } },
      { ...base, targets: { ...base.targets, yearsAsk: { kind: "skip_above", years: 7 } } },
    ],
    [
      "another role at a company applied to without asking",
      base,
      { ...base, targets: { ...base.targets, otherRoleAtCompany: "apply" } },
    ],
    [
      "remote open to one more country",
      places({ remote: { kind: "open_to", countries: EGYPT } }),
      places({ remote: { kind: "open_to", countries: [...EGYPT, "AE" as CountryCode] } }),
    ],
    ["remote open to anywhere", places({ remote: { kind: "open_to", countries: EGYPT } }), base],
    ["an in-person work mode added", inEgypt(["onsite"], []), inEgypt(["onsite", "hybrid"], [])],
    ["a city limit dropped", inEgypt(["onsite"], ["Cairo"]), inEgypt(["onsite"], [])],
    ["pay below the floor asked instead of skipped", belowFloor("skip"), belowFloor("ask")],
    ["essay answers written always", base, { ...base, writing: { ...base.writing, essayAnswers: "always" } }],
  ])("calls %s loosening, and the change back tightening", (_, before, after) => {
    expect(classifyRuleChange(before, after)).toBe("loosens");
    expect(classifyRuleChange(after, before)).toBe("tightens");
  });

  it("applies set_stack and set_languages", () => {
    const result = applyRuleChanges(
      sampleRules(),
      [
        { change: "set_stack", value: { wanted: ["React"], refused: ["PHP"] } },
        { change: "set_languages", value: { kind: "only", languages: ["en" as never] } },
      ],
      today,
    );
    expect(result.ok && [result.rules.stack, result.rules.languages]).toEqual([
      { wanted: ["React"], refused: ["PHP"] },
      { kind: "only", languages: ["en"] },
    ]);
  });
});

describe("classifyRuleChange per change kind", () => {
  const EGP = "EGP" as CurrencyCode;
  const USD = "USD" as CurrencyCode;
  const EG = "EG" as CountryCode;
  const floor = (currency: CurrencyCode, amount: number, scope: PayFloor["scope"] = { kind: "any" }): PayFloor => ({
    currency,
    period: "month",
    scope,
    floor: amount,
    ask: amount,
  });
  const withPay = (floors: PayFloor[], belowFloor: Rules["pay"]["belowFloor"] = "ask"): Rules => {
    const base = sampleRules();
    return { ...base, pay: { ...base.pay, floors, belowFloor } };
  };
  const kind = (before: Rules, changes: RuleChange[]) => {
    const applied = applyRuleChanges(before, changes, today);
    if (!applied.ok) throw new Error(applied.problem);
    return classifyRuleChange(before, applied.rules);
  };
  const base = sampleRules();

  const CASES: { name: string; before: Rules; changes: RuleChange[]; expected: "loosens" | "tightens" }[] = [
    {
      name: "set_pay: a floor in a currency that had none turns its asks into passes",
      before: withPay([floor(EGP, 40_000)]),
      changes: [{ change: "set_pay", value: withPay([floor(EGP, 40_000), floor(USD, 1_000)]).pay }],
      expected: "loosens",
    },
    {
      name: "set_pay: the same under skip",
      before: withPay([floor(EGP, 40_000)], "skip"),
      changes: [{ change: "set_pay", value: withPay([floor(EGP, 40_000), floor(USD, 1_000)], "skip").pay }],
      expected: "loosens",
    },
    {
      name: "set_pay: a lower floor for one place, under a higher general one",
      before: withPay([floor(EGP, 40_000)]),
      changes: [
        {
          change: "set_pay",
          value: withPay([floor(EGP, 40_000), floor(EGP, 20_000, { kind: "country", country: EG, mode: "onsite" })])
            .pay,
        },
      ],
      expected: "loosens",
    },
    {
      name: "set_pay: a higher floor for one place",
      before: withPay([floor(EGP, 40_000)]),
      changes: [
        {
          change: "set_pay",
          value: withPay([floor(EGP, 40_000), floor(EGP, 60_000, { kind: "mode", mode: "remote" })]).pay,
        },
      ],
      expected: "tightens",
    },
    {
      name: "set_pay: dropping a higher floor for one place lets the lower general one apply",
      before: withPay([floor(EGP, 40_000), floor(EGP, 60_000, { kind: "mode", mode: "remote" })]),
      changes: [{ change: "set_pay", value: withPay([floor(EGP, 40_000)]).pay }],
      expected: "loosens",
    },
    {
      name: "set_pay: the first floor ever",
      before: withPay([]),
      changes: [{ change: "set_pay", value: withPay([floor(EGP, 40_000)]).pay }],
      expected: "tightens",
    },
    {
      name: "set_pay: every floor gone",
      before: withPay([floor(EGP, 40_000)]),
      changes: [{ change: "set_pay", value: withPay([]).pay }],
      expected: "loosens",
    },
    {
      name: "set_pay: below the floor now applies",
      before: withPay([floor(EGP, 40_000)], "skip"),
      changes: [{ change: "set_pay", value: withPay([floor(EGP, 40_000)], "apply").pay }],
      expected: "loosens",
    },
    {
      name: "set_writing: longer letters",
      before: base,
      changes: [{ change: "set_writing", value: { ...base.writing, maxLetterWords: 300 } }],
      expected: "loosens",
    },
    {
      name: "set_writing: shorter letters",
      before: base,
      changes: [{ change: "set_writing", value: { ...base.writing, maxLetterWords: 100 } }],
      expected: "tightens",
    },
    {
      name: "set_writing: essays never written",
      before: base,
      changes: [{ change: "set_writing", value: { ...base.writing, essayAnswers: "never" } }],
      expected: "tightens",
    },
    {
      name: "set_targets: another title",
      before: base,
      changes: [
        {
          change: "set_targets",
          value: {
            ...base.targets,
            titles: [...base.targets.titles, { name: "Designer", wordings: [], searchAlone: true }],
          },
        },
      ],
      expected: "loosens",
    },
    {
      name: "set_targets: a years limit set",
      before: base,
      changes: [{ change: "set_targets", value: { ...base.targets, yearsAsk: { kind: "skip_above", years: 5 } } }],
      expected: "tightens",
    },
    {
      name: "set_avoid: an entry gone",
      before: withAvoid({ keywords: [entry("crypto")] }),
      changes: [{ change: "set_avoid", value: withAvoid({}).avoid }],
      expected: "loosens",
    },
    {
      name: "set_places: residency locks asked instead of blocked",
      before: { ...base, places: { ...base.places, residencyLocked: "block" } },
      changes: [{ change: "set_places", value: { ...base.places, residencyLocked: "ask" } }],
      expected: "loosens",
    },
    {
      name: "set_places: remote no longer wanted",
      before: base,
      changes: [{ change: "set_places", value: { ...base.places, remote: { kind: "not_wanted" } } }],
      expected: "tightens",
    },
    {
      name: "set_stack: a refused stack gone",
      before: { ...base, stack: { wanted: [], refused: ["PHP"] } },
      changes: [{ change: "set_stack", value: { wanted: [], refused: [] } }],
      expected: "loosens",
    },
    {
      name: "set_languages: any language",
      before: { ...base, languages: { kind: "only", languages: ["en" as LanguageCode] } },
      changes: [{ change: "set_languages", value: { kind: "any" } }],
      expected: "loosens",
    },
    {
      name: "set_apply_mode: submit without asking",
      before: base,
      changes: [{ change: "set_apply_mode", value: "submit_when_rules_match" }],
      expected: "loosens",
    },
    {
      name: "avoid_add",
      before: base,
      changes: [{ change: "avoid_add", list: "fields", text: "gambling", note: "" }],
      expected: "tightens",
    },
    {
      name: "avoid_add_company: a company never applied to",
      before: base,
      changes: [{ change: "avoid_add_company", name: "Acme", status: { kind: "never" }, note: "" }],
      expected: "tightens",
    },
    {
      name: "avoid_add_company: a never turned into a cooldown",
      before: withAvoid({ companies: [{ ...entry("x"), name: "Acme", status: { kind: "never" } }] }),
      changes: [
        {
          change: "avoid_add_company",
          name: "ACME",
          status: { kind: "cooldown", until: "2027-01-01" as IsoDate },
          note: "",
        },
      ],
      expected: "loosens",
    },
    {
      name: "avoid_remove",
      before: withAvoid({ fields: [entry("gambling")] }),
      changes: [{ change: "avoid_remove", list: "fields", text: "Gambling" }],
      expected: "loosens",
    },
  ];

  for (const c of CASES) it(c.name, () => expect(kind(c.before, c.changes)).toBe(c.expected));
});

describe("classifyRuleChange against the gate, generated", () => {
  const CURRENCIES = ["EGP", "USD"] as CurrencyCode[];
  const COUNTRIES = ["EG", "AE"] as CountryCode[];
  const MODES = ["remote", "hybrid", "onsite"] as const;
  const facts: Pick<ProfileFacts, "workRights" | "skills"> = {
    ...emptyProfileFacts(),
    workRights: { authorisedIn: ["EG" as CountryCode], sponsorshipAnswer: "always_no", relocation: "no" },
  };
  const scope = (r: Rng): PayFloor["scope"] => {
    const mode = r.pick(MODES);
    return r.pick([{ kind: "any" }, { kind: "mode", mode }, { kind: "country", country: r.pick(COUNTRIES), mode }]);
  };
  const pay = (r: Rng): Rules["pay"] => {
    const floors = new Map<string, PayFloor>();
    for (let i = r.int(4); i > 0; i--) {
      const f: PayFloor = {
        currency: r.pick(CURRENCIES),
        period: "month",
        scope: scope(r),
        floor: 10 * r.int(10),
        ask: 0,
      };
      floors.set(JSON.stringify([f.currency, f.scope]), f);
    }
    return {
      ...sampleRules().pay,
      floors: [...floors.values()],
      belowFloor: r.pick(["apply", "skip", "ask"] as const),
    };
  };
  const place = (r: Rng): JobPlace => {
    const mode = r.pick(MODES);
    if (r.chance(0.1)) return { kind: "unclear" };
    return mode === "remote"
      ? { kind: "remote", openTo: { kind: "anywhere" } }
      : { kind: "in_person", mode, country: r.pick(COUNTRIES), city: "" };
  };

  it("calls a pay change that lets a stopped job pass loosening", () => {
    const base = sampleRules({
      places: {
        remote: { kind: "anywhere" },
        inPerson: COUNTRIES.map((country) => ({ country, modes: ["hybrid", "onsite"], cities: [] })),
        remoteSearchIn: [],
        residencyLocked: "ask",
      },
    });
    forAll(
      (r) => ({
        before: pay(r),
        after: pay(r),
        jobs: Array.from({ length: 6 }, () => ({
          place: place(r),
          pay: {
            kind: "stated" as const,
            currency: r.pick(CURRENCIES),
            period: "month" as const,
            upTo: 10 * r.int(10),
          },
        })),
      }),
      ({ before, after, jobs }) => {
        const b = { ...base, pay: before };
        const a = { ...base, pay: after };
        const opened = jobs.some((j) => {
          const seen: JobSeen = {
            urls: ["https://jobs.example.com/1" as JobSeen["urls"][number]],
            employer: { kind: "named", name: "Acme" },
            title: "Frontend Engineer",
            employment: { kind: "not_stated" },
            residency: { kind: "none_stated" },
            postingText: "We build things with React.",
            formQuestions: [],
            ...j,
          };
          return (
            checkRules(b, facts, seen, today).verdict !== "pass" && checkRules(a, facts, seen, today).verdict === "pass"
          );
        });
        if (opened) expect(classifyRuleChange(b, a)).toBe("loosens");
      },
    );
  });
});
