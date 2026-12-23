// Fails when the built site and the repository disagree, or a built page is broken.
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { isDeepStrictEqual } from "node:util";
import { AskReasonSchema, BlockReasonSchema } from "../packages/shared/src/domain.ts";
import { buildSite } from "./build.ts";
import { BASE, FACTS, ORIGIN } from "./facts.ts";

const root = fileURLToPath(new URL("..", import.meta.url));
const repoFile = (path: string) => readFileSync(join(root, path), "utf8");
const fact = (name: string): string => {
  const value = FACTS[name];
  if (!value) throw new Error(`site/facts.ts has no ${name}`);
  return value;
};
const problems: string[] = [];
const fail = (file: string, problem: string) => problems.push(`${file}: ${problem}`);
const listFiles = (folder: string) =>
  readdirSync(folder, { recursive: true, encoding: "utf8" })
    .map((file) => file.replaceAll("\\", "/"))
    .sort();
const matches = (text: string, pattern: RegExp) => [...text.matchAll(pattern)].map((m) => m[1] ?? "");

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', nbsp: " ", mdash: "—" };
const decode = (html: string) =>
  html
    .replace(/&#(x?)([0-9a-f]+);/gi, (_, hex: string, n: string) =>
      String.fromCodePoint(Number.parseInt(n, hex ? 16 : 10)),
    )
    .replace(/&(\w+);/g, (all, name: string) => ENTITIES[name] ?? all);
const INLINE = /<\/?(?:a|b|code|em|i|kbd|mark|span|strong)\b[^>]*>/g;
const textOf = (html: string) =>
  decode(html.replace(INLINE, "").replace(/<[^>]+>/g, " "))
    .replace(/\s+/g, " ")
    .trim();

type Tag = { name: string; attributes: Record<string, string> };
const tagsOf = (html: string): Tag[] =>
  [...html.matchAll(/<([a-z][\w-]*)((?:\s+[\w:-]+(?:="[^"]*")?)*)\s*\/?>/gi)].map(([, name = "", rest = ""]) => ({
    name: name.toLowerCase(),
    attributes: Object.fromEntries(
      [...rest.matchAll(/([\w:-]+)(?:="([^"]*)")?/g)].map(([, key = "", value = ""]) => [key, decode(value)]),
    ),
  }));

function checkSources() {
  const typed: [RegExp, string][] = [
    [new RegExp(`\\b${fact("version").replaceAll(".", "\\.")}\\b`), "{{version}}"],
    [/shukatsu@\d/, "{{version}}"],
    [/\bversion \d+\.\d+\.\d+/i, "{{version}}"],
    [new RegExp(`\\b${fact("nodeMin").replaceAll(".", "\\.")}\\b`), "{{nodeMin}}"],
    [/\bNode(?:\.js)? v?\d/, "{{nodeMin}}"],
    [/\b\d+ (?:MCP )?tools\b/, "{{toolCount}}"],
  ];
  for (const name of ["installClaudeCode", "installCodex"])
    for (const line of fact(name).split("\n"))
      typed.push([new RegExp(line.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")), `{{${name}}}`]);

  for (const file of listFiles(join(root, "site/pages")).filter((f) => f.endsWith(".html"))) {
    // Older changelog entries keep the version they were written for.
    const rules = file === "docs/changelog.html" ? typed.slice(1, 2) : typed;
    repoFile(`site/pages/${file}`)
      .split("\n")
      .forEach((line, i) => {
        for (const [pattern, name] of rules) {
          const found = line.match(pattern)?.[0];
          if (found) fail(`site/pages/${file}:${i + 1}`, `"${found}" is typed by hand; use ${name}`);
        }
      });
  }
}

function checkFacts(file: string, html: string) {
  const described = tagsOf(html).map((tag) => (tag.name === "meta" ? (tag.attributes.content ?? "") : ""));
  const text = `${textOf(html)} ${described.join(" ")}`;
  const claims: [string, RegExp, string][] = [
    ["shukatsu@", /shukatsu@(\d+\.\d+\.\d+[\w.-]*)/g, fact("version")],
    ["softwareVersion", /"softwareVersion":\s*"([^"]+)"/g, fact("version")],
    ["Node.js", /\bNode(?:\.js)? v?(\d+(?:\.\d+)*)/g, fact("nodeMin")],
    ["the tool count", /\b(\d+) (?:MCP )?tools\b/g, fact("toolCount")],
  ];
  if (file !== "docs/changelog/index.html") claims.push(["Version", /\bversion (\d+\.\d+\.\d+)/gi, fact("version")]);
  for (const [name, pattern, right] of claims)
    for (const shown of matches(text, pattern))
      if (shown !== right) fail(file, `says ${name} ${shown}, the repository says ${right}`);
}

function checkChangelog(html: string) {
  const newest = matches(html, /<h[23][^>]*>([\s\S]*?)<\/h[23]>/g)
    .map((heading) => textOf(heading).match(/\d+\.\d+\.\d+/)?.[0])
    .find(Boolean);
  if (newest !== fact("version"))
    fail("docs/changelog/index.html", `newest entry is ${newest ?? "missing"}, package.json says ${fact("version")}`);
}

function knownCommands(): Set<string> {
  const readme = repoFile("README.md");
  const blocks = matches(readme, /```\w*\n([\s\S]*?)```/g).flatMap((block) => block.split("\n"));
  const spans = matches(readme.replace(/```[\s\S]*?```/g, ""), /`([^`\n]+)`/g);
  const facts = Object.values(FACTS).flatMap((value) => value.split("\n"));
  return new Set([...blocks, ...spans, ...facts].map((line) => line.trim().replace(/^\$ /, "")));
}

function checkCommands(file: string, html: string, known: Set<string>) {
  for (const [, open = "", body = ""] of html.matchAll(/<pre([^>]*)>([\s\S]*?)<\/pre>/g)) {
    if (!/class="[^"]*\bcmd\b/.test(open)) continue;
    for (const line of decode(body.replace(/<[^>]+>/g, "")).split("\n")) {
      const command = line.trim().replace(/^\$ /, "");
      if (command && !known.has(command))
        fail(file, `shows the command "${command}", which is not in README.md or site/facts.ts`);
    }
  }
}

async function checkGate(out: string, home: string) {
  const { gate } = await import(pathToFileURL(join(out, "gate.js")).href);
  const data = JSON.parse(readFileSync(join(out, "gate-data.json"), "utf8"));
  const { cases } = JSON.parse(repoFile("site/capture/gate.json"));
  const rows = matches(home, /(<li\b[^>]*\bdata-case="[\s\S]*?<\/li>)/g).map((html) => ({
    html,
    shown: tagsOf(html)[0]?.attributes ?? {},
  }));

  for (const { id, output } of cases) {
    const { kind, reason, reasons } = output.result;
    const recorded = { kind, reasons: reasons ?? (reason ? [reason] : []) };
    const job = data.cases.find((c: { id: string }) => c.id === id)?.job;
    if (!job) {
      fail("gate-data.json", `has no case ${id}`);
      continue;
    }
    const answer = gate({ ...data, job });
    const built = { kind: answer.kind, reasons: answer.reasons ?? (answer.reason ? [answer.reason] : []) };
    if (!isDeepStrictEqual(built, recorded))
      fail("gate.js", `${id} answers ${JSON.stringify(built)}, the recorded answer is ${JSON.stringify(recorded)}`);

    const found = rows.filter(({ shown }) => shown["data-case"] === id);
    const row = found[0];
    if (!row || found.length > 1) {
      fail("index.html", `shows recorded case ${id} ${found.length} times, not once`);
      continue;
    }
    const verdict = textOf(row.html.match(/<span class="verdict"[^>]*>([\s\S]*?)<\/span>/)?.[1] ?? "");
    for (const [name, value, right] of [
      ["data-answer", row.shown["data-answer"], kind],
      ["data-code", row.shown["data-code"], recorded.reasons[0]?.code ?? ""],
      ["verdict", verdict, kind],
    ])
      if (value !== right) fail("index.html", `case ${id} has ${name} "${value}", the recorded answer is "${right}"`);
  }
  for (const { shown } of rows)
    if (!cases.some((c: { id: string }) => c.id === shown["data-case"]))
      fail("index.html", `shows case ${shown["data-case"]}, which site/capture/gate.json does not record`);
}

/** The first answer a visitor sees is typed into the page, so it is held to the recorded one. */
function checkHero(home: string) {
  const { cases } = JSON.parse(repoFile("site/capture/gate.json"));
  const { kind, reason } = cases.find((c: { id: string }) => c.id === "blocked-avoid-list").output.result;
  const stamp = home.match(/<div class="stamp[^>]*data-stamp[^>]*data-kind="(\w+)"[^>]*>([\s\S]*?)<\/div>/);
  if (stamp?.[1] !== kind || textOf(stamp?.[2] ?? "") !== kind)
    fail("index.html", `the hero's stamp says "${textOf(stamp?.[2] ?? "")}", the recorded answer is "${kind}"`);
  const shown = textOf(home.match(/<p[^>]*data-reason[^>]*>([\s\S]*?)<\/p>/)?.[1] ?? "");
  if (!shown.includes(`“${reason.hit.entry}”`))
    fail("index.html", `the hero's reason does not name “${reason.hit.entry}”: "${shown}"`);
}

/** Every reason and error code the docs name exists, and every reason the gate can give is explained. */
function checkCodes(pages: Map<string, string>) {
  const codesIn = (html: string) => new Set(matches(html, /<dt>[^<]*<code>(\w+)<\/code><\/dt>/g));
  const listed = (schema: { options: readonly { shape: { code: { value: string } } }[] }) =>
    schema.options.map((option) => option.shape.code.value);
  const sections = (pages.get("docs/rules/index.html") ?? "").split(/<h2 id="/);
  for (const [id, codes] of [
    ["blocked", listed(BlockReasonSchema)],
    ["ask", listed(AskReasonSchema)],
  ] as const) {
    const shown = codesIn(sections.find((part) => part.startsWith(`${id}"`)) ?? "");
    for (const code of codes)
      if (!shown.has(code)) fail("docs/rules/index.html", `leaves out the ${id} reason ${code}`);
    for (const code of shown)
      if (!codes.includes(code)) fail("docs/rules/index.html", `names ${code}, which is no ${id} reason`);
  }
  const errors = new Set(matches(repoFile("packages/shared/src/tools.ts"), /\be\("(\w+)"/g));
  for (const code of codesIn(pages.get("docs/troubleshooting/index.html") ?? ""))
    if (!errors.has(code)) fail("docs/troubleshooting/index.html", `names ${code}, which no tool returns`);
}

function checkColours() {
  const colours = (css: string) =>
    css.replace(/\/\*[\s\S]*?\*\//g, "").match(/#[0-9a-f]{3,8}\b|\b(?:rgb|hsl|hwb|lab|lch|oklab|oklch)a?\([^)]*\)/gi) ??
    [];
  const tokens = new Set(colours(repoFile("apps/web/src/styles/tokens.css")).map((c) => c.toLowerCase()));
  for (const name of ["base.css", "home.css", "docs.css"])
    for (const colour of new Set(colours(repoFile(`site/assets/${name}`))))
      if (!tokens.has(colour.toLowerCase()))
        fail(`site/assets/${name}`, `${colour} is not a colour in apps/web/src/styles/tokens.css`);
}

type Reference = { url: string; loads: boolean };
const LINKS_ONLY = /^(?:canonical|alternate|author|license|me|next|prev)$/;

function referencesOf(html: string): Reference[] {
  const found: Reference[] = [];
  for (const { name, attributes: a } of tagsOf(html)) {
    if (a.href !== undefined) found.push({ url: a.href, loads: name === "link" && !LINKS_ONLY.test(a.rel ?? "") });
    for (const url of [a.src, a.poster, a.data, a.action]) if (url) found.push({ url, loads: true });
    for (const url of (a.srcset ?? "").split(",").map((part) => part.trim().split(/\s+/)[0]))
      if (url) found.push({ url, loads: true });
    if (name === "meta" && /^(?:og:(?:image|url)|twitter:image)$/.test(a.property ?? a.name ?? ""))
      found.push({ url: a.content ?? "", loads: false });
  }
  return [...found, ...cssReferences(html)];
}
const cssReferences = (css: string): Reference[] =>
  [...matches(css, /url\(\s*["']?([^"')]+)/g), ...matches(css, /@import\s+["']([^"']+)/g)].map((url) => ({
    url,
    loads: true,
  }));
const scriptReferences = (js: string): Reference[] =>
  [
    ...matches(js, /\b(?:import|fetch)\(\s*["'`]([^"'`]+)/g),
    ...matches(js, /\bfrom\s*["']((?:\.|https?:)[^"']+)/g),
    ...matches(js, /new URL\(\s*["'`]([^"'`]+)["'`],\s*import\.meta\.url/g),
  ].map((url) => ({ url, loads: true }));

function checkReferences(out: string, files: string[]) {
  const ids = new Map<string, Set<string>>();
  const idsOf = (file: string) => {
    const known = ids.get(file) ?? new Set(matches(readFileSync(join(out, file), "utf8"), /\sid="([^"]+)"/g));
    ids.set(file, known);
    return known;
  };
  const blob = `${fact("repo")}/blob/main/`;

  for (const file of files.filter((f) => /\.(?:html|css|js)$/.test(f))) {
    const text = readFileSync(join(out, file), "utf8");
    const page = new URL(BASE + file.replace(/(^|\/)index\.html$/, "$1"), ORIGIN);
    const references = file.endsWith(".html")
      ? referencesOf(text)
      : file.endsWith(".css")
        ? cssReferences(text)
        : scriptReferences(text);
    for (const { url, loads } of references) {
      if (url.startsWith("data:")) continue;
      if (!URL.canParse(url, page)) {
        fail(file, `"${url}" is not an address`);
        continue;
      }
      const target = new URL(url, page);
      if (target.origin !== ORIGIN) {
        if (loads) fail(file, `loads ${url} from another site`);
        else if (url.startsWith(blob)) {
          const path = decodeURIComponent(url.slice(blob.length).replace(/[?#].*/, ""));
          if (!existsSync(join(root, path))) fail(file, `links to ${path}, which the repository does not have`);
        }
        continue;
      }
      if (!target.pathname.startsWith(BASE)) {
        fail(file, `${url} is outside ${BASE}`);
        continue;
      }
      const path = decodeURIComponent(target.pathname.slice(BASE.length));
      const built = path === "" || path.endsWith("/") ? `${path}index.html` : path;
      if (!files.includes(built) || !/\.\w+$/.test(built)) fail(file, `${url} leads to nothing in the built site`);
      else if (target.hash.length > 1 && !idsOf(built).has(decodeURIComponent(target.hash.slice(1))))
        fail(file, `${url} points to an id that ${built} does not have`);
    }
  }
}

function checkMarkup(file: string, html: string) {
  // The checks skip a tag tagsOf cannot read, so an unread tag is itself a problem.
  const markup = html.replace(/(<script\b[^>]*>)[\s\S]*?<\/script>/g, "$1").replace(/<!--[\s\S]*?-->/g, "");
  const opened = matches(markup, /<([a-z][\w-]*)/gi).length;
  const read = tagsOf(markup).length;
  if (opened !== read) fail(file, `${opened - read} tags have attributes without double quotes, or an unescaped <`);
}

function checkHeads(pages: Map<string, string>) {
  const seen = new Map<string, string>();
  for (const [file, html] of pages) {
    const tags = tagsOf(html);
    const canonicals = tags.filter((t) => t.name === "link" && t.attributes.rel === "canonical");
    const parts: [string, string[]][] = [
      ["h1", matches(html, /<h1[^>]*>([\s\S]*?)<\/h1>/g).map(textOf)],
      ["title", matches(html, /<title>([\s\S]*?)<\/title>/g).map(textOf)],
      [
        "description",
        tags
          .filter((t) => t.name === "meta" && t.attributes.name === "description")
          .map((t) => t.attributes.content ?? ""),
      ],
      ["canonical", canonicals.map((t) => t.attributes.href ?? "")],
    ];
    for (const [name, values] of parts) {
      // An error page has no address of its own, so it may leave the canonical out.
      if (file === "404.html" && name === "canonical" && values.length === 0) continue;
      if (values.length !== 1 || !values[0]) fail(file, `has ${values.filter(Boolean).length} ${name}, not one`);
      for (const value of values) {
        const other = seen.get(`${name} ${value}`);
        if (value && other) fail(file, `has the same ${name} as ${other}: "${value}"`);
        seen.set(`${name} ${value}`, file);
      }
    }
    const own = ORIGIN + BASE + file.replace(/(^|\/)index\.html$/, "$1");
    const canonical = canonicals[0]?.attributes.href;
    if (canonical && canonical !== own) fail(file, `canonical is ${canonical}, the page is ${own}`);

    for (const json of matches(html, /<script[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g))
      try {
        JSON.parse(json);
      } catch (error) {
        fail(file, `JSON-LD does not parse: ${(error as Error).message}`);
      }
  }
}

function checkSitemap(xml: string, files: Iterable<string>) {
  const listed = matches(xml, /<loc>([^<]+)<\/loc>/g).map((url) => decode(url.trim()));
  const built = [...files].filter((f) => f !== "404.html").map((f) => ORIGIN + BASE + f.replace(/index\.html$/, ""));
  for (const url of built) if (!listed.includes(url)) fail("sitemap.xml", `leaves out ${url}`);
  for (const url of listed) if (!built.includes(url)) fail("sitemap.xml", `lists ${url}, which is not a page`);
  if (new Set(listed).size !== listed.length) fail("sitemap.xml", "lists a page twice");
}

const out = mkdtempSync(join(tmpdir(), "shukatsu-site-"));
try {
  await buildSite(out);
  const files = listFiles(out);
  const pages = new Map(files.filter((f) => f.endsWith(".html")).map((f) => [f, readFileSync(join(out, f), "utf8")]));
  const known = knownCommands();

  checkSources();
  for (const [file, html] of pages) {
    checkMarkup(file, html);
    checkFacts(file, html);
    checkCommands(file, html, known);
    if (html.includes("{{")) fail(file, "still holds an unfilled {{");
  }
  for (const file of files.filter((f) => /\.html$|^(?:site|demo)\.js$/.test(f))) {
    const at = decode(readFileSync(join(out, file), "utf8")).match(/.{0,40}—.{0,40}/)?.[0];
    if (at) fail(file, `has an em dash in "${at.trim()}"`);
  }
  checkChangelog(pages.get("docs/changelog/index.html") ?? "");
  await checkGate(out, pages.get("index.html") ?? "");
  checkHero(pages.get("index.html") ?? "");
  checkCodes(pages);
  checkColours();
  checkReferences(out, files);
  checkHeads(pages);
  checkSitemap(readFileSync(join(out, "sitemap.xml"), "utf8"), pages.keys());
} finally {
  rmSync(out, { recursive: true, force: true });
}

if (problems.length) {
  console.error(`site/check: ${problems.length} problem(s)\n${problems.join("\n")}`);
  process.exit(1);
}
