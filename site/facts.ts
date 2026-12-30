import { readFileSync } from "node:fs";
import { BUILTIN_SITES } from "../apps/api/src/modules/sites/builtin-guides.ts";

const root = new URL("..", import.meta.url);
const read = (path: string) => readFileSync(new URL(path, root), "utf8");
const pkg = JSON.parse(read("package.json"));
const api = JSON.parse(read("apps/api/package.json"));
const readme = read("README.md");

/** The first shell block under a README heading, so the site shows the commands the README does. */
function commands(heading: string): string {
  const section = readme.split(new RegExp(`^### ${heading}$`, "m"))[1];
  const block = section?.match(/```sh\n([\s\S]*?)```/)?.[1]?.trim();
  if (!block) throw new Error(`README.md has no shell block under "### ${heading}"`);
  return block;
}

const names = (sites: typeof BUILTIN_SITES) => {
  const all = sites.map((site) => site.name);
  return all.length < 2 ? all.join("") : `${all.slice(0, -1).join(", ")} and ${all.at(-1)}`;
};
const version: string = pkg.version;

/** Where the site is served. A domain of its own changes these two lines. */
export const ORIGIN = "https://aghazy94.github.io";
export const BASE = "/shukatsu/";

/** Every value a page may show that the repository also states. Pages use them as {{name}}. */
export const FACTS: Record<string, string> = {
  base: BASE,
  version,
  nodeMin: api.engines.node.replace(">=", ""),
  toolCount: String((read("packages/shared/src/tools.ts").match(/^export const \w+ = tool\(/gm) ?? []).length),
  sites: names(BUILTIN_SITES),
  siteCount: ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight"][BUILTIN_SITES.length] ?? "",
  untestedSites: names(BUILTIN_SITES.filter((site) => site.content.tested.kind === "not_tested")),
  repo: api.repository.url.replace(/^git\+|\.git$/g, ""),
  author: api.author.url,
  donate: read(".github/FUNDING.yml").match(/https:[^"\]]+/)?.[0] ?? "",
  installClaudeCode: commands("Claude Code"),
  installCodex: commands("Codex"),
  installAny: commands("Cursor, OpenCode, Grok Build and other apps"),
  installOpenCode: `opencode mcp add shukatsu --global -- npx -y shukatsu@${version} mcp`,
  installGrok: `grok mcp add shukatsu -- npx -y shukatsu@${version} mcp`,
  installHermes: `hermes mcp add shukatsu --command npx --args -y shukatsu@${version} mcp`,
  cursorLink: `cursor://anysphere.cursor-deeplink/mcp/install?name=shukatsu&config=${encodeURIComponent(
    Buffer.from(JSON.stringify({ command: "npx", args: ["-y", `shukatsu@${version}`, "mcp"] })).toString("base64"),
  )}`,
  mcpConfig: `{
  "mcpServers": {
    "shukatsu": {
      "command": "npx",
      "args": ["-y", "shukatsu@${version}", "mcp"]
    }
  }
}`,
  doctor: `npx -y shukatsu@${version} doctor`,
  open: `npx -y shukatsu@${version} open`,
  // Other projects' commands, from code.claude.com/docs/en/chrome and Playwright MCP's README, read 2026-12-23.
  claudeChrome: "claude --chrome",
  claudeChromeUploads: 'claude --chrome --add-dir ~/Shukatsu --allowedTools "Read(~/Shukatsu/**)"',
  anyBrowser: 'npx -y add-mcp@2.8.0 "npx -y @playwright/mcp@latest" --name playwright --global',
  hermesBrowser: "browser:\n  headed: true",
  codexBrowser: 'codex mcp add playwright npx "@playwright/mcp@latest"',
};
