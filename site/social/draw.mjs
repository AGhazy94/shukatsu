#!/usr/bin/env node
// Usage: node site/social/draw.mjs [file]   (writes site/assets/social.png, or the file given)
import { copyFileSync, mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { buildSite } from "../build.ts";

const here = (path) => fileURLToPath(new URL(path, import.meta.url));
const { chromium } = createRequire(new URL("../../e2e/package.json", import.meta.url))("@playwright/test");
const out = resolve(process.argv[2] ?? here("../assets/social.png"));
const site = mkdtempSync(join(tmpdir(), "shukatsu-social-"));
const headline = (html) => html.match(/<h1[^>]*>(.*?)<\/h1>/)?.[1];

await buildSite(site);
for (const name of ["social.html", "social.css"]) copyFileSync(here(name), join(site, name));
const read = (name) => headline(readFileSync(join(site, name), "utf8"));
if (read("social.html") !== read("index.html"))
  throw new Error("social.html and the home page have different headlines");

const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 1200, height: 630 }, colorScheme: "light" });
  // Masks and fonts do not load from file:, so the folder answers for a made-up host.
  await page.route("**/*", (route) => route.fulfill({ path: join(site, new URL(route.request().url()).pathname) }));
  await page.goto("http://site.test/social.html");
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: out });
} finally {
  await browser.close();
  rmSync(site, { recursive: true, force: true });
}
const kb = Math.round(statSync(out).size / 1024);
if (kb >= 200) throw new Error(`${out} is ${kb} KB, over the 200 KB limit`);
console.log(`${out}: 1200 by 630, ${kb} KB`);
