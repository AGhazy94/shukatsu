// AGENTS.md is the one agent source: Codex reads only it, and Claude Code reads only CLAUDE.md, so CLAUDE.md must import it and add nothing.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

const root = new URL("..", import.meta.url).pathname;
const claude = join(root, "CLAUDE.md");
const agents = join(root, "AGENTS.md");

const errors: string[] = [];
if (!existsSync(agents)) errors.push("AGENTS.md is missing: it holds every agent rule.");
if (existsSync(claude)) {
  const lines = readFileSync(claude, "utf8")
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines[0] !== "@AGENTS.md") errors.push('CLAUDE.md must start with the line "@AGENTS.md".');
  const extra = lines.slice(1);
  if (extra.length)
    errors.push(
      `CLAUDE.md holds ${extra.length} line(s) besides "@AGENTS.md" (first: "${extra[0]?.slice(0, 80)}"). Move them into AGENTS.md, so Codex and Claude Code follow the same rules.`,
    );
}
if (errors.length) {
  console.error(`check-agents: ${errors.length} problem(s)\n${errors.join("\n")}`);
  process.exit(1);
}
