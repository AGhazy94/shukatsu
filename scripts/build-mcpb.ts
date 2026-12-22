// Builds the Claude desktop extension: the built package as its server, run on the app's own Node.
// Usage: node scripts/build-mcpb.ts [--out <folder>] [--stage-only]   (the mcpb CLI runs through npx; it is not a dependency)
import { execFileSync, spawn } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const MCPB = "@anthropic-ai/mcpb@2.1.2";
const root = new URL("..", import.meta.url).pathname;
const flag = (name: string) => process.argv[process.argv.indexOf(name) + 1];
const outDir = process.argv.includes("--out") ? (flag("--out") as string) : join(root, "dist");
const pkgDir = join(outDir, "shukatsu");
const stage = join(outDir, "mcpb");

execFileSync(process.execPath, [join(root, "scripts/build-package.ts"), "--out", pkgDir], { stdio: "inherit" });
const pkg = JSON.parse(readFileSync(join(pkgDir, "package.json"), "utf8"));

/** The tools the built server lists, so the install dialog shows exactly what runs. */
async function listTools(): Promise<{ name: string; description: string }[]> {
  const home = mkdtempSync(join(tmpdir(), "shukatsu-mcpb-"));
  const child = spawn(process.execPath, [join(pkgDir, "bin/shukatsu.js"), "mcp"], {
    env: { ...process.env, SHUKATSU_HOME: home, SHUKATSU_NO_BROWSER: "1" },
    stdio: ["pipe", "pipe", "ignore"],
  });
  const send = (m: object) => child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", ...m })}\n`);
  let buffer = "";
  const tools = await new Promise<{ name: string; title?: string; description: string }[]>((resolve) => {
    child.stdout.on("data", (chunk) => {
      buffer += chunk;
      for (let end = buffer.indexOf("\n"); end >= 0; end = buffer.indexOf("\n")) {
        const message = JSON.parse(buffer.slice(0, end));
        buffer = buffer.slice(end + 1);
        if (message.id === 1) {
          send({ method: "notifications/initialized" });
          send({ id: 2, method: "tools/list" });
        }
        if (message.id === 2) resolve(message.result.tools);
      }
    });
    send({
      id: 1,
      method: "initialize",
      params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "build-mcpb", version: "0" } },
    });
  });
  child.stdin.end();
  await new Promise((resolve) => child.on("exit", resolve));
  rmSync(home, { recursive: true, force: true });
  return tools.map((t) => ({ name: t.name, description: t.title ?? t.description }));
}

rmSync(stage, { recursive: true, force: true });
cpSync(pkgDir, join(stage, "server"), { recursive: true });
cpSync(join(root, "plugins/shukatsu/assets/icon.png"), join(stage, "icon.png"));
const entry = "server/bin/shukatsu.js";
const manifest = {
  manifest_version: "0.3",
  name: "shukatsu",
  display_name: "Shukatsu",
  version: pkg.version,
  description: pkg.description,
  long_description:
    "Shukatsu keeps your job search on your own computer: your profile, rules, saved answers and every application with its posting text live in one SQLite file in ~/Shukatsu, readable only by you. Your AI finds jobs that fit your rules, applies through Shukatsu's gate in your own browser, and records each one. No account, no server, no telemetry.",
  author: { name: "Shukatsu" },
  license: pkg.license,
  homepage: pkg.homepage,
  repository: pkg.repository,
  support: pkg.bugs,
  icon: "icon.png",
  keywords: ["jobs", "job search", "applications", "local-first", "sqlite"],
  server: {
    type: "node",
    entry_point: entry,
    mcp_config: { command: "node", args: [`\${__dirname}/${entry}`, "mcp"], env: {} },
  },
  tools: await listTools(),
  tools_generated: false,
  compatibility: { platforms: ["darwin"], runtimes: { node: pkg.engines.node } },
};
writeFileSync(join(stage, "manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`);

if (process.argv.includes("--stage-only")) process.exit(0);
const out = join(outDir, `shukatsu-${pkg.version}.mcpb`);
rmSync(out, { force: true });
execFileSync("npx", ["-y", MCPB, "validate", join(stage, "manifest.json")], { stdio: "inherit" });
execFileSync("npx", ["-y", MCPB, "pack", stage, out], { stdio: "inherit" });
