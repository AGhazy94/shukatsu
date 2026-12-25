// Prints `on_npm=true` or `on_npm=false` for this repository's version, for the Pages workflow. Any other npm error fails.
import { readFileSync } from "node:fs";
import { join } from "node:path";

const root = new URL("..", import.meta.url).pathname;
const version = process.argv[2] ?? JSON.parse(readFileSync(join(root, "package.json"), "utf8")).version;
const answer = await fetch(`https://registry.npmjs.org/shukatsu/${version}`);
if (!answer.ok && answer.status !== 404) {
  console.error(`npm answered ${answer.status} for shukatsu@${version}`);
  process.exit(1);
}
if (!answer.ok) console.error(`::notice::shukatsu@${version} is not on npm yet, so the site stays as it is.`);
console.log(`on_npm=${answer.ok}`);
