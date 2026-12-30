#!/usr/bin/env node
// Usage: node site/social/readme.mjs [folder]   (writes the README's pictures to .github/assets, or the folder given)
// Run site/capture/capture.mjs first: the pictures show its screens and its recorded answers.
import { copyFileSync, cpSync, existsSync, mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { buildSite } from "../build.ts";

const here = (path) => fileURLToPath(new URL(path, import.meta.url));
const { chromium } = createRequire(new URL("../../e2e/package.json", import.meta.url))("@playwright/test");
const out = resolve(process.argv[2] ?? here("../../.github/assets"));
const screens = here("../capture/screens");
if (!existsSync(screens)) throw new Error("There are no screens. Run node site/capture/capture.mjs first.");
const { cases } = JSON.parse(readFileSync(here("../capture/gate.json"), "utf8"));
const answers = Object.fromEntries(
  cases.map(({ id, title, company, output }) => [id, { title, company, kind: output.result.kind }]),
);

const site = mkdtempSync(join(tmpdir(), "shukatsu-readme-"));
await buildSite(site);
for (const name of ["readme.html", "readme.css"]) copyFileSync(here(name), join(site, name));
cpSync(screens, join(site, "captured"), { recursive: true });

const browser = await chromium.launch();
try {
  for (const theme of ["light", "dark"]) {
    const page = await browser.newPage({
      viewport: { width: 1280, height: 900 },
      deviceScaleFactor: 1.5,
      colorScheme: theme,
      reducedMotion: "reduce",
    });
    await page.route("**/*", (route) => route.fulfill({ path: join(site, new URL(route.request().url()).pathname) }));
    await page.goto("http://site.test/readme.html");
    await page.evaluate(
      async ({ answers, theme }) => {
        for (const slip of document.querySelectorAll("[data-case]")) {
          const { title, company, kind } = answers[slip.dataset.case];
          slip.querySelector("b").textContent = title;
          slip.querySelector("i").textContent = company;
          slip.insertAdjacentHTML("beforeend", `<div class="stamp" data-kind="${kind}"><span>${kind}</span></div>`);
        }
        const images = [...document.querySelectorAll("[data-screen]")];
        for (const img of images) img.src = `captured/${img.dataset.screen}-${theme}.png`;
        await Promise.all(images.map((img) => img.decode()));
        await document.fonts.ready;
      },
      { answers, theme },
    );
    for (const name of ["hero", "round", "screens"]) {
      const file = join(out, `readme-${name}-${theme}.png`);
      await page.locator(`#${name}`).screenshot({ path: file });
      console.log(`${file}: ${Math.round(statSync(file).size / 1024)} KB`);
    }
    await page.close();
  }
} finally {
  await browser.close();
  rmSync(site, { recursive: true, force: true });
}
