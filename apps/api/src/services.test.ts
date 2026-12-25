import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { FieldKind, HttpUrl, Rules, UtcDateTime } from "@shukatsu/shared/domain";
import { firstRulesInput, sampleRules } from "@shukatsu/shared/testing/rules";
import type { ToolInput } from "@shukatsu/shared/tools";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { openDataFolder } from "@/lib/data-folder";
import { type Database, migrations, openDatabase } from "@/lib/db/database";
import type { Fetch } from "@/modules/leads/sources/common";
import { createServices, type ServedHandlers } from "@/services";

const NOW = "2026-12-20T10:00:00.000Z" as UtcDateTime;
let root: string;
let db: Database;
let tools: ServedHandlers;

function fixture(name: string) {
  return readFileSync(new URL(`../test/fixtures/leads/${name}.json`, import.meta.url), "utf8");
}

const feeds: Fetch = (async (input: string | URL | Request) => {
  const host = new URL(String(input)).hostname;
  const name = host.includes("himalayas") ? "himalayas" : host.includes("jobicy") ? "jobicy" : "remoteok";
  return new Response(fixture(name), { status: 200, headers: { "Content-Type": "application/json" } });
}) as Fetch;

const notHere = async (): Promise<never> => {
  throw new Error("open_app is tested in web/ensure.test.ts");
};

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "shukatsu-services-"));
  const folder = openDataFolder(root);
  db = openDatabase(folder.databaseFile, { now: () => NOW, migrations });
  tools = createServices({ db, folder, fetch: feeds, openApp: notHere }).as("ai");
});

afterEach(() => {
  db.close();
  rmSync(root, { recursive: true, force: true });
});

function ok<T extends { result: unknown } | { error: unknown }>(outcome: T) {
  if (!("result" in outcome)) throw new Error(`expected a result, got ${JSON.stringify(outcome)}`);
  return outcome.result as Extract<T, { result: unknown }>["result"];
}
function err<T extends { result: unknown } | { error: unknown }>(outcome: T) {
  if (!("error" in outcome)) throw new Error(`expected an error, got ${JSON.stringify(outcome)}`);
  return outcome.error as Extract<T, { error: unknown }>["error"];
}

const rules: Rules = sampleRules({
  targets: {
    titles: [{ name: "Design Lead", wordings: [], searchAlone: true }],
    employmentTypes: ["full_time", "contract"],
    yearsAsk: { kind: "apply_anyway" },
    otherRoleAtCompany: "ask",
  },
  places: { remote: { kind: "anywhere" }, inPerson: [], residencyLocked: "ask", remoteSearchIn: [] },
});

const firstRules: ToolInput<"save_rules"> = firstRulesInput(rules);

const job = (url: string, company = "Acme", title = "Frontend Engineer"): ToolInput<"save_job">["job"] => ({
  urls: [url as HttpUrl],
  employer: { kind: "named", name: company },
  title,
  place: { kind: "remote", openTo: { kind: "anywhere" } },
  pay: { kind: "not_stated" },
  employment: { kind: "not_stated" },
  residency: { kind: "none_stated" },
  postingText: `${title} at ${company}. Build the UI.`,
  formQuestions: [],
});

describe("profile", () => {
  it("starts empty at revision 1 with every gap and no rules", async () => {
    const result = ok(await tools.get_profile({ parts: ["identity", "rules", "gaps"] }));
    expect(result.revision).toBe(1);
    expect(result.parts).toEqual([
      expect.objectContaining({ part: "identity", review: { state: "not_reviewed" } }),
      { part: "rules", rules: { state: "not_set" } },
      expect.objectContaining({ part: "gaps" }),
    ]);
    const gaps = result.parts[2]?.part === "gaps" ? result.parts[2].gaps : [];
    expect(gaps[0]).toEqual({ section: "identity", field: "fullName" });
  });

  it("replaces only the sections sent, confirms sections, and refuses a stale revision", async () => {
    const before = ok(await tools.get_profile({ parts: ["identity"] }));
    const identity = before.parts[0]?.part === "identity" ? before.parts[0].value : undefined;
    if (!identity) throw new Error("no identity");
    const saved = ok(
      await tools.save_profile({
        baseRevision: before.revision,
        sections: [{ section: "identity", value: { ...identity, fullName: { state: "answered", value: "Mona Ali" } } }],
        confirm: ["identity"],
      }),
    );
    expect(saved).toEqual({ kind: "saved", revision: 2, changed: ["identity"] });
    const after = ok(await tools.get_profile({ parts: ["identity"] }));
    expect(after.parts[0]).toMatchObject({
      value: { fullName: { state: "answered", value: "Mona Ali" } },
      review: { state: "confirmed", at: NOW },
    });
    expect(err(await tools.save_profile({ baseRevision: before.revision, sections: [], confirm: [] }))).toMatchObject({
      code: "stale_revision",
      current: 2,
    });
  });

  it("refuses the same fact id twice", async () => {
    const fact = { id: "fact_aaaaaaaa", text: "Shipped it", skills: [] };
    const outcome = await tools.save_profile({
      baseRevision: 1 as never,
      sections: [
        {
          section: "workHistory",
          value: { jobs: [], projects: [], education: [], achievements: [] },
        },
      ],
      confirm: [],
    });
    expect(ok(outcome).kind).toBe("saved");
    const twice = await tools.save_profile({
      baseRevision: 2 as never,
      sections: [
        {
          section: "workHistory",
          value: {
            jobs: [
              {
                id: "fact_bbbbbbbb" as never,
                company: "Acme",
                title: "Engineer",
                employmentType: "full_time",
                location: "",
                start: "2024-01" as never,
                end: { kind: "present" },
                summary: "",
                achievements: [fact as never, fact as never],
                skills: [],
              },
            ],
            projects: [],
            education: [],
            achievements: [],
          },
        },
      ],
      confirm: [],
    });
    expect(err(twice)).toMatchObject({ code: "fact_ids_invalid", factIds: ["fact_aaaaaaaa"], problem: "duplicate" });
  });
});

describe("save_rules", () => {
  it("needs every section the first time, then appends versions and says whether they loosen", async () => {
    expect(err(await tools.save_rules({ ...firstRules, changes: firstRules.changes.slice(0, 2) }))).toMatchObject({
      code: "first_rules_incomplete",
      missing: ["places", "pay", "stack", "languages", "writing", "applyMode"],
    });
    expect(ok(await tools.save_rules(firstRules))).toEqual({ kind: "saved", version: 1, changeKind: "first" });
    expect(err(await tools.save_rules(firstRules))).toMatchObject({ code: "stale_rules_version" });
    const tighter = await tools.save_rules({
      base: { kind: "version", version: 1 as never },
      changes: [{ change: "avoid_add", list: "fields", text: "Gambling", note: "" }],
      userSaid: "Never gambling.",
    });
    expect(ok(tighter)).toEqual({ kind: "saved", version: 2, changeKind: "tightens" });
    const current = ok(await tools.get_profile({ parts: ["rules"] })).parts[0];
    expect(current).toMatchObject({
      rules: { state: "set", version: 2, rules: { avoid: { fields: [{ text: "Gambling" }] } } },
    });
    expect(
      err(
        await tools.save_rules({
          base: { kind: "version", version: 2 as never },
          changes: [
            { change: "avoid_add", list: "keywords", text: "crypto", note: "" },
            { change: "avoid_remove", list: "keywords", text: "casino" },
          ],
          userSaid: "Remove casino.",
        }),
      ),
    ).toMatchObject({ code: "change_not_applicable", index: 1 });
  });

  it("refuses a loosening change from the AI while a round is open", async () => {
    ok(await tools.save_rules(firstRules));
    db.write((w) =>
      w.run("INSERT INTO rounds (id, status, client, started_at) VALUES ('rnd_aaaaaaaa', 'open', '', ?)", NOW),
    );
    const loosen: ToolInput<"save_rules"> = {
      base: { kind: "version", version: 1 as never },
      changes: [{ change: "set_apply_mode", value: "submit_when_rules_match" }],
      userSaid: "Just submit.",
    };
    expect(err(await tools.save_rules(loosen))).toMatchObject({
      code: "loosening_refused_during_round",
      roundId: "rnd_aaaaaaaa",
    });
  });

  it("lets the user loosen the rules in the app while a round is open", async () => {
    ok(await tools.save_rules(firstRules));
    db.write((w) =>
      w.run("INSERT INTO rounds (id, status, client, started_at) VALUES ('rnd_aaaaaaaa', 'open', '', ?)", NOW),
    );
    const user = createServices({ db, folder: openDataFolder(root), fetch: feeds, openApp: notHere }).as("user");
    const loosen: ToolInput<"save_rules"> = {
      base: { kind: "version", version: 1 as never },
      changes: [{ change: "set_apply_mode", value: "submit_when_rules_match" }],
      userSaid: "Just submit.",
    };
    expect(ok(await user.save_rules(loosen))).toEqual({ kind: "saved", version: 2, changeKind: "loosens" });
  });

  it("refuses a change based on a rules version that is no longer the latest", async () => {
    ok(await tools.save_rules(firstRules));
    const noCasinos = (version: number): ToolInput<"save_rules"> => ({
      base: { kind: "version", version: version as never },
      changes: [{ change: "avoid_add", list: "keywords", text: "casino", note: "" }],
      userSaid: "No casinos.",
    });
    ok(await tools.save_rules(noCasinos(1)));
    expect(err(await tools.save_rules(noCasinos(1)))).toMatchObject({
      code: "stale_rules_version",
      current: { version: 2 },
    });
  });

  it("refuses a pay floor in a new currency and longer letters from the AI while a round is open", async () => {
    const egp = { currency: "EGP", period: "month", scope: { kind: "any" }, floor: 40_000, ask: 45_000 } as const;
    ok(
      await tools.save_rules(
        firstRulesInput({ ...rules, pay: { ...rules.pay, floors: [egp as never], belowFloor: "skip" } }),
      ),
    );
    db.write((w) =>
      w.run("INSERT INTO rounds (id, status, client, started_at) VALUES ('rnd_aaaaaaaa', 'open', '', ?)", NOW),
    );
    const usd = { ...egp, currency: "USD", floor: 1_000, ask: 1_200 };
    const changes: ToolInput<"save_rules">["changes"][] = [
      [{ change: "set_pay", value: { ...rules.pay, floors: [egp, usd] as never, belowFloor: "skip" } }],
      [{ change: "set_writing", value: { ...rules.writing, maxLetterWords: 400 } }],
    ];
    for (const change of changes)
      expect(
        err(
          await tools.save_rules({
            base: { kind: "version", version: 1 as never },
            changes: change,
            userSaid: "Loosen it.",
          }),
        ),
      ).toMatchObject({ code: "loosening_refused_during_round" });
  });
});

describe("answers", () => {
  it("saves an answer once, refuses typed facts, and finds exact matches and lookalikes", async () => {
    const answer = { kind: "yes_no", yes: true } as const;
    const saved = ok(
      await tools.save_answer({
        question: "Are you willing to relocate?",
        answer,
        source: { kind: "user" },
        onExisting: { kind: "fail" },
      }),
    );
    expect(saved).toMatchObject({
      kind: "saved",
      replaced: false,
      answer: { question: "Are you willing to relocate?" },
    });
    expect(
      err(
        await tools.save_answer({
          question: "Are you willing to relocate",
          answer,
          source: { kind: "user" },
          onExisting: { kind: "fail" },
        }),
      ),
    ).toMatchObject({ code: "already_saved", existing: { id: saved.answer.id } });
    expect(
      err(
        await tools.save_answer({
          question: "What is your expected salary?",
          answer: { kind: "number", value: 1 },
          source: { kind: "user" },
          onExisting: { kind: "fail" },
        }),
      ),
    ).toMatchObject({ code: "typed_fact_question", topic: "pay" });
    const replaced = ok(
      await tools.save_answer({
        question: "Are you willing to relocate?",
        answer: { kind: "yes_no", yes: false },
        source: { kind: "user" },
        onExisting: { kind: "replace", answerId: saved.answer.id },
      }),
    );
    expect(replaced).toMatchObject({ replaced: true, answer: { id: saved.answer.id, answer: { yes: false } } });

    const other = { kind: "other" } as const;
    expect(
      ok(
        await tools.find_answer({
          question: "3. Are you willing to relocate?",
          fieldKind: "yes_no",
          options: [],
          topic: other,
        }),
      ),
    ).toMatchObject({ lookup: { kind: "exact" } });
    expect(
      ok(
        await tools.find_answer({
          question: "Willing to relocate to Riyadh?",
          fieldKind: "yes_no",
          options: [],
          topic: other,
        }),
      ),
    ).toMatchObject({ lookup: { kind: "candidates", candidates: [{ answer: { id: saved.answer.id } }] } });
    expect(
      ok(
        await tools.find_answer({ question: "Favourite colour?", fieldKind: "short_text", options: [], topic: other }),
      ),
    ).toEqual({ kind: "answer", lookup: { kind: "none" } });
  });

  it("answers a current salary with what the user earns, never with what they ask for", async () => {
    const floor = { currency: "EGP", period: "month", scope: { kind: "any" }, floor: 60_000, ask: 90_000 } as never;
    const earns = { amount: 75_000, currency: "EGP", period: "month" } as never;
    const pay = { ...rules.pay, floors: [floor], currentSalary: { state: "answered" as const, value: earns } };
    ok(await tools.save_rules(firstRulesInput({ ...rules, pay })));
    const ask = async (question: string, currency = "EGP") => {
      const country = { state: "answered" as const, value: "EG" };
      const topic = { kind: "pay", currency, period: "month", mode: "remote", country } as never;
      return ok(await tools.find_answer({ question, fieldKind: "number", options: [], topic })).lookup;
    };
    expect(await ask("Expected salary")).toMatchObject({ kind: "from_profile", answer: { value: 90_000 } });
    expect(await ask("Current Salary")).toMatchObject({ kind: "from_profile", answer: { value: 75_000 } });
    expect(await ask("Current Salary", "SAR")).toMatchObject({ kind: "profile_gap" });
    expect(await ask("Current and expected salary")).toEqual({ kind: "none" });
  });

  it("finds a skill's years under another spelling, names the known skills when none matches, and reads a years threshold", async () => {
    const yearsOf = (name: string, value: number) => ({
      name,
      standing: "core" as const,
      years: { state: "answered" as const, value },
    });
    ok(
      await tools.save_profile({
        baseRevision: 1 as never,
        sections: [
          {
            section: "skills",
            value: {
              totalYears: { state: "answered", value: 7 },
              items: [yearsOf("Frontend development", 6), yearsOf("LLM", 2), yearsOf("React", 5)],
              languages: [],
              claimsBacked: [],
              claimsAlwaysNo: [],
            },
          },
        ],
        confirm: [],
      }),
    );
    const ask = async (skill: string, question = `Years of ${skill}?`, fieldKind: FieldKind = "number") =>
      ok(
        await tools.find_answer({
          question,
          fieldKind,
          options: fieldKind === "single_choice" ? ["Yes", "No"] : [],
          topic: { kind: "skill_years", skill },
        }),
      ).lookup;
    for (const [skill, value] of [
      ["Front-End Development", 6],
      ["Large Language Models (LLM)", 2],
      ["React.js", 5],
    ] as const)
      expect(await ask(skill)).toMatchObject({ kind: "from_profile", answer: { value } });
    for (const skill of ["React Native", "Web Development"])
      expect(await ask(skill)).toEqual({
        kind: "profile_gap",
        topic: "skill_years",
        section: "skills",
        knownSkills: ["Frontend development", "LLM", "React"],
      });
    const threshold = (n: number) => `Do you have at least ${n} years of professional experience in React?`;
    expect(await ask("React", threshold(5), "yes_no")).toMatchObject({ answer: { kind: "yes_no", yes: true } });
    expect(await ask("React", threshold(6), "yes_no")).toMatchObject({ answer: { kind: "yes_no", yes: false } });
    expect(await ask("React", threshold(6), "single_choice")).toMatchObject({ answer: { option: "No" } });
    expect(await ask("React", "Do you have experience with React?", "yes_no")).toEqual({ kind: "none" });
  });

  it("answers typed topics from the profile, or names the gap", async () => {
    const years = { kind: "skill_years", skill: "React" } as const;
    expect(
      ok(await tools.find_answer({ question: "Years of React?", fieldKind: "number", options: [], topic: years })),
    ).toEqual({ kind: "answer", lookup: { kind: "profile_gap", topic: "skill_years", section: "skills" } });
    ok(
      await tools.save_profile({
        baseRevision: 1 as never,
        sections: [
          {
            section: "skills",
            value: {
              totalYears: { state: "answered", value: 6 },
              items: [{ name: "React", standing: "core", years: { state: "answered", value: 5 } }],
              languages: [],
              claimsBacked: [],
              claimsAlwaysNo: [],
            },
          },
          {
            section: "workRights",
            value: { authorisedIn: ["EG" as never], sponsorshipAnswer: "yes_where_not_authorised", relocation: "no" },
          },
        ],
        confirm: ["workRights"],
      }),
    );
    expect(
      ok(await tools.find_answer({ question: "Years of React?", fieldKind: "number", options: [], topic: years })),
    ).toEqual({
      kind: "answer",
      lookup: { kind: "from_profile", topic: "skill_years", answer: { kind: "number", value: 5 } },
    });
    const sponsorship = { kind: "sponsorship", country: "AE" } as const;
    expect(
      ok(
        await tools.find_answer({
          question: "Do you need sponsorship to work in the UAE?",
          fieldKind: "single_choice",
          options: ["Yes", "No"],
          topic: sponsorship as never,
        }),
      ),
    ).toEqual({
      kind: "answer",
      lookup: { kind: "from_profile", topic: "sponsorship", answer: { kind: "single_choice", option: "Yes" } },
    });
  });

  it("puts typed facts into a choice field's own option, or names every option that could hold it", async () => {
    const before = ok(await tools.get_profile({ parts: ["identity"] }));
    const identity = before.parts[0]?.part === "identity" ? before.parts[0].value : null;
    if (!identity) throw new Error("no identity part");
    const answered = <T>(value: T) => ({ state: "answered" as const, value });
    ok(
      await tools.save_profile({
        baseRevision: before.revision,
        sections: [
          {
            section: "identity",
            value: {
              ...identity,
              fullName: answered("Mona Ali"),
              givenName: answered("Mona"),
              familyName: answered("Ali"),
              phone: answered("+201000000000"),
              city: answered("Cairo"),
              country: answered("EG" as never),
              gender: answered("Female"),
            },
          },
          {
            section: "skills",
            value: { totalYears: answered(4), items: [], languages: [], claimsBacked: [], claimsAlwaysNo: [] },
          },
          {
            section: "availability",
            value: {
              start: answered({ kind: "after_notice", noticeDays: 30 }),
              currentEmployer: { state: "unanswered" },
              currentTitle: { state: "unanswered" },
            },
          },
        ],
        confirm: [],
      }),
    );
    const ask = async (question: string, fieldKind: "single_choice" | "short_text", options: string[] = []) =>
      ok(await tools.find_answer({ question, fieldKind, options })).lookup;
    const chose = (topic: string, option: string) => ({
      kind: "from_profile",
      topic,
      answer: { kind: "single_choice", option },
    });

    const bayt = ["Less than 1 year", "1 to 3 years", "3 to 5 years", "5 to 10 years", "More than 10 years"];
    expect(await ask("Years of experience", "single_choice", bayt)).toEqual(chose("total_years", "3 to 5 years"));
    expect(await ask("Notice Period", "single_choice", ["Immediate", "15 Days", "1 Month", "2 Months"])).toEqual(
      chose("start_date", "1 Month"),
    );
    expect(await ask("Current Location", "single_choice", ["Giza, Egypt", "Cairo, Egypt", "Dubai, UAE"])).toEqual(
      chose("contact", "Cairo, Egypt"),
    );
    expect(await ask("Phone country code", "single_choice", ["Saudi Arabia (+966)", "Egypt (+20)"])).toEqual(
      chose("contact", "Egypt (+20)"),
    );
    expect(await ask("Country", "single_choice", ["Egypt", "Qatar"])).toEqual(chose("contact", "Egypt"));
    expect(await ask("Gender", "single_choice", ["Female", "Male", "Decline to self-identify"])).toEqual(
      chose("contact", "Female"),
    );
    expect(await ask("First Name", "short_text")).toMatchObject({ kind: "from_profile", answer: { text: "Mona" } });
    expect(await ask("Last Name", "short_text")).toMatchObject({ kind: "from_profile", answer: { text: "Ali" } });
    expect(await ask("Country", "short_text")).toMatchObject({ kind: "from_profile", answer: { text: "Egypt" } });

    expect(await ask("Years of experience", "single_choice", ["1-4", "4-6", "7+"])).toEqual({
      kind: "option_candidates",
      topic: "total_years",
      options: ["1-4", "4-6"],
    });
    expect(await ask("Notice Period", "single_choice", ["Immediate", "15 Days"])).toEqual({ kind: "none" });
    expect(await ask("Current Location", "single_choice", ["Giza, Egypt", "Dubai, UAE"])).toEqual({ kind: "none" });
  });

  it("never answers a question that asks the user to sign, from the profile or the answer bank", async () => {
    const before = ok(await tools.get_profile({ parts: ["identity"] }));
    const identity = before.parts[0]?.part === "identity" ? before.parts[0].value : null;
    if (!identity) throw new Error("no identity part");
    ok(
      await tools.save_profile({
        baseRevision: before.revision,
        sections: [{ section: "identity", value: { ...identity, fullName: { state: "answered", value: "Mona Ali" } } }],
        confirm: [],
      }),
    );
    const sign = "Type your full name to sign the statement above";
    ok(
      await tools.save_answer({
        question: "Signature",
        answer: { kind: "short_text", text: "Mona Ali" },
        source: { kind: "user" },
        onExisting: { kind: "fail" },
      }),
    );
    const ask = async (question: string, topic?: { kind: "contact" }) =>
      ok(await tools.find_answer({ question, fieldKind: "short_text", options: [], ...(topic && { topic }) })).lookup;

    expect(await ask(sign)).toEqual({ kind: "none" });
    expect(await ask(sign, { kind: "contact" })).toEqual({ kind: "none" });
    expect(await ask("Signature")).toEqual({ kind: "none" });
    expect(await ask("Full name")).toMatchObject({ kind: "from_profile", answer: { text: "Mona Ali" } });
  });
});

describe("applications", () => {
  it("saves a job once, finds it again by URL, and tells saved from applied", async () => {
    const first = ok(
      await tools.save_job({
        job: job("https://acme.com/careers/1?utm_source=x"),
        as: { kind: "to_apply_later" },
        deadline: { kind: "none" },
      }),
    );
    expect(first).toMatchObject({ kind: "saved", application: { stage: "saved", revision: 1, company: "Acme" } });
    if (first.kind !== "saved") throw new Error("not saved");
    const again = ok(
      await tools.save_job({
        job: job("https://www.acme.com/careers/1/"),
        as: { kind: "to_apply_later" },
        deadline: { kind: "none" },
      }),
    );
    expect(again).toEqual({ kind: "already_recorded", matchedBy: "url", application: first.application });

    const applied = ok(
      await tools.save_job({
        job: job("https://beta.io/jobs/9", "Beta LLC", "Backend Engineer"),
        as: { kind: "applied_by_user", appliedOn: "2026-12-18" as never, cvSent: { kind: "not_recorded" } },
        deadline: { kind: "none" },
      }),
    );
    expect(applied).toMatchObject({ kind: "saved", application: { stage: "applied" } });

    const checked = ok(
      await tools.already_applied({
        jobs: [
          {
            urls: ["https://acme.com/careers/1" as HttpUrl],
            employer: { kind: "named", name: "Acme" },
            title: "Frontend Engineer",
          },
          {
            urls: ["https://beta.io/jobs/9" as HttpUrl],
            employer: { kind: "named", name: "Beta" },
            title: "Backend Engineer",
          },
          {
            urls: ["https://other.board/beta-backend" as HttpUrl],
            employer: { kind: "named", name: "BETA" },
            title: "Backend Engineer (Remote)",
          },
          {
            urls: ["https://beta.io/jobs/10" as HttpUrl],
            employer: { kind: "named", name: "Beta" },
            title: "Data Engineer",
          },
          { urls: ["https://gamma.dev/1" as HttpUrl], employer: { kind: "named", name: "Gamma" }, title: "Engineer" },
        ],
      }),
    );
    expect(checked.jobs.map((j) => j.found)).toEqual([
      "saved_not_applied",
      "same_job",
      "possible_duplicate",
      "same_company_other_role",
      "nothing",
    ]);
  });

  it("moves hiring stages with revisions and keeps the whole history", async () => {
    const saved = ok(
      await tools.save_job({
        job: job("https://acme.com/careers/2"),
        as: { kind: "to_apply_later" },
        deadline: { kind: "none" },
      }),
    );
    if (saved.kind !== "saved") throw new Error("not saved");
    const id = saved.application.id;
    expect(
      err(
        await tools.update_stage({
          applicationId: id,
          baseRevision: 1 as never,
          change: { kind: "stage", stage: "interview" },
          deadline: { kind: "keep" },
          note: "",
        }),
      ),
    ).toMatchObject({ code: "illegal_stage_change", from: "saved", to: "interview" });
    const applied = ok(
      await tools.update_stage({
        applicationId: id,
        baseRevision: 1 as never,
        change: { kind: "stage", stage: "applied" },
        deadline: { kind: "keep" },
        note: "Sent it myself",
      }),
    );
    expect(applied.application).toMatchObject({ stage: "applied", revision: 2 });
    expect(
      err(
        await tools.update_stage({
          applicationId: id,
          baseRevision: 1 as never,
          change: { kind: "stage", stage: "interview" },
          deadline: { kind: "keep" },
          note: "",
        }),
      ),
    ).toMatchObject({ code: "stale_revision", current: 2 });
    ok(
      await tools.update_stage({
        applicationId: id,
        baseRevision: 2 as never,
        change: { kind: "stage", stage: "interview" },
        deadline: { kind: "due", at: "2026-12-24T09:00:00.000Z" as never, what: "First interview" },
        note: "",
      }),
    );
    const detail = ok(await tools.get_application({ applicationId: id })).application;
    expect(detail.history.map((e) => e.to)).toEqual(["saved", "applied", "interview"]);
    expect(detail.state).toMatchObject({ stage: "interview", proof: { kind: "user_said" } });
    expect(detail.deadline).toEqual({ kind: "due", at: "2026-12-24T09:00:00.000Z", what: "First interview" });
    expect(detail.postings).toHaveLength(1);
    expect(detail.postings[0]?.text).toContain("Build the UI");
    expect(detail.urls).toEqual(["https://acme.com/careers/2"]);
    expect(err(await tools.get_application({ applicationId: "app_zzzzzzzz" as never }))).toMatchObject({
      code: "not_found",
      what: "application",
    });
  });
});

describe("check_titles", () => {
  const target = (name: string) => ({ name, wordings: [], searchAlone: true });
  const sent = async (n: number, title: string, employer?: ToolInput<"save_job">["job"]["employer"]) =>
    ok(
      await tools.save_job({
        job: { ...job(`https://acme.example/jobs/${n}`, `Company ${n}`, title), ...(employer && { employer }) },
        as: { kind: "applied_by_user", appliedOn: "2026-12-18" as never, cvSent: { kind: "not_recorded" } },
        deadline: { kind: "none" },
      }),
    );

  it("says there is nothing to compare with before the first application, not a perfect score", async () => {
    ok(
      await tools.save_job({
        job: job("https://acme.example/jobs/9"),
        as: { kind: "to_apply_later" },
        deadline: { kind: "none" },
      }),
    );
    expect(ok(await tools.check_titles({ titles: [target("Frontend Engineer")] }))).toEqual({
      kind: "no_past_applications",
    });
  });

  it("checks proposed titles against the applications really sent, before any rules are saved", async () => {
    await sent(1, "Frontend Engineer");
    await sent(2, "Product Engineer");
    await sent(3, "Product Engineer", { kind: "hidden", shownAs: "Confidential" });
    ok(
      await tools.save_job({
        job: job("https://acme.example/jobs/9", "Later Ltd", "Data Engineer"),
        as: { kind: "to_apply_later" },
        deadline: { kind: "none" },
      }),
    );
    expect(ok(await tools.check_titles({ titles: [target("Frontend Engineer")] }))).toEqual({
      kind: "compared",
      pastApplications: 3,
      matched: 1,
      missed: 2,
      missedTitles: [{ title: "Product Engineer", count: 2 }],
      titlesLeftOut: 0,
    });
    const full = ok(await tools.check_titles({ titles: [target("Frontend Engineer"), target("Product Engineer")] }));
    expect(full).toMatchObject({ kind: "compared", pastApplications: 3, matched: 3, missed: 0, missedTitles: [] });
  });

  it("leaves out a claim that nobody confirmed as sent", async () => {
    ok(await tools.save_rules(firstRules));
    const claim = await tools.claim_application({
      origin: { kind: "elsewhere" },
      job: job("https://acme.example/jobs/1", "Acme", "Design Lead"),
      resolvedAsks: [],
    });
    expect(ok(claim).kind).toBe("claimed");
    expect(ok(await tools.check_titles({ titles: [target("Design Lead")] })).kind).toBe("no_past_applications");
  });
});

describe("leads", () => {
  it("needs rules first, then finds, ranks and saves leads from the public feeds", async () => {
    expect(err(await tools.find_jobs({ limit: 5 }))).toMatchObject({ code: "not_onboarded" });
    ok(await tools.save_rules(firstRules));
    const found = ok(await tools.find_jobs({ limit: 5 }));
    expect(found.leads.length).toBeGreaterThan(0);
    const lead = found.leads[0];
    if (!lead) throw new Error("no lead");
    expect(lead).toMatchObject({ source: { kind: "feed" }, decision: { kind: "new" }, rank: { kind: "ranked" } });
    expect(lead.title).toMatch(/design lead/i);
    expect(lead.attribution.length).toBeGreaterThan(0);

    const decided = ok(await tools.decide_job_match({ leadId: lead.id, decision: "saved" }));
    expect(decided.lead.decision).toMatchObject({ kind: "saved" });
    const applicationId = decided.lead.decision.kind === "saved" ? decided.lead.decision.applicationId : undefined;
    if (!applicationId) throw new Error("not saved");
    const detail = ok(await tools.get_application({ applicationId })).application;
    expect(detail.state.stage).toBe("saved");
    expect(detail.postings[0]?.text).toContain(lead.title);
    expect(err(await tools.decide_job_match({ leadId: "lead_zzzzzzzz" as never, decision: "skipped" }))).toMatchObject({
      code: "not_found",
      what: "lead",
    });
  });

  it("watches a company board once", async () => {
    const input = { ats: "greenhouse", boardToken: "acme", name: "Acme" } as const;
    const first = ok(await tools.watch_company(input));
    expect(first).toEqual({ kind: "watching", company: { ...input, addedAt: NOW } });
    expect(ok(await tools.watch_company({ ...input, name: "Acme Corp" })).company).toMatchObject({
      name: "Acme Corp",
      addedAt: NOW,
    });
  });
});

describe("text and playbooks", () => {
  it("checks a text against the field's limit and the writing rules", async () => {
    const out = ok(
      await tools.check_text({
        text: "one two three",
        kind: "body",
        limit: { kind: "words", max: 2 },
        coverLetter: false,
      }),
    );
    expect(out).toMatchObject({
      kind: "checked",
      check: { passes: false, words: 3, maxWords: 2, overBy: { words: 1 } },
    });
    const hit = ok(
      await tools.check_text({ text: "I leveraged it.", kind: "body", limit: { kind: "none" }, coverLetter: false }),
    );
    expect(hit.check.hits).toMatchObject([{ rule: "inflated_verb", start: 2, end: 11, text: "leveraged" }]);
  });

  it("serves the search playbook to a searcher", async () => {
    const { text } = ok(await tools.get_playbook({ name: "search" }));
    expect(text).toContain("get_site_guide");
    expect(text).not.toContain("later Shukatsu version");
  });

  it("serves the steps for a site Shukatsu has no guide for", async () => {
    const { text } = ok(await tools.get_playbook({ name: "site_research" }));
    for (const step of ["save_site_guide", "grouped", "search_each", "open_app"]) expect(text).toContain(step);
  });

  it("serves the round playbook", async () => {
    const playbook = ok(await tools.get_playbook({ name: "round" }));
    expect(playbook.kind).toBe("playbook");
    expect(playbook.text.length).toBeGreaterThan(100);
  });
});

describe("database failures", () => {
  it("answer update_required when the file is newer than the code", async () => {
    const folder = openDataFolder(root);
    const old = openDatabase(folder.databaseFile, { now: () => NOW, migrations: [] });
    const stale = createServices({ db: old, folder, fetch: feeds, openApp: notHere }).as("ai");
    expect(err(await stale.get_profile({ parts: ["identity"] }))).toMatchObject({
      code: "update_required",
      fileSchemaVersion: migrations.length,
      serverSchemaVersion: 0,
    });
    old.close();
  });
});
