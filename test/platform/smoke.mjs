// Installs the packed package as a user would and runs it: doctor, the server, a printed CV and the app.
// Usage: node test/platform/smoke.mjs <shukatsu-x.y.z.tgz>
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join, resolve } from "node:path";

const tarball = resolve(process.argv[2]);
const windows = process.platform === "win32";
// A space, as in "C:\Users\Mona Ali".
const work = join(mkdtempSync(join(tmpdir(), "shukatsu-platform-")), "Mona Ali");
const app = join(work, "app");
const home = join(work, "Shukatsu");
const fakes = join(work, "fakes");
for (const dir of [app, fakes]) mkdirSync(dir, { recursive: true });

// npm and npx are .cmd files on Windows, which only a shell starts.
const quote = (arg) => (windows ? `"${arg}"` : arg);
const start = { cwd: app, shell: windows };
const opened = join(work, "opened.txt");
const env = { ...process.env, SHUKATSU_HOME: home, PATH: `${fakes}${delimiter}${process.env.PATH}` };
if (process.platform === "linux") {
  writeFileSync(join(fakes, "xdg-open"), `#!/bin/sh\nprintf %s "$1" > "${opened}"\n`);
  chmodSync(join(fakes, "xdg-open"), 0o755);
} else if (!(windows && process.env.GITHUB_ACTIONS)) env.SHUKATSU_NO_BROWSER = "1";

const steps = [];
async function step(name, run) {
  try {
    const note = await run();
    steps.push(true);
    console.log(`PASS ${name}${note ? `: ${note}` : ""}`);
  } catch (error) {
    steps.push(false);
    console.log(`FAIL ${name}: ${error.message}\n${error.stdout ?? ""}`);
  }
}

function connect() {
  const child = spawn("npx", ["--no-install", "shukatsu", "mcp"], {
    ...start,
    env,
    stdio: ["pipe", "pipe", "inherit"],
  });
  const waiting = new Map();
  let buffer = "";
  let id = 0;
  child.stdout.setEncoding("utf8");
  child.stdout.on("data", (chunk) => {
    buffer += chunk;
    for (let end = buffer.indexOf("\n"); end >= 0; end = buffer.indexOf("\n")) {
      const message = JSON.parse(buffer.slice(0, end));
      buffer = buffer.slice(end + 1);
      waiting.get(message.id)?.(message.result);
    }
  });
  const send = (message) => child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", ...message })}\n`);
  const ask = (method, params) =>
    new Promise((done, fail) => {
      const timer = setTimeout(() => fail(new Error(`${method} did not answer in 60 s`)), 60_000);
      waiting.set(++id, (result) => {
        clearTimeout(timer);
        done(result);
      });
      send({ id, method, params });
    });
  return {
    async open() {
      const clientInfo = { name: "platform-smoke", version: "0" };
      await ask("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo });
      send({ method: "notifications/initialized" });
    },
    async call(name, args) {
      const result = await ask("tools/call", { name, arguments: args });
      if (result.isError) throw new Error(`${name}: ${result.content[0].text}`);
      return result.structuredContent.result;
    },
    close: () => child.stdin.end(),
  };
}

const answered = (value) => ({ state: "answered", value });

await step("installs into an empty folder", () => {
  execFileSync("npm", ["init", "-y"], { ...start, stdio: "ignore" });
  execFileSync("npm", ["install", "--no-audit", "--no-fund", quote(tarball)], { ...start, stdio: "ignore" });
});

let chrome = false;
await step("doctor passes", () => {
  const text = execFileSync("npx", ["--no-install", "shukatsu", "doctor"], { ...start, env, encoding: "utf8" });
  chrome = /^ok {3}Chrome: (?!not found)/m.test(text);
  return `\n${text.trim()}`;
});
await step("finds the Chrome that is installed", () => assert.ok(chrome));

const ai = connect();
await step("the server starts and saves a profile", async () => {
  await ai.open();
  const { revision, parts } = await ai.call("get_profile", { parts: ["identity", "workHistory"] });
  const identity = { ...parts[0].value, fullName: answered("Mona Ali"), email: answered("mona@example.com") };
  const job = {
    id: "fact_platform1",
    company: "Example Labs",
    title: "Engineer",
    employmentType: "full_time",
    location: "Cairo",
    start: "2022-01",
    end: { kind: "present" },
    summary: "",
    achievements: [{ id: "fact_platform2", text: "Cut the build from ten minutes to two.", skills: [] }],
    skills: [],
  };
  await ai.call("save_profile", {
    baseRevision: revision,
    confirm: ["identity"],
    sections: [
      { section: "identity", value: identity },
      { section: "workHistory", value: { ...parts[1].value, jobs: [job] } },
    ],
  });
});

await step("prints a CV and reads it back", async () => {
  const as = (text) => ({ kind: "reworded", text });
  const { cv } = await ai.call("make_cv", {
    targetTitle: "Engineer",
    language: "en",
    selection: {
      headline: as("Engineer"),
      summary: as("Engineer who makes builds fast."),
      facts: ["fact_platform1", "fact_platform2"].map((factId) => ({ factId, wording: { kind: "as_saved" } })),
      skills: [],
    },
  });
  const read = await ai.call("read_cv", { path: cv.path, keep: { kind: "no" } });
  assert.match(JSON.stringify(read.sections), /ten minutes to two/);
});

await step("opens the app, which needs its key", async () => {
  const { origin } = await ai.call("open_app", { view: { kind: "today" } });
  const { key } = JSON.parse(readFileSync(join(home, "run.json"), "utf8"));
  assert.match(await (await fetch(origin)).text(), /<title>Shukatsu/);
  assert.equal((await fetch(`${origin}/api/status`)).status, 401);
  const status = await fetch(`${origin}/api/status`, { headers: { authorization: `Bearer ${key}` } });
  assert.equal(status.status, 200);
  await new Promise((done) => setTimeout(done, 3000));
  if (process.platform === "linux") assert.match(readFileSync(opened, "utf8"), /launch-[0-9a-f]+\.html$/);
  if (windows && process.env.GITHUB_ACTIONS)
    assert.match(execFileSync("tasklist", { encoding: "utf8" }), /msedge|chrome|firefox/i, "no browser started");
});
ai.close();

await step("a second session finds what the first one saved", async () => {
  const again = connect();
  await again.open();
  const { parts } = await again.call("get_profile", { parts: ["identity"] });
  assert.equal(parts[0].value.fullName.value, "Mona Ali");
  again.close();
  assert.ok(existsSync(join(home, "shukatsu.db")));
});

const failed = steps.filter((ok) => !ok).length;
console.log(`${process.platform}: ${steps.length - failed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
