import { describe, expect, it } from "vitest";
import {
  type ApplicationId,
  ASK_REASONS_MAX,
  type AskReason,
  type AvoidEntry,
  type CountryCode,
  type JobSeen,
  type LanguageCode,
  type ProfileFacts,
  ResolvedAskSchema,
  type Rules,
  RulesSchema,
  RuleVerdictSchema,
  ScreeningDetailSchema,
  type ScreeningId,
  type UtcDateTime,
} from "../domain";
import { forAll, type Rng } from "../testing/generate";
import { sampleRules, today } from "../testing/rules";
import { checkRules, decideClaim } from "./claim";
import { LANGUAGE_COUNT } from "./language";
import { emptyProfileFacts } from "./profile";

const facts: Pick<ProfileFacts, "workRights" | "skills"> = {
  ...emptyProfileFacts(),
  workRights: { authorisedIn: ["EG" as CountryCode], sponsorshipAnswer: "always_no", relocation: "no" },
};

const job = (over: Partial<JobSeen> = {}): JobSeen => ({
  urls: ["https://jobs.example.com/1" as JobSeen["urls"][number]],
  employer: { kind: "named", name: "Acme" },
  title: "Frontend Engineer",
  place: { kind: "remote", openTo: { kind: "anywhere" } },
  pay: { kind: "not_stated" },
  employment: { kind: "not_stated" },
  residency: { kind: "none_stated" },
  postingText: "We build things with React.",
  formQuestions: [],
  ...over,
});

const LETTERS = "bcdfghjklmnpqrstvwxz";
/** A distinct consonant-only token for index i; never a real word, so only substring hits count. */
const token = (i: number, length = 4) => {
  let out = "";
  let n = i;
  for (let k = 0; k < length; k++) {
    out += LETTERS[n % LETTERS.length];
    n = Math.floor(n / LETTERS.length);
  }
  return out;
};
const entry = (text: string): AvoidEntry => ({ text, note: "", addedOn: today });
const noisyRules = (fields: string[], over: Partial<Rules> = {}): Rules =>
  sampleRules({
    targets: {
      titles: [{ name: "Frontend Engineer", wordings: [], searchAlone: true }],
      employmentTypes: ["full_time"],
      yearsAsk: { kind: "skip_above", years: 3 },
      otherRoleAtCompany: "ask",
    },
    places: { remote: { kind: "anywhere" }, inPerson: [], residencyLocked: "ask", remoteSearchIn: [] },
    avoid: { titles: [], fields: fields.map(entry), companies: [], keywords: [] },
    ...over,
  });
const codes = (verdict: ReturnType<typeof checkRules>) => (verdict.verdict === "ask" ? verdict.reasons : []);

describe("asks never dropped", () => {
  it("keeps a residency, years and stack ask beside any amount of avoid-list noise", () => {
    forAll(
      (r: Rng) => {
        const noise = r.int(100);
        const fields = Array.from({ length: noise }, (_, i) => token(i));
        return { fields, extra: r.int(10) };
      },
      ({ fields, extra }) => {
        const rules = noisyRules(fields, { stack: { wanted: ["React"], refused: ["Elixir"] } });
        const filler = fields.map((f) => `x${f}x`).join(" ");
        const verdict = checkRules(
          rules,
          facts,
          job({
            postingText: `${filler} We also use Elixir. Candidates must live in the United Kingdom. 8+ years of experience preferred.`,
            formQuestions: Array.from({ length: extra }, () => filler),
          }),
          today,
        );
        const reasons = codes(verdict);
        expect(reasons.filter((x) => x.code === "field_unclear")).toHaveLength(fields.length);
        expect(reasons.map((x) => x.code)).toEqual(
          expect.arrayContaining(["residency_locked", "years_ask_above_limit", "stack_unclear"]),
        );
        expect(RuleVerdictSchema.safeParse(verdict).success).toBe(true);
      },
      200,
    );
  });

  it("asks once per avoid entry, stack or language, citing the strongest place it was found", () => {
    const rules = noisyRules(["crypto"], {
      stack: { wanted: ["React"], refused: ["Elixir"] },
      languages: { kind: "only", languages: ["en"] as LanguageCode[] },
    });
    const verdict = checkRules(
      rules,
      facts,
      job({
        postingText: "Cryptography matters. We use Elixir. German is a plus.",
        formQuestions: ["Any cryptography work?", "Ever used Elixir?", "German would be nice too."],
      }),
      today,
    );
    const reasons = codes(verdict);
    expect(reasons.filter((x) => x.code === "field_unclear")).toEqual([
      { code: "field_unclear", hit: { list: "fields", entry: "crypto", foundIn: "posting" } },
    ]);
    expect(reasons.filter((x) => x.code === "stack_unclear")).toEqual([
      { code: "stack_unclear", hit: { entry: "Elixir", foundIn: "posting" } },
    ]);
    expect(reasons.filter((x) => x.code === "language_unclear")).toEqual([
      { code: "language_unclear", language: "de", foundIn: "posting" },
    ]);
  });

  it("puts the rules' own asks before stack and avoid-list substring hits", () => {
    const rules = noisyRules(["crypto"], { stack: { wanted: ["React"], refused: ["Elixir"] } });
    const verdict = checkRules(
      rules,
      facts,
      job({ postingText: "Cryptography with Elixir. Candidates must live in the United Kingdom." }),
      today,
    );
    expect(codes(verdict).map((x) => x.code)).toEqual(["residency_locked", "stack_unclear", "field_unclear"]);
  });

  it("fits every list an ask is stored in, at the worst case the rules allow", () => {
    const titleWord = "bcdfghjklmnpqrstvwxzbcdfgh";
    const titleEntries = Array.from({ length: 100 }, (_, i) =>
      titleWord.slice(i % 20, (i % 20) + 3 + Math.floor(i / 20)),
    );
    const fields = Array.from({ length: 100 }, (_, i) => token(i));
    const keywords = Array.from({ length: 200 }, (_, i) => token(i + 100));
    const refused = Array.from({ length: 60 }, (_, i) => `Stk${token(i + 300, 3)}`);
    const rules: Rules = sampleRules({
      targets: {
        titles: [],
        employmentTypes: ["full_time"],
        yearsAsk: { kind: "skip_above", years: 3 },
        otherRoleAtCompany: "ask",
      },
      places: {
        remote: { kind: "open_to", countries: ["EG" as CountryCode] },
        inPerson: [],
        residencyLocked: "ask",
        remoteSearchIn: [],
      },
      avoid: {
        titles: titleEntries.map(entry),
        fields: fields.map(entry),
        companies: [],
        keywords: keywords.map(entry),
      },
      stack: { wanted: [], refused },
      languages: { kind: "only", languages: ["en"] as LanguageCode[] },
    });
    expect(RulesSchema.safeParse(rules).success).toBe(true);
    for (const list of ["titles", "fields", "keywords"] as const)
      expect(
        RulesSchema.safeParse({
          ...rules,
          avoid: { ...rules.avoid, [list]: [...rules.avoid[list], entry("one more")] },
        }).success,
        `${list} is at its limit`,
      ).toBe(false);
    expect(RulesSchema.safeParse({ ...rules, stack: { wanted: [], refused: [...refused, "Cobol"] } }).success).toBe(
      false,
    );

    const languages =
      "arabic german french spanish italian portuguese dutch polish language turkish swedish danish norwegian finnish romanian czech hungarian greek russian ukrainian hebrew persian urdu hindi chinese japanese korean";
    const posting = [
      ...fields.map((f) => `x${f}x`),
      ...keywords.map((k) => `x${k}x`),
      `We also touch ${refused.join(", ")}.`,
      `We like ${languages}.`,
      "Candidates must live in the United Kingdom. 8+ years of experience preferred. Unpaid role.",
    ].join(" ");
    const verdict = checkRules(
      rules,
      facts,
      job({
        title: `Frontend x${titleWord}x`,
        place: { kind: "remote", openTo: { kind: "not_stated" } },
        postingText: posting,
      }),
      today,
    );
    const ruleAsks = codes(verdict);
    expect(ruleAsks.filter((x) => x.code === "field_unclear").length).toBeGreaterThanOrEqual(390);
    const since = "2026-12-01T10:00:00.000Z" as UtcDateTime;
    const decision = decideClaim({
      duplicate: {
        kind: "possible",
        existing: {
          applicationId: "app_aaaaaaaa" as ApplicationId,
          company: "Acme",
          title: "x",
          stage: "applied",
          since,
        },
      },
      rules: verdict,
      cap: { kind: "under" },
      resolved: [],
      passedInRound: [],
      otherRoleAtCompany: "ask",
    });
    if (decision.kind !== "ask") throw new Error(`expected an ask, got ${decision.kind}`);
    const reasons = decision.reasons as [AskReason, ...AskReason[]];
    expect(reasons.length).toBeLessThanOrEqual(ASK_REASONS_MAX);
    expect(RuleVerdictSchema.safeParse(verdict).success).toBe(true);
    expect(ScreeningDetailSchema.safeParse({ outcome: "ask", reasons }).success).toBe(true);
    expect(ResolvedAskSchema.safeParse({ screeningId: "scr_aaaaaaaa" as ScreeningId, reasons }).success).toBe(true);
    // One ask per avoid entry, refused stack and known language, plus one per other rule and the duplicate check.
    expect(100 + 100 + 200 + 60 + LANGUAGE_COUNT + 7).toBeLessThanOrEqual(ASK_REASONS_MAX);
  });
});
