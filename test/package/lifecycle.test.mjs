// The same lifecycle as test/lifecycle, run on what ships: the installed tarball's bin and the unpacked extension.
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import { runLifecycle } from "../lifecycle/lifecycle.mjs";

const root = fileURLToPath(new URL("../..", import.meta.url));
const scratch = mkdtempSync(join(tmpdir(), "shukatsu-ship-"));
const npm = (args, cwd) =>
  execFileSync("npm", [...args, "--cache", join(scratch, "npm-cache"), "--no-audit", "--no-fund", "--offline"], {
    cwd,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });
let bin;
let unpacked;
const electron = process.env.SHUKATSU_ELECTRON;

before(() => {
  const pkg = join(scratch, "package");
  execFileSync(process.execPath, [join(root, "scripts/build-package.ts"), "--out", pkg], { stdio: "ignore" });
  const [packed] = JSON.parse(npm(["pack", "--json", "--pack-destination", scratch], pkg));
  const app = join(scratch, "app");
  execFileSync("mkdir", ["-p", app]);
  npm(["init", "-y"], app);
  npm(["install", join(scratch, packed.filename)], app);
  bin = join(app, "node_modules/.bin/shukatsu");
  execFileSync(
    process.execPath,
    [join(root, "scripts/build-mcpb.ts"), "--out", join(scratch, "mcpb-build"), "--stage-only"],
    {
      stdio: "ignore",
    },
  );
  unpacked = join(scratch, "mcpb-build/mcpb");
});
after(() => rmSync(scratch, { recursive: true, force: true, maxRetries: 5 }));

const home = () => mkdtempSync(join(scratch, "home-"));

/** The extension's server command exactly as its manifest gives it, with the app's own Node or Electron as Node. */
function extensionLaunch(runtime) {
  const { command, args } = JSON.parse(readFileSync(join(unpacked, "manifest.json"), "utf8")).server.mcp_config;
  const place = (a) => a.replace("$" + "{__dirname}", unpacked);
  return command === "node"
    ? { command: runtime.command, args: args.map(place), env: runtime.env }
    : { command, args: args.map(place), env: runtime.env };
}

test("the installed tarball's bin runs the whole lifecycle, the app in its own process", async (t) => {
  const steps = await runLifecycle({
    home: home(),
    launch: { mcp: { command: bin, args: ["mcp"], env: {} }, open: { command: bin, args: ["open"], env: {} } },
  });
  for (const s of steps) t.diagnostic(s);
});

test("the unpacked extension runs the whole lifecycle on Node, the app served by the MCP process", async (t) => {
  const steps = await runLifecycle({
    home: home(),
    launch: { mcp: extensionLaunch({ command: process.execPath, env: {} }) },
    webVia: "open_app",
  });
  for (const s of steps) t.diagnostic(s);
});

test("the unpacked extension runs the whole lifecycle on Electron as Node (ELECTRON_RUN_AS_NODE=1)", {
  skip: !electron || !existsSync(electron) ? "set SHUKATSU_ELECTRON to a stock Electron binary to run this" : false,
}, async (t) => {
  const steps = await runLifecycle({
    home: home(),
    launch: { mcp: extensionLaunch({ command: electron, env: { ELECTRON_RUN_AS_NODE: "1" } }) },
    webVia: "open_app",
  });
  for (const s of steps) t.diagnostic(s);
});
