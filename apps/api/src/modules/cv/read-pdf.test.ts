import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { readPdf } from "@/modules/cv/read-pdf";

const fixture = (name: string) =>
  new Uint8Array(readFileSync(new URL(`../../../test/fixtures/cv/${name}.pdf`, import.meta.url)));

async function read(name: string) {
  const out = await readPdf(fixture(name));
  if (out.kind !== "read") throw new Error(`expected text, got ${JSON.stringify(out)}`);
  return out;
}

const section = (out: Awaited<ReturnType<typeof read>>, heading: string) =>
  out.sections
    .filter((s) => s.heading === heading)
    .map((s) => s.text)
    .join("\n");
const flat = (text: string) => text.replace(/\s+/g, " ");

describe("readPdf on a one-column CV", () => {
  it("maps each heading to the enum in reading order, with no warnings", async () => {
    const out = await read("one-column");
    expect(out.pages).toBe(1);
    expect(out.warnings).toEqual([]);
    expect(out.sections.map((s) => [s.heading, s.title])).toEqual([
      ["contact", ""],
      ["summary", "SUMMARY"],
      ["experience", "EXPERIENCE"],
      ["projects", "PROJECTS"],
      ["education", "EDUCATION"],
      ["skills", "SKILLS"],
      ["languages", "LANGUAGES"],
    ]);
    expect(section(out, "contact")).toBe(
      "Mona Ali\nFrontend Engineer · Cairo, Egypt · mona.ali@example.com · +20 100 000 0001",
    );
    expect(section(out, "skills")).toBe("React, TypeScript, Accessibility, GraphQL, Testing Library");
  });

  it("keeps every date range next to its role", async () => {
    const experience = section(await read("one-column"), "experience").split("\n");
    for (const [role, dates] of [
      ["Senior Frontend Engineer, Nilewave Labs", "Jan 2022 – Present"],
      ["Frontend Engineer, Delta Commerce", "Mar 2019 – Dec 2021"],
      ["Junior Web Developer, Pyramid Apps", "07/2017 – 02/2019"],
    ])
      expect(experience[experience.indexOf(role as string) + 1]).toBe(dates);
    const all = flat((await read("one-column")).sections.map((s) => s.text).join("\n"));
    for (const range of ["2021 – 2023", "2013 – 2017"]) expect(all).toContain(range);
  });
});

describe("readPdf on a two-column CV", () => {
  it("reads the sidebar and the main column apart and says so", async () => {
    const out = await read("two-column");
    expect(out.warnings).toEqual(["two_columns_split"]);
    expect(out.sections.map((s) => s.heading)).toEqual([
      "contact",
      "skills",
      "languages",
      "summary",
      "experience",
      "education",
      "achievements",
    ]);
    expect(section(out, "contact")).toBe("Karim Haddad\nkarim.haddad@example.com\n+971 50 000 0002\nDubai, UAE");
    expect(section(out, "skills")).toBe("Node.js\nPostgreSQL\nKubernetes\nGo");
    expect(section(out, "languages")).toBe("English (fluent)\nFrench (good)");
    expect(section(out, "summary")).toBe(
      "Backend engineer who designs payment systems that stay up\nthrough peak sales.",
    );
    expect(section(out, "achievements")).toBe("Certified Kubernetes Administrator, 2022");
  });

  it("keeps every date range", async () => {
    const out = await read("two-column");
    expect(flat(section(out, "experience"))).toContain("Feb 2021 – Present");
    expect(flat(section(out, "experience"))).toContain("Sep 2017 – Jan 2021");
    expect(flat(section(out, "education"))).toContain("2015 – 2017");
  });
});

describe("readPdf on a CV with Arabic", () => {
  it("puts Arabic back in reading order and in plain letters", async () => {
    const out = await read("arabic-name");
    expect(out.warnings).toEqual(["arabic_reordered"]);
    expect(section(out, "contact").split("\n")[0]).toBe("ليلى حسن (Layla Hassan)");
    expect(section(out, "experience")).toContain("Senior Product Designer, شركة النور للتقنية (Al Noor Tech)");
    expect(section(out, "education")).toBe("BA Graphic Design, جامعة الملك سعود, 2013 – 2017");
    expect(section(out, "languages")).toBe("العربية (اللغة الأم), English (fluent)");
    const all = out.sections.map((s) => s.text).join("\n");
    // Presentation forms would never match what the user types or what a job site shows.
    expect(all).not.toMatch(/[\uFB50-\uFDFF\uFE70-\uFEFF]/);
    expect(flat(section(out, "experience"))).toContain("Apr 2020 – Present");
    expect(flat(section(out, "experience"))).toContain("Jun 2017 – Mar 2020");
  });
});

describe("readPdf on PDFs without text", () => {
  it("reports a scan as no text, with its page count", async () => {
    expect(await readPdf(fixture("image-only"))).toEqual({ kind: "no_text", pages: 1 });
  });

  it("reads the pages that have text and warns about the rest", async () => {
    const out = await read("some-pages-blank");
    expect(out.pages).toBe(2);
    expect(out.warnings).toEqual(["some_pages_have_no_text"]);
    expect(out.sections.map((s) => s.heading)).toEqual(["contact", "experience", "education"]);
    expect(section(out, "experience")).toBe("QA Engineer, Harbor Systems\nMay 2020 – Present");
  });

  it("refuses bytes that are not a PDF", async () => {
    expect(await readPdf(new TextEncoder().encode("Mona Ali, Frontend Engineer"))).toEqual({
      kind: "not_a_pdf",
    });
    expect(await readPdf(new TextEncoder().encode("%PDF-1.7\nthis is not really a pdf"))).toEqual({
      kind: "not_a_pdf",
    });
  });
});
