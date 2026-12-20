import { fork, spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { openDataFolder } from "@/lib/data-folder";
import { migrations, openDatabase } from "@/lib/db/database";
import { createServices } from "@/services";
import type { ChildReport } from "@/web/child";
import { createWebLauncher, type WebLauncher } from "@/web/ensure";
import { readRunFile } from "@/web/run-file";
import { startWebServer } from "@/web/server";

let root: string;
const cleanups: (() => Promise<void> | void)[] = [];

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "shukatsu-ensure-"));
});

afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
  rmSync(root, { recursive: true, force: true });
});

/** One process's view of the data folder: its own database handle, services and launcher. */
function processView(opened: string[] = []) {
  const folder = openDataFolder(root);
  const db = openDatabase(folder.databaseFile, { now: () => new Date().toISOString() as never, migrations });
  let starts = 0;
  const launcher: WebLauncher = createWebLauncher({
    runFile: join(root, "run.json"),
    start: (key) => {
      starts++;
      return startWebServer({ services, key, staticDir: null, version: "test", showFolder: async () => true });
    },
  });
  const services = createServices({
    db,
    folder,
    fetch,
    openApp: (input) =>
      launcher.openApp(input, async (url) => {
        opened.push(url);
        return true;
      }),
  });
  cleanups.push(async () => {
    await launcher.close();
    db.close();
  });
  return { launcher, tools: services.as("ai"), starts: () => starts };
}

async function ping(origin: string, key: string) {
  const res = await fetch(`${origin}/api/ping`, { headers: { authorization: `Bearer ${key}` } });
  return res.status;
}

function deadPid() {
  const child = spawnSync(process.execPath, ["-e", ""]);
  return child.pid as number;
}

/** Starts `count` processes at once that each call ensure, and waits until every one reports. */
async function race(count: number) {
  const children = Array.from({ length: count }, () =>
    fork(new URL("./child.ts", import.meta.url), [root], {
      execArgv: ["--import", import.meta.resolve("tsx")],
      stdio: ["ignore", "inherit", "inherit", "ipc"],
    }),
  );
  const reports = await Promise.all(
    children.map(
      (child) =>
        new Promise<ChildReport>((resolve, reject) => {
          child.once("message", (m) => resolve(m as ChildReport));
          child.once("exit", (code) => reject(new Error(`child exited ${code} before reporting`)));
        }),
    ),
  );
  cleanups.push(() =>
    Promise.all(
      children.map(
        (child) =>
          new Promise<void>((resolve) => {
            child.removeAllListeners("exit");
            child.once("exit", () => resolve());
            child.send("exit");
          }),
      ),
    ).then(() => undefined),
  );
  return reports;
}

describe("open_app and the run file", () => {
  it("starts one server on 127.0.0.1, writes run.json 0600 without exposing the key, and reuses it on a second call", async () => {
    const opened: string[] = [];
    const view = processView(opened);
    const first = await view.tools.open_app({ view: { kind: "today" } });
    const second = await view.tools.open_app({ view: { kind: "onboarding" } });
    if (!("result" in first) || !("result" in second)) throw new Error("expected results");
    expect(first.result).toMatchObject({ kind: "opened", servedBy: "this_process" });
    expect(first.result.origin).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);
    expect(second.result).toEqual(first.result);
    expect(view.starts()).toBe(1);

    const run = readRunFile(join(root, "run.json"));
    if (run.kind !== "found") throw new Error("no run file");
    expect(statSync(join(root, "run.json")).mode & 0o777).toBe(0o600);
    expect(run.run).toMatchObject({ pid: process.pid, port: Number(new URL(first.result.origin).port) });
    expect(JSON.stringify(first.result)).not.toContain(run.run.key);
    expect(opened).toEqual([
      `${first.result.origin}/#k=${run.run.key}&to=today`,
      `${first.result.origin}/#k=${run.run.key}&to=onboarding`,
    ]);
    expect(await ping(first.result.origin, run.run.key)).toBe(200);
  });

  it("opens the live server of another process instead of starting a second one", async () => {
    const [owner] = await race(1);
    if (!owner) throw new Error("no report");
    const view = processView();
    const outcome = await view.tools.open_app({ view: { kind: "application", applicationId: "app_x" as never } });
    expect(outcome).toEqual({ result: { kind: "opened", origin: owner.origin, servedBy: "another_process" } });
    expect(view.starts()).toBe(0);
  });

  it("replaces a stale run.json whose process is gone", async () => {
    const stale = { port: 9, key: "s".repeat(43), pid: deadPid() };
    writeFileSync(join(root, "run.json"), JSON.stringify(stale), { mode: 0o600 });
    const view = processView();
    const outcome = await view.tools.open_app({ view: { kind: "today" } });
    if (!("result" in outcome)) throw new Error("expected a result");
    expect(outcome.result.servedBy).toBe("this_process");
    const run = readRunFile(join(root, "run.json"));
    expect(run).toMatchObject({ kind: "found", run: { pid: process.pid } });
    if (run.kind === "found") expect(run.run.key).not.toBe(stale.key);
  });

  it("replaces a run.json whose pid is alive but whose server does not answer with that key", async () => {
    writeFileSync(join(root, "run.json"), JSON.stringify({ port: 9, key: "s".repeat(43), pid: process.ppid }));
    const view = processView();
    const outcome = await view.tools.open_app({ view: { kind: "today" } });
    expect(outcome).toMatchObject({ result: { servedBy: "this_process" } });
  });

  it("ends with one server when two processes race to start it", async () => {
    const reports = await race(2);
    expect(new Set(reports.map((r) => r.origin)).size).toBe(1);
    expect(reports.map((r) => r.servedBy).sort()).toEqual(["another_process", "this_process"]);
    const run = readRunFile(join(root, "run.json"));
    if (run.kind !== "found") throw new Error("no run file");
    const owner = reports.find((r) => r.servedBy === "this_process");
    expect(run.run.pid).toBe(owner?.pid);
    expect(await ping(owner?.origin ?? "", run.run.key)).toBe(200);
  });

  it("removes its own run.json when it closes, and leaves another process's file alone", async () => {
    const view = processView();
    await view.tools.open_app({ view: { kind: "today" } });
    await view.launcher.close();
    expect(existsSync(join(root, "run.json"))).toBe(false);

    const [owner] = await race(1);
    const second = processView();
    await second.tools.open_app({ view: { kind: "today" } });
    await second.launcher.close();
    expect(JSON.parse(readFileSync(join(root, "run.json"), "utf8")).pid).toBe(owner?.pid);
  });
});
