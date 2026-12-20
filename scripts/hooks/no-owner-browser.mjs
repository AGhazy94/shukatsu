#!/usr/bin/env node
// Claude Code PreToolUse hook for Bash: exit 2 refuses a command that would open the owner's own browsers.
import { readFileSync } from "node:fs";

const BLOCKED = [
  {
    pattern: /\bopen\s+(-[a-zA-Z]+\s+)*(-a\s+\S|["']?https?:\/\/|\S+\.html?\b)/,
    what: "`open` with a browser, a URL or a page",
  },
  {
    pattern: /\b(osascript|safaridriver|xdg-open)\b/,
    what: "a desktop browser through osascript, safaridriver or xdg-open",
  },
  { pattern: /\bclaude\b[^|;&]*\s--chrome\b/, what: "Claude in Chrome, which drives the owner's Chrome" },
];
const SHUKATSU_OPEN = /\bshukatsu(\.js)?\s+open\b/;
const OPTED_OUT = /SHUKATSU_NO_BROWSER=1|SHUKATSU_OPENER=/;

// Words inside quotes or a heredoc are data (a commit message, a note), not a command that runs.
function commandWords(command) {
  return command
    .replace(/<<-?\s*(['"]?)(\w+)\1[^\n]*\n[\s\S]*?\n\s*\2\s*(?=\n|$)/g, " ")
    .replace(/'[^']*'|"(?:[^"\\]|\\.)*"/g, " ");
}

export function refusal(rawCommand) {
  const command = commandWords(rawCommand);
  for (const b of BLOCKED) if (b.pattern.test(command)) return b.what;
  if (SHUKATSU_OPEN.test(command) && !OPTED_OUT.test(command)) return "`shukatsu open` without SHUKATSU_NO_BROWSER=1";
  return null;
}

if (import.meta.main) {
  const command = JSON.parse(readFileSync(0, "utf8")).tool_input?.command ?? "";
  const what = refusal(command);
  if (what) {
    console.error(
      `Refused: ${what} opens the owner's own browser. Use Playwright's bundled Chromium in a fresh context (e2e/tests/app.ts), or set SHUKATSU_NO_BROWSER=1 or SHUKATSU_OPENER.`,
    );
    process.exit(2);
  }
}
