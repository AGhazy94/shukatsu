// A test seam: one Shukatsu process against a shared data folder, driven by claim.process.test.ts and killed by it.

import { writeFileSync } from "node:fs";
import type { AppSettlement } from "@shukatsu/shared/api";
import type { ApplicationId, RoundId, SiteId, UtcDateTime } from "@shukatsu/shared/domain";
import { searchedWhole } from "@shukatsu/shared/testing/searches";
import type { ToolInput } from "@shukatsu/shared/tools";
import { openDataFolder } from "@/lib/data-folder";
import { type Database, migrations, openDatabase, type Writer } from "@/lib/db/database";
import { createServices } from "@/services";

export type RoundChildJob =
  /** Waits for "go", then claims; `holdMs` sleeps inside the transaction before its first write. */
  | { kind: "claim"; input: ToolInput<"claim_application">; holdMs: number }
  /** Claims, then submits the form to a fake site, then reports; the parent kills it before any confirm. */
  | { kind: "claim_and_submit"; input: ToolInput<"claim_application">; submitTo: string }
  /** Claims, and freezes inside the transaction after `afterWrites` writes, leaving `marker` for the parent. */
  | { kind: "freeze_in_claim"; input: ToolInput<"claim_application">; afterWrites: number; marker: string }
  /** Finishes one site of the open round, then reports; the parent kills it with the round still open. */
  | { kind: "finish_one_site"; roundId: RoundId; siteId: SiteId }
  /** Runs one gate operation and freezes at `point`: before that write statement, or `count` writes in (before COMMIT), or after COMMIT. */
  | { kind: "op_at"; op: GateOp; point: number | "after_commit" | "never"; marker: string };

export type GateOp =
  | { name: "claim"; input: ToolInput<"claim_application"> }
  | { name: "confirm"; input: ToolInput<"confirm_application"> }
  | { name: "settle"; applicationId: ApplicationId; outcome: AppSettlement };

export type RoundChildReport = { outcome: unknown; called: number; returned: number; writes: number };

const [root, raw] = process.argv.slice(2);
if (!root || !raw || !process.send) throw new Error("round-child.ts runs only from claim.process.test.ts");
const job = JSON.parse(raw) as RoundChildJob;
const real = openDatabase(openDataFolder(root).databaseFile, {
  now: () => new Date().toISOString() as UtcDateTime,
  migrations,
});

const sleep = (ms: number) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

/** Set on "go", so the built-in sites seeded at start-up are not counted. */
let armed = false;

/** The real database, with a pause or a freeze placed between the writes of one transaction. */
function instrumented(onRun: (count: number) => void): Database {
  let runs = 0;
  return {
    ...real,
    schemaVersion: real.schemaVersion,
    write: (fn) =>
      real.write((w) =>
        fn({
          ...w,
          run: (sql, ...params) => {
            if (armed) onRun(runs++);
            return w.run(sql, ...params);
          },
        } satisfies Writer),
      ),
  };
}

let db = real;
if (job.kind === "claim" && job.holdMs > 0)
  db = instrumented((count) => {
    if (count === 0) sleep(job.holdMs);
  });
if (job.kind === "freeze_in_claim")
  db = instrumented((count) => {
    if (count !== job.afterWrites) return;
    writeFileSync(job.marker, "inside");
    sleep(60_000);
  });

/** Writes the marker and waits to be killed. */
const freeze = (marker: string) => {
  writeFileSync(marker, "inside");
  sleep(60_000);
};
let writes = 0;
if (job.kind === "op_at") {
  const { point, marker } = job;
  db = {
    ...real,
    schemaVersion: real.schemaVersion,
    write: (fn) => {
      const out = real.write((w) => {
        let runs = 0;
        const result = fn({
          ...w,
          run: (sql, ...params) => {
            if (armed && runs === point) freeze(marker);
            runs++;
            return w.run(sql, ...params);
          },
        } satisfies Writer);
        if (armed) {
          writes = runs;
          if (runs === point) freeze(marker);
        }
        return result;
      });
      if (armed && point === "after_commit") freeze(marker);
      return out;
    },
  };
}

const unused = async (): Promise<never> => {
  throw new Error("not used");
};
const services = createServices({ db, folder: openDataFolder(root), fetch, openApp: unused });
const ai = services.as("ai");
const report = (outcome: unknown, called: number) =>
  process.send?.({ outcome, called, returned: Date.now(), writes } satisfies RoundChildReport);

async function run() {
  armed = true;
  const called = Date.now();
  if (job.kind === "claim" || job.kind === "freeze_in_claim") report(await ai.claim_application(job.input), called);
  else if (job.kind === "op_at") {
    const { op } = job;
    if (op.name === "claim") report(await ai.claim_application(op.input), called);
    else if (op.name === "confirm") report(await ai.confirm_application(op.input), called);
    else report(services.web.settleApplication(op.applicationId, op.outcome), called);
  } else if (job.kind === "claim_and_submit") {
    const outcome = await ai.claim_application(job.input);
    if ("result" in outcome && outcome.result.kind === "claimed")
      await fetch(job.submitTo, {
        method: "POST",
        body: JSON.stringify({ applicationId: outcome.result.applicationId }),
      });
    report(outcome, called);
  } else {
    const round = await ai.start_round({ sites: { kind: "only", siteIds: [job.siteId] }, lookBack: [] });
    if (!("result" in round) || round.result.kind !== "round") throw new Error(JSON.stringify(round));
    const outcome = searchedWhole(round.result, job.siteId);
    report(await ai.finish_site({ roundId: job.roundId, siteId: job.siteId, outcome, help: [] }), called);
  }
}

process.on("message", (message) => {
  if (message === "go") void run();
  if (message === "exit") {
    real.close();
    process.exit(0);
  }
});
process.send("ready");
