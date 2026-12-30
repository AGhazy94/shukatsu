#!/usr/bin/env node
// Drives a real `shukatsu open` in a scratch data folder with Playwright, the way a user does.
// Usage: see SKILL.md, or run with --help.
import { execFileSync, spawn } from "node:child_process";
import {
  chmodSync,
  closeSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import { homedir, tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath, pathToFileURL } from "node:url";
import { firstRulesInput, sampleRules } from "../../../packages/shared/src/testing/rules.ts";
import { searchedWhole } from "../../../packages/shared/src/testing/searches.ts";

const SKILL = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(SKILL, "../../..");
const BIN = join(REPO, "apps/api/bin/shukatsu.js");
const RUNS = join(REPO, ".verify-runs");
const VERSION = JSON.parse(readFileSync(join(REPO, "apps/api/package.json"), "utf8")).version;
const DAY = 24 * 3600 * 1000;

const HELP = `node .claude/skills/verify-shukatsu/verify.mjs [feature...] [flags]
  features   ${"first-run onboarding profile first-rules today tracker application-detail rules answers cvs settings sites rounds rules-editors viewports"} (default: all)
  --keep            leave the last feature's server running and print its URL
  --no-build        serve apps/web/dist as it is instead of building the web app into the temp folder
  --headed          show the browser
  --viewport=WxH    default 1440x900; 375x812 drives the Menu and the stacked tracker
  --theme=dark      the app's theme cookie, light or dark (default: light)
node .claude/skills/verify-shukatsu/verify.mjs doctor <evidence-dir>   doctor a server left by --keep
node .claude/skills/verify-shukatsu/verify.mjs stop <evidence-dir>     stop it and remove its temp folder`;

const started = new Set(); // { pid, child }
const tempRoots = new Set();
let keepRoot = null;

function alive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error.code === "EPERM";
  }
}

async function stopChild(child, signal = "SIGINT") {
  if (child.exitCode !== null || child.signalCode !== null) return;
  const exited = new Promise((done) => child.once("exit", done));
  child.kill(signal);
  const timer = new Promise((done) => setTimeout(() => done("timeout"), 5000));
  if ((await Promise.race([exited, timer])) === "timeout") {
    child.kill("SIGKILL");
    await exited;
  }
}

async function cleanupAll() {
  for (const entry of started) await stopChild(entry.child);
  started.clear();
  for (const root of tempRoots) if (root !== keepRoot) rmSync(root, { recursive: true, force: true });
  tempRoots.clear();
}

for (const signal of ["SIGINT", "SIGTERM"])
  process.once(signal, async () => {
    keepRoot = null;
    await cleanupAll();
    process.exit(130);
  });

const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
const mode = (path) => (statSync(path).mode & 0o777).toString(8).padStart(3, "0");
const tilde = (path) => (path.startsWith(homedir()) ? `~${path.slice(homedir().length)}` : path);

function buildWeb(outDir, log) {
  try {
    const out = execFileSync(
      "pnpm",
      ["--filter", "@shukatsu/web", "exec", "vite", "build", "--outDir", outDir, "--emptyOutDir"],
      { cwd: REPO, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
    );
    writeFileSync(log, out);
  } catch (error) {
    writeFileSync(log, `${error.stdout ?? ""}\n${error.stderr ?? ""}`);
    throw new Error(`web build failed, see ${log}`);
  }
}

/** `shukatsu open` on a port the OS picks, in its own SHUKATSU_HOME; ready once ping answers with its key. */
async function launchServer({ root, webDir, logFile }) {
  const home = join(root, "home");
  // The opener only records what it is given; the browser step opens the launch file itself.
  const opened = join(root, "opened.log");
  const opener = join(root, "opener.sh");
  writeFileSync(opener, `#!/bin/sh\nprintf '%s\\n' "$1" >> '${opened}'\n`);
  chmodSync(opener, 0o755);
  const env = { ...process.env, SHUKATSU_HOME: home, SHUKATSU_OPENER: opener, SHUKATSU_PORT: "0" };
  delete env.SHUKATSU_NO_BROWSER;
  if (webDir) env.SHUKATSU_WEB_DIR = webDir;
  else delete env.SHUKATSU_WEB_DIR;
  // stderr goes to a file and the server gets its own process group, so a kept server outlives this script.
  const log = openSync(logFile, "w");
  const child = spawn(process.execPath, [BIN, "open"], { cwd: REPO, env, detached: true, stdio: ["ignore", "ignore", log] });
  closeSync(log);
  const entry = { pid: child.pid, child };
  started.add(entry);
  const stderr = () => readFileSync(logFile, "utf8").trim();
  const runFile = join(home, "run.json");
  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) throw new Error(`shukatsu open exited with ${child.exitCode}: ${stderr()}`);
    if (existsSync(runFile)) {
      let run = null;
      try {
        run = JSON.parse(readFileSync(runFile, "utf8"));
      } catch {}
      if (run && (await ping(run.port, run.key)) === 200) {
        const origin = `http://127.0.0.1:${run.port}`;
        return {
          child,
          entry,
          root,
          home,
          run,
          origin,
          launchUrl: (to = "today") => `${origin}/#k=${run.key}&to=${to}`,
          /** The file `shukatsu open` handed the opener: it forwards the browser to the launch link. */
          launchFile: () => readFileSync(opened, "utf8").split("\n").find((line) => line.endsWith(".html")),
        };
      }
    }
    await sleep(100);
  }
  throw new Error(`shukatsu open was not ready in 30 s: ${stderr()}`);
}

async function ping(port, key) {
  try {
    const headers = key ? { authorization: `Bearer ${key}` } : {};
    const res = await fetch(`http://127.0.0.1:${port}/api/ping`, { headers, signal: AbortSignal.timeout(1500) });
    return res.status;
  } catch {
    return 0;
  }
}

function listeners(port) {
  try {
    return execFileSync("lsof", ["-nP", `-iTCP:${port}`, "-sTCP:LISTEN", "-t"], { encoding: "utf8" })
      .split("\n")
      .filter(Boolean)
      .map(Number);
  } catch {
    return null;
  }
}

/** Read-only: is this instance worth driving? */
async function doctor({ home, pid }) {
  const checks = [];
  const add = (name, ok, detail) => checks.push({ name, ok: Boolean(ok), detail });
  const runFile = join(home, "run.json");
  let run = null;
  try {
    run = JSON.parse(readFileSync(runFile, "utf8"));
  } catch {}
  add("run.json readable", run, run ? `port ${run.port}, pid ${run.pid}` : `missing or unreadable: ${runFile}`);
  if (!run) return checks;
  add("server process up", alive(run.pid), `pid ${run.pid}`);
  add("run.json names our process", run.pid === pid, `run.json pid ${run.pid}, started pid ${pid}`);
  const owners = listeners(run.port);
  add(
    "port is ours",
    owners === null || owners.includes(pid),
    owners === null ? "lsof unavailable, not checked" : `listening pids on ${run.port}: ${owners.join(", ") || "none"}`,
  );
  const withKey = await ping(run.port, run.key);
  add("ping answers with our key", withKey === 200, `status ${withKey}`);
  const without = await ping(run.port, null);
  add("ping refuses without the key", without === 401, `status ${without}`);
  try {
    const res = await fetch(`http://127.0.0.1:${run.port}/api/status`, {
      headers: { authorization: `Bearer ${run.key}` },
    });
    const body = await res.json();
    add("version matches this checkout", body.version === VERSION, `server ${body.version}, checkout ${VERSION}`);
  } catch (error) {
    add("version matches this checkout", false, String(error));
  }
  const page = await fetch(`http://127.0.0.1:${run.port}/`).catch(() => null);
  const html = page ? await page.text() : "";
  add("web app is built and served", page?.status === 200 && html.includes("<div"), `GET / ${page?.status}`);
  add("data folder is 0700", mode(home) === "700", mode(home));
  add("database is 0600", mode(join(home, "shukatsu.db")) === "600", mode(join(home, "shukatsu.db")));
  add("run.json is 0600", mode(runFile) === "600", mode(runFile));
  return checks;
}

/** The AI's own door: `shukatsu mcp` over stdio, newline-delimited JSON-RPC. */
async function startMcp(home, logFile) {
  const child = spawn(process.execPath, [BIN, "mcp"], {
    cwd: REPO,
    env: { ...process.env, SHUKATSU_HOME: home, SHUKATSU_NO_BROWSER: "1" },
    stdio: ["pipe", "pipe", "pipe"],
  });
  const entry = { pid: child.pid, child };
  started.add(entry);
  const transcript = [];
  const pending = new Map();
  let buffer = "";
  let next = 0;
  child.stderr.on("data", () => {});
  child.stdout.on("data", (chunk) => {
    buffer += String(chunk);
    for (let i = buffer.indexOf("\n"); i >= 0; i = buffer.indexOf("\n")) {
      const line = buffer.slice(0, i).trim();
      buffer = buffer.slice(i + 1);
      if (!line) continue;
      const message = JSON.parse(line);
      const waiter = pending.get(message.id);
      if (!waiter) continue;
      pending.delete(message.id);
      if (message.error) waiter.reject(new Error(`MCP ${message.error.code}: ${message.error.message}`));
      else waiter.resolve(message.result);
    }
  });
  const send = (message) => child.stdin.write(`${JSON.stringify(message)}\n`);
  const request = (method, params) =>
    new Promise((resolve, reject) => {
      const id = ++next;
      pending.set(id, { resolve, reject });
      send({ jsonrpc: "2.0", id, method, params });
      setTimeout(() => {
        if (pending.delete(id)) reject(new Error(`MCP ${method} timed out`));
      }, 20_000);
    });
  await request("initialize", {
    protocolVersion: "2025-06-18",
    capabilities: {},
    clientInfo: { name: "verify-shukatsu", version: "1" },
  });
  send({ jsonrpc: "2.0", method: "notifications/initialized" });
  return {
    async call(name, args) {
      const result = await request("tools/call", { name, arguments: args });
      const outcome = result.isError ? JSON.parse(result.content[0].text) : result.structuredContent;
      transcript.push({ tool: name, arguments: args, outcome });
      writeFileSync(logFile, JSON.stringify(transcript, null, 2));
      return outcome;
    },
    async close() {
      child.stdin.end();
      const exited = new Promise((done) => child.once("exit", done));
      if ((await Promise.race([exited, sleep(5000).then(() => "timeout")])) === "timeout") await stopChild(child);
      started.delete(entry);
    },
  };
}

function job(company, title, url, { deadline = { kind: "none" }, text, appliedOn } = {}) {
  return {
    job: {
      urls: [url],
      employer: { kind: "named", name: company },
      title,
      place: { kind: "remote", openTo: { kind: "anywhere" } },
      pay: { kind: "not_stated" },
      residency: { kind: "none_stated" },
      postingText: text ?? `${title} at ${company}. Build the product UI with React and TypeScript.`,
      formQuestions: [],
    },
    as: appliedOn ? { kind: "applied_by_user", appliedOn, cvSent: { kind: "not_recorded" } } : { kind: "to_apply_later" },
    deadline,
  };
}

async function saveJob(mcp, ...args) {
  const outcome = await mcp.call("save_job", job(...args));
  if (outcome?.result?.kind !== "saved") throw new Error(`save_job did not save: ${JSON.stringify(outcome)}`);
  return outcome.result.application;
}

/** A fresh read-only handle per query, so the check never holds a lock the app needs. */
function query(home, sql, ...params) {
  const db = new DatabaseSync(join(home, "shukatsu.db"), { readOnly: true });
  try {
    return db.prepare(sql).all(...params);
  } finally {
    db.close();
  }
}

const FIRST_RULES = firstRulesInput(
  sampleRules({
    targets: { titles: [{ name: "Frontend Engineer", wordings: [], searchAlone: true }], employmentTypes: ["full_time"], yearsAsk: { kind: "apply_anyway" }, otherRoleAtCompany: "ask" },
    places: { remote: { kind: "anywhere" }, inPerson: [], residencyLocked: "ask" },
  }),
  "Frontend roles, remote anywhere.",
);

async function onboardRules(mcp) {
  const saved = await mcp.call("save_rules", FIRST_RULES);
  if (saved?.result?.version !== 1) throw new Error(`save_rules did not save version 1: ${JSON.stringify(saved)}`);
}

/** Turns on exactly these sites, as the AI does once the user picked them. */
async function chooseSites(mcp, ...siteIds) {
  const saved = await mcp.call("save_sites", { siteIds });
  if (saved?.result?.kind !== "saved") throw new Error(`save_sites did not save: ${JSON.stringify(saved)}`);
}

/** A remote job anyone may apply to, so only duplicates and asks decide the gate's verdict. */
const seen = (company, title, url) => ({
  urls: [url],
  employer: { kind: "named", name: company },
  title,
  place: { kind: "remote", openTo: { kind: "anywhere" } },
  pay: { kind: "not_stated" },
  residency: { kind: "none_stated" },
  postingText: `${title} at ${company}. Build the product UI with React and TypeScript.`,
  formQuestions: [],
});

async function claim(mcp, origin, company, title, url) {
  const outcome = await mcp.call("claim_application", { origin, job: seen(company, title, url), resolvedAsks: [] });
  if (outcome?.result?.kind !== "claimed") throw new Error(`claim_application did not claim: ${JSON.stringify(outcome)}`);
  return outcome.result;
}

/** A guide for a synthetic site on jobs.example, in the shape the AI's research saves. */
const exampleGuide = (overrides = {}) => ({
  searchUrl: "https://board.jobs.example/search?q={q}&days={days}",
  querySyntax: { booleanOr: "not_supported", quotedPhrases: "works", notes: "Quotes keep a phrase together." },
  parameters: [
    { name: "q", does: "Search words.", example: "q=react", works: "yes", lastVerified: "2026-12-19" },
    { name: "days", does: "Posted within N days.", example: "days=7", works: "yes", lastVerified: "2026-12-19" },
  ],
  dateFilters: [{ label: "Past week", coversSeconds: 604800, parameter: "days", value: "7", lastVerified: "2026-12-19" }],
  postedDateShownOn: "result_card",
  pagination: "20 results a page; the page number is the page parameter.",
  jobId: {
    hosts: ["board.jobs.example"],
    extractors: [{ kind: "path_pattern", pattern: "/jobs/(\\d+)" }],
    examples: [
      { url: "https://board.jobs.example/jobs/314", siteJobId: "314" },
      { url: "https://board.jobs.example/jobs/314?ref=search", siteJobId: "314" },
    ],
  },
  userSteps: ["sign_in"],
  notes: "",
  sources: [{ url: "https://board.jobs.example/help/search", title: "Searching for jobs", readOn: "2026-12-19" }],
  tested: { kind: "tested", on: "2026-12-19", query: "frontend engineer", resultsSeen: 20 },
  ...overrides,
});

/** The AI writes a profile, then drafts a CV from it with make_cv, as in a first chat. */
async function draftCv(mcp, { title, saved, reworded }) {
  const { revision, parts } = (await mcp.call("get_profile", { parts: ["identity", "skills"] })).result;
  const yes = (value) => ({ state: "answered", value });
  const [identity, skills] = parts.map((p) => p.value);
  const profile = await mcp.call("save_profile", {
    baseRevision: revision,
    sections: [
      {
        section: "identity",
        value: { ...identity, fullName: yes("Mona Ali"), givenName: yes("Mona"), familyName: yes("Ali"), email: yes("mona.ali@example.com"), city: yes("Cairo"), country: yes("EG"), headline: yes(title) },
      },
      {
        section: "workHistory",
        value: {
          jobs: [
            {
              id: "fact_0000nile",
              company: "Nilewave Labs",
              title: "Senior Backend Engineer",
              employmentType: "full_time",
              location: "Cairo",
              start: "2022-01",
              end: { kind: "present" },
              summary: "",
              achievements: [
                { id: "fact_000nile0", text: saved, skills: [] },
                { id: "fact_000nile1", text: "Led a team of four engineers.", skills: [] },
              ],
              skills: [],
            },
          ],
          projects: [],
          education: [
            { id: "fact_000000cu", school: "Cairo University", degree: "BSc", field: "Computer Science", start: yes("2014-09"), end: { kind: "graduated", month: "2018-06" }, details: "" },
          ],
          achievements: [],
        },
      },
      {
        section: "skills",
        value: { ...skills, items: ["Node.js", "PostgreSQL"].map((name) => ({ name, standing: "core", years: { state: "unanswered" } })) },
      },
    ],
    confirm: [],
  });
  const asSaved = { kind: "as_saved" };
  const drafted = await mcp.call("make_cv", {
    targetTitle: title,
    language: "en",
    selection: {
      headline: asSaved,
      summary: asSaved,
      facts: [
        { factId: "fact_000nile0", wording: { kind: "reworded", text: reworded } },
        { factId: "fact_000nile1", wording: asSaved },
        { factId: "fact_000000cu", wording: asSaved },
      ],
      skills: ["Node.js", "PostgreSQL"],
    },
  });
  return { profile, drafted };
}

const LONG_NAME = `Mona-Ali-${"Data-Platform-and-Machine-Learning-".repeat(4)}2026.pdf`;

/** Five résumé files as the user's AI keeps them; a trailing PDF comment makes each file's bytes its own. */
async function keepResumes(mcp, dir) {
  mkdirSync(dir, { recursive: true });
  const pdf = readFileSync(join(REPO, "apps/api/test/fixtures/cv/one-column.pdf"));
  for (const [name, label, titles, makeDefault] of [
    ["Mona-Ali-Frontend.pdf", "Frontend", ["Frontend", "React", "UI Engineer"], true],
    ["Mona-Ali-FullStack.pdf", "Full stack", ["Full Stack", "Software Engineer"], false],
    ["Mona-Ali-AI.pdf", "AI", ["AI", "LLM", "Machine Learning"], false],
    [LONG_NAME, "السيرة الذاتية", ["مهندس بيانات", "Data Engineer", "LLM"], false],
    ["Mona-Ali-2021.pdf", "Old one", [], false],
  ]) {
    const path = join(dir, name);
    writeFileSync(path, Buffer.concat([pdf, Buffer.from(`\n% ${label}\n`)]));
    const kept = await mcp.call("read_cv", { path, userSaid: path, keep: { kind: "as_resume_file", label, makeDefault, titles } });
    if (kept?.result?.stored?.kind !== "kept") throw new Error(`read_cv did not keep ${name}: ${JSON.stringify(kept)}`);
  }
}

const LINKEDIN_JOB = (id) => `https://www.linkedin.com/jobs/view/${id}/`;
const WUZZUF_JOB = (slug) => `https://wuzzuf.net/jobs/p/${slug}-frontend-engineer-cairo-egypt`;

async function launchPage(page, app, to) {
  await page.goto(app.launchUrl(to));
  await expect(page.locator("main h1")).toBeVisible();
}

/** Leaves onboarding as a person with no CV who picks nothing yet does. */
async function skipOnboarding(page) {
  await page.getByRole("button", { name: "I have no CV, skip" }).click();
  await expect(page.locator("main h1")).toHaveText("Choose your job sites");
  await page.getByRole("button", { name: "Skip for now" }).click();
  await expect(page.locator("main h1")).toHaveText("Set up your AI");
  await page.locator("main").getByRole("link", { name: "Go to Today" }).click();
  await expect(page.locator("main h1")).toHaveText("Today");
}

/** The nav from 960 px, the Menu below it, as a person does. */
async function goTo(page, name) {
  const nav = page.getByRole("navigation", { name: "Main" });
  if (await nav.isVisible()) {
    if (name === "Settings") await page.getByRole("link", { name: "Settings" }).first().click();
    else await nav.getByRole("link", { name, exact: true }).click();
  } else {
    await page.getByText("Menu", { exact: true }).click();
    await page.getByRole("navigation", { name: "Menu" }).getByRole("link", { name, exact: true }).click();
  }
  await expect(page.locator("main h1")).toHaveText(name === "CVs" ? /CV/ : new RegExp(name.slice(0, 4)));
}

const visibleText = (page, text) => page.locator("main").getByText(text).filter({ visible: true }).first();

const WIDTHS = [375, 768, 1024, 1440];
const THEMES = ["light", "dark"];

/** In the page: horizontal overflow of the document, and the outermost boxes that leave the viewport or clip their text. */
function probeLayout() {
  const vw = document.documentElement.clientWidth;
  const name = (el) => `${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ""} "${(el.textContent ?? "").trim().slice(0, 40)}"`;
  const scrolls = (el) => {
    for (let p = el.parentElement; p; p = p.parentElement) {
      const s = getComputedStyle(p);
      if (["auto", "scroll", "hidden", "clip"].includes(s.overflowX) && p !== document.documentElement && p !== document.body) return true;
    }
    return false;
  };
  const off = [];
  const clipped = [];
  for (const el of document.querySelectorAll("body *")) {
    const r = el.getBoundingClientRect();
    const s = getComputedStyle(el);
    if (r.width < 2 || r.height < 2 || s.visibility === "hidden" || s.display === "contents") continue;
    if (el.closest("dialog:not([open]), [aria-hidden=true]")) continue;
    if ((r.right > vw + 1 || r.left < -1) && !scrolls(el) && !off.some((o) => o.el.contains(el))) off.push({ el, what: name(el) });
    if (["hidden", "clip"].includes(s.overflowX) && el.scrollWidth > el.clientWidth + 1 && el.children.length === 0)
      clipped.push(name(el));
  }
  return { overflow: document.documentElement.scrollWidth - vw, offscreen: off.map((o) => o.what), clipped };
}

/** Every built page at 375, 768, 1024 and 1440 px in light and dark: one full-page shot each, and layout probes. */
async function shootEverySize(page, dir, label, findings, { full = true } = {}) {
  for (const theme of THEMES) {
    await page.emulateMedia({ colorScheme: theme });
    await page.evaluate((t) => {
      document.documentElement.dataset.theme = t;
    }, theme);
    for (const width of WIDTHS) {
      await page.setViewportSize({ width, height: width < 768 ? 812 : 900 });
      await sleep(120);
      await page.evaluate(() => {
        for (const a of document.getAnimations()) if (a.effect?.getComputedTiming().endTime !== Number.POSITIVE_INFINITY) a.finish();
      });
      const probe = await page.evaluate(probeLayout);
      const path = join(dir, `${label}-${width}-${theme}.png`);
      await page.screenshot({ path, fullPage: full });
      findings.push({ label, width, theme, path, ...probe });
    }
  }
}

/** One sheet per page: light on top, dark below, the four widths side by side, each cut at 2400 px of page. */
async function contactSheet(browser, dir, label) {
  const sheet = await browser.newPage({ viewport: { width: 2000, height: 1000 } });
  const cell = (theme, width) => {
    const data = readFileSync(join(dir, `${label}-${width}-${theme}.png`)).toString("base64");
    return `<figure><figcaption>${width} ${theme}</figcaption><div><img src="data:image/png;base64,${data}"></div></figure>`;
  };
  const rows = THEMES.map((t) => `<section>${WIDTHS.map((w) => cell(t, w)).join("")}</section>`).join("");
  await sheet.setContent(
    `<style>body{margin:0;font:14px sans-serif;background:#888}section{display:grid;grid-template-columns:repeat(4,1fr);gap:8px;padding:8px}figure{margin:0}div{max-height:1600px;overflow:hidden;background:#fff}img{width:100%;display:block}</style>${rows}`,
  );
  await sheet.screenshot({ path: join(dir, `sheet-${label}.png`), fullPage: true });
  await sheet.close();
}

const FEATURES = {
  async "first-run"({ page, browser, app, step, check }) {
    await step("no-key-window", async (shot) => {
      const stranger = await browser.newPage();
      try {
        await stranger.goto(`${app.origin}/today`);
        await expect(stranger.getByRole("heading", { name: "This window is not connected" })).toBeVisible();
        await expect(stranger.getByText("shukatsu open")).toBeVisible();
        await expect(stranger.getByRole("navigation", { name: "Main" })).toHaveCount(0);
        await stranger.screenshot({ path: shot });
      } finally {
        await stranger.close();
      }
    }, { own: true });
    await step("launch-swaps-key", async () => {
      const file = app.launchFile();
      check("the opener got a file, not the key", Boolean(file) && !file.includes(app.run.key), file);
      check("the launch file is 0600", mode(file) === "600", mode(file));
      await page.goto(pathToFileURL(file).href);
      await expect(page.locator("main h1")).toBeVisible();
      await expect(page).toHaveURL(`${app.origin}/onboarding`);
      await expect(page.locator("main h1")).toHaveText("Start from your CV");
      check("key gone from the address bar", !page.url().includes(app.run.key), page.url());
      check("key absent from the page", !(await page.content()).includes(app.run.key));
      const cookies = (await page.context().cookies()).filter((c) => c.value.includes(app.run.key));
      check("no cookie carries the key", cookies.length === 0, cookies.map((c) => c.name).join(", "));
      const stored = await page.evaluate(() => Object.values(sessionStorage).join(" "));
      check("the tab keeps the key in sessionStorage", stored.includes(app.run.key));
    });
    await step("data-folder-shown", async () => {
      await expect(page.getByText("Runs on this computer only")).toBeVisible();
      await expect(page.locator("main").getByText(tilde(app.home), { exact: true })).toBeVisible();
      for (const sub of ["", "resumes", "cvs", "postings"])
        check(`folder ${sub || "root"} is 0700`, mode(join(app.home, sub)) === "700", mode(join(app.home, sub)));
      check("shukatsu.db is 0600", mode(join(app.home, "shukatsu.db")) === "600");
      const [{ n }] = query(app.home, "SELECT count(*) AS n FROM applications");
      check("database starts empty", n === 0, `${n} applications`);
    });
    await step("skip-to-today", async () => {
      await skipOnboarding(page);
      await expect(page.getByRole("heading", { name: "No rounds yet" })).toBeVisible();
    });
    await step("reload-keeps-session", async () => {
      await page.reload();
      await expect(page.locator("main h1")).toHaveText("Today");
      await expect(page.getByRole("navigation", { name: "Main" }).or(page.getByText("Menu")).first()).toBeVisible();
    });
    await step("home-stays-on-onboarding-until-profile", async () => {
      await page.goto(`${app.origin}/`);
      await expect(page).toHaveURL(`${app.origin}/onboarding`);
      // A saved job alone does not end the first run; a profile or rules from the AI does.
      await saveJob(app.mcp, "Lumen Grid", "Frontend Engineer", "https://jobs.example/lumen/1");
      await page.goto(`${app.origin}/`);
      await expect(page).toHaveURL(`${app.origin}/onboarding`);
      const read = await app.mcp.call("get_profile", { parts: ["identity"] });
      const { revision, parts } = read.result;
      const saved = await app.mcp.call("save_profile", {
        baseRevision: revision,
        sections: [{ section: "identity", value: { ...parts[0].value, fullName: { state: "answered", value: "Mona Ali" } } }],
        confirm: [],
      });
      check("AI saved a profile", saved?.result?.kind === "saved", JSON.stringify(saved));
      await page.goto(`${app.origin}/`);
      await expect(page).toHaveURL(`${app.origin}/today`);
    });
  },

  async today({ page, app, step, check }) {
    await step("setup-still-needed", async () => {
      await launchPage(page, app);
      await skipOnboarding(page);
      const needs = page.getByRole("region", { name: /Needs you/ });
      await expect(needs.getByText("No rules yet")).toBeVisible();
      await expect(needs.getByRole("link", { name: "Set your rules" })).toHaveAttribute("href", "/rules");
      await expect(needs.getByRole("link", { name: "Choose your sites" })).toHaveAttribute("href", "/sites");
    });
    await step("empty", async () => {
      await onboardRules(app.mcp);
      await chooseSites(app.mcp, "linkedin");
      await page.reload();
      await expect(page.getByText("Nothing needs you right now.")).toBeVisible();
      await expect(page.getByText("Run a shukatsu round")).toBeVisible();
    });
    let soon;
    await step("deadline-within-14-days", async () => {
      const now = Date.now();
      soon = await saveJob(app.mcp, "Nile Cloud", "Frontend Engineer", "https://jobs.example/nile/1", {
        deadline: { kind: "due", at: new Date(now + 3 * DAY - 3600e3).toISOString(), what: "Take-home test" },
      });
      await saveJob(app.mcp, "Lumen Grid", "React Developer", "https://jobs.example/lumen/2", {
        deadline: { kind: "due", at: new Date(now + 30 * DAY).toISOString(), what: "Final round" },
      });
      await saveJob(app.mcp, "Delta Works", "UI Engineer", "https://jobs.example/delta/1", {
        deadline: { kind: "due", at: new Date(now - 2 * DAY).toISOString(), what: "Missed call" },
      });
      await page.reload();
      await expect(visibleText(page, "Take-home test")).toBeVisible();
      await expect(visibleText(page, "in 3 days")).toBeVisible();
      await expect(page.getByText("Final round")).toHaveCount(0);
      await expect(page.getByText("Missed call")).toHaveCount(0);
      const rows = query(app.home, "SELECT count(*) AS n FROM applications WHERE deadline IS NOT NULL");
      check("three deadlines stored, one shown", rows[0].n === 3, `${rows[0].n} with a deadline`);
    });
    await step("open-in-tracker", async () => {
      await page.getByRole("link", { name: "Open in tracker" }).click();
      await expect(page).toHaveURL(new RegExp(`/tracker/${soon.id}$`));
      await expect(page.locator("main h1")).toHaveText("Frontend Engineer");
      await expect(visibleText(page, "Nile Cloud")).toBeVisible();
    });
    let sent;
    let notSent;
    await step("submitted-unconfirmed", async () => {
      sent = await claim(app.mcp, { kind: "elsewhere" }, "Qamar Health", "Senior Frontend Engineer", "https://jobs.example/qamar/1");
      notSent = await claim(app.mcp, { kind: "elsewhere" }, "شركة النخبة", "Frontend Engineer", "https://jobs.example/nokhba/1");
      await goTo(page, "Today");
      await expect(page.getByText("Submitted, unconfirmed")).toHaveCount(2);
      await expect(page.locator("main bdi", { hasText: "شركة النخبة" })).toBeVisible();
    });
    await step("settle-as-sent", async () => {
      const item = page.locator("main div", { has: page.getByText("Qamar Health", { exact: true }) }).filter({ has: page.getByRole("button", { name: "Yes, it was sent" }) }).last();
      await item.getByRole("button", { name: "Yes, it was sent" }).click();
      await expect(page.getByText("Marked as applied.")).toBeVisible();
      const [row] = query(app.home, "SELECT stage, stage_actor, applied_proof FROM applications WHERE id = ?", sent.applicationId);
      check("applied on the user's word", row.stage === "applied" && row.stage_actor === "user" && row.applied_proof === "user_said", JSON.stringify(row));
    });
    await step("settle-as-not-sent", async () => {
      await page.getByRole("button", { name: "No", exact: true }).click();
      await page.getByRole("button", { name: "Mark as not sent" }).click();
      await expect(page.getByText("Choose why nothing was sent.")).toBeVisible();
      await page.getByLabel("Why was nothing sent?").selectOption({ label: "The posting had closed" });
      await page.getByLabel("Note (optional)").fill("Closed before the form loaded");
      await page.getByRole("button", { name: "Mark as not sent" }).click();
      await expect(page.getByText("Marked as not sent.", { exact: false })).toBeVisible();
      const [row] = query(app.home, "SELECT stage, stage_actor, not_submitted FROM applications WHERE id = ?", notSent.applicationId);
      check("back to saved with the reason", row.stage === "saved" && row.stage_actor === "user" && row.not_submitted === "posting_closed", JSON.stringify(row));
      await page.reload();
      await expect(page.getByText("Submitted, unconfirmed")).toHaveCount(0);
    });
  },

  async tracker({ page, app, step, check }) {
    await step("empty", async () => {
      await launchPage(page, app);
      await skipOnboarding(page);
      await goTo(page, "Tracker");
      await expect(page.getByRole("heading", { name: "No applications yet" })).toBeVisible();
    });
    let lumen;
    await step("rows-from-the-ai", async () => {
      lumen = await saveJob(app.mcp, "Lumen Grid", "Frontend Engineer", "https://jobs.example/lumen/1");
      await saveJob(app.mcp, "Nile Cloud", "React Developer", "https://jobs.example/nile/1");
      await saveJob(app.mcp, "شركة الواحة", "مطور واجهات أمامية", "https://jobs.example/waha/1");
      await page.reload();
      const [{ n }] = query(app.home, "SELECT count(*) AS n FROM applications");
      check("three rows stored", n === 3, `${n}`);
      for (const title of ["Frontend Engineer", "React Developer", "مطور واجهات أمامية"])
        await expect(page.getByRole("link", { name: title }).filter({ visible: true })).toBeVisible();
      check("Arabic company isolated in <bdi>", (await page.locator("bdi", { hasText: "شركة الواحة" }).count()) > 0);
    });
    await step("search", async () => {
      await page.getByLabel("Search company or title").fill("lumen");
      await expect(page).toHaveURL(/[?&]q=lumen/);
      await expect(page.getByRole("link", { name: "Frontend Engineer" }).filter({ visible: true })).toBeVisible();
      await expect(page.getByRole("link", { name: "React Developer" }).filter({ visible: true })).toHaveCount(0);
      await page.getByLabel("Search company or title").fill("zzzz");
      await expect(page.getByRole("heading", { name: "Nothing matches" })).toBeVisible();
      await page.getByLabel("Search company or title").fill("");
      await expect(page).not.toHaveURL(/[?&]q=/);
    });
    await step("stage-filter", async () => {
      await page.getByLabel("Stage").selectOption({ label: "Applied" });
      await expect(page).toHaveURL(/[?&]stage=applied/);
      await expect(page.getByRole("heading", { name: "Nothing matches" })).toBeVisible();
      const [row] = query(app.home, "SELECT revision FROM applications WHERE id = ?", lumen.id);
      const moved = await app.mcp.call("update_stage", {
        applicationId: lumen.id,
        baseRevision: row.revision,
        change: { kind: "stage", stage: "applied" },
        deadline: { kind: "keep" },
        note: "User said they applied",
      });
      check("AI moved one to applied", moved?.result?.kind === "updated", JSON.stringify(moved));
      await page.reload();
      await expect(page.getByRole("link", { name: "Frontend Engineer" }).filter({ visible: true })).toBeVisible();
      await expect(page.getByRole("link", { name: "React Developer" }).filter({ visible: true })).toHaveCount(0);
      await page.getByLabel("Stage").selectOption({ label: "Saved" });
      const [{ n }] = query(app.home, "SELECT count(*) AS n FROM applications WHERE stage = 'saved'");
      await expect(page.getByRole("link", { name: "React Developer" }).filter({ visible: true })).toBeVisible();
      await expect(page.getByRole("link", { name: "Frontend Engineer" }).filter({ visible: true })).toHaveCount(0);
      check("saved count in the database", n === 2, `${n}`);
    });
    await step("row-actions-on-hover", async () => {
      await page.getByLabel("Stage").selectOption({ label: "Every stage" });
      const name = "Posting: Frontend Engineer, Lumen Grid";
      const posting = page.getByRole("button", { name }).filter({ visible: true });
      const opacity = () => posting.evaluate((el) => getComputedStyle(el.parentElement).opacity);
      const touch = await page.evaluate(() => matchMedia("(pointer: coarse)").matches);
      if (!touch) check("hidden until hover", (await opacity()) === "0", await opacity());
      const row = page.locator("tr, main .group", { has: page.getByRole("link", { name: "Frontend Engineer" }) }).filter({ visible: true }).first();
      await row.hover();
      await expect.poll(opacity).toBe("1");
    });
    await step("posting-dialog", async (shot) => {
      await page.getByRole("button", { name: "Posting: Frontend Engineer, Lumen Grid" }).filter({ visible: true }).click();
      const dialog = page.getByRole("dialog", { name: "Frontend Engineer" });
      await expect(dialog.getByText("Frontend Engineer at Lumen Grid. Build the product UI", { exact: false })).toBeVisible();
      await expect(dialog.getByRole("link", { name: "Open the application" })).toBeVisible();
      await page.screenshot({ path: shot.replace(/\.png$/, "-open.png") });
      await dialog.getByRole("button", { name: "Close" }).click();
      await expect(dialog).toBeHidden();
    });
    await step("move-from-the-row", async () => {
      const row = page.locator("tr, main .group", { has: page.getByRole("link", { name: "Frontend Engineer" }) }).filter({ visible: true }).first();
      await row.hover();
      await page.getByRole("button", { name: "Move: Frontend Engineer, Lumen Grid" }).filter({ visible: true }).click();
      const dialog = page.getByRole("dialog", { name: "Move Frontend Engineer" });
      await dialog.getByLabel("Move to").selectOption({ label: "Interview" });
      await dialog.getByRole("button", { name: "Move", exact: true }).click();
      await expect(dialog).toBeHidden();
      await expect(page.getByText("Moved to interview.")).toBeVisible();
      const [stored] = query(app.home, "SELECT stage, stage_actor FROM applications WHERE id = ?", lumen.id);
      check("moved by the user", stored.stage === "interview" && stored.stage_actor === "user", JSON.stringify(stored));
    });
    await step("applied-date", async () => {
      await saveJob(app.mcp, "Delta Works", "Platform Engineer", "https://jobs.example/delta/1", { appliedOn: "2025-11-03" });
      await saveJob(app.mcp, "Marsa Digital", "Data Engineer", "https://jobs.example/marsa/1", { appliedOn: "2026-03-14" });
      await page.reload();
      const rows = page.locator("tr, main .group", { has: page.locator("a") }).filter({ visible: true });
      await expect(rows).toHaveCount(5);
      const texts = await rows.allInnerTexts();
      const at = (company) => texts.findIndex((text) => text.includes(company));
      check("a past application shows the day the person applied", /Applied\s14 Mar 2026/.test(texts[at("Marsa Digital")]), texts[at("Marsa Digital")]);
      check("a saved job shows its last change", /Updated\s\d/.test(texts[at("Nile Cloud")]), texts[at("Nile Cloud")]);
      check("newest applied first, however late it was entered", at("Marsa Digital") === 3 && at("Delta Works") === 4, texts.join(" | "));
    });
  },

  async "application-detail"({ page, app, step, check }) {
    let saved;
    const marker = "<b>not html</b>";
    await step("open-from-tracker", async () => {
      await launchPage(page, app);
      await skipOnboarding(page);
      saved = await saveJob(app.mcp, "Lumen Grid", "Frontend Engineer", "https://jobs.example/lumen/1", {
        text: `Frontend Engineer at Lumen Grid. ${marker} Ship the React UI.`,
      });
      await goTo(page, "Tracker");
      await page.getByRole("link", { name: "Frontend Engineer" }).filter({ visible: true }).click();
      await expect(page).toHaveURL(new RegExp(`/tracker/${saved.id}$`));
      await expect(page.locator("main h1")).toHaveText("Frontend Engineer");
      await expect(visibleText(page, "Lumen Grid")).toBeVisible();
      await expect(page.getByRole("link", { name: /jobs\.example\/lumen\/1/ })).toHaveAttribute("target", "_blank");
      await expect(page.getByText("By your AI")).toBeVisible();
    });
    await step("posting-is-text-only", async () => {
      await expect(page.locator("main").getByText(marker, { exact: false })).toBeVisible();
      check("no element rendered from posting HTML", (await page.locator("main b", { hasText: "not html" }).count()) === 0);
      const [p] = query(app.home, "SELECT text FROM postings WHERE application_id = ?", saved.id);
      check("posting saved verbatim", p?.text.includes(marker), p?.text);
    });
    const move = async (label) => {
      await page.getByLabel("Move to").selectOption({ label });
      await page.getByRole("button", { name: "Move", exact: true }).click();
    };
    await step("move-to-applied", async () => {
      await move("Applied");
      await expect(page.getByRole("status").filter({ hasText: "Moved to applied." })).toBeVisible();
      await expect(page.getByText("Saved to applied")).toBeVisible();
      const [row] = query(
        app.home,
        "SELECT stage, stage_actor, revision, applied_proof FROM applications WHERE id = ?",
        saved.id,
      );
      check(
        "stored as applied by the user",
        row.stage === "applied" && row.stage_actor === "user" && row.applied_proof === "user_said",
        JSON.stringify(row),
      );
      await expect(page.getByText(/^Applied \d{1,2} \w+ \d{4}$/)).toBeVisible();
      const events = query(app.home, "SELECT actor, to_stage FROM stage_events WHERE application_id = ? ORDER BY seq", saved.id);
      check("history has two events, the last by the user", events.length === 2 && events[1].actor === "user", JSON.stringify(events));
    });
    await step("move-to-interview", async () => {
      await move("Interview");
      await expect(page.getByRole("status").filter({ hasText: "Moved to interview." })).toBeVisible();
      const [row] = query(app.home, "SELECT stage, revision FROM applications WHERE id = ?", saved.id);
      check("stored as interview", row.stage === "interview", JSON.stringify(row));
    });
    await step("stale-page-does-not-overwrite", async () => {
      const [row] = query(app.home, "SELECT revision FROM applications WHERE id = ?", saved.id);
      const ai = await app.mcp.call("update_stage", {
        applicationId: saved.id,
        baseRevision: row.revision,
        change: { kind: "stage", stage: "offer" },
        deadline: { kind: "keep" },
        note: "Offer by email",
      });
      check("AI moved it to offer", ai?.result?.kind === "updated", JSON.stringify(ai));
      await move("Rejected");
      await expect(page.getByText("This application changed since the page loaded.", { exact: false })).toBeVisible();
      const [after] = query(app.home, "SELECT stage FROM applications WHERE id = ?", saved.id);
      check("the AI's offer survives the stale move", after.stage === "offer", after.stage);
      await expect(page.locator("main").getByText("Offer", { exact: true }).first()).toBeVisible();
    });
  },

  async settings({ page, app, step, check, evidence }) {
    let exportFile;
    await step("data-folder-counts", async () => {
      await launchPage(page, app);
      await skipOnboarding(page);
      await saveJob(app.mcp, "Acme", "Frontend Engineer", "https://jobs.example/acme/1");
      await goTo(page, "Settings");
      await expect(visibleText(page, tilde(app.home))).toBeVisible();
      await expect(visibleText(page, /\b1 application\b/)).toBeVisible();
      await page.getByRole("button", { name: "Show folder" }).click();
      await expect(page.getByText("The folder could not be opened from here.")).toHaveCount(0);
    });
    await step("export", async () => {
      const download = page.waitForEvent("download");
      await page.getByRole("button", { name: "Export to a file" }).click();
      const file = await download;
      exportFile = join(evidence, file.suggestedFilename());
      await file.saveAs(exportFile);
      check("file name", /^shukatsu-export-\d{4}-\d{2}-\d{2}\.db$/.test(file.suggestedFilename()), file.suggestedFilename());
      await expect(page.getByText(/Saved shukatsu-export-.*\.db to Downloads/).first()).toBeVisible();
      const exported = new DatabaseSync(exportFile, { readOnly: true });
      const rows = exported.prepare("SELECT company FROM applications").all();
      exported.close();
      check("export holds the application", rows.length === 1 && rows[0].company === "Acme", JSON.stringify(rows));
      const leftovers = readdirSync(app.home).filter((f) => f.startsWith("export-"));
      check("no export temp file left in the data folder", leftovers.length === 0, leftovers.join(", "));
    });
    await step("import-round-trip", async () => {
      await saveJob(app.mcp, "Globex", "React Developer", "https://jobs.example/globex/1");
      await goTo(page, "Tracker");
      await expect(page.getByRole("link", { name: "React Developer" }).filter({ visible: true })).toBeVisible();
      await goTo(page, "Settings");
      await page.getByRole("button", { name: "Import a file" }).click();
      const dialog = page.getByRole("dialog");
      await expect(dialog.getByRole("heading", { name: "Import replaces your data" })).toBeVisible();
      const chooser = page.waitForEvent("filechooser");
      await dialog.getByRole("button", { name: "Choose a file and replace" }).click();
      await (await chooser).setFiles(exportFile);
      await expect(page.getByText(/^Imported shukatsu-export-/)).toBeVisible();
      await expect(dialog).toBeHidden();
      const rows = query(app.home, "SELECT company FROM applications ORDER BY company");
      check("database is the export again", rows.map((r) => r.company).join() === "Acme", JSON.stringify(rows));
      const leftovers = readdirSync(app.home).filter((f) => f.startsWith("import-"));
      check("no import temp file left in the data folder", leftovers.length === 0, leftovers.join(", "));
      await goTo(page, "Tracker");
      await expect(page.getByRole("link", { name: "Frontend Engineer" }).filter({ visible: true })).toBeVisible();
      await expect(page.getByText("Globex")).toHaveCount(0);
    });
    await step("import-refuses-non-export", async () => {
      const junk = join(evidence, "not-an-export.db");
      writeFileSync(junk, "hello");
      await goTo(page, "Settings");
      await page.getByRole("button", { name: "Import a file" }).click();
      const chooser = page.waitForEvent("filechooser");
      await page.getByRole("dialog").getByRole("button", { name: "Choose a file and replace" }).click();
      await (await chooser).setFiles(junk);
      await expect(page.getByRole("dialog").getByRole("alert")).toContainText(/not a Shukatsu export/i);
      const [{ n }] = query(app.home, "SELECT count(*) AS n FROM applications");
      check("data kept after a refused import", n === 1, `${n}`);
      await page.keyboard.press("Escape");
      await expect(page.getByRole("dialog")).toBeHidden();
    });
    await step("delete-everything", async () => {
      await page.getByRole("button", { name: "Delete everything" }).click();
      const dialog = page.getByRole("dialog");
      const confirm = dialog.getByRole("button", { name: "Delete everything" });
      await expect(confirm).toBeDisabled();
      await dialog.getByLabel(/to confirm/).fill("delete");
      await expect(confirm).toBeDisabled();
      await dialog.getByLabel(/to confirm/).fill("delete everything");
      await confirm.click();
      await expect(page).toHaveURL(`${app.origin}/onboarding`);
      const [{ a }] = query(app.home, "SELECT count(*) AS a FROM applications");
      const [{ p }] = query(app.home, "SELECT count(*) AS p FROM postings");
      check("no applications or postings left", a === 0 && p === 0, `${a} applications, ${p} postings`);
      check("data folder itself kept, still 0700", mode(app.home) === "700", mode(app.home));
      await skipOnboarding(page);
      await goTo(page, "Settings");
      await expect(visibleText(page, /\b0 applications\b/)).toBeVisible();
    });
  },
  async onboarding({ page, app, step, check }) {
    const fixture = (name) => join(REPO, "apps/api/test/fixtures/cv", `${name}.pdf`);
    const resumes = () => query(app.home, "SELECT original_name, label, file, is_default FROM resume_files");
    const profile = () => JSON.parse(query(app.home, "SELECT facts FROM profile WHERE id = 1")[0]?.facts ?? "null");
    const picker = () => page.getByLabel("Choose a PDF");
    await step("empty", async () => {
      await launchPage(page, app, "onboarding");
      await expect(page.locator("main h1")).toHaveText("Start from your CV");
      await expect(page.getByRole("listitem").filter({ hasText: "Add your CV" })).toHaveAttribute("aria-current", "step");
    });
    await step("not-a-pdf-refused", async () => {
      await picker().setInputFiles({ name: "notes.pdf", mimeType: "application/pdf", buffer: Buffer.from("Mona Ali\nFrontend Engineer\n") });
      await expect(page.getByRole("alert")).toContainText("not a PDF");
      check("nothing kept", resumes().length === 0 && readdirSync(join(app.home, "resumes")).length === 0, JSON.stringify(resumes()));
    });
    await step("scan-refused", async () => {
      await picker().setInputFiles(fixture("image-only"));
      await expect(page.getByRole("alert")).toContainText("no text to read");
      check("nothing kept", resumes().length === 0, JSON.stringify(resumes()));
    });
    await step("upload-reads-and-keeps", async () => {
      await picker().setInputFiles(fixture("one-column"));
      await expect(page.locator("main h1")).toHaveText("Confirm what we read");
      const rows = resumes();
      check("one résumé file, the default, under its own name", rows.length === 1 && rows[0].is_default === 1 && rows[0].original_name === "one-column.pdf", JSON.stringify(rows));
      const file = join(app.home, "resumes", rows[0].file);
      check("the copy is 0600", mode(file) === "600", mode(file));
      check("the copy is the uploaded bytes", readFileSync(file).equals(readFileSync(fixture("one-column"))));
      check("nothing saved to the profile yet", profile() === null, JSON.stringify(profile()));
      await expect(page.locator("main bdi", { hasText: "Nilewave Labs" })).toBeVisible();
    });
    await step("confirm-identity", async () => {
      await expect(page.getByLabel("Full name")).toHaveValue("Mona Ali");
      await expect(page.getByLabel("Email")).toHaveValue("mona.ali@example.com");
      await page.getByLabel("Phone").fill("0100 000 0001");
      await page.getByRole("button", { name: "Confirm", exact: true }).click();
      await expect(page.getByText("Start with + and the country code")).toBeVisible();
      check("an invalid phone saves nothing", profile() === null);
      await page.getByLabel("Phone").fill("+20 100 000 0001");
      await page.getByRole("button", { name: "Confirm", exact: true }).click();
      await expect(page.getByText("Confirmed", { exact: true })).toBeVisible();
      const facts = profile();
      check("identity saved", facts?.identity.fullName.value === "Mona Ali" && facts?.identity.phone.value === "+201000000001", JSON.stringify(facts?.identity));
      check("identity confirmed", facts?.reviewed.identity.state === "confirmed", JSON.stringify(facts?.reviewed));
    });
    await step("confirm-skills", async () => {
      await page.getByRole("button", { name: "Remove Testing Library" }).click();
      await page.getByRole("button", { name: "Confirm", exact: true }).click();
      await expect(page.getByText("2 of 2 confirmed")).toBeVisible();
      const facts = profile();
      const names = facts?.skills.items.map((s) => s.name);
      check("skills saved without the removed one", names?.join() === "React,TypeScript,Accessibility,GraphQL", names?.join());
      check("languages saved", facts?.skills.languages.length === 2, JSON.stringify(facts?.skills.languages));
      check("skills confirmed", facts?.reviewed.skills.state === "confirmed");
    });
    await step("other-cvs", async () => {
      await page.getByRole("button", { name: "Next: other CVs" }).click();
      await expect(page.locator("main h1")).toHaveText("Do you have other CVs?");
      await page.getByRole("button", { name: "Add this CV" }).click();
      await expect(page.getByText("Choose the PDF first.")).toBeVisible();
      const buffer = Buffer.concat([readFileSync(fixture("one-column")), Buffer.from("\n% ai\n")]);
      await picker().setInputFiles({ name: "Mona AI.pdf", mimeType: "application/pdf", buffer });
      const titles = page.getByRole("textbox", { name: "Job titles this CV is for" });
      await titles.fill("AI Engineer");
      await titles.press("Enter");
      await titles.fill("LLM");
      await page.getByRole("button", { name: "Add this CV" }).click();
      await expect(page.getByRole("list", { name: "Added CVs" })).toContainText("Sent for AI Engineer, LLM");
      const rows = query(app.home, "SELECT original_name, titles, is_default FROM resume_files ORDER BY added_at");
      check("the second CV has its titles, and the first stays the default", JSON.stringify(rows.map((r) => [r.original_name, r.titles, r.is_default])) === JSON.stringify([["one-column.pdf", "[]", 1], ["Mona AI.pdf", '["AI Engineer","LLM"]', 0]]), JSON.stringify(rows));
    });
    await step("choose-sites", async () => {
      const on = () => query(app.home, "SELECT id FROM sites WHERE enabled = 1 ORDER BY id").map((r) => r.id).join();
      await page.getByRole("button", { name: "Next: choose your job sites" }).click();
      await expect(page.locator("main h1")).toHaveText("Choose your job sites");
      await expect(page.getByRole("checkbox")).toHaveCount(6);
      await expect(page.getByRole("checkbox", { checked: true })).toHaveCount(0);
      check("no site is on before the user picks one", on() === "", on());
      await page.getByRole("button", { name: "Save and go on" }).click();
      await expect(page.getByText("Tick at least one site")).toBeVisible();
      await page.getByRole("checkbox", { name: "LinkedIn" }).check();
      await page.getByRole("checkbox", { name: "Wuzzuf" }).check();
      await expect(page.getByText("Add this job site to Shukatsu: https://")).toBeVisible();
      await page.getByRole("button", { name: "Save and go on" }).click();
      await expect(page.locator("main h1")).toHaveText("Set up your AI");
      check("exactly the picked sites are on", on() === "linkedin,wuzzuf", on());
    });
    await step("set-up-your-ai", async () => {
      await expect(page.getByText("claude plugin install shukatsu@shukatsu").first()).toBeVisible();
      await expect(page.getByText(`claude --add-dir ${tilde(app.home)}`, { exact: false })).toBeVisible();
      const here = page.getByRole("region", { name: "Here or in chat" });
      for (const [name, href] of [["Profile", "/profile"], ["Rules", "/rules"], ["Sites", "/sites"]])
        await expect(here.getByRole("link", { name })).toHaveAttribute("href", href);
      await page.locator("main").getByRole("link", { name: "Go to Today" }).click();
      await expect(page.locator("main h1")).toHaveText("Today");
      await page.goto(`${app.origin}/`);
      await expect(page).toHaveURL(`${app.origin}/today`);
    });
  },

  async profile({ page, app, step, check }) {
    const facts = () => JSON.parse(query(app.home, "SELECT facts FROM profile WHERE id = 1")[0]?.facts ?? "null");
    const section = (name) => page.getByRole("region", { name, exact: true });
    const edit = (name) => page.getByRole("button", { name: `Edit ${name}` }).click();
    const save = async (name, title) => {
      await page.getByRole("button", { name: `Save ${name}` }).click();
      await expect(section(title).getByText("Saved and confirmed.")).toBeVisible();
    };
    await step("empty", async () => {
      await launchPage(page, app);
      await skipOnboarding(page);
      await goTo(page, "Profile");
      await expect(page.getByText("0 of 7 sections confirmed")).toBeVisible();
      await expect(section("Contact").getByText("Not confirmed yet")).toBeVisible();
    });
    await step("contact-refused", async () => {
      await edit("contact");
      const contact = section("Contact");
      await contact.getByLabel("Full name").fill("Mona Ali");
      await contact.getByLabel("Email").fill("mona at example");
      await contact.getByLabel("Phone").fill("0100 000 0001");
      await page.getByRole("button", { name: "Save contact" }).click();
      await expect(contact.getByText("Enter an email address like name@example.com.")).toBeVisible();
      await expect(contact.getByText("Start with + and the country code")).toBeVisible();
      await expect(contact.getByLabel("Email")).toBeFocused();
      check("nothing saved", facts() === null, JSON.stringify(facts()));
    });
    await step("contact-saved", async () => {
      const contact = section("Contact");
      await contact.getByLabel("Email").fill("mona.ali@example.com");
      await contact.getByLabel("Phone").fill("+20 100 000 0001");
      await contact.getByLabel("City").fill("القاهرة");
      await contact.getByLabel("Country", { exact: true }).selectOption({ label: "Egypt" });
      const nationalities = contact.getByRole("combobox", { name: "Nationalities" });
      await nationalities.fill("Egypt");
      await nationalities.press("Enter");
      await save("contact", "Contact");
      await expect(contact.locator('bdi[lang="ar"]', { hasText: "القاهرة" })).toBeVisible();
      const { identity, reviewed } = facts();
      check("stored as typed", identity.phone.value === "+201000000001" && identity.country.value === "EG" && identity.nationalities.value.join() === "EG", JSON.stringify(identity));
      check("identity confirmed", reviewed.identity.state === "confirmed", JSON.stringify(reviewed.identity));
    });
    await step("personal-details-form", async () => {
      await edit("personal details");
      const detail = (name) => section("Personal details").getByRole("group", { name });
      await expect(page.getByRole("radio", { name: "Ask me when a form needs it", checked: true })).toHaveCount(4);
      await detail("Date of birth").getByLabel("Give this answer").check();
      await detail("Date of birth").getByLabel("Date of birth").fill("1994-05-17");
      await detail("Gender").getByLabel("Never give this").check();
    });
    await step("personal-details-saved", async () => {
      await save("personal details", "Personal details");
      await expect(section("Personal details").getByText("17 May 1994")).toBeVisible();
      await expect(section("Personal details").getByText("Never given")).toBeVisible();
      const { identity } = facts();
      check("given, refused and left to ask", identity.dateOfBirth.value === "1994-05-17" && identity.gender.state === "declined" && identity.maritalStatus.state === "unanswered", JSON.stringify(identity));
      check("contact kept", identity.email.value === "mona.ali@example.com" && identity.city.value === "القاهرة", JSON.stringify(identity));
    });
    await step("work-rights-and-availability", async () => {
      await edit("work rights");
      const countries = section("Work rights").getByRole("combobox", { name: "Countries where you can work without a visa" });
      await countries.fill("Egypt");
      await section("Work rights").getByLabel("Yes, if the visa is handled").check();
      await save("work rights", "Work rights");
      await edit("availability");
      await section("Availability").getByLabel("After a notice period").check();
      await section("Availability").getByLabel("Notice, in days").fill("30");
      await section("Availability").getByLabel("Current employer").fill("Nilewave Labs");
      await save("availability", "Availability");
      await expect(section("Availability").getByText("After 30 days of notice")).toBeVisible();
      const { workRights, availability } = facts();
      check("work rights stored", workRights.authorisedIn.join() === "EG" && workRights.relocation === "yes_if_visa_handled", JSON.stringify(workRights));
      check("notice stored", availability.start.value?.noticeDays === 30, JSON.stringify(availability));
    });
    await step("skills-form", async () => {
      await edit("skills");
      const skills = section("Skills");
      await skills.getByLabel("Total years of experience").fill("7");
      for (const [name, years] of [["React", "6"], ["TypeScript", "5.5"], ["PHP", ""]]) {
        await skills.getByLabel("Add a skill").fill(name);
        await skills.getByRole("button", { name: "Add skill" }).click();
        await skills.getByRole("textbox", { name: `Years of ${name}` }).fill(years);
      }
      await skills.getByLabel("How your AI uses PHP").selectOption({ label: "Do not have" });
      await skills.getByRole("button", { name: "Add a language" }).click();
      await skills.getByLabel("Language", { exact: true }).fill("Arabic");
      await skills.getByLabel("Level").selectOption({ label: "Native" });
    });
    await step("skills-saved", async () => {
      await save("skills", "Skills");
      const { skills } = facts();
      check("years and standing stored", JSON.stringify(skills.items.map((s) => [s.name, s.standing, s.years.value ?? s.years.state])) === '[["React","core",6],["TypeScript","core",5.5],["PHP","none","unanswered"]]', JSON.stringify(skills.items));
    });
    await step("form-habits-and-references", async () => {
      await edit("form habits");
      await section("Form habits").getByLabel("Answer No to all of them").check();
      await save("form habits", "Form habits");
      await edit("references");
      const people = section("References");
      await people.getByRole("button", { name: "Add a reference" }).click();
      await people.getByLabel("Name", { exact: true }).fill("Omar Saleh");
      await people.getByRole("textbox", { name: "Email", exact: true }).fill("omar@example.com");
      await save("references", "References");
      const { formHabits, references } = facts();
      check("habit stored", formHabits.complianceQuestions === "all_no", JSON.stringify(formHabits));
      check("reference stored", references[0]?.contacts[0]?.email === "omar@example.com", JSON.stringify(references));
      await expect(page.getByText("6 of 7 sections confirmed")).toBeVisible();
    });
    await step("stale-page-keeps-both-changes", async () => {
      await edit("contact");
      await section("Contact").getByLabel("Headline").fill("Senior Frontend Engineer");
      const read = await app.mcp.call("get_profile", { parts: ["identity"] });
      const { revision, parts } = read.result;
      const ai = await app.mcp.call("save_profile", {
        baseRevision: revision,
        sections: [{ section: "identity", value: { ...parts[0].value, summary: { state: "answered", value: "Seven years of product UI." } } }],
        confirm: [],
      });
      check("the AI saved a summary meanwhile", ai?.result?.kind === "saved", JSON.stringify(ai));
      await page.getByRole("button", { name: "Save contact" }).click();
      await expect(section("Contact").getByRole("alert")).toContainText("Your profile changed somewhere else");
      check("nothing written over the AI's", facts().identity.headline.state === "unanswered", JSON.stringify(facts().identity.headline));
      await expect(section("Contact").getByLabel("Summary")).toHaveValue("Seven years of product UI.");
      await save("contact", "Contact");
      const { identity } = facts();
      check("both changes are in", identity.headline.value === "Senior Frontend Engineer" && identity.summary.value === "Seven years of product UI.", JSON.stringify(identity));
    });
    await step("work-history-is-read-only", async () => {
      const history = section("Work history");
      await expect(history.getByRole("button", { name: /Edit/ })).toHaveCount(0);
      await expect(history.getByText("Update my work history in Shukatsu")).toBeVisible();
    });
  },

  async "first-rules"({ page, app, step, check }) {
    const versions = () => query(app.home, "SELECT version, source, change_kind, rules FROM rules_versions ORDER BY version");
    const section = (name) => page.getByRole("region", { name, exact: true });
    const save = () => section("Save").getByRole("button", { name: "Save my rules" });
    const left = () => section("Save").getByRole("list", { name: "Still to answer" }).getByRole("button");
    const keep = (name) => page.getByRole("button", { name: `Keep ${name}` }).click();
    await step("nothing-chosen-for-the-user", async () => {
      await launchPage(page, app);
      await skipOnboarding(page);
      await goTo(page, "Rules");
      await expect(left()).toHaveText(["Titles", "Job types", "Places and work modes", "Pay floors", "Apply mode", "Writing"]);
      await expect(save()).toBeDisabled();
      await expect(page.getByRole("radio", { checked: true })).toHaveCount(0);
    });
    await step("an-empty-answer-is-refused", async () => {
      await keep("titles");
      await expect(section("Titles").getByRole("alert")).toContainText("Add at least one job title.");
    });
    await step("answer-each-section", async () => {
      await section("Titles").getByRole("textbox", { name: "Job titles you want" }).fill("Frontend Engineer");
      await keep("titles");
      await section("Job types").getByLabel("Full-time").check();
      await keep("job types");
      const places = section("Places and work modes");
      await places.getByLabel("From anywhere").check();
      await places.getByLabel("Skip them").check();
      await places.getByRole("combobox", { name: "Country", exact: true }).fill("Egypt");
      await keep("places and work modes");
      await expect(places.getByText("Egypt (EG): hybrid")).toBeVisible();
      await section("Pay floors").getByLabel("Currency").fill("USD");
      await section("Pay floors").getByLabel("Floor", { exact: true }).fill("4000");
      await page.getByRole("button", { name: "Add floor" }).click();
      await section("Pay floors").getByLabel("Ask me").check();
      await section("Pay floors").getByLabel("Leave it blank").check();
      await keep("pay floors");
      await page.getByRole("radio", { name: "Submit when every rule matches (recommended)" }).check();
      await section("Writing").getByRole("group", { name: "Cover letters" }).getByLabel("Always").check();
      await section("Writing").getByRole("group", { name: "Essay answers" }).getByLabel("Never").check();
      await expect(section("Save").getByText("Every question is answered.")).toBeVisible();
      check("nothing stored before the save", versions().length === 0, `${versions().length} versions`);
    });
    await step("save-once", async () => {
      await save().click();
      await expect(visibleText(page, "version 1")).toBeVisible();
      const [first, ...more] = versions();
      check("one version, from the app", more.length === 0 && first.source === "app" && first.change_kind === "first", JSON.stringify(versions().map((v) => [v.version, v.source, v.change_kind])));
      const rules = JSON.parse(first.rules);
      check("every answer is in it", rules.targets.titles[0].name === "Frontend Engineer" && rules.places.inPerson[0].country === "EG" && rules.pay.floors[0].floor === 4000 && rules.applyMode === "submit_when_rules_match" && rules.writing.essayAnswers === "never", first.rules);
      const claimed = await app.mcp.call("claim_application", { origin: { kind: "elsewhere" }, job: seen("Lumen Grid", "Frontend Engineer", "https://jobs.example/lumen/1"), resolvedAsks: [] });
      check("the gate runs on them", claimed?.result?.kind === "claimed", JSON.stringify(claimed));
    });
  },

  async rules({ page, app, step, check }) {
    const versions = () => query(app.home, "SELECT version, source, note, change_kind, rules FROM rules_versions ORDER BY version");
    const latest = () => JSON.parse(versions().at(-1).rules);
    const rules = sampleRules({
      targets: { titles: [{ name: "Frontend Engineer", wordings: [], searchAlone: true }, { name: "مهندس واجهات أمامية", wordings: [], searchAlone: true }], employmentTypes: ["full_time"], yearsAsk: { kind: "apply_anyway" }, otherRoleAtCompany: "ask" },
      avoid: { titles: [], fields: [], keywords: [], companies: [{ name: "Cedar Analytics", status: { kind: "never" }, note: "", addedOn: "2026-12-01" }] },
      places: { remote: { kind: "anywhere" }, inPerson: [], residencyLocked: "ask" },
      pay: { floors: [{ currency: "AED", period: "month", scope: { kind: "any" }, floor: 15000, ask: 18000 }], belowFloor: "skip", optionalSalaryFields: "leave_blank", currentSalary: { state: "unanswered" } },
      stack: { wanted: ["React"], refused: ["Java"] },
      languages: { kind: "only", languages: ["en", "ar"] },
    });
    await step("empty", async () => {
      await launchPage(page, app);
      await skipOnboarding(page);
      await goTo(page, "Rules");
      await expect(page.getByRole("button", { name: "Save my rules" })).toBeDisabled();
    });
    await step("rules-from-the-ai", async () => {
      const saved = await app.mcp.call("save_rules", firstRulesInput(rules));
      check("AI saved version 1", saved?.result?.version === 1, JSON.stringify(saved));
      await page.reload();
      await expect(visibleText(page, "version 1")).toBeVisible();
      await expect(page.locator("main bdi", { hasText: "مهندس واجهات أمامية" }).first()).toBeVisible();
      await expect(page.getByText(/By your AI, after you said/)).toBeVisible();
    });
    await step("edit-titles", async () => {
      await page.getByRole("button", { name: "Edit titles" }).click();
      const titles = page.getByRole("textbox", { name: "Job titles you want" });
      await titles.fill("React Engineer");
      await titles.press("Enter");
      await page.getByRole("button", { name: "Save titles" }).click();
      await expect(page.getByText("Saved as rules version 2.")).toBeVisible();
      const [, v2] = versions();
      check("version 2 from the app", v2?.source === "app" && v2?.note === "Changed in the app", JSON.stringify(v2));
      check("the new title is stored, the old ones kept", latest().targets.titles.map((t) => t.name).join() === "Frontend Engineer,مهندس واجهات أمامية,React Engineer");
    });
    await step("edit-avoid-list", async () => {
      await page.getByRole("button", { name: "Edit avoid list" }).click();
      const avoidList = page.getByRole("region", { name: "Avoid list" });
      const fields = avoidList.getByRole("textbox", { name: "Avoided fields and industries" });
      await fields.fill("casino");
      await fields.press("Enter");
      await page.getByRole("button", { name: "Remove Cedar Analytics" }).click();
      await avoidList.getByLabel("Company", { exact: true }).fill("Harbor Labs");
      await avoidList.getByLabel("Status").selectOption("former_employer");
      await page.getByRole("button", { name: "Add company" }).click();
      await page.getByRole("button", { name: "Save avoid list" }).click();
      await expect(page.getByText("Saved as rules version 3.")).toBeVisible();
      const avoid = latest().avoid;
      check("casino avoided", avoid.fields.map((f) => f.text).join() === "casino", JSON.stringify(avoid.fields));
      check("companies replaced", JSON.stringify(avoid.companies.map((c) => [c.name, c.status.kind])) === '[["Harbor Labs","former_employer"]]', JSON.stringify(avoid.companies));
    });
    await step("check-a-posting", async () => {
      const checker = page.getByRole("region", { name: "Check a posting" });
      await checker.getByLabel("Posting text").fill("A fintech whose partners include an online casino.");
      await expect(checker.getByText("This posting would be blocked by: casino")).toBeVisible();
      await checker.getByLabel("Company", { exact: true }).fill("Harbor Labs");
      await expect(checker.getByText("This posting would be blocked by: Harbor Labs, casino")).toBeVisible();
      await checker.getByLabel("Company", { exact: true }).fill("Alphabet");
      await checker.getByLabel("Posting text").fill("Alphabet builds search.");
      await expect(checker.getByText("Nothing on your avoid list blocks this posting.")).toBeVisible();
      check("the check saved nothing", versions().length === 3, `${versions().length} versions`);
    });
    await step("apply-mode", async () => {
      await expect(page.getByRole("radio", { name: /\(recommended\)/ })).toHaveCount(1);
      await page.getByRole("radio", { name: "Submit when every rule matches (recommended)" }).check();
      await expect(page.getByText("Saved as rules version 4.")).toBeVisible();
      check("apply mode stored", latest().applyMode === "submit_when_rules_match", latest().applyMode);
    });
    await step("history", async () => {
      const history = page.getByRole("region", { name: /History of changes/ });
      await expect(history.getByText("“casino” added to avoided fields and industries")).toBeVisible();
      await expect(history.getByText("“React Engineer” added to titles")).toBeVisible();
      await expect(history.getByText("First rules saved")).toBeVisible();
      await expect(history.getByText("Changed by you in the app")).toHaveCount(3);
    });
    await step("stale-page-does-not-overwrite", async () => {
      const ai = await app.mcp.call("save_rules", {
        base: { kind: "version", version: 4 },
        changes: [{ change: "avoid_add", list: "keywords", text: "unpaid", note: "" }],
        userSaid: "Never apply to unpaid roles.",
      });
      check("AI saved version 5", ai?.result?.version === 5, JSON.stringify(ai));
      await page.getByRole("button", { name: "Edit titles" }).click();
      await page.getByRole("button", { name: "Remove React Engineer" }).click();
      await page.getByRole("button", { name: "Save titles" }).click();
      await expect(page.getByRole("alert")).toContainText("Your rules changed somewhere else");
      check("no version written over the AI's", versions().length === 5, `${versions().length} versions`);
      await expect(visibleText(page, "version 5")).toBeVisible();
    });
  },

  async answers({ page, app, step, check, evidence }) {
    const rows = () => query(app.home, "SELECT id, question, answer FROM answers ORDER BY created_at, id");
    const save = async (question, answer) => {
      const out = await app.mcp.call("save_answer", { question, answer, onExisting: { kind: "fail" } });
      if (out?.result?.kind !== "saved") throw new Error(`save_answer: ${JSON.stringify(out)}`);
    };
    await step("empty", async () => {
      await launchPage(page, app);
      await skipOnboarding(page);
      await goTo(page, "Answers");
      await expect(page.getByRole("heading", { name: "No saved answers yet" })).toBeVisible();
      await expect(page.getByText("are never saved, here or anywhere else")).toBeVisible();
    });
    await step("answers-from-the-ai", async () => {
      await save("Why do you want to leave your current role?", { kind: "long_text", text: "A larger engineering team to learn from." });
      await save("How many people have you managed directly?", { kind: "number", value: 3 });
      await save("ما هي مدة الإشعار المطلوبة؟", { kind: "single_choice", option: "شهر واحد" });
      await page.reload();
      await expect(page.getByText("3 saved answers")).toBeVisible();
      await expect(page.locator("main bdi", { hasText: "شهر واحد" })).toBeVisible();
    });
    await step("search", async () => {
      await page.getByLabel("Search questions and answers").fill("managed");
      await expect(page.locator("main article")).toHaveCount(1);
      await page.getByLabel("Search questions and answers").fill("");
      await expect(page.locator("main article")).toHaveCount(3);
    });
    await step("replace", async () => {
      const before = rows().find((r) => r.question.startsWith("How many"));
      await page.getByRole("button", { name: "Replace the answer to How many people have you managed directly?" }).click();
      await page.getByLabel("New answer").fill("5");
      await page.getByRole("button", { name: "Save answer" }).click();
      await expect(page.getByRole("article", { name: "How many people have you managed directly?" }).getByText("5", { exact: true })).toBeVisible();
      const after = rows().find((r) => r.question.startsWith("How many"));
      check("same row, new value", after.id === before.id && JSON.parse(after.answer).value === 5, JSON.stringify(after));
    });
    await step("writing-marks", async () => {
      const question = "Why do you want to leave your current role?";
      const stored = () => JSON.parse(rows().find((r) => r.question === question).answer).text;
      const before = stored();
      await page.getByRole("button", { name: `Replace the answer to ${question}` }).click();
      const field = page.getByLabel("New answer");
      await field.fill("I am a passionate engineer who leveraged Redis!");
      const status = page.getByRole("status").filter({ hasText: "of 99 words" });
      await expect(status).toHaveText(/8 of 99 words · 3 phrases to rewrite/);
      for (const rule of ["Stock trait", "Inflated verb", "Exclamation mark"])
        await expect(page.getByText(rule, { exact: true })).toBeVisible();
      await expect(page.locator("main .decoration-wavy", { hasText: "passionate" })).toBeVisible();
      await page.getByRole("button", { name: "Save answer" }).click();
      await expect(page.getByText("Rewrite what is marked below first.")).toBeVisible();
      check("a failing answer is not saved", stored() === before, stored());
      await page.screenshot({ path: join(evidence, "writing-marks-flagged.png"), fullPage: true });
      await field.fill("A larger team that ships payment code every week.");
      await expect(status).toHaveText("9 of 99 words");
      await page.getByRole("button", { name: "Save answer" }).click();
      await expect(page.getByRole("article", { name: question }).getByText("ships payment code every week")).toBeVisible();
      let after = stored();
      for (let i = 0; i < 20 && after !== "A larger team that ships payment code every week."; i++) {
        await sleep(250);
        after = stored();
      }
      check("the rewrite is saved", after === "A larger team that ships payment code every week.", JSON.stringify(rows()));
    });
    await step("delete-then-undo", async () => {
      await page.getByRole("button", { name: "Delete the answer to How many people have you managed directly?" }).click();
      await expect(page.getByText("Deleted the answer to")).toBeVisible();
      check("deleted from the database", rows().length === 2, JSON.stringify(rows().map((r) => r.question)));
      await page.getByRole("button", { name: "Undo" }).click();
      await expect(page.getByText("3 saved answers")).toBeVisible();
      check("saved again", rows().length === 3);
    });
    await step("delete-for-good", async () => {
      await page.getByRole("button", { name: "Delete the answer to Why do you want to leave your current role?" }).click();
      await expect(page.getByText("Deleted the answer to")).toBeVisible();
      await expect(page.getByText("Deleted the answer to")).toBeHidden({ timeout: 9000 });
      check("two answers left", rows().length === 2, JSON.stringify(rows().map((r) => r.question)));
      await expect(page.getByText("2 saved answers")).toBeVisible();
    });
    const tools = "Which AI tools do you use at work?";
    const wording = "Name the AI tools you use at work";
    const worked = "Have you used an AI coding assistant?";
    const stored = (question) => rows().find((r) => r.question === question);
    const call = async (input) => {
      const out = await app.mcp.call("save_answer", input);
      if (out?.result?.kind !== "saved") throw new Error(`save_answer: ${JSON.stringify(out)}`);
      return out.result.answer;
    };
    await step("matched-and-worked-out", async () => {
      const original = await call({ question: tools, answer: { kind: "short_text", text: "Claude Code and Codex" } });
      await call({ question: wording, source: { kind: "same_question", answerId: original.id } });
      const facts = (quote) => [{ where: { kind: "answer", answerId: original.id }, quote }];
      const invented = await app.mcp.call("save_answer", {
        question: worked,
        answer: { kind: "yes_no", yes: true },
        source: { kind: "from_facts", facts: facts("Cursor") },
      });
      check("an invented quote is refused", invented?.error?.code === "quote_not_found", JSON.stringify(invented));
      await call({ question: worked, answer: { kind: "yes_no", yes: true }, source: { kind: "from_facts", facts: facts("Claude Code") } });
      const found = await app.mcp.call("find_answer", { question: wording, fieldKind: "short_text" });
      check("the matched wording fills", found?.result?.lookup?.kind === "exact", JSON.stringify(found));
      await page.reload();
      await expect(page.getByText("4 saved answers")).toBeVisible();
      const row = page.getByRole("article", { name: tools });
      await expect(row.getByText("Your AI matched this wording")).toBeVisible();
      await expect(page.getByRole("article", { name: worked }).getByText("Your AI worked this out from: “Claude Code”")).toBeVisible();
      await row.hover();
      await page.screenshot({ path: join(evidence, "matched-and-worked-out.png"), fullPage: true });
    });
    await step("remove-a-wording", async () => {
      await page.getByRole("button", { name: `Remove the wording ${wording}` }).click();
      await expect(page.getByText("Removed the wording")).toBeVisible();
      check("only the wording is gone", !stored(wording) && Boolean(stored(tools)), JSON.stringify(rows()));
      await page.screenshot({ path: join(evidence, "wording-removed.png"), fullPage: true });
    });
    await step("worked-out-answer-follows-its-source", async () => {
      await page.getByRole("button", { name: `Delete the answer to ${tools}` }).click();
      await expect(page.getByText("2 saved answers")).toBeVisible();
      check("the worked-out answer went with it", !stored(worked), JSON.stringify(rows().map((r) => r.question)));
    });
  },

  async cvs({ page, app, step, check, evidence }) {
    const title = "Backend Engineer";
    const saved = "Moved checkout to a queue; failed orders fell from 2% to 0.3%.";
    const reworded = "Moved checkout jobs to a queue, and failed orders fell to 0.3%.";
    const cvRows = () => query(app.home, "SELECT id, status, approved_at, file FROM cv_variants");
    const row = page.getByRole("article", { name: title });
    let cv;
    await step("empty", async () => {
      await launchPage(page, app);
      await skipOnboarding(page);
      await goTo(page, "CVs");
      await expect(page.getByRole("heading", { name: "No CVs yet" })).toBeVisible();
    });
    await step("draft-from-the-ai", async () => {
      const { profile, drafted } = await draftCv(app.mcp, { title, saved, reworded });
      check("the AI saved the profile", profile?.result?.kind === "saved", JSON.stringify(profile));
      check("make_cv drafted a CV (it prints with the user's Chrome)", drafted?.result?.kind === "drafted", JSON.stringify(drafted));
      cv = drafted.result.cv;
      const [stored] = cvRows();
      check("stored as a draft", stored?.status === "draft" && stored.approved_at === null, JSON.stringify(stored));
      check("its PDF is in cvs/ and 0600", mode(join(app.home, "cvs", stored.file)) === "600", stored.file);
      await page.reload();
      await expect(row.getByText("Draft, waiting for your review")).toBeVisible();
      await expect(page.getByText("1 to review")).toBeVisible();
    });
    await step("facts-it-prints", async () => {
      await row.getByText("Prints 3 facts from your profile").click();
      await expect(row.getByText(reworded)).toBeVisible();
      await expect(row.getByText("Reworded by your AI. Your profile says:")).toContainText(saved);
      await expect(row.getByText("Led a team of four engineers.")).toBeVisible();
      for (const section of ["Profile · about you", "Profile · work history", "Profile · education", "Profile · skills"])
        await expect(row.getByText(section).first()).toBeVisible();
    });
    await step("preview", async (shot) => {
      const refused = await page.evaluate(async (id) => (await fetch(`/api/cvs/${id}/pdf`)).status, cv.id);
      check("the PDF route refuses a request without the key", refused === 401, `${refused}`);
      await row.getByRole("button", { name: "Preview" }).click();
      const dialog = page.getByRole("dialog", { name: `Preview · ${title}` });
      const frame = dialog.locator("iframe");
      await expect(frame).toHaveAttribute("src", /^blob:/);
      const head = await frame.evaluate(async (f) => (await (await fetch(f.src)).text()).slice(0, 5));
      check("the preview holds the CV's PDF, fetched with the key", head === "%PDF-", head);
      await sleep(1500);
      await page.screenshot({ path: shot });
    }, { own: true });
    await step("approve", async () => {
      const dialog = page.getByRole("dialog", { name: `Preview · ${title}` });
      await dialog.getByRole("button", { name: "Approve" }).click();
      await expect(dialog).toBeHidden();
      await expect(row.getByText("Approved", { exact: true })).toBeVisible();
      await expect(row.getByText("your AI can now send it with applications")).toBeVisible();
      await expect(row.getByRole("button", { name: "Approve" })).toHaveCount(0);
      const [stored] = cvRows();
      check("approved in the database", stored?.status === "approved" && Boolean(stored.approved_at), JSON.stringify(stored));
      const parts = (await app.mcp.call("get_profile", { parts: ["cvVariants"] })).result.parts;
      const seenByAi = parts.find((p) => p.part === "cvVariants").cvVariants[0];
      check("the AI now sees it approved, so it may send it", seenByAi.review.state === "approved", JSON.stringify(seenByAi.review));
    });
    await step("open-app-lands-on-the-cv", async () => {
      await launchPage(page, app, `cv:${cv.id}`);
      await expect(page).toHaveURL(`${app.origin}/cvs?cv=${cv.id}`);
      await expect(row.getByText(reworded)).toBeVisible();
      await page.screenshot({ path: join(evidence, "cvs-approved-view.png"), fullPage: true });
    });
    await step("uploaded-files", async () => {
      await keepResumes(app.mcp, join(evidence, "uploads"));
      await launchPage(page, app, "today");
      await goTo(page, "CVs");
      const files = page.getByRole("region", { name: "Résumé files" });
      const file = (label) => files.getByRole("article", { name: label, exact: true });
      await expect(files.getByRole("article")).toHaveCount(5);
      await expect(file("AI").getByRole("listitem")).toHaveText(["AI", "Machine Learning"]);
      await expect(file("AI").getByText("Mona-Ali-AI.pdf")).toBeVisible();
      await expect(file("Frontend").getByText("Default, also sent when no title matches")).toBeVisible();
      await expect(file("السيرة الذاتية").getByRole("listitem")).toHaveText(["مهندس بيانات", "Data Engineer", "LLM"]);
      await expect(file("AI").getByText("“LLM” jobs get the résumé")).toBeVisible();
      await expect(file("Old one").getByText("Never sent")).toBeVisible();
      await expect(row.getByText("Approved", { exact: true })).toBeVisible();
    });
    await step("the-round-sends-what-the-page-says", async () => {
      const titles = ["AI Engineer", "LLM Engineer", "Data Engineer", "Backend Engineer", "Product Designer"];
      const rules = sampleRules({
        targets: { titles: titles.map((name) => ({ name, wordings: [], searchAlone: true })), employmentTypes: ["full_time"], yearsAsk: { kind: "apply_anyway" }, otherRoleAtCompany: "ask" },
        places: { remote: { kind: "anywhere" }, inPerson: [], residencyLocked: "ask" },
      });
      const saved = await app.mcp.call("save_rules", firstRulesInput(rules, "Remote anywhere."));
      check("rules saved", saved?.result?.version === 1, JSON.stringify(saved));
      const sent = {};
      // The claim names the stored file, whose name is cut at 100 characters; the page shows the uploaded one.
      const asUploaded = (name = "") => (LONG_NAME.startsWith(name.replace(/\.pdf$/, "")) ? LONG_NAME : name);
      for (const [i, name] of titles.entries())
        sent[name] = asUploaded((await claim(app.mcp, { kind: "elsewhere" }, `Example ${i}`, name, `https://jobs.example/cv/${i}`)).resume?.name);
      const [built] = cvRows();
      const expected = {
        "AI Engineer": "Mona-Ali-AI.pdf",
        "LLM Engineer": LONG_NAME,
        "Data Engineer": LONG_NAME,
        "Backend Engineer": built.file,
        "Product Designer": "Mona-Ali-Frontend.pdf",
      };
      check("each claim names the CV the page shows for its title", JSON.stringify(sent) === JSON.stringify(expected), JSON.stringify(sent));
    });
  },

  async sites({ page, app, step, check }) {
    const site = page.locator("main details");
    const named = (name) => site.filter({ has: page.locator("summary", { hasText: name }) });
    await step("built-in-sites", async () => {
      await launchPage(page, app);
      await skipOnboarding(page);
      await goTo(page, "Sites");
      for (const name of ["LinkedIn", "Indeed", "Wuzzuf", "Naukrigulf", "Tanqeeb", "Bayt"])
        await expect(named(name).locator("summary")).toContainText("Guide approved");
      await named("LinkedIn").locator("summary").click();
      await expect(named("LinkedIn").getByText("https://www.linkedin.com/jobs/search/?keywords=", { exact: false })).toBeVisible();
      await expect(named("LinkedIn").getByText("https://www.linkedin.com/jobs/view/4012345678/").first()).toBeVisible();
      const [{ n }] = query(app.home, "SELECT count(*) AS n FROM sites WHERE origin = 'builtin'");
      check("six built-in sites stored", n === 6, `${n}`);
      await expect(page.locator("main summary", { hasText: "off for rounds" })).toHaveCount(6);
    });
    await step("choose-the-first-sites", async () => {
      const choose = page.getByRole("region", { name: "Choose your sites" });
      await expect(choose.getByText("Rounds have nothing to search until you tick a site.")).toBeVisible();
      await choose.getByRole("checkbox", { name: "LinkedIn" }).check();
      await choose.getByRole("checkbox", { name: "Bayt" }).check();
      await choose.getByRole("button", { name: "Save my sites" }).click();
      await expect(choose).toHaveCount(0);
      const on = query(app.home, "SELECT id FROM sites WHERE enabled = 1 ORDER BY id").map((r) => r.id).join();
      check("exactly the picked sites are on", on === "bayt,linkedin", on);
    });
    let siteId;
    await step("guide-waiting-for-review", async () => {
      const saved = await app.mcp.call("save_site_guide", {
        site: { kind: "new", name: "Gulf Talent Board", homeUrl: "https://board.jobs.example/" },
        origin: "researched",
        content: exampleGuide(),
      });
      check("AI saved a guide, waiting for review", saved?.result?.review === "needs_review", JSON.stringify(saved));
      siteId = saved.result.siteId;
      await page.reload();
      const gulf = named("Gulf Talent Board");
      await expect(gulf.locator("summary")).toContainText("Ready for your review");
      await expect(page.getByText("1 need you")).toBeVisible();
      await expect(gulf.getByText("First guide for this site")).toBeVisible();
      await expect(gulf.getByRole("link", { name: /Searching for jobs/ })).toHaveAttribute("target", "_blank");
      await expect(gulf.getByText("https://board.jobs.example/jobs/314?ref=search")).toBeVisible();
    });
    await step("changed-guide-shows-its-changes", async () => {
      const again = await app.mcp.call("save_site_guide", {
        site: { kind: "existing", siteId },
        origin: "researched",
        content: exampleGuide({
          pagination: "25 results a page.",
          userSteps: ["sign_in", "captcha"],
          parameters: [
            ...exampleGuide().parameters,
            { name: "page", does: "Page number.", example: "page=2", works: "yes", lastVerified: "2026-12-20" },
          ],
        }),
      });
      check("AI saved version 2", again?.result?.version === 2, JSON.stringify(again));
      await page.reload();
      const gulf = named("Gulf Talent Board");
      await expect(gulf.getByText("What changed in version")).toBeVisible();
      for (const line of ["Parameter “page” added", "Paging notes changed", "Steps left to you: now sign in and CAPTCHA"])
        await expect(gulf.getByText(line)).toBeVisible();
    });
    await step("approve", async () => {
      await page.getByRole("button", { name: "Approve this guide" }).click();
      await expect(named("Gulf Talent Board").locator("summary")).toContainText("Guide approved");
      await expect(page.getByText("1 need you")).toHaveCount(0);
      const rows = query(app.home, "SELECT version, review FROM site_guides WHERE site_id = ? ORDER BY version", siteId);
      check("version 2 approved, version 1 still waiting", rows[1]?.review === "approved" && rows[0]?.review === "needs_review", JSON.stringify(rows));
    });
    await step("turn-a-site-off-for-rounds", async () => {
      await named("Bayt").locator("summary").click();
      await named("Bayt").getByRole("checkbox", { name: "Search Bayt in rounds" }).uncheck();
      await expect(named("Bayt").getByText("Rounds skip this site until you turn it back on.")).toBeVisible();
      await expect(named("Bayt").locator("summary")).toContainText("off for rounds");
      const [bayt] = query(app.home, "SELECT enabled FROM sites WHERE id = 'bayt'");
      check("bayt stored as off", bayt.enabled === 0, JSON.stringify(bayt));
      await onboardRules(app.mcp);
      const round = await app.mcp.call("start_round", { sites: { kind: "all_enabled" }, lookBack: [{ siteId, days: 7 }] });
      const inRound = round.result.sites.map((s) => s.siteId);
      const left = round.result.notSearchable.map((s) => s.siteId);
      check("the approved site is searched", inRound.includes(siteId), JSON.stringify(inRound));
      check("bayt is in neither list", !inRound.includes("bayt") && !left.includes("bayt"), JSON.stringify({ inRound, left }));
    });
  },

  async rounds({ page, app, step, check }) {
    await step("empty", async () => {
      await launchPage(page, app);
      await skipOnboarding(page);
      await expect(page.getByRole("heading", { name: "No rounds yet" })).toBeVisible();
    });
    let roundId;
    let started = null;
    await step("round-in-progress", async () => {
      await onboardRules(app.mcp);
      await chooseSites(app.mcp, "linkedin", "wuzzuf");
      const round = await app.mcp.call("start_round", {
        sites: { kind: "only", siteIds: ["linkedin", "wuzzuf"] },
        lookBack: [{ siteId: "linkedin", days: 7 }, { siteId: "wuzzuf", days: 7 }],
      });
      roundId = round.result.roundId;
      started = round.result;
      check("both sites in the round", round.result.sites.length === 2, JSON.stringify(round.result.notSearchable));
      await page.reload();
      const rounds = page.getByRole("region", { name: "Rounds" });
      await expect(rounds.getByText("Round in progress")).toBeVisible();
      await expect(rounds.getByText("searching", { exact: true })).toHaveCount(2);
    });
    await step("finished-report", async () => {
      const origin = { kind: "round", roundId, siteId: "linkedin" };
      const sent = await claim(app.mcp, origin, "Lumen Grid", "Frontend Engineer", LINKEDIN_JOB("4100000001"));
      const confirmed = await app.mcp.call("confirm_application", {
        applicationId: sent.applicationId,
        outcome: { kind: "submitted", successMarker: "Your application was sent to Lumen Grid", cvSent: { kind: "site_profile" }, pagePdf: { kind: "none" }, formQuestions: [], help: ["captcha"] },
      });
      check("AI confirmed one with the site's words", confirmed?.result?.kind === "applied", JSON.stringify(confirmed));
      await claim(app.mcp, origin, "Nile Cloud", "Frontend Engineer", LINKEDIN_JOB("4100000002"));
      const twice = await app.mcp.call("claim_application", { origin, job: seen("Lumen Grid", "Frontend Engineer", LINKEDIN_JOB("4100000001")), resolvedAsks: [] });
      check("the gate blocks the same job again", twice?.result?.kind === "blocked", JSON.stringify(twice));
      await app.mcp.call("finish_site", { roundId, siteId: "linkedin", outcome: searchedWhole(started, "linkedin"), help: [] });
      const skipped = await app.mcp.call("skip_job", {
        roundId,
        siteId: "wuzzuf",
        jobs: [
          { url: WUZZUF_JOB("a1"), employer: { kind: "named", name: "Delta Works" }, title: "Sales Engineer", why: { kind: "skipped", reason: "title_mismatch", note: "" } },
          { url: WUZZUF_JOB("a2"), employer: { kind: "named", name: "Marsa Digital" }, title: "Frontend Engineer", why: { kind: "skipped", reason: "pay_mismatch", note: "" } },
        ],
      });
      check("two skips recorded", skipped?.result?.skipped === 2, JSON.stringify(skipped));
      await app.mcp.call("finish_site", { roundId, siteId: "wuzzuf", outcome: { kind: "stopped", reason: "needs_sign_in", note: "Signed out", userSaid: "Skip it" }, help: ["sign_in"] });
      const finished = await app.mcp.call("finish_round", { roundId });
      check("round finished", finished?.result?.kind === "finished", JSON.stringify(finished));
      await page.reload();
      const rounds = page.getByRole("region", { name: "Rounds" });
      await expect(rounds.getByText("Last round")).toBeVisible();
      await expect(rounds.getByText("1 of 2", { exact: false }).first()).toBeVisible();
      await expect(rounds.getByText("of 2 jobs needed you (50%)", { exact: false })).toBeVisible();
      await expect(rounds.getByRole("img", { name: "50% of jobs on LinkedIn needed your help" })).toBeVisible();
      // Skipped jobs count too: Wuzzuf claimed nothing, yet opened two.
      await expect(rounds.getByText("of 2 jobs needed you (0%)", { exact: false })).toBeVisible();
      await expect(rounds.getByText("CAPTCHA ×1")).toBeVisible();
      await expect(rounds.getByText("Stopped", { exact: true })).toBeVisible();
      await expect(rounds.getByText("Not finished: you were signed out.", { exact: false })).toBeVisible();
      await rounds.getByText("Why 2 jobs were not sent").click();
      await expect(rounds.getByText("Title outside your rules")).toBeVisible();
      await expect(rounds.getByText("Pay under your floor")).toBeVisible();
      await rounds.getByText("Why 1 job was not sent").click();
      await expect(rounds.getByText("Blocked: Already applied")).toBeVisible();
      const [round] = query(app.home, "SELECT status FROM rounds WHERE id = ?", roundId);
      const [wuzzuf] = query(app.home, "SELECT searched_through FROM sites WHERE id = 'wuzzuf'");
      check("round stored as finished", round.status === "finished", JSON.stringify(round));
      check("the stopped site's window did not move", wuzzuf.searched_through === null, JSON.stringify(wuzzuf));
    });
    await step("older-rounds-fold", async () => {
      const next = await app.mcp.call("start_round", { sites: { kind: "only", siteIds: ["linkedin"] }, lookBack: [] });
      await app.mcp.call("finish_round", { roundId: next.result.roundId });
      await page.reload();
      const rounds = page.getByRole("region", { name: "Rounds" });
      await expect(rounds.getByText("Last round")).toHaveCount(1);
      await expect(rounds.locator("details > summary", { hasText: "1 sent" })).toBeVisible();
      const [{ n }] = query(app.home, "SELECT count(*) AS n FROM rounds");
      check("two rounds stored", n === 2, `${n}`);
    });
  },

  async "rules-editors"({ page, app, step, check }) {
    const latest = () => JSON.parse(query(app.home, "SELECT rules FROM rules_versions ORDER BY version DESC LIMIT 1")[0].rules);
    const history = page.getByRole("region", { name: /History of changes/ });
    await step("sections-from-the-ai", async () => {
      await launchPage(page, app);
      await skipOnboarding(page);
      await onboardRules(app.mcp);
      await goTo(page, "Rules");
      await expect(page.getByText("Apply anyway, whatever the posting asks.")).toBeVisible();
      await expect(page.getByText("Any language.")).toBeVisible();
      await expect(page.getByRole("region", { name: "Stack" }).getByText("None.")).toHaveCount(2);
    });
    await step("years-asked", async () => {
      await page.getByRole("button", { name: "Edit years asked" }).click();
      await page.getByLabel("Skip it when it asks for over a number of years").check();
      await page.getByRole("button", { name: "Save years asked" }).click();
      await expect(page.getByText("Enter a whole number of years from 1 to 40.")).toBeVisible();
      await page.getByLabel("Most years a posting may ask for").fill("8");
      await page.getByRole("button", { name: "Save years asked" }).click();
      await expect(page.getByText("Saved as rules version 2.")).toBeVisible();
      await expect(page.getByText("Skip a posting that asks for over 8 years.")).toBeVisible();
      await expect(history.getByText("Jobs asking for over 8 years: skip")).toBeVisible();
      check("stored as skip above 8", JSON.stringify(latest().targets.yearsAsk) === '{"kind":"skip_above","years":8}', JSON.stringify(latest().targets.yearsAsk));
    });
    await step("stack", async () => {
      await page.getByRole("button", { name: "Edit stack" }).click();
      for (const [list, value] of [["Wanted stacks", "React"], ["Refused stacks", "PHP"]]) {
        const box = page.getByRole("textbox", { name: list });
        await box.fill(value);
        await box.press("Enter");
      }
      await page.getByRole("button", { name: "Save stack" }).click();
      await expect(page.getByText("Saved as rules version 3.")).toBeVisible();
      await expect(history.getByText("“React” added to wanted stacks")).toBeVisible();
      await expect(history.getByText("“PHP” added to refused stacks")).toBeVisible();
      check("stack stored", JSON.stringify(latest().stack) === '{"wanted":["React"],"refused":["PHP"]}', JSON.stringify(latest().stack));
    });
    await step("remote-places", async () => {
      await page.getByRole("button", { name: "Edit places and work modes" }).click();
      const places = page.getByRole("region", { name: "Places and work modes" });
      await places.getByLabel("Only when open to these countries").check();
      await page.getByRole("button", { name: "Save places and work modes" }).click();
      await expect(places.getByText("Add at least one country a remote job must be open to.")).toBeVisible();
      await places.getByLabel("From anywhere").check();
      const box = places.getByRole("textbox", { name: "Where to look for remote jobs" });
      for (const place of ["Latin America", "Portugal"]) {
        await box.fill(place);
        await box.press("Enter");
      }
      await page.getByRole("button", { name: "Save places and work modes" }).click();
      await expect(page.getByText("Saved as rules version 4.")).toBeVisible();
      await expect(history.getByText("Remote jobs now looked for in Latin America, Portugal")).toBeVisible();
      check("remote places stored", JSON.stringify(latest().places.remoteSearchIn) === '["Latin America","Portugal"]', JSON.stringify(latest().places));
    });
    await step("job-types", async () => {
      await page.getByRole("button", { name: "Edit job types" }).click();
      const section = page.getByRole("region", { name: "Job types" });
      await section.getByLabel("Full-time").uncheck();
      await page.getByRole("button", { name: "Save job types" }).click();
      await expect(section.getByText("Choose at least one job type.")).toBeVisible();
      await section.getByLabel("Contract").check();
      await section.getByLabel("Part-time").check();
      await page.getByRole("button", { name: "Save job types" }).click();
      await expect(page.getByText("Saved as rules version 5.")).toBeVisible();
      check("job types stored", latest().targets.employmentTypes.join() === "part_time,contract", latest().targets.employmentTypes.join());
    });
    await step("posting-language", async () => {
      await page.getByRole("button", { name: "Edit posting language" }).click();
      await page.getByLabel("Only these languages").check();
      await page.getByRole("button", { name: "Save posting language" }).click();
      await expect(page.getByText("Add at least one language, or choose any language.")).toBeVisible();
      const box = page.getByRole("textbox", { name: "Languages you work in" });
      await box.fill("Arabic");
      await box.press("Enter");
      await box.fill("en");
      await box.press("Enter");
      await page.getByRole("button", { name: "Save posting language" }).click();
      await expect(page.getByText("Saved as rules version 6.")).toBeVisible();
      await expect(page.getByRole("region", { name: "Posting language" }).getByText("Arabic (ar)")).toBeVisible();
      await expect(history.getByText("Posting languages changed to ar, en")).toBeVisible();
      check("languages stored", JSON.stringify(latest().languages) === '{"kind":"only","languages":["ar","en"]}', JSON.stringify(latest().languages));
    });
    await step("repeat-companies", async (shot) => {
      const section = page.getByRole("region", { name: "Repeat companies" });
      await expect(section.getByText("Ask me once per company in a round.")).toBeVisible();
      const verdict = async (n, title) => {
        const { result } = await app.mcp.call("claim_application", {
          origin: { kind: "elsewhere" },
          job: seen("Lumen Grid", title, `https://jobs.example/lumen/${n}`),
          resolvedAsks: [],
        });
        return result.kind === "ask" ? result.reasons.map((r) => r.code).join() : result.kind;
      };
      const before = [await verdict(1, "Frontend Engineer"), await verdict(2, "Senior Frontend Engineer")];
      check("the gate asks about another role", before.join() === "claimed,same_company_other_role", before.join());
      await page.getByRole("button", { name: "Edit repeat companies" }).click();
      await section.getByLabel("Apply without asking").check();
      await page.screenshot({ path: shot.replace(/\.png$/, "-open.png"), fullPage: true, animations: "disabled" });
      await page.getByRole("button", { name: "Save repeat companies" }).click();
      await expect(page.getByText("Saved as rules version 7.")).toBeVisible();
      await expect(section.getByText("Apply without asking.")).toBeVisible();
      await expect(history.getByText("Another role at a company you applied to: apply without asking")).toBeVisible();
      check("stored as apply", latest().targets.otherRoleAtCompany === "apply", latest().targets.otherRoleAtCompany);
      const after = [await verdict(2, "Senior Frontend Engineer"), await verdict(3, "Frontend Engineer")];
      check("the gate claims it, and still asks about the same title", after.join() === "claimed,possible_duplicate", after.join());
    });
  },
  async viewports({ page, browser, app, step, check, evidence }) {
    const dir = join(evidence, "sizes");
    mkdirSync(dir, { recursive: true });
    const findings = [];
    // A modal's backdrop covers the viewport only, so a dialog is shot at the viewport, not the full page.
    const shoot = async (label, on = page, { dialog = false } = {}) => {
      await shootEverySize(on, dir, label, findings, { full: !dialog });
      await contactSheet(browser, dir, label);
    };
    const close = async (dialog) => {
      await page.keyboard.press("Escape");
      await expect(dialog).toBeHidden();
    };
    await step("not-connected", async () => {
      const stranger = await browser.newPage();
      try {
        await stranger.goto(`${app.origin}/today`);
        await expect(stranger.getByRole("heading", { name: "This window is not connected" })).toBeVisible();
        await shoot("not-connected", stranger);
      } finally {
        await stranger.close();
      }
    });
    await step("onboarding", async () => {
      await launchPage(page, app, "onboarding");
      await shoot("onboarding-add");
      await page.getByLabel("Choose a PDF").setInputFiles(join(REPO, "apps/api/test/fixtures/cv/one-column.pdf"));
      await expect(page.locator("main h1")).toHaveText("Confirm what we read");
      await shoot("onboarding-confirm");
      await page.getByRole("button", { name: "Next: other CVs" }).click();
      await page.getByRole("button", { name: "Add this CV" }).click();
      await expect(page.getByText("Choose the PDF first.")).toBeVisible();
      await shoot("onboarding-other-cvs");
      await page.getByRole("button", { name: "Next: choose your job sites" }).click();
      await expect(page.getByRole("checkbox")).toHaveCount(6);
      await shoot("onboarding-sites");
      await page.getByRole("checkbox", { name: "LinkedIn" }).check();
      await page.getByRole("checkbox", { name: "Wuzzuf" }).check();
      await page.getByRole("button", { name: "Save and go on" }).click();
      await expect(page.locator("main h1")).toHaveText("Set up your AI");
      await shoot("onboarding-setup");
      await page.locator("main").getByRole("link", { name: "Go to Today" }).click();
      await expect(page.locator("main h1")).toHaveText("Today");
    });
    await step("first-rules", async () => {
      await expect(page.getByText("No rules yet")).toBeVisible();
      await shoot("today-setup-needed");
      await page.getByRole("link", { name: "Set your rules" }).click();
      await expect(page.getByRole("button", { name: "Save my rules" })).toBeDisabled();
      await shoot("rules-first");
      await goTo(page, "Today");
    });
    await step("data-from-the-ai", async () => {
      const { drafted } = await draftCv(app.mcp, {
        title: "Backend Engineer",
        saved: "Moved checkout to a queue; failed orders fell from 2% to 0.3%.",
        reworded: "Moved checkout jobs to a queue, and failed orders fell to 0.3%.",
      });
      check("a CV draft to review", drafted?.result?.kind === "drafted", JSON.stringify(drafted));
      await keepResumes(app.mcp, join(evidence, "uploads"));
      await onboardRules(app.mcp);
      const now = Date.now();
      await saveJob(app.mcp, "Nile Cloud", "React Developer", "https://jobs.example/nile/1", {
        deadline: { kind: "due", at: new Date(now + 3 * DAY).toISOString(), what: "Take-home test" },
      });
      await saveJob(app.mcp, "شركة الواحة", "مطور واجهات أمامية", "https://jobs.example/waha/1", {
        deadline: { kind: "due", at: new Date(now + 6 * DAY).toISOString(), what: "Interview call" },
      });
      await saveJob(
        app.mcp,
        "Hexa Systems International Holding",
        "Senior Staff Frontend Platform Engineer, Design Systems and Accessibility",
        "https://jobs.example/hexa/a-very-long-posting-path-that-should-wrap-and-never-push-the-page-sideways/1",
      );
      await saveJob(app.mcp, "Orchard Labs", "Platform Engineer", "https://jobs.example/orchard/1", { appliedOn: "2025-11-03" });
      await saveJob(app.mcp, "Tidal Works", "Data Engineer", "https://jobs.example/tidal/1", { appliedOn: "2026-03-14" });
      const first = await app.mcp.call("start_round", {
        sites: { kind: "only", siteIds: ["linkedin", "wuzzuf"] },
        lookBack: [{ siteId: "linkedin", days: 7 }, { siteId: "wuzzuf", days: 7 }],
      });
      const roundId = first.result.roundId;
      const origin = { kind: "round", roundId, siteId: "linkedin" };
      const sent = await claim(app.mcp, origin, "Lumen Grid", "Frontend Engineer", LINKEDIN_JOB("4100000001"));
      await app.mcp.call("confirm_application", {
        applicationId: sent.applicationId,
        outcome: { kind: "submitted", successMarker: "Your application was sent", cvSent: { kind: "site_profile" }, pagePdf: { kind: "none" }, formQuestions: [], help: ["captcha"] },
      });
      await claim(app.mcp, origin, "Marsa Digital", "Frontend Engineer", LINKEDIN_JOB("4100000002"));
      await app.mcp.call("finish_site", { roundId, siteId: "linkedin", outcome: searchedWhole(first.result, "linkedin"), help: [] });
      await app.mcp.call("skip_job", {
        roundId,
        siteId: "wuzzuf",
        jobs: [{ url: WUZZUF_JOB("a1"), employer: { kind: "named", name: "Delta Works" }, title: "Sales Engineer", why: { kind: "skipped", reason: "title_mismatch", note: "" } }],
      });
      await app.mcp.call("finish_site", { roundId, siteId: "wuzzuf", outcome: { kind: "stopped", reason: "needs_sign_in", note: "Signed out", userSaid: "Skip it" }, help: ["sign_in"] });
      const finished = await app.mcp.call("finish_round", { roundId });
      check("a finished round", finished?.result?.kind === "finished", JSON.stringify(finished));
      await claim(app.mcp, { kind: "elsewhere" }, "Qamar Health", "Senior Frontend Engineer", "https://jobs.example/qamar/1");
      await claim(app.mcp, { kind: "elsewhere" }, "شركة النخبة", "Frontend Engineer", "https://jobs.example/nokhba/1");
      await app.mcp.call("start_round", { sites: { kind: "only", siteIds: ["linkedin"] }, lookBack: [{ siteId: "linkedin", days: 3 }] });
      for (const [question, answer] of [
        ["Why do you want to leave your current role?", { kind: "long_text", text: "A larger engineering team to learn from." }],
        ["How many people have you managed directly?", { kind: "number", value: 3 }],
        ["ما هي مدة الإشعار المطلوبة؟", { kind: "single_choice", option: "شهر واحد" }],
      ]) {
        const out = await app.mcp.call("save_answer", { question, answer, onExisting: { kind: "fail" } });
        check(`answer saved: ${question}`, out?.result?.kind === "saved", JSON.stringify(out));
      }
      const guide = await app.mcp.call("save_site_guide", {
        site: { kind: "new", name: "Gulf Talent Board", homeUrl: "https://board.jobs.example/" },
        origin: "researched",
        content: exampleGuide(),
      });
      check("a guide to review", guide?.result?.review === "needs_review", JSON.stringify(guide));
    });
    await step("today", async () => {
      await page.reload();
      await expect(page.getByText("Submitted, unconfirmed").first()).toBeVisible();
      await expect(page.getByRole("region", { name: "Rounds" }).getByText("Round in progress")).toBeVisible();
      await shoot("today");
      await page.getByRole("button", { name: "No", exact: true }).first().click();
      await expect(page.getByLabel("Why was nothing sent?")).toBeVisible();
      await shoot("today-not-sent");
    });
    await step("profile", async () => {
      await goTo(page, "Profile");
      await expect(page.getByText("of 7 sections confirmed")).toBeVisible();
      await shoot("profile");
      for (const name of ["contact", "personal details", "skills", "references"])
        await page.getByRole("button", { name: `Edit ${name}` }).click();
      await page.getByRole("button", { name: "Add a link" }).click();
      await page.getByRole("button", { name: "Add a language" }).click();
      await page.getByRole("button", { name: "Add a reference" }).click();
      await page.getByRole("button", { name: "Add another way" }).click();
      await page.getByLabel("Phone", { exact: true }).fill("0100");
      await page.getByRole("button", { name: "Save contact" }).click();
      await expect(page.getByText("Start with + and the country code").first()).toBeVisible();
      await shoot("profile-edit");
      await page.reload();
    });
    await step("tracker", async () => {
      await goTo(page, "Tracker");
      await expect(page.getByRole("link", { name: "React Developer" }).filter({ visible: true })).toBeVisible();
      await shoot("tracker");
      await page.getByRole("button", { name: "Move: React Developer, Nile Cloud" }).filter({ visible: true }).click();
      const move = page.getByRole("dialog", { name: "Move React Developer" });
      await expect(move.getByLabel("Move to")).toBeVisible();
      await shoot("tracker-move", page, { dialog: true });
      await close(move);
      await page.getByRole("button", { name: "Posting: React Developer, Nile Cloud" }).filter({ visible: true }).click();
      const posting = page.getByRole("dialog", { name: "React Developer" });
      await expect(posting.getByRole("link", { name: "Open the application" })).toBeVisible();
      await shoot("tracker-posting", page, { dialog: true });
      await close(posting);
    });
    await step("application", async () => {
      await page.getByRole("link", { name: "Senior Staff Frontend Platform Engineer, Design Systems and Accessibility" }).filter({ visible: true }).click();
      await expect(page.locator("main h1")).toHaveText(/Senior Staff/);
      await shoot("application");
      await goTo(page, "Tracker");
      await page.getByRole("link", { name: "Data Engineer" }).filter({ visible: true }).click();
      await expect(page.locator("main h1")).toHaveText("Data Engineer");
      await expect(page.getByText("Applied 14 Mar 2026")).toBeVisible();
      await shoot("application-applied");
    });
    await step("rules", async () => {
      await goTo(page, "Rules");
      await shoot("rules");
      await page.getByRole("button", { name: "Edit titles" }).click();
      await shoot("rules-edit-titles");
      await page.reload();
      await page.getByRole("button", { name: "Edit repeat companies" }).click();
      await page.getByLabel("Apply without asking").check();
      await shoot("rules-edit-repeat-companies");
      await page.reload();
      await page.getByRole("button", { name: "Edit posting language" }).click();
      await page.getByLabel("Only these languages").check();
      await page.getByRole("button", { name: "Save posting language" }).click();
      await expect(page.getByText("Add at least one language, or choose any language.")).toBeVisible();
      await shoot("rules-edit-language-error");
      await page.reload();
    });
    await step("answers", async () => {
      await goTo(page, "Answers");
      await expect(page.getByText("3 saved answers")).toBeVisible();
      await shoot("answers");
      await page.getByRole("button", { name: "Replace the answer to Why do you want to leave your current role?" }).click();
      await page.getByLabel("New answer").fill("I am a passionate engineer who leveraged Redis to build a synergistic platform!");
      await expect(page.locator("main .decoration-wavy").first()).toBeVisible();
      await shoot("answers-writing-marks");
      await page.reload();
    });
    await step("cvs", async () => {
      await goTo(page, "CVs");
      const row = page.getByRole("article", { name: "Backend Engineer" });
      await row.getByText("Prints 3 facts from your profile").click();
      await shoot("cvs");
      await row.getByRole("button", { name: "Preview" }).click();
      const preview = page.getByRole("dialog", { name: "Preview · Backend Engineer" });
      await expect(preview.locator("iframe")).toHaveAttribute("src", /^blob:/);
      await sleep(1000);
      await shoot("cvs-preview", page, { dialog: true });
      await close(preview);
    });
    await step("sites", async () => {
      await goTo(page, "Sites");
      // A guide waiting for review opens by itself.
      await expect(page.getByText("First guide for this site")).toBeVisible();
      await shoot("sites");
    });
    await step("settings", async () => {
      await goTo(page, "Settings");
      await shoot("settings");
      await page.getByRole("button", { name: "Import a file" }).click();
      await shoot("settings-import", page, { dialog: true });
      await close(page.getByRole("dialog"));
      await page.getByRole("button", { name: "Delete everything" }).click();
      await shoot("settings-delete", page, { dialog: true });
      await close(page.getByRole("dialog"));
    });
    await step("not-found", async () => {
      await page.goto(`${app.origin}/no-such-page`);
      await expect(page.locator("main h1")).toBeVisible();
      await shoot("not-found");
    });
    await step("no-page-scrolls-sideways", async () => {
      writeFileSync(join(dir, "findings.json"), JSON.stringify(findings, null, 2));
      const wide = findings.filter((f) => f.overflow > 0 || f.offscreen.length > 0);
      check(
        `no page scrolls sideways or leaves the screen at ${WIDTHS.join(", ")} px`,
        wide.length === 0,
        wide.map((f) => `${f.label} ${f.width} ${f.theme}: +${f.overflow}px ${f.offscreen.join("; ")}`).join(" | "),
      );
    });
  },
};

let expect;

async function loadPlaywright() {
  const require = createRequire(join(REPO, "e2e/package.json"));
  const mod = await import(pathToFileURL(require.resolve("@playwright/test")).href);
  const pw = mod.default ?? mod;
  expect = pw.expect;
  return pw;
}

function parseArgs(argv) {
  const opts = { features: [], keep: false, build: true, headed: false, viewport: { width: 1440, height: 900 }, theme: "light" };
  for (const arg of argv) {
    if (arg === "--keep") opts.keep = true;
    else if (arg === "--no-build") opts.build = false;
    else if (arg === "--headed") opts.headed = true;
    else if (arg.startsWith("--viewport=")) {
      const [width, height] = arg.slice(11).split("x").map(Number);
      opts.viewport = { width, height };
    } else if (arg.startsWith("--theme=")) {
      opts.theme = arg.slice(8);
      if (!["light", "dark"].includes(opts.theme)) throw new Error(`--theme takes light or dark, not ${opts.theme}`);
    } else if (arg === "--help" || arg === "-h") opts.help = true;
    else if (arg.startsWith("-")) throw new Error(`unknown flag ${arg}`);
    else opts.features.push(arg);
  }
  if (opts.features.length === 0) opts.features = Object.keys(FEATURES);
  const unknown = opts.features.filter((f) => !FEATURES[f]);
  if (unknown.length) throw new Error(`unknown feature ${unknown.join(", ")}; known: ${Object.keys(FEATURES).join(" ")}`);
  return opts;
}

async function runFeature({ name, browser, opts, evidenceRoot, runRoot, webDir, keep }) {
  const evidence = join(evidenceRoot, name);
  mkdirSync(evidence, { recursive: true });
  const root = join(runRoot, name);
  mkdirSync(root);
  const report = { feature: name, ok: true, steps: [], checks: [], doctor: [], pageErrors: [], console: [] };
  let app;
  let context;
  let n = 0;
  try {
    app = await launchServer({ root, webDir, logFile: join(evidence, "server.log") });
    report.server = { pid: app.run.pid, port: app.run.port, home: app.home };
    report.doctor = await doctor({ home: app.home, pid: app.child.pid });
    if (report.doctor.some((c) => !c.ok)) throw new Error("doctor failed, instance not worth driving");
    app.mcp = await startMcp(app.home, join(evidence, "mcp-calls.json"));
    context = await browser.newContext({ viewport: opts.viewport, acceptDownloads: true, colorScheme: opts.theme });
    await context.addCookies([{ name: "shukatsu_theme", value: opts.theme, domain: "127.0.0.1", path: "/" }]);
    const page = await context.newPage();
    page.on("pageerror", (error) => report.pageErrors.push(String(error)));
    page.on("console", (msg) => msg.type() === "error" && report.console.push(msg.text()));
    let current = null;
    const check = (label, ok, detail) => {
      report.checks.push({ step: current, name: label, ok: Boolean(ok), detail: detail ?? "" });
      if (!ok) throw new Error(`check failed: ${label}${detail ? ` (${detail})` : ""}`);
    };
    /** One screenshot per step; a step that photographs another window saves to the `shot` path it is given. */
    const step = async (label, fn, { own = false } = {}) => {
      current = label;
      const shot = join(evidence, `${String(++n).padStart(2, "0")}-${label}.png`);
      try {
        await fn(shot);
        if (!own) await page.screenshot({ path: shot, fullPage: true });
        report.steps.push({ step: label, ok: true, screenshot: shot });
      } catch (error) {
        const failed = shot.replace(/\.png$/, "-FAILED.png");
        await page.screenshot({ path: failed, fullPage: true }).catch(() => {});
        const message = String(error.message ?? error).split("\n").slice(0, 8).join("\n");
        report.steps.push({ step: label, ok: false, error: message, screenshot: failed, url: page.url() });
        throw error;
      }
    };
    await FEATURES[name]({ page, browser: context, app, step, check, evidence });
    if (report.pageErrors.length) throw new Error(`uncaught page errors: ${report.pageErrors.join(" | ")}`);
  } catch (error) {
    report.ok = false;
    report.error = String(error.message ?? error).split("\n")[0];
  } finally {
    await context?.close();
    await app?.mcp?.close();
    if (app && keep && report.ok) {
      keepRoot = runRoot;
      started.delete(app.entry);
      app.child.unref();
      writeFileSync(
        join(evidenceRoot, "kept.json"),
        JSON.stringify({ pid: app.run.pid, home: app.home, root: runRoot, origin: app.origin }, null, 2),
      );
      report.kept = { pid: app.run.pid, origin: app.origin };
    } else if (app) {
      await stopChild(app.child);
      started.delete(app.entry);
      const leftover = existsSync(join(app.home, "run.json"));
      report.shutdown = { pid: app.run.pid, stillRunning: alive(app.run.pid), runJsonLeft: leftover };
      if (leftover || report.shutdown.stillRunning) {
        report.ok = false;
        report.error ??= "server did not shut down cleanly";
      }
    }
    if (keepRoot !== runRoot) rmSync(root, { recursive: true, force: true });
  }
  return { report, app };
}

async function main(argv) {
  const [command, target] = argv;
  if (command === "doctor" || command === "stop") {
    const kept = JSON.parse(readFileSync(join(resolve(target), "kept.json"), "utf8"));
    if (command === "doctor") {
      const checks = await doctor({ home: kept.home, pid: kept.pid });
      for (const c of checks) console.log(`${c.ok ? "ok  " : "FAIL"} ${c.name}: ${c.detail}`);
      return checks.every((c) => c.ok) ? 0 : 1;
    }
    const run = JSON.parse(readFileSync(join(kept.home, "run.json"), "utf8"));
    if (run.pid !== kept.pid) throw new Error(`run.json pid ${run.pid} is not the kept pid ${kept.pid}; not stopping it`);
    process.kill(kept.pid, "SIGINT");
    for (let i = 0; i < 50 && alive(kept.pid); i++) await sleep(100);
    if (alive(kept.pid)) process.kill(kept.pid, "SIGKILL");
    rmSync(kept.root, { recursive: true, force: true });
    console.log(`stopped pid ${kept.pid}, removed ${kept.root}`);
    return 0;
  }

  const opts = parseArgs(argv);
  if (opts.help) {
    console.log(HELP);
    return 0;
  }
  const stamp = new Date().toISOString().replace(/[:]/g, "-").replace(/\.\d+Z$/, "Z");
  const evidenceRoot = join(RUNS, stamp);
  mkdirSync(evidenceRoot, { recursive: true });
  const started_at = new Date().toISOString();
  console.log(`evidence: ${evidenceRoot}`);

  const runRoot = mkdtempSync(join(tmpdir(), "shukatsu-verify-"));
  tempRoots.add(runRoot);
  let webDir = null;
  if (opts.build) {
    webDir = join(runRoot, "web");
    process.stdout.write("building the web app… ");
    buildWeb(webDir, join(evidenceRoot, "web-build.log"));
    console.log("done");
  }

  const pw = await loadPlaywright();
  // The full Chromium, not the headless shell: only it draws a PDF in the CV preview.
  const browser = await pw.chromium.launch({ channel: "chromium", headless: !opts.headed });
  const reports = [];
  let kept = null;
  try {
    for (const [i, name] of opts.features.entries()) {
      const last = i === opts.features.length - 1;
      const { report, app } = await runFeature({
        name,
        browser,
        opts,
        evidenceRoot,
        runRoot,
        webDir,
        keep: opts.keep && last,
      });
      reports.push(report);
      if (report.kept) kept = app;
      const failed = report.steps.find((s) => !s.ok);
      console.log(
        `${report.ok ? "PASS" : "FAIL"} ${name}  (${report.steps.filter((s) => s.ok).length} steps, ${report.checks.length} checks)` +
          (report.ok ? "" : `\n     ${failed ? `step ${failed.step}: ` : ""}${report.error}`),
      );
    }
  } finally {
    await browser.close();
    const ok = reports.length > 0 && reports.every((r) => r.ok);
    writeFileSync(
      join(evidenceRoot, "report.json"),
      JSON.stringify({ ok, startedAt: started_at, finishedAt: new Date().toISOString(), viewport: opts.viewport, built: opts.build, features: reports }, null, 2),
    );
    await cleanupAll();
  }
  if (kept) {
    console.log(`kept: ${kept.launchUrl()}  (pid ${kept.run.pid})`);
    console.log(`  doctor: node .claude/skills/verify-shukatsu/verify.mjs doctor ${evidenceRoot}`);
    console.log(`  stop:   node .claude/skills/verify-shukatsu/verify.mjs stop ${evidenceRoot}`);
  }
  console.log(`report: ${join(evidenceRoot, "report.json")}`);
  return reports.every((r) => r.ok) ? 0 : 1;
}

main(process.argv.slice(2)).then(
  (code) => process.exit(code),
  async (error) => {
    console.error(`FAIL ${error.message ?? error}`);
    await cleanupAll();
    process.exit(1);
  },
);
