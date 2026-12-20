import { describe, expect, it } from "vitest";
import { draft } from "../../../test/lead-fixtures";
import { dedupeKey, mergeLeads } from "./merge";

describe("dedupe key", () => {
  it("gives the same role on two boards one key despite company suffixes and title decoration", async () => {
    const himalayas = draft();
    const jobicy = draft({
      source: "jobicy",
      sourceId: "991",
      company: "ACME, Inc.",
      title: "Senior Front-End Engineer (Remote, Worldwide)",
    });
    expect(await dedupeKey(jobicy)).toBe(await dedupeKey(himalayas));
    expect(await dedupeKey(himalayas)).toMatch(/^sha1:[0-9a-f]{40}$/);
  });

  it("keeps the same title in two on-site cities apart", async () => {
    const berlin = draft({ workplace: "onsite", countries: ["DE"], locations: ["Berlin, Germany"] });
    const paris = draft({ workplace: "onsite", countries: ["FR"], locations: ["Paris, France"] });
    expect(await dedupeKey(berlin)).not.toBe(await dedupeKey(paris));
  });

  it("uses the ATS job id when the apply link points at a company board", async () => {
    const viaBoard = draft({ applyUrl: "https://job-boards.greenhouse.io/acme/jobs/7298116002?gh_src=x" });
    const direct = draft({ source: "greenhouse", sourceId: "7298116002", title: "Frontend Engineer II" });
    expect(await dedupeKey(viaBoard)).toBe("ats:greenhouse:7298116002");
    expect(await dedupeKey(direct)).toBe("ats:greenhouse:7298116002");
    expect(
      await dedupeKey(draft({ applyUrl: "https://jobs.lever.co/acme/3f9a2c71-8d4e-4b1a-9c55-2e7d0b6a41f8/apply" })),
    ).toBe("ats:lever:3f9a2c71-8d4e-4b1a-9c55-2e7d0b6a41f8");
  });
});

describe("merging duplicates", () => {
  it("keeps the richest data and every source's attribution", () => {
    const stored = draft({ descriptionText: "Short.", tags: ["react"], postedAt: "2026-12-18T00:00:00.000Z" });
    const incoming = draft({
      source: "jobicy",
      attribution: [{ name: "Jobicy", url: "https://jobicy.com/jobs/991" }],
      descriptionText: "A much longer description of the role.",
      tags: ["typescript", "react"],
      postedAt: "2026-12-10T00:00:00.000Z",
      salary: {
        min: 100_000,
        max: 120_000,
        currency: "USD",
        period: "year",
        annualMinUsd: 100_000,
        annualMaxUsd: 120_000,
        raw: null,
      },
    });
    const merged = mergeLeads(stored, incoming);
    expect(merged.source).toBe("himalayas");
    expect(merged.descriptionText).toBe(incoming.descriptionText);
    expect(merged.tags).toEqual(["react", "typescript"]);
    expect(merged.postedAt).toBe("2026-12-10T00:00:00.000Z");
    expect(merged.salary?.annualMinUsd).toBe(100_000);
    expect(merged.attribution.map((a) => a.name)).toEqual(["Himalayas", "Jobicy"]);
    expect(mergeLeads(merged, incoming).attribution).toHaveLength(2);
  });
});
