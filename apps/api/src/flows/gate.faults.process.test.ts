// SIGKILL at every write point of claim, confirm and settle: the file stays sound, state is before or after, and resuming sends nothing twice.
import { existsSync, mkdirSync, mkdtempSync, readdirSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ApplicationId, LocalPath, RoundId, SiteId } from "@shukatsu/shared/domain";
import type { ToolInput } from "@shukatsu/shared/tools";
import { describe, expect, it } from "vitest";
import { createServices } from "@/services";
import type { GateOp } from "../../test/round-child";
import { firstRules, type Harness, HOUR, job, LINKEDIN, later, ok, openHarness } from "../../test/round-fixtures";
import { killChild, spawnRoundChild } from "../../test/spawn-round-child";

const linkedin = "linkedin" as SiteId;
const CAREERS = "https://lumenlabs.example/careers/frontend-engineer";

type Prepared = { op: GateOp; roundId: RoundId; resume(): Promise<string>; pdf?: string };
type Case = {
  name: string;
  prepare(h: Harness): Promise<Prepared>;
  /** What the same operation answers when the killed one did not commit, and when it did. */
  resumed: { notCommitted: string; committed: string };
  /** The job may be claimed again after resuming (a release sends nothing). */
  claimableAfter: boolean;
};

async function onboarded(h: Harness): Promise<RoundId> {
  ok(await h.ai.save_rules(firstRules));
  const started = ok(
    await h.ai.start_round({ sites: { kind: "only", siteIds: [linkedin] }, lookBack: [{ siteId: linkedin, days: 2 }] }),
  );
  // The child reads a real clock; the harness's moves on so its own writes come after the child's.
  h.clock.now = later(new Date().toISOString() as never, HOUR);
  return started.roundId as RoundId;
}

const claimInput = (roundId: RoundId, urls = [LINKEDIN.view]): ToolInput<"claim_application"> => ({
  origin: { kind: "round", roundId, siteId: linkedin },
  job: job(urls),
  resolvedAsks: [],
});

const confirmInput = (applicationId: ApplicationId, pdfPath?: string): ToolInput<"confirm_application"> => ({
  applicationId,
  outcome: {
    kind: "submitted",
    successMarker: "Thanks for applying to Lumen Labs",
    cvSent: { kind: "site_profile" },
    pagePdf: pdfPath ? { kind: "file", path: pdfPath as LocalPath } : { kind: "none" },
    formQuestions: [],
    help: [],
    textsSent: [],
  },
});

const kindOf = (outcome: unknown) => {
  const o = outcome as { result?: { kind: string }; error?: { code: string }; kind?: string };
  return o.result?.kind ?? o.error?.code ?? o.kind ?? "?";
};

async function claimed(h: Harness, roundId: RoundId) {
  const c = ok(await h.ai.claim_application(claimInput(roundId)));
  if (c.kind !== "claimed") throw new Error(`not claimed: ${JSON.stringify(c)}`);
  return c.applicationId as ApplicationId;
}

const CASES: Case[] = [
  {
    name: "claim",
    resumed: { notCommitted: "claimed", committed: "blocked" },
    claimableAfter: false,
    async prepare(h) {
      const roundId = await onboarded(h);
      const input = claimInput(roundId);
      return { roundId, op: { name: "claim", input }, resume: async () => kindOf(await h.ai.claim_application(input)) };
    },
  },
  {
    name: "claim that folds two saved rows",
    resumed: { notCommitted: "claimed", committed: "blocked" },
    claimableAfter: false,
    async prepare(h) {
      const roundId = await onboarded(h);
      for (const url of [LINKEDIN.view, CAREERS])
        ok(await h.ai.save_job({ job: job([url]), as: { kind: "to_apply_later" }, deadline: { kind: "none" } }));
      const input = claimInput(roundId, [LINKEDIN.view, CAREERS]);
      return { roundId, op: { name: "claim", input }, resume: async () => kindOf(await h.ai.claim_application(input)) };
    },
  },
  {
    name: "confirm",
    resumed: { notCommitted: "applied", committed: "not_submitting" },
    claimableAfter: false,
    async prepare(h) {
      const roundId = await onboarded(h);
      const input = confirmInput(await claimed(h, roundId));
      return {
        roundId,
        op: { name: "confirm", input },
        resume: async () => kindOf(await h.ai.confirm_application(input)),
      };
    },
  },
  {
    name: "confirm with a page PDF",
    resumed: { notCommitted: "applied", committed: "not_submitting" },
    claimableAfter: false,
    async prepare(h) {
      const roundId = await onboarded(h);
      const pdf = join(mkdtempSync(join(tmpdir(), "shukatsu-pdf-")), "page.pdf");
      writeFileSync(pdf, "%PDF-1.4\n% a page the browser printed\n");
      const input = confirmInput(await claimed(h, roundId), pdf);
      return {
        roundId,
        pdf,
        op: { name: "confirm", input },
        resume: async () => kindOf(await h.ai.confirm_application(input)),
      };
    },
  },
  {
    name: "settle: the user says it went",
    resumed: { notCommitted: "settled", committed: "not_submitting" },
    claimableAfter: false,
    async prepare(h) {
      const roundId = await onboarded(h);
      const applicationId = await claimed(h, roundId);
      const outcome = { kind: "sent" } as const;
      return {
        roundId,
        op: { name: "settle", applicationId, outcome },
        resume: async () => kindOf(h.services.web.settleApplication(applicationId, outcome)),
      };
    },
  },
  {
    name: "settle: the user says nothing went",
    resumed: { notCommitted: "settled", committed: "not_submitting" },
    claimableAfter: true,
    async prepare(h) {
      const roundId = await onboarded(h);
      const applicationId = await claimed(h, roundId);
      const outcome = { kind: "not_sent", reason: "site_error", note: "the site errored" } as never;
      return {
        roundId,
        op: { name: "settle", applicationId, outcome },
        resume: async () => kindOf(h.services.web.settleApplication(applicationId, outcome)),
      };
    },
  },
];

/** Row counts of every table plus each application's stage: what a kill must leave exactly as it found it, or as the commit made it. */
function snapshot(h: Harness): string {
  return h.db.read((r) => {
    const names = r.all(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name",
    );
    const counts = names.map((t) => `${t.name}=${Number(r.get(`SELECT count(*) AS n FROM ${t.name}`)?.n)}`);
    const stages = r.all("SELECT stage, count(*) AS n FROM applications GROUP BY stage ORDER BY stage");
    return `${counts.join(" ")} | ${stages.map((s) => `${s.stage}:${s.n}`).join(" ")}`;
  });
}

const sound = (h: Harness) =>
  h.db.read((r) => ({
    integrity: r.get("PRAGMA integrity_check")?.integrity_check,
    foreignKeys: r.all("PRAGMA foreign_key_check").length,
  }));

/** Runs one operation in a child and kills it at `point`, or lets it finish when point is "never". */
async function runChild(h: Harness, prepared: Prepared, point: number | "after_commit" | "never") {
  const marker = join(h.root, `frozen-${point}`);
  const child = await spawnRoundChild(h, { kind: "op_at", op: prepared.op, point, marker });
  child.go();
  if (point === "never") {
    const report = await child.report;
    await killChild(child.child);
    return report;
  }
  const deadline = Date.now() + 30_000;
  while (!existsSync(marker)) {
    if (Date.now() > deadline) throw new Error(`the child never reached write point ${point}`);
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  await killChild(child.child);
  return null;
}

const unheldPdfs = (h: Harness) =>
  h.db.read((r) =>
    readdirSync(h.folder.postings).filter((f) => !r.get("SELECT 1 FROM postings WHERE pdf_file = ?", f)),
  );

const notUsed = async (): Promise<never> => {
  throw new Error("not used here");
};

/** A later start of Shukatsu on the same folder: the leftover files are older than any write still in flight. */
function restartLater(h: Harness) {
  for (const file of unheldPdfs(h)) {
    const old = new Date(Date.now() - HOUR);
    utimesSync(join(h.folder.postings, file), old, old);
  }
  createServices({ db: h.db, folder: h.folder, fetch: notUsed, openApp: notUsed });
}

describe.each(CASES)("SIGKILL at every write point of $name", (c) => {
  it("leaves the state before or after it, a sound file, and resuming sends nothing twice", {
    timeout: 240_000,
  }, async () => {
    mkdirSync(tmpdir(), { recursive: true });
    const probe = openHarness("fault-probe");
    let writes: number;
    let afterSnapshot: string;
    let beforeSnapshot: string;
    try {
      const prepared = await c.prepare(probe);
      beforeSnapshot = snapshot(probe);
      const report = await runChild(probe, prepared, "never");
      writes = report?.writes ?? 0;
      afterSnapshot = snapshot(probe);
    } finally {
      probe.close();
    }
    if (process.env.FAULT_VERBOSE) console.error(`${c.name}: ${writes} write statements`);
    expect(writes, "the operation wrote nothing").toBeGreaterThan(0);
    expect(afterSnapshot).not.toBe(beforeSnapshot);

    const points: Array<number | "after_commit"> = [...Array(writes + 1).keys(), "after_commit"];
    const failures: string[] = [];
    const concurrency = 6;
    for (let i = 0; i < points.length; i += concurrency) {
      await Promise.all(
        points.slice(i, i + concurrency).map(async (point) => {
          const h = openHarness(`fault-${point}`);
          try {
            const prepared = await c.prepare(h);
            const before = snapshot(h);
            await runChild(h, prepared, point);
            const committed = point === "after_commit";
            const label = `${c.name} killed at ${point}`;
            const now = snapshot(h);
            if (now !== (committed ? afterSnapshot : before))
              failures.push(
                `${label}: state is ${now}, wanted the state ${committed ? "after" : "before"} the operation`,
              );
            const s = sound(h);
            if (s.integrity !== "ok" || s.foreignKeys !== 0)
              failures.push(`${label}: file not sound ${JSON.stringify(s)}`);
            const again = await prepared.resume();
            const want = committed ? c.resumed.committed : c.resumed.notCommitted;
            if (again !== want) failures.push(`${label}: resuming answered ${again}, wanted ${want}`);
            const applications = Number(h.db.read((r) => r.get("SELECT count(*) AS n FROM applications")?.n));
            const sent = Number(
              h.db.read((r) => r.get("SELECT count(*) AS n FROM stage_events WHERE to_stage = 'applied'")?.n),
            );
            if (applications !== 1) failures.push(`${label}: ${applications} applications after resuming`);
            if (sent > 1) failures.push(`${label}: ${sent} applied events`);
            if (!c.claimableAfter) {
              const second = kindOf(await h.ai.claim_application(claimInput(prepared.roundId)));
              if (second === "claimed") failures.push(`${label}: the job was claimed a second time`);
            }
            const s2 = sound(h);
            if (s2.integrity !== "ok" || s2.foreignKeys !== 0) failures.push(`${label}: file not sound after resuming`);
            if (prepared.pdf) restartLater(h);
            if (prepared.pdf && unheldPdfs(h).length)
              failures.push(`${label}: ${unheldPdfs(h).length} page PDF(s) in postings/ that no posting holds`);
          } finally {
            h.close();
          }
        }),
      );
    }
    expect(failures).toEqual([]);
  });
});

describe("a page PDF that no posting holds yet", () => {
  it("is kept by a start that happens while its confirm is in flight", async () => {
    const h = openHarness("fault-fresh");
    try {
      writeFileSync(join(h.folder.postings, "0123456789abcdef01234567.pdf"), "%PDF-1.4\n");
      createServices({ db: h.db, folder: h.folder, fetch: notUsed, openApp: notUsed });
      expect(unheldPdfs(h)).toEqual(["0123456789abcdef01234567.pdf"]);
    } finally {
      h.close();
    }
  });
});
