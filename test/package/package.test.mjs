// Builds the published package, installs its tarball into an empty folder with no network, and runs it as a user would.
import assert from "node:assert/strict";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../..", import.meta.url));
const scratch = mkdtempSync(join(tmpdir(), "shukatsu-package-"));
const out = join(scratch, "package");
const app = join(scratch, "app");
const npm = (args, cwd) =>
  execFileSync("npm", [...args, "--cache", join(scratch, "npm-cache"), "--no-audit", "--no-fund", "--offline"], {
    cwd,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });
let packed;
let bin;

before(() => {
  execFileSync(process.execPath, [join(root, "scripts/build-package.ts"), "--out", out], { stdio: "ignore" });
  [packed] = JSON.parse(npm(["pack", "--json", "--pack-destination", scratch], out));
  execFileSync("mkdir", ["-p", app]);
  npm(["init", "-y"], app);
  npm(["install", join(scratch, packed.filename)], app);
  bin = join(app, "node_modules/.bin/shukatsu");
});
after(() => rmSync(scratch, { recursive: true, force: true }));

const home = () => mkdtempSync(join(scratch, "home-"));

test("the tarball holds the bundle, migrations, web app and licenses, and nothing from source or tests", () => {
  const files = packed.files.map((f) => f.path);
  for (const f of ["bin/shukatsu.js", "dist/shukatsu.js", "dist/migrations/001-init.sql", "dist/web/index.html"])
    assert.ok(files.includes(f), f);
  assert.ok(files.includes("THIRD-PARTY-LICENSES.txt"));
  assert.deepEqual(
    files.filter((f) => /(^|\/)src\/|\.test\.|\.ts$|(^|\/)test\//.test(f)),
    [],
  );
  const pkg = JSON.parse(readFileSync(join(out, "package.json"), "utf8"));
  // npm turns the README's relative links into links to this repository.
  assert.equal(pkg.repository.url, "git+https://github.com/AGhazy94/shukatsu.git");
  // npm search reads the keywords, and the page links the author's site.
  for (const word of ["mcp", "claude", "job-search"]) assert.ok(pkg.keywords?.includes(word), word);
  assert.equal(pkg.author?.url, "https://ahmed-ghazy.com");
  assert.equal(pkg.homepage, "https://aghazy94.github.io/shukatsu/");
  const readme = readFileSync(join(out, "README.md"), "utf8");
  assert.match(readme, /marketplace add AGhazy94\/shukatsu/);
  assert.match(readme, /https:\/\/ahmed-ghazy\.com/);
  const assets = join(out, "dist/web/assets");
  const app = readdirSync(assets).filter((f) => f.endsWith(".js"));
  assert.ok(
    app.some((f) => readFileSync(join(assets, f), "utf8").includes("AGhazy94/shukatsu")),
    "the app's links",
  );
  assert.equal(pkg.dependencies, undefined, "every dependency is inside the bundle");
});

test("a Node that cannot run Shukatsu gets one plain message, not a stack trace", () => {
  // The flag takes away node:sqlite, as in the Node versions before it existed.
  const args = ["--no-experimental-sqlite", join(app, "node_modules/shukatsu/bin/shukatsu.js"), "mcp"];
  const run = spawnSync(process.execPath, args, { env: { ...process.env, SHUKATSU_HOME: home() }, encoding: "utf8" });
  assert.equal(run.status, 1);
  assert.equal(run.stdout, "");
  assert.match(run.stderr, new RegExp(`You have Node ${process.version}`));
  assert.match(run.stderr, /nodejs\.org/);
  assert.doesNotMatch(run.stderr, /\n\s+at /);
});

test("doctor passes on an empty data folder", () => {
  const text = execFileSync(bin, ["doctor"], { env: { ...process.env, SHUKATSU_HOME: home() }, encoding: "utf8" });
  assert.match(text, /^ok {3}Node/m);
  assert.match(text, /^ok {3}Data folder: .*\(folder 700, database 600\)/m);
  assert.match(text, /^ok {3}Database: schema version \d+/m);
});

test("mcp writes only JSON-RPC to stdout, carries its icon, lists the tools, serves a playbook and reads a PDF", async () => {
  const child = spawn(bin, ["mcp"], {
    env: { ...process.env, SHUKATSU_HOME: home(), SHUKATSU_NO_BROWSER: "1" },
    stdio: ["pipe", "pipe", "ignore"],
  });
  const lines = [];
  const waiting = new Map();
  let buffer = "";
  child.stdout.setEncoding("utf8");
  child.stdout.on("data", (chunk) => {
    buffer += chunk;
    for (let end = buffer.indexOf("\n"); end >= 0; end = buffer.indexOf("\n")) {
      const line = buffer.slice(0, end);
      buffer = buffer.slice(end + 1);
      lines.push(line);
      const message = JSON.parse(line);
      waiting.get(message.id)?.(message);
    }
  });
  let next = 1;
  const send = (message) => child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", ...message })}\n`);
  const request = (method, params) =>
    new Promise((resolve) => {
      const id = next++;
      waiting.set(id, resolve);
      send({ id, method, params });
    });
  try {
    const init = await request("initialize", {
      protocolVersion: "2025-06-18",
      capabilities: {},
      clientInfo: { name: "package-test", version: "0" },
    });
    assert.equal(init.result.serverInfo.version, packed.version);
    const [icon] = init.result.serverInfo.icons;
    const [prefix, data] = icon.src.split(",");
    assert.equal(prefix, "data:image/png;base64");
    assert.equal(Buffer.from(data, "base64").subarray(1, 4).toString(), "PNG");
    send({ method: "notifications/initialized" });
    const { result: list } = await request("tools/list", {});
    assert.ok(list.tools.some((t) => t.name === "get_playbook"));
    const { result: playbook } = await request("tools/call", { name: "get_playbook", arguments: { name: "round" } });
    assert.equal(playbook.structuredContent.result.kind, "playbook");
    const pdf = join(root, "apps/api/test/fixtures/cv/one-column.pdf");
    const { result: cv } = await request("tools/call", {
      name: "read_cv",
      arguments: { path: pdf, userSaid: pdf, keep: { kind: "no" } },
    });
    assert.equal(cv.isError, undefined, cv.content?.[0]?.text);
    assert.ok(cv.structuredContent.result.pages >= 1);
  } finally {
    child.stdin.end();
    await new Promise((resolve) => child.on("exit", resolve));
  }
  for (const line of lines) assert.equal(JSON.parse(line).jsonrpc, "2.0");
});

test("open serves the web app from the installed package", async () => {
  const child = spawn(bin, ["open"], {
    env: { ...process.env, SHUKATSU_HOME: home(), SHUKATSU_NO_BROWSER: "1" },
    stdio: ["ignore", "ignore", "pipe"],
  });
  try {
    const origin = await new Promise((resolve, reject) => {
      let text = "";
      child.stderr.on("data", (d) => {
        text += d;
        const found = text.match(/http:\/\/127\.0\.0\.1:\d+/);
        if (found) resolve(found[0]);
      });
      child.on("exit", (code) => reject(new Error(`open exited ${code}: ${text}`)));
    });
    const shell = await fetch(`${origin}/today`);
    assert.equal(shell.status, 200);
    const html = await shell.text();
    const script = html.match(/\/assets\/[^"]+\.js/)?.[0];
    assert.ok(script, html);
    assert.equal((await fetch(`${origin}${script}`)).status, 200);
  } finally {
    child.kill("SIGTERM");
    await new Promise((resolve) => child.on("exit", resolve));
  }
});
