// Fails when a release tag and the versions the README, the plugin and the packages name differ.
// Usage: node scripts/check-release.ts v0.1.1
import { readFileSync } from "node:fs";
import { join } from "node:path";

const root = new URL("..", import.meta.url).pathname;
const read = (file: string) => readFileSync(join(root, file), "utf8");
const version = process.argv[2]?.replace(/^v/, "") ?? "";
const wrong: string[] = [];

for (const file of ["package.json", "apps/api/package.json"])
  if (JSON.parse(read(file)).version !== version) wrong.push(`${file} is at ${JSON.parse(read(file)).version}`);
for (const file of ["README.md", "SECURITY.md", "plugins/shukatsu/mcp.json"])
  for (const [, named] of read(file).matchAll(/shukatsu@(\d+\.\d+\.\d+)/g))
    if (named !== version) wrong.push(`${file} names shukatsu@${named}`);

if (wrong.length) {
  console.error(`The release tag says ${version || "nothing"}, but:\n${[...new Set(wrong)].join("\n")}`);
  process.exit(1);
}
