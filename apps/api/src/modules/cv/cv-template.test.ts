import { buildCv } from "@shukatsu/shared/rules/cv";
import { SYNTHETIC_PROFILES } from "@shukatsu/shared/testing/profiles";
import { describe, expect, it } from "vitest";
import { cvHtml } from "@/modules/cv/cv-template";

const documentOf = (p: (typeof SYNTHETIC_PROFILES)[number]) => {
  const built = buildCv(p.facts, p);
  if (built.kind !== "cv") throw new Error(built.kind);
  return built.document;
};

describe("cvHtml", () => {
  it("prints profile text as text, never as markup", () => {
    const doc = { ...documentOf(SYNTHETIC_PROFILES[0] as never), name: `<img src=x onerror="alert(1)"> R&D` };
    const page = cvHtml(doc);
    expect(page).toContain("&lt;img src=x onerror=&quot;alert(1)&quot;&gt; R&amp;D");
    expect(page).not.toContain("<img");
  });

  it("is one column of standard sections: no tables, columns, images, positioned boxes or hyphenation", () => {
    for (const p of SYNTHETIC_PROFILES) {
      const page = cvHtml(documentOf(p));
      expect(page).not.toMatch(
        /<table|<img|<svg|<canvas|column-count|columns:|position:\s*(absolute|fixed)|float:|display:\s*(grid|flex)/i,
      );
      expect(page).toMatch(/hyphens: none/);
      expect(page).toContain(`<title>`);
      expect(page).toContain(`lang="${p.language}"`);
    }
  });
});
