// macOS only: runs the lifecycle tests under sandbox-exec with all network but loopback denied, polling lsof for sockets.
import { spawn, spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

if (process.platform !== "darwin") {
  console.error("sandbox-exec exists on macOS only");
  process.exit(2);
}
const root = fileURLToPath(new URL("..", import.meta.url));
const dir = mkdtempSync(join(tmpdir(), "shukatsu-sandbox-"));
const profile = join(dir, "no-network.sb");
writeFileSync(
  profile,
  `(version 1)
(allow default)
(deny network*)
(allow network* (local ip "localhost:*"))
(allow network* (remote ip "localhost:*"))
(allow network-bind (local ip "localhost:*"))
(allow network* (local unix-socket))
(allow network* (remote unix-socket))
`,
);
// Chrome cannot start its own sandbox inside this one, so the sandboxed run skips make_cv; --lsof-only runs it, unsandboxed.
const lsofOnly = process.argv.includes("--lsof-only");
const given = process.argv.slice(2).filter((a) => a !== "--lsof-only");
const tests = given.length ? given : ["test/lifecycle/lifecycle.test.mjs", "test/lifecycle/concurrent.test.mjs"];
const started = new Date();
const run = lsofOnly
  ? [process.execPath, "--test", ...tests]
  : ["sandbox-exec", "-f", profile, process.execPath, "--test", ...tests];
const child = spawn(run[0], run.slice(1), {
  cwd: root,
  env: {
    ...process.env,
    SHUKATSU_HOME: join(dir, "home"),
    SHUKATSU_NO_BROWSER: "1",
    ...(lsofOnly ? {} : { LIFECYCLE_NO_CV: "1" }),
  },
  stdio: ["ignore", "pipe", "pipe"],
});
let out = "";
child.stdout.on("data", (c) => {
  out += c;
});
child.stderr.on("data", (c) => {
  out += c;
});

const loopback = (addr) => /^(127\.|\[?::1\]?|localhost|\*)/.test(addr);
const sockets = new Map();
const tree = (rootPid) => {
  const rows = spawnSync("ps", ["-axo", "pid=,ppid="], { encoding: "utf8" })
    .stdout.trim()
    .split("\n")
    .map((l) => l.trim().split(/\s+/).map(Number));
  const pids = new Set([rootPid]);
  for (let grew = true; grew; ) {
    grew = false;
    for (const [pid, ppid] of rows)
      if (pids.has(ppid) && !pids.has(pid)) {
        pids.add(pid);
        grew = true;
      }
  }
  return pids;
};
let polls = 0;
const poll = setInterval(() => {
  if (!child.pid) return;
  polls++;
  const pids = tree(child.pid);
  const lines = spawnSync("lsof", ["-nP", "-i", "-F", "pcPnT"], { encoding: "utf8" }).stdout.split("\n");
  let pid = 0;
  let command = "";
  let proto = "";
  for (const line of lines) {
    const tag = line[0];
    const value = line.slice(1);
    if (tag === "p") pid = Number(value);
    else if (tag === "c") command = value;
    else if (tag === "P") proto = value;
    else if (tag === "n" && pids.has(pid)) {
      const [local, remote] = value.split("->");
      const key = `${command} ${proto} ${value}`;
      if (remote && !loopback(remote)) {
        const cmd = spawnSync("ps", ["-o", "command=", "-p", String(pid)], { encoding: "utf8" })
          .stdout.trim()
          .slice(0, 160);
        sockets.set(`${key} [pid ${pid}: ${cmd}]`, "NON-LOOPBACK");
      } else if (!sockets.has(key)) sockets.set(key, local && remote ? "loopback connection" : "loopback listener");
    }
  }
}, 40);

const code = await new Promise((resolve) => child.on("exit", resolve));
clearInterval(poll);
const logs = spawnSync(
  "log",
  [
    "show",
    "--start",
    started.toISOString().replace("T", " ").slice(0, 19),
    "--predicate",
    'eventMessage CONTAINS "deny" AND eventMessage CONTAINS "network"',
    "--style",
    "compact",
  ],
  { encoding: "utf8" },
).stdout;
const denied = logs.split("\n").filter((l) => /Sandbox:.*deny\(\d+\) network/.test(l));
const bad = [...sockets].filter(([, kind]) => kind === "NON-LOOPBACK");
console.log(
  out
    .split("\n")
    .filter((l) => /^(✔|✖|ℹ (tests|pass|fail|skipped))/.test(l))
    .join("\n"),
);
console.log(`\nlsof polls: ${polls}; distinct sockets seen in the test's process tree: ${sockets.size}`);
for (const [key, kind] of sockets) console.log(`  ${kind}: ${key}`);
console.log(`sandbox network denials logged: ${denied.length}`);
for (const l of denied.slice(0, 10)) console.log(`  ${l}`);
console.log(`non-loopback sockets: ${bad.length}; test exit code: ${code}`);
process.exit(code !== 0 || bad.length || denied.length ? 1 : 0);
