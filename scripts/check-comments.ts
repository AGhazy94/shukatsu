// Enforces AGENTS.md's comment rule: no banners, no new multi-line comments.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

const root = new URL("..", import.meta.url).pathname;
const baselineFile = join(root, "scripts/comment-baseline.json");
const CODE = /\.(ts|tsx|js|mjs|cjs|css)$/;
const SKIP = [/\.generated\.ts$/, /^test\/fake-board\/runs\//, /(^|\/)node_modules\//];
const BANNER = /[─━═]{3,}|[-=*#~]{4,}/;
// Tool directives and a script's usage line, not prose.
const DIRECTIVE = /^\/\/\s*(biome-ignore|@ts-|#region|#endregion|Usage:|Run:)/;

type Finding = { file: string; line: number; text: string };

export function scan(file: string, source: string) {
  const lines = source.split("\n");
  const banners: Finding[] = [];
  const multiLine: Finding[] = [];
  for (let i = 0; i < lines.length; i++) {
    const t = (lines[i] ?? "").trim();
    if (t.startsWith("/*")) {
      let end = i;
      while (end < lines.length && !(lines[end] ?? "").includes("*/")) end++;
      const body = lines.slice(i, end + 1).map((l) =>
        l
          .trim()
          .replace(/^\/\*+|\*+\/$|^\*/g, "")
          .trim(),
      );
      body.forEach((text, k) => {
        if (BANNER.test(text)) banners.push({ file, line: i + k + 1, text: (lines[i + k] ?? "").trim() });
      });
      if (body.filter(Boolean).length > 1) multiLine.push({ file, line: i + 1, text: t });
      i = end;
    } else if (t.startsWith("//") && !t.startsWith("///")) {
      let end = i;
      while ((lines[end + 1] ?? "").trim().startsWith("//")) end++;
      const run = lines.slice(i, end + 1).map((l) => l.trim());
      run.forEach((text, k) => {
        if (BANNER.test(text.replace(/^\/\/+/, ""))) banners.push({ file, line: i + k + 1, text });
      });
      if (run.filter((l) => !DIRECTIVE.test(l)).length > 1) multiLine.push({ file, line: i + 1, text: t });
      i = end;
    }
  }
  return { banners, multiLine };
}

function trackedFiles() {
  const out = execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard"], { cwd: root });
  return out
    .toString()
    .split("\n")
    .filter((f) => CODE.test(f) && !SKIP.some((s) => s.test(f)) && existsSync(join(root, f)));
}

if (import.meta.main) {
  const args = process.argv.slice(2);
  const files = args.length ? args : trackedFiles();
  const baseline: Record<string, number> = JSON.parse(readFileSync(baselineFile, "utf8"));
  const errors: string[] = [];
  for (const file of files) {
    const { banners, multiLine } = scan(file, readFileSync(join(root, file), "utf8"));
    for (const b of banners)
      errors.push(
        `${b.file}:${b.line} section banner "${b.text}": delete it; a file that needs sections needs splitting.`,
      );
    const allowed = baseline[file] ?? 0;
    if (multiLine.length > allowed)
      errors.push(
        `${file}: ${multiLine.length} multi-line comments, ${allowed} allowed. Make each one short line with only the why, and put the reasoning in the commit message. Newest candidates: ${multiLine
          .map((m) => `:${m.line}`)
          .join(" ")}`,
      );
    else if (multiLine.length < allowed && !args.length)
      errors.push(
        `${file}: ${multiLine.length} multi-line comments; lower its entry in scripts/comment-baseline.json to ${multiLine.length}.`,
      );
  }
  if (!args.length)
    for (const file of Object.keys(baseline))
      if (!files.includes(file))
        errors.push(`scripts/comment-baseline.json names ${file}, which is gone: delete the entry.`);
  if (errors.length) {
    console.error(`check-comments: ${errors.length} problem(s)\n${errors.join("\n")}`);
    process.exit(1);
  }
}
