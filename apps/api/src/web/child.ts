// A test seam: one process that ensures the web server against a shared data folder, reports, then waits.
import { join } from "node:path";
import type { UtcDateTime } from "@shukatsu/shared/domain";
import { openDataFolder } from "@/lib/data-folder";
import { migrations, openDatabase } from "@/lib/db/database";
import { createServices } from "@/services";
import { createWebLauncher } from "@/web/ensure";
import { startWebServer } from "@/web/server";

export type ChildReport = { origin: string; servedBy: "this_process" | "another_process"; pid: number };

const [root] = process.argv.slice(2);
if (!root || !process.send) throw new Error("web/child.ts runs only from ensure.test.ts");
const folder = openDataFolder(root);
const db = openDatabase(folder.databaseFile, { now: () => new Date().toISOString() as UtcDateTime, migrations });
const launcher = createWebLauncher({
  runFile: join(root, "run.json"),
  start: (key) => startWebServer({ services, key, staticDir: null, version: "test", showFolder: async () => true }),
});
const services = createServices({ db, folder, fetch, openApp: (input) => launcher.openApp(input, async () => true) });
const ensured = await launcher.ensure();
process.send({ origin: ensured.origin, servedBy: ensured.servedBy, pid: process.pid } satisfies ChildReport);
process.on("message", async (message) => {
  if (message !== "exit") return;
  await launcher.close();
  db.close();
  process.exit(0);
});
