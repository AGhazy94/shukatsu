// Usage: node scripts/mutate-gate.ts --out <file.md> [--only ID,ID] [--no-fallback] [--check]
import { type ChildProcess, spawn, spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { MUTATIONS, type Mutation } from "./gate-mutations.ts";

type Run = { failed: string[]; loadErrors: string[] };
type Verdict =
  | { kind: "killed"; by: "named" | "fallback"; tests: string[] }
  | { kind: "survived" }
  | { kind: "invalid"; why: string };

const root = spawnSync("git", ["rev-parse", "--show-toplevel"], { encoding: "utf8" }).stdout.trim();
const PACKAGES = ["apps/api", "packages/shared"];
const FALLBACK = ["packages/shared", "apps/api", "test/fake-board/*.test.mjs"];
// One seed for every run, so a generated test fails on the mutation and not on a lucky case.
const GEN_SEED = process.env.GEN_SEED ?? "20261221";

function arg(name: string): string | null {
  const at = process.argv.indexOf(name);
  return at < 0 ? null : (process.argv[at + 1] ?? null);
}
const flag = (name: string) => process.argv.includes(name);

const git = (...args: string[]) => spawnSync("git", args, { cwd: root, encoding: "utf8" });
const dirty = () => git("status", "--porcelain").stdout.trim();

let mutated: string | null = null;
let child: ChildProcess | null = null;

function restore() {
  if (mutated) git("checkout", "--", mutated);
  mutated = null;
}

for (const signal of ["SIGINT", "SIGTERM"] as const)
  process.on(signal, () => {
    // Vitest's workers share the runner's process group, so killing the group leaves none behind.
    if (child?.pid) process.kill(-child.pid, "SIGKILL");
    restore();
    process.exit(130);
  });

function run(command: string, args: string[], cwd: string, home: string): Promise<string> {
  return new Promise((resolve) => {
    let out = "";
    child = spawn(command, args, {
      cwd,
      env: { ...process.env, SHUKATSU_HOME: home, SHUKATSU_NO_BROWSER: "1", GEN_SEED, FORCE_COLOR: "0", NO_COLOR: "1" },
      stdio: ["ignore", "pipe", "ignore"],
      detached: true,
    });
    child.stdout?.on("data", (d) => {
      out += d;
    });
    child.on("close", () => {
      child = null;
      resolve(out);
    });
  });
}

type VitestReport = {
  testResults: {
    name: string;
    status: string;
    message?: string;
    assertionResults: { fullName: string; status: string }[];
  }[];
};

async function vitest(pkg: string, files: string[]): Promise<Run> {
  const scratch = mkdtempSync(join(tmpdir(), "mutate-gate-"));
  const report = join(scratch, "report.json");
  try {
    const dir = join(root, pkg);
    await run(
      join(dir, "node_modules/.bin/vitest"),
      ["run", "--reporter=json", `--outputFile=${report}`, ...files],
      dir,
      join(scratch, "home"),
    );
    if (!existsSync(report)) return { failed: [], loadErrors: [`${pkg}: vitest wrote no report`] };
    const json = JSON.parse(readFileSync(report, "utf8")) as VitestReport;
    const failed: string[] = [];
    const loadErrors: string[] = [];
    for (const file of json.testResults) {
      const bad = file.assertionResults.filter((a) => a.status === "failed").map((a) => a.fullName);
      failed.push(...bad);
      if (file.status === "failed" && !bad.length)
        loadErrors.push(`${file.name.replace(`${root}/`, "")}: ${(file.message ?? "").split("\n")[0]}`);
    }
    return { failed, loadErrors };
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}

async function nodeTest(files: string[]): Promise<Run> {
  const scratch = mkdtempSync(join(tmpdir(), "mutate-gate-"));
  try {
    const tap = await run(process.execPath, ["--test", "--test-reporter=tap", ...files], root, scratch);
    const failed = [...tap.matchAll(/^\s*not ok \d+ - (.*)$/gm)].map((m) => `node --test: ${m[1]}`);
    return { failed: [...new Set(failed)], loadErrors: [] };
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}

/** Runs test paths (repo-relative files, or a package folder for its whole suite) grouped by runner. */
async function runTests(paths: readonly string[]): Promise<Run> {
  const all: Run = { failed: [], loadErrors: [] };
  const add = (r: Run) => {
    all.failed.push(...r.failed);
    all.loadErrors.push(...r.loadErrors);
  };
  for (const pkg of PACKAGES) {
    const mine = paths.filter((p) => p === pkg || p.startsWith(`${pkg}/`));
    if (!mine.length) continue;
    add(await vitest(pkg, mine.includes(pkg) ? [] : mine.map((p) => p.slice(pkg.length + 1))));
  }
  const mjs = paths.filter((p) => p.endsWith(".mjs"));
  if (mjs.length) add(await nodeTest(mjs));
  return all;
}

function locate(m: Mutation): { source: string; line: number } | { problem: string } {
  const path = join(root, m.file);
  if (!existsSync(path)) return { problem: `no file ${m.file}` };
  const source = readFileSync(path, "utf8");
  const first = source.indexOf(m.find);
  if (first < 0) return { problem: "find text not in file" };
  if (source.indexOf(m.find, first + 1) >= 0) return { problem: "find text occurs more than once" };
  return { source, line: source.slice(0, first).split("\n").length };
}

async function mutate(m: Mutation, fallback: boolean): Promise<Verdict> {
  const found = locate(m);
  if ("problem" in found) return { kind: "invalid", why: found.problem };
  mutated = m.file;
  try {
    writeFileSync(
      join(root, m.file),
      found.source.replace(m.find, () => m.replace),
    );
    const named = await runTests(m.tests);
    if (named.failed.length) return { kind: "killed", by: "named", tests: named.failed };
    if (named.loadErrors.length) return { kind: "invalid", why: `tests failed to load: ${named.loadErrors[0]}` };
    if (!fallback) return { kind: "survived" };
    const full = await runTests(FALLBACK);
    if (full.loadErrors.length) return { kind: "invalid", why: `tests failed to load: ${full.loadErrors[0]}` };
    if (!full.failed.length) return { kind: "survived" };
    // A test the named files did not catch must fail again, so a flaky test never counts as a kill.
    const again = new Set((await runTests(FALLBACK)).failed);
    const tests = full.failed.filter((t) => again.has(t));
    return tests.length ? { kind: "killed", by: "fallback", tests } : { kind: "survived" };
  } finally {
    restore();
  }
}

const cell = (text: string, max = 90) => {
  const flat = text.replace(/\n/g, "⏎").replace(/\|/g, "\\|").replace(/`/g, "'");
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat;
};

function result(m: Mutation, v: Verdict): string {
  if (v.kind === "invalid") return `INVALID: ${cell(v.why, 120)}`;
  if (v.kind === "survived") return m.equivalent ? `EQUIVALENT: ${cell(m.equivalent, 200)}` : "**SURVIVED**";
  const shown = v.tests.slice(0, 2).map((t) => cell(t, 110));
  const more = v.tests.length > 2 ? ` (+${v.tests.length - 2} more)` : "";
  return `${v.by === "fallback" ? "killed (fallback only): " : ""}${shown.join("; ")}${more}`;
}

async function main() {
  const out = arg("--out");
  const only = arg("--only")?.split(",");
  const list = only ? MUTATIONS.filter((m) => only.includes(m.id)) : MUTATIONS;
  if (flag("--check")) {
    const bad = list.flatMap((m) => {
      const found = locate(m);
      return "problem" in found ? [`${m.id} ${m.file}: ${found.problem}`] : [];
    });
    for (const line of bad) console.error(line);
    console.log(`${list.length - bad.length}/${list.length} mutations apply`);
    process.exit(bad.length ? 1 : 0);
  }
  if (!out) throw new Error("--out <file.md> is required");
  if (dirty()) {
    console.error("The working tree is not clean; commit or stash first, so restoring a file loses nothing.");
    process.exit(1);
  }
  const rows: string[] = [];
  const counts = { killed: 0, fallback: 0, survived: 0, equivalent: 0, invalid: 0 };
  for (const m of list) {
    const located = locate(m);
    const v = await mutate(m, !flag("--no-fallback"));
    if (dirty()) throw new Error(`the tree is dirty after ${m.id}; stopping`);
    if (v.kind === "killed") counts[v.by === "named" ? "killed" : "fallback"]++;
    else if (v.kind === "invalid") counts.invalid++;
    else counts[m.equivalent ? "equivalent" : "survived"]++;
    const where = "line" in located ? `${m.file}:${located.line}` : m.file;
    rows.push(
      `| ${m.id} | ${cell(m.guard, 120)} | ${where} | \`${cell(m.find, 70)}\` → \`${cell(m.replace, 70)}\` | ${result(m, v)} |`,
    );
    console.log(`${m.id} ${v.kind === "killed" ? `killed (${v.by})` : v.kind}`);
  }
  const summary = `${list.length} mutations: ${counts.killed} killed by the named tests, ${counts.fallback} killed only by the full suites, ${counts.survived} survived, ${counts.equivalent} equivalent, ${counts.invalid} invalid.`;
  writeFileSync(
    out,
    `# Gate mutations\n\n${summary}\n\n| id | guard | file:line | mutation | killing test or SURVIVED |\n| --- | --- | --- | --- | --- |\n${rows.join("\n")}\n`,
  );
  console.log(summary);
  process.exit(counts.survived || counts.invalid ? 1 : 0);
}

await main();
