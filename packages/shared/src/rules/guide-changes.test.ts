import { describe, expect, it } from "vitest";
import type { HttpUrl, IsoDate, SiteGuideContent, SiteJobId } from "../domain.js";
import { describeGuideChange } from "./guide-changes.js";

const DAY = "2026-12-14" as IsoDate;
const LATER = "2026-12-19" as IsoDate;

const base: SiteGuideContent = {
  searchUrl: "https://jobs.example.org/search?q={q}&days={days}",
  querySyntax: { booleanOr: "not_supported", quotedPhrases: "works", notes: "" },
  parameters: [
    { name: "q", does: "Search words.", example: "q=react", works: "yes", lastVerified: DAY },
    { name: "days", does: "Posted within N days.", example: "days=7", works: "yes", lastVerified: DAY },
  ],
  dateFilters: [{ label: "Past week", coversSeconds: 604800, parameter: "days", value: "7", lastVerified: DAY }],
  postedDateShownOn: "result_card",
  pagination: "20 a page.",
  coverage: { kind: "one_place", wordings: "search_each", latinWordsOnly: false },
  jobId: {
    hosts: ["jobs.example.org"],
    extractors: [{ kind: "query_param", name: "id" }],
    examples: [{ url: "https://jobs.example.org/view?id=9" as HttpUrl, siteJobId: "9" as SiteJobId }],
  },
  userSteps: ["sign_in"],
  notes: "",
  sources: [{ url: "https://jobs.example.org/help" as HttpUrl, title: "Help", readOn: DAY }],
  tested: { kind: "tested", on: DAY, query: "react", resultsSeen: 20 },
};

describe("describeGuideChange", () => {
  it("names a first guide as such", () => {
    expect(describeGuideChange(null, base)).toEqual(["First guide for this site"]);
  });

  it("says nothing changed for an identical guide", () => {
    expect(describeGuideChange(base, structuredClone(base))).toEqual(["No change"]);
  });

  it("names each part of the search that moved, in plain words", () => {
    const after: SiteGuideContent = {
      ...base,
      searchUrl: "https://jobs.example.org/find?q={q}&age={age}",
      querySyntax: { ...base.querySyntax, booleanOr: "works" },
      parameters: [
        { ...(base.parameters[0] as SiteGuideContent["parameters"][number]), lastVerified: LATER },
        { name: "age", does: "Posted within N days.", example: "age=7", works: "yes", lastVerified: LATER },
        {
          name: "days",
          does: "Posted within N days.",
          example: "days=7",
          works: "ignored_by_site",
          lastVerified: LATER,
        },
      ],
      dateFilters: [{ label: "Past 3 days", coversSeconds: 259200, parameter: "age", value: "3", lastVerified: LATER }],
      userSteps: ["sign_in", "captcha"],
      tested: { kind: "tested", on: LATER, query: "react", resultsSeen: 12 },
    };
    expect(describeGuideChange(base, after)).toEqual([
      "Search address changed",
      "OR between words: now works",
      "Parameter “age” added",
      "Parameter “days” now ignored by the site",
      "Parameter “q” verified again on 2026-12-19",
      "Date filter “Past 3 days” added",
      "Date filter “Past week” removed",
      "Steps left to you: now sign in and CAPTCHA",
      "Tested again on 2026-12-19: 12 results for “react”",
    ]);
  });

  it("flags a changed job-id rule, which decides what counts as a duplicate", () => {
    const after: SiteGuideContent = {
      ...base,
      jobId: {
        hosts: ["jobs.example.org", "example.org"],
        extractors: [{ kind: "path_pattern", pattern: "/view/(\\d+)" }],
        examples: [
          ...base.jobId.examples,
          { url: "https://example.org/view/9" as HttpUrl, siteJobId: "9" as SiteJobId },
        ],
      },
      sources: [...base.sources, { url: "https://forum.example/t/1" as HttpUrl, title: "Forum", readOn: LATER }],
    };
    expect(describeGuideChange(base, after)).toEqual([
      "Job-id sites changed to jobs.example.org, example.org",
      "Job-id rule changed",
      "1 job-id example added",
      "1 source added",
    ]);
  });
});
