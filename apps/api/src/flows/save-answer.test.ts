import { join } from "node:path";
import type { AnswerFact, AnswerId, AnswerSource, AnswerValue, HttpUrl, SavedAnswer } from "@shukatsu/shared/domain";
import type { ToolInput } from "@shukatsu/shared/tools";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { err, firstRules, type Harness, HOUR, job, later, ok, openHarness } from "../../test/round-fixtures";

const cvFixture = new URL("../../test/fixtures/cv/one-column.pdf", import.meta.url).pathname;
const YES: AnswerValue = { kind: "yes_no", yes: true };
const RELOCATE = "Are you willing to relocate?";
const REWORDED = "Would you be open to relocation?";

let h: Harness;
beforeEach(() => {
  h = openHarness("answers");
});
afterEach(() => h.close());

const send = (question: string, answer: AnswerValue | undefined, source: AnswerSource) =>
  h.ai.save_answer({ question, ...(answer && { answer }), source, onExisting: { kind: "fail" } });
const save = async (question: string, answer: AnswerValue): Promise<SavedAnswer> =>
  ok(await send(question, answer, { kind: "user" })).answer;
const match = (question: string, answerId: AnswerId) => send(question, undefined, { kind: "same_question", answerId });
const workOut = (question: string, answer: AnswerValue, ...facts: AnswerFact[]) =>
  send(question, answer, { kind: "from_facts", facts });
const replace = (old: SavedAnswer, answer: AnswerValue, question = old.question) =>
  h.ai.save_answer({
    question,
    answer,
    source: { kind: "user" },
    onExisting: { kind: "replace", answerId: old.id },
  });
const fromAnswer = (answerId: AnswerId, quote: string): AnswerFact => ({ where: { kind: "answer", answerId }, quote });
const fromProfile = (part: "skills" | "identity" | "rules", quote: string): AnswerFact => ({
  where: { kind: "profile", part },
  quote,
});
const find = async (question: string, extra: Partial<ToolInput<"find_answer">> = {}) => {
  const found = ok(await h.ai.find_answer({ question, fieldKind: "yes_no", options: [], ...extra }));
  return found.lookup;
};
const questions = async () => {
  const [part] = ok(await h.ai.get_profile({ parts: ["answers"] })).parts;
  if (part?.part !== "answers") throw new Error("no answers part");
  return part.answers.map((a) => a.question);
};
const saveSkills = async (
  value: Partial<Extract<ToolInput<"save_profile">["sections"][number], { section: "skills" }>["value"]>,
) => {
  const { revision } = ok(await h.ai.get_profile({ parts: ["skills"] }));
  const skills = {
    totalYears: { state: "unanswered" },
    items: [],
    languages: [],
    claimsBacked: [],
    claimsAlwaysNo: [],
  } as const;
  ok(
    await h.ai.save_profile({
      baseRevision: revision,
      sections: [
        {
          section: "skills",
          value: { ...skills, items: [], languages: [], claimsBacked: [], claimsAlwaysNo: [], ...value },
        },
      ],
      confirm: [],
    }),
  );
};

describe("the same question in other words", () => {
  it("copies the saved answer, and the reworded question is then exact", async () => {
    const original = await save(RELOCATE, YES);
    expect(await find(REWORDED)).toMatchObject({ kind: "none" });
    expect(await find("Would you be willing to relocate to join us?")).toMatchObject({
      kind: "candidates",
      candidates: [{ answer: { id: original.id }, reusable: true }],
    });
    const copy = ok(await match(REWORDED, original.id)).answer;
    expect(copy).toMatchObject({ answer: YES, source: { kind: "same_question", answerId: original.id } });
    expect(await find(REWORDED)).toMatchObject({ kind: "exact", answer: { id: copy.id } });
  });

  it("links a wording of a wording to the original", async () => {
    const original = await save(RELOCATE, YES);
    const first = ok(await match(REWORDED, original.id)).answer;
    const second = ok(await match("Can you move for this job?", first.id)).answer;
    expect(second.source).toEqual({ kind: "same_question", answerId: original.id });
  });

  it("refuses another number, a negation, another skill, a signature, a typed fact, an unknown id and a repeat", async () => {
    const team = await save("Have you led a team of three?", YES);
    const travel = await save("Can you travel?", YES);
    const react = await save("Do you have experience with React?", YES);
    for (const [question, saved] of [
      ["Did you lead a team of ten?", team],
      ["Are you unable to travel?", travel],
      ["Do you have experience with Angular?", react],
    ] as const)
      expect(err(await match(question, saved.id))).toMatchObject({
        code: "different_question",
        existing: { id: saved.id },
      });
    expect(err(await match("I certify that I can travel", travel.id))).toMatchObject({ code: "signature_question" });
    const signed = await save("Type your name to sign", { kind: "short_text", text: "Mona Ali" });
    expect(err(await match("Who is applying?", signed.id))).toMatchObject({ code: "different_question" });
    expect(err(await match("What is your notice period?", travel.id))).toMatchObject({ code: "typed_fact_question" });
    expect(err(await match("Can you go on trips?", "ans_missing00" as AnswerId))).toMatchObject({ code: "not_found" });
    expect(err(await match("can you travel", travel.id))).toMatchObject({ code: "already_saved" });
    expect(await questions()).toHaveLength(4);
  });

  it("fills a choice only when the field offers the saved option", async () => {
    const hear = await save("How did you hear about us?", { kind: "single_choice", option: "LinkedIn" });
    const asked = "Where did you hear about this job?";
    ok(await match(asked, hear.id));
    const lookup = (options: string[]) => find(asked, { fieldKind: "single_choice", options });
    expect(await lookup(["LINKEDIN", "Indeed"])).toMatchObject({ kind: "exact" });
    expect(await lookup(["Indeed", "Referral"])).toMatchObject({
      kind: "candidates",
      candidates: [{ answer: { id: hear.id }, reusable: false }],
    });
  });

  it("follows a replaced original, and goes when the original is deleted or asks something else", async () => {
    const original = await save(RELOCATE, YES);
    ok(await match(REWORDED, original.id));
    ok(await replace(original, { kind: "yes_no", yes: false }));
    expect(await find(REWORDED)).toMatchObject({ kind: "exact", answer: { answer: { yes: false } } });
    ok(await replace(original, YES, "Would you move abroad?"));
    expect(await questions()).toEqual(["Would you move abroad?"]);
    ok(await match("Would you live abroad?", original.id));
    expect(h.services.web.deleteAnswer(original.id)).toBe(true);
    expect(await questions()).toEqual([]);
  });

  it("becomes the user's own when they replace one wording, and keeps their other-kind answer when the original changes kind", async () => {
    const original = await save(RELOCATE, YES);
    const copy = ok(await match(REWORDED, original.id)).answer;
    const own = ok(await replace(copy, { kind: "yes_no", yes: false })).answer;
    expect(own.source).toEqual({ kind: "user" });
    ok(await match("Can you move for this job?", original.id));
    const typed = await save("Can you move for this job?", { kind: "short_text", text: "Only to Dubai" });
    ok(await replace(original, { kind: "short_text", text: "Yes, anywhere" }));
    expect(await find(REWORDED)).toMatchObject({ answer: { answer: { yes: false } } });
    expect(await find("Can you move for this job?", { fieldKind: "short_text" })).toMatchObject({
      answer: { id: typed.id, answer: { text: "Only to Dubai" } },
    });
  });
});

describe("an answer worked out from the user's facts", () => {
  it("accepts a quote from a saved answer, the profile, the rules and a kept CV", async () => {
    ok(await h.ai.save_rules(firstRules));
    await saveSkills({
      languages: [{ language: "Arabic", level: "native" }],
      claimsBacked: ["Led a frontend team through a redesign"],
    });
    const tools = await save("Which AI tools do you use?", { kind: "short_text", text: "Claude Code and Codex" });
    const out = await h.ai.read_cv({
      path: cvFixture as never,
      userSaid: cvFixture,
      keep: { kind: "as_resume_file", label: "CV", makeDefault: true },
    });
    const read = ok(out);
    if (read.stored.kind !== "kept") throw new Error("not kept");
    const line = read.sections.find((s) => s.heading === "experience")?.text.split("\n")[0] as string;
    const cases: [string, AnswerFact][] = [
      ["Have you used an AI coding assistant?", fromAnswer(tools.id, "claude code")],
      ["Are you proficient in Arabic?", fromProfile("skills", '"language":"Arabic","level":"native"')],
      ["Do you speak Arabic?", fromProfile("skills", "Arabic native")],
      ["Have you led a team?", fromProfile("skills", "Led a frontend team")],
      ["Do you look for frontend roles?", fromProfile("rules", "Frontend Engineer")],
      ["Have you held a job before?", { where: { kind: "resume_file", id: read.stored.resumeFile.id }, quote: line }],
    ];
    for (const [question, fact] of cases) {
      expect(ok(await workOut(question, YES, fact)).answer.source).toEqual({ kind: "from_facts", facts: [fact] });
      expect(await find(question)).toMatchObject({ kind: "exact", answer: { answer: YES } });
    }
  });

  it("refuses an invented quote, a field name, a question with no answer in it, a word cut short and a dead place", async () => {
    await saveSkills({ languages: [{ language: "Arabic", level: "native" }] });
    const cloud = await save("Have you run Kubernetes in production?", { kind: "yes_no", yes: false });
    for (const fact of [
      fromProfile("skills", "French native"),
      fromProfile("skills", "claimsBacked"),
      fromProfile("skills", "Arab"),
      fromProfile("skills", "."),
      fromProfile("rules", "Frontend Engineer"),
      fromAnswer(cloud.id, "Kubernetes in production"),
    ])
      expect(err(await workOut("Do you know this?", YES, fromProfile("skills", "Arabic"), fact))).toMatchObject({
        code: "quote_not_found",
        fact,
      });
    ok(await workOut("Do you know this?", YES, fromAnswer(cloud.id, "Kubernetes in production? No")));
    const missing: AnswerFact = { where: { kind: "resume_file", id: "res_missing00" as never }, quote: "Led a team" };
    expect(err(await workOut("Have you led?", YES, missing))).toMatchObject({ code: "not_found", what: "resume_file" });
    expect(err(await workOut("Have you led?", YES, fromAnswer("ans_missing00" as AnswerId, "Yes")))).toMatchObject({
      code: "not_found",
      what: "answer",
    });
  });

  it("takes a claim the user always answers No to for a no, never for a yes", async () => {
    await saveSkills({ claimsAlwaysNo: ["Trained machine learning models"] });
    const fact = fromProfile("skills", "Trained machine learning models");
    expect(err(await workOut("Have you trained models?", YES, fact))).toMatchObject({ code: "quote_not_found" });
    ok(await workOut("Have you trained models?", { kind: "yes_no", yes: false }, fact));
  });

  it("refuses a number no quote holds", async () => {
    await saveSkills({ claimsBacked: ["Led a team of 6 engineers"] });
    const fact = fromProfile("skills", "Led a team of 6 engineers");
    const size = "What was the size of your largest team?";
    expect(err(await workOut(size, { kind: "number", value: 8 }, fact))).toMatchObject({
      code: "number_not_quoted",
      number: 8,
    });
    expect(err(await workOut(size, { kind: "single_choice", option: "5-10 people" }, fact))).toMatchObject({
      code: "number_not_quoted",
    });
    expect(err(await workOut(size, { kind: "short_text", text: "Six, then twelve" }, fact))).toMatchObject({
      number: 12,
    });
    ok(await workOut(size, { kind: "number", value: 6 }, fact));
  });

  it("refuses a question to sign, a typed fact, a generated-sounding text and an answer that was itself worked out", async () => {
    await saveSkills({ claimsBacked: ["Led a frontend team"] });
    const fact = fromProfile("skills", "Led a frontend team");
    expect(err(await workOut("I declare that I led a team", YES, fact))).toMatchObject({ code: "signature_question" });
    expect(err(await workOut("Do you need visa sponsorship?", YES, fact))).toMatchObject({
      code: "typed_fact_question",
    });
    const generated = { kind: "short_text", text: "I am a passionate leader who leveraged teams!" } as const;
    expect(err(await workOut("Describe your leadership", generated, fact))).toMatchObject({
      code: "text_rules_failed",
    });
    const led = ok(await workOut("Have you led a team?", YES, fact)).answer;
    expect(err(await workOut("Are you a leader?", YES, fromAnswer(led.id, "Yes")))).toMatchObject({
      code: "quote_not_found",
    });
  });

  it("goes when the answer it quotes is replaced or deleted, with its own other wordings", async () => {
    for (const end of [
      (a: SavedAnswer) => replace(a, { kind: "short_text", text: "None" }),
      async (a: SavedAnswer) => h.services.web.deleteAnswer(a.id),
    ]) {
      const tools = await save("Which AI tools do you use?", { kind: "short_text", text: "Claude Code" });
      const wording = ok(await match("Name the AI tools you use", tools.id)).answer;
      const used = ok(await workOut("Have you used an AI assistant?", YES, fromAnswer(wording.id, "Claude Code")));
      expect(used.answer.source).toMatchObject({ facts: [{ where: { answerId: tools.id } }] });
      ok(await match("Did you use any AI assistant?", used.answer.id));
      await end(tools);
      expect((await questions()).filter((q) => q.includes("assistant"))).toEqual([]);
      h.services.web.deleteAnswer(tools.id);
    }
  });

  it("goes when the profile no longer says what it quotes, and stays when something else changes", async () => {
    await saveSkills({ languages: [{ language: "Arabic", level: "native" }] });
    ok(await workOut("Do you speak Arabic?", YES, fromProfile("skills", "Arabic")));
    await saveSkills({ languages: [{ language: "Arabic", level: "basic" }] });
    expect(await questions()).toEqual(["Do you speak Arabic?"]);
    await saveSkills({ languages: [{ language: "French", level: "basic" }] });
    expect(await questions()).toEqual([]);
  });

  it("becomes the user's when they change it, and then outlives the fact", async () => {
    const tools = await save("Which AI tools do you use?", { kind: "short_text", text: "Claude Code" });
    const used = ok(await workOut("Have you used an AI assistant?", YES, fromAnswer(tools.id, "Claude Code"))).answer;
    expect(ok(await replace(used, { kind: "yes_no", yes: false })).answer.source).toEqual({ kind: "user" });
    h.services.web.deleteAnswer(tools.id);
    expect(await questions()).toEqual(["Have you used an AI assistant?"]);
  });
});

describe("in a round", () => {
  const url = "https://www.linkedin.com/jobs/view/4000000077/" as HttpUrl;
  const site = "linkedin" as never;

  it("counts neither as the user's help, and finish_round lists both for the user to check", async () => {
    ok(await h.ai.save_rules(firstRules));
    await saveSkills({ claimsBacked: ["Led a frontend team"] });
    const before = await save(RELOCATE, YES);
    ok(await workOut("Do you lead?", YES, fromProfile("skills", "Led a frontend team")));
    h.clock.now = later(h.clock.now, HOUR);
    const round = ok(
      await h.ai.start_round({ sites: { kind: "only", siteIds: [site] }, lookBack: [{ siteId: site, days: 7 }] }),
    );
    const claimed = ok(
      await h.ai.claim_application({
        job: job([url]),
        origin: { kind: "round", roundId: round.roundId, siteId: site },
        resolvedAsks: [],
      } as never),
    );
    if (claimed.kind !== "claimed") throw new Error(JSON.stringify(claimed));
    h.clock.now = later(h.clock.now, HOUR);
    const matched = ok(await match(REWORDED, before.id)).answer;
    const led = ok(await workOut("Have you led a team?", YES, fromProfile("skills", "Led a frontend team"))).answer;
    const sent = ok(
      await h.ai.confirm_application({
        applicationId: claimed.applicationId,
        outcome: {
          kind: "submitted",
          successMarker: "Application sent",
          cvSent: { kind: "site_profile" },
          help: [],
          formQuestions: [REWORDED, "Have you led a team?"],
          textsSent: [],
          pagePdf: { kind: "none" },
        },
      }),
    );
    expect(sent.kind).toBe("applied");
    const detail = ok(await h.ai.get_application({ applicationId: claimed.applicationId })).application;
    expect(detail.help).toEqual([]);
    expect(
      ok(await h.ai.finish_round({ roundId: round.roundId }))
        .answersToCheck.map((a) => a.id)
        .sort(),
    ).toEqual([matched.id, led.id].sort());
  });
});

it("carries wordings and worked-out answers through an export and import", async () => {
  const tools = await save("Which AI tools do you use?", { kind: "short_text", text: "Claude Code" });
  ok(await match("Name the AI tools you use", tools.id));
  ok(await workOut("Have you used an AI assistant?", YES, fromAnswer(tools.id, "Claude Code")));
  const file = join(h.root, "export.db");
  await h.services.web.exportTo(file);
  h.services.web.deleteAnswer(tools.id);
  expect(await questions()).toEqual([]);
  await h.services.web.importFrom(file);
  expect(await questions()).toHaveLength(3);
  h.services.web.deleteAnswer(tools.id);
  expect(await questions()).toEqual([]);
});
