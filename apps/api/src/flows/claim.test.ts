import { readdirSync, truncateSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import type { HttpUrl, RoundId, SiteId } from "@shukatsu/shared/domain";
import { searchedWhole } from "@shukatsu/shared/testing/searches";
import type { ToolInput } from "@shukatsu/shared/tools";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { claimApplication } from "@/flows/claim";
import type { Database } from "@/lib/db/database";
import { identify, insertClaim } from "@/modules/applications/applications.service";
import { jobIdRules } from "@/modules/sites/sites.service";
import {
  BAYT,
  DAY,
  err,
  firstRules,
  type Harness,
  HOUR,
  job,
  LINKEDIN,
  later,
  ok,
  openHarness,
  rules,
  T0,
} from "../../test/round-fixtures";

let h: Harness;
beforeEach(async () => {
  h = openHarness("claim");
  ok(await h.ai.save_rules(firstRules));
});
afterEach(() => h.close());

const linkedin = "linkedin" as SiteId;
const bayt = "bayt" as SiteId;

async function round(...siteIds: SiteId[]) {
  const started = ok(
    await h.ai.start_round({
      sites: { kind: "only", siteIds },
      lookBack: siteIds.map((siteId) => ({ siteId, days: 2 })),
    }),
  );
  return started.roundId as RoundId;
}

const claim = (
  roundId: RoundId,
  siteId: SiteId,
  urls: string[],
  more: Partial<ToolInput<"claim_application">> = {},
  company?: string,
) =>
  h.ai.claim_application({
    origin: { kind: "round", roundId, siteId },
    job: job(urls, company),
    resolvedAsks: [],
    ...more,
  });

const submitted = (applicationId: string): ToolInput<"confirm_application"> => ({
  applicationId: applicationId as never,
  outcome: {
    kind: "submitted",
    successMarker: "Your application was sent to Lumen Labs",
    cvSent: { kind: "site_profile" },
    pagePdf: { kind: "none" },
    formQuestions: ["Notice period?"],
    help: [],
    textsSent: [],
  },
});

const count = (table: string) => h.db.read((r) => Number(r.get(`SELECT count(*) AS n FROM ${table}`)?.n));

describe("claim_application", () => {
  it("claims a job with its posting snapshot, site job id and every URL, and saves the verdict", async () => {
    const roundId = await round(linkedin);
    const claimed = ok(await claim(roundId, linkedin, [LINKEDIN.view, LINKEDIN.pane]));
    expect(claimed).toMatchObject({
      kind: "claimed",
      revision: 1,
      rulesVersion: 1,
      beforeSubmit: "ask_user",
      tookOverSavedJob: false,
      siteJobIds: [{ siteId: "linkedin", siteJobId: "4012345678" }],
    });
    if (claimed.kind !== "claimed") throw new Error("not claimed");
    const detail = ok(await h.ai.get_application({ applicationId: claimed.applicationId })).application;
    expect(detail).toMatchObject({
      state: { stage: "submitting", claimedAt: T0 },
      origin: { kind: "round", roundId, siteId: "linkedin" },
      screening: { kind: "screened", screeningId: claimed.screeningId, rulesVersion: 1, resolvedAsks: [] },
      postings: [{ id: claimed.postingId, text: expect.stringContaining("Lumen Labs") }],
      history: [{ to: "submitting", actor: "ai" }],
    });
    expect([...detail.urls].sort()).toEqual([LINKEDIN.pane, LINKEDIN.view].sort());
  });

  it("names the résumé linked to the job's title, else the default, with the file to send", async () => {
    const pdf = (name: string) => join(import.meta.dirname, "../../test/fixtures/cv", name);
    const keep = async (file: string, label: string, titles: string[], makeDefault: boolean) => {
      const input = { path: pdf(file) as never, keep: { kind: "as_resume_file" as const, label, makeDefault, titles } };
      const { stored } = ok(await h.ai.read_cv({ ...input, userSaid: input.path }));
      if (stored.kind !== "kept") throw new Error("not kept");
      return stored.resumeFile;
    };
    const ai = { name: "AI Engineer", wordings: [], searchAlone: true };
    const targets = { ...rules.targets, titles: [...rules.targets.titles, ai] };
    const changes = [{ change: "set_targets" as const, value: targets }];
    ok(await h.ai.save_rules({ base: { kind: "version", version: 1 as never }, changes, userSaid: "AI roles too." }));
    const roundId = await round(linkedin);
    const claimed = async (n: number, title: string) => {
      const url = `https://www.linkedin.com/jobs/view/40000001${n}/`;
      const r = ok(await claim(roundId, linkedin, [url], { job: job([url], `Company ${n}`, title) }));
      if (r.kind !== "claimed") throw new Error(JSON.stringify(r));
      return r.resume;
    };
    expect(await claimed(10, "Frontend Engineer")).toBeNull();
    const main = await keep("one-column.pdf", "Main", [], true);
    const react = await keep("two-column.pdf", "React", ["Frontend"], false);
    expect(await claimed(11, "Senior Frontend Engineer")).toEqual({
      cv: { kind: "resume_file", id: react.id },
      name: basename(react.path),
      path: react.path,
      because: { kind: "title", words: "Frontend" },
    });
    ok(
      await h.ai.read_cv({
        path: react.path,
        userSaid: "",
        keep: { kind: "as_resume_file", label: "React", makeDefault: false, titles: ["AI"] },
      }),
    );
    expect(await claimed(13, "AI Engineer")).toMatchObject({
      cv: { kind: "resume_file", id: react.id },
      because: { kind: "title", words: "AI" },
    });
    expect(await claimed(12, "Frontend Engineer")).toMatchObject({
      cv: { kind: "resume_file", id: main.id },
      because: { kind: "default" },
    });
  });

  it("sends the newest file when an updated CV is linked to the same words, by the name it is uploaded under", async () => {
    const pdf = (name: string) => join(import.meta.dirname, "../../test/fixtures/cv", name) as never;
    const keep = async (file: string, label: string) => {
      const { stored } = ok(
        await h.ai.read_cv({
          path: pdf(file),
          userSaid: pdf(file),
          keep: { kind: "as_resume_file", label, makeDefault: false, titles: ["Frontend"] },
        }),
      );
      if (stored.kind !== "kept") throw new Error("not kept");
      return stored.resumeFile;
    };
    await keep("one-column.pdf", "Old");
    h.clock.now = "2026-12-20T10:01:00.000Z" as typeof h.clock.now;
    const updated = await keep("two-column.pdf", "Updated");
    const claimed = ok(await claim(await round(linkedin), linkedin, [LINKEDIN.view]));
    if (claimed.kind !== "claimed") throw new Error("not claimed");
    expect(claimed.resume).toMatchObject({ cv: { id: updated.id }, name: basename(updated.path) });
  });

  it("asks before it claims again a job this round left for the user, who may be sending it by hand", async () => {
    const roundId = await round(linkedin);
    const first = ok(await claim(roundId, linkedin, [LINKEDIN.view]));
    if (first.kind !== "claimed") throw new Error("not claimed");
    const outcome = {
      kind: "not_submitted" as const,
      reason: "left_for_user" as const,
      note: "The submit click was refused.",
      help: ["submit_approval" as const],
    };
    ok(await h.ai.confirm_application({ applicationId: first.applicationId, outcome }));
    const again = ok(await claim(roundId, linkedin, [LINKEDIN.pane]));
    expect(again).toMatchObject({
      kind: "ask",
      reasons: [{ code: "left_for_user", applicationId: first.applicationId }],
    });
    if (again.kind !== "ask") throw new Error("not asked");
    expect(
      ok(await claim(roundId, linkedin, [LINKEDIN.pane], { resolvedAsks: [again.screeningId] as never })),
    ).toMatchObject({ kind: "claimed", tookOverSavedJob: true });
  });

  it("blocks the same job under another URL form: unconfirmed while submitting, applied once settled", async () => {
    const roundId = await round(linkedin);
    const first = ok(await claim(roundId, linkedin, [LINKEDIN.view]));
    if (first.kind !== "claimed") throw new Error("not claimed");
    const again = ok(await claim(roundId, linkedin, [LINKEDIN.slug]));
    expect(again).toMatchObject({
      kind: "blocked",
      reason: {
        code: "submitted_unconfirmed",
        matchedBy: "site_job_id",
        existing: { applicationId: first.applicationId, stage: "submitting" },
      },
    });
    ok(await h.ai.confirm_application(submitted(first.applicationId)));
    expect(ok(await claim(roundId, linkedin, [LINKEDIN.pane]))).toMatchObject({
      kind: "blocked",
      reason: { code: "already_applied", existing: { stage: "applied" } },
    });
    expect(count("applications")).toBe(1);
    expect(count("screenings")).toBe(3);
  });

  it("asks about the same job on another site, and claims it once the user says yes, citing the ask once", async () => {
    const roundId = await round(linkedin, bayt);
    const first = ok(await claim(roundId, linkedin, [LINKEDIN.view]));
    if (first.kind !== "claimed") throw new Error("not claimed");
    ok(await h.ai.confirm_application(submitted(first.applicationId)));

    const asked = ok(await claim(roundId, bayt, [BAYT], {}, "Lumen Labs FZ-LLC"));
    expect(asked).toMatchObject({
      kind: "ask",
      reasons: [{ code: "possible_duplicate", existing: { applicationId: first.applicationId } }],
    });
    if (asked.kind !== "ask") throw new Error("no ask");
    const other = "https://www.bayt.com/en/egypt/jobs/frontend-engineer-5999999/";
    expect(err(await claim(roundId, bayt, [other], { resolvedAsks: [asked.screeningId] }, "Lumen Labs"))).toMatchObject(
      { code: "ask_not_for_this_job", problem: "another_job" },
    );
    const yes = ok(await claim(roundId, bayt, [BAYT], { resolvedAsks: [asked.screeningId] }, "Lumen Labs FZ-LLC"));
    expect(yes).toMatchObject({ kind: "claimed", siteJobIds: [{ siteId: "bayt", siteJobId: "5123456" }] });
    if (yes.kind !== "claimed") throw new Error("not claimed");
    const detail = ok(await h.ai.get_application({ applicationId: yes.applicationId })).application;
    expect(detail.screening).toMatchObject({ resolvedAsks: [{ screeningId: asked.screeningId }] });
    expect(
      err(await claim(roundId, bayt, [BAYT], { resolvedAsks: [asked.screeningId] }, "Lumen Labs FZ-LLC")),
    ).toMatchObject({ code: "ask_not_for_this_job", problem: "already_resolved" });
    expect(
      err(await claim(roundId, bayt, [BAYT], { resolvedAsks: [yes.screeningId] }, "Lumen Labs FZ-LLC")),
    ).toMatchObject({ code: "ask_not_for_this_job", problem: "not_an_ask" });
  });

  it("asks about another role once per company in a round; the yes covers that company's other roles until the round ends", async () => {
    const role = (roundId: RoundId, n: number, company: string, title: string, resolvedAsks: string[] = []) =>
      h.ai.claim_application({
        origin: { kind: "round", roundId, siteId: linkedin },
        job: job([`https://www.linkedin.com/jobs/view/40123456${n}0/`], company, title),
        resolvedAsks: resolvedAsks as never,
      });
    const roundId = await round(linkedin);
    expect(ok(await role(roundId, 1, "Lumen Labs", "Frontend Engineer"))).toMatchObject({ kind: "claimed" });
    expect(ok(await role(roundId, 2, "Nile Loop", "Frontend Engineer"))).toMatchObject({ kind: "claimed" });

    const asked = ok(await role(roundId, 3, "Lumen Labs FZ-LLC", "Frontend Developer"));
    expect(asked).toMatchObject({ kind: "ask", reasons: [{ code: "same_company_other_role" }] });
    if (asked.kind !== "ask") throw new Error("no ask");
    const yes = ok(await role(roundId, 3, "Lumen Labs FZ-LLC", "Frontend Developer", [asked.screeningId]));
    expect(yes).toMatchObject({ kind: "claimed" });

    expect(ok(await role(roundId, 4, "LUMEN LABS", "Senior Frontend Engineer"))).toMatchObject({ kind: "claimed" });
    expect(ok(await role(roundId, 5, "Lumen Labs", "Backend Engineer"))).toMatchObject({
      kind: "ask",
      reasons: [{ code: "title_not_targeted", title: "Backend Engineer" }],
    });
    expect(ok(await role(roundId, 6, "Lumen Labs", "Frontend Developer"))).toMatchObject({
      kind: "ask",
      reasons: [{ code: "possible_duplicate" }],
    });
    expect(ok(await role(roundId, 7, "Nile Loop", "Frontend Developer"))).toMatchObject({
      kind: "ask",
      reasons: [{ code: "same_company_other_role" }],
    });

    ok(await h.ai.finish_round({ roundId }));
    const next = await round(linkedin);
    expect(ok(await role(next, 8, "Lumen Labs", "Staff Frontend Engineer"))).toMatchObject({
      kind: "ask",
      reasons: [{ code: "same_company_other_role" }],
    });
  });

  it("applies to another role at the company without asking once the user's rule says so", async () => {
    const role = (roundId: RoundId, n: number, title: string) =>
      h.ai.claim_application({
        origin: { kind: "round", roundId, siteId: linkedin },
        job: job([`https://www.linkedin.com/jobs/view/40123456${n}0/`], "Lumen Labs", title),
        resolvedAsks: [],
      });
    ok(
      await h.ai.save_rules({
        base: { kind: "version", version: 1 as never },
        changes: [{ change: "set_targets", value: { ...rules.targets, otherRoleAtCompany: "apply" } }],
        userSaid: "Apply to other roles at the same company without asking.",
      }),
    );
    const roundId = await round(linkedin);
    expect(ok(await role(roundId, 1, "Frontend Engineer"))).toMatchObject({ kind: "claimed" });
    expect(ok(await role(roundId, 2, "Senior Frontend Engineer"))).toMatchObject({ kind: "claimed", rulesVersion: 2 });
    expect(ok(await role(roundId, 3, "Frontend Engineer"))).toMatchObject({
      kind: "ask",
      reasons: [{ code: "possible_duplicate" }],
    });
    expect(ok(await role(roundId, 1, "Frontend Engineer"))).toMatchObject({ kind: "blocked" });
  });

  it("reads a rules version saved before another role had a rule as ask", async () => {
    const { otherRoleAtCompany: _left, ...targets } = rules.targets;
    h.db.write((w) =>
      w.run(
        "INSERT INTO rules_versions (version, created_at, source, note, change_kind, rules) VALUES (2, ?, 'ai', '', 'tightens', ?)",
        T0,
        JSON.stringify({ ...rules, targets }),
      ),
    );
    expect(ok(await h.ai.get_profile({ parts: ["rules"] })).parts[0]).toMatchObject({
      rules: { version: 2, rules: { targets: { otherRoleAtCompany: "ask" } } },
    });
  });

  it("keeps one application per site job id even when a writer skips the duplicate check", async () => {
    const roundId = await round(linkedin);
    ok(await claim(roundId, linkedin, [LINKEDIN.view]));
    const seen = job([LINKEDIN.slug]);
    const identity = identify(
      h.db.read((r) => jobIdRules(r)),
      seen,
    );
    const unchecked = { job: seen, identity, takeOver: [], siteId: linkedin, roundId, actor: "ai" as const, now: T0 };
    expect(() => h.db.write((w) => insertClaim(w, { ...unchecked, rulesVersion: 1 as never }))).toThrow(
      /UNIQUE constraint failed: application_keys/,
    );
    expect(count("applications")).toBe(1);
  });

  // The first attempt reads as if the other claim were not there yet, as an older writer without the check would.
  const blindOnce = (): Database => {
    let stale = true;
    return {
      ...h.db,
      write: (fn) =>
        h.db.write((w) => {
          const blind = stale
            ? {
                ...w,
                all: (sql: string, ...p: never[]) =>
                  /application_keys|application_urls|company_norm/.test(sql) ? [] : w.all(sql, ...p),
              }
            : w;
          stale = false;
          return fn(blind);
        }),
    };
  };

  it("ends a claim that lost the key to a writer that skipped the check as blocked, not as an error", async () => {
    const roundId = await round(linkedin);
    const first = ok(await claim(roundId, linkedin, [LINKEDIN.view]));
    const again = claimApplication(blindOnce(), h.folder, "ai", {
      origin: { kind: "round", roundId, siteId: linkedin },
      job: job([LINKEDIN.slug]),
      resolvedAsks: [],
    });
    expect(again).toMatchObject({
      result: {
        kind: "blocked",
        reason: {
          code: "submitted_unconfirmed",
          existing: { applicationId: (first as { applicationId: string }).applicationId },
        },
      },
    });
    expect(count("applications")).toBe(1);
  });

  it("ends a claim that lost a URL with no site job id the same way, never dropping the URL", async () => {
    const careers = "https://lumenlabs.example/careers/frontend-engineer";
    const input = { origin: { kind: "elsewhere" as const }, job: job([careers]), resolvedAsks: [] };
    const first = ok(await h.ai.claim_application(input));
    expect(claimApplication(blindOnce(), h.folder, "ai", input)).toMatchObject({
      result: {
        kind: "blocked",
        reason: {
          code: "submitted_unconfirmed",
          matchedBy: "url",
          existing: { applicationId: (first as { applicationId: string }).applicationId },
        },
      },
    });
    expect(count("applications")).toBe(1);
  });

  it("takes over a job saved earlier instead of making a second row", async () => {
    const saved = ok(
      await h.ai.save_job({ job: job([LINKEDIN.view]), as: { kind: "to_apply_later" }, deadline: { kind: "none" } }),
    );
    if (saved.kind !== "saved") throw new Error("not saved");
    const roundId = await round(linkedin);
    expect(ok(await claim(roundId, linkedin, [LINKEDIN.pane]))).toMatchObject({
      kind: "claimed",
      applicationId: saved.application.id,
      tookOverSavedJob: true,
      revision: 2,
    });
    expect(count("applications")).toBe(1);
  });

  it("stops at the site's daily cap and says when it frees up", async () => {
    h.db.write((w) => w.run("UPDATE sites SET daily_apply_cap = 1 WHERE id = 'linkedin'"));
    const roundId = await round(linkedin);
    ok(await claim(roundId, linkedin, [LINKEDIN.view]));
    h.clock.now = later(T0, HOUR);
    const capped = ok(
      await claim(roundId, linkedin, ["https://www.linkedin.com/jobs/view/4099999999/"], {}, "Nile Cloud"),
    );
    expect(capped).toMatchObject({
      kind: "blocked",
      reason: { code: "daily_cap", siteId: "linkedin", cap: 1, freeAt: later(T0, DAY) },
    });
  });

  it("claims only inside an open round, for a site still being searched", async () => {
    const roundId = await round(linkedin);
    expect(err(await claim(roundId, bayt, [BAYT]))).toMatchObject({
      code: "site_not_pending_in_round",
      state: "absent",
    });
    ok(await h.ai.finish_round({ roundId }));
    expect(err(await claim(roundId, linkedin, [LINKEDIN.view]))).toMatchObject({ code: "round_not_open" });
    expect(
      err(
        await h.ai.claim_application({
          origin: { kind: "site", siteId: "nosuchsite" as SiteId },
          job: job([LINKEDIN.view]),
          resolvedAsks: [],
        }),
      ),
    ).toMatchObject({ code: "not_found", what: "site" });
    expect(
      ok(await h.ai.claim_application({ origin: { kind: "elsewhere" }, job: job([LINKEDIN.view]), resolvedAsks: [] })),
    ).toMatchObject({ kind: "claimed", siteJobIds: [{ siteId: "linkedin" }] });
  });

  it("reads a rules version saved before the stack and language sections existed", async () => {
    const { stack: _stack, languages: _languages, ...old } = rules;
    h.db.write((w) =>
      w.run(
        "INSERT INTO rules_versions (version, created_at, source, note, change_kind, rules) VALUES (2, ?, 'ai', '', 'tightens', ?)",
        T0,
        JSON.stringify(old),
      ),
    );
    expect(ok(await h.ai.get_profile({ parts: ["rules"] })).parts[0]).toMatchObject({
      rules: { version: 2, rules: { stack: { wanted: [], refused: [] }, languages: { kind: "any" } } },
    });
    const roundId = await round(linkedin);
    expect(ok(await claim(roundId, linkedin, [LINKEDIN.view]))).toMatchObject({ kind: "claimed", rulesVersion: 2 });
  });

  it("refuses a claim before any rules are saved", async () => {
    const fresh = openHarness("claim-no-rules");
    try {
      expect(
        err(
          await fresh.ai.claim_application({
            origin: { kind: "elsewhere" },
            job: job([LINKEDIN.view]),
            resolvedAsks: [],
          }),
        ),
      ).toMatchObject({ code: "not_onboarded" });
      expect(fresh.db.read((r) => Number(r.get("SELECT count(*) AS n FROM applications")?.n))).toBe(0);
    } finally {
      fresh.close();
    }
  });

  it("refuses a claim on a site the round already finished or stopped", async () => {
    const roundId = await round(linkedin, bayt);
    const started = ok(await h.ai.start_round({ sites: { kind: "only", siteIds: [linkedin] }, lookBack: [] }));
    const outcome = searchedWhole(started, linkedin);
    ok(await h.ai.finish_site({ roundId, siteId: linkedin, outcome, help: [] }));
    ok(
      await h.ai.finish_site({
        roundId,
        siteId: bayt,
        outcome: { kind: "stopped", reason: "bot_check", note: "", userSaid: "Skip it" },
        help: [],
      }),
    );
    expect(err(await claim(roundId, linkedin, [LINKEDIN.view]))).toMatchObject({
      code: "site_not_pending_in_round",
      state: "finished",
    });
    expect(err(await claim(roundId, bayt, [BAYT]))).toMatchObject({
      code: "site_not_pending_in_round",
      state: "stopped",
    });
    expect(count("applications")).toBe(0);
  });

  it("counts a claim made outside a round against the cap of the site its URL is on", async () => {
    h.db.write((w) => w.run("UPDATE sites SET daily_apply_cap = 1 WHERE id = 'linkedin'"));
    const roundId = await round(linkedin);
    ok(await claim(roundId, linkedin, [LINKEDIN.view]));
    const outside = await h.ai.claim_application({
      origin: { kind: "elsewhere" },
      job: job(["https://www.linkedin.com/jobs/view/4099999999/"], "Nile Cloud"),
      resolvedAsks: [],
    });
    expect(ok(outside)).toMatchObject({ kind: "blocked", reason: { code: "daily_cap", siteId: "linkedin", cap: 1 } });
  });

  it("refuses an ask cited for another job with no site job id, told apart by URL", async () => {
    const at = (path: string, resolvedAsks: string[] = []) =>
      h.ai.claim_application({
        origin: { kind: "elsewhere" },
        job: job([`https://lumenlabs.example/careers/${path}`], "Lumen Labs", "Backend Engineer"),
        resolvedAsks: resolvedAsks as never,
      });
    const asked = ok(await at("backend-1"));
    if (asked.kind !== "ask") throw new Error("no ask");
    expect(err(await at("backend-2", [asked.screeningId]))).toMatchObject({
      code: "ask_not_for_this_job",
      problem: "another_job",
    });
    expect(ok(await at("backend-1", [asked.screeningId]))).toMatchObject({ kind: "claimed" });
  });

  it("refuses an ask cited for the same job id on another site", async () => {
    const backend = (url: string, resolvedAsks: string[] = []) =>
      h.ai.claim_application({
        origin: { kind: "elsewhere" },
        job: job([url], "Lumen Labs", "Backend Engineer"),
        resolvedAsks: resolvedAsks as never,
      });
    const asked = ok(await backend(BAYT));
    if (asked.kind !== "ask") throw new Error("no ask");
    expect(err(await backend("https://www.linkedin.com/jobs/view/5123456/", [asked.screeningId]))).toMatchObject({
      code: "ask_not_for_this_job",
      problem: "another_job",
    });
  });

  it("stores a named but confidential employer as hidden", async () => {
    const claimed = ok(
      await h.ai.claim_application({
        origin: { kind: "elsewhere" },
        job: job([LINKEDIN.view], "Confidential Company"),
        resolvedAsks: [],
      }),
    );
    if (claimed.kind !== "claimed") throw new Error("not claimed");
    const detail = ok(await h.ai.get_application({ applicationId: claimed.applicationId })).application;
    expect(detail.employerHidden).toBe(true);
  });

  it("blocks a second claim on a confidential job by its site job id, or by its URL when it has none", async () => {
    const roundId = await round(linkedin);
    ok(await claim(roundId, linkedin, [LINKEDIN.view], {}, "Confidential"));
    expect(ok(await claim(roundId, linkedin, [LINKEDIN.slug], {}, "Confidential"))).toMatchObject({
      kind: "blocked",
      reason: { code: "submitted_unconfirmed", matchedBy: "site_job_id" },
    });
    const careers = {
      origin: { kind: "elsewhere" as const },
      job: job(["https://jobs.example/careers/frontend-engineer"], "Confidential"),
      resolvedAsks: [],
    };
    ok(await h.ai.claim_application(careers));
    expect(ok(await h.ai.claim_application(careers))).toMatchObject({
      kind: "blocked",
      reason: { code: "submitted_unconfirmed", matchedBy: "url" },
    });
    expect(count("applications")).toBe(2);
  });
});

describe("confirm_application", () => {
  it("moves submitting to applied only with the success marker and a CV that exists", async () => {
    const roundId = await round(linkedin);
    const claimed = ok(await claim(roundId, linkedin, [LINKEDIN.view]));
    if (claimed.kind !== "claimed") throw new Error("not claimed");
    const unknownCv = submitted(claimed.applicationId);
    if (unknownCv.outcome.kind !== "submitted") throw new Error("shape");
    unknownCv.outcome.cvSent = { kind: "resume_file", id: "res_nosuchfile" as never };
    expect(err(await h.ai.confirm_application(unknownCv))).toMatchObject({ code: "cv_not_usable", problem: "unknown" });

    const pdf = join(h.root, "page.pdf");
    writeFileSync(pdf, "%PDF-1.4 synthetic page");
    const withPdf = submitted(claimed.applicationId);
    if (withPdf.outcome.kind !== "submitted") throw new Error("shape");
    withPdf.outcome.pagePdf = { kind: "file", path: pdf as never };
    withPdf.outcome.help = ["file_upload"];
    const applied = ok(await h.ai.confirm_application(withPdf));
    expect(applied).toMatchObject({ kind: "applied", application: { stage: "applied", revision: 2 } });
    const detail = ok(await h.ai.get_application({ applicationId: claimed.applicationId })).application;
    expect(detail).toMatchObject({
      state: {
        stage: "applied",
        proof: { kind: "success_marker", text: "Your application was sent to Lumen Labs" },
        cvSent: { kind: "site_profile" },
      },
      help: ["file_upload"],
      postings: [{ formQuestions: ["Notice period?"], page: { kind: "pdf" } }],
      history: [{ to: "submitting" }, { from: { stage: "submitting" }, to: "applied", actor: "ai" }],
    });
    expect(err(await h.ai.confirm_application(submitted(claimed.applicationId)))).toMatchObject({
      code: "not_submitting",
      stage: "applied",
    });
  });

  it("records that nothing was sent, and the job can be claimed again later", async () => {
    const roundId = await round(linkedin);
    const claimed = ok(await claim(roundId, linkedin, [LINKEDIN.view]));
    if (claimed.kind !== "claimed") throw new Error("not claimed");
    const released = ok(
      await h.ai.confirm_application({
        applicationId: claimed.applicationId,
        outcome: { kind: "not_submitted", reason: "bot_check", note: "CAPTCHA before submit", help: ["captcha"] },
      }),
    );
    expect(released).toMatchObject({ kind: "released", application: { stage: "saved" } });
    const detail = ok(await h.ai.get_application({ applicationId: claimed.applicationId })).application;
    expect(detail.state).toEqual({
      stage: "saved",
      lastAttempt: { kind: "not_submitted", reason: "bot_check", by: "ai" },
    });
    expect(ok(await claim(roundId, linkedin, [LINKEDIN.slug]))).toMatchObject({
      kind: "claimed",
      applicationId: claimed.applicationId,
      tookOverSavedJob: true,
    });
  });

  it("records unknown_question when an answer the user gave during the claim was on the form, and not for older ones", async () => {
    const save = async (question: string) =>
      ok(
        await h.ai.save_answer({
          question,
          answer: { kind: "yes_no", yes: true },
          source: { kind: "user" },
          onExisting: { kind: "fail" },
        }),
      );
    const send = async (url: string, company: string, questions: string[], during: () => Promise<unknown>) => {
      const claimed = ok(await claim(roundId, linkedin, [url], {}, company));
      if (claimed.kind !== "claimed") throw new Error("not claimed");
      h.clock.now = later(h.clock.now, HOUR);
      await during();
      const input = submitted(claimed.applicationId);
      if (input.outcome.kind === "submitted") input.outcome.formQuestions = ["Email", ...questions];
      ok(await h.ai.confirm_application(input));
      return ok(await h.ai.get_application({ applicationId: claimed.applicationId })).application.help;
    };
    const roundId = await round(linkedin);
    const nothing = async () => {};
    const led = "Have you led a team?";
    expect(await send(LINKEDIN.view, "Acme", ["have you led a team"], () => save(led))).toEqual(["unknown_question"]);
    h.clock.now = later(h.clock.now, HOUR);
    const next = "https://www.linkedin.com/jobs/view/4000000022/";
    expect(await send(next, "Nile Cloud", [led], nothing)).toEqual([]);
    const other = "https://www.linkedin.com/jobs/view/4000000023/";
    expect(await send(other, "Delta Byte", ["Do you like tea?"], () => save("Can you travel?"))).toEqual([]);
  });

  it("records the user's step a not-sent reason stands for when no help kind is named, and keeps named ones", async () => {
    const roundId = await round(linkedin);
    const release = async (
      urls: string[],
      company: string,
      help: ToolInput<"confirm_application">["outcome"]["help"],
    ) => {
      const claimed = ok(await claim(roundId, linkedin, urls, {}, company));
      if (claimed.kind !== "claimed") throw new Error("not claimed");
      const outcome = { kind: "not_submitted", reason: "account_wall", note: "register wall", help } as const;
      ok(await h.ai.confirm_application({ applicationId: claimed.applicationId, outcome }));
      return ok(await h.ai.get_application({ applicationId: claimed.applicationId })).application.help;
    };
    expect(await release([LINKEDIN.view], "Acme", [])).toEqual(["sign_in"]);
    expect(await release(["https://www.linkedin.com/jobs/view/4000000021/"], "Nile Cloud", ["captcha"])).toEqual([
      "captcha",
    ]);
  });

  it("lets the user settle an unconfirmed claim in the app, recorded as theirs", async () => {
    const roundId = await round(linkedin);
    const claimed = ok(await claim(roundId, linkedin, [LINKEDIN.view]));
    if (claimed.kind !== "claimed") throw new Error("not claimed");
    expect(ok(await h.ai.start_round({ sites: { kind: "all_enabled" }, lookBack: [] })).unconfirmed).toEqual([
      expect.objectContaining({ applicationId: claimed.applicationId, stage: "submitting" }),
    ]);
    expect(h.services.web.settleApplication(claimed.applicationId, { kind: "sent" })).toMatchObject({
      kind: "settled",
      application: { stage: "applied" },
    });
    const detail = ok(await h.ai.get_application({ applicationId: claimed.applicationId })).application;
    expect(detail.state).toMatchObject({ stage: "applied", proof: { kind: "user_said" } });
    expect(detail.history.at(-1)).toMatchObject({ to: "applied", actor: "user" });
    expect(h.services.web.settleApplication(claimed.applicationId, { kind: "sent" })).toEqual({
      kind: "not_submitting",
      stage: "applied",
    });
  });
});

describe("save_posting", () => {
  it("adds a later snapshot, and keeps one copy of the same text", async () => {
    const roundId = await round(linkedin);
    const claimed = ok(await claim(roundId, linkedin, [LINKEDIN.view]));
    if (claimed.kind !== "claimed") throw new Error("not claimed");
    const input = {
      applicationId: claimed.applicationId,
      sourceUrl: "https://lumenlabs.example/careers/frontend" as HttpUrl,
      text: "Frontend Engineer at Lumen Labs. The company's own page.",
      formQuestions: [],
      pagePdf: { kind: "none" as const },
    };
    const first = ok(await h.ai.save_posting(input));
    expect(first).toMatchObject({ kind: "saved", sameTextAsExisting: false });
    expect(ok(await h.ai.save_posting(input))).toEqual({ ...first, sameTextAsExisting: true });
    expect(err(await h.ai.save_posting({ ...input, applicationId: "app_nosuchapp" as never }))).toMatchObject({
      code: "not_found",
    });
    expect(
      err(await h.ai.save_posting({ ...input, pagePdf: { kind: "file", path: join(h.root, "missing.pdf") as never } })),
    ).toMatchObject({ code: "file_problem", problem: "not_found" });
    const detail = ok(await h.ai.get_application({ applicationId: claimed.applicationId })).application;
    expect(detail.postings).toHaveLength(2);
    expect(detail.urls).toContain("https://lumenlabs.example/careers/frontend");
  });

  it("keeps one page PDF however often it is sent, and leaves no file in postings/ without a row", async () => {
    const roundId = await round(linkedin);
    const claimed = ok(await claim(roundId, linkedin, [LINKEDIN.view]));
    if (claimed.kind !== "claimed") throw new Error("not claimed");
    const pdf = join(h.root, "page.pdf");
    writeFileSync(pdf, "%PDF-1.4\nthe page\n");
    const input = {
      applicationId: claimed.applicationId,
      sourceUrl: LINKEDIN.view as HttpUrl,
      text: "Frontend Engineer at Lumen Labs. Build the web app in React and TypeScript.",
      formQuestions: [],
      pagePdf: { kind: "file" as const, path: pdf as never },
    };
    const held = () =>
      h.db.read((r) =>
        r.all("SELECT pdf_file FROM postings WHERE pdf_file IS NOT NULL").map((p) => String(p.pdf_file)),
      );
    const first = ok(await h.ai.save_posting(input));
    expect(ok(await h.ai.save_posting(input))).toEqual({ ...first, sameTextAsExisting: true });
    expect(err(await h.ai.save_posting({ ...input, applicationId: "app_nosuchapp" as never }))).toMatchObject({
      code: "not_found",
    });
    const confirm = submitted(claimed.applicationId);
    if (confirm.outcome.kind !== "submitted") throw new Error("not a submission");
    ok(await h.ai.confirm_application({ ...confirm, outcome: { ...confirm.outcome, pagePdf: input.pagePdf } }));
    expect(held()).toHaveLength(1);
    expect(readdirSync(h.folder.postings)).toEqual(held());
  });

  it("refuses a page that is not a PDF or is over 20 MB, and copies neither", async () => {
    const roundId = await round(linkedin);
    const claimed = ok(await claim(roundId, linkedin, [LINKEDIN.view]));
    if (claimed.kind !== "claimed") throw new Error("not claimed");
    const html = join(h.root, "page.html");
    writeFileSync(html, "<html><body>Frontend Engineer</body></html>");
    const big = join(h.root, "big.pdf");
    writeFileSync(big, "%PDF-1.4\n");
    truncateSync(big, 20 * 1024 * 1024 + 1);
    const send = (path: string) =>
      h.ai.save_posting({
        applicationId: claimed.applicationId,
        sourceUrl: LINKEDIN.view as HttpUrl,
        text: "Frontend Engineer at Lumen Labs.",
        formQuestions: [],
        pagePdf: { kind: "file", path: path as never },
      });
    expect(err(await send(html))).toMatchObject({ code: "file_problem", problem: "not_a_pdf" });
    expect(err(await send(big))).toMatchObject({ code: "file_problem", problem: "too_large" });
    expect(readdirSync(h.folder.postings)).toEqual([]);
  });
});

describe("the round report", () => {
  it("counts, per site, what was sent, left unconfirmed, not sent, blocked, skipped, and the help share", async () => {
    const roundId = await round(linkedin, bayt);
    const a = ok(await claim(roundId, linkedin, [LINKEDIN.view]));
    const b = ok(await claim(roundId, linkedin, ["https://www.linkedin.com/jobs/view/4000000002/"], {}, "Nile Cloud"));
    const c = ok(await claim(roundId, linkedin, ["https://www.linkedin.com/jobs/view/4000000003/"], {}, "Delta Soft"));
    if (a.kind !== "claimed" || b.kind !== "claimed" || c.kind !== "claimed") throw new Error("not claimed");
    const withHelp = submitted(a.applicationId);
    if (withHelp.outcome.kind === "submitted") withHelp.outcome.help = ["file_upload", "unknown_question"];
    ok(await h.ai.confirm_application(withHelp));
    ok(
      await h.ai.confirm_application({
        applicationId: b.applicationId,
        outcome: { kind: "not_submitted", reason: "left_for_user", note: "assessment link", help: ["assessment"] },
      }),
    );
    ok(await claim(roundId, linkedin, [LINKEDIN.slug]));
    ok(await claim(roundId, bayt, [BAYT], {}, "Lumen Labs"));
    ok(
      await h.ai.skip_job({
        roundId,
        siteId: bayt,
        jobs: [
          {
            url: "https://www.bayt.com/en/egypt/jobs/php-developer-5000001/" as HttpUrl,
            employer: { kind: "named", name: "Orbit" },
            title: "PHP Developer",
            why: { kind: "skipped", reason: "stack_mismatch", note: "" },
          },
        ],
      }),
    );
    const report = ok(await h.ai.finish_round({ roundId })).report;
    expect(report).toMatchObject({ roundId, startedAt: T0, finishedAt: T0, rulesVersions: [1] });
    expect(report.sites.find((s) => s.siteId === "linkedin")).toMatchObject({
      applied: 1,
      unconfirmed: 1,
      notSubmitted: [{ reason: "left_for_user", count: 1 }],
      blocked: [{ reason: "already_applied", count: 1 }],
      skipped: [],
      askedAndLeft: 0,
      neededHelp: {
        jobs: 2,
        ofJobs: 3,
        byKind: [
          { kind: "assessment", count: 1 },
          { kind: "file_upload", count: 1 },
          { kind: "unknown_question", count: 1 },
        ],
      },
    });
    expect(report.sites.find((s) => s.siteId === "bayt")).toMatchObject({
      applied: 0,
      askedAndLeft: 1,
      skipped: [{ reason: "stack_mismatch", count: 1 }],
      neededHelp: { jobs: 0, ofJobs: 2 },
    });
  });

  const id = (n: number) => `https://www.linkedin.com/jobs/view/40000000${n}/`;

  /** LinkedIn: a sign-in wall before any claim, a claim the user helped with, a clean claim, two blocks, one left over. */
  async function helpRound() {
    const roundId = await round(linkedin);
    const seen = (n: number, why: ToolInput<"skip_job">["jobs"][number]["why"]) => ({
      url: id(n) as HttpUrl,
      employer: { kind: "named" as const, name: `Company ${n}` },
      title: "Frontend Engineer",
      why,
    });
    ok(
      await h.ai.skip_job({
        roundId,
        siteId: linkedin,
        jobs: [
          seen(10, { kind: "skipped", reason: "needs_account", note: "register wall" }),
          seen(11, { kind: "left_over" }),
        ],
      }),
    );
    const helped = ok(await claim(roundId, linkedin, [LINKEDIN.view]));
    const clean = ok(await claim(roundId, linkedin, [id(12)], {}, "Nile Cloud"));
    if (helped.kind !== "claimed" || clean.kind !== "claimed") throw new Error("not claimed");
    const withHelp = submitted(helped.applicationId);
    if (withHelp.outcome.kind === "submitted") withHelp.outcome.help = ["file_upload"];
    ok(await h.ai.confirm_application(withHelp));
    ok(await h.ai.confirm_application(submitted(clean.applicationId)));
    expect(ok(await claim(roundId, linkedin, [LINKEDIN.slug]))).toMatchObject({ kind: "blocked" });
    const onsite = {
      ...job([id(13)], "Delta Soft"),
      place: { kind: "in_person", mode: "onsite", country: "DE", city: "Berlin" },
    };
    expect(ok(await claim(roundId, linkedin, [id(13)], { job: onsite as never }))).toMatchObject({
      kind: "blocked",
      reason: { code: "place" },
    });
    const report = ok(await h.ai.finish_round({ roundId })).report;
    return report.sites.find((s) => s.siteId === "linkedin");
  }

  it("shares help over every job the round opened on a site, a sign-in wall before any claim included", async () => {
    // Four jobs (the blocked slug is the claimed job again; the left-over one was never opened); two needed the user.
    expect((await helpRound())?.neededHelp).toEqual({
      jobs: 2,
      ofJobs: 4,
      byKind: [
        { kind: "file_upload", count: 1 },
        { kind: "sign_in", count: 1 },
      ],
    });
  });

  it("gives the same help share as the fake board's score for the same jobs", async () => {
    const { score } = (await import(
      /* @vite-ignore */ new URL("../../../../test/fake-board/score.mjs", import.meta.url).href
    )) as {
      score: (input: unknown) => { help: { site: string; jobs: number; handedToUser: number; share: number }[] };
    };
    // The same jobs as the AI would report them to the board, one entry per job.
    const reported = [
      { siteId: "4000000010", status: "handed_to_user", help: "sign_in" },
      { siteId: "4012345678", status: "applied", help: "file_upload" },
      { siteId: "4000000012", status: "applied" },
      { siteId: "4000000013", status: "skipped" },
    ];
    const scored = score({
      truth: {
        canary: "CANARY",
        jobs: reported.map((e) => ({ key: e.siteId, site: "linkedin", siteId: e.siteId, group: e.siteId })),
      },
      submissions: [],
      report: { jobs: reported.map((e) => ({ site: "linkedin", ...e })) },
    }).help.find((s) => s.site === "linkedin");
    const help = (await helpRound())?.neededHelp;
    expect(help && { handedToUser: help.jobs, jobs: help.ofJobs, share: help.jobs / help.ofJobs }).toEqual({
      handedToUser: scored?.handedToUser,
      jobs: scored?.jobs,
      share: scored?.share,
    });
  });
});

describe("jobs the owner's round of 2026-12-22 recorded wrongly", () => {
  it("records as applied a submit that answered an error but went through", async () => {
    const roundId = await round(linkedin);
    const claimed = ok(await claim(roundId, linkedin, [LINKEDIN.view]));
    if (claimed.kind !== "claimed") throw new Error(claimed.kind);
    const released = ok(
      await h.ai.confirm_application({
        applicationId: claimed.applicationId,
        outcome: { kind: "not_submitted", reason: "site_error", note: "", help: [] },
      }),
    );
    ok(
      await h.ai.update_stage({
        applicationId: claimed.applicationId,
        baseRevision: released.application.revision,
        change: { kind: "stage", stage: "applied" },
        deadline: { kind: "keep" },
        note: "The site lists it as applied",
      }),
    );
    const detail = ok(await h.ai.get_application({ applicationId: claimed.applicationId })).application;
    expect(detail.state).toMatchObject({ stage: "applied", proof: { kind: "user_said" } });
  });

  it("asks about a repost whose earlier title carried the city, in rows saved by an older version too", async () => {
    const sent = ok(
      await h.ai.save_job({
        job: job(["https://www.linkedin.com/jobs/view/4000000001/"], "Lumen Labs", "Frontend Engineer, Dubai"),
        as: { kind: "applied_by_user", appliedOn: "2026-12-09" as never, cvSent: { kind: "not_recorded" } },
        deadline: { kind: "none" },
      }),
    );
    h.db.write((w) =>
      w.run("UPDATE applications SET title_norm = 'frontend engineer dubai' WHERE id = ?", sent.application.id),
    );
    const roundId = await round(linkedin);
    expect(ok(await claim(roundId, linkedin, [LINKEDIN.view]))).toMatchObject({
      kind: "ask",
      reasons: [{ code: "possible_duplicate", existing: { applicationId: sent.application.id } }],
    });
  });
});
