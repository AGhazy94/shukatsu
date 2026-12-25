import { execFileSync } from "node:child_process";
import { accessSync, constants, statSync } from "node:fs";
import type { UtcDateTime } from "@shukatsu/shared/domain";
import { dataFolderPath, openDataFolder } from "@/lib/data-folder";
import { DatabaseError, migrations, openDatabase } from "@/lib/db/database";
import { explainUnusable } from "@/lib/db/unusable";
import { type ChromeLookup, chromeCandidates, findChrome } from "@/modules/cv/render-pdf";

/** The oldest Node the packed app was run on; an older one may work too. `engines` in package.json names the same version. */
export const TESTED_NODE = [24, 4, 1] as const;

/** `optional` checks are notes: a failing one never fails doctor. */
export type Check = { name: string; ok: boolean; detail: string; fix: string; optional?: boolean };

function isTested(version: string) {
  const parts = version.replace(/^v/, "").split(".").map(Number);
  for (const [i, min] of TESTED_NODE.entries()) {
    const part = parts[i] ?? 0;
    if (part !== min) return part > min;
  }
  return true;
}

/** A Node that cannot run Shukatsu never gets here: the start script stops it. */
export function nodeCheck(version: string): Check {
  if (isTested(version)) return { name: "Node", ok: true, detail: version, fix: "" };
  const tested = TESTED_NODE.join(".");
  return {
    name: "Node",
    ok: true,
    optional: true,
    detail: `${version} (Shukatsu is tested on ${tested} and later)`,
    fix: "Nothing, unless something breaks. Then install the newest Node from nodejs.org.",
  };
}

const mode = (path: string) => (statSync(path).mode & 0o777).toString(8).padStart(3, "0");

const CHROME_FIX =
  "Install Google Chrome or Chromium, or set SHUKATSU_CHROME to its program. Only make_cv and make_letter need it.";

/** The Chrome that prints CVs and letters, started once with --version; without it make_cv and make_letter fail and nothing else does. */
function chromeCheck(found: ChromeLookup, platform: NodeJS.Platform): Check {
  if (found.kind === "not_found")
    return {
      name: "Chrome",
      ok: true,
      optional: true,
      detail: "not found (needed only for make_cv and make_letter)",
      fix: CHROME_FIX,
    };
  // On Windows chrome.exe answers --version by opening a window.
  if (platform === "win32") return { name: "Chrome", ok: true, detail: found.path, fix: "" };
  try {
    const version = execFileSync(found.path, ["--version"], { encoding: "utf8", timeout: 10_000 }).trim();
    return { name: "Chrome", ok: true, detail: `${found.path} (${version})`, fix: "" };
  } catch {
    return { name: "Chrome", ok: true, optional: true, detail: `${found.path} does not start`, fix: CHROME_FIX };
  }
}

/** Node version, the data folder and its modes, and the database's schema version, each with a fix. */
export function runChecks(
  env: Record<string, string | undefined> = process.env,
  chrome: () => ChromeLookup = () => findChrome(chromeCandidates(env)),
  platform: NodeJS.Platform = process.platform,
): Check[] {
  const checks: Check[] = [];
  checks.push(nodeCheck(process.version));
  checks.push(chromeCheck(chrome(), platform));
  const root = dataFolderPath(env);
  let folder: ReturnType<typeof openDataFolder>;
  try {
    folder = openDataFolder(root);
    accessSync(root, constants.W_OK);
  } catch (error) {
    checks.push({
      name: "Data folder",
      ok: false,
      detail: `${root}: ${error instanceof Error ? error.message : String(error)}`,
      fix: "Make the folder writable by you, or set SHUKATSU_HOME to a folder you own.",
    });
    return checks;
  }
  try {
    const db = openDatabase(folder.databaseFile, { now: () => new Date().toISOString() as UtcDateTime, migrations });
    try {
      const quick = db.read((r) => String(r.get("PRAGMA quick_check")?.quick_check));
      if (quick !== "ok") throw new Error(`database disk image is malformed: quick_check says ${quick}`);
      checks.push({ name: "Database", ok: true, detail: `schema version ${db.schemaVersion}`, fix: "" });
    } finally {
      db.close();
    }
  } catch (error) {
    const tooNew = error instanceof DatabaseError && error.failure.kind === "schema_too_new";
    checks.push({
      name: "Database",
      ok: false,
      detail: tooNew
        ? `saved by a newer Shukatsu (schema ${(error.failure as { fileVersion: number }).fileVersion})`
        : error instanceof DatabaseError
          ? String(error)
          : explainUnusable(folder.databaseFile, error),
      fix: tooNew
        ? "Update Shukatsu to the latest version."
        : error instanceof DatabaseError
          ? "Close other Shukatsu windows and run doctor again."
          : "Follow the steps in the message above.",
    });
  }
  folder.secureFiles();
  // Windows keeps no such modes: the folder takes the permissions of the user folder it is in.
  if (platform === "win32") {
    checks.splice(1, 0, { name: "Data folder", ok: true, detail: root, fix: "" });
    return checks;
  }
  const folderMode = mode(folder.root);
  const fileMode = mode(folder.databaseFile);
  checks.splice(1, 0, {
    name: "Data folder",
    ok: folderMode === "700" && fileMode === "600",
    detail: `${root} (folder ${folderMode}, database ${fileMode})`,
    fix: `Run: chmod 700 "${root}" && chmod 600 "${folder.databaseFile}"`,
  });
  return checks;
}
