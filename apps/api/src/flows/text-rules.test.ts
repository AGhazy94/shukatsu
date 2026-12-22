import type { RoundId, RulesVersion, SiteId, Writing } from "@shukatsu/shared/domain";
import type { ToolInput } from "@shukatsu/shared/tools";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { err, firstRules, type Harness, job, LINKEDIN, ok, openHarness, rules } from "../../test/round-fixtures";

const GENERATED = "I am writing to express my interest. I am a passionate, results-driven engineer!";
const HAND_WRITTEN = "I built the checkout in React at Delta and cut failed orders by half.";

let h: Harness;
let roundId: RoundId;
const linkedin = "linkedin" as SiteId;

beforeEach(async () => {
  h = openHarness("text-rules");
  ok(await h.ai.save_rules(firstRules));
  roundId = ok(
    await h.ai.start_round({ sites: { kind: "only", siteIds: [linkedin] }, lookBack: [{ siteId: linkedin, days: 2 }] }),
  ).roundId as RoundId;
});
afterEach(() => h.close());

async function claimed() {
  const out = ok(
    await h.ai.claim_application({
      origin: { kind: "round", roundId, siteId: linkedin },
      job: job([LINKEDIN.view]),
      resolvedAsks: [],
    }),
  );
  if (out.kind !== "claimed") throw new Error(`expected a claim, got ${out.kind}`);
  return out.applicationId;
}

const submitted = (
  applicationId: string,
  textsSent: ToolInput<"confirm_application">["outcome"] extends infer O
    ? O extends { kind: "submitted"; textsSent: infer T }
      ? T
      : never
    : never,
): ToolInput<"confirm_application"> => ({
  applicationId: applicationId as never,
  outcome: {
    kind: "submitted",
    successMarker: "Your application was sent",
    cvSent: { kind: "site_profile" },
    pagePdf: { kind: "none" },
    formQuestions: [],
    help: [],
    textsSent,
  },
});

describe("tools that store text refuse a failing text", () => {
  it("save_answer refuses a generated-sounding answer and keeps a hand-written one", async () => {
    const refused = err(
      await h.ai.save_answer({
        question: "Why do you want this job?",
        answer: { kind: "long_text", text: GENERATED },
        source: { kind: "user" },
        onExisting: { kind: "fail" },
      }),
    );
    expect(refused).toMatchObject({ code: "text_rules_failed", texts: [{ field: "answer" }] });
    if (refused.code !== "text_rules_failed") throw new Error("unreachable");
    expect(refused.texts[0]?.check.hits.map((x) => x.rule)).toEqual(
      expect.arrayContaining(["letter_opener", "stock_trait", "exclamation"]),
    );
    expect(h.db.read((r) => r.all("SELECT * FROM answers"))).toEqual([]);
    ok(
      await h.ai.save_answer({
        question: "Why do you want this job?",
        answer: { kind: "long_text", text: HAND_WRITTEN },
        source: { kind: "user" },
        onExisting: { kind: "fail" },
      }),
    );
  });

  it("confirm_application refuses a failing letter, leaves the claim open, and keeps a passing one", async () => {
    const id = await claimed();
    const letter = { kind: "cover_letter", question: "", text: GENERATED, limit: { kind: "none" } } as const;
    expect(err(await h.ai.confirm_application(submitted(id, [letter])))).toMatchObject({
      code: "text_rules_failed",
      texts: [{ field: "textsSent[0]" }],
    });
    expect(ok(await h.ai.get_application({ applicationId: id as never })).application.state.stage).toBe("submitting");

    const tooLong = {
      kind: "essay_answer",
      question: "Tell us about you",
      text: HAND_WRITTEN,
      limit: { kind: "words", max: 5 },
    } as const;
    expect(err(await h.ai.confirm_application(submitted(id, [tooLong])))).toMatchObject({
      code: "text_rules_failed",
      texts: [{ field: "textsSent[0]", check: { maxWords: 5 } }],
    });

    ok(await h.ai.confirm_application(submitted(id, [{ ...letter, text: HAND_WRITTEN }])));
    const detail = ok(await h.ai.get_application({ applicationId: id as never })).application;
    expect(detail.state.stage).toBe("applied");
    expect(detail.textsSent).toEqual([{ kind: "cover_letter", question: "", text: HAND_WRITTEN }]);
  });

  it("refuses a failing note on update_stage, a not-sent claim, skip_job and finish_site", async () => {
    const id = await claimed();
    expect(
      err(
        await h.ai.confirm_application({
          applicationId: id as never,
          outcome: { kind: "not_submitted", reason: "site_error", note: "Moreover, it was pivotal!", help: [] },
        }),
      ),
    ).toMatchObject({ code: "text_rules_failed", texts: [{ field: "note" }] });
    ok(
      await h.ai.confirm_application({
        applicationId: id as never,
        outcome: { kind: "not_submitted", reason: "site_error", note: "The form would not load.", help: [] },
      }),
    );
    const app = ok(await h.ai.get_application({ applicationId: id as never })).application;
    expect(
      err(
        await h.ai.update_stage({
          applicationId: id as never,
          baseRevision: app.revision,
          change: { kind: "deadline_only" },
          deadline: { kind: "keep" },
          note: "I hope this helps.",
        }),
      ),
    ).toMatchObject({ code: "text_rules_failed", texts: [{ field: "note" }] });

    expect(
      err(
        await h.ai.skip_job({
          roundId,
          siteId: linkedin,
          jobs: [
            {
              url: "https://www.linkedin.com/jobs/view/4099999999/" as never,
              employer: { kind: "named", name: "Acme" },
              title: "Backend Engineer",
              why: { kind: "skipped", reason: "other", note: "A pivotal role — not for me." },
            },
          ],
        }),
      ),
    ).toMatchObject({ code: "text_rules_failed", texts: [{ field: "jobs[0].why.note" }] });

    expect(
      err(
        await h.ai.finish_site({
          roundId,
          siteId: linkedin,
          outcome: { kind: "stopped", reason: "rate_limited", note: "Studies show the site is slow." },
          help: [],
        }),
      ),
    ).toMatchObject({ code: "text_rules_failed", texts: [{ field: "outcome.note" }] });
  });
});

const words = (n: number) => Array.from({ length: n }, (_, i) => `w${i}`).join(" ");

describe("confirm_application keeps to the writing permissions", () => {
  const setWriting = async (writing: Partial<Writing>) =>
    ok(
      await h.ai.save_rules({
        base: { kind: "version", version: 1 as RulesVersion },
        changes: [{ change: "set_writing", value: { ...rules.writing, ...writing } }],
        userSaid: "Change my writing rules.",
      }),
    );

  it("refuses a cover letter when cover letters are never written, naming the rule, and leaves the claim open", async () => {
    await setWriting({ coverLetters: "never" });
    const id = await claimed();
    const letter = { kind: "cover_letter", question: "", text: HAND_WRITTEN, limit: { kind: "none" } } as const;
    expect(err(await h.ai.confirm_application(submitted(id, [letter])))).toMatchObject({
      code: "writing_not_allowed",
      field: "textsSent[0]",
      rule: "writing.coverLetters",
    });
    expect(ok(await h.ai.get_application({ applicationId: id as never })).application.state.stage).toBe("submitting");
    const essay = { kind: "essay_answer", question: "Why us?", text: HAND_WRITTEN, limit: { kind: "none" } } as const;
    ok(await h.ai.confirm_application(submitted(id, [essay])));
  });

  it("refuses an essay answer when essays are never written, naming the rule", async () => {
    await setWriting({ essayAnswers: "never" });
    const id = await claimed();
    const letter = { kind: "cover_letter", question: "", text: HAND_WRITTEN, limit: { kind: "none" } } as const;
    const essay = { kind: "essay_answer", question: "Why us?", text: HAND_WRITTEN, limit: { kind: "none" } } as const;
    expect(err(await h.ai.confirm_application(submitted(id, [letter, essay])))).toMatchObject({
      code: "writing_not_allowed",
      field: "textsSent[1]",
      rule: "writing.essayAnswers",
    });
    expect(ok(await h.ai.get_application({ applicationId: id as never })).application.state.stage).toBe("submitting");
  });

  it("holds a letter to the user's maxLetterWords, but not an essay", async () => {
    await setWriting({ maxLetterWords: 60 });
    const id = await claimed();
    const letter = { kind: "cover_letter", question: "", text: words(61), limit: { kind: "none" } } as const;
    expect(err(await h.ai.confirm_application(submitted(id, [letter])))).toMatchObject({
      code: "text_rules_failed",
      texts: [{ field: "textsSent[0]", check: { maxWords: 60, overBy: { words: 1 } } }],
    });
    const essay = { kind: "essay_answer", question: "Why us?", text: words(61), limit: { kind: "none" } } as const;
    ok(await h.ai.confirm_application(submitted(id, [essay, { ...letter, text: words(60) }])));
  });

  it("check_text applies maxLetterWords to a cover letter only", async () => {
    await setWriting({ maxLetterWords: 60 });
    const check = async (coverLetter: boolean) =>
      ok(await h.ai.check_text({ text: words(61), kind: "body", limit: { kind: "none" }, coverLetter })).check;
    expect(await check(true)).toMatchObject({ passes: false, maxWords: 60 });
    expect(await check(false)).toMatchObject({ passes: true, maxWords: 99 });
  });
});
