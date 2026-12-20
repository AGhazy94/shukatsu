// Real processes on one data folder: two clients racing for one job, and processes killed with SIGKILL mid-round.
import { type ChildProcess, fork } from "node:child_process";
import { existsSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { join } from "node:path";
import type { RoundId, SiteId } from "@shukatsu/shared/domain";
import type { ToolInput } from "@shukatsu/shared/tools";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { RoundChildJob, RoundChildReport } from "../../test/round-child";
import { firstRules, type Harness, HOUR, job, LINKEDIN, later, ok, openHarness, T0 } from "../../test/round-fixtures";

const linkedin = "linkedin" as SiteId;
const wuzzuf = "wuzzuf" as SiteId;
let h: Harness;
let roundId: RoundId;
const children: ChildProcess[] = [];

beforeEach(async () => {
  h = openHarness("process");
  ok(await h.ai.save_rules(firstRules));
  roundId = ok(
    await h.ai.start_round({
      sites: { kind: "only", siteIds: [linkedin, wuzzuf] },
      lookBack: [
        { siteId: linkedin, days: 2 },
        { siteId: wuzzuf, days: 2 },
      ],
    }),
  ).roundId as RoundId;
  // The children read a real clock; the harness's moves on so its next round starts after theirs.
  h.clock.now = later(new Date().toISOString() as never, HOUR);
});

afterEach(() => {
  for (const child of children.splice(0)) child.kill("SIGKILL");
  h.close();
});

/** Starts one Shukatsu process on the harness's data folder and waits until it is ready. */
async function spawn(childJob: RoundChildJob) {
  const child = fork(new URL("../../test/round-child.ts", import.meta.url), [h.root, JSON.stringify(childJob)], {
    execArgv: ["--import", import.meta.resolve("tsx")],
    stdio: ["ignore", "inherit", "inherit", "ipc"],
  });
  children.push(child);
  await new Promise<void>((resolve, reject) => {
    child.once("message", () => resolve());
    child.once("exit", (code) => reject(new Error(`child exited ${code} before it was ready`)));
  });
  const report = new Promise<RoundChildReport>((resolve) =>
    child.once("message", (m) => resolve(m as RoundChildReport)),
  );
  return { child, go: () => child.send("go"), report };
}

const kill = (child: ChildProcess) =>
  new Promise<void>((resolve) => {
    child.once("exit", () => resolve());
    child.kill("SIGKILL");
  });

const claimInput = (urls: string[]): ToolInput<"claim_application"> => ({
  origin: { kind: "round", roundId, siteId: linkedin },
  job: job(urls),
  resolvedAsks: [],
});

const count = (table: string) => h.db.read((r) => Number(r.get(`SELECT count(*) AS n FROM ${table}`)?.n));
const integrity = () => h.db.read((r) => r.get("PRAGMA integrity_check")?.integrity_check);
const kindOf = (outcome: unknown) => (outcome as { result?: { kind: string } }).result?.kind;

/** What the next round sees for the same job: a block that says the earlier claim is unconfirmed. */
async function nextRoundBlocks(applicationId: string) {
  ok(await h.ai.finish_round({ roundId }));
  const next = ok(
    await h.ai.start_round({ sites: { kind: "only", siteIds: [linkedin] }, lookBack: [{ siteId: linkedin, days: 2 }] }),
  );
  expect(next.unconfirmed).toEqual([expect.objectContaining({ applicationId, stage: "submitting" })]);
  const again = ok(
    await h.ai.claim_application({
      origin: { kind: "round", roundId: next.roundId, siteId: linkedin },
      job: job([LINKEDIN.pane]),
      resolvedAsks: [],
    }),
  );
  expect(again).toMatchObject({
    kind: "blocked",
    reason: { code: "submitted_unconfirmed", existing: { applicationId } },
  });
  expect(count("applications")).toBe(1);
  expect(integrity()).toBe("ok");
}

describe("two clients claiming one job at once", () => {
  it("send one application: one claims, the other is told it is unconfirmed", async () => {
    const holdMs = 300;
    const a = await spawn({ kind: "claim", input: claimInput([LINKEDIN.view]), holdMs });
    const b = await spawn({ kind: "claim", input: claimInput([LINKEDIN.slug]), holdMs });
    a.go();
    b.go();
    const reports = await Promise.all([a.report, b.report]);
    // Both calls were in flight together: each started before the other returned.
    expect(reports[0].called).toBeLessThan(reports[1].returned);
    expect(reports[1].called).toBeLessThan(reports[0].returned);
    expect(reports.map((r) => kindOf(r.outcome)).sort()).toEqual(["blocked", "claimed"]);
    const blocked = reports.find((r) => kindOf(r.outcome) === "blocked")?.outcome;
    expect(blocked).toMatchObject({ result: { reason: { code: "submitted_unconfirmed" } } });
    expect(count("applications")).toBe(1);
    expect(count("application_keys")).toBe(1);
    expect(integrity()).toBe("ok");
  });
});

describe("a process killed with SIGKILL", () => {
  it("between claim and confirm: the next round claims nothing twice", async () => {
    const a = await spawn({ kind: "claim", input: claimInput([LINKEDIN.view]), holdMs: 0 });
    a.go();
    const { outcome } = await a.report;
    expect(kindOf(outcome)).toBe("claimed");
    await kill(a.child);
    await nextRoundBlocks((outcome as { result: { applicationId: string } }).result.applicationId);
  });

  it("between the browser's submit and confirm: the site got one application, and gets no second", async () => {
    const submissions: string[] = [];
    const site: Server = createServer((req, res) => {
      let body = "";
      req.on("data", (chunk) => {
        body += chunk;
      });
      req.on("end", () => {
        submissions.push(body);
        res.end("Application sent");
      });
    });
    await new Promise<void>((resolve) => site.listen(0, "127.0.0.1", resolve));
    const port = (site.address() as { port: number }).port;
    try {
      const a = await spawn({
        kind: "claim_and_submit",
        input: claimInput([LINKEDIN.view]),
        submitTo: `http://127.0.0.1:${port}/apply`,
      });
      a.go();
      const { outcome } = await a.report;
      await kill(a.child);
      expect(submissions).toHaveLength(1);
      const applicationId = (outcome as { result: { applicationId: string } }).result.applicationId;
      await nextRoundBlocks(applicationId);
      expect(submissions).toHaveLength(1);
      // The user settles it on Today; it then counts as applied, still once.
      expect(h.services.web.settleApplication(applicationId as never, { kind: "sent" })).toMatchObject({
        kind: "settled",
      });
      expect(h.db.read((r) => r.get("SELECT stage FROM applications")?.stage)).toBe("applied");
    } finally {
      await new Promise((resolve) => site.close(resolve));
    }
  });

  it("between two writes of one claim: nothing of it was kept, and the job is claimed once later", async () => {
    const marker = join(h.root, "inside");
    const a = await spawn({ kind: "freeze_in_claim", input: claimInput([LINKEDIN.view]), afterWrites: 1, marker });
    a.go();
    while (!existsSync(marker)) await new Promise((resolve) => setTimeout(resolve, 10));
    await kill(a.child);
    for (const table of ["applications", "postings", "application_keys", "application_urls", "screenings"])
      expect(count(table), table).toBe(0);
    expect(integrity()).toBe("ok");
    const claimed = ok(await h.ai.claim_application(claimInput([LINKEDIN.pane])));
    expect(claimed.kind).toBe("claimed");
    if (claimed.kind !== "claimed") return;
    await nextRoundBlocks(claimed.applicationId);
  });

  it("in the middle of a round: finished sites moved on, unfinished ones stay where they were", async () => {
    const a = await spawn({ kind: "finish_one_site", roundId, siteId: linkedin });
    a.go();
    expect(kindOf((await a.report).outcome)).toBe("site_ended");
    await kill(a.child);
    const resumed = ok(await h.ai.start_round({ sites: { kind: "only", siteIds: [linkedin, wuzzuf] }, lookBack: [] }));
    expect(resumed).toMatchObject({ roundId, resumed: true });
    const state = (id: string) => resumed.sites.find((s) => s.siteId === id)?.state.state;
    expect([state("linkedin"), state("wuzzuf")]).toEqual(["finished", "pending"]);
    const through = (id: string) =>
      h.db.read((r) => r.get("SELECT searched_through FROM sites WHERE id = ?", id)?.searched_through ?? null);
    expect(through("linkedin")).toBe(T0);
    expect(through("wuzzuf")).toBeNull();
    expect(integrity()).toBe("ok");
  });
});
