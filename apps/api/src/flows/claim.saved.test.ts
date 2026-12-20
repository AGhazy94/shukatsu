import { readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { ApplicationId, HttpUrl, JobSeen } from "@shukatsu/shared/domain";
import { get_application, type ToolInput } from "@shukatsu/shared/tools";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  BAYT,
  err,
  firstRules,
  type Harness,
  HOUR,
  job,
  LINKEDIN,
  later,
  ok,
  openHarness,
  T0,
} from "../../test/round-fixtures";

let h: Harness;
beforeEach(async () => {
  h = openHarness("claim-saved");
  ok(await h.ai.save_rules(firstRules));
});
afterEach(() => h.close());

const CAREERS = "https://lumenlabs.example/careers/frontend-engineer";
const ELSEWHERE = "https://jobs.example.org/lumen/123";

const claim = (seen: JobSeen, resolvedAsks: string[] = []) =>
  h.ai.claim_application({ origin: { kind: "elsewhere" }, job: seen, resolvedAsks: resolvedAsks as never });

const save = async (seen: JobSeen) => {
  const saved = ok(await h.ai.save_job({ job: seen, as: { kind: "to_apply_later" }, deadline: { kind: "none" } }));
  if (saved.kind !== "saved") throw new Error(`not saved: ${JSON.stringify(saved)}`);
  return saved.application.id;
};

const submitted = (applicationId: ApplicationId): ToolInput<"confirm_application"> => ({
  applicationId,
  outcome: {
    kind: "submitted",
    successMarker: "Thanks for applying to Lumen Labs",
    cvSent: { kind: "site_profile" },
    pagePdf: { kind: "none" },
    formQuestions: [],
    help: [],
    textsSent: [],
  },
});

async function applied(seen: JobSeen) {
  let claimed = ok(await claim(seen));
  if (claimed.kind === "ask") claimed = ok(await claim(seen, [claimed.screeningId]));
  if (claimed.kind !== "claimed") throw new Error(`not claimed: ${JSON.stringify(claimed)}`);
  ok(await h.ai.confirm_application(submitted(claimed.applicationId)));
  return claimed.applicationId;
}

/** A claim the AI released with nothing sent: a saved row that carries a claim's history. */
async function release(seen: JobSeen) {
  const claimed = ok(await claim(seen));
  if (claimed.kind !== "claimed") throw new Error(`not claimed: ${JSON.stringify(claimed)}`);
  ok(
    await h.ai.confirm_application({
      applicationId: claimed.applicationId,
      outcome: { kind: "not_submitted", reason: "account_wall", note: "Sign-in wall", help: [] },
    }),
  );
  return claimed.applicationId;
}

const read = async (applicationId: ApplicationId) => {
  const result = ok(await h.ai.get_application({ applicationId }));
  get_application.output.parse({ result });
  return result.application;
};

const rows = () => h.db.read((r) => r.all("SELECT id, stage FROM applications ORDER BY created_at, id"));

describe("a claim on a saved job", () => {
  it("still asks about a sent application at the same company and title on another URL", async () => {
    const first = await applied(job([ELSEWHERE]));
    await save(job([CAREERS]));
    const asked = ok(await claim(job([CAREERS])));
    expect(asked).toMatchObject({
      kind: "ask",
      reasons: [{ code: "possible_duplicate", existing: { applicationId: first, stage: "applied" } }],
    });
  });

  it("still asks about another role at a company already applied to", async () => {
    await applied(job([ELSEWHERE], "Lumen Labs", "Backend Engineer"));
    await save(job([CAREERS]));
    expect(ok(await claim(job([CAREERS])))).toMatchObject({
      kind: "ask",
      reasons: [{ code: "same_company_other_role" }],
    });
  });

  it("takes the saved row over once the user passes the ask", async () => {
    await applied(job([ELSEWHERE]));
    const saved = await save(job([CAREERS]));
    const asked = ok(await claim(job([CAREERS])));
    if (asked.kind !== "ask") throw new Error("no ask");
    expect(ok(await claim(job([CAREERS]), [asked.screeningId]))).toMatchObject({
      kind: "claimed",
      applicationId: saved,
      tookOverSavedJob: true,
    });
  });

  it("folds two saved rows for one job into one when the claim names both, so no URL is claimable again", async () => {
    const fromLinkedIn = await save(job([LINKEDIN.view]));
    await save({ ...job([CAREERS]), postingText: "Frontend Engineer at Lumen Labs, as the careers page words it." });
    const claimed = ok(await claim(job([LINKEDIN.view, CAREERS])));
    expect(claimed).toMatchObject({ kind: "claimed", applicationId: fromLinkedIn, tookOverSavedJob: true });
    expect(rows()).toEqual([{ id: fromLinkedIn, stage: "submitting" }]);
    const detail = await read(fromLinkedIn);
    expect(detail.urls).toEqual(expect.arrayContaining([LINKEDIN.view, CAREERS]));
    expect(detail.postings.map((p) => p.text)).toEqual(
      expect.arrayContaining([expect.stringContaining("careers page words it")]),
    );
    ok(await h.ai.confirm_application(submitted(fromLinkedIn)));
    for (const urls of [[CAREERS], [LINKEDIN.slug], [`${CAREERS}?utm_source=x`]])
      expect(ok(await claim(job(urls)))).toMatchObject({
        kind: "blocked",
        reason: { code: "already_applied", existing: { applicationId: fromLinkedIn } },
      });
  });

  it("claims a job whose two site job ids sit on two saved rows, keeping both ids on the one row", async () => {
    await save(job([LINKEDIN.view]));
    await save(job([BAYT]));
    const claimed = ok(await claim(job([LINKEDIN.view, BAYT])));
    expect(claimed).toMatchObject({
      kind: "claimed",
      siteJobIds: [
        { siteId: "bayt", siteJobId: "5123456" },
        { siteId: "linkedin", siteJobId: "4012345678" },
      ],
    });
    expect(rows()).toHaveLength(1);
  });

  it("keeps the other saved row when the claim names one URL, and asks about it once the first is sent", async () => {
    const fromLinkedIn = await save(job([LINKEDIN.view]));
    const fromCareers = await save(job([CAREERS]));
    const claimed = ok(await claim(job([LINKEDIN.view])));
    expect(claimed).toMatchObject({ kind: "claimed", applicationId: fromLinkedIn });
    ok(await h.ai.confirm_application(submitted(fromLinkedIn)));
    expect(ok(await claim(job([CAREERS])))).toMatchObject({
      kind: "ask",
      reasons: [{ code: "possible_duplicate", existing: { applicationId: fromLinkedIn } }],
    });
    expect((await read(fromCareers)).state.stage).toBe("saved");
  });

  it("keeps the saved row that already carries a claim's history and folds a newer bare one into it", async () => {
    const released = ok(await claim(job([LINKEDIN.view])));
    if (released.kind !== "claimed") throw new Error("not claimed");
    ok(
      await h.ai.confirm_application({
        applicationId: released.applicationId,
        outcome: { kind: "not_submitted", reason: "account_wall", note: "Sign-in wall", help: [] },
      }),
    );
    await save(job([CAREERS]));
    const again = ok(await claim(job([CAREERS, LINKEDIN.view])));
    expect(again).toMatchObject({ kind: "claimed", applicationId: released.applicationId });
    expect(rows()).toEqual([{ id: released.applicationId, stage: "submitting" }]);
    const detail = await read(released.applicationId);
    expect(detail.history.map((e) => e.to)).toEqual(["submitting", "saved", "submitting"]);
    expect(detail.urls).toEqual(expect.arrayContaining([LINKEDIN.view, CAREERS]));
  });

  it("keeps the older of two bare saved rows for one job", async () => {
    const older = await save(job([CAREERS]));
    h.clock.now = later(T0, HOUR);
    await save(job([LINKEDIN.view]));
    expect(ok(await claim(job([LINKEDIN.view, CAREERS])))).toMatchObject({ kind: "claimed", applicationId: older });
    expect(rows()).toEqual([{ id: older, stage: "submitting" }]);
  });

  it("keeps the row with a claim's history over an older bare one", async () => {
    await save(job([CAREERS]));
    h.clock.now = later(T0, HOUR);
    const released = await release(job([LINKEDIN.view]));
    expect(ok(await claim(job([CAREERS, LINKEDIN.view])))).toMatchObject({
      kind: "claimed",
      applicationId: released,
    });
    expect((await read(released)).history.map((e) => e.to)).toEqual(["submitting", "saved", "submitting"]);
  });

  it("never deletes a second row with a claim's history when it folds it, so that claim's record stays", async () => {
    const first = await release(job([CAREERS]));
    h.clock.now = later(T0, HOUR);
    const second = await release(job([ELSEWHERE]));
    expect(ok(await claim(job([CAREERS, ELSEWHERE])))).toMatchObject({ kind: "claimed", applicationId: first });
    const kept = await read(second);
    expect(kept.state).toMatchObject({
      stage: "saved",
      lastAttempt: { kind: "not_submitted", reason: "account_wall" },
    });
    expect(kept.history.map((e) => e.to)).toEqual(["submitting", "saved"]);
    expect((await read(first)).urls).toEqual(expect.arrayContaining([CAREERS, ELSEWHERE]));
  });

  it("points a lead saved to a folded row at the row kept", async () => {
    const fromCareers = await save(job([CAREERS]));
    const details = {
      sourceUrl: LINKEDIN.view,
      attribution: [{ name: "Test feed", url: "https://feed.example/" }],
      companySlug: null,
      locations: [],
      countries: [],
      workplace: "remote",
      remoteRegions: ["Worldwide"],
      timezones: [],
      seniority: null,
      employmentType: null,
      salary: null,
      tags: [],
      descriptionText: "Frontend Engineer at Lumen Labs. Build the web app in React and TypeScript.",
      expiresAt: null,
      board: null,
      reasons: [],
      gaps: [],
      blockers: [],
    };
    h.db.write((w) =>
      w.run(
        `INSERT INTO leads (id, source_kind, source, source_job_id, url, company, company_norm, title, title_norm, dedupe_key,
           details, score, decision, fetched_at)
         VALUES ('lead_folded1', 'feed', 'remoteok', '1', ?, 'Lumen Labs', 'lumen labs', 'Frontend Engineer', 'frontend engineer',
           'k', ?, 50, 'new', '2026-12-20T09:00:00.000Z')`,
        LINKEDIN.view,
        JSON.stringify(details),
      ),
    );
    const decided = ok(await h.ai.decide_job_match({ leadId: "lead_folded1" as never, decision: "saved" }));
    expect(decided.lead.decision).toMatchObject({ kind: "saved" });
    expect(decided.lead.decision).not.toMatchObject({ applicationId: fromCareers });
    expect(ok(await claim(job([CAREERS, LINKEDIN.view])))).toMatchObject({
      kind: "claimed",
      applicationId: fromCareers,
    });
    const lead = h.db.read((r) => r.get("SELECT decision, application_id FROM leads WHERE id = 'lead_folded1'"));
    expect(lead).toEqual({ decision: "saved", application_id: fromCareers });
  });

  it("keeps every page PDF a folded row held, and leaves none in postings/ without a row", async () => {
    const pdf = (name: string) => {
      const path = join(h.root, name);
      writeFileSync(path, `%PDF-1.4\n${name}\n`);
      return path;
    };
    const same = "Frontend Engineer at Lumen Labs, word for word on both pages.";
    const a = await save({ ...job([LINKEDIN.view]), postingText: same });
    const b = await save({ ...job([CAREERS]), postingText: same });
    const c = await save({ ...job([BAYT]), postingText: "Frontend Engineer at Lumen Labs, as Bayt lists it." });
    for (const [applicationId, sourceUrl, text, file] of [
      [a, LINKEDIN.view, same, "a.pdf"],
      [b, CAREERS, same, "b.pdf"],
      [c, BAYT, "Frontend Engineer at Lumen Labs, as Bayt lists it.", "c.pdf"],
    ] as const)
      ok(
        await h.ai.save_posting({
          applicationId,
          sourceUrl: sourceUrl as HttpUrl,
          text,
          formQuestions: [],
          pagePdf: { kind: "file", path: pdf(file) as never },
        }),
      );
    expect(ok(await claim(job([LINKEDIN.view, CAREERS, BAYT])))).toMatchObject({ kind: "claimed", applicationId: a });
    const held = h.db.read((r) =>
      r.all("SELECT pdf_file FROM postings WHERE pdf_file IS NOT NULL").map((p) => String(p.pdf_file)),
    );
    expect(held).toHaveLength(2);
    expect(readdirSync(h.folder.postings).sort()).toEqual(held.sort());
  });

  it("refuses a claim for an unknown ask on a folded job as before", async () => {
    await save(job([CAREERS]));
    expect(err(await claim(job([CAREERS]), ["scr_nosuchask"]))).toMatchObject({ code: "ask_not_for_this_job" });
  });
});

describe("check of the URL forms one job can carry", () => {
  const forms = (base: string): string[] => [
    base,
    `${base}/`,
    `${base}?utm_source=linkedin&utm_medium=x`,
    base.replace("https://", "HTTPS://").replace("lumenlabs", "LumenLabs"),
    `${base}#apply`,
  ];
  const spellings = ["Lumen Labs", "LUMEN LABS", "Lumen Labs Inc.", "Lumen Labs, LLC", "lumen  labs"];

  it("never claims a sent job again from a saved row, for every URL form and company spelling", async () => {
    let n = 0;
    for (const spelling of spellings)
      for (const url of forms(CAREERS)) {
        h.close();
        h = openHarness(`claim-saved-gen-${n++}`);
        ok(await h.ai.save_rules(firstRules));
        await applied(job([ELSEWHERE]));
        const seen = job([url as HttpUrl], spelling);
        await save(seen);
        const again = ok(await claim(seen));
        expect(again, `${spelling} at ${url}`).toMatchObject({
          kind: "ask",
          reasons: [{ code: "possible_duplicate" }],
        });
      }
  });

  it("blocks every URL form of a folded job once it is sent", async () => {
    await save(job([LINKEDIN.view]));
    await save(job([CAREERS]));
    const claimed = ok(await claim(job([LINKEDIN.view, CAREERS])));
    if (claimed.kind !== "claimed") throw new Error("not claimed");
    ok(await h.ai.confirm_application(submitted(claimed.applicationId)));
    for (const spelling of spellings)
      for (const url of [...forms(CAREERS), LINKEDIN.slug, LINKEDIN.pane])
        expect(ok(await claim(job([url as HttpUrl], spelling))), `${spelling} at ${url}`).toMatchObject({
          kind: "blocked",
          reason: { code: "already_applied" },
        });
  });
});
