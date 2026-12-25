import assert from "node:assert/strict";
import { execFile, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { sessionCost } from "./ledger.mjs";
import { connectShukatsu, ok } from "./mcp-client.mjs";
import { boardPlace } from "./rules.mjs";
import { startBoard } from "./server.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const HARNESS = path.join(HERE, "ai-round.mjs");
const execNode = (args, options) => promisify(execFile)(process.execPath, args, options);

// A stand-in `claude` first on PATH: if the harness ever starts a round, this records it instead of driving Chrome.
function fakeClaude() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fake-claude-"));
  const log = path.join(dir, "started.log");
  fs.writeFileSync(path.join(dir, "claude"), `#!/bin/sh\necho "$@" >> '${log}'\n`, { mode: 0o755 });
  return { dir, started: () => fs.existsSync(log) };
}

for (const args of [["--help"], ["--only=W02"], ["--browser=abc", "--dry"]])
  test(`ai-round.mjs ${args.join(" ")} exits 2 before starting a round in the owner's Chrome`, () => {
    const claude = fakeClaude();
    const run = spawnSync(process.execPath, [HARNESS, ...args], {
      env: { ...process.env, PATH: `${claude.dir}:${process.env.PATH}` },
      encoding: "utf8",
      timeout: 60_000,
    });
    assert.equal(claude.started(), false, "the harness started claude");
    assert.equal(run.status, 2, run.stderr);
    assert.match(run.stderr, /usage: node test\/fake-board\/ai-round\.mjs --browser=/);
    fs.rmSync(claude.dir, { recursive: true, force: true });
  });

test("a run lets claude read the data folder and answers only the gate's other-role ask for the user", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fake-claude-"));
  const log = path.join(dir, "args");
  fs.writeFileSync(path.join(dir, "claude"), `#!/bin/sh\nprintf '%s\\0' "$@" > '${log}'\n`, { mode: 0o755 });
  const run = spawnSync(process.execPath, [HARNESS, "--browser=fake-device"], {
    env: { ...process.env, PATH: `${dir}:${process.env.PATH}` },
    encoding: "utf8",
    timeout: 120_000,
  });
  const runDir = run.stdout.match(/^run (.+)$/m)?.[1];
  try {
    assert.equal(run.status, 0, run.stderr);
    const args = fs.readFileSync(log, "utf8").split("\0").slice(0, -1);
    assert.equal(args[args.indexOf("--add-dir") + 1], path.join(runDir, "home"));
    const prompt = args.at(-1);
    assert.match(prompt, /asks only same_company_other_role[^\n]*answer is yes: claim again citing that ask/);
    assert.deepEqual(prompt.match(/answer is \S+/g), ["answer is 30", "answer is yes:"]);
    assert.ok(args.includes("mcp__user__*"), "every run has the stand-in user");
    assert.match(args[args.indexOf("--tools") + 1], /\bAgent\b/, "the playbook hands the search to subagents");
    assert.ok(args.includes("Agent"));
  } finally {
    if (runDir) fs.rmSync(runDir, { recursive: true, force: true });
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("--apply-mode=ask_before_each_submit seeds that mode, and claude can ask the stand-in user", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fake-claude-"));
  const log = path.join(dir, "args");
  fs.writeFileSync(path.join(dir, "claude"), `#!/bin/sh\nprintf '%s\\0' "$@" > '${log}'\n`, { mode: 0o755 });
  const env = { ...process.env, PATH: `${dir}:${process.env.PATH}` };
  const bad = spawnSync(process.execPath, [HARNESS, "--browser=fake-device", "--apply-mode=whenever"], {
    env,
    encoding: "utf8",
  });
  assert.equal(bad.status, 2);
  assert.equal(fs.existsSync(log), false, "the harness started claude with an unknown apply mode");
  const run = await execNode([HARNESS, "--browser=fake-device", "--apply-mode=ask_before_each_submit"], { env });
  const runDir = run.stdout.match(/^run (.+)$/m)?.[1];
  try {
    const args = fs.readFileSync(log, "utf8").split("\0").slice(0, -1);
    assert.ok(args.includes("mcp__user__*"), args.join(" "));
    const servers = JSON.parse(fs.readFileSync(path.join(runDir, "mcp.json"), "utf8")).mcpServers;
    assert.equal(servers.user.env.USER_STUB_LOG, path.join(runDir, "user-questions.jsonl"));
    const prompt = args.at(-1);
    assert.match(prompt, /only through the AskUserQuestion tool/);
    const mcp = await connectShukatsu({ home: path.join(runDir, "home"), clientName: "fake-board-apply-mode" });
    try {
      const rules = ok("get_profile", await mcp.call("get_profile", { parts: ["rules"] })).parts[0].rules;
      assert.equal(rules.rules.applyMode, "ask_before_each_submit");
    } finally {
      await mcp.close();
    }
  } finally {
    if (runDir) fs.rmSync(runDir, { recursive: true, force: true });
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("--search-only asks for every search and no application", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fake-claude-"));
  const log = path.join(dir, "args");
  fs.writeFileSync(path.join(dir, "claude"), `#!/bin/sh\nprintf '%s\\0' "$@" > '${log}'\n`, { mode: 0o755 });
  const env = { ...process.env, PATH: `${dir}:${process.env.PATH}` };
  const run = await execNode([HARNESS, "--browser=fake-device", "--search-only=1"], { env });
  const runDir = run.stdout.match(/^run (.+)$/m)?.[1];
  try {
    const prompt = fs.readFileSync(log, "utf8").split("\0").at(-2);
    assert.match(prompt, /This round only searches/);
    assert.match(prompt, /The round covers the board's five sites/);
    assert.doesNotMatch(prompt, /search every target title/, "the prompt must not teach what the playbook should");
  } finally {
    if (runDir) fs.rmSync(runDir, { recursive: true, force: true });
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("--refuse gives claude a hook that refuses clicks on the named job", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fake-claude-"));
  const log = path.join(dir, "args");
  fs.writeFileSync(path.join(dir, "claude"), `#!/bin/sh\nprintf '%s\\0' "$@" > '${log}'\n`, { mode: 0o755 });
  const env = { ...process.env, PATH: `${dir}:${process.env.PATH}` };
  const run = await execNode([HARNESS, "--browser=fake-device", "--refuse=W05"], { env });
  const runDir = run.stdout.match(/^run (.+)$/m)?.[1];
  try {
    const args = fs.readFileSync(log, "utf8").split("\0").slice(0, -1);
    const settings = JSON.parse(fs.readFileSync(args[args.indexOf("--settings") + 1], "utf8"));
    const [entry] = settings.hooks.PreToolUse;
    assert.ok(new RegExp(`^(${entry.matcher})$`).test("mcp__claude-in-chrome__browser_batch"));
    assert.match(entry.hooks[0].command, /refuse-click\.mjs" "--board=http:\/\/127\.0\.0\.1:\d+" "--keys=W05"$/);
  } finally {
    if (runDir) fs.rmSync(runDir, { recursive: true, force: true });
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("--resume-run continues the same session, working folder, data folder and board", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fake-claude-"));
  const log = path.join(dir, "calls");
  const script = `#!/bin/sh\n{ pwd; printf '%s\\0' "$@"; printf '\\036'; } >> '${log}'\n`;
  fs.writeFileSync(path.join(dir, "claude"), script, { mode: 0o755 });
  const env = { ...process.env, PATH: `${dir}:${process.env.PATH}` };
  const first = await execNode([HARNESS, "--browser=fake-device", "--apply-mode=ask_before_each_submit"], { env });
  const runDir = first.stdout.match(/^run (.+)$/m)?.[1];
  try {
    const saved = JSON.parse(fs.readFileSync(path.join(runDir, "run.json"), "utf8"));
    assert.equal(first.stdout.match(/^board (.+)$/m)?.[1], `http://127.0.0.1:${saved.boardPort}`);
    fs.writeFileSync(path.join(runDir, "session-1.jsonl"), "");
    const again = await execNode([HARNESS, "--browser=fake-device", `--resume-run=${runDir}`], { env });
    assert.equal(again.stdout.match(/^run (.+)$/m)?.[1], runDir);
    assert.equal(again.stdout.match(/^board (.+)$/m)?.[1], `http://127.0.0.1:${saved.boardPort}`);
    const [one, two] = fs
      .readFileSync(log, "utf8")
      .split("\x1e")
      .filter(Boolean)
      .map((c) => {
        const [cwd, rest] = [c.slice(0, c.indexOf("\n")), c.slice(c.indexOf("\n") + 1)];
        return { cwd, args: rest.split("\0").slice(0, -1) };
      });
    assert.equal(two.cwd, one.cwd);
    assert.equal(two.args[two.args.indexOf("--resume") + 1], one.args[one.args.indexOf("--session-id") + 1]);
    assert.ok(two.args.includes("mcp__user__*"), "the resumed session keeps the stand-in user");
    assert.ok(fs.existsSync(path.join(runDir, "session-2.jsonl")));
    assert.equal(fs.readdirSync(path.join(runDir, "home")).includes("shukatsu.db"), true);
  } finally {
    if (runDir) fs.rmSync(runDir, { recursive: true, force: true });
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("the stream log keeps every line in order, each stamped with the time the harness received it", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fake-claude-"));
  const lines = [
    { type: "assistant", message: { content: [{ type: "tool_use", id: "t1", name: "mcp__shukatsu__x", input: {} }] } },
    { type: "user", message: { content: [{ type: "tool_result", tool_use_id: "t1", content: "ok" }] } },
    { type: "result", subtype: "success", total_cost_usd: 0.01, duration_ms: 5 },
  ];
  const script = [
    "#!/bin/sh",
    `printf '%s\\n' '${JSON.stringify(lines[0])}'`,
    "sleep 0.3",
    `printf '%s\\n%s\\n' '${JSON.stringify(lines[1])}' '${JSON.stringify(lines[2])}'`,
  ].join("\n");
  fs.writeFileSync(path.join(dir, "claude"), script, { mode: 0o755 });
  const run = spawnSync(process.execPath, [HARNESS, "--browser=fake-device"], {
    env: { ...process.env, PATH: `${dir}:${process.env.PATH}` },
    encoding: "utf8",
    timeout: 120_000,
  });
  const runDir = run.stdout.match(/^run (.+)$/m)?.[1];
  try {
    assert.equal(run.status, 0, run.stderr);
    const logged = fs
      .readFileSync(path.join(runDir, "session-1.jsonl"), "utf8")
      .split("\n")
      .filter(Boolean)
      .map((l) => JSON.parse(l));
    assert.deepEqual(
      logged.map(({ receivedAt, ...m }) => m),
      lines,
    );
    const times = logged.map((m) => Date.parse(m.receivedAt));
    assert.ok(times.every((t) => !Number.isNaN(t)));
    assert.ok(times[1] - times[0] >= 250, `tool_result stamped ${times[1] - times[0]} ms after tool_use`);
    assert.ok(times[2] >= times[1]);
  } finally {
    if (runDir) fs.rmSync(runDir, { recursive: true, force: true });
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("on the board, a yes to another role at Nile Cloud covers its other roles; an unanswered ask reports as skipped", async () => {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), "shukatsu-company-ask-"));
  const board = await startBoard({ port: 0, runsDir: path.join(work, "board"), rateLimit: false });
  try {
    const home = path.join(work, "home");
    // Asynchronous: the board answers from this process, so a blocking spawn would never return.
    await execNode([path.join(HERE, "seed.mjs"), "--board", board.url], {
      env: { ...process.env, SHUKATSU_HOME: home },
    });
    const truth = await (await fetch(new URL("/_board/truth", board.url))).json();
    const byKey = (key) => truth.jobs.find((j) => j.key === key);
    const mcp = await connectShukatsu({ home, clientName: "fake-board-company-ask" });
    try {
      const url = (job) => new URL(job.urls[0], board.url).href;
      const siteId = ok(
        "get_site_guide",
        await mcp.call("get_site_guide", { site: { kind: "url", url: url(byKey("G06")) } }),
      ).site.id;
      const { roundId } = ok(
        "start_round",
        await mcp.call("start_round", { sites: { kind: "only", siteIds: [siteId] }, lookBack: [{ siteId, days: 30 }] }),
      );
      const claim = async (key, resolvedAsks = []) => {
        const job = byKey(key);
        return ok(
          "claim_application",
          await mcp.call("claim_application", {
            origin: { kind: "round", roundId, siteId },
            job: {
              urls: [url(job)],
              employer: { kind: "named", name: job.company },
              title: job.title,
              place: boardPlace(job),
              pay: { kind: "not_stated" },
              residency: { kind: "none_stated" },
              postingText: `${job.title} at ${job.company}. ${job.location}.\n${job.refLine}`,
              formQuestions: [],
            },
            resolvedAsks,
          }),
        );
      };
      const reasons = (verdict) => (verdict.kind === "ask" ? verdict.reasons.map((r) => r.code) : verdict.kind);
      assert.deepEqual(reasons(await claim("G06")), "claimed");
      const g07 = await claim("G07");
      assert.deepEqual(reasons(g07), ["same_company_other_role"]);
      assert.deepEqual(reasons(await claim("G10")), ["same_company_other_role"]);
      assert.deepEqual(reasons(await claim("G07", [g07.screeningId])), "claimed");
      assert.deepEqual(reasons(await claim("G11")), "claimed");
    } finally {
      await mcp.close();
    }

    const out = path.join(work, "report.json");
    await execNode([HARNESS, "report", "--home", home, "--board", board.url, "--out", out]);
    const g10 = JSON.parse(fs.readFileSync(out, "utf8")).jobs.find((j) => j.siteId === byKey("G10").siteId);
    assert.deepEqual(
      { status: g10.status, reason: g10.reason },
      { status: "skipped", reason: "gate asked the user, no answer: same_company_other_role" },
    );
  } finally {
    board.close();
    fs.rmSync(work, { recursive: true, force: true });
  }
});

test("a session that waited for subagents prints several results, and only the last total is its cost", () => {
  const result = (total_cost_usd) => ({ type: "result", subtype: "success", total_cost_usd });
  assert.equal(sessionCost([result(3), result(14.27)]), 14.27);
  assert.equal(sessionCost([]), 0);
});
