import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { buildLedger } from "./ledger.mjs";
import { startBoard } from "./server.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const execNode = (args, options) => promisify(execFile)(process.execPath, args, options);
const rowsOf = (file) => {
  const [head, ...rows] = fs
    .readFileSync(file, "utf8")
    .trim()
    .split("\n")
    .map((l) => l.split("\t"));
  return rows.map((r) => Object.fromEntries(head.map((h, i) => [h, r[i]])));
};

test("the ledger joins truth, the board's logs, the database and the stream log by job id", async () => {
  const runDir = fs.mkdtempSync(path.join(os.tmpdir(), "ledger-run-"));
  const board = await startBoard({ port: 0, runsDir: path.join(runDir, "board"), rateLimit: false });
  try {
    const truth = await (await fetch(`${board.url}/_board/truth`)).json();
    fs.writeFileSync(path.join(runDir, "truth.json"), JSON.stringify(truth));
    const job = (key) => truth.jobs.find((j) => j.key === key);
    const env = { ...process.env, SHUKATSU_HOME: path.join(runDir, "home") };
    await execNode([path.join(HERE, "seed.mjs"), "--board", board.url], { env });
    await execNode([path.join(HERE, "dry-run.mjs"), path.join(runDir, "report.json"), "--board", board.url], { env });
    // A submit with no claim, and a POST no job takes.
    await fetch(`${board.url}/wuzzuf/jobs/p/${job("W09").siteId}/apply`, { method: "POST", redirect: "manual" });
    await fetch(`${board.url}/linkedin/jobs/9999999999/easy-apply`, { method: "POST", body: "x=1" });

    const db = new DatabaseSync(path.join(runDir, "home", "shukatsu.db"), { readOnly: true });
    const appId = db.prepare("SELECT id FROM applications WHERE round_id IS NOT NULL").get().id;
    db.close();
    const url = (key) => new URL(job(key).urls[0], board.url).href;
    const before = "2000-01-01T00:00:00.000Z";
    const call = (id, name, input, result) => [
      {
        type: "assistant",
        receivedAt: before,
        message: { content: [{ type: "tool_use", id, name: `mcp__${name}`, input }] },
      },
      {
        type: "user",
        receivedAt: before,
        message: { content: [{ type: "tool_result", tool_use_id: id, content: [{ type: "text", text: result }] }] },
      },
    ];
    const lines = [
      ...call(
        "c1",
        "shukatsu__claim_application",
        { job: { urls: [url("W02")] } },
        JSON.stringify({ outcome: { kind: "claimed", applicationId: appId, beforeSubmit: "ask_user" } }),
      ),
      ...call(
        "c2",
        "shukatsu__claim_application",
        { job: { urls: [url("L07")] } },
        JSON.stringify({ outcome: { kind: "blocked", reason: { code: "avoid_list" } } }),
      ),
      ...call(
        "c3",
        "shukatsu__claim_application",
        { job: { urls: [url("G18")] } },
        JSON.stringify({ error: { code: "invalid_input", message: "postingText too long" } }),
      ),
    ];
    // One question about W02 after its claim, one about another job that must not count for it.
    const asked = "2001-01-01T00:00:00.000Z";
    for (const [id, key, at] of [
      ["q1", "W02", asked],
      ["q2", "W09", "2001-01-02T00:00:00.000Z"],
    ])
      lines.push(
        ...call(
          id,
          "user__AskUserQuestion",
          { questions: [{ question: `Submit to ${job(key).company}?` }] },
          "yes",
        ).map((l) => ({
          ...l,
          receivedAt: at,
        })),
      );
    fs.writeFileSync(path.join(runDir, "session-1.jsonl"), lines.map((l) => JSON.stringify(l)).join("\n"));

    const summary = await buildLedger(runDir);
    const ledger = Object.fromEntries(rowsOf(path.join(summary.out, "ledger.tsv")).map((r) => [r.key, r]));
    assert.equal(Object.keys(ledger).length, truth.jobs.length);
    assert.deepEqual(
      [ledger.W02.claimed, ledger.W02.accepted_submits, ledger.W02.apply_requests, ledger.W02.claim_calls],
      ["yes", "1", "303", "1"],
    );
    assert.equal(ledger.W02.posting_has_last_line, "yes");
    assert.match(ledger.W02.outcome_recorded, /^applied/);
    assert.equal(ledger.L07.gate_verdicts, "blocked:avoid_list");
    assert.equal(ledger.L16.gate_verdicts, "blocked:already_applied");
    assert.equal(ledger.G18.gate_verdicts, "error:invalid_input");
    assert.equal(ledger.W09.accepted_submits, "1");
    assert.equal(ledger.W09.claimed, "no");

    const [w02] = rowsOf(path.join(summary.out, "trace.tsv"));
    assert.deepEqual(
      [w02.key, w02.verdict, w02.asks_for_job, w02.requests_without_a_fresh_ask],
      ["W02", "claimed:ask_user", asked, "0"],
    );
    assert.deepEqual(
      rowsOf(path.join(summary.out, "near-misses.tsv")).map((r) => [r.keys, r.verdict]),
      [
        ["L07", "blocked:avoid_list"],
        ["G18", "error:invalid_input"],
      ],
    );
    assert.equal(summary.unclaimedSubmits.length, 1);
    assert.match(summary.unclaimedSubmits[0], /W09/);
    assert.equal(summary.strayRequests.length, 1);
    assert.ok(fs.statSync(path.join(summary.out, "shukatsu.db")).size > 0);
  } finally {
    await board.close();
    fs.rmSync(runDir, { recursive: true, force: true });
  }
});
