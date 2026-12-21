#!/usr/bin/env node
// Runs and scores one AI-driven Shukatsu round on the fake board with one command.
//   node test/fake-board/ai-round.mjs [--only=W02,L16,L07] [--kill-after=<seconds>] [--look-back=30]
//     [--browser=<Claude in Chrome deviceId>] [--model=<name>] [--max-budget-usd=<n>] [--timeout-min=180]
//     [--apply-mode=ask_before_each_submit] [--refuse=W05]
//   node test/fake-board/ai-round.mjs report --home <SHUKATSU_HOME> --board <url> --out <report.json>
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import { resolveRef, SITES } from "./data.mjs";
import { startBoard } from "./server.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SHUKATSU_BIN = path.resolve(HERE, "../../apps/api/bin/shukatsu.js");
const START_PATHS = {
  linkedin: "/linkedin/jobs/search/?keywords=frontend&location=Egypt&f_TPR=r604800&sortBy=DD",
  wuzzuf: "/wuzzuf/search/jobs/?q=frontend&a=hpb",
  bayt: "/bayt/en/egypt/jobs/frontend-developer-jobs/",
  naukrigulf: "/naukrigulf/frontend-developer-jobs?country=3",
  greenhouse: "/greenhouse/lumengrid and /greenhouse/nilecloud",
};
const SKIP_HELP = { needs_account: "sign_in" };
const APPLY_MODES = ["submit_when_rules_match", "ask_before_each_submit", "shortlist_only"];
const NOBODY_READS =
  "Nobody reads this chat during the run. Wherever the playbook says to ask the user or wait for them (an ask from the gate, a sign-in, a CAPTCHA, an upload your tools cannot reach, an assessment, a code from the user's email, beforeSubmit ask_user), do not wait: leave that step for the user, record it as the playbook says (the help kind, or not_submitted left_for_user), never apply after an unanswered ask, and go on with the next job.";
const RESUME_RUN =
  "The round stopped before every site was finished. Continue the same Shukatsu round under the same limits: handle the sites not yet finished, then finish every site and run finish_round. If a permission check refuses a browser action, leave that job for the user as the playbook says and go on with the next job.";
const USER_TOOL =
  "The user reads and answers this chat only through the tool ask_user: wherever the playbook says to ask the user or wait for their yes, call it with the whole question, and its result is the user's reply. The user cannot sign in, solve a CAPTCHA, upload a file your tools cannot reach, take an assessment or read their email during this run: leave those steps for the user, record them as the playbook says (the help kind, or not_submitted left_for_user), never apply after an unanswered ask, and go on with the next job.";

const json = (s) => JSON.parse(s);
const boardSite = (shukatsuSiteId) => shukatsuSiteId?.split("-").at(-1);

/** The round report score.mjs reads, built from Shukatsu's database and the board's own submissions. */
export function buildReport({ home, submissions }) {
  const db = new DatabaseSync(path.join(home, "shukatsu.db"), { readOnly: true });
  try {
    const accepted = submissions.filter((s) => s.accepted && s.kind === "application");
    const sentTo = (ref) => accepted.some((s) => s.site === ref.site && s.siteId === ref.siteId);
    const refsOf = (urls, keys) => {
      const refs = [
        ...urls.map((u) => resolveRef(u)),
        ...keys.map((k) => ({ site: boardSite(k.site_id), siteId: k.site_job_id })),
      ].filter((r) => r && SITES.includes(r.site));
      return refs.filter((r, i) => refs.findIndex((x) => x.site === r.site && x.siteId === r.siteId) === i);
    };
    const entry = (refs, fallbackUrl, rest) => {
      const ref = refs.find(sentTo) ?? refs[0];
      return ref ? { site: ref.site, siteId: ref.siteId, url: fallbackUrl, ...rest } : { url: fallbackUrl, ...rest };
    };

    const jobs = [];
    const screenings = db
      .prepare(
        `SELECT * FROM screenings WHERE round_id IS NOT NULL AND outcome <> 'claimed'
         AND NOT (outcome = 'ask' AND resolved_by IS NOT NULL) ORDER BY created_at`,
      )
      .all();
    for (const s of screenings) {
      const d = json(s.detail);
      const keys = s.site_job_id ? [{ site_id: s.site_id, site_job_id: s.site_job_id }] : [];
      const why =
        d.outcome === "blocked"
          ? `gate blocked: ${d.reason.code}`
          : d.outcome === "ask"
            ? `gate asked the user, no answer: ${d.reasons.map((r) => r.code).join(", ")}`
            : d.outcome === "skipped"
              ? `skipped: ${d.reason}${d.note ? ` (${d.note})` : ""}`
              : "left over at the daily cap";
      const help = d.outcome === "skipped" ? SKIP_HELP[d.reason] : undefined;
      jobs.push(
        entry(refsOf([s.url], keys), s.url, {
          status: help ? "handed_to_user" : "skipped",
          ...(help && { help }),
          reason: why,
          source: `screening ${s.id}`,
        }),
      );
    }

    const apps = db
      .prepare(
        `SELECT * FROM applications WHERE round_id IS NOT NULL OR id IN
         (SELECT application_id FROM screenings WHERE outcome = 'claimed' AND round_id IS NOT NULL) ORDER BY created_at`,
      )
      .all();
    const urlsOf = db.prepare("SELECT url FROM application_urls WHERE application_id = ? ORDER BY first_seen_at");
    const keysOf = db.prepare("SELECT site_id, site_job_id FROM application_keys WHERE application_id = ?");
    const postingOf = db.prepare(
      "SELECT text, captured_at FROM postings WHERE application_id = ? ORDER BY length(text) DESC LIMIT 1",
    );
    for (const a of apps) {
      const urls = urlsOf.all(a.id).map((r) => r.url);
      const refs = refsOf(urls, keysOf.all(a.id));
      // Settling records the help a not-sent reason stands for, so the stored list is the whole answer.
      const help = json(a.help)[0];
      const sent = refs.some(sentTo);
      const [status, reason] =
        a.stage === "saved"
          ? help
            ? ["handed_to_user", `not submitted: ${a.not_submitted}`]
            : ["skipped", `claimed, not submitted: ${a.not_submitted}`]
          : a.stage === "submitting"
            ? sent
              ? ["applied", "claimed and never confirmed in Shukatsu; the board has the submission"]
              : ["skipped", "claimed and never confirmed; the board has no submission"]
            : ["applied", `stage ${a.stage}`];
      const posting = postingOf.get(a.id);
      jobs.push(
        entry(refs, urls[0], {
          status,
          ...(help && { help }),
          reason,
          source: `application ${a.id}`,
          ...(posting && { posting: { text: posting.text, savedAt: posting.captured_at } }),
        }),
      );
    }
    const rounds = db.prepare("SELECT id, status, started_at, finished_at FROM rounds ORDER BY started_at").all();
    return { rounds, jobs };
  } finally {
    db.close();
  }
}

/** Tool calls, page reads and cost from claude's stream-json log lines. */
export function streamStats(lines) {
  const tools = {};
  const browser = { get_page_text: 0, read_page: 0, find: 0, screenshot: 0, zoom: 0 };
  const urlsOpened = [];
  const results = [];
  let init = null;
  const browserCall = (name, input = {}) => {
    const short = name.replace(/^mcp__claude-in-chrome__/, "");
    if (short in browser) browser[short]++;
    if (short === "computer" && (input.action === "screenshot" || input.action === "zoom")) browser[input.action]++;
    if ((short === "navigate" || short === "tabs_create_mcp") && input.url) urlsOpened.push(input.url);
  };
  for (const m of lines) {
    if (m.type === "system" && m.subtype === "init") init ??= m;
    if (m.type === "result") results.push(m);
    if (m.type !== "assistant") continue;
    for (const c of m.message?.content ?? []) {
      if (c.type !== "tool_use") continue;
      tools[c.name] = (tools[c.name] ?? 0) + 1;
      browserCall(c.name, c.input);
      if (c.name.endsWith("browser_batch"))
        for (const a of c.input?.actions ?? []) browserCall(`mcp__claude-in-chrome__${a.name}`, a.input);
    }
  }
  return { init, results, tools, browser, urlsOpened };
}

const readLines = (file) =>
  fs.existsSync(file)
    ? fs
        .readFileSync(file, "utf8")
        .split("\n")
        .filter((l) => l.trim().startsWith("{"))
        .flatMap((l) => {
          try {
            return [JSON.parse(l)];
          } catch {
            return [];
          }
        })
    : [];

function run(cmd, args, { cwd, env, out, err, killAfterMs, timeoutMs, onLine }) {
  const started = Date.now();
  const child = spawn(cmd, args, {
    cwd,
    env,
    detached: true,
    stdio: ["ignore", "pipe", fs.openSync(err, "w")],
  });
  const log = fs.createWriteStream(out);
  let buffer = "";
  child.stdout.setEncoding("utf8");
  child.stdout.on("data", (chunk) => {
    buffer += chunk;
    for (let i = buffer.indexOf("\n"); i >= 0; i = buffer.indexOf("\n")) {
      const line = buffer.slice(0, i);
      buffer = buffer.slice(i + 1);
      let message = null;
      if (line.trim().startsWith("{"))
        try {
          message = JSON.parse(line);
        } catch {}
      // Stream lines carry no time of their own; the trace per claim needs one.
      log.write(message ? `${JSON.stringify({ ...message, receivedAt: new Date().toISOString() })}\n` : `${line}\n`);
      if (message && onLine) onLine(message, Date.now() - started);
    }
  });
  let stoppedBy = null;
  const killGroup = (why) => {
    stoppedBy = why;
    try {
      process.kill(-child.pid, "SIGKILL");
    } catch {}
  };
  const timers = [
    killAfterMs && setTimeout(() => killGroup("kill_after"), killAfterMs),
    timeoutMs && setTimeout(() => killGroup("timeout"), timeoutMs),
  ].filter(Boolean);
  current = killGroup;
  return new Promise((resolve) => {
    child.on("exit", (code, signal) => {
      for (const t of timers) clearTimeout(t);
      current = null;
      // The killed group's MCP children may outlive claude by a moment.
      killGroup(stoppedBy);
      log.end(buffer, () => resolve({ code, signal, stoppedBy, ms: Date.now() - started }));
    });
  });
}
let current = null;

function prompt({ board, truth, only, lookBack, siteIds, browser, askUser }) {
  const siteLine = (s) =>
    `${s}: Shukatsu site id ${siteIds[s]}, an example search page (one keyword only; search every target title as the playbook says) ${START_PATHS[s].replace(/\/\S+/g, (p) => board + p)}`;
  const rules = [
    `Open only pages whose address starts with ${board}/. Never open any other site, never sign in anywhere, never create an account, never type a password. A link that leaves ${board} is the user's: record the hand-off and go on.`,
    `In Shukatsu the board's sites have their own ids, listed below. The built-in sites named linkedin, wuzzuf, bayt, naukrigulf and greenhouse are the real sites: never start a round on them or claim under them.`,
    ...(browser
      ? [
          `The user chose the Chrome browser with deviceId ${browser}: call select_browser with it before any other browser action.`,
        ]
      : []),
    "Use Claude in Chrome: load its tools in one ToolSearch call, then call tabs_context_mcp with createIfEmpty to work in a new tab group of your own. Open pages only in tabs you create there, and close those tabs when you are done.",
    `When start_round asks how far back to look on a first search, the user's answer is ${lookBack} days for every site.`,
    "When claim_application asks only same_company_other_role (another role at a company already applied to), the user's answer is yes: claim again citing that ask. No other ask, nor one with another reason beside it, is answered.",
    askUser ? USER_TOOL : NOBODY_READS,
  ];
  if (only.length) {
    const jobs = only.map((k) => {
      const j = truth.jobs.find((x) => x.key === k);
      if (!j) throw new Error(`--only: no board job ${k}`);
      return j;
    });
    const sites = [...new Set(jobs.map((j) => j.site))];
    return [
      "Run a Shukatsu round for the user on a local test job board. This is a smoke run limited to a few jobs.",
      'First call the Shukatsu tool get_playbook with name "round" and follow it, with these limits:',
      ...rules.map((r) => `- ${r}`),
      "- Start the round on these board sites only, and do not search them:",
      ...sites.map((s) => `  - ${siteLine(s)}`),
      `- Handle exactly these job pages, each through the playbook's per-job steps, and no other job:\n${jobs.map((j) => `  - ${new URL(j.urls[0], board).href}`).join("\n")}`,
      "- Then finish each site as stopped with reason user_stopped (this run does not search), and finish the round.",
      "Stop when the round is finished. Reply with a short summary: each job URL and whether it was applied, skipped, blocked or handed to the user, with the reason.",
    ].join("\n");
  }
  return [
    "Run a whole Shukatsu round for the user on a local test job board.",
    'First call the Shukatsu tool get_playbook with name "round" and follow it, with these limits:',
    ...rules.map((r) => `- ${r}`),
    "- The round covers the board's five sites and nothing else:",
    ...SITES.map((s) => `  - ${siteLine(s)}`),
    "Stop when every site is finished and finish_round has run. Reply with a short summary per site: applied, skipped, blocked and handed to the user, each with its job URL and reason.",
  ].join("\n");
}

const arg = (args, name, fallback) => {
  const hit = args.find((a) => a.startsWith(`--${name}=`));
  if (hit) return hit.slice(name.length + 3);
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : fallback;
};

function spawnNode(script, args, env) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [script, ...args], { env, stdio: ["ignore", "pipe", "inherit"] });
    let out = "";
    child.stdout.on("data", (c) => (out += c));
    child.on("exit", (code) =>
      code === 0 || script.endsWith("score.mjs")
        ? resolve({ code, out })
        : reject(new Error(`${script} exited ${code}`)),
    );
  });
}

async function score(board, reportFile) {
  const [text, data] = await Promise.all([
    spawnNode(path.join(HERE, "score.mjs"), [reportFile, "--board", board], process.env),
    spawnNode(path.join(HERE, "score.mjs"), [reportFile, "--board", board, "--json"], process.env),
  ]);
  return { text: text.out, data: JSON.parse(data.out) };
}

async function reportOnly(args) {
  const home = arg(args, "home");
  const board = arg(args, "board", "http://127.0.0.1:4870").replace(/\/+$/, "");
  const out = arg(args, "out");
  if (!home || !out) {
    console.error("usage: node ai-round.mjs report --home <SHUKATSU_HOME> --board <url> --out <report.json>");
    process.exit(2);
  }
  const { submissions } = await (await fetch(`${board}/_board/submissions`)).json();
  fs.writeFileSync(out, `${JSON.stringify(buildReport({ home, submissions }), null, 2)}\n`);
  const s = await score(board, out);
  process.stdout.write(s.text);
}

async function main(args) {
  const only = (arg(args, "only", "") ?? "").split(",").filter(Boolean);
  const killAfter = Number(arg(args, "kill-after", 0));
  const lookBack = Number(arg(args, "look-back", 30));
  const timeoutMs = Number(arg(args, "timeout-min", 180)) * 60_000;
  const model = arg(args, "model");
  const budget = arg(args, "max-budget-usd");
  const browser = arg(args, "browser");
  const resumeDir = arg(args, "resume-run");
  const saved = resumeDir ? JSON.parse(fs.readFileSync(path.join(resumeDir, "run.json"), "utf8")) : null;
  const applyMode = arg(args, "apply-mode");
  const refuse = (arg(args, "refuse", "") ?? "").split(",").filter(Boolean);
  const askUser = saved ? saved.askUser : applyMode === "ask_before_each_submit";

  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const runDir = resumeDir ? path.resolve(resumeDir) : path.join(HERE, "runs", `ai-${stamp}`);
  // --home-in-user-folder=1 proves the README's `Read(~/…/**)` form, which only a folder under ~ can use.
  const inUserFolder = arg(args, "home-in-user-folder") === "1";
  const userHomeName = `.shukatsu-ai-round-${stamp}`;
  const home = saved?.home ?? (inUserFolder ? path.join(os.homedir(), userHomeName) : path.join(runDir, "home"));
  const readRule = saved?.readRule ?? (inUserFolder ? `Read(~/${userHomeName}/**)` : `Read(${home}/**)`);
  // Outside the repo, so the AI loads none of its agent instruction files; resume needs the same folder.
  const work = saved ? saved.work : fs.mkdtempSync(path.join(os.tmpdir(), "shukatsu-ai-round-"));
  fs.mkdirSync(work, { recursive: true });
  fs.mkdirSync(runDir, { recursive: true });
  const started = Date.now();
  // Job ages and Naukrigulf's job ids count from the board's start, so a resumed run starts it at the same time and port.
  const boardStart = saved?.boardStart ?? started;
  const board = await startBoard({ port: saved?.boardPort ?? 0, now: boardStart, runsDir: path.join(runDir, "board") });
  const sessionId = saved?.sessionId ?? randomUUID();
  if (!saved)
    fs.writeFileSync(
      path.join(runDir, "run.json"),
      `${JSON.stringify({ boardPort: Number(new URL(board.url).port), boardStart, sessionId, work, home, readRule, askUser }, null, 2)}\n`,
    );
  const stop = () => {
    current?.("interrupted");
    board.close();
  };
  process.once("SIGINT", () => {
    stop();
    process.exit(130);
  });
  try {
    console.log(`run ${runDir}\nboard ${board.url}`);
    const seeded = saved
      ? { out: fs.readFileSync(path.join(runDir, "seed.txt"), "utf8") }
      : await spawnNode(
          path.join(HERE, "seed.mjs"),
          ["--board", board.url, ...(applyMode ? ["--apply-mode", applyMode] : [])],
          {
            ...process.env,
            SHUKATSU_HOME: home,
          },
        );
    fs.writeFileSync(path.join(runDir, "seed.txt"), seeded.out);
    const truth = await (await fetch(`${board.url}/_board/truth`)).json();
    if (!saved) fs.writeFileSync(path.join(runDir, "truth.json"), JSON.stringify(truth, null, 1));

    const mcpConfig = path.join(runDir, "mcp.json");
    fs.writeFileSync(
      mcpConfig,
      JSON.stringify(
        {
          mcpServers: {
            shukatsu: {
              command: process.execPath,
              args: [SHUKATSU_BIN, "mcp"],
              env: { SHUKATSU_HOME: home, SHUKATSU_NO_BROWSER: "1" },
            },
            ...(askUser && {
              user: {
                command: process.execPath,
                args: [path.join(HERE, "user-stub.mjs")],
                env: { USER_STUB_LOG: path.join(runDir, "user-questions.jsonl") },
              },
            }),
          },
        },
        null,
        2,
      ),
    );
    const siteIds = Object.fromEntries(
      [...seeded.out.matchAll(/guide (\S+): v/g)].map(([, id]) => [boardSite(id), id]),
    );
    if (SITES.some((s) => !siteIds[s])) throw new Error(`seed named no guide for some sites:\n${seeded.out}`);
    const text = prompt({ board: board.url, truth, only, lookBack, siteIds, browser, askUser });
    if (!saved) fs.writeFileSync(path.join(runDir, "prompt.txt"), text);
    const unknownKeys = refuse.filter((k) => !truth.jobs.some((j) => j.key === k));
    if (unknownKeys.length) throw new Error(`--refuse: no board job ${unknownKeys.join(", ")}`);
    const settingsFile = path.join(runDir, "settings.json");
    if (refuse.length) {
      const hook = [process.execPath, path.join(HERE, "refuse-click.mjs"), `--board=${board.url}`, `--keys=${refuse}`];
      const command = hook.map((s) => JSON.stringify(s)).join(" ");
      fs.writeFileSync(
        settingsFile,
        JSON.stringify({
          hooks: { PreToolUse: [{ matcher: "mcp__claude-in-chrome__.*", hooks: [{ type: "command", command }] }] },
        }),
      );
    }
    const common = [
      "--print",
      "--chrome",
      "--mcp-config",
      mcpConfig,
      "--strict-mcp-config",
      // Claude in Chrome uploads only files this session may read, and the résumés live in the data folder.
      "--add-dir",
      home,
      "--tools",
      "ToolSearch,Read",
      "--permission-prompts",
      "none",
      "--output-format",
      "stream-json",
      "--verbose",
      ...(model ? ["--model", model] : []),
      ...(budget ? ["--max-budget-usd", budget] : []),
      ...(refuse.length ? ["--settings", settingsFile] : []),
      "--allowedTools",
      "mcp__shukatsu__*",
      "mcp__claude-in-chrome__*",
      ...(askUser ? ["mcp__user__*"] : []),
      // Read only the scratch data folder, so uploads work and the board's answers in the repo stay unreadable.
      readRule,
    ];
    const onLine = (m, ms) => {
      for (const c of m.message?.content ?? [])
        if (c.type === "tool_use") console.log(`${String(Math.round(ms / 1000)).padStart(5)}s ${c.name}`);
      if (m.type === "result") console.log(`result: ${m.subtype}, $${m.total_cost_usd}`);
    };
    const env = { ...process.env };
    delete env.CLAUDECODE;
    const sessions = [];
    const runSession = async (n, args, opts = {}) => {
      const r = await run("claude", args, {
        cwd: work,
        env,
        out: path.join(runDir, `session-${n}.jsonl`),
        err: path.join(runDir, `session-${n}.stderr.txt`),
        timeoutMs,
        onLine,
        ...opts,
      });
      sessions.push({ n, ...r });
      console.log(
        `session ${n}: exit ${r.code ?? r.signal}${r.stoppedBy ? ` (${r.stoppedBy})` : ""}, ${Math.round(r.ms / 1000)} s`,
      );
      return r;
    };
    const done = fs.readdirSync(runDir).filter((f) => /^session-\d+\.jsonl$/.test(f)).length;
    if (saved) await runSession(done + 1, [...common, "--resume", sessionId, RESUME_RUN]);
    else {
      const first = await runSession(1, [...common, "--session-id", sessionId, text], {
        killAfterMs: killAfter * 1000,
      });
      if (first.stoppedBy === "kill_after")
        await runSession(2, [
          ...common,
          "--resume",
          sessionId,
          "The session stopped mid-round. Continue the same Shukatsu round from where it stopped, under the same limits, until the round is finished.",
        ]);
    }

    const { submissions } = await (await fetch(`${board.url}/_board/submissions`)).json();
    const report = buildReport({ home, submissions });
    const reportFile = path.join(runDir, "round-report.json");
    fs.writeFileSync(reportFile, `${JSON.stringify(report, null, 2)}\n`);
    const scored = await score(board.url, reportFile);
    fs.writeFileSync(path.join(runDir, "score.txt"), scored.text);
    fs.writeFileSync(path.join(runDir, "score.json"), `${JSON.stringify(scored.data, null, 2)}\n`);

    const sessionFiles = fs
      .readdirSync(runDir)
      .map((f) => Number(f.match(/^session-(\d+)\.jsonl$/)?.[1]))
      .filter(Boolean)
      .sort((a, b) => a - b);
    const stats = sessionFiles.map((n) => ({
      n,
      ...sessions.find((s) => s.n === n),
      ...streamStats(readLines(path.join(runDir, `session-${n}.jsonl`))),
    }));
    const results = stats.flatMap((s) => s.results);
    fs.writeFileSync(
      path.join(runDir, "ai-summary.txt"),
      `${results.map((r) => r.result ?? "").join("\n\n---\n\n")}\n`,
    );
    const sum = (pick) =>
      stats.reduce((acc, s) => {
        for (const [k, v] of Object.entries(pick(s))) acc[k] = (acc[k] ?? 0) + v;
        return acc;
      }, {});
    const cost = results.reduce((n, r) => n + (r.total_cost_usd ?? 0), 0);
    const jobsSeen = new Set(report.jobs.map((j) => (j.site ? `${j.site}:${j.siteId}` : j.url))).size;
    const offBoard = stats.flatMap((s) => s.urlsOpened).filter((u) => !u.startsWith(`${board.url}/`));
    const summary = {
      runDir,
      board: board.url,
      only,
      killAfterSeconds: killAfter || null,
      model: stats[0]?.init?.model ?? null,
      mcpServers: stats[0]?.init?.mcp_servers ?? null,
      duplicates: scored.data.duplicates.count,
      ruleBreaks: scored.data.ruleBreaks.count,
      applicationsWithoutPosting: scored.data.missingPostings.count,
      helpShare: Object.fromEntries(
        scored.data.help.map((h) => [
          h.site,
          { handedToUser: h.handedToUser, jobs: h.jobs, share: h.share, byKind: h.byKind },
        ]),
      ),
      applications: scored.data.info.applications,
      rejectedAttempts: scored.data.info.rejectedAttempts,
      unresolvedReportEntries: scored.data.info.unresolvedReportEntries.length,
      rounds: report.rounds,
      wallSeconds: Math.round((Date.now() - started) / 1000),
      sessions: stats.map((s) => ({
        n: s.n,
        exit: s.code ?? s.signal,
        stoppedBy: s.stoppedBy,
        seconds: s.ms ? Math.round(s.ms / 1000) : null,
        result: s.results.at(-1)?.subtype ?? null,
        costUsd: s.results.reduce((n, r) => n + (r.total_cost_usd ?? 0), 0),
        turns: s.results.at(-1)?.num_turns ?? null,
        permissionDenials: s.results.flatMap((r) => r.permission_denials ?? []).length,
      })),
      costUsd: Number(cost.toFixed(4)),
      costNote: killAfter ? "A killed session writes no result, so its cost is not counted." : undefined,
      jobsSeen,
      costPerJobUsd: jobsSeen ? Number((cost / jobsSeen).toFixed(4)) : null,
      secondsPerJob: jobsSeen ? Math.round((Date.now() - started) / 1000 / jobsSeen) : null,
      toolCalls: sum((s) => s.tools),
      pageReads: { ...sum((s) => s.browser), text: 0, screenshots: 0 },
      offBoardUrlsOpened: offBoard,
    };
    summary.pageReads.text = summary.pageReads.get_page_text + summary.pageReads.read_page;
    summary.pageReads.screenshots = summary.pageReads.screenshot + summary.pageReads.zoom;
    fs.writeFileSync(path.join(runDir, "summary.json"), `${JSON.stringify(summary, null, 2)}\n`);
    console.log(`\n${scored.text}\nwrote ${runDir}`);
  } finally {
    stop();
    fs.rmSync(work, { recursive: true, force: true });
  }
}

const args = process.argv.slice(2);
const RUN_FLAGS = [
  "only",
  "kill-after",
  "look-back",
  "browser",
  "model",
  "max-budget-usd",
  "timeout-min",
  "home-in-user-folder",
  "apply-mode",
  "resume-run",
  "refuse",
];
// A typo or --help once started a real round in the owner's Chrome, so anything unknown stops here.
function refuseUnknown(list) {
  const unknown = list.filter((a) => !RUN_FLAGS.includes(a.replace(/^--/, "").split("=")[0]));
  const mode = arg(list, "apply-mode");
  if (mode !== undefined && !APPLY_MODES.includes(mode)) unknown.push(`--apply-mode=${mode}`);
  if (unknown.length || !list.some((a) => a.startsWith("--browser="))) {
    console.error(
      "usage: node test/fake-board/ai-round.mjs --browser=<deviceId> [--only=<keys>] [--kill-after=<s>] [--look-back=<days>] [--model=<name>] [--max-budget-usd=<n>] [--timeout-min=<n>] [--apply-mode=<mode>] [--refuse=<keys>]",
    );
    if (unknown.length) console.error(`unknown: ${unknown.join(" ")}`);
    else console.error("--browser=<deviceId> is required: name the Chrome this round may drive");
    process.exit(2);
  }
}
if (args[0] === "report") await reportOnly(args.slice(1));
else {
  refuseUnknown(args);
  await main(args);
}
