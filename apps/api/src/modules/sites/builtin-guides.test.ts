import { SiteGuideContentSchema, type SiteId } from "@shukatsu/shared/domain";
import { checkJobIdRules, extractSiteJobId } from "@shukatsu/shared/rules/identity";
import { describe, expect, it } from "vitest";
import { openHarness, T0 } from "../../../test/round-fixtures";
import { BUILTIN_SITES } from "./builtin-guides";
import { ensureBuiltinSites, findSite } from "./sites.service";

describe("built-in site guides", () => {
  it("covers the six sites in the design", () => {
    expect(BUILTIN_SITES.map((s) => s.id).sort()).toEqual(
      ["bayt", "indeed", "linkedin", "naukrigulf", "tanqeeb", "wuzzuf"].sort(),
    );
  });

  for (const site of BUILTIN_SITES)
    describe(site.id, () => {
      it("is a valid guide whose every parameter and date filter carries a last-verified date", () => {
        expect(() => SiteGuideContentSchema.parse(site.content)).not.toThrow();
        expect(site.content.dateFilters.length).toBeGreaterThan(0);
        for (const item of [...site.content.parameters, ...site.content.dateFilters])
          expect(item.lastVerified).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      });

      it("says where the true post date is, what needs the user, paging and its request budget", () => {
        expect(site.content.pagination.length).toBeGreaterThan(20);
        expect(site.content.userSteps.length).toBeGreaterThan(0);
        expect(site.content.notes).toMatch(/Request budget:/);
        expect(site.pacing.dailyApplyCap).toBeGreaterThan(0);
      });

      it("reads the same id from every URL form in its examples", () => {
        expect(checkJobIdRules(site.content.jobId)).toEqual([]);
        for (const example of site.content.jobId.examples)
          expect(extractSiteJobId(site.content.jobId, example.url)).toEqual({
            kind: "found",
            siteJobId: example.siteJobId,
          });
        expect(site.content.jobId.examples.length).toBeGreaterThanOrEqual(2);
      });
    });

  it("caps applications lowest on LinkedIn", () => {
    const linkedin = BUILTIN_SITES.find((s) => s.id === "linkedin");
    for (const other of BUILTIN_SITES.filter((s) => s.id !== "linkedin"))
      expect(linkedin?.pacing.dailyApplyCap).toBeLessThanOrEqual(other.pacing.dailyApplyCap);
  });

  it("spaces LinkedIn's pages by the pace measured safe, in a database an older version made too", () => {
    const h = openHarness("pacing");
    try {
      const seconds = () => h.db.read((r) => findSite(r, "linkedin" as SiteId))?.pacing.secondsBetweenPages;
      expect(seconds()).toBe(10);
      h.db.write((w) => {
        w.run("UPDATE sites SET seconds_between_pages = 20 WHERE id = 'linkedin'");
        ensureBuiltinSites(w, T0);
      });
      expect(seconds()).toBe(10);
    } finally {
      h.close();
    }
  });
});
