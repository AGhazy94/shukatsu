import { execFile, spawn } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { openDataFolder } from "@/lib/data-folder";
import { migrations, openDatabase } from "@/lib/db/database";
import { createServices } from "@/services";
import { createWebLauncher } from "@/web/ensure";
import { openKeyLink } from "@/web/opener";
import { readRunFile } from "@/web/run-file";
import { startWebServer } from "@/web/server";

const bin = fileURLToPath(new URL("../../bin/shukatsu.js", import.meta.url));
const run = promisify(execFile);
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

let work: string;
let home: string;
let opener: string;
let openerLog: string;
const cleanups: (() => Promise<void> | void)[] = [];

beforeEach(() => {
  work = mkdtempSync(join(tmpdir(), "shukatsu-launch-"));
  home = join(work, "Shukatsu");
  openerLog = join(work, "opened.log");
  // Stands in for `open`: records what it was given and stays alive long enough for `ps` to see it.
  opener = join(work, "fake-open");
  writeFileSync(opener, `#!/bin/sh\nprintf '%s\\n' "$@" >> '${openerLog}'\nsleep 1.5\n`);
  chmodSync(opener, 0o755);
});

afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
  rmSync(work, { recursive: true, force: true });
});

/** Every process's arguments, sampled with `ps` as fast as it runs, until `stop` resolves. */
async function watchArguments(stop: Promise<unknown>) {
  const seen = new Set<string>();
  let done = false;
  void stop.finally(() => {
    done = true;
  });
  let samples = 0;
  while (!done) {
    const { stdout } = await run("ps", ["-axww", "-o", "args="], { maxBuffer: 16 * 1024 * 1024 });
    for (const line of stdout.split("\n")) seen.add(line);
    samples++;
  }
  return { lines: [...seen], samples };
}

const opened = () => (existsSync(openerLog) ? readFileSync(openerLog, "utf8").trim().split("\n") : []);

async function untilOpenerExits() {
  for (let i = 0; i < 100 && !opened().length; i++) await sleep(20);
  await sleep(1700);
}

/** What a browser does with the launch file: follow its refresh to the key link. */
function followLaunchFile(path: string) {
  const html = readFileSync(path, "utf8");
  const target = /http-equiv="refresh" content="0;url=([^"]+)"/.exec(html)?.[1];
  return target?.replaceAll("&amp;", "&");
}

describe("the launch key never appears in a process's arguments", () => {
  it("open_app opens a 0600 file that forwards to the key link, then removes it", async () => {
    const folder = openDataFolder(home);
    const db = openDatabase(folder.databaseFile, { now: () => new Date().toISOString() as never, migrations });
    const env = { ...process.env, SHUKATSU_NO_BROWSER: "", SHUKATSU_OPENER: opener };
    const launcher = createWebLauncher({
      runFile: join(home, "run.json"),
      start: (key) => startWebServer({ services, key, staticDir: null, version: "test", showFolder: async () => true }),
    });
    const services = createServices({
      db,
      folder,
      fetch,
      openApp: (input) => launcher.openApp(input, (url) => openKeyLink(home, url, { env, removeAfterMs: 5000 })),
    });
    cleanups.push(async () => {
      await launcher.close();
      db.close();
    });

    const outcome = services.as("ai").open_app({ view: { kind: "today" } });
    const watched = await watchArguments(outcome.then(untilOpenerExits));
    const result = await outcome;
    if (!("result" in result)) throw new Error(JSON.stringify(result));
    const read = readRunFile(join(home, "run.json"));
    if (read.kind !== "found") throw new Error("no run file");
    const { key } = read.run;

    const [file] = opened();
    expect(file).toMatch(new RegExp(`^${home}/launch-[0-9a-f]{32}\\.html$`));
    expect(watched.lines.some((line) => line.includes(opener) && line.includes(file ?? "?"))).toBe(true);
    expect(watched.lines.filter((line) => line.includes(key))).toEqual([]);

    expect(statSync(file ?? "").mode & 0o777).toBe(0o600);
    const link = followLaunchFile(file ?? "");
    expect(link).toBe(`${result.result.origin}/#k=${key}&to=today`);
    const ping = await fetch(`${result.result.origin}/api/ping`, { headers: { authorization: `Bearer ${key}` } });
    expect(ping.status).toBe(200);

    const left = () => readdirSync(home).filter((name) => name.startsWith("launch-"));
    for (let i = 0; i < 80 && left().length; i++) await sleep(100);
    expect(left()).toEqual([]);
  });

  it("shukatsu open does the same", async () => {
    const child = spawn(process.execPath, [bin, "open"], {
      env: {
        ...process.env,
        SHUKATSU_HOME: home,
        SHUKATSU_NO_BROWSER: "",
        SHUKATSU_OPENER: opener,
        SHUKATSU_PORT: "0",
      },
      stdio: "ignore",
    });
    const exited = new Promise((resolve) => child.once("exit", resolve));
    cleanups.push(async () => {
      if (child.exitCode === null) child.kill("SIGINT");
      await exited;
    });

    const watched = await watchArguments(untilOpenerExits());
    const read = readRunFile(join(home, "run.json"));
    if (read.kind !== "found") throw new Error("no run file");
    const { key, port } = read.run;

    expect(watched.samples).toBeGreaterThan(5);
    const [file] = opened();
    expect(watched.lines.some((line) => line.includes(opener) && line.includes(file ?? "?"))).toBe(true);
    expect(watched.lines.filter((line) => line.includes(key))).toEqual([]);
    expect(followLaunchFile(file ?? "")).toBe(`http://127.0.0.1:${port}/#k=${key}&to=today`);
  });

  it("removes launch files a process left behind, and keeps none when no browser is opened", async () => {
    openDataFolder(home);
    const stale = join(home, "launch-0123456789abcdef0123456789abcdef.html");
    writeFileSync(stale, "old", { mode: 0o600 });
    const past = new Date(Date.now() - 10 * 60_000);
    utimesSync(stale, past, past);
    expect(await openKeyLink(home, "http://127.0.0.1:1/#k=x", { env: { SHUKATSU_NO_BROWSER: "1" } })).toBe(true);
    expect(readdirSync(home).filter((name) => name.startsWith("launch-"))).toEqual([]);
  });
});
