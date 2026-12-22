import { execFile } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join, win32 } from "node:path";
import { pathToFileURL } from "node:url";
import { getDocumentProxy } from "unpdf";

export type ChromeLookup = { kind: "found"; path: string } | { kind: "not_found"; looked: string[] };

const MAC_APPS = ["Google Chrome.app/Contents/MacOS/Google Chrome", "Chromium.app/Contents/MacOS/Chromium"];

// The snap Chromium comes last on Linux: it cannot read the temporary folder a page is printed from.
const LINUX_APPS = ["google-chrome", "google-chrome-stable", "chromium", "chromium-browser"];
const WINDOWS_APPS = ["Google\\Chrome\\Application\\chrome.exe", "Microsoft\\Edge\\Application\\msedge.exe"];

/** `SHUKATSU_CHROME` first, then where each system installs Chrome and its relatives. */
export function chromeCandidates(
  env: Record<string, string | undefined> = process.env,
  platform: NodeJS.Platform = process.platform,
): string[] {
  const own = env.SHUKATSU_CHROME ? [env.SHUKATSU_CHROME] : [];
  if (platform === "win32") {
    const folders = [env.PROGRAMFILES, env["PROGRAMFILES(X86)"], env.LOCALAPPDATA].filter((f) => f !== undefined);
    return [...own, ...WINDOWS_APPS.flatMap((app) => folders.map((folder) => win32.join(folder, app)))];
  }
  if (platform !== "darwin") return [...own, ...LINUX_APPS.map((app) => join("/usr/bin", app))];
  return [
    ...own,
    ...MAC_APPS.map((app) => join("/Applications", app)),
    ...MAC_APPS.map((app) => join(homedir(), "Applications", app)),
  ];
}

export function findChrome(candidates: readonly string[]): ChromeLookup {
  const path = candidates.find((candidate) => existsSync(candidate));
  return path ? { kind: "found", path } : { kind: "not_found", looked: [...candidates] };
}

/** Headless, a throwaway profile, no running header or footer; Chrome tags the PDF unless told not to. */
export function chromeArgs({ profile, page, pdf }: { profile: string; page: string; pdf: string }): string[] {
  return [
    "--headless",
    "--disable-gpu",
    "--no-first-run",
    "--no-default-browser-check",
    "--disable-extensions",
    "--disable-background-networking",
    "--disable-component-update",
    "--disable-sync",
    // Chrome still reached Google while printing a local page; no name resolves and no proxy answers.
    "--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE localhost",
    "--proxy-server=127.0.0.1:9",
    // Never touch the user's Keychain from a print job.
    "--use-mock-keychain",
    "--password-store=basic",
    "--no-pdf-header-footer",
    `--user-data-dir=${profile}`,
    `--print-to-pdf=${pdf}`,
    pathToFileURL(page).href,
  ];
}

export const pageCount = async (bytes: Uint8Array) =>
  (await getDocumentProxy(bytes.slice(), { verbosity: 0 })).numPages;

const PRINT_TIMEOUT_MS = 60_000;

/** Prints `html` to a PDF with headless Chrome in a fresh temporary folder, removed afterwards; the bytes, or why there are none. */
export async function printPdf(chrome: string, html: string): Promise<{ bytes: Uint8Array } | { failed: string }> {
  const work = mkdtempSync(join(tmpdir(), "shukatsu-print-"));
  try {
    const page = join(work, "cv.html");
    const pdf = join(work, "cv.pdf");
    writeFileSync(page, html, { mode: 0o600 });
    const run = await new Promise<{ error: Error | null; stderr: string }>((resolve) =>
      execFile(
        chrome,
        chromeArgs({ profile: join(work, "profile"), page, pdf }),
        { timeout: PRINT_TIMEOUT_MS },
        (error, _stdout, stderr) => resolve({ error, stderr: String(stderr) }),
      ),
    );
    if (!existsSync(pdf)) return { failed: (run.error?.message ?? run.stderr).slice(0, 500) || "Chrome wrote no PDF" };
    const bytes = new Uint8Array(readFileSync(pdf));
    if (Buffer.from(bytes.subarray(0, 5)).toString("latin1") !== "%PDF-")
      return { failed: "Chrome wrote a file that is not a PDF" };
    return { bytes };
  } finally {
    // Windows keeps a file locked for a moment after Chrome exits.
    rmSync(work, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  }
}
