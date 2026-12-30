import type {
  ApplicationId,
  AskReason,
  AvoidEntry,
  HttpUrl,
  JobSeen,
  Rules,
  ScreeningId,
} from "@shukatsu/shared/domain";
import { normaliseUrl } from "@shukatsu/shared/rules/identity";
import { firstRulesInput, sampleRules, today } from "@shukatsu/shared/testing/rules";
import { get_application } from "@shukatsu/shared/tools";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { type Harness, job, ok, openHarness } from "../../test/round-fixtures";

let h: Harness;
beforeEach(() => {
  h = openHarness("claim-asks");
});
afterEach(() => h.close());

const entry = (text: string): AvoidEntry => ({ text, note: "", addedOn: today });
const onboard = async (over: Partial<Rules>) =>
  ok(
    await h.ai.save_rules(
      firstRulesInput(
        sampleRules({
          targets: {
            titles: [{ name: "Frontend Engineer", wordings: [], searchAlone: true }],
            employmentTypes: ["full_time"],
            yearsAsk: { kind: "apply_anyway" },
            otherRoleAtCompany: "ask",
          },
          places: { remote: { kind: "anywhere" }, inPerson: [], residencyLocked: "ask", remoteSearchIn: [] },
          ...over,
        }),
      ),
    ),
  );

const claim = (seen: JobSeen, resolvedAsks: string[] = []) =>
  h.ai.claim_application({ origin: { kind: "elsewhere" }, job: seen, resolvedAsks: resolvedAsks as never });

const readsBack = async (applicationId: ApplicationId) => {
  const result = ok(await h.ai.get_application({ applicationId }));
  expect(get_application.output.safeParse({ result }).success).toBe(true);
  return result.application;
};

describe("asks past the tenth", () => {
  it("asks about a residency lock however many avoid-list substring hits come with it", async () => {
    await onboard({
      avoid: { titles: [], fields: ["crypto", "war", "arms", "oil", "bet"].map(entry), companies: [], keywords: [] },
    });
    const seen = {
      ...job(["https://careers.example.com/jobs/1"]),
      postingText:
        "Our software team builds cryptography for payment platforms and server farms and the alphabet of our rewards toil. Candidates must live in the United Kingdom.",
      formQuestions: [
        "Which software platforms or server farms have you built with cryptography, rewards or alphabet indexes, and how did you handle the toil?",
      ],
    };
    const asked = ok(await claim(seen));
    if (asked.kind !== "ask") throw new Error(`expected an ask, got ${asked.kind}`);
    expect(asked.reasons[0]).toEqual({ code: "residency_locked", requires: ["GB"] });
    expect(asked.reasons.filter((r) => r.code === "field_unclear")).toHaveLength(5);
  });

  it("claims a job with an untargeted title when the AI says why it fits, and asks without it", async () => {
    await onboard({});
    const seen = { ...job(["https://careers.example.com/jobs/9"]), title: "Workflows and Integrations" };
    expect(ok(await claim(seen))).toMatchObject({ kind: "ask", reasons: [{ code: "title_not_targeted" }] });
    const fits = await h.ai.claim_application({
      origin: { kind: "elsewhere" },
      job: seen,
      resolvedAsks: [],
      titleFits: "Asks for React and Stripe billing, both in the profile.",
    });
    expect(ok(fits)).toMatchObject({ kind: "claimed" });
  });

  it("claims a job by the ask that kept it, without the posting again, and refuses an id that kept none", async () => {
    await onboard({});
    const seen = { ...job(["https://careers.example.com/jobs/12"]), title: "Workflows and Integrations" };
    const asked = ok(await claim(seen));
    if (asked.kind !== "ask") throw new Error(`expected an ask, got ${asked.kind}`);
    const again = (askedAs: string) =>
      h.ai.claim_application({
        origin: { kind: "elsewhere" },
        askedAs: askedAs as ScreeningId,
        resolvedAsks: [],
        titleFits: "Asks for React and Stripe billing, both in the profile.",
      });
    expect(await again("scr_nosuchask")).toMatchObject({ error: { code: "ask_not_for_this_job" } });
    const claimed = ok(await again(asked.screeningId));
    if (claimed.kind !== "claimed") throw new Error(`expected a claim, got ${claimed.kind}`);
    const kept = await readsBack(claimed.applicationId);
    expect(kept).toMatchObject({ title: seen.title });
    expect(h.db.read((r) => r.get("SELECT text FROM postings WHERE id = ?", claimed.postingId)?.text)).toBe(
      seen.postingText,
    );
  });

  it("asks about a currency without a floor once in a round", async () => {
    const floor = { currency: "EGP", period: "month", scope: { kind: "any" }, floor: 40_000, ask: 50_000 };
    const pay = { ...sampleRules().pay, floors: [floor] as never, belowFloor: "skip" as const };
    await onboard({ pay });
    const siteId = "linkedin" as never;
    const { roundId } = ok(
      await h.ai.start_round({ sites: { kind: "only", siteIds: [siteId] }, lookBack: [{ siteId, days: 2 }] }),
    );
    const inRound = (n: number, currency: string, resolvedAsks: ScreeningId[] = []) =>
      h.ai.claim_application({
        origin: { kind: "round", roundId, siteId },
        job: {
          ...job([`https://www.linkedin.com/jobs/view/40000000${n}/`]),
          employer: { kind: "named", name: `Company ${n}` },
          pay: { kind: "stated", currency: currency as never, period: "year", upTo: 90_000 },
        },
        resolvedAsks,
      });
    const first = ok(await inRound(10, "USD"));
    if (first.kind !== "ask") throw new Error(`expected an ask, got ${first.kind}`);
    expect(first.reasons).toMatchObject([{ code: "pay_currency_without_floor", currency: "USD" }]);
    expect(ok(await inRound(11, "USD")).kind).toBe("ask");
    expect(ok(await inRound(10, "USD", [first.screeningId])).kind).toBe("claimed");
    expect(ok(await inRound(12, "USD")).kind).toBe("claimed");
    expect(ok(await inRound(13, "EUR")).kind).toBe("ask");
  });

  it("warns about a company whose posting reads like AI-training work, for all its posts, until the user says yes", async () => {
    await onboard({});
    const at = (n: number, company: string, postingText: string) => ({
      ...job([`https://careers.example.com/jobs/s${n}`]),
      title: `Frontend Engineer ${n}`,
      employer: { kind: "named" as const, name: company },
      postingText,
    });
    const odd = "Build React apps.\nComplete a voice interview with the AI interviewer.";
    const signs = [{ kind: "ai_interview", quote: "Complete a voice interview with the AI interviewer" }];
    const warned = { kind: "ask", reasons: [{ code: "data_collection_signs", signs }] };
    const first = ok(await claim(at(1, "Fabrikam Talent", odd)));
    expect(first).toMatchObject(warned);
    expect(ok(await claim(at(2, "Fabrikam Talent Ltd", "Build React apps.")))).toMatchObject(warned);
    expect(ok(await claim(at(3, "Contoso", "Build React apps.")))).toMatchObject({ kind: "claimed" });
    if (first.kind !== "ask") throw new Error("not asked");
    expect(ok(await claim(at(1, "Fabrikam Talent", odd), [first.screeningId]))).toMatchObject({ kind: "claimed" });
    const next = ok(await claim(at(4, "Fabrikam Talent", odd)));
    expect(JSON.stringify(next)).not.toContain("data_collection_signs");
  });

  it("asks about a hedged years ask beside eleven refused stacks", async () => {
    const refused = [
      "PHP",
      "Java",
      "Ruby",
      "Angular",
      "Vue",
      "Laravel",
      "Django",
      "Rails",
      "Spring",
      "Kotlin",
      "Swift",
    ];
    await onboard({
      stack: { wanted: ["React"], refused },
      targets: {
        titles: [{ name: "Frontend Engineer", wordings: [], searchAlone: true }],
        employmentTypes: ["full_time"],
        yearsAsk: { kind: "skip_above", years: 3 },
        otherRoleAtCompany: "ask",
      },
    });
    const seen = {
      ...job(["https://careers.example.com/jobs/1"]),
      postingText: `We use ${refused.join(", ")} across teams.\n8+ years of experience preferred.`,
    };
    const asked = ok(await claim(seen));
    if (asked.kind !== "ask") throw new Error(`expected an ask, got ${asked.kind}`);
    expect(asked.reasons.map((r) => r.code)).toEqual(["years_ask_above_limit", ...refused.map(() => "stack_unclear")]);
  });

  it("reads back an application whose cited ask carried eleven reasons", async () => {
    const refused = ["PHP", "Java", "Ruby", "Angular", "Vue", "Laravel", "Django", "Rails", "Spring", "Kotlin"];
    await onboard({ stack: { wanted: ["React"], refused } });
    const first = ok(await claim(job(["https://jobs.example.org/lumen/1"])));
    if (first.kind !== "claimed") throw new Error("not claimed");
    ok(
      await h.ai.confirm_application({
        applicationId: first.applicationId,
        outcome: {
          kind: "submitted",
          successMarker: "Thanks",
          cvSent: { kind: "site_profile" },
          pagePdf: { kind: "none" },
          formQuestions: [],
          help: [],
          textsSent: [],
        },
      }),
    );
    const seen = { ...job(["https://careers.example.com/jobs/2"]), postingText: `We use ${refused.join(", ")}.` };
    const asked = ok(await claim(seen));
    if (asked.kind !== "ask") throw new Error("no ask");
    expect(asked.reasons).toHaveLength(11);
    const claimed = ok(await claim(seen, [asked.screeningId]));
    if (claimed.kind !== "claimed") throw new Error(`not claimed: ${JSON.stringify(claimed)}`);
    expect((await readsBack(claimed.applicationId)).screening).toMatchObject({
      resolvedAsks: [{ screeningId: asked.screeningId }],
    });
  });

  it("reads an ask an older version stored with twelve reasons, one per place, and lets a claim cite it", async () => {
    const refused = ["PHP", "Java", "Ruby", "Angular", "Vue", "Laravel"];
    await onboard({ stack: { wanted: ["React"], refused } });
    const seen = {
      ...job(["https://careers.example.com/jobs/3"]),
      postingText: `We use ${refused.join(", ")}.`,
      formQuestions: [`Which of ${refused.join(", ")} have you used?`],
    };
    const old: AskReason[] = (["posting", "form_questions"] as const).flatMap((foundIn) =>
      refused.map((entry): AskReason => ({ code: "stack_unclear", hit: { entry, foundIn } })),
    );
    const url = seen.urls[0] as (typeof seen.urls)[number];
    h.db.write((w) =>
      w.run(
        `INSERT INTO screenings (id, round_id, site_id, site_job_id, url_norm, url, company, title, actor, outcome, detail,
           rules_version, application_id, created_at)
         VALUES ('scr_oldtwelve', NULL, NULL, NULL, ?, ?, 'Lumen Labs', 'Frontend Engineer', 'gate', 'ask', ?, 1, NULL, ?)`,
        normaliseUrl(url),
        url,
        JSON.stringify({ outcome: "ask", reasons: old }),
        h.clock.now,
      ),
    );
    const claimed = ok(await claim(seen, ["scr_oldtwelve"]));
    if (claimed.kind !== "claimed") throw new Error(`not claimed: ${JSON.stringify(claimed)}`);
    const detail = await readsBack(claimed.applicationId);
    expect(detail.screening).toMatchObject({ resolvedAsks: [{ screeningId: "scr_oldtwelve" as ScreeningId }] });
    expect(detail.screening.kind === "screened" && detail.screening.resolvedAsks[0]?.reasons).toHaveLength(12);
  });
});

describe("an application that gathered many URLs", () => {
  it("still reads back once folded saved rows give it more than fifty URLs", async () => {
    await onboard({});
    const claimed = ok(await claim(job(["https://careers.example.com/jobs/many"])));
    if (claimed.kind !== "claimed") throw new Error(`not claimed: ${JSON.stringify(claimed)}`);
    h.db.write((w) => {
      for (let i = 0; i < 60; i++) {
        const url = `https://mirror${i}.example.com/jobs/many` as HttpUrl;
        w.run(
          "INSERT INTO application_urls (url_norm, url, application_id, first_seen_at) VALUES (?, ?, ?, ?)",
          normaliseUrl(url),
          url,
          claimed.applicationId,
          h.clock.now,
        );
      }
    });
    expect((await readsBack(claimed.applicationId)).urls).toHaveLength(61);
  });
});
