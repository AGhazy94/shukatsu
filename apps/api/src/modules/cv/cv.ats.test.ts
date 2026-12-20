import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildCv, CV_HEADINGS, type CvDocument, type CvSectionName } from "@shukatsu/shared/rules/cv";
import { SYNTHETIC_PROFILES } from "@shukatsu/shared/testing/profiles";
import { afterAll, describe, expect, it, vi } from "vitest";
import { cvHtml } from "@/modules/cv/cv-template";
import { chromeCandidates, findChrome, printPdf } from "@/modules/cv/render-pdf";
import { type AtsExpected, atsChecks, hasPoppler } from "../../../test/ats-check";

const chrome = findChrome(chromeCandidates());
const runs = chrome.kind === "found" && hasPoppler();
// Printing waits on Chrome, which a loaded machine can slow well past the default timeout.
vi.setConfig({ testTimeout: 90_000 });
// ATS_OUT keeps the rendered PDFs for an outside parser.
const out = process.env.ATS_OUT ?? mkdtempSync(join(tmpdir(), "shukatsu-ats-"));
afterAll(() => {
  if (!process.env.ATS_OUT) rmSync(out, { recursive: true, force: true });
});

const SECTIONS: CvSectionName[] = [
  "summary",
  "experience",
  "projects",
  "education",
  "certifications",
  "skills",
  "languages",
];
const filled = (doc: CvDocument, s: CvSectionName) => {
  const value = doc[s];
  return typeof value === "string" ? value.length > 0 : value.length > 0;
};
const expectedOf = (doc: CvDocument): AtsExpected => ({
  name: doc.name,
  title: doc.title,
  headings: SECTIONS.filter((s) => filled(doc, s)).map((s) => CV_HEADINGS[doc.language][s]),
  jobs: doc.experience.map(({ title, where, dates }) => ({ title, where, dates })),
  contact: doc.contact,
});

describe.skipIf(!runs)("ATS: rendered CVs read back with unpdf and poppler", () => {
  for (const p of SYNTHETIC_PROFILES) {
    it(`${p.name} (${p.language}): passes every check`, async () => {
      const built = buildCv(p.facts, p);
      if (built.kind !== "cv") throw new Error(built.kind);
      const printed = await printPdf((chrome as { path: string }).path, cvHtml(built.document));
      if ("failed" in printed) throw new Error(printed.failed);
      mkdirSync(out, { recursive: true });
      const file = join(out, `${p.name}.pdf`);
      writeFileSync(file, printed.bytes);
      const checks = await atsChecks(file, expectedOf(built.document));
      expect(checks.filter((c) => !c.pass)).toEqual([]);
    });
  }
});

describe.skipIf(!hasPoppler())("ATS checks catch what they look for", () => {
  const fixture = (name: string) => new URL(`../../../test/fixtures/cv/${name}.pdf`, import.meta.url).pathname;
  const failing = async (name: string) => (await atsChecks(fixture(name))).filter((c) => !c.pass).map((c) => c.name);

  it("fails a two-column CV on one column, and a scan on real text", async () => {
    expect(await failing("two-column")).toContain("one column");
    expect(await failing("one-column")).toEqual(["dates in one format"]);
    expect(await failing("image-only")).toEqual(
      expect.arrayContaining(["real text on every page", "contact in the body"]),
    );
  });
});

// ATS_FILES (paths split by ":") scores CVs from outside the repo; ATS_REPORT gets names, checks and scores, never their text.
const outside = (process.env.ATS_FILES ?? "").split(":").filter(Boolean);
describe.skipIf(!outside.length || !hasPoppler())("ATS: CVs given in ATS_FILES", () => {
  it("scores each one", async () => {
    const report = [];
    for (const path of outside) {
      const checks = await atsChecks(path);
      report.push({
        file: path.split("/").pop(),
        score: `${checks.filter((c) => c.pass).length}/${checks.length}`,
        checks,
      });
    }
    writeFileSync(process.env.ATS_REPORT ?? join(out, "report.json"), JSON.stringify(report, null, 2));
    expect(report).toHaveLength(outside.length);
  });
});
