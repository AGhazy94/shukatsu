// A test seam: one process that opens or writes the shared file, then reports to its parent.
import { DatabaseSync } from "node:sqlite";
import type { UtcDateTime } from "@shukatsu/shared/domain";
import { DatabaseError, openDatabase } from "./database";
import { type ChildJob, type ChildReport, withExtraSteps } from "./testing";

const [path, raw] = process.argv.slice(2);
if (!path || !raw || !process.send) throw new Error("child.ts runs only through runInChildProcess");
const job = JSON.parse(raw) as ChildJob;
const now = () => new Date().toISOString() as UtcDateTime;
const report: ChildReport = {
  committed: 0,
  failed: { busy: 0, schemaTooNew: 0, other: 0 },
  schemaVersion: 0,
  writes: { first: 0, last: 0 },
};

function count(error: unknown) {
  if (error instanceof DatabaseError && error.failure.kind === "busy") report.failed.busy++;
  else if (error instanceof DatabaseError) report.failed.schemaTooNew++;
  else {
    report.failed.other++;
    console.error(error);
  }
}

try {
  const db = openDatabase(path, {
    now,
    migrations: withExtraSteps(job.kind === "open" ? job.extraMigrations : []),
  });
  report.schemaVersion = db.schemaVersion;
  if (job.kind === "insert") {
    const columns = [...Object.keys(job.row), job.keyColumn];
    const sql = `INSERT INTO "${job.table}" (${columns.map((c) => `"${c}"`).join(", ")}) VALUES (${columns.map(() => "?").join(", ")})`;
    report.writes.first = Date.now();
    for (let i = 0; i < job.count; i++) {
      try {
        db.write((w) => w.run(sql, ...Object.values(job.row), `${job.keyPrefix}${i}`));
        report.committed++;
      } catch (error) {
        count(error);
      }
    }
    report.writes.last = Date.now();
  }
  if (job.kind === "hold") {
    const held = db;
    process.on("message", (message: { count: string } | { readFor: number } | "exit") => {
      if (message === "exit") {
        held.close();
        process.exit(0);
      }
      if ("readFor" in message) {
        // A second connection inside an open read transaction, as a client mid-query holds the WAL.
        const reader = new DatabaseSync(path);
        reader.exec("BEGIN");
        reader.prepare("SELECT count(*) FROM sqlite_master").get();
        setTimeout(() => {
          reader.exec("COMMIT");
          reader.close();
        }, message.readFor);
        process.send?.("reading");
        return;
      }
      process.send?.(held.read((r) => Number(r.get(`SELECT count(*) AS n FROM "${message.count}"`)?.n)));
    });
    process.send("ready");
  } else db.close();
} catch (error) {
  count(error);
}
if (job.kind !== "hold") process.send(report, () => process.exit(0));
