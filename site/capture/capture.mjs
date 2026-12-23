#!/usr/bin/env node
// Captures real gate answers and real screens from Shukatsu, on a scratch data folder with an invented job search.
// Usage: node site/capture/capture.mjs [--feeds]   (--feeds also runs find_jobs, to show the network check can see traffic)
import { execFileSync, spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { firstRulesInput } from "../../packages/shared/src/testing/rules.ts";
import { searchedWhole } from "../../packages/shared/src/testing/searches.ts";
import { connectShukatsu, ok } from "../../test/fake-board/mcp-client.mjs";
import { EARLIER, GATE_CASES, identity, PERSON, rules, SECTIONS, SKILLS, SKIPPED, skills } from "./data.mjs";

const HERE = fileURLToPath(new URL(".", import.meta.url));
const REPO = fileURLToPath(new URL("../..", import.meta.url));
const BIN = join(REPO, "apps/api/bin/shukatsu.js");
const VERSION = JSON.parse(readFileSync(join(REPO, "apps/api/package.json"), "utf8")).version;
const SCREENS = join(HERE, "screens");
const { chromium } = createRequire(new URL("../../e2e/package.json", import.meta.url))("@playwright/test");

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const SITES = ["linkedin", "indeed", "wuzzuf"];
const NOW = Date.now();
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
const preload = (code) => `data:text/javascript,${encodeURIComponent(code)}`;

const root = mkdtempSync(join(tmpdir(), "shukatsu-capture-"));
const home = join(root, "home");
const clockFile = join(root, "clock");
const running = new Set();

// The server's own code runs unchanged; only the clock it reads is moved, so the history spans weeks.
const CLOCK = `import { readFileSync } from "node:fs";
const Real = Date;
const now = () => Real.now() + Number(readFileSync(process.env.CAPTURE_CLOCK, "utf8"));
globalThis.Date = class extends Real {
  constructor(...args) { args.length ? super(...args) : super(now()); }
  static now() { return now(); }
};`;

// Names every socket the process opens, which polling lsof could miss between two looks.
const SOCKETS = `import { appendFileSync } from "node:fs";
import { subscribe } from "node:diagnostics_channel";
const log = (line) => appendFileSync(process.env.CAPTURE_SOCKETS, line + "\\n");
log("watching");
subscribe("net.client.socket", ({ socket }) => {
  socket.once("lookup", (_error, _address, _family, host) => log("lookup " + host));
  socket.once("connect", () => log("connect " + socket.remoteAddress));
});`;

const moveClock = (at) => writeFileSync(clockFile, String(at - Date.now()));
const localTime = (daysAgo, hour, minute) => {
  const at = new Date(NOW - daysAgo * DAY);
  at.setHours(hour, minute, 0, 0);
  return at.getTime();
};

function connect(clientName, imports = [], env = {}) {
  const args = [...imports.flatMap((code) => ["--import", preload(code)]), BIN, "mcp"];
  return connectShukatsu({ home, clientName, launch: { command: process.execPath, args, env } });
}

async function openApp(imports = [], env = {}) {
  const args = [...imports.flatMap((code) => ["--import", preload(code)]), BIN, "open"];
  const child = spawn(process.execPath, args, {
    env: {
      ...process.env,
      ...env,
      SHUKATSU_HOME: home,
      SHUKATSU_NO_BROWSER: "1",
      SHUKATSU_PORT: "0",
      SHUKATSU_WEB_DIR: join(root, "web"),
    },
    stdio: ["ignore", "ignore", "pipe"],
  });
  running.add(child);
  let stderr = "";
  child.stderr.on("data", (chunk) => {
    stderr += chunk;
  });
  const runFile = join(home, "run.json");
  for (let i = 0; i < 300; i++) {
    if (child.exitCode !== null) throw new Error(`shukatsu open exited with ${child.exitCode}: ${stderr}`);
    if (existsSync(runFile)) {
      try {
        const run = JSON.parse(readFileSync(runFile, "utf8"));
        const origin = `http://127.0.0.1:${run.port}`;
        return { child, origin, link: (to) => `${origin}/#k=${run.key}&to=${encodeURIComponent(to)}` };
      } catch {
        // Created but not written yet.
      }
    }
    await sleep(100);
  }
  throw new Error(`shukatsu open was not ready in 30 s: ${stderr}`);
}

async function stop(child) {
  if (child.exitCode === null && child.signalCode === null) {
    const exited = new Promise((done) => child.once("exit", done));
    child.kill("SIGINT");
    await exited;
  }
  running.delete(child);
}

async function makeCv(browser) {
  const page = await browser.newPage();
  await page.setContent(`<!doctype html><meta charset="utf-8"><style>body{font:11pt/1.4 Helvetica,Arial}</style>
<h1>${PERSON.fullName}</h1><p>${PERSON.headline} · ${PERSON.city} · ${PERSON.email}</p>
<h2>Experience</h2><p>Senior Full Stack Developer, Gantrywell, Mar 2022 to present</p>
<ul>${SECTIONS.workHistory.jobs[0].achievements.map((a) => `<li>${a.text}</li>`).join("")}</ul>
<h2>Skills</h2><p>${SKILLS.map(([name]) => name).join(", ")}</p>`);
  const path = join(root, "Lina-Farid-CV.pdf");
  await page.pdf({ path, format: "A4" });
  await page.close();
  return path;
}

const claimInput = (roundId, { site, job }) => ({
  origin: { kind: "round", roundId, siteId: site },
  job,
  resolvedAsks: [],
});

async function confirm(mcp, applicationId, cvSent, help = []) {
  const outcome = {
    kind: "submitted",
    successMarker: "Your application was sent",
    cvSent,
    pagePdf: { kind: "none" },
    formQuestions: [],
    help,
  };
  return ok("confirm_application", await mcp.call("confirm_application", { applicationId, outcome })).application;
}

async function finishSites(mcp, round, siteIds) {
  for (const siteId of siteIds) {
    const outcome = searchedWhole(round, siteId);
    ok("finish_site", await mcp.call("finish_site", { roundId: round.roundId, siteId, outcome, help: [] }));
  }
}

/** Three weeks of history: setup, two finished rounds, and what employers answered since. */
async function seed(cvPath) {
  moveClock(localTime(21, 10, 0));
  const mcp = await connect("Claude Code", [CLOCK], { CAPTURE_CLOCK: clockFile });
  const applied = new Map();
  const startRound = async () =>
    ok(
      "start_round",
      await mcp.call("start_round", {
        sites: { kind: "all_enabled" },
        lookBack: SITES.map((siteId) => ({ siteId, days: 7 })),
      }),
    );
  const claim = async (round, entry) =>
    ok("claim_application", await mcp.call("claim_application", claimInput(round.roundId, entry)));
  const apply = async (round, entry, at, help) => {
    moveClock(at);
    const claimed = await claim(round, entry);
    if (claimed.kind !== "claimed") throw new Error(`${entry.job.title}: ${JSON.stringify(claimed)}`);
    moveClock(at + 3 * MINUTE);
    applied.set(entry.job.employer.name, await confirm(mcp, claimed.applicationId, claimed.resume.cv, help));
  };
  const move = async (company, stage, note, deadline = { kind: "none" }) => {
    const { id, revision } = applied.get(company);
    const change = { kind: "stage", stage };
    const input = { applicationId: id, baseRevision: revision, change, deadline, note };
    applied.set(company, ok("update_stage", await mcp.call("update_stage", input)).application);
  };
  const due = (daysAhead, hour, what) => {
    const at = new Date(localTime(-daysAhead, hour, 0));
    while ([0, 6].includes(at.getDay())) at.setDate(at.getDate() + 1);
    return { kind: "due", at: at.toISOString(), what };
  };

  try {
    const parts = ["identity", "skills"];
    const profile = ok("get_profile", await mcp.call("get_profile", { parts }));
    const stored = Object.fromEntries(profile.parts.map((p) => [p.part, p.value]));
    const sections = [
      { section: "identity", value: identity(stored.identity) },
      { section: "skills", value: skills(stored.skills) },
      ...Object.entries(SECTIONS).map(([section, value]) => ({ section, value })),
    ];
    const confirmed = sections.map((s) => s.section);
    ok(
      "save_profile",
      await mcp.call("save_profile", { baseRevision: profile.revision, sections, confirm: confirmed }),
    );
    const keep = { kind: "as_resume_file", label: "Full stack CV", makeDefault: true };
    ok("read_cv", await mcp.call("read_cv", { path: cvPath, userSaid: cvPath, keep }));
    const said = "Remote or hybrid in Cairo, at least 3,500 dollars a month remote, and never gambling.";
    ok("save_rules", await mcp.call("save_rules", firstRulesInput(rules(NOW), said)));
    ok("save_sites", await mcp.call("save_sites", { siteIds: SITES }));

    moveClock(localTime(12, 9, 30));
    const first = await startRound();
    const [osprelle, fennlark, pelloway] = EARLIER.first;
    for (const [i, entry] of [osprelle, EARLIER.blocked[0], fennlark, pelloway].entries()) {
      const at = localTime(12, 9, 36 + i * 6);
      moveClock(at);
      if (entry === EARLIER.blocked[0]) await claim(first, entry);
      else await apply(first, entry, at, entry === fennlark ? ["captcha"] : []);
    }
    moveClock(localTime(12, 10, 2));
    await finishSites(mcp, first, SITES);
    ok("finish_round", await mcp.call("finish_round", { roundId: first.roundId }));

    moveClock(localTime(8, 14, 20));
    await move("Osprelle", "assessment", "Take-home task arrived by email.");
    moveClock(localTime(7, 11, 5));
    await move("Fennlark", "interview", "First call with the engineering lead.");
    moveClock(localTime(6, 16, 40));
    await move("Pelloway", "rejected", "They hired someone already in the office.");

    moveClock(localTime(5, 9, 15));
    const second = await startRound();
    for (const [i, entry] of [...EARLIER.second, EARLIER.blocked[1], EARLIER.unconfirmed].entries()) {
      const at = localTime(5, 9, 20 + i * 5);
      moveClock(at);
      if (entry === EARLIER.unconfirmed || entry === EARLIER.blocked[1]) await claim(second, entry);
      else await apply(second, entry, at);
    }
    moveClock(localTime(5, 9, 52));
    await finishSites(mcp, second, SITES);
    ok("finish_round", await mcp.call("finish_round", { roundId: second.roundId }));

    moveClock(localTime(3, 13, 10));
    await move("Osprelle", "interview", "Task passed. Call with the product team.", due(1, 15, "Product interview"));
    moveClock(localTime(3, 17, 45));
    await move("Brindlecart", "assessment", "Online test, 90 minutes.", due(4, 18, "Online test"));
    moveClock(localTime(2, 12, 30));
    await move("Fennlark", "offer", "Offer by email.", due(6, 12, "Answer the offer"));
    moveClock(localTime(2, 19, 0));
    const later = {
      job: EARLIER.later.job,
      as: { kind: "to_apply_later" },
      deadline: due(9, 23, "Applications close"),
    };
    ok("save_job", await mcp.call("save_job", later));

    moveClock(NOW - 38 * MINUTE);
    const round = await startRound();
    return { round, detailId: applied.get("Osprelle").id };
  } finally {
    await mcp.close();
  }
}

/** The gate cases, on a server with nothing preloaded; each output is written as it came back. */
async function askGate(roundId) {
  const mcp = await connect("Claude Code");
  try {
    const [{ rules: current }] = ok("get_profile", await mcp.call("get_profile", { parts: ["rules"] })).parts;
    const cases = [];
    for (const { id, expect, site, job } of GATE_CASES) {
      const words = job.postingText.split(/\s+/).length;
      if (words < 60 || words > 120) throw new Error(`${id}: the posting has ${words} words, not 60 to 120`);
      const input = claimInput(roundId, { site, job });
      const output = await mcp.call("claim_application", input);
      const { kind, reason, reasons = [] } = ok("claim_application", output);
      const got = [kind, ...(reason ? [reason.code] : []), ...reasons.map((r) => r.code)];
      if (got.join() !== expect.join()) throw new Error(`${id}: expected ${expect}, got ${JSON.stringify(output)}`);
      console.log(`gate ${id}: ${got.join(" ")}`);
      const facts = { title: job.title, company: job.employer.name, site, posting: job.postingText };
      cases.push({ id, ...facts, input, output });
      if (kind === "claimed") await confirm(mcp, output.result.applicationId, output.result.resume.cv);
    }
    const from = { tool: "claim_application", version: VERSION, capturedAt: new Date().toISOString() };
    const gateFile = join(HERE, "gate.json");
    // The scratch folder names the machine that ran this, and the file is public.
    const text = JSON.stringify({ ...from, rulesInForce: current, cases }, null, 2).replaceAll(home, "/scratch");
    writeFileSync(gateFile, `${text}\n`);
    execFileSync("pnpm", ["exec", "biome", "format", "--write", gateFile], { cwd: REPO, stdio: "ignore" });
    for (const [siteId, jobs] of Object.entries(SKIPPED)) {
      const skipped = jobs.map(([url, name, title, reason, note]) => ({
        url,
        employer: { kind: "named", name },
        title,
        why: { kind: "skipped", reason, note },
      }));
      ok("skip_job", await mcp.call("skip_job", { roundId, siteId, jobs: skipped }));
    }
  } finally {
    await mcp.close();
  }
}

const VIEWS = [
  { size: "desktop", viewport: { width: 1280, height: 800 } },
  { size: "mobile", viewport: { width: 390, height: 844 } },
].flatMap((v) => ["light", "dark"].map((theme) => ({ ...v, theme })));

const heading = (page, name) => page.getByRole("heading", { name: new RegExp(`^${name}`) });
const toTop = (locator) => locator.evaluate((el) => window.scrollBy(0, el.getBoundingClientRect().top - 90));

/** Opens one page of the app at every size and theme, and records each host the page asked for something. */
async function shoot(browser, app, requests, name, to, prepare = async () => {}) {
  for (const { size, viewport, theme } of VIEWS) {
    const context = await browser.newContext({
      viewport,
      colorScheme: theme,
      deviceScaleFactor: 2,
      reducedMotion: "reduce",
      isMobile: size === "mobile",
      hasTouch: size === "mobile",
    });
    const page = await context.newPage();
    page.on("request", (request) => requests.push(request.url()));
    await page.goto(app.link("today"));
    await heading(page, "Today").waitFor();
    if (to !== "/today") await page.goto(`${app.origin}${to}`);
    await page.locator("main h1").waitFor();
    await page.waitForLoadState("networkidle");
    // Headless Chromium hides scrollbars, so the space the app keeps for one would show as a gap.
    await page.addStyleTag({ content: "html { scrollbar-gutter: auto !important }" });
    await prepare(page);
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({ path: join(SCREENS, `${name}-${size}-${theme}.png`) });
    await context.close();
  }
  console.log(`screens ${name}`);
}

/** Every connection a process holds, as lsof prints it; listening sockets are left out. */
function connections(pid) {
  try {
    const out = execFileSync("lsof", ["-nP", "-a", "-p", String(pid), "-i", "-Fn"], { encoding: "utf8" });
    return out
      .split("\n")
      .filter((line) => line.startsWith("n"))
      .map((line) => line.slice(1));
  } catch {
    return [];
  }
}

const isLocal = (address) => /(->|^)(127\.0\.0\.1|\[::1\]|localhost|::1|::ffff:127\.0\.0\.1)(:|$)/.test(address);

/** Polls lsof and logs sockets for `open` and `mcp`: idle, then through a claim, then with --feeds. */
async function watchNetwork(roundId, browser, withFeeds) {
  const file = (name) => join(root, `${name}.sockets`);
  const app = await openApp([SOCKETS], { CAPTURE_SOCKETS: file("open") });
  const mcp = await connect("Claude Code", [SOCKETS], { CAPTURE_SOCKETS: file("mcp") });
  const pids = { open: app.child.pid, mcp: mcp.pid };
  const phases = [];
  const during = async (phase, work) => {
    const held = { open: new Set(), mcp: new Set() };
    const before = Object.fromEntries(Object.keys(pids).map((name) => [name, readFileSync(file(name), "utf8").length]));
    let looks = 0;
    let busy = true;
    const done = work().finally(() => {
      busy = false;
    });
    do {
      for (const [name, pid] of Object.entries(pids)) for (const c of connections(pid)) held[name].add(c);
      looks++;
      await sleep(50);
    } while (busy);
    await done;
    const seen = {};
    for (const name of Object.keys(pids)) {
      const lsof = [...held[name]].filter((c) => c.includes("->"));
      const opened = readFileSync(file(name), "utf8").slice(before[name]).split("\n").filter(Boolean);
      const outsideOpened = opened.filter((line) => line !== "watching" && !isLocal(line.split(" ")[1]));
      seen[name] = {
        loopbackConnections: lsof.filter(isLocal).length,
        outside: [...new Set([...lsof.filter((c) => !isLocal(c)), ...outsideOpened])],
      };
    }
    phases.push({ phase, lsofLooks: looks, ...seen });
  };
  try {
    await during("idle for 20 s", () => sleep(20_000));
    await during("app page open for 5 s", async () => {
      const page = await browser.newPage();
      await page.goto(app.link("today"));
      await heading(page, "Today").waitFor();
      await sleep(5000);
      await page.close();
    });
    await during("a claim, then 5 s", async () => {
      const entry = { ...GATE_CASES[0], job: { ...GATE_CASES[0].job, title: "UI Engineer" } };
      const input = { ...claimInput(roundId, entry), origin: { kind: "site", siteId: "linkedin" } };
      input.job.urls = ["https://www.linkedin.com/jobs/view/9000599001/"];
      ok("claim_application", await mcp.call("claim_application", input));
      await sleep(5000);
    });
    if (withFeeds) await during("find_jobs", async () => ok("find_jobs", await mcp.call("find_jobs", { limit: 1 })));
  } finally {
    await mcp.close();
    await stop(app.child);
  }
  return phases;
}

async function main() {
  mkdirSync(SCREENS, { recursive: true });
  execFileSync(
    "pnpm",
    ["--filter", "@shukatsu/web", "exec", "vite", "build", "--outDir", join(root, "web"), "--emptyOutDir"],
    { cwd: REPO, stdio: ["ignore", "ignore", "inherit"] },
  );
  const browser = await chromium.launch();
  const requests = [];
  try {
    const { round, detailId } = await seed(await makeCv(browser));
    await askGate(round.roundId);

    const app = await openApp();
    const mcp = await connect("Claude Code");
    const shot = (...args) => shoot(browser, app, requests, ...args);
    await finishSites(mcp, round, ["linkedin"]);
    await shot("today", "/today");
    await shot("today-round", "/today", (page) => toTop(heading(page, "Rounds")));
    await finishSites(mcp, round, ["indeed", "wuzzuf"]);
    ok("finish_round", await mcp.call("finish_round", { roundId: round.roundId }));
    await mcp.close();

    await shot("round-report", `/today?round=${round.roundId}`, async (page) => {
      for (const why of await page.getByText(/^Why \d+ jobs? (was|were) not sent$/).all())
        if (await why.isVisible()) await why.click();
      await toTop(heading(page, "Rounds"));
    });
    await shot("tracker", "/tracker");
    await shot("tracker-rows", "/tracker", (page) => toTop(heading(page, "Applications")));
    await shot("application", `/tracker/${detailId}`);
    await shot("application-posting", `/tracker/${detailId}`, (page) => toTop(heading(page, "Posting")));
    await shot("rules", "/rules");
    await shot("rules-pay", "/rules", (page) => toTop(heading(page, "Pay floors")));
    await shot("rules-avoid", "/rules", (page) => toTop(heading(page, "Avoid")));
    await stop(app.child);

    const hosts = [...new Set(requests.map((url) => new URL(url).host))];
    const network = {
      pageRequests: requests.length,
      pageHostsOtherThanTheApp: hosts.filter((host) => host !== new URL(app.origin).host),
      server: await watchNetwork(round.roundId, browser, process.argv.includes("--feeds")),
    };
    console.log(JSON.stringify(network, null, 2));
  } finally {
    await browser.close();
    for (const child of running) await stop(child);
    rmSync(root, { recursive: true, force: true });
  }
}

await main();
