import { describe, expect, it } from "vitest";
import { type JobLead, type Profile, ProfileSchema } from "@/modules/leads/feed-types";
import { lead } from "../../../test/lead-fixtures";
import { rankLeads } from "./rank";

const NOW = new Date("2026-12-19T12:00:00Z");
const FX = { USD: 1, EGP: 0.02 };

function profile(overrides: Record<string, unknown> = {}): Profile {
  return ProfileSchema.parse({
    homeCountry: "EG",
    timezone: "Africa/Cairo",
    targets: { titles: [{ name: "Frontend Engineer", wordings: ["frontend developer"] }] },
    skills: { inside: ["React", "TypeScript", "Node.js", "PostgreSQL"], outside: ["Java"] },
    seniority: { levels: ["senior"] },
    locations: [{ country: "EG", modes: ["remote", "onsite"] }],
    salary: { floors: [{ currency: "USD", min: 4000, period: "month" }] },
    exclusions: { companies: ["Evil Corp"], keywords: ["WordPress"] },
    ...overrides,
  });
}

function rankOne(overrides: Parameters<typeof lead>[0], user = profile()) {
  const [ranked] = rankLeads([lead(overrides)], user, NOW, FX);
  if (!ranked) throw new Error("rankLeads dropped the lead");
  return ranked;
}

const usd = (min: number, max: number) => ({
  min,
  max,
  currency: "USD",
  period: "year" as const,
  annualMinUsd: min,
  annualMaxUsd: max,
  raw: null,
});

describe("hard filters", () => {
  it.each([
    ["a closed lead", { closedAt: "2026-12-18T00:00:00.000Z" }, /closed/],
    ["an expired lead", { expiresAt: "2026-12-01T00:00:00.000Z" }, /expired/],
    ["an excluded company", { company: "Evil Corp, Inc." }, /Evil Corp/],
    ["an excluded keyword", { descriptionText: "Maintain our WordPress plugins." }, /WordPress/],
    ["a dealbreaker skill in the title", { title: "Senior Java Engineer" }, /Java/],
    ["a workplace the user doesn't want", { workplace: "hybrid", countries: ["EG"] }, /hybrid/],
    ["remote limited to other countries", { remoteRegions: ["US"], countries: ["US"] }, /US/],
    ["on-site in another country", { workplace: "onsite", countries: ["DE"], remoteRegions: [] }, /DE/],
    ["pay below the floor", { salary: usd(20_000, 30_000) }, /below/],
    ["a level far from the user's", { seniority: "intern" }, /intern/],
  ] satisfies [string, Partial<JobLead>, RegExp][])("blocks %s and says why", (_name, overrides, reason) => {
    const ranked = rankOne(overrides);
    expect(ranked.score).toBe(0);
    expect(ranked.blockers.join(" ")).toMatch(reason);
  });

  it("lets a resident-only remote role through when the user accepts those", () => {
    const user = profile({ exclusions: { residencyLocked: false } });
    expect(rankOne({ remoteRegions: ["US"] }, user).blockers).toEqual([]);
  });

  it("matches a region by its member countries", () => {
    expect(rankOne({ remoteRegions: ["EMEA"] }).blockers).toEqual([]);
    expect(rankOne({ remoteRegions: ["Europe"] }).blockers).not.toEqual([]);
  });

  it("passes unknown region and unknown salary as gaps instead of blocks", () => {
    const ranked = rankOne({ remoteRegions: [], salary: null });
    expect(ranked.blockers).toEqual([]);
    expect(ranked.gaps).toEqual(expect.arrayContaining(["remote region not stated", "pay not listed"]));
  });

  it("skips a role the user already applied to outside the tracker", () => {
    const user = profile({ doNotReapply: [{ company: "Acme", title: "Senior Frontend Engineer" }] });
    expect(rankOne({}, user).blockers.join(" ")).toMatch(/already applied/);
  });
});

describe("scoring", () => {
  it("scores a close match high and explains it", () => {
    const ranked = rankOne({
      title: "Senior Frontend Engineer",
      tags: ["react", "typescript"],
      descriptionText: "We use Node and Postgres.",
      remoteRegions: ["Worldwide"],
      salary: usd(70_000, 90_000),
      postedAt: "2026-12-19T00:00:00.000Z",
    });
    expect(ranked.blockers).toEqual([]);
    expect(ranked.score).toBeGreaterThanOrEqual(90);
    const reasons = ranked.reasons.join(" | ");
    expect(reasons).toContain('title matches "frontend engineer"');
    expect(reasons).toContain("4/4 skills: react, typescript, node.js, postgresql");
    expect(reasons).toContain("remote worldwide");
    expect(reasons).toMatch(/\$70k–\$90k/);
  });

  it("orders by score, then newest, then id", () => {
    const strong = lead({ id: "b", tags: ["react", "typescript", "node.js", "postgresql"] });
    const weakNew = lead({ id: "c", tags: [], postedAt: "2026-12-19T00:00:00.000Z" });
    const weakOld = lead({ id: "a", tags: [], postedAt: "2026-12-01T00:00:00.000Z" });
    const twin = lead({ ...weakNew, id: "d" });
    const blocked = lead({ id: "e", closedAt: "2026-12-18T00:00:00.000Z" });
    const order = rankLeads([blocked, weakOld, twin, weakNew, strong], profile(), NOW, FX).map((r) => r.lead.id);
    expect(order).toEqual(["b", "c", "d", "a", "e"]);
  });

  it("scores a different title wording lower than the exact one", () => {
    const exact = rankOne({ title: "Frontend Developer" }).score;
    const partial = rankOne({ title: "Frontend Platform Specialist" }).score;
    expect(exact).toBeGreaterThan(partial);
  });

  it("gives no title credit for sharing one generic word", () => {
    const reasons = rankOne({ title: "Senior Backend Engineer" }).reasons.join(" ");
    expect(reasons).not.toContain("title matches");
  });

  it("lowers the location score outside the posted time zones", () => {
    const inside = rankOne({ timezones: { minUtcOffset: 0, maxUtcOffset: 4 } });
    const outside = rankOne({ timezones: { minUtcOffset: -8, maxUtcOffset: -5 } });
    expect(inside.score).toBeGreaterThan(outside.score);
    expect(outside.gaps.join(" ")).toMatch(/time zone/);
  });

  it("lists what weakens a passing lead as gaps", () => {
    const ranked = rankOne({
      title: "Frontend Platform Specialist",
      seniority: "staff",
      descriptionText: "Most services are written in Java.",
      tags: ["react"],
      salary: usd(40_000, 60_000),
    });
    expect(ranked.blockers).toEqual([]);
    expect(ranked.gaps).toEqual([
      "title is a partial match",
      "mentions Java, outside your stack",
      "$40k–$60k a year straddles your floor",
      "staff level, one step from yours",
    ]);
  });

  it("has no gaps for a full match", () => {
    const ranked = rankOne({
      title: "Senior Frontend Engineer",
      tags: ["react", "typescript", "node.js", "postgresql"],
      salary: usd(70_000, 90_000),
    });
    expect(ranked.gaps).toEqual([]);
  });

  it("is pure: same input, same output", () => {
    const leads = [lead({ id: "x" }), lead({ id: "y", title: "Frontend Developer" })];
    expect(rankLeads(leads, profile(), NOW, FX)).toEqual(rankLeads(leads, profile(), NOW, FX));
  });
});
