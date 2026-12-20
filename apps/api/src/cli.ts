import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { UtcDateTime } from "@shukatsu/shared/domain";
import { runChecks } from "@/doctor";
import { dataFolderPath, openDataFolder } from "@/lib/data-folder";
import { migrations, openDatabase } from "@/lib/db/database";
import { createMcpServer } from "@/mcp/server";
import { serveStdio } from "@/mcp/stdio";
import { createServices } from "@/services";
import { createWebLauncher } from "@/web/ensure";
import { openKeyLink, openWithOs } from "@/web/opener";
import { startWebServer, webDir } from "@/web/server";

// Every file this process creates is private to the user.
process.umask(0o077);

const USAGE = `Usage:
  shukatsu mcp      Serve the MCP tools over stdio (your AI client starts this)
  shukatsu open     Open the Shukatsu app in your browser
  shukatsu doctor   Check Node, the data folder and the database`;

const version = (JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")) as { version: string })
  .version;

/** One process's database, services and web launcher; the web server starts only when asked for. */
function boot() {
  const folder = openDataFolder(dataFolderPath());
  const db = openDatabase(folder.databaseFile, { now: () => new Date().toISOString() as UtcDateTime, migrations });
  folder.secureFiles();
  const port = Number(process.env.SHUKATSU_PORT ?? 0);
  const launcher = createWebLauncher({
    runFile: join(folder.root, "run.json"),
    start: (key) =>
      startWebServer({ services, key, staticDir: webDir(), version, showFolder: (path) => openWithOs(path), port }),
  });
  const services = createServices({
    db,
    folder,
    fetch: (...args) => fetch(...args),
    openApp: (input) => launcher.openApp(input, (url) => openKeyLink(folder.root, url)),
  });
  const shutdown = async () => {
    await launcher.close();
    db.close();
  };
  return { services, launcher, shutdown };
}

async function mcp() {
  const { services, shutdown } = boot();
  await serveStdio(createMcpServer((client) => services.as("ai", { client }), version));
  await shutdown();
}

/** Stays in the foreground while it serves the app; exits at once when another process already does. */
async function open() {
  const { services, shutdown } = boot();
  const outcome = await services.as("user").open_app({ view: { kind: "today" } });
  if ("error" in outcome) {
    process.stderr.write(`${outcome.error.message}\n`);
    await shutdown();
    return 1;
  }
  const { origin, servedBy } = outcome.result;
  if (servedBy === "another_process") {
    process.stderr.write(`Shukatsu is already open at ${origin}. Opened it in your browser.\n`);
    await shutdown();
    return 0;
  }
  process.stderr.write(`Shukatsu is open at ${origin}. Press Ctrl+C to stop it.\n`);
  await new Promise<void>((resolve) => {
    for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) process.once(signal, () => resolve());
  });
  await shutdown();
  return 0;
}

function doctor() {
  const checks = runChecks();
  for (const check of checks) {
    process.stdout.write(`${check.ok ? "ok  " : "FAIL"} ${check.name}: ${check.detail}\n`);
    if (!check.ok) process.stdout.write(`     fix: ${check.fix}\n`);
  }
  return checks.every((check) => check.ok) ? 0 : 1;
}

const [command] = process.argv.slice(2);
if (command === "mcp") await mcp();
else if (command === "open") process.exitCode = await open();
else if (command === "doctor") process.exitCode = doctor();
else {
  process.stderr.write(`${USAGE}\n`);
  process.exitCode = 2;
}
