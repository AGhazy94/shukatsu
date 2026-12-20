#!/usr/bin/env node
// Prints the synthetic CV fixtures to PDF with headless Chrome, the same engine make_cv uses.
// Run: node apps/api/test/fixtures/cv/make-fixtures.mjs  (macOS; CHROME overrides the path)
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const chrome = process.env.CHROME ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const out = fileURLToPath(new URL(".", import.meta.url));

const page = (body, css = "") => `<!doctype html><html lang="en"><head><meta charset="utf-8"><style>
@page { size: A4; margin: 18mm; }
body { font-family: Helvetica, Arial, sans-serif; font-size: 10.5pt; line-height: 1.35; color: #111; margin: 0; }
h1 { font-size: 20pt; margin: 0 0 4pt; } h2 { font-size: 12.5pt; margin: 12pt 0 4pt; text-transform: uppercase; }
p, ul { margin: 0 0 4pt; } ul { padding-left: 14pt; } .role { font-weight: bold; margin-top: 6pt; }
${css}</style></head><body>${body}</body></html>`;

const oneColumn = page(`
<h1>Mona Ali</h1>
<p>Frontend Engineer · Cairo, Egypt · mona.ali@example.com · +20 100 000 0001</p>
<h2>Summary</h2>
<p>Frontend engineer with six years building accessible web apps in React and TypeScript.</p>
<h2>Experience</h2>
<p class="role">Senior Frontend Engineer, Nilewave Labs</p>
<p>Jan 2022 – Present</p>
<ul><li>Led the design system used by four product teams.</li><li>Cut page load time by 40 percent.</li></ul>
<p class="role">Frontend Engineer, Delta Commerce</p>
<p>Mar 2019 – Dec 2021</p>
<ul><li>Built the checkout flow in React and GraphQL.</li></ul>
<p class="role">Junior Web Developer, Pyramid Apps</p>
<p>07/2017 – 02/2019</p>
<ul><li>Shipped marketing sites for twelve clients.</li></ul>
<h2>Projects</h2>
<p>Open-source date picker with full keyboard support, 2021 – 2023.</p>
<h2>Education</h2>
<p>BSc Computer Science, Cairo University, 2013 – 2017</p>
<h2>Skills</h2>
<p>React, TypeScript, Accessibility, GraphQL, Testing Library</p>
<h2>Languages</h2>
<p>Arabic (native), English (fluent)</p>`);

const twoColumn = page(
  `<div class="grid">
<aside>
<h1>Karim Haddad</h1>
<h2>Contact</h2>
<p>karim.haddad@example.com</p><p>+971 50 000 0002</p><p>Dubai, UAE</p>
<h2>Skills</h2>
<p>Node.js</p><p>PostgreSQL</p><p>Kubernetes</p><p>Go</p>
<h2>Languages</h2>
<p>English (fluent)</p><p>French (good)</p>
</aside>
<main>
<h2>Summary</h2>
<p>Backend engineer who designs payment systems that stay up through peak sales.</p>
<h2>Experience</h2>
<p class="role">Staff Backend Engineer, Falcon Pay</p>
<p>Feb 2021 – Present</p>
<ul><li>Moved settlement from batch jobs to an event log.</li><li>Kept the ledger at 99.99 percent uptime.</li></ul>
<p class="role">Backend Engineer, Souk Online</p>
<p>Sep 2017 – Jan 2021</p>
<ul><li>Wrote the order service in Go.</li></ul>
<h2>Education</h2>
<p>MSc Software Engineering, American University of Beirut, 2015 – 2017</p>
<h2>Certifications</h2>
<p>Certified Kubernetes Administrator, 2022</p>
</main>
</div>`,
  `.grid { display: grid; grid-template-columns: 58mm 1fr; column-gap: 12mm; } aside h1 { font-size: 17pt; }`,
);

const arabic = page(`
<h1>ليلى حسن <span dir="ltr">(Layla Hassan)</span></h1>
<p>Product Designer · Riyadh, Saudi Arabia · layla.hassan@example.com</p>
<h2>Summary</h2>
<p>Product designer for bilingual Arabic and English apps.</p>
<h2>Experience</h2>
<p class="role">Senior Product Designer, <bdi>شركة النور للتقنية</bdi> (Al Noor Tech)</p>
<p>Apr 2020 – Present</p>
<ul><li>Redesigned the onboarding of a banking app for right-to-left readers.</li></ul>
<p class="role">UI Designer, Rawabi Studio</p>
<p>Jun 2017 – Mar 2020</p>
<h2>Education</h2>
<p>BA Graphic Design, <bdi>جامعة الملك سعود</bdi>, 2013 – 2017</p>
<h2>Languages</h2>
<p>العربية (اللغة الأم), English (fluent)</p>`);

// A canvas prints as a bitmap: these pages carry no text layer, like a scan.
const scan = (lines) => `<canvas width="1240" height="1600" style="width:174mm"></canvas>
<script>const c = document.querySelectorAll("canvas")[document.querySelectorAll("canvas").length - 1].getContext("2d");
c.fillStyle = "#fff"; c.fillRect(0, 0, 1240, 1600); c.fillStyle = "#222"; c.font = "36px Helvetica";
${JSON.stringify(lines)}.forEach((t, i) => c.fillText(t, 80, 120 + i * 60));</script>`;

const imageOnly = page(scan(["Omar Nabil", "Data Analyst", "Experience", "Gulf Retail, 2019 - 2024"]));

const someBlank = page(
  `<h1>Sara Mostafa</h1><p>QA Engineer · Alexandria, Egypt · sara.mostafa@example.com</p>
<h2>Experience</h2><p class="role">QA Engineer, Harbor Systems</p><p>May 2020 – Present</p>
<h2>Education</h2><p>BSc Electrical Engineering, Alexandria University, 2014 – 2019</p>
<div style="break-before: page">${scan(["Certificate of completion", "Sara Mostafa"])}</div>`,
);

const fixtures = {
  "one-column": oneColumn,
  "two-column": twoColumn,
  "arabic-name": arabic,
  "image-only": imageOnly,
  "some-pages-blank": someBlank,
};

const work = mkdtempSync(join(tmpdir(), "shukatsu-cv-fixtures-"));
try {
  for (const [name, html] of Object.entries(fixtures)) {
    const source = join(work, `${name}.html`);
    writeFileSync(source, html);
    const run = spawnSync(
      chrome,
      [
        "--headless",
        "--disable-gpu",
        "--no-pdf-header-footer",
        `--user-data-dir=${join(work, "profile")}`,
        `--print-to-pdf=${join(out, `${name}.pdf`)}`,
        `file://${source}`,
      ],
      { encoding: "utf8" },
    );
    if (run.status !== 0) throw new Error(`${name}: Chrome exited ${run.status}\n${run.stderr}`);
    console.log(`wrote ${name}.pdf`);
  }
} finally {
  rmSync(work, { recursive: true, force: true });
}
