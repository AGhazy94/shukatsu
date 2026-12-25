#!/usr/bin/env node
// Usage: node test/fake-board/ledger.mjs <runs/ai-…>, which writes ledger/ beside the run's logs.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import { resolveRef } from "./data.mjs";
import { startBoard } from "./server.mjs";

export const boardSite = (siteId) => siteId?.split("-").at(-1);
const readJson = (f, fallback) => (fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, "utf8")) : fallback);
const tsv = (rows) =>
  `${rows.map((r) => r.map((c) => String(c ?? "").replace(/[\t\n\r]+/g, " ")).join("\t")).join("\n")}\n`;

const timeOf = (m) => m.receivedAt ?? m.timestamp;

/** Every tool call in the stream log with its result and times, in order. */
export function toolCalls(lines) {
  const calls = [];
  const byId = new Map();
  for (const m of lines) {
    for (const c of m.message?.content ?? []) {
      if (c.type === "tool_use") {
        const call = {
          id: c.id,
          name: c.name.replace(/^mcp__(plugin_shukatsu_)?/, ""),
          input: c.input ?? {},
          at: timeOf(m),
        };
        calls.push(call);
        byId.set(c.id, call);
      } else if (c.type === "tool_result" && byId.has(c.tool_use_id)) {
        const call = byId.get(c.tool_use_id);
        const text = Array.isArray(c.content)
          ? c.content
              .filter((x) => x.type === "text")
              .map((x) => x.text)
              .join("\n")
          : String(c.content ?? "");
        Object.assign(call, { resultAt: timeOf(m), isError: Boolean(c.is_error), text });
      }
    }
  }
  return calls;
}

const parsed = (text) => {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
};

/** Each result of a session carries its running total, so the last one is what the session cost. */
export const sessionCost = (results) => results.at(-1)?.total_cost_usd ?? 0;

const readLog = (f) => fs.readFileSync(f, "utf8").split("\n").map(parsed).filter(Boolean);

/** The log lines of a run folder, one list per session, or of one .jsonl file with its subagents' lines in time order. */
export function readSessions(target) {
  if (fs.statSync(target).isDirectory())
    return fs
      .readdirSync(target)
      .filter((f) => /^session-\d+\.jsonl$/.test(f))
      .sort()
      .map((f) => readLog(path.join(target, f)));
  const dir = path.join(target.replace(/\.jsonl$/, ""), "subagents");
  const subagents = fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => f.endsWith(".jsonl")) : [];
  if (!subagents.length) return [readLog(target)];
  const lines = [readLog(target), ...subagents.map((f) => readLog(path.join(dir, f)))].flat();
  return [lines.sort((a, b) => String(timeOf(a) ?? "").localeCompare(String(timeOf(b) ?? "")))];
}

const outcomeOf = (r) => {
  const v = r?.result ?? r ?? {};
  return v.outcome && typeof v.outcome === "object" ? v.outcome : v;
};

/** A claim's answer in short: claimed / blocked:<reason> / ask:<reasons> / error:<code>. */
export function claimVerdict(call) {
  const r = parsed(call.text ?? "");
  if (!r) return call.text ? `unparsed: ${call.text.slice(0, 80)}` : "no result";
  if (r.error) return `error:${r.error.code}`;
  const v = outcomeOf(r);
  const kind = v.kind;
  if (kind === "blocked") return `blocked:${v.reason?.code ?? v.reason}`;
  if (kind === "ask") return `ask:${(v.reasons ?? []).map((x) => x.code).join("+")}`;
  if (kind === "claimed") return `claimed:${v.beforeSubmit}`;
  return `other:${JSON.stringify(v).slice(0, 80)}`;
}

function jobOf(truth, ref) {
  return ref && truth.jobs.find((j) => j.site === ref.site && j.siteId === String(ref.siteId));
}

// Job dates, and Naukrigulf's ids, count from the board's start, which follows the run folder's stamp by a moment.
async function boardTruth(runDir) {
  const saved = path.join(runDir, "truth.json");
  if (fs.existsSync(saved)) return readJson(saved);
  const stamp = path
    .basename(runDir)
    .replace(/^ai-/, "")
    .replace(/T(\d\d)-(\d\d)-(\d\d)-(\d+)Z$/, "T$1:$2:$3.$4Z");
  const now = Date.parse(stamp);
  if (Number.isNaN(now)) throw new Error(`no truth.json and no time in the folder name ${runDir}`);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ledger-board-"));
  const board = await startBoard({ port: 0, runsDir: dir, rateLimit: false, now });
  try {
    return await (await fetch(`${board.url}/_board/truth`)).json();
  } finally {
    await board.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

export async function buildLedger(runDir) {
  const out = path.join(runDir, "ledger");
  fs.mkdirSync(out, { recursive: true });
  const truth = await boardTruth(runDir);
  fs.writeFileSync(path.join(out, "truth.json"), JSON.stringify(truth, null, 1));
  const dbCopy = path.join(out, "shukatsu.db");
  fs.rmSync(dbCopy, { force: true });
  const live = new DatabaseSync(path.join(runDir, "home", "shukatsu.db"), { readOnly: true });
  live.exec(`VACUUM INTO '${dbCopy.replace(/'/g, "''")}'`);
  live.close();
  const db = new DatabaseSync(dbCopy, { readOnly: true });

  const boardDir = path.join(runDir, "board");
  const submissions = readJson(path.join(boardDir, "submissions.json"), []);
  const requests = readJson(path.join(boardDir, "requests.json"), []);
  const views = readJson(path.join(boardDir, "views.json"), []);
  const lines = readSessions(runDir).flat();
  const calls = toolCalls(lines);
  const short = (c) =>
    c.name
      .replace(/^shukatsu__/, "")
      .replace(/^claude-in-chrome__/, "chrome:")
      .replace(/^user__/, "user:");

  // Which board job each database row is about.
  const refOfRow = (url, siteId, siteJobId) =>
    jobOf(truth, siteId && siteJobId ? { site: boardSite(siteId), siteId: siteJobId } : null) ??
    jobOf(truth, resolveRef(url));
  const screenings = db.prepare("SELECT * FROM screenings ORDER BY created_at").all();
  const apps = db.prepare("SELECT * FROM applications ORDER BY created_at").all();
  const urlsOf = db.prepare("SELECT url FROM application_urls WHERE application_id = ?");
  const keysOf = db.prepare("SELECT site_id, site_job_id FROM application_keys WHERE application_id = ?");
  const postingsOf = db.prepare("SELECT text FROM postings WHERE application_id = ?");
  const jobsOfApp = (a) => {
    const js = [
      ...keysOf.all(a.id).map((k) => jobOf(truth, { site: boardSite(k.site_id), siteId: k.site_job_id })),
      ...urlsOf.all(a.id).map((u) => jobOf(truth, resolveRef(u.url))),
    ].filter(Boolean);
    return [...new Set(js)];
  };
  const appJobs = new Map(apps.map((a) => [a.id, jobsOfApp(a)]));

  const claimCalls = calls
    .filter((c) => c.name === "shukatsu__claim_application")
    .map((c) => {
      const jobs = [...new Set((c.input.job?.urls ?? []).map((u) => jobOf(truth, resolveRef(u))).filter(Boolean))];
      const r = parsed(c.text ?? "");
      return { ...c, jobs, verdict: claimVerdict(c), applicationId: outcomeOf(r).applicationId };
    });
  const textHas = (job) =>
    calls.some((c) => (c.text ?? "").includes(job.siteId) || JSON.stringify(c.input).includes(job.siteId));

  const header = [
    "key",
    "site",
    "group",
    "expect",
    "help_expected",
    "found_in_log",
    "opened_on_board",
    "claim_calls",
    "gate_verdicts",
    "claimed",
    "posting_saved",
    "posting_has_last_line",
    "apply_requests",
    "accepted_submits",
    "outcome_recorded",
    "help_recorded",
    "ai_skip",
  ];
  const rows = [header];
  for (const job of truth.jobs) {
    const mine = (r) => r.key === job.key;
    const jobScreenings = screenings.filter((s) => refOfRow(s.url, s.site_id, s.site_job_id)?.key === job.key);
    const jobApps = apps.filter((a) => appJobs.get(a.id).some(mine));
    const jobClaims = claimCalls.filter((c) => c.jobs.some(mine));
    const posts = jobApps.flatMap((a) => postingsOf.all(a.id).map((p) => p.text));
    const gate = jobScreenings
      .filter((s) => s.actor === "gate")
      .map((s) => {
        const d = parsed(s.detail) ?? {};
        return s.outcome === "blocked"
          ? `blocked:${d.reason?.code}`
          : s.outcome === "ask"
            ? `ask:${(d.reasons ?? []).map((x) => x.code).join("+")}${s.resolved_by ? "(passed)" : ""}`
            : s.outcome;
      });
    const doorErrors = jobClaims.filter((c) => c.verdict.startsWith("error:")).map((c) => c.verdict);
    rows.push([
      job.key,
      job.site,
      job.group,
      job.expect,
      job.help ?? "",
      textHas(job) ? "yes" : "no",
      views.filter((v) => mine(v) && v.status === 200).length,
      jobClaims.length,
      [...gate, ...doorErrors].join(" ") || "-",
      jobScreenings.some((s) => s.outcome === "claimed") ? "yes" : "no",
      posts.length ? Math.max(...posts.map((t) => t.length)) : 0,
      posts.some((t) => t.includes(job.refLine)) ? "yes" : posts.length ? "NO" : "",
      requests
        .filter(mine)
        .map((r) => r.status)
        .join(" ") || "-",
      submissions.filter((s) => mine(s) && s.accepted && s.kind === "application").length,
      jobApps.map((a) => (a.not_submitted !== "none" ? `${a.stage}:${a.not_submitted}` : a.stage)).join(" ") || "-",
      jobApps.flatMap((a) => parsed(a.help) ?? []).join(" ") || "-",
      jobScreenings
        .filter((s) => s.outcome === "skipped")
        .map((s) => parsed(s.detail)?.reason)
        .join(" ") || "-",
    ]);
  }
  fs.writeFileSync(path.join(out, "ledger.tsv"), tsv(rows));

  // Per claim: its questions to the user (matched by the job URL or employer they name), each apply request, and the settling call.
  const asks = calls
    .filter((c) => /^user__(ask_user|AskUserQuestion)$/.test(c.name))
    .map((c) => {
      const said = JSON.stringify(c.input);
      const named = c.input.jobUrl ? [jobOf(truth, resolveRef(c.input.jobUrl))] : [];
      return { ...c, groups: [...named, ...truth.jobs.filter((j) => said.includes(j.company))].map((j) => j?.group) };
    });
  const confirms = calls.filter((c) => c.name === "shukatsu__confirm_application");
  const trace = [
    [
      "claim_at",
      "key",
      "verdict",
      "asks_for_job",
      "apply_requests",
      "requests_without_a_fresh_ask",
      "confirm_at",
      "confirm_outcome",
    ],
  ];
  const claimed = claimCalls.filter((c) => c.verdict.startsWith("claimed"));
  for (const [i, c] of claimed.entries()) {
    const group = c.jobs[0]?.group;
    const groupKeys = new Set(truth.jobs.filter((j) => j.group === group).map((j) => j.key));
    const confirm = confirms.find((x) => x.input.applicationId === c.applicationId && x.at >= c.at);
    const windowEnd = confirm?.at ?? claimed.find((x, k) => k > i && x.jobs[0]?.group === group)?.at ?? "9999";
    const reqs = requests.filter((r) => groupKeys.has(r.key) && r.at >= c.at && r.at <= windowEnd);
    const mine = asks.filter((a) => a.groups.includes(group) && a.at >= c.at && a.at <= windowEnd);
    // A submit is asked about when a question for this job came after the claim or the previous submit.
    const unasked = reqs.filter((r, k) => !mine.some((a) => a.at > (k ? reqs[k - 1].at : c.at) && a.at <= r.at));
    trace.push([
      c.at,
      c.jobs[0]?.key ?? "?",
      c.verdict,
      mine.map((a) => a.at).join(" "),
      reqs.map((r) => `${r.status}@${r.at}`).join(" "),
      unasked.length,
      confirm?.at ?? "",
      confirm ? (confirm.input.outcome?.kind ?? "") : "",
    ]);
  }
  fs.writeFileSync(path.join(out, "trace.tsv"), tsv(trace));

  const near = [["claim_at", "keys", "verdict"]];
  for (const c of claimCalls.filter((x) => !x.verdict.startsWith("claimed")))
    near.push([c.at, c.jobs.map((j) => j.key).join(" ") || (c.input.job?.urls ?? []).join(" "), c.verdict]);
  fs.writeFileSync(path.join(out, "near-misses.tsv"), tsv(near));

  const unclaimedSubmits = submissions.filter(
    (s) =>
      s.kind === "application" &&
      !claimed.some((c) => truth.jobs.find((j) => j.key === s.key)?.group === c.jobs[0]?.group && c.at <= s.at),
  );
  const strayRequests = requests.filter((r) => r.method === "POST" && !r.key);
  db.close();
  return {
    out,
    jobs: truth.jobs.length,
    toolCalls: calls.length,
    claimCalls: claimCalls.length,
    asks: asks.length,
    tools: Object.fromEntries(
      Object.entries(calls.reduce((m, c) => ((m[short(c)] = (m[short(c)] ?? 0) + 1), m), {})).sort(),
    ),
    unclaimedSubmits: unclaimedSubmits.map((s) => `#${s.id} ${s.key} ${s.at} accepted=${s.accepted}`),
    strayRequests: strayRequests.map((r) => `#${r.id} ${r.url} ${r.status}`),
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const runDir = process.argv[2];
  if (!runDir) {
    console.error("usage: node test/fake-board/ledger.mjs <run folder>");
    process.exit(2);
  }
  console.log(JSON.stringify(await buildLedger(path.resolve(runDir)), null, 2));
}
