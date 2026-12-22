// Fails on code that could open the owner's own browsers; tests and experiments use Playwright's Chromium only.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

const root = new URL("..", import.meta.url).pathname;
const CODE = /\.(ts|tsx|js|mjs|cjs|sh)$/;
// The checks themselves name the commands they refuse.
const SKIP = [
  /^test\/fake-board\/runs\//,
  /(^|\/)node_modules\//,
  /^scripts\/check-browsers\.ts$/,
  /^scripts\/hooks\//,
  // Writes the published bin; never starts it.
  /^scripts\/build-package\.ts$/,
];
const FIX =
  "Drive a browser only with Playwright's bundled Chromium in a fresh context (e2e/tests/app.ts, verify-shukatsu), and start shukatsu with SHUKATSU_NO_BROWSER=1 or SHUKATSU_OPENER=<a fake opener>.";

const RULES: { name: string; pattern: RegExp; allowed: Record<string, string> }[] = [
  {
    name: "the OS opener or a desktop browser",
    pattern:
      /\b(spawn|spawnSync|exec|execSync|execFile|execFileSync)\(\s*["'`](open|xdg-open|osascript|safaridriver)\b|["'`]\s*(open\s+(-a\b|https?:)|osascript\b|safaridriver\b|xdg-open\b)|Safari\.app|Google Chrome\.app/,
    allowed: {
      "apps/api/src/web/opener.ts":
        "the product's opener, skipped by SHUKATSU_NO_BROWSER and replaced by SHUKATSU_OPENER",
      "test/platform/smoke.mjs":
        "puts a fake Linux opener on PATH; only on GitHub's own Windows machine does it start a browser",
      "apps/api/test/fixtures/cv/make-fixtures.mjs": "headless Chrome with a throwaway --user-data-dir, run by hand",
      "apps/api/src/modules/cv/render-pdf.ts":
        "make_cv prints with headless Chrome and a throwaway --user-data-dir; it never opens a window (make-cv.test.ts)",
    },
  },
  {
    name: "a browser outside Playwright's bundled Chromium",
    pattern: /channel:\s*["'](chrome|msedge)|launchPersistentContext\(|connectOverCDP\(|executablePath\s*:/,
    allowed: {},
  },
  {
    name: "Claude in Chrome, which drives the owner's Chrome",
    pattern: /["'`]--chrome["'`]/,
    allowed: { "test/fake-board/ai-round.mjs": "refuses to start without an explicit --browser (ai-round.test.mjs)" },
  },
];

const files = execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard"], { cwd: root })
  .toString()
  .split("\n")
  .filter((f) => CODE.test(f) && !SKIP.some((s) => s.test(f)) && existsSync(join(root, f)));

const errors: string[] = [];
for (const file of files) {
  const text = readFileSync(join(root, file), "utf8");
  text.split("\n").forEach((line, i) => {
    for (const rule of RULES)
      if (!(file in rule.allowed) && rule.pattern.test(line))
        errors.push(`${file}:${i + 1} opens ${rule.name}. ${FIX}`);
  });
  if (/shukatsu\.js/.test(text) && !/SHUKATSU_NO_BROWSER|SHUKATSU_OPENER/.test(text))
    errors.push(
      `${file} starts shukatsu without SHUKATSU_NO_BROWSER or SHUKATSU_OPENER, so open_app would open the owner's default browser. ${FIX}`,
    );
}
if (errors.length) {
  console.error(`check-browsers: ${errors.length} problem(s)\n${errors.join("\n")}`);
  process.exit(1);
}
