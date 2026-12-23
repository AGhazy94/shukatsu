// node site/build.ts [folder]: writes the site to dist/site, or to the folder given.
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { build as bundle } from "rolldown";
import { gateData } from "./demo/data.ts";
import { FACTS } from "./facts.ts";
import { DOCS, docsPage, homePage, type Page, plainPage } from "./layout.ts";
import { sitemap } from "./seo.ts";

const here = dirname(fileURLToPath(import.meta.url));
const at = (...path: string[]) => join(here, ...path);
const read = (...path: string[]) => readFileSync(at(...path), "utf8");
const escapeHtml = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;");

/** Fills {{name}} from the repository's facts; an unknown name stops the build. */
export const fill = (text: string) =>
  text.replace(/\{\{(\w+)\}\}/g, (_, name: string) => {
    const value = FACTS[name];
    if (!value) throw new Error(`No fact called ${name}`);
    return escapeHtml(value);
  });

/** A page file opens with one JSON comment that holds its title and description. */
function page(file: string, path: string): Page {
  const text = read("pages", file);
  const head = text.match(/^<!--\s*(\{[\s\S]*?\})\s*-->/);
  if (!head?.[1]) throw new Error(`pages/${file} does not open with its title and description`);
  return { path, ...JSON.parse(fill(head[1])), body: text.slice(head[0].length).trim() };
}

export async function buildSite(out: string): Promise<Page[]> {
  rmSync(out, { recursive: true, force: true });
  const write = (path: string, text: string) => {
    mkdirSync(dirname(join(out, path)), { recursive: true });
    writeFileSync(join(out, path), text);
  };

  const home = page("home.html", "");
  const docs = DOCS.map((doc) => page(`docs/${doc.file}.html`, doc.path));
  write("index.html", fill(homePage(home)));
  for (const doc of docs) write(`${doc.path}index.html`, fill(docsPage(doc)));
  write("404.html", fill(plainPage(page("404.html", "404.html"))));
  write("sitemap.xml", sitemap([home, ...docs]));

  const base = read("assets/base.css");
  for (const name of ["home.css", "docs.css"]) write(name, base + read("assets", name));
  write("site.js", read("assets/site.js"));
  write("demo.js", read("demo/demo.js"));
  write("gate-data.json", JSON.stringify(gateData()));
  await bundle({
    input: at("demo/gate-entry.ts"),
    output: { file: join(out, "gate.js"), format: "esm", minify: true },
  });

  cpSync(at("assets/icons"), out, { recursive: true });
  cpSync(at("assets/screens"), join(out, "screens"), { recursive: true });
  cpSync(at("assets/social.png"), join(out, "social.png"));
  for (const name of ["logo.svg", "mark.svg", "favicon.svg"]) cpSync(at("../apps/web/public", name), join(out, name));
  for (const name of ["Sans-Regular", "Sans-Medium", "Sans-SemiBold", "Mono-Regular"])
    cpSync(at(`../apps/web/public/fonts/IBMPlex${name}-Latin1.woff2`), join(out, `fonts/IBMPlex${name}-Latin1.woff2`));
  cpSync(at("../apps/web/public/fonts/OFL.txt"), join(out, "fonts/OFL.txt"));
  return [home, ...docs];
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const out = resolve(process.argv[2] ?? at("../dist/site"));
  const pages = await buildSite(out);
  console.log(`${pages.length} pages in ${out}`);
}
