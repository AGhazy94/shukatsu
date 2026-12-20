import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { chmodSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";

/**
 * Opens a URL or folder with the operating system's own opener (`open`, `xdg-open`, `start`).
 * Those are not Node processes, so the Claude desktop app allows them. `SHUKATSU_NO_BROWSER`
 * skips the opener for tests and headless runs; `SHUKATSU_OPENER` names another program to run instead.
 */
export function openWithOs(target: string, env: Record<string, string | undefined> = process.env): Promise<boolean> {
  if (env.SHUKATSU_NO_BROWSER) return Promise.resolve(true);
  const [command, args, verbatim] = env.SHUKATSU_OPENER
    ? ([env.SHUKATSU_OPENER, [target], false] as const)
    : process.platform === "darwin"
      ? (["open", [target], false] as const)
      : process.platform === "win32"
        ? // cmd would split the URL at its "&" unless it is quoted verbatim.
          (["cmd", ["/c", "start", '""', `"${target}"`], true] as const)
        : (["xdg-open", [target], false] as const);
  return new Promise((resolve) => {
    const child = spawn(command, [...args], { detached: true, stdio: "ignore", windowsVerbatimArguments: verbatim });
    child.once("error", () => resolve(false));
    child.once("spawn", () => {
      child.unref();
      resolve(true);
    });
  });
}

type Env = Record<string, string | undefined>;

/** Long enough for a browser that is still starting to read the file; the key it holds is in run.json too. */
export const LAUNCH_FILE_MS = 60_000;

const LAUNCH_FILE = /^launch-[0-9a-f]{32}\.html$/;

const attribute = (text: string) =>
  text.replaceAll("&", "&amp;").replaceAll('"', "&quot;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");

/** Launch files older than `ms`, left by a process that exited before its timer ran. */
function sweep(dir: string, ms: number) {
  for (const name of readdirSync(dir)) {
    if (!LAUNCH_FILE.test(name)) continue;
    const file = join(dir, name);
    try {
      if (Date.now() - statSync(file).mtimeMs >= ms) rmSync(file, { force: true });
    } catch {
      // Another process removed it first.
    }
  }
}

/**
 * Opens the key link through a 0600 file in the data folder that forwards the browser to it, so
 * the key is never in the opener's arguments, which `ps` shows to every account on the computer.
 */
export async function openKeyLink(
  dir: string,
  url: string,
  { env = process.env, removeAfterMs = LAUNCH_FILE_MS }: { env?: Env; removeAfterMs?: number } = {},
): Promise<boolean> {
  sweep(dir, removeAfterMs);
  if (env.SHUKATSU_NO_BROWSER) return true;
  const file = join(dir, `launch-${randomBytes(16).toString("hex")}.html`);
  const href = attribute(url);
  writeFileSync(
    file,
    `<!doctype html><meta charset="utf-8"><meta name="referrer" content="no-referrer"><meta http-equiv="refresh" content="0;url=${href}"><title>Opening Shukatsu</title><a href="${href}">Open Shukatsu</a>\n`,
    { mode: 0o600, flag: "wx" },
  );
  chmodSync(file, 0o600);
  setTimeout(() => rmSync(file, { force: true }), removeAfterMs).unref();
  const opened = await openWithOs(file, env);
  if (!opened) rmSync(file, { force: true });
  return opened;
}
