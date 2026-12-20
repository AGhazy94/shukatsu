import type { JobLead } from "@/modules/leads/feed-types";
import type { LeadDraft } from "@/modules/leads/sources/common";

export function draft(overrides: Partial<LeadDraft> = {}): LeadDraft {
  return {
    source: "himalayas",
    sourceId: "acme-frontend",
    sourceUrl: "https://himalayas.app/companies/acme/jobs/frontend",
    applyUrl: "https://himalayas.app/companies/acme/jobs/frontend?utm_source=api",
    attribution: [{ name: "Himalayas", url: "https://himalayas.app/companies/acme/jobs/frontend" }],
    title: "Senior Frontend Engineer",
    company: "Acme",
    companySlug: "acme",
    locations: [],
    countries: [],
    workplace: "remote",
    remoteRegions: ["Worldwide"],
    timezones: null,
    seniority: "senior",
    employmentType: "full_time",
    salary: null,
    tags: ["react"],
    descriptionText: "Build the UI.",
    postedAt: "2026-12-18T00:00:00.000Z",
    expiresAt: null,
    board: null,
    ...overrides,
  };
}

/** A stored lead, as ranking and the service read it. */
export function lead(overrides: Partial<JobLead> = {}): JobLead {
  const { board: _board, ...base } = draft();
  return {
    ...base,
    id: crypto.randomUUID(),
    dedupeKey: `test:${crypto.randomUUID()}`,
    fetchedAt: "2026-12-19T00:00:00.000Z",
    closedAt: null,
    ...overrides,
  };
}
