#!/usr/bin/env node
// Prints the board person's synthetic CVs, one per target title, with Playwright's Chromium (a throwaway profile).
// Run: node test/fake-board/make-resume.mjs [file.pdf …]  (needs `pnpm --filter e2e exec playwright install chromium` once)
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { PROFILE } from "./data.mjs";

const { chromium } = createRequire(new URL("../../e2e/package.json", import.meta.url))("@playwright/test");
const wanted = process.argv.slice(2);
const p = PROFILE;
const ROLE = {
  "layla-example-cv.pdf": "Frontend Engineer",
  "Layla-Example-FullStack.pdf": "Full Stack Engineer",
  "Layla-Example-AI.pdf": "AI Engineer",
};
const html = (role) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><style>
@page { size: A4; margin: 18mm; }
body { font-family: Helvetica, Arial, sans-serif; font-size: 10.5pt; line-height: 1.35; color: #111; margin: 0; }
h1 { font-size: 20pt; margin: 0 0 4pt; } h2 { font-size: 12.5pt; margin: 12pt 0 4pt; text-transform: uppercase; }
p, ul { margin: 0 0 4pt; } ul { padding-left: 14pt; } .role { font-weight: bold; margin-top: 6pt; }
</style></head><body>
<h1>${p.firstName} ${p.lastName}</h1>
<p>${role} · ${p.city}, ${p.country} · ${p.email} · ${p.phone}</p>
<h2>Summary</h2>
<p>${role} with ${p.totalYears} years building web apps in React and TypeScript, with Node.js services behind them.</p>
<h2>Experience</h2>
<p class="role">${role}, Papyrus Example Apps</p>
<p>Jan 2023 – Present</p>
<ul><li>Built the customer dashboard in React, in TypeScript since 2024.</li><li>Wrote the Node.js API behind its reports.</li></ul>
<h2>Education</h2>
<p>BSc Computer Science, Example University, 2016 – 2020</p>
<h2>Skills</h2>
<p>${p.skills.map((s) => s.name).join(", ")}</p>
<h2>Languages</h2>
<p>${p.languages.map((l) => `${l.language} (${l.level})`).join(", ")}</p>
</body></html>`;

const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  for (const [file, role] of Object.entries(ROLE).filter(([f]) => !wanted.length || wanted.includes(f))) {
    const out = fileURLToPath(new URL(file, import.meta.url));
    await page.setContent(html(role));
    await page.pdf({ path: out, format: "A4", printBackground: false });
    console.log(`wrote ${out}`);
  }
} finally {
  await browser.close();
}
