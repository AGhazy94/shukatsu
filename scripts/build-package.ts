// Builds the published `shukatsu` package: one bundled file with every dependency inside, the migrations and the web app.
// Usage: node scripts/build-package.ts [--out <dir>] [--skip-web]
import { execFileSync } from "node:child_process";
import { chmodSync, cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import { rolldown } from "rolldown";

const root = new URL("..", import.meta.url).pathname;
const arg = (name: string) => {
  const i = process.argv.indexOf(name);
  return i < 0 ? undefined : process.argv[i + 1];
};
const out = arg("--out") ?? join(root, "dist/shukatsu");
const api = JSON.parse(readFileSync(join(root, "apps/api/package.json"), "utf8"));
const webDist = join(root, "apps/web/dist");

if (!process.argv.includes("--skip-web"))
  execFileSync("pnpm", ["--filter", "@shukatsu/web", "build"], { cwd: root, stdio: ["ignore", "ignore", "inherit"] });
if (!existsSync(join(webDist, "index.html"))) throw new Error(`no web build at ${webDist}`);

rmSync(out, { recursive: true, force: true });
const bundle = await rolldown({
  input: join(root, "apps/api/src/cli.ts"),
  platform: "node",
  tsconfig: join(root, "apps/api/tsconfig.json"),
  logLevel: "warn",
});
const { output } = await bundle.write({ file: join(out, "dist/shukatsu.js"), format: "esm", codeSplitting: false });
await bundle.close();

const modules = output.flatMap((chunk) => (chunk.type === "chunk" ? chunk.moduleIds : []));
const testOnly = modules.filter((id) => /\.test\.|\/testing\/|\/test\/|\/tsx\/|\/vitest\//.test(id));
if (testOnly.length) throw new Error(`test code reached the bundle:\n${testOnly.join("\n")}`);
if (output.length !== 1) throw new Error(`expected one file, got ${output.map((o) => o.fileName).join(", ")}`);
const code = readFileSync(join(out, "dist/shukatsu.js"), "utf8");
const bare = [...code.matchAll(/^import\s.*?from\s+"([^"]+)"/gm)]
  .map((m) => m[1])
  .filter((s) => !s.startsWith("node:"));
if (bare.length) throw new Error(`the bundle still imports packages it should carry: ${bare.join(", ")}`);

cpSync(join(root, "apps/api/src/lib/db/migrations"), join(out, "dist/migrations"), { recursive: true });
cpSync(join(root, "apps/api/src/mcp/icon.png"), join(out, "dist/icon.png"));
cpSync(webDist, join(out, "dist/web"), { recursive: true });

// The bundle carries other packages' code, so their license texts ship with it.
const notices = new Map<string, string>();
for (const id of modules) {
  const at = id.lastIndexOf("/node_modules/");
  if (at < 0) continue;
  const rest = id.slice(at + "/node_modules/".length).split("/");
  const pkgDir = id.slice(0, at + "/node_modules/".length) + rest.slice(0, rest[0]?.startsWith("@") ? 2 : 1).join("/");
  if (notices.has(pkgDir)) continue;
  const pkg = JSON.parse(readFileSync(join(pkgDir, "package.json"), "utf8"));
  const file = ["LICENSE", "LICENSE.md", "LICENSE.txt", "license", "LICENCE", "LICENSE-MIT"]
    .map((f) => join(pkgDir, f))
    .find(existsSync);
  // unpdf vendors pdf.js and its decoders and keeps their notices in dist/licenses.
  const vendored = join(pkgDir, "dist/licenses");
  const extra = existsSync(vendored)
    ? readdirSync(vendored).map((f) => `\n${f}\n\n${readFileSync(join(vendored, f), "utf8").trim()}\n`)
    : [];
  notices.set(
    pkgDir,
    `${pkg.name}@${pkg.version} (${pkg.license ?? "see text"})\n\n${file ? readFileSync(file, "utf8").trim() : `License: ${pkg.license}`}\n${extra.join("")}`,
  );
}
const thirdParty = [...notices.values()].sort();
writeFileSync(join(out, "THIRD-PARTY-LICENSES.txt"), `${thirdParty.join(`\n${"-".repeat(72)}\n\n`)}`);

const pkg = {
  name: "shukatsu",
  version: api.version,
  description: api.description,
  keywords: api.keywords,
  author: api.author,
  license: api.license,
  homepage: api.homepage,
  repository: api.repository,
  bugs: api.bugs,
  type: "module",
  engines: api.engines,
  bin: { shukatsu: "bin/shukatsu.js" },
};
writeFileSync(join(out, "package.json"), `${JSON.stringify(pkg, null, 2)}\n`);
mkdirSync(join(out, "bin"), { recursive: true });
writeFileSync(
  join(out, "bin/shukatsu.js"),
  `#!/usr/bin/env node
// stdout carries only MCP protocol messages, so console output goes to stderr before the bundle loads.
console.log = console.error;
console.info = console.error;
console.debug = console.error;
const sqlite = await import("node:sqlite").catch(() => ({}));
if (sqlite.DatabaseSync && sqlite.backup) await import("../dist/shukatsu.js");
else {
  console.error(
    "Shukatsu cannot run on this Node.js. You have Node " + process.version + ", and it lacks the built-in SQLite that Shukatsu keeps your data in.\\nInstall the newest Node.js from https://nodejs.org, then restart your AI client.",
  );
  process.exitCode = 1;
}
`,
);
chmodSync(join(out, "bin/shukatsu.js"), 0o755);
for (const file of ["README.md", "LICENSE"])
  if (existsSync(join(root, file))) cpSync(join(root, file), join(out, file));

const size = (path: string) => readFileSync(path).length;
process.stderr.write(
  `built ${relative(root, out) || out}: shukatsu@${pkg.version}, bundle ${size(join(out, "dist/shukatsu.js"))} B from ${modules.length} modules, ${thirdParty.length} bundled packages\n`,
);
