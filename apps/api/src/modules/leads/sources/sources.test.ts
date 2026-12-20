import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { Fetch, FxTable } from "./common";
import { SOURCES } from "./index";

const FX: FxTable = { USD: 1, EUR: 1.1 };

function fixture(name: string) {
  return readFileSync(new URL(`../../../../test/fixtures/leads/${name}.json`, import.meta.url), "utf8");
}

/** Serves one fixture and records the URLs the adapter asked for. */
function fakeFetch(body: string, status = 200) {
  const urls: string[] = [];
  const fetchImpl = (async (input: string | URL | Request) => {
    urls.push(String(input));
    return new Response(body, { status, headers: { "Content-Type": "application/json" } });
  }) as Fetch;
  return { fetchImpl, urls };
}

describe("Himalayas", () => {
  it("searches by title and maps salary, region, timezone and the unchanged apply link", async () => {
    const { fetchImpl, urls } = fakeFetch(fixture("himalayas"));
    const [contract, restricted] = await SOURCES.himalayas(fetchImpl, "design lead", FX);
    expect(urls).toEqual(["https://himalayas.app/jobs/api/search?q=design+lead&sort=recent"]);
    expect(contract).toMatchObject({
      source: "himalayas",
      sourceId: "https://himalayas.app/companies/brightloom-labs/jobs/automotive-design-lead-machined-parts-and-gd-t",
      applyUrl:
        "https://himalayas.app/companies/brightloom-labs/jobs/automotive-design-lead-machined-parts-and-gd-t?utm_source=api",
      attribution: [{ name: "Himalayas", url: expect.stringContaining("himalayas.app/companies/brightloom-labs") }],
      company: "Brightloom Labs",
      workplace: "remote",
      remoteRegions: ["Worldwide"],
      timezones: { minUtcOffset: -5, maxUtcOffset: 3 },
      seniority: "senior",
      employmentType: "contract",
      salary: { min: 100, max: 200, currency: "USD", period: "hour", annualMinUsd: 208_000, annualMaxUsd: 416_000 },
      postedAt: new Date(1797685204 * 1000).toISOString(),
      expiresAt: new Date(1802499649 * 1000).toISOString(),
      tags: ["mechanical-design-lead", "automotive-design-engineer", "mechanical-designer"],
    });
    expect(contract?.descriptionText).toContain("Role Title: Automotive Design Lead, Machined Parts and GD&T");
    expect(contract?.descriptionText).not.toMatch(/<|&amp;/);
    expect(restricted).toMatchObject({ remoteRegions: ["US"], countries: ["US"], seniority: "mid" });
  });
});

describe("Jobicy", () => {
  it("queries by tag and converts a euro salary to annual dollars", async () => {
    const { fetchImpl, urls } = fakeFetch(fixture("jobicy"));
    const [canada, paid] = await SOURCES.jobicy(fetchImpl, "frontend engineer", FX);
    expect(urls).toEqual(["https://jobicy.com/api/jobs?count=50&tag=frontend+engineer"]);
    expect(canada).toMatchObject({
      source: "jobicy",
      sourceId: "482731",
      applyUrl: "https://jobicy.com/jobs/482731-senior-product-designer-7",
      attribution: [{ name: "Jobicy", url: "https://jobicy.com/jobs/482731-senior-product-designer-7" }],
      title: "Senior Product Designer",
      workplace: "remote",
      remoteRegions: ["CA"],
      seniority: "senior",
      employmentType: "full_time",
      salary: null,
    });
    expect(paid).toMatchObject({
      remoteRegions: ["Worldwide"],
      salary: { min: 90_000, max: 120_000, currency: "EUR", period: "year", annualMinUsd: 99_000 },
    });
  });
});

describe("Remote OK", () => {
  it("skips the legal notice, reads region limits and ignores a zero salary", async () => {
    const { fetchImpl, urls } = fakeFetch(fixture("remoteok"));
    const leads = await SOURCES.remoteok(fetchImpl, "", FX);
    expect(urls).toEqual(["https://remoteok.com/api"]);
    expect(leads.map((lead) => lead.sourceId)).toEqual(["5204418", "5204417", "5204390"]);
    expect(leads[0]).toMatchObject({
      title: "Full Stack Engineer III - Infrastructure team (Remote)",
      company: "Harborline Security",
      workplace: "remote",
      remoteRegions: ["US"],
      salary: null,
      attribution: [{ name: "Remote OK", url: leads[0]?.sourceUrl }],
    });
    expect(leads[1]?.remoteRegions).toEqual(["Latin America"]);
    expect(leads[2]?.salary).toMatchObject({ annualMinUsd: 160_000, annualMaxUsd: 190_000 });
  });
});

describe("company boards", () => {
  it("reads a Greenhouse board, decoding its entity-encoded HTML", async () => {
    const { fetchImpl, urls } = fakeFetch(fixture("greenhouse"));
    const [executive, backend] = await SOURCES.greenhouse(fetchImpl, "cobaltworks", FX);
    expect(urls).toEqual(["https://boards-api.greenhouse.io/v1/boards/cobaltworks/jobs?content=true"]);
    expect(backend).toMatchObject({
      source: "greenhouse",
      sourceId: "7298116002",
      board: "cobaltworks",
      company: "Cobaltworks",
      workplace: "remote",
      countries: ["GB"],
      seniority: "entry",
      applyUrl: "https://job-boards.greenhouse.io/cobaltworks/jobs/7298116002",
      postedAt: "2026-12-09T00:03:42.000Z",
    });
    expect(executive?.descriptionText).toMatch(/^Cobaltworks runs build pipelines for small teams/);
    expect(executive?.descriptionText).not.toMatch(/<|&lt;/);
  });

  it("reads a Lever board with its workplace type and country", async () => {
    const { fetchImpl, urls } = fakeFetch(fixture("lever"));
    const [lead] = await SOURCES.lever(fetchImpl, "lanternfield", FX);
    expect(urls).toEqual(["https://api.lever.co/v0/postings/lanternfield?mode=json"]);
    expect(lead).toMatchObject({
      source: "lever",
      sourceId: "3f9a2c71-8d4e-4b1a-9c55-2e7d0b6a41f8",
      board: "lanternfield",
      company: "lanternfield",
      workplace: "hybrid",
      countries: ["SG"],
      employmentType: "full_time",
      applyUrl: "https://jobs.lever.co/lanternfield/3f9a2c71-8d4e-4b1a-9c55-2e7d0b6a41f8/apply",
    });
    expect(lead?.descriptionText.length).toBeGreaterThan(100);
  });

  it("reads an Ashby board with its compensation", async () => {
    const { fetchImpl, urls } = fakeFetch(fixture("ashby"));
    const [europe, paid] = await SOURCES.ashby(fetchImpl, "fernway", FX);
    expect(urls).toEqual(["https://api.ashbyhq.com/posting-api/job-board/fernway?includeCompensation=true"]);
    expect(europe).toMatchObject({ workplace: "remote", remoteRegions: ["Europe"], salary: null, board: "fernway" });
    expect(paid?.salary).toMatchObject({
      annualMinUsd: 240_000,
      annualMaxUsd: 320_000,
      raw: "$240K – $320K • Offers Equity",
    });
  });

  it("escapes the board token in the request path", async () => {
    const { fetchImpl, urls } = fakeFetch("[]");
    await SOURCES.lever(fetchImpl, "a b", FX);
    expect(urls).toEqual(["https://api.lever.co/v0/postings/a%20b?mode=json"]);
  });
});

it("reports an upstream error status instead of returning no leads", async () => {
  const { fetchImpl } = fakeFetch("{}", 503);
  await expect(SOURCES.himalayas(fetchImpl, "engineer", FX)).rejects.toThrow("503");
});
